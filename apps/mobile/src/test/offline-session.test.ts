import {
  createSessionStore,
  type OfflineGrant,
  type SessionStorage,
} from "@/lib/session-core";

const days = 24 * 60 * 60 * 1000;

function setup(age: number, patch: Partial<OfflineGrant> = {}) {
  let grant: OfflineGrant | null = {
    subdomain: "school",
    role: "teacher",
    roles: ["teacher"],
    verifiedAt: Date.now() - age,
    ...patch,
  };
  const storage: SessionStorage = {
    readToken: async () => "token",
    writeToken: async () => {},
    readContext: async () => ({ subdomain: "school", role: "teacher" }),
    writeContext: async () => {},
    readGrant: async () => grant,
    writeGrant: async (next) => {
      grant = next;
    },
  };
  const wipe = jest.fn(async (_preserve?: boolean) => {});
  const store = createSessionStore(storage, wipe, 7 * days);
  return { store, wipe, grant: () => grant };
}

async function openOffline(age: number, patch?: Partial<OfflineGrant>) {
  const context = setup(age, patch);
  await context.store.hydrate();
  await context.store.openOffline(context.store.getRevision());
  return context;
}

test("a recently verified session opens without the server", async () => {
  const { store, wipe } = await openOffline(days);
  expect(store.getSnapshot()).toMatchObject({
    status: "ready",
    activeRole: "teacher",
    offline: true,
  });
  expect(wipe).not.toHaveBeenCalled();
});

test.each([
  ["expired", 8 * days, {}],
  ["from a clock set back", -days, {}],
  ["for another school", days, { subdomain: "other" }],
  ["for another role", days, { role: "student" as const }],
])("a grant that is %s is refused", async (_label, age, patch) => {
  const { store } = await openOffline(age, patch);
  expect(store.getSnapshot().status).toBe("loading");
});

test("confirming online keeps screens mounted and renews the grant", async () => {
  const { store, wipe, grant } = await openOffline(days);
  const revision = store.getRevision();
  const statuses: string[] = [];
  store.subscribe(() => statuses.push(store.getSnapshot().status));
  await store.establish({
    token: "token",
    subdomain: "school",
    roles: ["teacher"],
    restoring: true,
  });
  expect(statuses).toEqual(["ready"]);
  expect(store.getSnapshot().offline).toBe(false);
  expect(store.getRevision()).toBe(revision);
  expect(wipe).not.toHaveBeenCalled();
  expect(Date.now() - grant()!.verifiedAt).toBeLessThan(days);
});

test("signing out removes the grant and the saved data", async () => {
  const { store, wipe, grant } = await openOffline(days);
  await store.clear();
  expect(grant()).toBeNull();
  expect(wipe).toHaveBeenCalledWith();
});
