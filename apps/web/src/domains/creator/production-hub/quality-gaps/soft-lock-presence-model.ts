/**
 * 소프트 락 + 프레즌스 — 순수 판정 모델.
 *
 * 같은 컷·회차를 두 사람이 동시에 고쳐 덮어쓰는 사고를 줄이기 위한 모델이다.
 * "소프트" 락이라 편집 자체를 막지 않고, 누가 편집 중인지 보여 주고 충돌을
 * 경고하는 데까지만 책임진다. 강제 해제는 사유를 남긴 경우에만 허용한다.
 *
 * 기본값은 꺼짐이다: 프레즌스 표시와 소프트 락 모두 작가가 직접 켜기 전에는
 * 동작하지 않는다(DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS). 시간은 전부 호출자가
 * 넘기는 epoch 밀리초로 판정해 테스트와 서버·클라이언트 판정을 일치시킨다.
 */
import type { BilingualLabel } from "../production-labels";

export interface SoftLockPresenceSettings {
  /** 누가 보고·편집 중인지 표시할지. 기본 꺼짐. */
  readonly presenceEnabled: boolean;
  /** 소프트 락을 걸고 충돌을 경고할지. 기본 꺼짐. */
  readonly softLockEnabled: boolean;
  /** 락 유지 시간(ms). 갱신 없이 이 시간이 지나면 만료로 본다. */
  readonly lockTtlMs: number;
  /** 마지막 신호 뒤 이 시간(ms)이 지나면 프레즌스에서 사라진 것으로 본다. */
  readonly presenceStaleAfterMs: number;
}

/** 기본 설정: 프레즌스·소프트 락 모두 꺼짐. 켜는 것은 작가의 명시적 선택이다. */
export const DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS: SoftLockPresenceSettings = Object.freeze({
  presenceEnabled: false,
  softLockEnabled: false,
  lockTtlMs: 15 * 60 * 1000,
  presenceStaleAfterMs: 60 * 1000,
});

export type PresenceActivity = "viewing" | "editing" | "reviewing";

export interface PresenceEntry {
  readonly userId: string;
  readonly displayName: string;
  /** 컷·회차 등 대상 식별자. */
  readonly resourceId: string;
  readonly activity: PresenceActivity;
  /** 마지막 신호 시각(epoch ms). */
  readonly lastSeenAtMs: number;
}

export interface SoftLock {
  readonly resourceId: string;
  readonly holderId: string;
  readonly holderName: string;
  readonly acquiredAtMs: number;
  readonly expiresAtMs: number;
  readonly reason?: string;
}

export function isSoftLockActive(lock: SoftLock, nowMs: number): boolean {
  return nowMs < lock.expiresAtMs;
}

/** 남은 락 시간(ms). 만료됐으면 0. */
export function softLockRemainingMs(lock: SoftLock, nowMs: number): number {
  return Math.max(0, lock.expiresAtMs - nowMs);
}

// ---------------------------------------------------------------------------
// 락 획득·강제 해제 판정
// ---------------------------------------------------------------------------

/** 강제 해제를 요청할 수 있는 역할. 열람 전용 역할은 강제 해제할 수 없다. */
export type SoftLockActorRole = "owner" | "editor" | "viewer";

export interface SoftLockRequest {
  readonly resourceId: string;
  readonly userId: string;
  readonly userName: string;
  readonly nowMs: number;
  /** 다른 사람이 잡은 락을 강제로 넘겨받으려는 경우 true. 사유가 반드시 필요하다. */
  readonly force?: boolean;
  readonly forceReason?: string;
  readonly actorRole?: SoftLockActorRole;
}

export type SoftLockOutcome =
  | "granted"
  | "renewed"
  | "granted-by-force"
  | "blocked-by-other"
  | "force-rejected"
  | "disabled";

