import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ArrowUpRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { THEMES, useTheme } from "@/contexts/ThemeContext";
import { useSubscription } from "@/hooks/useSubscription";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { tierChip } from "@/lib/statusStyles";
import { PLANS_URL } from "@/lib/plans";

const INTEGRATIONS = [
  "GrantWatch", "Grants.gov", "SAM.gov", "Google Drive", "Dropbox", "Gmail", "Zapier", "Stripe", "Twilio SMS",
];

export default function Settings() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const { planTier, status, loading, refresh } = useSubscription();
  const { isAdmin } = usePlatformAdmin();

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Settings</h1>
        <p className="text-muted-foreground text-sm mt-1">Account and integration preferences.</p>
      </div>

      <Card>
        <CardHeader><CardTitle className="font-serif text-lg">Appearance</CardTitle><CardDescription>Pick the display mode that's most comfortable for your screen.</CardDescription></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {THEMES.map(t => (
            <button
              key={t.value}
              type="button"
              onClick={() => setTheme(t.value)}
              className={`text-left rounded-lg border p-3 transition-all hover:border-primary/60 hover:shadow-card ${theme === t.value ? "border-primary ring-2 ring-primary/30" : "border-border"}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{t.label}</span>
                {theme === t.value && <Badge variant="outline" className="text-[10px]">Active</Badge>}
              </div>
              <p className="text-xs text-muted-foreground mt-1">{t.description}</p>
            </button>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="font-serif text-lg">Account</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Email</span><span>{user?.email}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">User ID</span><span className="font-mono text-xs">{user?.id?.slice(0,8)}...</span></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-lg">Subscription</CardTitle>
          <CardDescription>{isAdmin ? "Your internal admin access does not require a client subscription." : "Billing, invoices, and plan changes are managed by our checkout partner."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Plan</span>
            <Badge variant="outline" className={tierChip(planTier)}>{isAdmin ? "Internal admin" : planTier === "none" ? "No plan" : planTier}</Badge>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Status</span>
            <span className="capitalize">{isAdmin ? "Access included" : loading ? "Checking…" : status}</span>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {!isAdmin && (
              <Button asChild size="sm" variant="outline">
                <a href={PLANS_URL} target="_blank" rel="noopener noreferrer">
                  Manage or change plan <ArrowUpRight className="ml-1.5 h-3.5 w-3.5" />
                </a>
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={refresh} disabled={loading}>Refresh status</Button>
          </div>
        </CardContent>
      </Card>




      <Card>
        <CardHeader><CardTitle className="font-serif text-lg">Integrations</CardTitle><CardDescription>Coming soon — connect external services to import grants and sync data.</CardDescription></CardHeader>
        <CardContent className="grid grid-cols-2 gap-3">
          {INTEGRATIONS.map(name => (
            <div key={name} className="flex items-center justify-between p-3 rounded-md border border-hairline opacity-60">
              <span className="text-sm">{name}</span>
              <Badge variant="outline" className="text-xs">Soon</Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="border-brand">
        <CardHeader><CardTitle className="font-serif text-lg flex items-center justify-between">SynthCore OS Connection<Badge variant="outline">Disabled</Badge></CardTitle><CardDescription>Future connection point. Will become available in a later release.</CardDescription></CardHeader>
        <CardContent className="flex items-center justify-between">
          <Label htmlFor="synthcore">Connect to SynthCore OS</Label>
          <Switch id="synthcore" disabled />
        </CardContent>
      </Card>
    </div>
  );
}
