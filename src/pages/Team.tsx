import { useCompanies } from "@/contexts/CompanyContext";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CompanyTeam } from "@/components/CompanyTeam";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Team() {
  const { companies, activeCompany } = useCompanies();

  if (companies.length === 0) {
    return <Card className="max-w-lg mx-auto mt-12"><CardContent className="p-8 text-center space-y-3">
      <p>Add a company first to manage team members.</p>
      <Button asChild><Link to="/companies">Add company</Link></Button>
    </CardContent></Card>;
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Team</h1>
        <p className="text-muted-foreground text-sm mt-1">Manage members and roles for the active company.</p>
      </div>
      {activeCompany && (
        <Card className="border-hairline">
          <CardHeader><CardTitle className="font-serif text-lg flex items-center gap-2"><Building2 className="h-4 w-4 text-primary" />{activeCompany.name}</CardTitle></CardHeader>
          <CardContent><CompanyTeam companyId={activeCompany.id} ownerId={activeCompany.owner_id} /></CardContent>
        </Card>
      )}
    </div>
  );
}