export interface SoftLockDecision {
  readonly outcome: SoftLockOutcome;
  /** 획득·갱신·강제 획득에 성공했을 때의 새 락. 그 외에는 null. */
  readonly lock: SoftLock | null;
  /** 충돌 상대(기존 락 보유자). 충돌이 없으면 null. */
  readonly conflictingLock: SoftLock | null;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

function newLock(request: SoftLockRequest, settings: SoftLockPresenceSettings, reason?: string): SoftLock {
  return {
    resourceId: request.resourceId,
    holderId: request.userId,
    holderName: request.userName,
    acquiredAtMs: request.nowMs,
    expiresAtMs: request.nowMs + settings.lockTtlMs,
    ...(reason !== undefined ? { reason } : {}),
  };
}

/**
 * 락 획득을 판정한다.
 * - 설정이 꺼져 있으면 락을 만들지 않고 disabled를 돌려준다.
 * - 기존 락이 없거나 만료됐으면 granted, 본인 락이면 만료 시각을 늘려 renewed.
 * - 다른 사람이 잡고 있으면 blocked-by-other. 단, 강제 요청이면서 사유가 있고
 *   역할이 owner/editor이면 granted-by-force로 넘겨주고 기존 보유자를 함께 돌려준다
 *   (호출자가 기존 보유자에게 알릴 수 있도록).
 */
export function evaluateSoftLockRequest(
  existing: SoftLock | null,
  request: SoftLockRequest,
  settings: SoftLockPresenceSettings = DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS,
): SoftLockDecision {
  if (!settings.softLockEnabled) {
    return {
      outcome: "disabled",
      lock: null,
      conflictingLock: null,
      detail: { ko: "소프트 락이 꺼져 있어 락을 걸지 않아요.", en: "Soft lock is off, so no lock is taken." },
      detailValues: {},
    };
  }
  if (existing === null || existing.resourceId !== request.resourceId || !isSoftLockActive(existing, request.nowMs)) {
    return {
      outcome: "granted",
      lock: newLock(request, settings),
      conflictingLock: null,
      detail: { ko: "편집 락을 잡았어요.", en: "Edit lock acquired." },
      detailValues: {},
    };
  }
  if (existing.holderId === request.userId) {
    return {
      outcome: "renewed",
      lock: { ...existing, expiresAtMs: request.nowMs + settings.lockTtlMs },
      conflictingLock: null,
      detail: { ko: "편집 락을 갱신했어요.", en: "Edit lock renewed." },
      detailValues: {},
    };
  }
  if (request.force === true) {
    const reason = request.forceReason?.trim() ?? "";
    const roleAllowed = request.actorRole === "owner" || request.actorRole === "editor";
    if (reason.length === 0 || !roleAllowed) {
      return {
        outcome: "force-rejected",
        lock: null,
        conflictingLock: existing,
        detail: {
          ko: "강제 해제는 사유를 남기고 편집 권한이 있을 때만 할 수 있어요.",
          en: "Force release needs a reason and an editing role.",
        },
        detailValues: {},
      };
    }
    return {
      outcome: "granted-by-force",
      lock: newLock(request, settings, reason),
      conflictingLock: existing,
      detail: {
        ko: "{holderName}의 락을 사유를 남기고 넘겨받았어요: {reason}",
        en: "Took over {holderName}'s lock with a recorded reason: {reason}",
      },
      detailValues: { holderName: existing.holderName, reason },
    };
  }
  return {
    outcome: "blocked-by-other",
    lock: null,
    conflictingLock: existing,
    detail: {
      ko: "{holderName}이(가) 편집 중이에요. 끝나면 이어서 편집할 수 있어요.",
      en: "{holderName} is editing. You can continue when they finish.",
    },
    detailValues: { holderName: existing.holderName },
  };
}

export interface SoftLockReleaseRequest {
  readonly userId: string;
  readonly nowMs: number;
  readonly force?: boolean;
  readonly forceReason?: string;
  readonly actorRole?: SoftLockActorRole;
}

export type SoftLockReleaseOutcome =
  | "released"
  | "already-expired"
  | "not-holder"
  | "force-rejected";

export interface SoftLockReleaseDecision {
  readonly outcome: SoftLockReleaseOutcome;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/** 락 해제를 판정한다. 보유자 본인 해제가 원칙이고, 타인 해제는 강제 해제 규칙을 따른다. */
export function evaluateSoftLockRelease(
  lock: SoftLock,
  request: SoftLockReleaseRequest,
): SoftLockReleaseDecision {
  if (!isSoftLockActive(lock, request.nowMs)) {
    return {
      outcome: "already-expired",
      detail: { ko: "이미 만료된 락이에요.", en: "The lock has already expired." },
      detailValues: {},
    };
  }
  if (lock.holderId === request.userId) {
    return {
      outcome: "released",
      detail: { ko: "편집 락을 풀었어요.", en: "Edit lock released." },
      detailValues: {},
    };
  }
  if (request.force === true) {
    const reason = request.forceReason?.trim() ?? "";
    const roleAllowed = request.actorRole === "owner" || request.actorRole === "editor";
    if (reason.length > 0 && roleAllowed) {
      return {
        outcome: "released",
        detail: {
          ko: "{holderName}의 락을 사유를 남기고 풀었어요: {reason}",
          en: "Released {holderName}'s lock with a recorded reason: {reason}",
        },
        detailValues: { holderName: lock.holderName, reason },
      };
    }
    return {
      outcome: "force-rejected",
      detail: {
        ko: "강제 해제는 사유를 남기고 편집 권한이 있을 때만 할 수 있어요.",
        en: "Force release needs a reason and an editing role.",
      },
      detailValues: {},
    };
  }
  return {
    outcome: "not-holder",
    detail: {
      ko: "{holderName}의 락이라 본인만 풀 수 있어요.",
      en: "Only {holderName} can release this lock.",
    },
    detailValues: { holderName: lock.holderName },
  };
}

// ---------------------------------------------------------------------------
// 프레즌스(편집 중 표시)와 충돌 경고
// ---------------------------------------------------------------------------

/** 오래된 신호를 걷어낸 프레즌스 목록. 입력 순서를 유지한다. */
export function prunePresence(
  entries: readonly PresenceEntry[],
  nowMs: number,
  settings: SoftLockPresenceSettings = DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS,
): readonly PresenceEntry[] {
  return entries.filter((entry) => nowMs - entry.lastSeenAtMs <= settings.presenceStaleAfterMs);
}

export interface PresenceSummary {
  readonly enabled: boolean;
  /** 같은 대상을 편집 중인 다른 사람들(본인 제외). */
  readonly otherEditors: readonly PresenceEntry[];
  readonly otherViewers: readonly PresenceEntry[];
  readonly otherReviewers: readonly PresenceEntry[];
}

/**
 * 대상 하나에 대한 "누가 보고·편집 중인지" 요약.
 * 프레즌스가 꺼져 있으면 enabled=false이고 목록은 비어 있다(꺼진 것을 켜진 척하지 않는다).
 * 같은 사람이 여러 신호를 보냈으면 가장 최근 신호 하나만 남긴다.
 */
export function summarizePresence(
  entries: readonly PresenceEntry[],
  resourceId: string,
  currentUserId: string,
  nowMs: number,
  settings: SoftLockPresenceSettings = DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS,
): PresenceSummary {
  if (!settings.presenceEnabled) {
    return { enabled: false, otherEditors: [], otherViewers: [], otherReviewers: [] };
  }
  const latestByUser = new Map<string, PresenceEntry>();
  for (const entry of prunePresence(entries, nowMs, settings)) {
    if (entry.resourceId !== resourceId || entry.userId === currentUserId) continue;
    const kept = latestByUser.get(entry.userId);
    if (kept === undefined || entry.lastSeenAtMs > kept.lastSeenAtMs) {
      latestByUser.set(entry.userId, entry);
    }
  }
  const others = [...latestByUser.values()];
  return {
    enabled: true,
    otherEditors: others.filter((entry) => entry.activity === "editing"),
    otherViewers: others.filter((entry) => entry.activity === "viewing"),
    otherReviewers: others.filter((entry) => entry.activity === "reviewing"),
  };
}

/** none=경고 없음 · info=보는 사람만 있음 · warn=다른 사람이 편집 중이거나 락을 잡음 */
export type EditConflictLevel = "none" | "info" | "warn";

export interface EditConflictWarning {
  readonly level: EditConflictLevel;
  /** 충돌 상대 이름 목록(중복 제거). */
  readonly conflictingNames: readonly string[];
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/**
 * 편집을 시작하려는 사람에게 보여 줄 충돌 경고를 판정한다.
 * 소프트 락이 꺼져 있으면 락은 보지 않고, 프레즌스가 꺼져 있으면 프레즌스는 보지 않는다.
 * 둘 다 꺼져 있으면 항상 none이다.
 */
export function evaluateEditConflict(input: {
  readonly lock: SoftLock | null;
  readonly presence: readonly PresenceEntry[];
  readonly resourceId: string;
  readonly currentUserId: string;
  readonly nowMs: number;
  readonly settings?: SoftLockPresenceSettings;
}): EditConflictWarning {
  const settings = input.settings ?? DEFAULT_SOFT_LOCK_PRESENCE_SETTINGS;
  const names = new Set<string>();

  if (
    settings.softLockEnabled &&
    input.lock !== null &&
    input.lock.resourceId === input.resourceId &&
    input.lock.holderId !== input.currentUserId &&
    isSoftLockActive(input.lock, input.nowMs)
  ) {
    names.add(input.lock.holderName);
  }

  const summary = summarizePresence(
    input.presence,
    input.resourceId,
    input.currentUserId,
    input.nowMs,
    settings,
  );
  for (const editor of summary.otherEditors) names.add(editor.displayName);

  if (names.size > 0) {
    const joined = [...names].join(" · ");
    return {
      level: "warn",
      conflictingNames: [...names],
      detail: {
        ko: "{names}이(가) 같은 곳을 편집 중이에요. 동시에 고치면 덮어쓸 수 있어요.",
        en: "{names} is editing the same place. Editing at once may overwrite changes.",
      },
      detailValues: { names: joined },
    };
  }

  const watchers = [...summary.otherViewers, ...summary.otherReviewers];
  if (watchers.length > 0) {
    const watcherNames = [...new Set(watchers.map((entry) => entry.displayName))];
    return {
      level: "info",
      conflictingNames: [],
      detail: {
        ko: "{names}이(가) 보고 있어요.",
        en: "{names} is viewing.",
      },
      detailValues: { names: watcherNames.join(" · ") },
    };
  }

  return {
    level: "none",
    conflictingNames: [],
    detail: { ko: "겹치는 편집이 없어요.", en: "No overlapping editing." },
    detailValues: {},
  };
}
