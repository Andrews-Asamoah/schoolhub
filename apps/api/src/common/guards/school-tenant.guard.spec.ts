import { describe, expect, it, vi } from "vitest";
import { ForbiddenException, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { SUBSCRIPTION_INACTIVE } from "@schoolhub/shared";
import { SchoolTenantGuard } from "./school-tenant.guard.js";
import { AllowInactiveSubscription } from "../decorators/allow-inactive-subscription.decorator.js";

const DAY = 86_400_000;

function setup(org: { subscriptionStatus: string; expiresAt: Date | null }, user: Record<string, unknown> = { id: "u1", role: "user" }) {
  const school = { id: "sch1", organizationId: "org1", subdomain: "achimota", name: "Achimota" };
  const prisma = {
    client: {
      school: {
        findUnique: vi.fn(async (args: { where: Record<string, string> }) =>
          args.where.subdomain || args.where.organizationId ? { ...school, organization: org } : null,
        ),
      },
      member: {
        findUnique: vi.fn(async () => ({ id: "m1", role: "admin", roles: [], banned: false })),
        count: vi.fn(async () => 1),
      },
      platformSupportAccess: { findFirst: vi.fn() },
      auditLog: { create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({})) },
    },
  };
  const guard = new SchoolTenantGuard(prisma as never, new Reflector());
  const handler = () => undefined;
  const request: Record<string, any> = {
    session: { user },
    headers: { "x-school-subdomain": "achimota" },
    method: "GET",
    path: "/x",
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
  } as unknown as ExecutionContext;
  return { guard, context, request, prisma, handler };
}

describe("SchoolTenantGuard subscription enforcement", () => {
  it("allows an active school and exposes the school without subscription internals", async () => {
    const { guard, context, request } = setup({ subscriptionStatus: "ACTIVE", expiresAt: new Date(Date.now() + 30 * DAY) });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.school.id).toBe("sch1");
    expect(request.school.organization).toBeUndefined();
  });

  it.each([
    ["SUSPENDED", null],
    ["CANCELLED", null],
    ["ACTIVE", new Date(Date.now() - 30 * DAY)],
    ["TRIALING", new Date(Date.now() - 10 * DAY)],
  ])("blocks a %s school (expiry %s) with a machine-readable error", async (status, expiresAt) => {
    const { guard, context } = setup({ subscriptionStatus: status, expiresAt });
    const error = await guard.canActivate(context).catch((e) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({ error: SUBSCRIPTION_INACTIVE });
  });

  it("still lets a lapsed school through during the grace period", async () => {
    const { guard, context } = setup({ subscriptionStatus: "ACTIVE", expiresAt: new Date(Date.now() - 2 * DAY) });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it("does not block a suspended school on handlers marked AllowInactiveSubscription", async () => {
    const { guard, context, handler } = setup({ subscriptionStatus: "SUSPENDED", expiresAt: null });
    AllowInactiveSubscription()(handler as never, "x" as never, { value: handler } as never);
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it("refuses a platform admin who has not set up two-factor", async () => {
    const { guard, context, prisma } = setup({ subscriptionStatus: "ACTIVE", expiresAt: null }, { id: "sa1", role: "superAdmin" });
    await expect(guard.canActivate(context)).rejects.toThrow(/Two-factor authentication is required/);
    expect(prisma.client.platformSupportAccess.findFirst).not.toHaveBeenCalled();
  });

  it("requires a school support session before a platform admin can enter a school", async () => {
    const { guard, context, prisma } = setup({ subscriptionStatus: "ACTIVE", expiresAt: null }, { id: "sa1", role: "superAdmin", twoFactorEnabled: true });
    await expect(guard.canActivate(context)).rejects.toThrow(/support-access session/);
    expect(prisma.client.auditLog.create).not.toHaveBeenCalled();
  });

  it("allows authorized support for a suspended school and audits access once per window", async () => {
    const { guard, context, request, prisma } = setup({ subscriptionStatus: "SUSPENDED", expiresAt: null }, { id: "sa1", role: "superAdmin", twoFactorEnabled: true });
    request.headers["x-platform-support-access"] = "support1";
    prisma.client.platformSupportAccess.findFirst.mockResolvedValue({
      id: "support1", reason: "School requested help", level: "READ_ONLY", ticketId: "ticket1",
      expiresAt: new Date(Date.now() + DAY),
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    await Promise.resolve();
    expect(prisma.client.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.client.auditLog.create.mock.calls[0]![0].data).toMatchObject({ action: "SCHOOL_ACCESSED", schoolId: "sch1" });
  });

  it("rejects a banned account before touching the database", async () => {
    const { guard, context, prisma } = setup({ subscriptionStatus: "ACTIVE", expiresAt: null }, { id: "u1", role: "user", banned: true });
    await expect(guard.canActivate(context)).rejects.toThrow(/suspended/);
    expect(prisma.client.school.findUnique).not.toHaveBeenCalled();
  });
});

describe("SchoolTenantGuard desktop enforcement", () => {
  function desktop(features: unknown, settings: unknown = {}) {
    const fixture = setup({ subscriptionStatus: "ACTIVE", expiresAt: null });
    fixture.request.session.session = { clientPlatform: "desktop" };
    fixture.request.headers["x-schoolhub-client-version"] = "0.1.0";
    const billing = { findUnique: vi.fn(async () => ({ plan: { features }, settings })) };
    Object.assign(fixture.prisma.client, { subscription: billing });
    return { ...fixture, billing };
  }
  it("allows a licensed desktop session even without a channel header", async () => {
    const { guard, context, billing } = desktop(["desktop"]);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(billing.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { schoolId: "sch1" } }));
  });
  it("denies desktop access without changing browser access", async () => {
    const { guard, context, request } = desktop([]);
    await expect(guard.canActivate(context)).rejects.toMatchObject({ response: { error: "DESKTOP_ACCESS_DISABLED" } });
    request.session.session = { clientPlatform: "web" };
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });
  it("applies both enabling and disabling per-school overrides", async () => {
    const enabled = desktop([], { desktopEnabled: true });
    await expect(enabled.guard.canActivate(enabled.context)).resolves.toBe(true);
    const disabled = desktop(["desktop"], { desktopEnabled: false });
    await expect(disabled.guard.canActivate(disabled.context)).rejects.toThrow(/not enabled/);
  });
  it("rejects missing versions and cannot be bypassed with a web header", async () => {
    const { guard, context, request, prisma } = desktop(["desktop"]);
    delete request.headers["x-schoolhub-client-version"];
    request.headers["x-schoolhub-client"] = "web";
    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 426 });
    expect(prisma.client.school.findUnique).not.toHaveBeenCalled();
  });
  it("rejects a platform admin's desktop session before the tenant bypass", async () => {
    const { guard, context, request } = desktop(["desktop"]);
    request.session.user = { id: "sa", role: "superAdmin", twoFactorEnabled: true };
    await expect(guard.canActivate(context)).rejects.toThrow(/web portal/);
  });
  it("does not let a desktop license override an inactive subscription", async () => {
    const { guard, context, prisma } = desktop(["desktop"]);
    prisma.client.school.findUnique.mockImplementation(async () => ({ id: "sch1", organizationId: "org1", subdomain: "achimota", name: "Achimota", organization: { subscriptionStatus: "SUSPENDED", expiresAt: null } }));
    await expect(guard.canActivate(context)).rejects.toMatchObject({ response: { error: "SUBSCRIPTION_INACTIVE" } });
  });
});
