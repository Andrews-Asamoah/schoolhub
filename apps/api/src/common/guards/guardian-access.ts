/**
 * A school switches a guardian off on the guardian record, not on their membership.
 * These checks make that switch mean "no access", without touching member.banned,
 * which belongs to separate suspensions that reactivation must not lift.
 */
interface GuardianReader {
  guardian: {
    findMany(args: {
      where: { schoolId?: string; profile: { userId: string | { in: string[] } } };
      select: { isActive: true; deletedAt: true; profile: { select: { userId: true } } };
    }): PromiseLike<Array<{ isActive: boolean; deletedAt: Date | null; profile: { userId: string } | null }>>;
  };
}

/** Of these users, those who have guardian records and none of them usable. */
export async function deactivatedGuardianIds(db: unknown, userIds: string[], schoolId?: string): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await (db as GuardianReader).guardian.findMany({
    where: { ...(schoolId ? { schoolId } : {}), profile: { userId: { in: userIds } } },
    select: { isActive: true, deletedAt: true, profile: { select: { userId: true } } },
  });
  const active = new Set(rows.filter(row => row.isActive && !row.deletedAt).map(row => row.profile?.userId));
  return new Set(rows.flatMap(row => row.profile && !active.has(row.profile.userId) ? [row.profile.userId] : []));
}

/** Those among them with no other role in the school, so nothing is left for them to use. */
export async function guardianOnlyLockedOut(
  db: unknown,
  members: Array<{ userId: string; role: string; roles: string[] }>,
  schoolId?: string,
): Promise<Set<string>> {
  const guardianOnly = members.filter(m => [m.role, ...m.roles].every(role => role === "guardian")).map(m => m.userId);
  return deactivatedGuardianIds(db, guardianOnly, schoolId);
}
