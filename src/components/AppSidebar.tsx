import { NavLink, useLocation } from "react-router-dom";
import {
  LayoutDashboard, Building2, Compass, FileLock2, Search, Workflow, CheckSquare, Users, Settings, ShieldCheck, Sparkles, BarChart3, ArrowUpRight, FileInput, Database, CreditCard, Map,
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarHeader, SidebarFooter, useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "./ui/button";
import { usePlatformAdmin } from "@/hooks/usePlatformAdmin";
import { PLANS_URL } from "@/lib/plans";
import { BRAND } from "@/lib/brand";
import { PlanLink } from "@/components/PlanLink";

const mainItems = [
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
  { title: "Companies", url: "/companies", icon: Building2 },
  { title: "Document Vault", url: "/vault", icon: FileLock2 },
  { title: "Recommendations", url: "/recommendations", icon: Sparkles },
  { title: "Discover Funding", url: "/discover", icon: Compass },
  { title: "Import Opportunity", url: "/imports", icon: FileInput },
  { title: "My Grants", url: "/grants", icon: Search },
  { title: "Pipeline", url: "/pipeline", icon: Workflow },
  { title: "Tasks", url: "/tasks", icon: CheckSquare },
];
const teamItems = [
  { title: "Team", url: "/team", icon: Users },
  { title: "Settings", url: "/settings", icon: Settings },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const { pathname } = useLocation();
  const { signOut, user } = useAuth();
  const { isAdmin } = usePlatformAdmin();
  const isActive = (path: string) => pathname === path || (path !== "/" && pathname.startsWith(path));

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center gap-3 px-2 py-3">
          <div className="h-9 w-9 rounded-lg gradient-brand flex items-center justify-center shrink-0 shadow-brand">
            <ShieldCheck className="h-5 w-5 text-primary-foreground" />
          </div>
          {!collapsed && (
            <div className="leading-tight">
              <div className="font-serif text-base font-semibold gradient-text-brand">{BRAND.product}</div>
              <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{BRAND.productLine}</div>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)}>
                    <NavLink to={item.url} end={item.url === "/"}>
                      <item.icon className="h-4 w-4" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Manage</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {teamItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)}>
                    <NavLink to={item.url}>
                      <item.icon className="h-4 w-4" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {isAdmin && (
          <SidebarGroup>
            <SidebarGroupLabel>Internal</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isActive("/admin/organizations")}>
                    <NavLink to="/admin/organizations">
                      <BarChart3 className="h-4 w-4" />
                      {!collapsed && <span>Org accountability</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isActive("/admin/sources")}>
                    <NavLink to="/admin/sources">
                      <Database className="h-4 w-4" />
                      {!collapsed && <span>Source registry</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isActive("/admin/coverage")}>
                    <NavLink to="/admin/coverage">
                      <Map className="h-4 w-4" />
                      {!collapsed && <span>Coverage</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isActive("/admin/billing")}>
                    <NavLink to="/admin/billing">
                      <CreditCard className="h-4 w-4" />
                      {!collapsed && <span>Billing admin</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {!collapsed && (
          <div className="mx-3 mt-4 rounded-lg border border-primary/40 p-3 bg-gradient-to-br from-primary/5 to-transparent">
            <div className="flex items-center gap-2 text-xs font-medium text-primary">
              <Sparkles className="h-3.5 w-3.5" /> AI-Powered
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Auto-match grants and draft proposals with built-in AI.
            </p>
          </div>
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border">
        {!collapsed && (
          <div className="px-2 py-2 space-y-2">
            <Button asChild variant="ghost" size="sm" className="w-full justify-start text-xs text-primary">
              <PlanLink href={PLANS_URL}>
                <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" /> Manage plan
              </PlanLink>
            </Button>
            <div className="text-xs text-muted-foreground truncate">{user?.email}</div>
            <Button variant="outline" size="sm" className="w-full" onClick={signOut}>Sign out</Button>
          </div>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
