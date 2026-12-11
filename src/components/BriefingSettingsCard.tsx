import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { deviceTimeZone, formatInZone, otherTimeZones, timeChoices, US_TIME_ZONES } from "@/lib/briefing";

type Schedule = { timezone: string; local_time: string; email: boolean; next_at: string; last?: { date: string; status: string; sent_at: string | null; error: string | null } | null };

/** Daily briefing delivery time, in the subscriber's own time zone (§9.5). The database handles daylight saving. */
export function BriefingSettingsCard() {
  const { user } = useAuth();
  const [s, setS] = useState<Schedule | null>(null);
  const [draft, setDraft] = useState<{ timezone: string; local_time: string; email: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const others = useMemo(() => otherTimeZones(), []);
  const device = deviceTimeZone();
  const times = useMemo(() => timeChoices(), []);

  const load = async () => {
    const { data, error } = await supabase.rpc("my_briefing_schedule");
    if (error || !data) return;
    const v = data as unknown as Schedule;
    setS(v);
    setDraft({ timezone: v.timezone, local_time: v.local_time, email: v.email });
  };
  useEffect(() => { if (user) void load(); }, [user]);

  const dirty = !!s && !!draft && (draft.timezone !== s.timezone || draft.local_time !== s.local_time || draft.email !== s.email);
  const save = async () => {
    if (!user || !draft) return;
    setSaving(true);
    const { error } = await supabase.from("profiles")
      .update({ briefing_timezone: draft.timezone, briefing_local_time: draft.local_time, briefing_email: draft.email }).eq("id", user.id);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Briefing schedule saved");
    await load();
  };

  return (
    <Card data-testid="briefing-settings">
      <CardHeader>
        <CardTitle className="font-serif text-lg">Daily briefing</CardTitle>
        <CardDescription>Each morning Synara refreshes listings, re-checks deadlines and re-ranks your matches, then sends the briefing at the time you choose.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!draft ? <p className="text-muted-foreground">Loading…</p> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="briefing-time">Delivery time</Label>
                <Select value={draft.local_time} onValueChange={(v) => setDraft({ ...draft, local_time: v })}>
                  <SelectTrigger id="briefing-time" aria-label="Delivery time"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    {!times.some((t) => t.value === draft.local_time) && <SelectItem value={draft.local_time}>{draft.local_time}</SelectItem>}
                    {times.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="briefing-tz">Time zone</Label>
                <Select value={draft.timezone} onValueChange={(v) => setDraft({ ...draft, timezone: v })}>
                  <SelectTrigger id="briefing-tz" aria-label="Time zone"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    <SelectGroup><SelectLabel>United States</SelectLabel>
                      {US_TIME_ZONES.map((z) => <SelectItem key={z.value} value={z.value}>{z.label}</SelectItem>)}
                    </SelectGroup>
                    <SelectGroup><SelectLabel>Other</SelectLabel>
                      {others.map((z) => <SelectItem key={z} value={z}>{z.replace(/_/g, " ")}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {device && device !== draft.timezone && (
                  <button type="button" className="text-xs text-primary hover:underline" onClick={() => setDraft({ ...draft, timezone: device })}>
                    Use this device's time zone ({device.replace(/_/g, " ")})
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="briefing-email" checked={draft.email} onCheckedChange={(v) => setDraft({ ...draft, email: v })} />
              <Label htmlFor="briefing-email">Email me the briefing (it is always on the Recommendations page)</Label>
            </div>
            {s && (
              <p className="text-muted-foreground" data-testid="briefing-next">
                Next briefing: <span className="text-foreground font-medium">{formatInZone(s.next_at, s.timezone)}</span>
                {s.last && <> · last: {s.last.date} ({s.last.status === "sent" ? "emailed" : s.last.status === "skipped" ? "in the app only" : s.last.status})</>}
              </p>
            )}
            <Button onClick={save} disabled={!dirty || saving}>{saving ? "Saving…" : "Save schedule"}</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
