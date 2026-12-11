// Live evidence run (not part of CI): fetches real data through the production adapters and writes
// ingest batches to OUT_DIR. scripts/live-catalog-check.sh loads them into a migrated local database.
import { fetchGrantsGovDetail, listAllGrantsGov, normalizeSearchHit } from "../supabase/functions/_shared/discovery/grantsGov.ts";
import { listFederalRegisterNotices } from "../supabase/functions/_shared/discovery/federalRegister.ts";
import { chunk, IngestItem, mapLimit } from "../supabase/functions/_shared/discovery/util.ts";
import { listCaGrants } from "../supabase/functions/_shared/discovery/caGrantsPortal.ts";
import { CURATED_PROGRAMS, evaluateCuratedProgram } from "../supabase/functions/_shared/discovery/curated.ts";
import { htmlToText, robotsAllows } from "../supabase/functions/_shared/discovery/robots.ts";
import { listWebsSolicitations } from "../supabase/functions/_shared/discovery/waWebs.ts";
import { AGENCY_TABLES, listAgencyTable } from "../supabase/functions/_shared/discovery/agencyTables.ts";

const out = Deno.args[0];
const detailCount = Number(Deno.args[1] ?? 60);
const write = (name: string, items: IngestItem[]) => Deno.writeTextFileSync(`${out}/${name}.json`, JSON.stringify(items));

const { hits, hitCount } = await listAllGrantsGov(fetch);
const listItems = hits.map(normalizeSearchHit).filter((i): i is IngestItem => i !== null);
chunk(listItems, 250).forEach((b, i) => write(`01-grants-gov-list-${String(i).padStart(2, "0")}`, b));
// Details for the soonest deadlines plus some forecasts, like the worker's first passes.
const byDeadline = [...listItems].sort((a, b) => String(a.record.close_date ?? "9999").localeCompare(String(b.record.close_date ?? "9999")));
const ids = byDeadline.slice(0, detailCount).map((i) => i.external_id);
const details = (await mapLimit(ids, 4, (id) => fetchGrantsGovDetail(fetch, id).catch(() => null))).filter((i): i is IngestItem => i !== null);
write("02-grants-gov-detail", details);
const since = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
const fr = await listFederalRegisterNotices(fetch, since);
write("03-federal-register", fr.items);
const webs = await listWebsSolicitations({ deadline: Date.now() + 240_000 });
write("50-wa-webs", webs.items);
console.log(JSON.stringify({ webs_organizations: webs.organizations, webs_solicitations: webs.items.length, webs_complete: webs.complete }));
for (const cfg of AGENCY_TABLES) {
  const res = await listAgencyTable(cfg, async (url) => {
    await new Promise((r) => setTimeout(r, 1000));
    const r = await fetch(url, { headers: { "User-Agent": "SynaraFundingOS-discovery/1.0", Accept: "text/html" } });
    return { status: r.status, html: r.status === 200 ? await r.text() : "" };
  }, (u) => robotsAllows(u, fetch));
  write(`51-agency-${cfg.slug}`, res.items);
  console.log(JSON.stringify({ source: cfg.slug, complete: res.complete, pages: res.pages }));
}
const ca = await listCaGrants(fetch);
chunk(ca.items, 250).forEach((b, i) => write(`04-ca-grants-portal-${i}`, b));

const urls = [...new Set(CURATED_PROGRAMS.flatMap((p) => [...p.markers.map((m) => m.url), ...(p.deadlineFrom ? [p.deadlineFrom.url] : [])]))];
const pages: Record<string, string | null> = {};
for (const url of urls) {
  if (!(await robotsAllows(url, fetch))) { pages[url] = null; continue; }
  const res = await fetch(url, { headers: { "User-Agent": "SynaraFundingOS-discovery/1.0" } }).catch(() => null);
  pages[url] = res && res.ok ? htmlToText(await res.text()) : null;
}
const checks: { source: string; external_id: string; ok: boolean; failures: string[] }[] = [];
for (const source of ["curated-corporate", "curated-individual"]) {
  const items: IngestItem[] = [];
  for (const p of CURATED_PROGRAMS.filter((x) => x.source === source)) {
    const ev = evaluateCuratedProgram(p, pages);
    items.push({ external_id: p.slug, record: ev.record, raw: { failures: ev.failures }, source_url: String(p.record.official_source_url), part: "list" });
    checks.push({ source, external_id: p.slug, ok: ev.ok, failures: ev.failures });
  }
  write(`05-${source}`, items);
}
Deno.writeTextFileSync(`${out}/checks.jsonl`, JSON.stringify(checks));
console.log(JSON.stringify({ ca_rows: ca.rows, ca_open: ca.open, curated: checks }));
console.log(JSON.stringify({ grants_gov_hitCount: hitCount, grants_gov_listed: listItems.length, grants_gov_details: details.length,
  federal_register_scanned: fr.scanned, federal_register_funding_notices: fr.items.length, since }));
