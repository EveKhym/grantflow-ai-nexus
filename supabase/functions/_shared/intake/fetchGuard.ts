// Fetching a subscriber-supplied URL safely (manual import).
//   * http(s) only, default ports only, no credentials in the URL, no IP literals, no internal host names;
//   * every redirect target is re-checked (at most 3 redirects); host names are resolved where the runtime allows and
//     refused if they point at private, loopback or link-local addresses;
//   * robots.txt is respected for every URL; the request identifies itself honestly (no browser impersonation);
//   * responses are capped in size and only HTML, text, PDF and DOCX are accepted.
// Sites that refuse (401/403/429) are reported to the subscriber with a suggestion to upload the document instead;
// nothing is retried or worked around (D15).
import { robotsAllows } from "../discovery/robots.ts";

export class FetchRefused extends Error {
  constructor(message: string, public readonly reason: string) { super(message); }
}

const PRIVATE_V4: [number, number][] = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24],
  [0xc0a80000, 16], [0xc6120000, 15], [0xe0000000, 4], [0xf0000000, 4],
];
export function isPrivateAddress(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    if (/^(fc|fd)/.test(v) || /^fe[89ab]/.test(v)) return true;
    const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return true;
  const n = ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
  return PRIVATE_V4.some(([base, bits]) => (n >>> (32 - bits)) === (base >>> (32 - bits)));
}

/** Throws FetchRefused unless the URL is a plain public http(s) URL. Returns the parsed URL. */
export function checkUrlShape(raw: string): URL {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new FetchRefused("That is not a valid link.", "invalid_url"); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new FetchRefused("Only http and https links can be imported.", "scheme");
  if (u.username || u.password) throw new FetchRefused("Links with a user name or password are not accepted.", "credentials");
  if (u.port && !["80", "443"].includes(u.port)) throw new FetchRefused("Links on non-standard ports are not accepted.", "port");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (/^\[.*\]$/.test(host) || /^\d+(\.\d+){3}$/.test(host) || /^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    throw new FetchRefused("Links to IP addresses are not accepted; use the site's address.", "ip_literal");
  }
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host)) {
    throw new FetchRefused("That link points to a private network.", "private_host");
  }
  u.hash = "";
  return u;
}

export type Resolver = (host: string, type: "A" | "AAAA") => Promise<string[]>;
const defaultResolver: Resolver | null = typeof Deno !== "undefined" && typeof Deno.resolveDns === "function"
  ? (h, t) => Deno.resolveDns(h, t) as Promise<string[]>
  : null;

async function checkResolves(host: string, resolver: Resolver | null) {
  if (!resolver) return;
  const addrs: string[] = [];
  for (const t of ["A", "AAAA"] as const) {
    try { addrs.push(...(await resolver(host, t))); } catch { /* no record of this type, or resolution unsupported */ }
  }
  if (addrs.some(isPrivateAddress)) throw new FetchRefused("That link points to a private network.", "private_address");
}

/**
 * A fetch for features that read a subscriber-supplied website page by page (the profile assistant): every
 * request and every redirect hop gets the same URL-shape and DNS checks as safeFetch, so it cannot reach IP
 * literals, private networks or non-standard ports. Returns the final Response; callers apply their own limits.
 */
export function guardedFetch(inner: typeof fetch = fetch, resolver: Resolver | null = defaultResolver): typeof fetch {
  return async (input, init = {}) => {
    let url = checkUrlShape(input instanceof Request ? input.url : String(input));
    for (let hop = 0; hop <= 3; hop++) {
      await checkResolves(url.hostname, resolver);
      const res = await inner(url.toString(), { ...init, redirect: "manual" });
      if (![301, 302, 303, 307, 308].includes(res.status)) return res;
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new FetchRefused("The site redirected without a destination.", "bad_redirect");
      url = checkUrlShape(new URL(loc, url).toString());
    }
    throw new FetchRefused("Too many redirects.", "redirects");
  };
}

export const IMPORT_AGENT = "SynaraFundingOS/1.0 (subscriber-requested import of one page; respects robots.txt)";
const ACCEPTED = /^(text\/html|application\/xhtml\+xml|text\/plain|application\/pdf|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/octet-stream)\b/i;

export type Fetched = { finalUrl: string; status: number; contentType: string; bytes: Uint8Array };

export async function safeFetch(raw: string, opts: { fetchFn?: typeof fetch; resolver?: Resolver | null; maxBytes?: number; robots?: boolean } = {}): Promise<Fetched> {
  const fetchFn = opts.fetchFn ?? fetch;
  const resolver = opts.resolver === undefined ? defaultResolver : opts.resolver;
  const maxBytes = opts.maxBytes ?? 15 * 1024 * 1024;
  let url = checkUrlShape(raw);
  for (let hop = 0; hop <= 3; hop++) {
    await checkResolves(url.hostname, resolver);
    if (opts.robots !== false && !(await robotsAllows(url.toString(), fetchFn))) {
      throw new FetchRefused("This site asks automated tools not to read that page. Download the document and upload it instead.", "robots");
    }
    const res = await fetchFn(url.toString(), {
      redirect: "manual",
      headers: { "User-Agent": IMPORT_AGENT, Accept: "text/html,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain;q=0.8" },
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new FetchRefused("The site redirected without a destination.", "bad_redirect");
      url = checkUrlShape(new URL(loc, url).toString());
      continue;
    }
    if ([401, 403, 407, 429].includes(res.status)) {
      await res.body?.cancel();
      throw new FetchRefused("The site requires a sign-in or declined automated access. Download the document and upload it instead.", `http_${res.status}`);
    }
    if (!res.ok) { await res.body?.cancel(); throw new FetchRefused(`The site answered with HTTP ${res.status}.`, `http_${res.status}`); }
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (contentType && !ACCEPTED.test(contentType)) { await res.body?.cancel(); throw new FetchRefused("Only web pages, PDF, Word (.docx) and text files can be imported.", "content_type"); }
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > maxBytes) { await res.body?.cancel(); throw new FetchRefused("That file is too large to import.", "too_large"); }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) { await reader.cancel(); throw new FetchRefused("That file is too large to import.", "too_large"); }
        chunks.push(value);
      }
    }
    const bytes = new Uint8Array(size);
    let off = 0;
    for (const c of chunks) { bytes.set(c, off); off += c.byteLength; }
    return { finalUrl: url.toString(), status: res.status, contentType, bytes };
  }
  throw new FetchRefused("Too many redirects.", "redirects");
}
