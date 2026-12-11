// Authentication and tenant-authorization helpers for edge functions.
// Every function must call one of: requireUser (+ requireCompanyRole),
// requireCronOrPlatformAdmin, or verify a webhook signature.
import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
import { HttpError } from "./http.ts";

export type AppRole = "owner" | "admin" | "grant_manager" | "grant_writer" | "reviewer" | "viewer";

export const ROLE_RANK: Record<AppRole, number> = {
  owner: 6, admin: 5, grant_manager: 4, grant_writer: 3, reviewer: 2, viewer: 1,
};

/** Statuses that grant access; mirrors app_private.user_has_active_subscription. */
export const ACTIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

let _admin: SupabaseClient | null = null;
/** Service-role client. Bypasses RLS — callers MUST authorize first. */
export function adminClient(): SupabaseClient {
  if (!_admin) {
    _admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return _admin;
}

function bearer(req: Request): string | null {
  const h = req.headers.get("Authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1] : null;
}

/** Resolve the signed-in user from the request JWT, or throw 401. */
export async function requireUser(req: Request, admin = adminClient()): Promise<User> {
  const token = bearer(req);
  if (!token) throw new HttpError(401, "Sign in required");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, "Sign in required");
  return data.user;
}

export async function isPlatformAdmin(userId: string, admin = adminClient()): Promise<boolean> {
  const { data } = await admin.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  return Boolean(data);
}

/** Role of userId in companyId (owner via companies.owner_id), or null if not a member. */
export async function companyRole(companyId: string, userId: string, admin = adminClient()): Promise<AppRole | null> {
  const { data: company } = await admin.from("companies").select("owner_id").eq("id", companyId).maybeSingle();
  if (!company) return null;
  if (company.owner_id === userId) return "owner";
  const { data: member } = await admin
    .from("company_members").select("role").eq("company_id", companyId).eq("user_id", userId).maybeSingle();
  return (member?.role as AppRole | undefined) ?? null;
}

/** True when the company's owner has an active subscription (decision D3) or is internal staff. */
export async function companyHasAccess(companyId: string, admin = adminClient()): Promise<boolean> {
  const { data: company } = await admin.from("companies").select("owner_id").eq("id", companyId).maybeSingle();
  if (!company) return false;
  const { data: profile } = await admin
    .from("profiles").select("subscription_status").eq("id", company.owner_id).maybeSingle();
  if (profile && ACTIVE_STATUSES.has(profile.subscription_status)) return true;
  return isPlatformAdmin(company.owner_id, admin);
}

/**
 * Require that userId holds at least `min` role in companyId AND that the
 * company has an active subscription. Throws 404 for non-members (no tenant
 * enumeration), 403 for insufficient role, 402 for lapsed subscription.
 */
export async function requireCompanyRole(
  companyId: string, userId: string, min: AppRole, admin = adminClient(),
): Promise<AppRole> {
  const role = await companyRole(companyId, userId, admin);
  if (!role) throw new HttpError(404, "Not found");
  if (ROLE_RANK[role] < ROLE_RANK[min]) throw new HttpError(403, "Your role does not allow this action");
  const staff = await isPlatformAdmin(userId, admin);
  if (!staff && !(await companyHasAccess(companyId, admin))) {
    throw new HttpError(402, "An active subscription is required");
  }
  return role;
}

/** Verify the x-cron-secret header against the database-held secret (decision D4). */
export async function hasValidCronSecret(req: Request, admin = adminClient()): Promise<boolean> {
  const provided = req.headers.get("x-cron-secret");
  if (!provided || provided.length < 32) return false;
  const { data, error } = await admin.rpc("verify_cron_secret", { _secret: provided });
  return !error && data === true;
}

/** Scheduled jobs: accept the cron secret, or a signed-in platform admin (manual run). */
export async function requireCronOrPlatformAdmin(req: Request, admin = adminClient()): Promise<"cron" | "admin"> {
  if (await hasValidCronSecret(req, admin)) return "cron";
  const user = await requireUser(req, admin).catch(() => null);
  if (user && (await isPlatformAdmin(user.id, admin))) return "admin";
  throw new HttpError(401, "Unauthorized");
}
