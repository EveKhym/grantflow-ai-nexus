import { decodeEntities } from "./util.ts";

// Minimal robots.txt support: the discovery monitor never fetches a path the site disallows for "*"
// (or for our agent). Longest-match rule wins; Allow beats Disallow on ties (RFC 9309).
export const DISCOVERY_AGENT = "SynaraFundingOS";

export function isPathAllowed(robotsTxt: string, path: string, agent = DISCOVERY_AGENT): boolean {
  type Rule = { allow: boolean; path: string };
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      lastWasAgent = false;
      if (value) current.rules.push({ allow: key === "allow", path: value });
    } else lastWasAgent = false;
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.toLowerCase().includes(a)));
  const applicable = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  let best: Rule | null = null;
  for (const rule of applicable.flatMap((g) => g.rules)) {
    if (!matches(rule.path, path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best ? best.allow : true;
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern).split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
}

const cache = new Map<string, string>();

/** Fetches (and caches per run) robots.txt; a missing robots.txt allows everything, an unreachable one allows nothing. */
export async function robotsAllows(url: string, fetchFn: typeof fetch): Promise<boolean> {
  const u = new URL(url);
  let txt = cache.get(u.origin);
  if (txt === undefined) {
    try {
      const res = await fetchFn(`${u.origin}/robots.txt`);
      txt = res.ok ? await res.text() : res.status >= 400 && res.status < 500 ? "" : "User-agent: *\nDisallow: /";
    } catch {
      txt = "User-agent: *\nDisallow: /";
    }
    cache.set(u.origin, txt);
  }
  return isPathAllowed(txt, u.pathname + u.search);
}

/** HTML → plain text for marker checks (no length limit). */
export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}
