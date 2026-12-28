import {
  STUDIO_LIVE_CANDIDATE_AUTHORIZATION_CACHE_LIMIT,
  STUDIO_LIVE_CANDIDATE_AUTHORIZATION_CACHE_MS,
} from "./studio-live-gateway-constants";

import type {
  StudioLiveParticipantInternal,
  StudioLivePeerRelayAuthorization,
} from "./studio-live-gateway-constants";
import type { StudioLiveGatewayHost } from "./studio-live-gateway-host";
import type { StudioLiveSocket } from "./studio-live.protocol";

export function candidateRelayAuthorizationKey(
  this: StudioLiveGatewayHost,
  workId: string,
  shareId: string,
  firstConnectionId: string,
  secondConnectionId: string
): string {
  const [leftConnectionId, rightConnectionId] = [firstConnectionId, secondConnectionId].sort();
  return JSON.stringify([workId, shareId, leftConnectionId, rightConnectionId]);
}

export function cachedCandidateRelayAuthorization(
  this: StudioLiveGatewayHost,
  client: StudioLiveSocket,
  workId: string,
  targetConnectionId: string,
  shareId: string
): Extract<StudioLivePeerRelayAuthorization, { ok: true }> | null {
  const sender = this.participantsBySocket.get(client.id);
  const target = this.participantsBySocket.get(targetConnectionId);
  const targetSocket = this.server.sockets.get(targetConnectionId) as
    | StudioLiveSocket
    | undefined;
  if (
    !sender ||
    !target ||
    !targetSocket ||
    sender.connectionId === target.connectionId ||
    sender.workId !== workId ||
    target.workId !== workId
  ) {
    return null;
  }
  const key = this.candidateRelayAuthorizationKey(
    workId,
    shareId,
    sender.connectionId,
    target.connectionId
  );
  const cached = this.candidateRelayAuthorizations.get(key);
  if (!cached) return null;
  const now = Date.now();
  const [left, right] =
    sender.connectionId < target.connectionId ? [sender, target] : [target, sender];
  const leftSocket = this.server.sockets.get(left.connectionId) as
    | StudioLiveSocket
    | undefined;
  const rightSocket = this.server.sockets.get(right.connectionId) as
    | StudioLiveSocket
    | undefined;
  const leftPrincipal = leftSocket
    ? this.socketAuthentication.principal(leftSocket)
    : undefined;
  const rightPrincipal = rightSocket
    ? this.socketAuthentication.principal(rightSocket)
    : undefined;
  const leftRecheck = this.participantAuthorizationRechecks.get(left.connectionId);
  const rightRecheck = this.participantAuthorizationRechecks.get(right.connectionId);
  const valid =
    cached.expiresAt > now &&
    cached.workId === workId &&
    cached.shareId === shareId &&
    cached.left === left &&
    cached.right === right &&
    cached.leftAuthorizationSequence === left.authorizationSequence &&
    cached.rightAuthorizationSequence === right.authorizationSequence &&
    cached.leftPrincipal === leftPrincipal &&
    cached.rightPrincipal === rightPrincipal &&
    Boolean(leftPrincipal && leftPrincipal.expiresAt > now) &&
    Boolean(rightPrincipal && rightPrincipal.expiresAt > now) &&
    leftPrincipal?.userId === left.userId &&
    rightPrincipal?.userId === right.userId &&
    this.isSocketCurrent(leftSocket as StudioLiveSocket) &&
    this.isSocketCurrent(rightSocket as StudioLiveSocket) &&
    leftRecheck?.participant !== left &&
    rightRecheck?.participant !== right;
  if (!valid) {
    this.candidateRelayAuthorizations.delete(key);
    return null;
  }
  return {
    ok: true,
    sender,
    senderAuthorizationSequence: sender.authorizationSequence,
    senderPrincipal:
      sender.connectionId === left.connectionId ? cached.leftPrincipal : cached.rightPrincipal,
    target,
    targetAuthorizationSequence: target.authorizationSequence,
    targetPrincipal:
      target.connectionId === left.connectionId ? cached.leftPrincipal : cached.rightPrincipal,
  };
}

export function relayAuthorizationSnapshot(
  this: StudioLiveGatewayHost,
  sender: StudioLiveParticipantInternal,
  target: StudioLiveParticipantInternal
): Extract<StudioLivePeerRelayAuthorization, { ok: true }> | null {
  const senderSocket = this.server.sockets.get(sender.connectionId) as
    | StudioLiveSocket
    | undefined;
  const targetSocket = this.server.sockets.get(target.connectionId) as
    | StudioLiveSocket
    | undefined;
  const senderPrincipal = senderSocket
    ? this.socketAuthentication.principal(senderSocket)
    : undefined;
  const targetPrincipal = targetSocket
    ? this.socketAuthentication.principal(targetSocket)
    : undefined;
  const now = Date.now();
  if (
    !senderSocket ||
    !targetSocket ||
    !senderPrincipal ||
    !targetPrincipal ||
    senderPrincipal.expiresAt <= now ||
    targetPrincipal.expiresAt <= now ||
    senderPrincipal.userId !== sender.userId ||
    targetPrincipal.userId !== target.userId ||
    sender.workId !== target.workId ||
    this.participantsBySocket.get(sender.connectionId) !== sender ||
    this.participantsBySocket.get(target.connectionId) !== target ||
    !this.isSocketCurrent(senderSocket) ||
    !this.isSocketCurrent(targetSocket) ||
    this.participantAuthorizationRechecks.get(sender.connectionId)?.participant === sender ||
    this.participantAuthorizationRechecks.get(target.connectionId)?.participant === target
  ) {
    return null;
  }
  return {
    ok: true,
    sender,
    senderAuthorizationSequence: sender.authorizationSequence,
    senderPrincipal,
    target,
    targetAuthorizationSequence: target.authorizationSequence,
    targetPrincipal,
  };
}

