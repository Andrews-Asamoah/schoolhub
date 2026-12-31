import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { apiFetch } from "@/lib/api";
import { useTenantSchool } from "@/lib/tenant";
import { useSession } from "@/lib/auth-client";
import { getPlatformSupportAccess } from "@/lib/platform-support-access";
import { PLATFORM_STAFF_ROLE } from "@schoolhub/shared";

export function useSchoolOrganization(autoSelectSingle = true) {
  const queryClient = useQueryClient();
  type ActiveOrganization = NonNullable<ReturnType<typeof authClient.useActiveOrganization>["data"]>;
  const activeQuery = useQuery({
    queryKey: ["auth", "active-organization"],
    queryFn: () => apiFetch<ActiveOrganization | null>("/auth/organization/get-organization"),
    retry: false,
  });
  const activeOrganization = activeQuery.data;
  const { data: organizations, isPending: organizationsPending } =
    authClient.useListOrganizations();
  const { school: tenantSchool, isTenantSite, isLoading: tenantLoading } = useTenantSchool();
  const { data: session } = useSession();
  const supportAccess = getPlatformSupportAccess();
  const isPlatformSupport = (session?.user.role === "superAdmin" || session?.user.role === PLATFORM_STAFF_ROLE) && isTenantSite &&
    !!tenantSchool && supportAccess?.schoolId === tenantSchool.id && supportAccess.subdomain === tenantSchool.subdomain;
  const [selectionError, setSelectionError] = useState<string | null>(null);

  useEffect(() => {
    if (activeQuery.isPending || organizationsPending || tenantLoading) return;

    if (isPlatformSupport) {
      setSelectionError(null);
      return;
    }

    // 1. If on a tenant subdomain, lock and auto-select that school's organization
    if (isTenantSite && tenantSchool) {
      const targetOrgId = tenantSchool.organizationId;
      const isMember = organizations?.some((org) => org.id === targetOrgId);

      if (organizations && organizations.length > 0 && !isMember) {
        setSelectionError(
          `Your account is not registered under ${tenantSchool.name}. You cannot access this school portal.`,
        );
        return;
      }

      if (activeOrganization?.id !== targetOrgId && targetOrgId) {
        void authClient.organization
          .setActive({ organizationId: targetOrgId })
          .then(({ error }) => {
            if (error) {
              setSelectionError(error.message ?? "Could not connect to this school.");
              return;
            }
            setSelectionError(null);
            return queryClient.invalidateQueries();
          })
          .catch((error: unknown) => {
            setSelectionError(
              error instanceof Error ? error.message : "Could not connect to this school.",
            );
          });
      }
      return;
    }

    // 2. Default single-org fallback on root/central domain
    const soleOrganizationId =
      organizations?.length === 1 ? organizations[0]?.id : undefined;
    if (
      !autoSelectSingle ||
      activeOrganization ||
      !soleOrganizationId
    ) {
      return;
    }

    void authClient.organization
      .setActive({ organizationId: soleOrganizationId })
      .then(({ error }) => {
        if (error) {
          setSelectionError(error.message ?? "Could not select your school.");
          return;
        }
        setSelectionError(null);
        return queryClient.invalidateQueries();
      })
      .catch((error: unknown) => {
        setSelectionError(
          error instanceof Error ? error.message : "Could not select your school.",
        );
      });
  }, [
    activeOrganization,
    activeQuery.isPending,
    autoSelectSingle,
    isTenantSite,
    organizations,
    organizationsPending,
    queryClient,
    tenantLoading,
    tenantSchool,
    isPlatformSupport,
  ]);

  return {
    activeOrganization: isPlatformSupport && tenantSchool
      ? ({ id: tenantSchool.organizationId, name: tenantSchool.name } as NonNullable<typeof activeOrganization>)
      : activeOrganization,
    organizations: isPlatformSupport && tenantSchool
      ? [({ id: tenantSchool.organizationId, name: tenantSchool.name } as NonNullable<typeof activeOrganization>)]
      : organizations ?? [],
    isPending: activeQuery.isPending || organizationsPending || tenantLoading,
    selectionError: selectionError ?? (activeQuery.error && !isPlatformSupport ? "Could not load your school. Reload the page to try again." : null),
    tenantSchool,
    isTenantSite,
    isPlatformSupport,
    supportAccess: isPlatformSupport ? supportAccess : null,
  };
}
