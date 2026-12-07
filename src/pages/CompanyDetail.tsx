import { useEffect, useState } from "react";
import { safeExternalLink } from "@/lib/url";
import { useParams, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useCompanies, type Company } from "@/contexts/CompanyContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, Pencil, Trash2, Building2 } from "lucide-react";
import { CompanyDialog } from "@/components/CompanyDialog";
import { DocumentVault } from "@/components/DocumentVault";
import { CompanyTeam } from "@/components/CompanyTeam";
import { CompanyGrantsList } from "@/components/CompanyGrantsList";
import { AutoImportSettings } from "@/components/AutoImportSettings";
import { ApplicantProfileEditor } from "@/components/ApplicantProfileEditor";
import { BusinessProfileReview } from "@/components/BusinessProfileReview";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useCompanyRole } from "@/hooks/useCompanyRole";
import { canEditBusinessProfile } from "@/lib/businessProfile";

export default function CompanyDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { refresh } = useCompanies();
  const { role, loading: roleLoading } = useCompanyRole(id);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    const { data } = await supabase.from("companies").select("*").eq("id", id).maybeSingle();
    setCompany(data as Company);
    setLoading(false);
  };
  useEffect(() => { load(); }, [id]);

  const handleDelete = async () => {
    if (!company) return;
    const { error } = await supabase.from("companies").delete().eq("id", company.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Company deleted");
    await refresh();
    navigate("/companies");
  };

  if (loading) return <div className="h-64 animate-pulse bg-card rounded-lg" />;
  if (!company) return (
    <Card className="max-w-lg mx-auto mt-12">
      <CardContent className="p-8 text-center space-y-3">
        <p>Company not found or you don't have access.</p>
        <Button asChild><Link to="/companies">Back to companies</Link></Button>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6 max-w-6xl">
      <Button asChild variant="ghost" size="sm"><Link to="/companies"><ArrowLeft className="h-4 w-4 mr-1.5" />All companies</Link></Button>

      <Card className="border-brand shadow-elegant overflow-hidden">
        <div className="h-1 gradient-brand" />
        <CardHeader>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex items-start gap-4">
              <div className="h-12 w-12 rounded-lg gradient-brand flex items-center justify-center shrink-0 shadow-brand">
                <Building2 className="h-6 w-6 text-primary-foreground" />
              </div>
              <div>
                <CardTitle className="font-serif text-3xl">{company.name}</CardTitle>
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  {company.profile_kind === "individual" ? <Badge variant="outline">Individual</Badge> : <Badge variant="outline" className="capitalize">{company.entity_type.replace("_", " ")}</Badge>}
                  {company.ein && <Badge variant="secondary">EIN: {company.ein}</Badge>}
                  {(company.focus_categories ?? []).map((c) => <Badge key={c} className="bg-primary/10 text-primary border-primary/20">{c}</Badge>)}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}><Pencil className="h-4 w-4 mr-1.5" />Edit</Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" className="text-destructive hover:text-destructive"><Trash2 className="h-4 w-4 mr-1.5" />Delete</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this company?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This permanently removes the company and all related grants, documents, and tasks. This cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </CardHeader>
      </Card>

      <Tabs defaultValue="funding">
        <TabsList>
          <TabsTrigger value="funding">Funding profile</TabsTrigger>
          <TabsTrigger value="profile">Contact &amp; mission</TabsTrigger>
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="grants">Grants</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="space-y-3">
          <Card>
            <CardContent className="grid md:grid-cols-2 gap-x-6 gap-y-4 p-6 text-sm">
              <Field label="Founder / owner" value={company.founder_name} />
              <Field label="EIN" value={company.ein} />
              <Field label="Contact email" value={company.contact_email} />
              <Field label="Phone" value={company.phone} />
              <Field label="Website" value={company.website} link />
              <Field label="Address" value={company.address} className="md:col-span-2" />
              <Field label="Mission" value={company.mission} className="md:col-span-2" />
              <Field label="Programs" value={company.programs} className="md:col-span-2" />
              <Field label="Target population" value={company.target_population} />
              <Field label="Funding needs" value={company.funding_needs} />
            </CardContent>
          </Card>
          <BusinessProfileReview
            companyId={company.id}
            value={company.profile_data}
            niche={company.niche}
            ein={company.ein}
            canEdit={!roleLoading && canEditBusinessProfile(role)}
            onEdit={() => setEditOpen(true)}
            onSaved={load}
          />
          <AutoImportSettings
            companyId={company.id}
            enabled={company.auto_import_enabled ?? true}
            minScore={company.auto_import_min_score ?? 70}
            onSaved={load}
          />
        </TabsContent>

        <TabsContent value="funding">
          <ApplicantProfileEditor companyId={company.id} kind={company.profile_kind === "individual" ? "individual" : "organization"}
            website={safeExternalLink(company.website ?? "") ?? null} onKindChange={refresh} />
        </TabsContent>

        <TabsContent value="documents"><DocumentVault companyId={company.id} /></TabsContent>
        <TabsContent value="grants"><CompanyGrantsList companyId={company.id} /></TabsContent>
        <TabsContent value="team"><CompanyTeam companyId={company.id} ownerId={company.owner_id} /></TabsContent>
      </Tabs>

      <CompanyDialog open={editOpen} onOpenChange={setEditOpen} company={company} onSaved={() => { load(); refresh(); }} />
    </div>
  );
}

function Field({ label, value, link, className }: { label: string; value: string | null | undefined; link?: boolean; className?: string }) {
  return (
    <div className={className}>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1">
        {value ? (link && safeExternalLink(value) ? <a href={safeExternalLink(value)!} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{value}</a> : value) : <span className="text-muted-foreground italic">Not set</span>}
      </div>
    </div>
  );
}
