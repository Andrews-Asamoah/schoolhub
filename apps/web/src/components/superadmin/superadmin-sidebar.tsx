import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  LayoutDashboard, School, ShieldCheck, Users, CreditCard,
  UserCircle, LifeBuoy, ScrollText, Layers3, UserX, type LucideIcon,
} from "lucide-react";
import { SidebarUserMenu } from "@/components/ui/sidebar-user-menu";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel,
  SidebarHeader, SidebarMenuButton, SidebarNavSection,
} from "@/components/ui/sidebar";

interface SuperAdminSidebarProps {
  activePage: string;
  userName?: string;
  userEmail?: string;
  variant?: "admin" | "staff";
}

type NavSection = {
  title: string; icon: LucideIcon;
  items: Array<{ id: string; label: string; icon: LucideIcon; to:
    "/admin/dashboard" | "/admin/schools" | "/admin/users" |
    "/admin/subscriptions" | "/admin/plans" | "/admin/support" | "/admin/student-deletions" | "/admin/audit" | "/admin/profile" }>;
};

/** Platform-team members only get the pages their API access supports. */
const staffSections: NavSection[] = [
  { title: "My schools", icon: School, items: [
    { id: "schools", label: "Assigned schools", icon: School, to: "/admin/schools" },
    { id: "support", label: "Support requests", icon: LifeBuoy, to: "/admin/support" },
  ] },
  { title: "Personal", icon: UserCircle, items: [
    { id: "profile", label: "Account & security", icon: UserCircle, to: "/admin/profile" },
  ] },
];

const navSections: NavSection[] = [
  { title: "Platform management", icon: School, items: [
    { id: "schools", label: "Schools directory", icon: School, to: "/admin/schools" },
    { id: "users", label: "Platform team", icon: Users, to: "/admin/users" },
    { id: "subscriptions", label: "Subscriptions", icon: CreditCard, to: "/admin/subscriptions" },
    { id: "plans", label: "Subscription plans", icon: Layers3, to: "/admin/plans" },
    { id: "support", label: "Support desk", icon: LifeBuoy, to: "/admin/support" },
    { id: "student-deletions", label: "Student deletions", icon: UserX, to: "/admin/student-deletions" },
  ] },
  { title: "Security", icon: ShieldCheck, items: [
    { id: "audit", label: "Audit log", icon: ScrollText, to: "/admin/audit" },
  ] },
  { title: "Personal", icon: UserCircle, items: [
    { id: "profile", label: "Account & security", icon: UserCircle, to: "/admin/profile" },
  ] },
];

export function SuperAdminSidebar({ activePage, userName, userEmail, variant = "admin" }: SuperAdminSidebarProps) {
  const staff = variant === "staff";
  const sections = staff ? staffSections : navSections;
  const activeSection = sections.find(group => group.items.some(item => item.id === activePage))?.title ?? null;
  const [expandedSection, setExpandedSection] = useState<string | null>(activeSection);
  useEffect(() => { setExpandedSection(activeSection); }, [activeSection]);

  return (
    <Sidebar className="superadmin-sidebar-shell border-r border-sidebar-border">
      <SidebarHeader className="superadmin-sidebar-panel">
        <Link to={staff ? "/admin/schools" : "/admin/dashboard"} aria-label={staff ? "schoolHub platform team" : "schoolHub platform dashboard"}
          className="flex min-w-0 w-full items-center gap-2.5 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
            <img src="/schoolhub.webp" alt="" className="size-full rounded-lg object-contain" />
          </span>
          <span className="sidebar-expanded min-w-0 flex-1">
            <span className="superadmin-brand-title block truncate text-[14px] font-bold tracking-tight">schoolHub</span>
            <span className="block text-[10px] font-bold tracking-[0.12em] text-muted-foreground">{staff ? "PLATFORM TEAM" : "PLATFORM ADMIN"}</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent className="superadmin-sidebar-panel">
        {!staff && (
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenuButton asChild tooltip="Dashboard" active={activePage === "dashboard"} className="superadmin-nav-item">
            <Link to="/admin/dashboard">
              <LayoutDashboard className="size-[18px] shrink-0" aria-hidden="true" />
              <span className="sidebar-expanded min-w-0 flex-1">Dashboard</span>
            </Link>
          </SidebarMenuButton>
        </SidebarGroup>
        )}
        {sections.map(section => (
          <SidebarNavSection key={section.title} id={section.title} label={section.title}
            icon={section.icon} active={section.title === activeSection}
            expanded={expandedSection === section.title}
            onToggle={() => setExpandedSection(current => current === section.title ? null : section.title)}
            renderItems={flyout => section.items.map(({ id, label, icon: Icon, to }) => (
              <SidebarMenuButton key={id} asChild flyout={flyout} tooltip={label}
                active={activePage === id} className="superadmin-nav-item">
                <Link to={to}>
                  <Icon className="size-[16px] shrink-0" aria-hidden="true" />
                  <span className="sidebar-expanded min-w-0 flex-1 truncate">{label}</span>
                </Link>
              </SidebarMenuButton>
            ))}
          />
        ))}
      </SidebarContent>
      <SidebarFooter className="superadmin-sidebar-panel">
        <SidebarUserMenu name={userName ?? (staff ? "Platform team" : "Super Admin")} email={userEmail}
          roleLabel={staff ? "Platform team" : "Platform admin"}
          profileLink={({ className, onClick, children }) => (
            <Link to="/admin/profile" role="menuitem" className={className} onClick={onClick}>{children}</Link>
          )}
        />
      </SidebarFooter>
    </Sidebar>
  );
}
