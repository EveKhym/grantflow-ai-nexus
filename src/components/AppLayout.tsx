import { Outlet } from "react-router-dom";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "./AppSidebar";
import { CompanySwitcher } from "./CompanySwitcher";
import { CompanyProvider } from "@/contexts/CompanyContext";
import { ThemeToggle } from "./ThemeToggle";

export default function AppLayout() {
  return (
    <CompanyProvider>
      <SidebarProvider>
        <div className="min-h-screen flex w-full bg-background">
          <AppSidebar />
          <div className="flex-1 flex flex-col min-w-0">
            <header className="h-14 flex items-center justify-between gap-3 border-b border-border px-3 md:px-6 bg-background/70 backdrop-blur sticky top-0 z-20">
              <div className="flex items-center gap-3">
                <SidebarTrigger />
                <CompanySwitcher />
              </div>
              <ThemeToggle />
            </header>
            <main className="flex-1 p-4 md:p-8 animate-fade-in">
              <Outlet />
            </main>
          </div>
        </div>
      </SidebarProvider>
    </CompanyProvider>
  );
}
