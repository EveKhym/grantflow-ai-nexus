import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { SubscriptionGate } from "@/components/SubscriptionGate";
import Landing from "./pages/Landing";
import { Privacy, Terms } from "./pages/Legal";
import Auth from "./pages/Auth";
import ResetPassword from "./pages/ResetPassword";
import NotFound from "./pages/NotFound";
import { lazy, Suspense } from "react";
import { Loader2 } from "lucide-react";
import Subscribe from "./pages/Subscribe";

// Signed-in app pages load on demand so the public landing page stays light.
const AppLayout = lazy(() => import("@/components/AppLayout"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Companies = lazy(() => import("./pages/Companies"));
const CompanyDetail = lazy(() => import("./pages/CompanyDetail"));
const Vault = lazy(() => import("./pages/Vault"));
const Grants = lazy(() => import("./pages/Grants"));
const Discover = lazy(() => import("./pages/Discover"));
const OpportunityDetail = lazy(() => import("./pages/OpportunityDetail"));
const Recommendations = lazy(() => import("./pages/Recommendations"));
const GrantDetail = lazy(() => import("./pages/GrantDetail"));
const Pipeline = lazy(() => import("./pages/Pipeline"));
const Tasks = lazy(() => import("./pages/Tasks"));
const Team = lazy(() => import("./pages/Team"));
const Settings = lazy(() => import("./pages/Settings"));
const AdminOrgs = lazy(() => import("./pages/AdminOrgs"));
const AdminSources = lazy(() => import("./pages/AdminSources"));
const AdminBilling = lazy(() => import("./pages/AdminBilling"));
const AdminCoverage = lazy(() => import("./pages/AdminCoverage"));
const Imports = lazy(() => import("./pages/Imports"));
const ImportDetail = lazy(() => import("./pages/ImportDetail"));
const ApplicationPackage = lazy(() => import("./pages/ApplicationPackage"));

const PageFallback = () => (
  <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label="Loading">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
  </div>
);

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
    <TooltipProvider>
      <Toaster />
      <Sonner position="top-right" />
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/plans" element={<ProtectedRoute><Subscribe /></ProtectedRoute>} />
            <Route element={<ProtectedRoute><SubscriptionGate><AppLayout /></SubscriptionGate></ProtectedRoute>}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/companies" element={<Companies />} />
              <Route path="/companies/:id" element={<CompanyDetail />} />
              <Route path="/vault" element={<Vault />} />
              <Route path="/discover" element={<Discover />} />
              <Route path="/discover/:id" element={<OpportunityDetail />} />
              <Route path="/recommendations" element={<Recommendations />} />
              <Route path="/grants" element={<Grants />} />
              <Route path="/grants/:id" element={<GrantDetail />} />
              <Route path="/grants/:id/package" element={<ApplicationPackage />} />
              <Route path="/imports" element={<Imports />} />
              <Route path="/imports/:id" element={<ImportDetail />} />
              <Route path="/pipeline" element={<Pipeline />} />
              <Route path="/tasks" element={<Tasks />} />
              <Route path="/team" element={<Team />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/admin/organizations" element={<AdminOrgs />} />
              <Route path="/admin/sources" element={<AdminSources />} />
              <Route path="/admin/billing" element={<AdminBilling />} />
              <Route path="/admin/coverage" element={<AdminCoverage />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
