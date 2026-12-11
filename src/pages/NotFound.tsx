import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/BrandLogo";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 text-center">
      <div className="space-y-4">
        <BrandLogo tone="auto" variant="full" className="mb-6" />
        <h1 className="font-serif text-6xl gradient-text-brand">404</h1>
        <p className="text-muted-foreground">This page doesn't exist.</p>
        <Button asChild className="gradient-brand text-primary-foreground hover:opacity-90"><Link to="/dashboard">Back to dashboard</Link></Button>
      </div>
    </div>
  );
}
