import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertTriangle, Calendar, DollarSign, Info, Loader2, MapPin, Search, ShieldAlert } from "lucide-react";
import {
  APPLICANT_TYPES, CATEGORIES, DEFAULT_STATUSES, SOURCE_CATEGORIES, STATUS_META, UNCONFIRMED_STATUSES, US_STATES,
  TAB_KINDS, categoryLabel, deadlineText, formatAward, geographyText, solicitationShort, todayIso,
  type OpportunityTab, type SearchResult, type ZipResolution,
} from "@/lib/catalog";

const PAGE_SIZE = 25;
const ANY = "any";

type Filters = {
  q: string; zip: string; state: string; city: string; applicant: string; source: string; category: string;
  min: string; before: string; sort: string; unconfirmed: boolean; national: boolean; page: number; tab: OpportunityTab;
};

function readFilters(p: URLSearchParams): Filters {
  return {
    q: p.get("q") ?? "", zip: p.get("zip") ?? "", state: p.get("state") ?? ANY, city: p.get("city") ?? "",
    applicant: p.get("applicant") ?? ANY, source: p.get("source") ?? ANY, category: p.get("category") ?? ANY,
    min: p.get("min") ?? "", before: p.get("before") ?? "", sort: p.get("sort") ?? "deadline",
    unconfirmed: p.get("unconfirmed") === "1", national: p.get("national") !== "0",
    page: Math.max(0, Number(p.get("page") ?? 0) || 0),
    tab: (["grants", "contracts"] as const).find((t) => t === p.get("tab")) ?? "all",
  };
}

function writeFilters(f: Filters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.zip) p.set("zip", f.zip);
  if (f.state !== ANY) p.set("state", f.state);
  if (f.city) p.set("city", f.city);
  if (f.applicant !== ANY) p.set("applicant", f.applicant);
  if (f.source !== ANY) p.set("source", f.source);
  if (f.category !== ANY) p.set("category", f.category);
  if (f.min) p.set("min", f.min);
  if (f.before) p.set("before", f.before);
  if (f.sort !== "deadline") p.set("sort", f.sort);
  if (f.unconfirmed) p.set("unconfirmed", "1");
  if (!f.national) p.set("national", "0");
  if (f.page) p.set("page", String(f.page));
  if (f.tab !== "all") p.set("tab", f.tab);
  return p;
}

