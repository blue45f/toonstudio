/**
 * 동시 편집 골격. 누가 어느 컷·층을 보고 고치는지(프레즌스)와, 같은
 * 곳을 동시에 고쳤을 때 원고 데이터를 지키는 충돌 해결 규칙만 세운다.
 * 실제 실시간 동기화 실행은 이 골격 밖이며, 원고 충돌은 자동으로
 * 덮어쓰지 않고 사람이 고르게 한다.
 */

export type CoEditingTargetKind = "cut" | "layer" | "metadata";

export interface CoEditingPresence {
  readonly userId: string;
  readonly displayNameKo: string;
  readonly targetKind: CoEditingTargetKind;
  readonly targetId: string;
  readonly mode: "viewing" | "editing";
  /** 마지막 활동 시각(epoch ms). */
  readonly lastSeenAt: number;
}

export type CoEditingPresenceState = "active" | "idle" | "stale";

export function coEditingPresenceState(
  presence: CoEditingPresence,
  now: number,
  idleAfterMs = 60_000,
  staleAfterMs = 300_000,
): CoEditingPresenceState {
  const elapsed = now - presence.lastSeenAt;
  if (!Number.isFinite(elapsed) || elapsed >= staleAfterMs) return "stale";
  if (elapsed >= idleAfterMs) return "idle";
  return "active";
}

export function summarizeCoEditingPresence(
  presences: readonly CoEditingPresence[],
  now: number,
): {
  readonly activeEditors: number;
  readonly activeViewers: number;
  readonly labelKo: string;
} {
  const active = presences.filter(
    (presence) => coEditingPresenceState(presence, now) === "active",
  );
  const activeEditors = active.filter((presence) => presence.mode === "editing").length;
  const activeViewers = active.length - activeEditors;
  return {
    activeEditors,
    activeViewers,
    labelKo: active.length === 0
      ? "지금 함께 보는 사람이 없어요."
      : `편집 중 ${activeEditors}명 · 보는 중 ${activeViewers}명`,
  };
}

export type CoEditingConflictKind = "none" | "metadata" | "manuscript";
export type CoEditingResolution = "no-action" | "last-writer" | "manual-choice";

export interface CoEditingConflict {
  readonly kind: CoEditingConflictKind;
  readonly resolution: CoEditingResolution;
  readonly summaryKo: string;
}

/**
 * 같은 컷·층을 두 사람이 고치면 원고 충돌로 보고 양쪽을 버전으로
 * 남긴 뒤 사람이 고른다. 제목 같은 메타데이터만 마지막 저장을 쓴다.
 */
export function classifyCoEditingConflict(input: {
  readonly mine: Pick<CoEditingPresence, "targetKind" | "targetId" | "mode">;
  readonly theirs: Pick<CoEditingPresence, "targetKind" | "targetId" | "mode">;
}): CoEditingConflict {
  const sameTarget = input.mine.targetKind === input.theirs.targetKind
    && input.mine.targetId === input.theirs.targetId;
  const bothEditing = input.mine.mode === "editing" && input.theirs.mode === "editing";
  if (!sameTarget || !bothEditing) {
    return {
      kind: "none", resolution: "no-action",
      summaryKo: "같은 곳을 동시에 고치고 있지 않아요.",
    };
  }
  if (input.mine.targetKind === "metadata") {
    return {
      kind: "metadata", resolution: "last-writer",
      summaryKo: "메타데이터는 마지막 저장을 써요. 원고 내용은 건드리지 않아요.",
    };
  }
  return {
    kind: "manuscript", resolution: "manual-choice",
    summaryKo: "같은 원고 위치를 동시에 고쳤어요. 양쪽을 버전으로 남기고 직접 골라요. 자동으로 덮어쓰지 않아요.",
  };
}

export const CO_EDITING_RESOLUTION_OPTIONS: readonly {
  readonly id: "keep-mine" | "keep-theirs" | "keep-both";
  readonly labelKo: string;
}[] = [
  { id: "keep-mine", labelKo: "내 버전 유지" },
  { id: "keep-theirs", labelKo: "상대 버전 유지" },
  { id: "keep-both", labelKo: "둘 다 버전으로 보관" },
];
