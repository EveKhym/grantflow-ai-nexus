/**
 * true  = link works (2xx/3xx after redirects)
 * false = definitively broken (404/410/451, or the host does not resolve / refuses TLS)
 * null  = inconclusive (bot protection, rate limiting, server errors, timeouts): never mark broken on these.
 */
export function classifyLinkResult(status: number | null, error?: string): boolean | null {
  if (status !== null) {
    if (status >= 200 && status < 400) return true;
    if (status === 404 || status === 410 || status === 451) return false;
    return null;
  }
  if (error && /(dns|name or service not known|failed to lookup|no such host|certificate|invalid peer)/i.test(error)) return false;
  return null;
}
