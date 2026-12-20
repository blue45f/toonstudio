import { describe, expect, it, vi } from "vitest";

import type { ProductionProjectRecord } from "../production-collaboration/production-collaboration.repository";
import type { CreatorCollaborationAuthorizationSnapshot } from "./creator-collaboration.repository";
import { admitStudioProjectSpaceScope, authorizeStudioProjectSpaceEvent, projectSpaceDistributedIdentityRoom, type StudioProjectSpaceIdentityClaim } from "./studio-project-space-gateway-scope";

const subject = { kind: "project-space", projectId: "project-1" } as const;
function fixture() {
  const state = {
    aclActor: "actor-a", workId: "work-1",
    retract: false, ownsClaim: true, time: 100, lease: undefined as string | undefined,
    session: { userId: "actor-a", expiresAt: 100000 } as { userId: string; expiresAt: number } | null,
  };
  const auth = {
    revalidateSession: vi.fn(async () => state.session),
    currentSession: () => state.session,
    readers: {
      readProject: vi.fn(async (_actor: string, projectId: string) => ({
        aggregate: { projectId, workId: state.workId }, access: { view: true },
      }) as ProductionProjectRecord),
      readWorkAuthorization: vi.fn(async (_actor: string, workId: string) => ({
        workId, viewer: { userId: state.aclActor, status: "active", capabilities: { view: true } },
        authorizationEpoch: "epoch", authorizationExpiresAt: state.lease,
      }) as CreatorCollaborationAuthorizationSnapshot),
    },
    now: () => state.time,
  };
  const adapter = { reserve: vi.fn(async (_claim: StudioProjectSpaceIdentityClaim) => true), release: vi.fn(async () => {}), owns: vi.fn(async () => state.ownsClaim) };
  const input = {
    subject, connectionId: "socket-1", clientInstanceId: "browser-1", identitySecret: new Uint8Array(32).fill(1),
    auth, adapter, isCurrentTransition: () => !state.retract,
  };
  return { state, input, auth, adapter };
}

describe("isolated project gateway lifecycle (not registered)", () => {
  it("admits only a revalidated actor and keeps rooms/adapter fingerprints distinct across projects linked to one work", async () => {
    const { input } = fixture();
    const first = await admitStudioProjectSpaceScope(input);
    const second = await admitStudioProjectSpaceScope({ ...input, subject: { ...subject, projectId: "project-2" } });
    if (!first || !second) throw new Error("expected authorized test scopes");
    expect(first.authority.aclWorkId).toBe(second.authority.aclWorkId);
    expect(first.claim.roomKey).not.toBe(second.claim.roomKey);
    expect(first.claim.principalFingerprint).not.toBe(second.claim.principalFingerprint);
    expect(projectSpaceDistributedIdentityRoom(first.claim)).not.toBe(projectSpaceDistributedIdentityRoom(second.claim));
    expect(Object.keys(first.claim).sort()).toEqual(["claimId", "clientInstanceId", "connectionId", "principalFingerprint", "roomKey"]);
  });

  it("cannot admit a different user on the linked work or a missing session", async () => {
    const { input, state, adapter } = fixture();
    state.aclActor = "different-account";
    await expect(admitStudioProjectSpaceScope(input)).resolves.toBeNull();
    state.session = null;
    await expect(admitStudioProjectSpaceScope(input)).resolves.toBeNull();
    expect(adapter.reserve).not.toHaveBeenCalled();
  });

  it("releases only its exact generation if the transition or lease is lost during distributed reservation", async () => {
    const { input, state, adapter } = fixture();
    state.lease = new Date(200).toISOString();
    adapter.reserve.mockImplementationOnce(async () => { state.time = 300; return true; });
    await expect(admitStudioProjectSpaceScope(input)).resolves.toBeNull();
    expect(adapter.release).toHaveBeenCalledExactlyOnceWith(adapter.reserve.mock.calls[0]?.[0]);
  });

  it("does not complete admission if the linked manuscript ACL changes during reservation", async () => {
    const { input, state, adapter } = fixture();
    adapter.reserve.mockImplementationOnce(async () => { state.aclActor = "replacement-account"; return true; });
    await expect(admitStudioProjectSpaceScope(input)).resolves.toBeNull();
    expect(adapter.release).toHaveBeenCalledExactlyOnceWith(adapter.reserve.mock.calls[0]?.[0]);
  });

  it("routes only the matching current scope, never another project or changed manuscript binding", async () => {
    const { input, state, auth, adapter } = fixture();
    const scope = await admitStudioProjectSpaceScope(input);
    if (!scope) throw new Error("expected authorized test scope");
    const dispatch = vi.fn();
    const event = { scope, subject, auth, adapter, dispatch, event: "presence" as const, isCurrentScope: () => !state.retract };
    await expect(authorizeStudioProjectSpaceEvent(event)).resolves.toBe(true);
    expect(dispatch).toHaveBeenCalledExactlyOnceWith(scope.claim.roomKey);
    await expect(authorizeStudioProjectSpaceEvent({ ...event, subject: { ...subject, projectId: "project-2" } })).resolves.toBe(false);
    state.workId = "new-linked-work";
    await expect(authorizeStudioProjectSpaceEvent(event)).resolves.toBe(false);
    state.workId = "work-1";
    state.aclActor = "different-account";
    await expect(authorizeStudioProjectSpaceEvent(event)).resolves.toBe(false);
    state.aclActor = "actor-a";
    state.session = { userId: "actor-a", expiresAt: 20000 };
    await expect(authorizeStudioProjectSpaceEvent(event)).resolves.toBe(false);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("does not dispatch after distributed ownership is replaced or session expires during I/O", async () => {
    const { input, state, auth, adapter } = fixture();
    const scope = await admitStudioProjectSpaceScope(input);
    if (!scope) throw new Error("expected authorized test scope");
    const dispatch = vi.fn();
    const event = { scope, subject, auth, adapter, dispatch, event: "cursor" as const, isCurrentScope: () => true };
    state.ownsClaim = false;
    await expect(authorizeStudioProjectSpaceEvent(event)).resolves.toBe(false);
    adapter.owns.mockImplementationOnce(async () => { state.time = 100001; return true; });
    await expect(authorizeStudioProjectSpaceEvent(event)).resolves.toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