export default function Discover() {
  const [params, setParams] = useSearchParams();
  const applied = useMemo(() => readFilters(params), [params]);
  const [draft, setDraft] = useState<Filters>(applied);
  useEffect(() => setDraft(applied), [applied]);

  const zip = /^\d{5}$/.test(applied.zip) ? applied.zip : null;
  const zipQuery = useQuery({
    queryKey: ["resolve_zip", zip],
    enabled: !!zip,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("resolve_zip", { _zip: zip! });
      if (error) throw error;
      return (data as unknown as ZipResolution | null) ?? null;
    },
  });
  const zipInfo = zipQuery.data ?? null;
  const zipUnknown = !!zip && zipQuery.isSuccess && !zipInfo;

  // A ZIP narrows to its state and primary county; an explicit state choice applies when no ZIP is given.
  const states = zipInfo ? zipInfo.states : applied.state !== ANY ? [applied.state] : undefined;
  const county = zipInfo?.primary_county.fips;
  const waitingForZip = !!zip && zipQuery.isLoading;

  const search = useQuery({
    queryKey: ["search_funding_opportunities", applied, states, county],
    enabled: !waitingForZip,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const amount = Number(applied.min);
      const { data, error } = await supabase.rpc("search_funding_opportunities", {
        _q: applied.q || undefined,
        _states: states,
        _county_fips: county,
        _city: applied.city || undefined,
        _include_national: applied.national,
        _applicant_types: applied.applicant !== ANY ? [applied.applicant] : undefined,
        _source_categories: applied.source !== ANY ? [applied.source] : undefined,
        _kinds: TAB_KINDS[applied.tab],
        _categories: applied.category !== ANY && applied.tab !== "contracts" ? [applied.category] : undefined,
        _amount_min: applied.min && Number.isFinite(amount) && amount > 0 ? amount : undefined,
        _deadline_before: applied.before || undefined,
        _statuses: applied.unconfirmed ? [...DEFAULT_STATUSES, ...UNCONFIRMED_STATUSES] : undefined,
        _sort: applied.sort,
        _limit: PAGE_SIZE,
        _offset: applied.page * PAGE_SIZE,
      });
      if (error) throw error;
      return data as unknown as SearchResult;
    },
  });

  const apply = (next: Partial<Filters> = {}) => setParams(writeFilters({ ...draft, ...next, page: next.page ?? 0 }));
  const reset = () => setParams(writeFilters({ ...readFilters(new URLSearchParams()), tab: applied.tab }));
  const today = todayIso();
  const total = search.data?.total ?? 0;
  const pages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="space-y-6 max-w-7xl">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Discover Funding</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Grants, contracts and projects, confirmed with the organizations that issue them. Every listing links to the issuer's own
          application or submission destination.
        </p>
      </div>

      <Tabs value={applied.tab} onValueChange={(v) => setParams(writeFilters({ ...applied, tab: v as OpportunityTab, page: 0 }))}>
        <TabsList>
          <TabsTrigger value="all">All Opportunities</TabsTrigger>
          <TabsTrigger value="grants">Grants</TabsTrigger>
          <TabsTrigger value="contracts">Contracts &amp; Projects</TabsTrigger>
        </TabsList>
      </Tabs>

      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription className="text-xs">
          Current coverage: all federal grants posted on Grants.gov, Washington State solicitations on WEBS, the California Grants Portal,
          and a reviewed set of corporate, foundation and individual programs checked against their official pages. Federal contracts
          (SAM.gov) are being connected. We're adding sources; not every US program is listed yet.
          Always confirm details with the provider before applying. Listings are information, not a promise of an award.
        </AlertDescription>
      </Alert>

      <Card className="border-hairline">
        <CardContent className="p-4 space-y-4">
          <form className="grid gap-3 md:grid-cols-2 lg:grid-cols-4" onSubmit={(e) => { e.preventDefault(); apply(); }}>
            <div className="relative lg:col-span-2">
              <Label htmlFor="q" className="text-xs">Keywords</Label>
              <Search className="absolute left-2.5 top-[34px] h-4 w-4 text-muted-foreground" />
              <Input id="q" className="pl-8" placeholder="e.g. rural broadband, arts, workforce training"
                value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="zip" className="text-xs">ZIP code</Label>
              <Input id="zip" inputMode="numeric" maxLength={5} placeholder="e.g. 98004" value={draft.zip}
                onChange={(e) => setDraft({ ...draft, zip: e.target.value.replace(/\D/g, "").slice(0, 5) })} />
            </div>
            <div>
              <Label className="text-xs">State</Label>
              <Select value={draft.state} onValueChange={(v) => setDraft({ ...draft, state: v })} disabled={!!draft.zip}>
                <SelectTrigger aria-label="State"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Any state</SelectItem>
                  {US_STATES.map((s) => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="city" className="text-xs">City (optional)</Label>
              <Input id="city" placeholder="e.g. Seattle" value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} />
            </div>
            <div>
              <Label className="text-xs">I'm applying as</Label>
              <Select value={draft.applicant} onValueChange={(v) => setDraft({ ...draft, applicant: v })}>
                <SelectTrigger aria-label="Applicant type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>Any applicant type</SelectItem>
                  {APPLICANT_TYPES.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Funding source</Label>
              <Select value={draft.source} onValueChange={(v) => setDraft({ ...draft, source: v })}>
                <SelectTrigger aria-label="Funding source"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>All sources</SelectItem>
                  {SOURCE_CATEGORIES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Type of funding</Label>
              <Select value={draft.category} onValueChange={(v) => setDraft({ ...draft, category: v })} disabled={applied.tab === "contracts"}>
                <SelectTrigger aria-label="Type of funding"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>All types</SelectItem>
                  {CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="min" className="text-xs">Minimum award ($)</Label>
              <Input id="min" inputMode="numeric" placeholder="Any" value={draft.min}
                onChange={(e) => setDraft({ ...draft, min: e.target.value.replace(/[^\d]/g, "") })} />
            </div>
            <div>
              <Label htmlFor="before" className="text-xs">Deadline on or before</Label>
              <Input id="before" type="date" value={draft.before} onChange={(e) => setDraft({ ...draft, before: e.target.value })} />
            </div>
            <div>
              <Label className="text-xs">Sort by</Label>
              <Select value={draft.sort} onValueChange={(v) => setDraft({ ...draft, sort: v })}>
                <SelectTrigger aria-label="Sort"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="deadline">Deadline (soonest)</SelectItem>
                  <SelectItem value="relevance">Best keyword match</SelectItem>
                  <SelectItem value="amount">Largest award</SelectItem>
                  <SelectItem value="newest">Newly added</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col justify-end gap-2 lg:col-span-2">
              <div className="flex items-center gap-2">
                <Switch id="national" checked={draft.national} onCheckedChange={(v) => setDraft({ ...draft, national: v })} />
                <Label htmlFor="national" className="text-xs font-normal">Include nationwide programs</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="unconfirmed" checked={draft.unconfirmed} onCheckedChange={(v) => setDraft({ ...draft, unconfirmed: v })} />
                <Label htmlFor="unconfirmed" className="text-xs font-normal">Also show listings not yet confirmed with the provider</Label>
              </div>
            </div>
            <div className="flex items-end gap-2 lg:col-span-2 lg:justify-end">
              <Button type="button" variant="ghost" onClick={reset}>Clear</Button>
              <Button type="submit" className="gradient-brand text-primary-foreground hover:opacity-90">
                <Search className="h-4 w-4 mr-1.5" />Search
              </Button>
            </div>
          </form>

          {zipInfo && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" />
              ZIP {zipInfo.zip}: {zipInfo.primary_county.name}, {zipInfo.state}
              {zipInfo.counties.length > 1 && ` (this ZIP also covers ${zipInfo.counties.slice(1).map((c) => c.name).join(", ")})`}
            </p>
          )}
          {zipUnknown && (
            <p className="text-xs text-destructive flex items-center gap-1.5" role="alert">
              <AlertTriangle className="h-3.5 w-3.5" />
              We couldn't find ZIP {zip} in Census data (PO-box-only ZIPs aren't mapped). Results aren't filtered by location; choose a state instead.
            </p>
          )}
        </CardContent>
      </Card>

      {search.isError ? (
        <Alert variant="destructive"><AlertDescription>Search failed: {(search.error as Error).message}</AlertDescription></Alert>
      ) : search.isLoading || waitingForZip ? (
        <div className="grid md:grid-cols-2 gap-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-40 bg-card rounded-lg animate-pulse" />)}</div>
      ) : (
        <>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span aria-live="polite">
              {total.toLocaleString()} {total === 1 ? "opportunity" : "opportunities"}
              {!applied.unconfirmed && " confirmed with the provider"}
              {search.isFetching && <Loader2 className="inline h-3.5 w-3.5 ml-2 animate-spin" />}
            </span>
            {pages > 1 && <span>Page {applied.page + 1} of {pages.toLocaleString()}</span>}
          </div>

          {total === 0 ? (
            <Card className="border-dashed border-2"><CardContent className="p-10 text-center text-muted-foreground space-y-2">
              <p>No opportunities match these filters.</p>
              <p className="text-xs">Try fewer filters{!applied.unconfirmed && ", or include listings not yet confirmed"}.</p>
            </CardContent></Card>
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {search.data!.items.map((o) => {
                const status = STATUS_META[o.verification_status];
                const award = formatAward(o);
                return (
                  <Link key={o.id} to={`/discover/${o.id}`} className="block">
                    <Card className="border-hairline hover:border-primary/40 hover:shadow-brand transition h-full">
                      <CardContent className="p-5 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="font-serif text-lg leading-tight line-clamp-2">{o.title}</h3>
                            <p className="text-sm text-muted-foreground mt-0.5">{o.provider_name ?? "Provider not published"}</p>
                          </div>
                          <Badge variant="outline" className={`${status.chip} shrink-0`} title={status.help}>{status.label}</Badge>
                        </div>
                        {o.summary && <p className="text-sm text-muted-foreground line-clamp-2">{o.summary}</p>}
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1"><DollarSign className="h-3 w-3" />{award ?? (o.opportunity_kind === "contract" ? "Value not published" : "Amount not published")}</span>
                          <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{deadlineText(o, today)}</span>
                          <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{geographyText(o)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className={o.opportunity_kind === "contract" ? "chip-amethyst" : "chip-muted"}>
                            {o.opportunity_kind === "contract" ? solicitationShort(o.solicitation_type) : categoryLabel(o.category)}
                          </Badge>
                          {o.opportunity_kind === "contract" && o.opportunity_number && (
                            <span className="text-[11px] text-muted-foreground">Ref {o.opportunity_number}</span>
                          )}
                          {o.source_categories.map((c) => (
                            <Badge key={c} variant="outline" className="chip-muted capitalize">{c}</Badge>
                          ))}
                          <span className="text-[11px] text-muted-foreground ml-auto">{o.completeness_score}% of details published</span>
                          {(o.legitimacy_risk === "medium" || o.legitimacy_risk === "high") && (
                            <Badge variant="outline" className="chip-ruby"><ShieldAlert className="h-3 w-3 mr-1" />Review warnings</Badge>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}

          {pages > 1 && (
            <div className="flex justify-center gap-2">
              <Button variant="outline" disabled={applied.page === 0} onClick={() => setParams(writeFilters({ ...applied, page: applied.page - 1 }))}>
                Previous
              </Button>
              <Button variant="outline" disabled={applied.page + 1 >= pages} onClick={() => setParams(writeFilters({ ...applied, page: applied.page + 1 }))}>
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
