// Resend inbound email (receiving). The webhook carries metadata only; the body and attachments are fetched with the
// API key. Webhooks are signed with Svix: HMAC-SHA256 over "<svix-id>.<svix-timestamp>.<raw body>" with the base64
// secret after "whsec_", sent as one or more "v1,<base64>" values in svix-signature. Requests older than 5 minutes are
// refused (replay protection); the message id is stored with a unique constraint (idempotency).
import { timingSafeEqual } from "../http.ts";

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export async function svixSignature(secret: string, id: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", b64ToBytes(secret.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  return bytesToB64(new Uint8Array(sig));
}

export async function verifySvix(secret: string, headers: Headers, body: string, nowMs = Date.now()): Promise<boolean> {
  const id = headers.get("svix-id") ?? headers.get("webhook-id");
  const ts = headers.get("svix-timestamp") ?? headers.get("webhook-timestamp");
  const sigs = headers.get("svix-signature") ?? headers.get("webhook-signature");
  if (!secret || !id || !ts || !sigs || !/^\d+$/.test(ts)) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > 300) return false;
  let expected: string;
  try { expected = await svixSignature(secret, id, ts, body); } catch { return false; }
  return sigs.split(" ").some((part) => {
    const [version, value] = part.split(",", 2);
    return version === "v1" && typeof value === "string" && timingSafeEqual(value, expected);
  });
}

export type ReceivedEmail = { id: string; from?: string; to?: string[] | string; subject?: string; text?: string | null; html?: string | null; created_at?: string };
export type ReceivedAttachment = { id: string; filename?: string; content_type?: string; size?: number; download_url?: string };

const API = "https://api.resend.com";

export async function getReceivedEmail(id: string, apiKey: string, fetchFn: typeof fetch = fetch): Promise<ReceivedEmail> {
  const res = await fetchFn(`${API}/emails/receiving/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(`Resend receiving API ${res.status}`);
  return await res.json();
}

export async function listReceivedAttachments(id: string, apiKey: string, fetchFn: typeof fetch = fetch): Promise<ReceivedAttachment[]> {
  const res = await fetchFn(`${API}/emails/receiving/${encodeURIComponent(id)}/attachments`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(`Resend attachments API ${res.status}`);
  const body = await res.json();
  return Array.isArray(body?.data) ? body.data : [];
}

/** Attachment policy: what is read and what is refused, decided before downloading. */
export const ATTACHMENT_RULES = { maxCount: 5, maxBytes: 10 * 1024 * 1024, types: /\.(pdf|docx|txt)$/i };
export function attachmentDecision(a: ReceivedAttachment): { accept: boolean; reason?: string } {
  const name = a.filename ?? "";
  if (!ATTACHMENT_RULES.types.test(name)) return { accept: false, reason: "type not read (PDF, DOCX and TXT only)" };
  if ((a.size ?? 0) > ATTACHMENT_RULES.maxBytes) return { accept: false, reason: "larger than 10 MB" };
  if (!a.download_url || !/^https:\/\//i.test(a.download_url)) return { accept: false, reason: "no secure download link" };
  return { accept: true };
}
