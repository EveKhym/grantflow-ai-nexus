/**
 * Returns the URL only if it is an absolute http(s) URL; otherwise null.
 * Use for any user- or feed-supplied link rendered as an href, so values like
 * "javascript:..." or "data:..." can never execute.
 */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  try {
    const u = new URL(trimmed);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Like safeHttpUrl, but treats a bare domain ("example.org") as https. */
export function safeExternalLink(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  return safeHttpUrl(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
}
