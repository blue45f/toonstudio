import { createHmac, randomUUID } from "node:crypto";

import { authorizeStudioProjectSpace, StudioProjectSpaceSubjectSchema } from "./studio-project-space-authority";
import type { z } from "zod";
import { isStudioLiveAuthorizationLeaseCurrent, studioLiveAuthorizationExpiresAt } from "./studio-live-gateway-constants";

type ProjectSpaceSubject = z.infer<typeof StudioProjectSpaceSubjectSchema>;
type ProjectSpaceReaders = Parameters<typeof authorizeStudioProjectSpace>[2];
type ProjectSpaceAuthority = NonNullable<Awaited<ReturnType<typeof authorizeStudioProjectSpace>>>;

interface ProjectSpaceSession {
  readonly userId: string;
  readonly expiresAt: number;
}

export interface ProjectSpaceGatewayAuthority {
  /** Return only the revalidated server principal. Keep the same object instance until replaced. */
  revalidateSession(): Promise<ProjectSpaceSession | null>;
  currentSession(): ProjectSpaceSession | null;
  readonly readers: ProjectSpaceReaders;
  now(): number;
}

/** Adapter-visible claim: never contains the actor ID, session, ACL work, lease or token. */
export interface StudioProjectSpaceIdentityClaim {
  readonly roomKey: string;
  readonly connectionId: string;
  readonly clientInstanceId: string;
  readonly claimId: string;
  readonly principalFingerprint: string;
}

export interface StudioProjectSpaceIdentityAdapter {
  /** Atomically claim a client within this room; conflicting fingerprints must be denied. */
  reserve(claim: StudioProjectSpaceIdentityClaim): Promise<boolean>;
  /** A late release may remove only this exact claim, not a replacement. */
  release(claim: StudioProjectSpaceIdentityClaim): Promise<void>;
  /** Verify this exact distributed claim remains active at the local event boundary. */
  owns(claim: StudioProjectSpaceIdentityClaim): Promise<boolean>;
}

export interface StudioProjectSpaceGatewayScope {
  readonly subject: ProjectSpaceSubject;
  readonly authority: ProjectSpaceAuthority;
  readonly claim: StudioProjectSpaceIdentityClaim;
  readonly session: ProjectSpaceSession;
  readonly authorizedAt: number;
}

/** A distinct prefix prevents the same client token being resolved by canvas identity lookup. */
export function projectSpaceDistributedIdentityRoom(claim: StudioProjectSpaceIdentityClaim): string {
  return `studio-project-space-identity:v1:${JSON.stringify([claim.roomKey, claim.clientInstanceId])}`;
}

function isCurrent(authority: ProjectSpaceGatewayAuthority, session: ProjectSpaceSession, isCurrentTransition: () => boolean): boolean {
  return isCurrentTransition() && authority.currentSession() === session && session.expiresAt > authority.now();
}

function leaseCurrent(scope: ProjectSpaceAuthority, now: number): boolean {
  return isStudioLiveAuthorizationLeaseCurrent(studioLiveAuthorizationExpiresAt(scope.authorizationExpiresAt), now);
}

/** Inactive gateway path: do not register a project join event before every consumer handles the typed scope. */
export async function admitStudioProjectSpaceScope(input: {
  readonly subject: unknown;
  readonly connectionId: string;
  readonly clientInstanceId: string;
  readonly identitySecret: Uint8Array;
  readonly auth: ProjectSpaceGatewayAuthority;
  readonly adapter: StudioProjectSpaceIdentityAdapter;
  readonly isCurrentTransition: () => boolean;
}): Promise<StudioProjectSpaceGatewayScope | null> {
  const { auth, adapter, isCurrentTransition } = input;
  const parsed = StudioProjectSpaceSubjectSchema.safeParse(input.subject);
  if (!parsed.success || !input.connectionId || input.connectionId.length > 160
    || !input.clientInstanceId || input.clientInstanceId.length > 80 || input.clientInstanceId.trim() !== input.clientInstanceId
    || input.identitySecret.byteLength < 32 || !isCurrentTransition()) return null;
  const session = await auth.revalidateSession();
  if (!session || !isCurrent(auth, session, isCurrentTransition)) return null;
  const authority = await authorizeStudioProjectSpace(session.userId, parsed.data, auth.readers, () => auth.now());
  if (!authority || !isCurrent(auth, session, isCurrentTransition)) return null;

  const claim: StudioProjectSpaceIdentityClaim = {
    roomKey: authority.roomKey,
    connectionId: input.connectionId,
    clientInstanceId: input.clientInstanceId,
    claimId: randomUUID(),
    principalFingerprint: createHmac("sha256", input.identitySecret)
      .update(JSON.stringify(["studio-project-space:v1", authority.projectId, session.userId]))
      .digest("base64url"),
  };
  if (!await adapter.reserve(claim)) return null;
  let admitted = false;
  try {
    if (!isCurrent(auth, session, isCurrentTransition) || !leaseCurrent(authority, auth.now())) return null;
    const current = await authorizeStudioProjectSpace(session.userId, parsed.data, auth.readers, () => auth.now());
    admitted = current !== null && current.aclWorkId === authority.aclWorkId
      && current.roomKey === claim.roomKey && isCurrent(auth, session, isCurrentTransition)
      && leaseCurrent(current, auth.now());
    return admitted && current ? { subject: parsed.data, authority: current, claim, session, authorizedAt: auth.now() } : null;
  } finally {
    if (!admitted) await adapter.release(claim);
  }
}

const trustedProjectSpaceEvents = new Set(["presence", "cursor", "chat:read", "chat:send"]);

/** Control path only. Chat sends need comment access in both authorities. Never wire cursor
 * packets directly through this helper or use it as a durable write authorization fence. */
export async function authorizeStudioProjectSpaceEvent(input: {
  readonly scope: StudioProjectSpaceGatewayScope;
  readonly subject: unknown;
  readonly event: "presence" | "cursor" | "chat:read" | "chat:send";
  readonly auth: ProjectSpaceGatewayAuthority;
  readonly adapter: StudioProjectSpaceIdentityAdapter;
  readonly isCurrentScope: () => boolean;
  /** Synchronous dispatch only, so no await can invalidate the check and still apply the event. */
  readonly dispatch: (roomKey: string) => void;
}): Promise<boolean> {
  const { scope, auth, adapter, isCurrentScope } = input;
  const subject = StudioProjectSpaceSubjectSchema.safeParse(input.subject);
  if (!subject.success || subject.data.projectId !== scope.subject.projectId || !isCurrentScope()
    || !trustedProjectSpaceEvents.has(input.event)) return false;
  const session = await auth.revalidateSession();
  if (!session || session !== scope.session || !isCurrent(auth, session, isCurrentScope)) return false;
  const authority = await authorizeStudioProjectSpace(session.userId, subject.data, auth.readers, () => auth.now());
  if (!authority || (input.event === "chat:send" && !authority.canComment) || authority.aclWorkId !== scope.authority.aclWorkId || authority.roomKey !== scope.claim.roomKey
    || !isCurrent(auth, session, isCurrentScope)) return false;
  if (!await adapter.owns(scope.claim) || !isCurrent(auth, session, isCurrentScope) || !leaseCurrent(authority, auth.now())) return false;
  input.dispatch(authority.roomKey);
  return true;
}