export function isRelayAuthorizationCurrent(
  this: StudioLiveGatewayHost,
  authorization: Extract<StudioLivePeerRelayAuthorization, { ok: true }>
): boolean {
  const snapshot = this.relayAuthorizationSnapshot(
    authorization.sender,
    authorization.target
  );
  return Boolean(
    snapshot &&
    snapshot.senderAuthorizationSequence === authorization.senderAuthorizationSequence &&
    snapshot.targetAuthorizationSequence === authorization.targetAuthorizationSequence &&
    snapshot.senderPrincipal === authorization.senderPrincipal &&
    snapshot.targetPrincipal === authorization.targetPrincipal
  );
}

export function rememberCandidateRelayAuthorization(
  this: StudioLiveGatewayHost,
  workId: string,
  shareId: string,
  first: StudioLiveParticipantInternal,
  second: StudioLiveParticipantInternal,
  refresh: boolean
): void {
  const [left, right] =
    first.connectionId < second.connectionId ? [first, second] : [second, first];
  const leftSocket = this.server.sockets.get(left.connectionId) as
    | StudioLiveSocket
    | undefined;
  const rightSocket = this.server.sockets.get(right.connectionId) as
    | StudioLiveSocket
    | undefined;
  const leftPrincipal = leftSocket
    ? this.socketAuthentication.principal(leftSocket)
    : undefined;
  const rightPrincipal = rightSocket
    ? this.socketAuthentication.principal(rightSocket)
    : undefined;
  const now = Date.now();
  if (
    !leftSocket ||
    !rightSocket ||
    !leftPrincipal ||
    !rightPrincipal ||
    leftPrincipal.expiresAt <= now ||
    rightPrincipal.expiresAt <= now ||
    this.participantsBySocket.get(left.connectionId) !== left ||
    this.participantsBySocket.get(right.connectionId) !== right ||
    !this.isSocketCurrent(leftSocket) ||
    !this.isSocketCurrent(rightSocket)
  ) {
    return;
  }
  this.purgeExpiredCandidateRelayAuthorizations(now);
  const key = this.candidateRelayAuthorizationKey(
    workId,
    shareId,
    left.connectionId,
    right.connectionId
  );
  if (!refresh && this.candidateRelayAuthorizations.has(key)) return;
  if (!this.candidateRelayAuthorizations.has(key)) {
    while (
      this.candidateRelayAuthorizations.size >=
      STUDIO_LIVE_CANDIDATE_AUTHORIZATION_CACHE_LIMIT
    ) {
      const oldestKey = this.candidateRelayAuthorizations.keys().next().value as
        | string
        | undefined;
      if (!oldestKey) break;
      this.candidateRelayAuthorizations.delete(oldestKey);
    }
  } else {
    this.candidateRelayAuthorizations.delete(key);
  }
  this.candidateRelayAuthorizations.set(key, {
    workId,
    shareId,
    left,
    leftAuthorizationSequence: left.authorizationSequence,
    leftPrincipal,
    right,
    rightAuthorizationSequence: right.authorizationSequence,
    rightPrincipal,
    expiresAt: now + STUDIO_LIVE_CANDIDATE_AUTHORIZATION_CACHE_MS,
  });
}

export function purgeExpiredCandidateRelayAuthorizations(
  this: StudioLiveGatewayHost,
  now = Date.now()
): void {
  for (const [key, authorization] of this.candidateRelayAuthorizations) {
    if (authorization.expiresAt <= now) this.candidateRelayAuthorizations.delete(key);
  }
}

export function deleteCandidateRelayAuthorization(
  this: StudioLiveGatewayHost,
  workId: string,
  shareId: string,
  firstConnectionId: string,
  secondConnectionId: string
): void {
  this.candidateRelayAuthorizations.delete(
    this.candidateRelayAuthorizationKey(
      workId,
      shareId,
      firstConnectionId,
      secondConnectionId
    )
  );
}

export function deleteCandidateRelayAuthorizationsForShare(
  this: StudioLiveGatewayHost,
  workId: string,
  shareId: string,
  connectionId: string
): void {
  for (const [key, authorization] of this.candidateRelayAuthorizations) {
    if (
      authorization.workId === workId &&
      authorization.shareId === shareId &&
      (authorization.left.connectionId === connectionId ||
        authorization.right.connectionId === connectionId)
    ) {
      this.candidateRelayAuthorizations.delete(key);
    }
  }
}

export function deleteCandidateRelayAuthorizationsForSocket(
  this: StudioLiveGatewayHost,
  connectionId: string
): void {
  for (const [key, authorization] of this.candidateRelayAuthorizations) {
    if (
      authorization.left.connectionId === connectionId ||
      authorization.right.connectionId === connectionId
    ) {
      this.candidateRelayAuthorizations.delete(key);
    }
  }
}
