// Funding profile for one organization or individual (§9.3): matching facts, official codes, Funding Readiness and the
// AI Business Profile Assistant. Each organization's profile is independent (D17); nothing is shared between them.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CheckCircle2, Circle, ExternalLink, Loader2, Plus, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { APPLICANT_TYPES, applicantLabel, safeUrl, US_STATES, type ZipResolution } from "@/lib/catalog";
import {
  acceptSuggestion, ALWAYS_CONFIRM_LABEL, type ApplicantProfile, type AssistantResult, type CodeRecommendations, CORE_REGISTRATIONS,
  emptyProfile, EMPLOYEE_BANDS, OWNERSHIP_OPTIONS, profileReadiness, provenanceOf, REGISTRATION_STATUS, type RegistrationCatalogRow,
  type Registrations, registrationsOf, type RegistrationStatus, REVENUE_BANDS, splitList, type Suggested, USER_TEXT_URL,
} from "@/lib/profile";

type Kind = "organization" | "individual";
const ORG_TYPES = APPLICANT_TYPES.filter((a) => !/government|district|higher_ed|housing|tribal_government/.test(a.value));

export function ApplicantProfileEditor({ companyId, kind: initialKind, website, onKindChange }: {
  companyId: string; kind: Kind; website: string | null; onKindChange?: () => void;
}) {
  const [kind, setKind] = useState<Kind>(initialKind);
  const [profile, setProfile] = useState<ApplicantProfile>(() => emptyProfile(companyId, initialKind));
  const [catalog, setCatalog] = useState<RegistrationCatalogRow[]>([]);
  const [codeTitles, setCodeTitles] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: p }, { data: cat }] = await Promise.all([
      supabase.from("applicant_profiles").select("*").eq("company_id", companyId).maybeSingle(),
      supabase.from("registration_catalog").select("*"),
    ]);
    setProfile(p ?? emptyProfile(companyId, initialKind));
    setCatalog(cat ?? []);
    setDirty(false);
    setLoading(false);
  }, [companyId, initialKind]);
  useEffect(() => { load(); }, [load]);

  // Titles for codes already on the profile, from the official lists.
  const codeKey = [...profile.naics_codes, ...profile.psc_codes].join(",");
  useEffect(() => {
    const naics = profile.naics_codes.filter((c) => !codeTitles[c]);
    const psc = profile.psc_codes.filter((c) => !codeTitles[c]);
    if (!naics.length && !psc.length) return;
    (async () => {
      const [{ data: n }, { data: s }] = await Promise.all([
        naics.length ? supabase.from("ref_naics").select("code,title").in("code", naics) : Promise.resolve({ data: [] }),
        psc.length ? supabase.from("ref_psc").select("code,title").in("code", psc) : Promise.resolve({ data: [] }),
      ]);
      setCodeTitles((t) => ({ ...t, ...Object.fromEntries([...(n ?? []), ...(s ?? [])].map((r) => [r.code, r.title])) }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeKey]);

  const update = (patch: Partial<ApplicantProfile>) => { setProfile((p) => ({ ...p, ...patch })); setDirty(true); };
  const readiness = useMemo(() => profileReadiness(profile, kind), [profile, kind]);
  const regs = registrationsOf(profile);

  const save = async () => {
    setSaving(true);
    const { updated_at, updated_by, ...row } = profile;
    if (row.award_min != null && row.award_max != null && row.award_min > row.award_max) {
      setSaving(false); toast.error("The smallest award can't be larger than the largest."); return;
    }
    const { error } = await supabase.from("applicant_profiles").upsert(row, { onConflict: "company_id" });
    setSaving(false);
    if (error) { toast.error(error.message.includes("row-level security") ? "Only organization admins can edit the funding profile." : error.message); return; }
    toast.success("Funding profile saved");
    setDirty(false);
    // Re-rank this organization's recommendations with the new profile. Best effort: the daily job catches up if this
    // is skipped (rate limit) or fails.
    void supabase.rpc("refresh_my_matches", { _company_id: companyId }).then(({ error: e }) => { if (e) console.warn("refresh_my_matches", e.message); });
  };

  const changeKind = async (k: Kind) => {
    const { error } = await supabase.from("companies").update({ profile_kind: k }).eq("id", companyId);
    if (error) { toast.error(error.message); return; }
    setKind(k);
    if (k === "individual" && !profile.applicant_types.includes("individual")) update({ applicant_types: [...profile.applicant_types, "individual"] });
    onKindChange?.();
  };

  const resolveZip = async (zip: string) => {
    if (!/^\d{5}$/.test(zip)) return;
    const { data } = await supabase.rpc("resolve_zip", { _zip: zip });
    const z = data as ZipResolution | null;
    if (!z?.state) { toast.error("ZIP code not found"); return; }
    update({ hq_zip: zip, hq_state: z.state, hq_county_fips: z.primary_county?.fips ?? null,
      states_served: profile.states_served.includes(z.state) ? profile.states_served : [...profile.states_served, z.state] });
    if (z.primary_county) toast.success(`${z.primary_county.name}, ${z.state}`);
  };

  if (loading) return <div className="h-64 animate-pulse bg-card rounded-lg" />;

  return (
    <div className="space-y-4" data-testid="funding-profile">
      <Card className="border-hairline">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <CardTitle className="text-base">Funding readiness</CardTitle>
              <CardDescription>What matching and eligibility checks use. Everything here stays private to this {kind === "individual" ? "profile" : "organization"}.</CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setAssistantOpen(true)}><Sparkles className="h-4 w-4 mr-1.5" />Fill from website</Button>
              <Button size="sm" onClick={save} disabled={!dirty || saving}>{saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Save profile</Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-3"><Progress value={readiness.score} className="h-2" /><span className="text-sm font-medium tabular-nums" data-testid="readiness-score">{readiness.score}%</span></div>
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
            {readiness.items.map((i) => (
              <li key={i.key} className="flex gap-2" data-testid={`readiness-${i.key}`} data-done={i.done}>
                {i.done ? <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" /> : <Circle className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />}
                <span><span className="font-medium">{i.label}</span>{!i.done && <span className="text-muted-foreground"> — {i.hint}</span>}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card className="border-hairline">
        <CardHeader className="pb-3"><CardTitle className="text-base">Who is applying</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <RadioGroup value={kind} onValueChange={(v) => changeKind(v as Kind)} className="flex gap-6">
            <label className="flex items-center gap-2"><RadioGroupItem value="organization" />An organization or business</label>
            <label className="flex items-center gap-2"><RadioGroupItem value="individual" />An individual (no business needed)</label>
          </RadioGroup>
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Applicant type</Label>
            <Prov p={profile} field="applicant_types" />
            <div className="grid sm:grid-cols-3 gap-2 mt-2">
              {(kind === "individual" ? APPLICANT_TYPES.filter((a) => ["individual", "independent_professional", "artist", "researcher", "student", "entrepreneur"].includes(a.value)) : ORG_TYPES).map((a) => (
                <label key={a.value} className="flex items-center gap-2">
                  <Checkbox checked={profile.applicant_types.includes(a.value)} onCheckedChange={(c) => update({ applicant_types: c ? [...profile.applicant_types, a.value] : profile.applicant_types.filter((x) => x !== a.value) })} />
                  {a.label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Ownership (self-declared)</Label>
            <p className="text-xs text-muted-foreground">Only what is true today. Certifications are tracked separately below and are never assumed from this.</p>
            <div className="grid sm:grid-cols-3 gap-2 mt-2">
              {OWNERSHIP_OPTIONS.map((o) => (
                <label key={o.value} className="flex items-center gap-2">
                  <Checkbox checked={profile.ownership.includes(o.value)} onCheckedChange={(c) => update({ ownership: c ? [...profile.ownership, o.value] : profile.ownership.filter((x) => x !== o.value) })} />
                  {o.label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Interested in</Label>
            <div className="flex gap-6 mt-2">
              {[["grant", "Grants"], ["contract", "Contracts & Projects"]].map(([v, l]) => (
                <label key={v} className="flex items-center gap-2">
                  <Checkbox checked={profile.interests.includes(v)} onCheckedChange={(c) => update({ interests: c ? [...profile.interests, v] : profile.interests.filter((x) => x !== v) })} />{l}
                </label>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-hairline">
        <CardHeader className="pb-3"><CardTitle className="text-base">Location and service area</CardTitle></CardHeader>
        <CardContent className="grid sm:grid-cols-3 gap-4 text-sm">
          <div><Label htmlFor="pf-zip">ZIP code</Label>
            <Input id="pf-zip" inputMode="numeric" maxLength={5} defaultValue={profile.hq_zip ?? ""} onBlur={(e) => resolveZip(e.target.value.trim())} placeholder="98101" /></div>
          <div><Label htmlFor="pf-city">City</Label>
            <Input id="pf-city" value={profile.hq_city ?? ""} onChange={(e) => update({ hq_city: e.target.value || null })} /></div>
          <div><Label>State</Label>
            <Select value={profile.hq_state ?? ""} onValueChange={(v) => update({ hq_state: v })}>
              <SelectTrigger><SelectValue placeholder="State" /></SelectTrigger>
              <SelectContent>{US_STATES.map((s) => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="sm:col-span-3"><Label htmlFor="pf-states">States served (2-letter codes, comma separated)</Label>
            <Input id="pf-states" key={profile.states_served.join(",")} defaultValue={profile.states_served.join(", ")}
              onBlur={(e) => update({ states_served: splitList(e.target.value.toUpperCase()).filter((s) => US_STATES.some((u) => u.code === s)) })} /></div>
          <div className="sm:col-span-3"><Label htmlFor="pf-cities">Cities served</Label>
            <Input id="pf-cities" key={profile.cities_served.join("|")} defaultValue={profile.cities_served.join(", ")} onBlur={(e) => update({ cities_served: splitList(e.target.value) })} /></div>
          {profile.hq_county_fips && <p className="sm:col-span-3 text-xs text-muted-foreground">County (from ZIP): FIPS {profile.hq_county_fips}</p>}
        </CardContent>
      </Card>

      <Card className="border-hairline">
        <CardHeader className="pb-3"><CardTitle className="text-base">{kind === "individual" ? "What you do" : "Services, programs and focus"}</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div><Label htmlFor="pf-services">Active services and programs</Label><Prov p={profile} field="services_summary" />
            <Textarea id="pf-services" rows={5} maxLength={4000} value={profile.services_summary ?? ""} onChange={(e) => update({ services_summary: e.target.value || null })}
              placeholder="What you provide today. One per line." /></div>
          <div><Label htmlFor="pf-planned">Planned services (not yet offered)</Label><Prov p={profile} field="planned_services" />
            <Textarea id="pf-planned" rows={3} maxLength={4000} value={profile.planned_services ?? ""} onChange={(e) => update({ planned_services: e.target.value || null })}
              placeholder="Kept separate so matching never treats them as current capabilities." /></div>
          <ListInput label="Focus areas" p={profile} field="focus_areas" onChange={(v) => update({ focus_areas: v })} />
          <ListInput label="Populations served" p={profile} field="populations_served" onChange={(v) => update({ populations_served: v })} />
          {kind === "organization" && <ListInput label="Capabilities (equipment, facilities, staff skills)" p={profile} field="capabilities" onChange={(v) => update({ capabilities: v })} />}
          <div className="grid sm:grid-cols-4 gap-4">
            <div><Label htmlFor="pf-min">Smallest award worth pursuing ($)</Label>
              <Input id="pf-min" type="number" min={0} value={profile.award_min ?? ""} onChange={(e) => update({ award_min: e.target.value ? Number(e.target.value) : null })} /></div>
            <div><Label htmlFor="pf-max">Largest award ($)</Label>
              <Input id="pf-max" type="number" min={0} value={profile.award_max ?? ""} onChange={(e) => update({ award_max: e.target.value ? Number(e.target.value) : null })} /></div>
            {kind === "organization" && <>
              <div><Label>Employees</Label>
                <Select value={profile.employee_band ?? ""} onValueChange={(v) => update({ employee_band: v })}>
                  <SelectTrigger><SelectValue placeholder="Not set" /></SelectTrigger>
                  <SelectContent>{EMPLOYEE_BANDS.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                </Select></div>
              <div><Label>Annual revenue</Label>
                <Select value={profile.revenue_band ?? ""} onValueChange={(v) => update({ revenue_band: v })}>
                  <SelectTrigger><SelectValue placeholder="Not set" /></SelectTrigger>
                  <SelectContent>{REVENUE_BANDS.map((b) => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>)}</SelectContent>
                </Select></div>
            </>}
          </div>
        </CardContent>
      </Card>

      {kind === "organization" && (
        <CodePicker profile={profile} titles={codeTitles} onChange={(patch, titles) => { update(patch); setCodeTitles((t) => ({ ...t, ...titles })); }} />
      )}

      <Card className="border-hairline" data-testid="registrations">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Registrations and certifications</CardTitle>
          <CardDescription>Track status only. Identifiers (EIN, UEI, UBI, CAGE) stay in your documents, not here. Every link goes to the official issuer.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border text-sm">
          {sortCatalog(catalog, kind).map((r) => (
            <div key={r.key} className="py-3 flex items-start justify-between gap-4 flex-wrap" data-testid={`reg-${r.key}`}>
              <div className="min-w-0 max-w-xl">
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-muted-foreground">{r.applies_to} · {r.cost} · {r.typical_time}{r.renewal ? ` · ${r.renewal}` : ""}</div>
                {safeUrl(r.official_url) && <a href={safeUrl(r.official_url)!} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1 mt-1">{r.issuer}<ExternalLink className="h-3 w-3" /></a>}
              </div>
              <Select value={regs[r.key]?.status ?? "unknown"} onValueChange={(v) => update({ registrations: { ...regs, [r.key]: { ...(regs[r.key] ?? {}), status: v as RegistrationStatus } } as Registrations })}>
                <SelectTrigger className="w-40" aria-label={`${r.name} status`}><SelectValue /></SelectTrigger>
                <SelectContent>{REGISTRATION_STATUS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex justify-end"><Button onClick={save} disabled={!dirty || saving}>{saving && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Save profile</Button></div>

      <AssistantDialog open={assistantOpen} onOpenChange={setAssistantOpen} companyId={companyId} website={website}
        onAccept={(next, titles) => { setProfile(next(profile)); setCodeTitles((t) => ({ ...t, ...titles })); setDirty(true); }} />
    </div>
  );
}

function sortCatalog(catalog: RegistrationCatalogRow[], kind: Kind) {
  const order = (k: string) => { const i = CORE_REGISTRATIONS.indexOf(k); return i < 0 ? 100 : i; };
  const rows = kind === "individual" ? catalog.filter((r) => ["login_gov", "grants_gov"].includes(r.key)) : catalog;
  return [...rows].sort((a, b) => order(a.key) - order(b.key) || a.name.localeCompare(b.name));
}

function Prov({ p, field }: { p: ApplicantProfile; field: string }) {
  const v = provenanceOf(p, field);
  if (!v) return null;
  const label = v.source === "website" ? "From your website" : v.source === "ai_suggestion" ? "AI-recommended" : v.source === "founder" ? "Founder-provided" : "You entered";
  return (
    <span className="ml-2 text-[11px] text-muted-foreground" title={v.quote ? `“${v.quote}”` : undefined}>
      {label}{v.confirmed ? ", confirmed" : ", not yet confirmed"}
      {v.citation && safeUrl(v.citation) && <> · <a href={safeUrl(v.citation)!} target="_blank" rel="noopener noreferrer" className="hover:underline">source</a></>}
    </span>
  );
}

function ListInput({ label, p, field, onChange }: { label: string; p: ApplicantProfile; field: "focus_areas" | "populations_served" | "capabilities"; onChange: (v: string[]) => void }) {
  const id = `pf-${field}`;
  return (
    <div><Label htmlFor={id}>{label}</Label><Prov p={p} field={field} />
      <Input id={id} key={p[field].join("|")} defaultValue={p[field].join(", ")} onBlur={(e) => onChange(splitList(e.target.value))} placeholder="Comma separated" /></div>
  );
}

function CodePicker({ profile, titles, onChange }: {
  profile: ApplicantProfile; titles: Record<string, string>;
  onChange: (patch: Partial<ApplicantProfile>, titles: Record<string, string>) => void;
}) {
  const [recs, setRecs] = useState<CodeRecommendations | null>(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState("");
  const description = [profile.services_summary, profile.capabilities.join(", "), profile.focus_areas.join(", ")].filter(Boolean).join(". ");

  const recommend = async () => {
    if (description.trim().length < 3) { toast.error("Describe your services first; codes are recommended from them."); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("recommend_classification_codes", { _description: description, _limit: 12 });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setRecs(data as CodeRecommendations);
  };
  const add = (field: "naics_codes" | "psc_codes", code: string, title: string) => {
    if (profile[field].includes(code)) return;
    onChange({ [field]: [...profile[field], code] } as Partial<ApplicantProfile>, { [code]: title });
  };
  const remove = (field: "naics_codes" | "psc_codes", code: string) => onChange({ [field]: profile[field].filter((c) => c !== code) } as Partial<ApplicantProfile>, {});
  const addManual = async () => {
    const code = manual.trim().toUpperCase();
    if (/^\d{6}$/.test(code)) {
      const { data } = await supabase.from("ref_naics").select("code,title,level").eq("code", code).maybeSingle();
      if (!data || data.level !== 6) { toast.error(`${code} isn't a 6-digit 2022 NAICS code`); return; }
      add("naics_codes", data.code, data.title);
    } else if (/^[A-Z0-9]{4}$/.test(code)) {
      const { data } = await supabase.from("ref_psc").select("code,title").eq("code", code).maybeSingle();
      if (!data) { toast.error(`${code} isn't an official Product and Service Code`); return; }
      add("psc_codes", data.code, data.title);
    } else { toast.error("Enter a 6-digit NAICS code or a 4-character PSC code"); return; }
    setManual("");
  };

  return (
    <Card className="border-hairline" data-testid="codes">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Classification codes</CardTitle>
        <CardDescription>NAICS (U.S. Census Bureau, 2022) and federal Product and Service Codes. Only official codes can be saved.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {(["naics_codes", "psc_codes"] as const).map((f) => (
          <div key={f}>
            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1.5">{f === "naics_codes" ? "NAICS" : "PSC"}<Prov p={profile} field={f} /></div>
            {profile[f].length === 0 ? <p className="text-muted-foreground italic">None yet</p> : (
              <div className="flex flex-wrap gap-2">{profile[f].map((c) => (
                <Badge key={c} variant="secondary" className="gap-1.5 font-normal">
                  <span className="font-mono">{c}</span>{titles[c] && <span>{titles[c]}</span>}
                  <button aria-label={`Remove ${c}`} onClick={() => remove(f, c)}><X className="h-3 w-3" /></button>
                </Badge>))}</div>
            )}
          </div>
        ))}
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={recommend} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1.5" />}Recommend codes from my services</Button>
          <Input className="w-44 h-9" placeholder="Add code, e.g. 541611" value={manual} onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addManual()} aria-label="Add a code" />
          <Button variant="ghost" size="sm" onClick={addManual}><Plus className="h-4 w-4 mr-1" />Add</Button>
        </div>
        {recs && (
          <div className="rounded-md border border-border p-3 space-y-3" data-testid="code-recommendations">
            <p className="text-xs text-muted-foreground">Ranked by how many official index entries match your description. Check each against your actual work before adding.</p>
            {recs.naics.length === 0 && recs.psc.length === 0 && <p>No matches. Try describing your services in plainer words.</p>}
            {recs.naics.slice(0, 10).map((r) => (
              <div key={r.code} className="flex items-start justify-between gap-3">
                <div><span className="font-mono">{r.code}</span> {r.title}
                  {r.evidence?.length ? <div className="text-xs text-muted-foreground">Census index: {r.evidence.join("; ")}</div> : null}</div>
                <Button size="sm" variant="ghost" disabled={profile.naics_codes.includes(r.code)} onClick={() => add("naics_codes", r.code, r.title)}>{profile.naics_codes.includes(r.code) ? "Added" : "Add"}</Button>
              </div>
            ))}
            {recs.psc.length > 0 && <div className="text-xs uppercase tracking-wider text-muted-foreground pt-1">Product and Service Codes</div>}
            {recs.psc.slice(0, 6).map((r) => (
              <div key={r.code} className="flex items-start justify-between gap-3">
                <div><span className="font-mono">{r.code}</span> {r.title}</div>
                <Button size="sm" variant="ghost" disabled={profile.psc_codes.includes(r.code)} onClick={() => add("psc_codes", r.code, r.title)}>{profile.psc_codes.includes(r.code) ? "Added" : "Add"}</Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type SuggestionPick = { id: string; field: Parameters<typeof acceptSuggestion>[1]; value: string; evidence: Suggested["evidence"] | null; label: string; codeTitle?: string; reason?: string };

function picksFrom(r: AssistantResult): SuggestionPick[] {
  const s = r.suggestions;
  const out: SuggestionPick[] = [];
  const push = (field: SuggestionPick["field"], label: string, list: Suggested[] | undefined, map: (v: string) => string = (v) => v) =>
    (list ?? []).forEach((x, i) => out.push({ id: `${field}:${i}`, field, value: map(x.value), evidence: x.evidence, label: label === "Applicant type" ? applicantLabel(x.value) : x.value }));
  push("services_summary", "Active service", s.services_active);
  push("planned_services", "Planned service", s.services_planned);
  push("focus_areas", "Focus area", s.focus_areas);
  push("populations_served", "Population served", s.populations_served);
  // Only cities can be stored as text; counties and states are set from the ZIP / states fields (FIPS and 2-letter codes).
  push("cities_served", "Service area", (s.service_areas ?? []).filter((a) => !/county|counties|state|nationwide|united states|region/i.test(a.value)));
  push("applicant_types", "Applicant type", s.applicant_types);
  push("ownership", "Ownership", s.ownership_claims);
  if (s.hq_city) push("hq_city", "City", [s.hq_city]);
  if (s.hq_state) push("hq_state", "State", [s.hq_state]);
  r.naics.forEach((c) => out.push({ id: `naics:${c.code}`, field: "naics_codes", value: c.code, evidence: null, label: `${c.code} ${c.title}`, codeTitle: c.title, reason: c.reason }));
  r.psc.forEach((c) => out.push({ id: `psc:${c.code}`, field: "psc_codes", value: c.code, evidence: null, label: `${c.code} ${c.title}`, codeTitle: c.title, reason: c.reason }));
  return out;
}

const GROUP_LABEL: Record<string, string> = {
  services_summary: "Active services", planned_services: "Planned services (not yet offered)", focus_areas: "Focus areas",
  populations_served: "Populations served", cities_served: "Service areas", applicant_types: "Applicant type", ownership: "Ownership (stated on the site)",
  hq_city: "Headquarters", hq_state: "Headquarters", naics_codes: "NAICS codes (official list)", psc_codes: "Product and Service Codes (official list)",
};

function AssistantDialog({ open, onOpenChange, companyId, website, onAccept }: {
  open: boolean; onOpenChange: (o: boolean) => void; companyId: string; website: string | null;
  onAccept: (apply: (p: ApplicantProfile) => ApplicantProfile, titles: Record<string, string>) => void;
}) {
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AssistantResult | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const picks = useMemo(() => (result ? picksFrom(result) : []), [result]);

  const run = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("profile-assistant", { body: { company_id: companyId, pasted_text: pasted || undefined } });
    setBusy(false);
    const msg = (data as { error?: string } | null)?.error ?? error?.message;
    if (msg) { toast.error(msg); return; }
    setResult(data as AssistantResult);
    setPicked(new Set());
  };
  const accept = () => {
    const chosen = picks.filter((p) => picked.has(p.id));
    const titles = Object.fromEntries(chosen.filter((c) => c.codeTitle).map((c) => [c.value, c.codeTitle!]));
    onAccept((p) => chosen.reduce((acc, c) => acceptSuggestion(acc, c.field, c.value, c.evidence, undefined, c.field.endsWith("_codes") ? "ai_suggestion" : "user"), p), titles);
    toast.success(`${chosen.length} suggestion(s) added. Review, then save the profile.`);
    onOpenChange(false);
  };
  const groups = picks.reduce<Record<string, SuggestionPick[]>>((g, p) => { (g[p.field] ??= []).push(p); return g; }, {});

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Fill the profile from your website</DialogTitle>
          <DialogDescription>
            Reads {website ? <span className="font-medium">{website}</span> : "the text you paste"} and suggests facts, each with the exact words it came from.
            Nothing is saved until you accept it and save the profile. Identifiers, revenue, certifications and licenses are never guessed.
          </DialogDescription>
        </DialogHeader>
        {!result ? (
          <div className="space-y-3 text-sm">
            <div><Label htmlFor="pa-text">Optional: paste your About or capability statement text</Label>
              <Textarea id="pa-text" rows={5} maxLength={20000} value={pasted} onChange={(e) => setPasted(e.target.value)}
                placeholder="Useful when your website only shows content in the browser, or has no website." /></div>
            {!website && !pasted && <p className="text-muted-foreground">No website is on file. Add one under Edit, or paste text above.</p>}
          </div>
        ) : (
          <div className="space-y-4 text-sm" data-testid="assistant-result">
            <p className="text-muted-foreground">Read {result.pages_read.length} page(s){result.pages_skipped.length ? `; skipped ${result.pages_skipped.length}` : ""}.</p>
            {(result.suggestions.service_areas ?? []).some((a) => /county|counties|state|nationwide|united states|region/i.test(a.value)) && (
              <p className="text-xs text-muted-foreground">Your site also mentions {(result.suggestions.service_areas ?? []).filter((a) => /county|counties|state|nationwide|united states|region/i.test(a.value)).map((a) => a.value).join(", ")}. Set counties and states in the Location section.</p>
            )}
            {result.pages_skipped.map((s) => <p key={s.url + s.reason} className="text-xs text-amber-700 dark:text-amber-400">{s.url === USER_TEXT_URL ? "Pasted text" : s.url}: {s.reason}</p>)}
            {picks.length === 0 && <p>No facts could be verified from the pages read. Paste your About text and try again.</p>}
            {Object.entries(groups).map(([field, list]) => (
              <div key={field}>
                <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1">{GROUP_LABEL[field] ?? field}</div>
                {list.map((p) => (
                  <label key={p.id} className="flex items-start gap-2 py-1">
                    <Checkbox checked={picked.has(p.id)} onCheckedChange={(c) => setPicked((s) => { const n = new Set(s); if (c) n.add(p.id); else n.delete(p.id); return n; })} className="mt-0.5" />
                    <span>
                      <span className="font-medium">{p.label}</span>
                      {p.evidence && <span className="block text-xs text-muted-foreground">“{p.evidence.quote}” — {p.evidence.url === USER_TEXT_URL ? "your pasted text" : p.evidence.url}</span>}
                      {p.reason && <span className="block text-xs text-muted-foreground">{p.reason}</span>}
                    </span>
                  </label>
                ))}
              </div>
            ))}
            <div className="rounded-md bg-muted/50 p-3">
              <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1">Needs your confirmation</div>
              <p className="text-xs">{result.needs_confirmation.map((k) => ALWAYS_CONFIRM_LABEL[k] ?? k).join(" · ")}</p>
            </div>
            {result.suggestions.dropped.length > 0 && <p className="text-xs text-muted-foreground">{result.suggestions.dropped.length} AI suggestion(s) were discarded because the quoted words weren't found on your pages.</p>}
          </div>
        )}
        <DialogFooter>
          {!result ? (
            <Button onClick={run} disabled={busy || (!website && !pasted.trim())}>{busy && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Read and suggest</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setResult(null)}>Start over</Button>
              <Button onClick={accept} disabled={picked.size === 0}>Add {picked.size} to profile</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
