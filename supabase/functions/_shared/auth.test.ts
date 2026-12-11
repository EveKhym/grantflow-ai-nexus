// deno test supabase/functions/_shared/
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  companyRole, hasValidCronSecret, requireCompanyRole, requireCronOrPlatformAdmin, requireUser,
} from "./auth.ts";
import { HttpError, isUuid, timingSafeEqual } from "./http.ts";

type Row = Record<string, unknown>;
const SECRET = "s".repeat(64);

/** Minimal in-memory stand-in for the parts of SupabaseClient auth.ts uses. */
function fakeClient(tables: Record<string, Row[]>, users: Record<string, { id: string }>) {
  return {
    from(table: string) {
      const filters: [string, unknown][] = [];
      const b = {
        select: () => b,
        eq: (col: string, val: unknown) => { filters.push([col, val]); return b; },
        maybeSingle: () => Promise.resolve({
          data: (tables[table] ?? []).find((r) => filters.every(([c, v]) => r[c] === v)) ?? null,
          error: null,
        }),
      };
      return b;
    },
    auth: {
      getUser: (token: string) => Promise.resolve(
        users[token] ? { data: { user: users[token] }, error: null } : { data: { user: null }, error: { message: "bad" } },
      ),
    },
    rpc: (_fn: string, args: { _secret: string }) => Promise.resolve({ data: args._secret === SECRET, error: null }),
  } as any;
}

const db = fakeClient({
  companies: [{ id: "A", owner_id: "alice" }, { id: "B", owner_id: "bob" }],
  company_members: [
    { company_id: "A", user_id: "vic", role: "viewer" },
    { company_id: "A", user_id: "wes", role: "grant_writer" },
  ],
  profiles: [{ id: "alice", subscription_status: "active" }, { id: "bob", subscription_status: "inactive" }],
  platform_admins: [{ user_id: "staff" }],
}, { "tok-alice": { id: "alice" }, "tok-bob": { id: "bob" }, "tok-staff": { id: "staff" } });

const req = (headers: Record<string, string> = {}) => new Request("http://x", { method: "POST", headers });
const status = async (p: Promise<unknown>) => {
  try { await p; return 200; } catch (e) { return e instanceof HttpError ? e.status : -1; }
};

Deno.test("timingSafeEqual", () => {
  assert(timingSafeEqual("abc", "abc"));
  assert(!timingSafeEqual("abc", "abd"));
  assert(!timingSafeEqual("abc", "abcd"));
  assert(!timingSafeEqual("", "x"));
});

Deno.test("isUuid rejects PostgREST filter injection", () => {
  assert(isUuid("aaaaaaaa-0000-0000-0000-000000000001"));
  assert(!isUuid("x&id=not.is.null"));
  assert(!isUuid(undefined));
});

Deno.test("requireUser", async () => {
  assertEquals((await requireUser(req({ Authorization: "Bearer tok-alice" }), db)).id, "alice");
  assertEquals(await status(requireUser(req(), db)), 401);
  assertEquals(await status(requireUser(req({ Authorization: "Bearer nope" }), db)), 401);
});

Deno.test("companyRole", async () => {
  assertEquals(await companyRole("A", "alice", db), "owner");
  assertEquals(await companyRole("A", "vic", db), "viewer");
  assertEquals(await companyRole("A", "bob", db), null);
  assertEquals(await companyRole("missing", "alice", db), null);
});

Deno.test("requireCompanyRole enforces tenant, role and subscription", async () => {
  assertEquals(await requireCompanyRole("A", "alice", "grant_writer", db), "owner");
  assertEquals(await requireCompanyRole("A", "wes", "grant_writer", db), "grant_writer");
  assertEquals(await status(requireCompanyRole("A", "bob", "viewer", db)), 404); // cross-tenant
  assertEquals(await status(requireCompanyRole("A", "vic", "grant_writer", db)), 403); // role
  assertEquals(await status(requireCompanyRole("B", "bob", "grant_writer", db)), 402); // unpaid
});

Deno.test("cron secret and platform admin", async () => {
  assert(await hasValidCronSecret(req({ "x-cron-secret": SECRET }), db));
  assert(!(await hasValidCronSecret(req({ "x-cron-secret": "short" }), db)));
  assert(!(await hasValidCronSecret(req(), db)));
  assertEquals(await requireCronOrPlatformAdmin(req({ "x-cron-secret": SECRET }), db), "cron");
  assertEquals(await requireCronOrPlatformAdmin(req({ Authorization: "Bearer tok-staff" }), db), "admin");
  await assertRejects(() => requireCronOrPlatformAdmin(req({ Authorization: "Bearer tok-alice" }), db), HttpError);
  await assertRejects(() => requireCronOrPlatformAdmin(req(), db), HttpError);
});
