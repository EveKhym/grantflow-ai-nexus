// Live evidence run (not part of CI): fetches real data through the production adapters and writes
// ingest batches to OUT_DIR. scripts/live-catalog-check.sh loads them into a migrated local database.
import { fetchGrantsGovDetail, listAllGrantsGov, normalizeSearchHit } from "../supabase/functions/_shared/discovery/grantsGov.ts";
import { listFederalRegisterNotices } from "../supabase/functions/_shared/discovery/federalRegister.ts";
import { chunk, IngestItem, mapLimit } from "../supabase/functions/_shared/discovery/util.ts";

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
console.log(JSON.stringify({ grants_gov_hitCount: hitCount, grants_gov_listed: listItems.length, grants_gov_details: details.length,
  federal_register_scanned: fr.scanned, federal_register_funding_notices: fr.items.length, since }));
