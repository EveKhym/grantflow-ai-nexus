import { useCompanies } from "@/contexts/CompanyContext";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DocumentVault } from "@/components/DocumentVault";
import { Button } from "@/components/ui/button";
import { Building2 } from "lucide-react";

export default function Vault() {
  const { companies, activeCompany } = useCompanies();

  if (companies.length === 0) {
    return <Card className="max-w-lg mx-auto mt-12"><CardContent className="p-8 text-center space-y-3">
      <p>Add a company first to use the document vault.</p>
      <Button asChild><Link to="/companies">Add company</Link></Button>
    </CardContent></Card>;
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="font-serif text-3xl font-semibold">Document Vault</h1>
        <p className="text-muted-foreground text-sm mt-1">Securely store and control access to company documents.</p>
      </div>
      {activeCompany && (
        <Card className="border-hairline">
          <CardHeader><CardTitle className="font-serif text-lg flex items-center gap-2"><Building2 className="h-4 w-4 text-primary" />{activeCompany.name}</CardTitle></CardHeader>
          <CardContent><DocumentVault companyId={activeCompany.id} /></CardContent>
        </Card>
      )}
    </div>
  );
}
