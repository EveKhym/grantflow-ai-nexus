import { useCompanies } from "@/contexts/CompanyContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "./ui/button";

export function CompanySwitcher() {
  const { companies, activeCompany, setActiveCompanyId, loading } = useCompanies();

  if (loading) return <div className="text-xs text-muted-foreground">Loading...</div>;

  if (companies.length === 0) {
    return (
      <Button asChild size="sm" variant="outline">
        <Link to="/companies"><Building2 className="h-4 w-4 mr-1.5" />Add your first company</Link>
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Building2 className="h-4 w-4 text-primary" />
      <Select value={activeCompany?.id ?? ""} onValueChange={setActiveCompanyId}>
        <SelectTrigger className="h-8 min-w-[180px] max-w-[260px] text-sm border-hairline bg-card">
          <SelectValue placeholder="Select company" />
        </SelectTrigger>
        <SelectContent>
          {companies.map((c) => (
            <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
