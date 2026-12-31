import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it, vi } from 'vitest';

// Vite provides import.meta.glob to tests; the API's TypeScript config does not declare it.
declare global {
  interface ImportMeta {
    glob(pattern: string, options: { eager: true }): Record<string, unknown>;
  }
}

vi.mock('../../env.js', () => ({ env: {} }));
const modules = import.meta.glob('../../**/*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;

/**
 * Every route must say who may call it: a guard, or an entry below. The global session
 * guard alone is not a policy, because it admits any signed-in user from any school.
 */
const REVIEWED: string[] = [
  // Liveness and readiness probes, plus the signed-in user's own profile.
  'HealthController.health', 'HealthController.live', 'HealthController.ready', 'HealthController.me',
  // Act only on the caller's own session and account.
  'SessionActivityController.activity', 'AccountController.changePassword', 'AccountController.listTrustedDevices',
  'AccountController.revokeAllTrustedDevices', 'AccountController.revokeTrustedDevice',
  // Public by design: admissions, school lookup and sign-in.
  'AdmissionsPublicController.intake', 'AdmissionsPublicController.submit', 'AdmissionsPublicController.track',
  'SchoolsPublicController.getPublicSchool', 'SchoolsPublicController.resolveLogin',
];

describe('route access policy', () => {
  it('declares a guard or a reviewed exception on every route', () => {
    const missing: string[] = [];
    let routes = 0;
    for (const exported of Object.values(modules).flatMap(Object.values)) {
      if (typeof exported !== 'function' || !Reflect.hasMetadata(PATH_METADATA, exported)) continue;
      for (const name of Object.getOwnPropertyNames(exported.prototype)) {
        const handler = exported.prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        routes += 1;
        const guards = [...(Reflect.getMetadata(GUARDS_METADATA, exported) ?? []), ...(Reflect.getMetadata(GUARDS_METADATA, handler) ?? [])];
        if (!guards.length) missing.push(`${exported.name}.${name}`);
      }
    }
    expect(routes).toBeGreaterThan(500);
    expect(missing.filter(route => !REVIEWED.includes(route))).toEqual([]);
    expect(REVIEWED.filter(route => !missing.includes(route))).toEqual([]);
  });
});
