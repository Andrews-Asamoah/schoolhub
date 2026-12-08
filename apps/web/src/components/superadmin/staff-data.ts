import { useQuery } from "@tanstack/react-query";
import type { PlatformSchoolRole } from "@schoolhub/shared";
import { apiFetch } from "@/lib/api";

/** A school a SuperAdmin assigned to this platform-team member, with their role there. */
export interface Assignment {
  id: string;
  name: string;
  subdomain: string;
  role: PlatformSchoolRole;
  subscriptionStatus: string;
  expiresAt: string | null;
  desktopEnabled: boolean;
}

/** A school support request that authorizes this team member to open the school's portal. */
export interface SupportTicket {
  id: string;
  subject: string;
  status: "OPEN" | "IN_PROGRESS";
  requestedAccessLevel: "READ_ONLY" | "MANAGE" | null;
  requestChannel: string;
  updatedAt: string;
  school: { id: string; name: string; subdomain: string } | null;
}

export const staffSchoolsKey = ["platform-staff", "schools"] as const;
export const staffSupportKey = ["platform-staff", "support-tickets"] as const;

export function useAssignedSchools() {
  return useQuery({
    queryKey: staffSchoolsKey,
    queryFn: () => apiFetch<Assignment[]>("/platform-staff/schools"),
    retry: false,
  });
}

export function useAuthorizedSupportRequests() {
  return useQuery({
    queryKey: staffSupportKey,
    queryFn: () => apiFetch<SupportTicket[]>("/platform-staff/support-tickets"),
    retry: false,
  });
}
