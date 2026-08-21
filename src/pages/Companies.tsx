import { useState } from "react";
import { Link } from "react-router-dom";
import { useCompanies } from "@/contexts/CompanyContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Building2, Plus, ArrowRight } from "lucide-react";
import { CompanyDialog } from "@/components/CompanyDialog";

export default function Companies() {
  const { companies, loading, refresh } = useCompanies();
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Companies & Organizations</h1>
          <p className="text-muted-foreground text-sm mt-1">Manage all entities you apply for grants under.</p>
        </div>
        <Button onClick={() => setOpen(true)} className="gradient-brand text-primary-foreground hover:opacity-90">
          <Plus className="h-4 w-4 mr-1.5" />New company
        </Button>
      </div>

      {loading ? (
        <div className="grid md:grid-cols-2 gap-3">
          {Array.from({length:4}).map((_,i)=> <div key={i} className="h-28 bg-card rounded-lg animate-pulse" />)}
        </div>
      ) : companies.length === 0 ? (
        <Card className="border-dashed border-2">
          <CardContent className="p-12 text-center space-y-3">
            <div className="mx-auto h-12 w-12 rounded-lg bg-muted flex items-center justify-center">
              <Building2 className="h-6 w-6 text-primary" />
            </div>
            <h3 className="font-serif text-xl">No companies yet</h3>
            <p className="text-sm text-muted-foreground">Add your first company to start tracking grants and documents.</p>
            <Button onClick={() => setOpen(true)} className="gradient-brand text-primary-foreground hover:opacity-90">
              <Plus className="h-4 w-4 mr-1.5" />Add company
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {companies.map((c) => (
            <Link key={c.id} to={`/companies/${c.id}`}>
              <Card className="border-hairline hover:border-primary/40 hover:shadow-brand transition cursor-pointer h-full">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-serif text-xl truncate">{c.name}</h3>
                      <Badge variant="outline" className="mt-1 text-xs capitalize">{c.entity_type.replace("_", " ")}</Badge>
                      {c.mission && <p className="text-sm text-muted-foreground mt-3 line-clamp-2">{c.mission}</p>}
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <CompanyDialog open={open} onOpenChange={setOpen} onSaved={refresh} />
    </div>
  );
}
