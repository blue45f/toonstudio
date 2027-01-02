import {
  parseStudioLiveLockResourceScope,
  studioLiveLockResourcesConflict,
} from "@toonstudio/contracts/studio-live-lock-resource";
import type {
  StudioLiveEnvelope,
  StudioLiveLockAcquireResult,
  StudioLiveLockReleaseResult,
} from "../studio-live-collaboration-protocol";
import { copyParticipant, lockPriority } from "../studio-live-room-values";
import type {
  PendingStudioLiveLockClaim,
  PendingStudioLiveLockRelease,
  StudioLiveLock,
} from "./room-types";

export function sortAndCopyLocks(locks: ReadonlyMap<string, StudioLiveLock>): StudioLiveLock[] {
  return Array.from(locks.values(), (lock) => ({
    ...lock,
    owner: copyParticipant(lock.owner),
  })).sort((a, b) => a.resource.localeCompare(b.resource));
}

export function findConflictingLock(
  locks: ReadonlyMap<string, StudioLiveLock>,
  selfSessionId: string,
  resource: string,
  now: number,
): StudioLiveLock | null {
  for (const lock of locks.values()) {
    if (lock.owner.sessionId === selfSessionId || lock.leaseUntil <= now) continue;
    if (studioLiveLockResourcesConflict(resource, lock.resource)) return lock;
  }
  return null;
}

export function applyLockClaimToMap(
  locks: Map<string, StudioLiveLock>,
  envelope: StudioLiveEnvelope<"lock:claim">,
  now: number,
): boolean {
  const candidate: StudioLiveLock = {
    resource: envelope.payload.resource,
    claimId: envelope.payload.claimId,
    owner: copyParticipant(envelope.sender),
    leaseUntil: envelope.payload.leaseUntil,
  };
  const conflicting = Array.from(locks.values()).filter(
    (lock) =>
      lock.owner.sessionId !== candidate.owner.sessionId &&
      lock.leaseUntil > now &&
      studioLiveLockResourcesConflict(lock.resource, candidate.resource),
  );
  const candidateScope = parseStudioLiveLockResourceScope(candidate.resource);
  const losesConflict = conflicting.some((lock) => {
    if (lock.resource === candidate.resource) {
      return lockPriority(candidate) >= lockPriority(lock);
    }
    const lockScope = parseStudioLiveLockResourceScope(lock.resource);
    // Ancestor precedence: a page claim beats its descendant element and layer claims in every
    // delivery order, so all rooms converge on the page lease instead of the claim-id order.
    if (candidateScope?.kind === "page" && lockScope?.kind === "element") return false;
    if (candidateScope?.kind === "element" && lockScope?.kind === "page") return true;
    if (candidateScope?.kind === "page" && lockScope?.kind === "layer") return false;
    if (candidateScope?.kind === "layer" && lockScope?.kind === "page") return true;
    return lockPriority(candidate) >= lockPriority(lock);
  });
  if (losesConflict) return false;
  for (const lock of conflicting) locks.delete(lock.resource);
  locks.set(candidate.resource, candidate);
  return true;
}

export function applyLockReleaseToMap(
  locks: Map<string, StudioLiveLock>,
  envelope: StudioLiveEnvelope<"lock:release">,
): boolean {
  const current = locks.get(envelope.payload.resource);
  if (
    !current ||
    current.owner.sessionId !== envelope.sender.sessionId ||
    current.claimId !== envelope.payload.claimId
  ) {
    return false;
  }
  locks.delete(envelope.payload.resource);
  return true;
}

export function pruneExpiredLocks(
  locks: Map<string, StudioLiveLock>,
  selfSessionId: string,
  hasPeer: (sessionId: string) => boolean,
  now: number,
): boolean {
  let locksChanged = false;
  for (const [resource, lock] of locks) {
    if (lock.leaseUntil > now && hasPeer(lock.owner.sessionId)) continue;
    if (lock.owner.sessionId === selfSessionId && lock.leaseUntil > now) continue;
    locks.delete(resource);
    locksChanged = true;
  }
  return locksChanged;
}

export function deleteLocksByOwner(
  locks: Map<string, StudioLiveLock>,
  sessionId: string,
): boolean {
  let locksChanged = false;
  for (const [resource, lock] of locks) {
    if (lock.owner.sessionId !== sessionId) continue;
    locks.delete(resource);
    locksChanged = true;
  }
  return locksChanged;
}

export function validateTransportLockAcquireResult(
  pending: PendingStudioLiveLockClaim,
  result: StudioLiveLockAcquireResult,
  selfSessionId: string,
  now: number,
): StudioLiveLockAcquireResult {
  if (result.resource !== pending.resource || result.requestId !== pending.requestId) {
    return {
      status: "denied",
      resource: pending.resource,
      requestId: pending.requestId,
      code: "response_mismatch",
      message: "팀 서버의 편집 잠금 응답 식별자가 요청과 일치하지 않아요.",
    };
  }
  if (result.status === "acquired") {
    const lock = result.lock;
    if (
      lock.resource !== pending.resource ||
      lock.owner.sessionId !== selfSessionId ||
      !Number.isFinite(lock.leaseUntil) ||
      lock.leaseUntil <= now
    ) {
      return {
        status: "denied",
        resource: pending.resource,
        requestId: pending.requestId,
        code: "invalid_response",
        message: "팀 서버가 유효하지 않은 편집 잠금 정보를 반환했어요.",
      };
    }
  }
  return result;
}

export function validateTransportLockReleaseResult(
  pending: PendingStudioLiveLockRelease,
  result: StudioLiveLockReleaseResult,
): StudioLiveLockReleaseResult {
  if (
    result.resource !== pending.request.resource ||
    result.requestId !== pending.request.requestId ||
    result.claimId !== pending.request.claimId
  ) {
    return {
      status: "denied",
      resource: pending.request.resource,
      requestId: pending.request.requestId,
      claimId: pending.request.claimId,
      code: "response_mismatch",
      message: "팀 서버의 편집 잠금 해제 응답 식별자가 요청과 일치하지 않아요.",
    };
  }
  return result;
}
