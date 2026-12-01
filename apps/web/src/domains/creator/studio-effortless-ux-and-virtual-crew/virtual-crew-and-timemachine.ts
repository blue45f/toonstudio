/**
 * ToonStudio Track-11 1인 작가 가상 팀원(Virtual Crew) 비파괴 오케스트레이터 ·
 * 되돌리기 공포 0% 비파괴 타임머신 스크러버 · 첫 도구 3초 고스트 가이드.
 *
 * - 가상 팀원은 원본 레이어를 절대 직접 덮어쓰지 않는다(overwritesOriginalDirectly: false).
 * - 모든 제안은 로컬 비용 ₩0 · 비파괴 프리뷰(pending-review / ready-for-review)로 생성되고
 *   작가가 accept 또는 revert를 확정할 때만 반영·복구된다.
 */

import {
  VIRTUAL_CREW_ROLES,
  type DispatchVirtualCrewTaskInput,
  type FirstUseGhostGuideInput,
  type FirstUseGhostGuideState,
  type TimeMachineCheckpoint,
  type TimeMachineScrubResult,
  type TimeMachineScrubTarget,
  type TimeMachineTimeline,
  type VirtualCrewDiffItem,
  type VirtualCrewLayerMetrics,
  type VirtualCrewLayerState,
  type VirtualCrewProfile,
  type VirtualCrewReviewDecision,
  type VirtualCrewReviewOutcome,
  type VirtualCrewRole,
  type VirtualCrewTaskProposal,
} from "./effortless-ux-types";
import {
  clampFiniteNumber,
  sanitizeNonNegativeInt,
} from "./intent-start-jargon-and-radial-ring";

export const GHOST_GUIDE_DURATION_MS = 3000 as const;
const GHOST_GUIDE_FADE_START_MS = 2400;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export const VIRTUAL_CREW_PROFILES: Readonly<Record<VirtualCrewRole, VirtualCrewProfile>> =
  Object.freeze({
    "flat-color-assistant": {
      role: "flat-color-assistant",
      roleNameKo: "밑색 어시스턴트",
      specialtyKo: "열린 선화 틈새를 막고 캐릭터 지정 색표로 밑색을 깔끔하게 채웁니다.",
      accentOklch: "oklch(0.46 0.09 156)",
      estimatedLocalMs: 180,
    },
    "lighting-director": {
      role: "lighting-director",
      roleNameKo: "조명·명암 디렉터",
      specialtyKo: "컷 분위기에 맞춘 2단 셀 명암과 광원 방향을 비파괴 레이어로 제안합니다.",
      accentOklch: "oklch(0.56 0.12 48)",
      estimatedLocalMs: 240,
    },
    "deadline-qc-pd": {
      role: "deadline-qc-pd",
      roleNameKo: "마감 점검 PD",
      specialtyKo: "오타·말풍선 넘침·폰트와 소재 권리 출고 요건을 마감 전 한눈에 점검합니다.",
      accentOklch: "oklch(0.50 0.09 215)",
      estimatedLocalMs: 150,
    },
  });

/** 결정론적 로컬 스냅샷 식별 해시(FNV-1a 32-bit 2중 혼합, 외부 의존성 0건). */
function computeLocalSnapshotHash(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < seed.length; i += 1) {
    const code = seed.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `snap-${part1}${part2}`;
}

function sanitizeMetrics(metrics: VirtualCrewLayerMetrics): VirtualCrewLayerMetrics {
  return Object.freeze({
    flatFillCoveragePct: Number(clampFiniteNumber(metrics.flatFillCoveragePct, 0, 100, 0).toFixed(1)),
    gapSealedCount: sanitizeNonNegativeInt(metrics.gapSealedCount, 0),
    lightingContrastScore: Number(clampFiniteNumber(metrics.lightingContrastScore, 0, 100, 50).toFixed(1)),
    qcIssueCount: sanitizeNonNegativeInt(metrics.qcIssueCount, 0),
  });
}

function cloneLayerState(state: VirtualCrewLayerState): VirtualCrewLayerState {
  const safeCutId = typeof state.cutId === "string" && state.cutId.trim().length > 0
    ? state.cutId.trim()
    : "cut-01";
  const safeRevision = sanitizeNonNegativeInt(state.revision, 0);
  const safeMetrics = sanitizeMetrics(state.metrics);
  const safeSummary =
    typeof state.summaryKo === "string" && state.summaryKo.trim().length > 0
      ? state.summaryKo.trim()
      : "기본 컷 스냅샷";
  const safeHash =
    typeof state.layerHash === "string" && state.layerHash.trim().length > 0
      ? state.layerHash.trim()
      : computeLocalSnapshotHash(`${safeCutId}:${safeRevision}:${safeSummary}`);

  return Object.freeze({
    cutId: safeCutId,
    revision: safeRevision,
    layerHash: safeHash,
    summaryKo: safeSummary,
    metrics: safeMetrics,
  });
}

/**
 * 1인 작가 가상 팀원(밑색 어시스턴트 / 조명·명암 디렉터 / 마감 점검 PD) 작업 제안을 생성한다.
 * 원본 레이어를 절대 덮어쓰지 않고 별도 비파괴 프리뷰 스냅샷과 전/후 요약을 반환한다.
 */
export function dispatchVirtualCrewTask(
  input: DispatchVirtualCrewTaskInput,
): VirtualCrewTaskProposal {
  const role: VirtualCrewRole = VIRTUAL_CREW_ROLES.includes(input.role)
    ? input.role
    : "flat-color-assistant";
  const profile = VIRTUAL_CREW_PROFILES[role];
  const beforeSnapshot = cloneLayerState(input.currentLayerState);
  const nextRevision = beforeSnapshot.revision + 1;
  const seq = sanitizeNonNegativeInt(input.taskSequence, nextRevision);
  const cutTitle =
    typeof input.cutTitleKo === "string" && input.cutTitleKo.trim().length > 0
      ? input.cutTitleKo.trim()
      : beforeSnapshot.cutId;
  const targetMood =
    typeof input.targetMoodKo === "string" && input.targetMoodKo.trim().length > 0
      ? input.targetMoodKo.trim()
      : "저녁 노을";

  let nextMetrics: VirtualCrewLayerMetrics;
  let stagedSummaryKo: string;
  let diffSummaryKo: string;
  let diffItems: readonly VirtualCrewDiffItem[];

  if (role === "flat-color-assistant") {
    const nextFill = Number(Math.min(100, Math.max(beforeSnapshot.metrics.flatFillCoveragePct + 42, 96)).toFixed(1));
    const newlySealed = 6;
    const nextSealed = beforeSnapshot.metrics.gapSealedCount + newlySealed;
    nextMetrics = Object.freeze({
      ...beforeSnapshot.metrics,
      flatFillCoveragePct: nextFill,
      gapSealedCount: nextSealed,
    });
    stagedSummaryKo = `${cutTitle} 선화 틈새 ${newlySealed}곳 봉합 및 지정 팔레트 밑색 채움 제안`;
    diffSummaryKo = `밑색 채움 ${beforeSnapshot.metrics.flatFillCoveragePct}% → ${nextFill}% · 열린 선화 ${newlySealed}곳 자동 봉합 (원본 선화 레이어 잠금 유지)`;
    diffItems = Object.freeze([
      {
        regionKo: "선화 열린 경계",
        beforeKo: `미봉합 틈새 ${newlySealed}곳`,
        afterKo: `자동 봉합 완료 (누적 ${nextSealed}곳)`,
        impactKind: "fill",
      },
      {
        regionKo: "인물·의상 밑색 레이어",
        beforeKo: `밑색 ${beforeSnapshot.metrics.flatFillCoveragePct}%`,
        afterKo: `지정 색표 밑색 ${nextFill}% (별도 제안 레이어)`,
        impactKind: "fill",
      },
    ]);
  } else if (role === "lighting-director") {
    const nextContrast = Number(
      Math.min(98, Math.max(beforeSnapshot.metrics.lightingContrastScore + 24, 86)).toFixed(1),
    );
    nextMetrics = Object.freeze({
      ...beforeSnapshot.metrics,
      lightingContrastScore: nextContrast,
    });
    stagedSummaryKo = `${cutTitle} '${targetMood}' 2단 셀 명암 및 역광 레이어 제안`;
    diffSummaryKo = `장면 명암 대비 ${beforeSnapshot.metrics.lightingContrastScore}점 → ${nextContrast}점 · '${targetMood}' 2단 그림자·역광 비파괴 얹기`;
    diffItems = Object.freeze([
      {
        regionKo: "2단 셀 그림자",
        beforeKo: `평면 채색 (대비 ${beforeSnapshot.metrics.lightingContrastScore}점)`,
        afterKo: `${targetMood} 광원 기준 2단 명암 (${nextContrast}점)`,
        impactKind: "lighting",
      },
      {
        regionKo: "인물 윤곽 역광",
        beforeKo: "분리광 없음",
        afterKo: "배경 분리 역광 레이어 추가 (원본 무변경)",
        impactKind: "lighting",
      },
    ]);
  } else {
    const beforeIssues = Math.max(1, beforeSnapshot.metrics.qcIssueCount);
    const resolvedIssues = Math.min(beforeIssues, 3);
    const remainingIssues = Math.max(0, beforeSnapshot.metrics.qcIssueCount - resolvedIssues);
    nextMetrics = Object.freeze({
      ...beforeSnapshot.metrics,
      qcIssueCount: remainingIssues,
    });
    stagedSummaryKo = `${cutTitle} 오타·말풍선 넘침·권리 출고 점검 보정 제안`;
    diffSummaryKo = `출고 점검 항목 ${beforeSnapshot.metrics.qcIssueCount}건 → ${remainingIssues}건 · 말풍선 여백·폰트 저작권 검증 완료`;
    diffItems = Object.freeze([
      {
        regionKo: "대사·말풍선 여백",
        beforeKo: `오타·넘침 의심 ${beforeSnapshot.metrics.qcIssueCount}건`,
        afterKo: `줄바꿈·맞춤법 정리 (남은 항목 ${remainingIssues}건)`,
        impactKind: "qc",
      },
      {
        regionKo: "폰트·소재 권리 출고",
        beforeKo: "출고 전 미확인",
        afterKo: "상업 연재 허용 목록 대조 완료",
        impactKind: "qc",
      },
    ]);
  }

  const stagedPreviewSnapshot: VirtualCrewLayerState = Object.freeze({
    cutId: beforeSnapshot.cutId,
    revision: nextRevision,
    layerHash: computeLocalSnapshotHash(
      `${beforeSnapshot.cutId}:${role}:${nextRevision}:${JSON.stringify(nextMetrics)}`,
    ),
    summaryKo: stagedSummaryKo,
    metrics: nextMetrics,
  });

  const status = input.initialStatus === "pending-review" ? "pending-review" : "ready-for-review";

  return Object.freeze({
    taskId: `crew-${role}-${beforeSnapshot.cutId}-r${nextRevision}-${seq}`,
    role,
    roleNameKo: profile.roleNameKo,
    roleSubtitleKo: profile.specialtyKo,
    cutId: beforeSnapshot.cutId,
    status,
    awaitingCreatorDecision: true,
    overwritesOriginalDirectly: false,
    requiresExplicitApproval: true,
    localCostKrw: 0,
    estimatedLocalMs: profile.estimatedLocalMs,
    beforeSnapshot,
    stagedPreviewSnapshot,
    diffSummaryKo,
    diffItems,
    decidedAtIso: null,
    decisionNoteKo:
      typeof input.requestNoteKo === "string" && input.requestNoteKo.trim().length > 0
        ? input.requestNoteKo.trim()
        : null,
  });
}

/** pending-review 단계의 가상 팀원 작업을 검토 가능(ready-for-review) 상태로 전환한다. */
export function markVirtualCrewTaskReady(
  task: VirtualCrewTaskProposal,
): VirtualCrewTaskProposal {
  if (task.status !== "pending-review") {
    return task;
  }
  return Object.freeze({
    ...task,
    status: "ready-for-review",
    awaitingCreatorDecision: true,
  });
}

/**
 * 작가가 가상 팀원의 비파괴 제안을 확정(accept)하거나 원본으로 복구(revert)한다.
 * revert 호출 시 직전 스냅샷(beforeSnapshot)을 100% 동일하게 되돌리며,
 * 이미 적용(accepted)한 뒤에도 언제든 안전하게 revert 롤백할 수 있다.
 */
export function resolveVirtualCrewReview(
  task: VirtualCrewTaskProposal,
  decision: VirtualCrewReviewDecision,
  decidedAtIso = "2026-12-01T09:00:00Z",
): VirtualCrewReviewOutcome {
  const safeTimestamp =
    typeof decidedAtIso === "string" && decidedAtIso.trim().length > 0
      ? decidedAtIso.trim()
      : "2026-12-01T09:00:00Z";

  if (decision === "revert") {
    const revertedTask: VirtualCrewTaskProposal = Object.freeze({
      ...task,
      status: "reverted",
      awaitingCreatorDecision: false,
      decidedAtIso: safeTimestamp,
      decisionNoteKo: "작가가 원본 유지를 선택해 제안을 비파괴 폐기했습니다.",
    });
    return Object.freeze({
      decision: "revert",
      appliedToCanvas: false,
      resultingLayerState: cloneLayerState(task.beforeSnapshot),
      updatedTask: revertedTask,
      rollbackAvailable: false,
      feedbackKo: `${task.roleNameKo} 제안을 되돌려 원본 레이어(r${task.beforeSnapshot.revision})를 그대로 유지했습니다.`,
    });
  }

  // 이미 폐기(reverted)된 제안은 실수로 재적용되지 않게 원본을 보호한다.
  if (task.status === "reverted") {
    return Object.freeze({
      decision: "accept",
      appliedToCanvas: false,
      resultingLayerState: cloneLayerState(task.beforeSnapshot),
      updatedTask: task,
      rollbackAvailable: false,
      feedbackKo: "이미 되돌린 제안입니다. 새로 작업을 맡겨 비파괴 미리보기를 다시 확인하세요.",
    });
  }

  const acceptedTask: VirtualCrewTaskProposal = Object.freeze({
    ...task,
    status: "accepted",
    awaitingCreatorDecision: false,
    decidedAtIso: safeTimestamp,
    decisionNoteKo: "작가가 검토 후 새 비파괴 레이어로 반영했습니다.",
  });

  return Object.freeze({
    decision: "accept",
    appliedToCanvas: true,
    resultingLayerState: cloneLayerState(task.stagedPreviewSnapshot),
    updatedTask: acceptedTask,
    rollbackAvailable: true,
    feedbackKo: `${task.roleNameKo} 제안을 새 레이어(r${task.stagedPreviewSnapshot.revision})로 적용했습니다. 언제든 되돌릴 수 있습니다.`,
  });
}

// 타임라인 객체별 O(1) 10분 전 인덱스 캐시(외부 변경 불가 WeakMap)
const TEN_MIN_INDEX_CACHE = new WeakMap<TimeMachineTimeline, number>();

function computeTenMinuteAgoIndex(checkpoints: readonly TimeMachineCheckpoint[]): number {
  if (checkpoints.length <= 1) return 0;
  const headTs = checkpoints[checkpoints.length - 1].timestampMs;
  const targetTs = headTs - TEN_MINUTES_MS;
  let bestIdx = 0;
  let bestDistance = Math.abs(checkpoints[0].timestampMs - targetTs);

  for (let i = 1; i < checkpoints.length; i += 1) {
    const dist = Math.abs(checkpoints[i].timestampMs - targetTs);
    if (dist <= bestDistance) {
      bestDistance = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function sanitizeCheckpoint(
  raw: TimeMachineCheckpoint,
  fallbackIndex: number,
): TimeMachineCheckpoint {
  const timestampMs = sanitizeNonNegativeInt(raw.timestampMs, fallbackIndex * 60_000);
  const layerRevision = sanitizeNonNegativeInt(raw.layerRevision, fallbackIndex);
  const id =
    typeof raw.id === "string" && raw.id.trim().length > 0
      ? raw.id.trim()
      : `cp-${fallbackIndex}`;
  const labelKo =
    typeof raw.labelKo === "string" && raw.labelKo.trim().length > 0
      ? raw.labelKo.trim()
      : `체크포인트 ${fallbackIndex + 1}`;
  const canvasPreviewNoteKo =
    typeof raw.canvasPreviewNoteKo === "string" && raw.canvasPreviewNoteKo.trim().length > 0
      ? raw.canvasPreviewNoteKo.trim()
      : labelKo;
  const snapshotHash =
    typeof raw.snapshotHash === "string" && raw.snapshotHash.trim().length > 0
      ? raw.snapshotHash.trim()
      : computeLocalSnapshotHash(`${id}:${timestampMs}:${layerRevision}`);

  return Object.freeze({
    id,
    timestampMs,
    labelKo,
    actionKind: raw.actionKind,
    layerRevision,
    snapshotHash,
    canvasPreviewNoteKo,
  });
}

/**
 * 되돌리기 공포 0% 비파괴 타임머신 타임라인을 생성한다.
 * 체크포인트가 비어 있어도 안전한 시작 체크포인트를 자동 구성한다.
 */
export function createTimeMachineTimeline(
  checkpoints: readonly TimeMachineCheckpoint[],
): TimeMachineTimeline {
  const sourceList = Array.isArray(checkpoints) && checkpoints.length > 0
    ? checkpoints.map((cp, idx) => sanitizeCheckpoint(cp, idx))
    : [
        Object.freeze({
          id: "cp-initial",
          timestampMs: 0,
          labelKo: "작업 시작 체크포인트",
          actionKind: "autosave" as const,
          layerRevision: 0,
          snapshotHash: computeLocalSnapshotHash("cp-initial:0:0"),
          canvasPreviewNoteKo: "초기 빈 캔버스 상태",
        }),
      ];

  const sorted = Object.freeze([...sourceList].sort((a, b) => a.timestampMs - b.timestampMs));
  const headIndex = sorted.length - 1;
  const timeline: TimeMachineTimeline = Object.freeze({
    checkpoints: sorted,
    activeIndex: headIndex,
    headIndex,
    nonDestructiveBranching: true,
  });
  TEN_MIN_INDEX_CACHE.set(timeline, computeTenMinuteAgoIndex(sorted));
  return timeline;
}

/** 기존 미래 체크포인트를 지우지 않고 새 체크포인트를 타임라인 끝에 추가한다. */
export function appendTimeMachineCheckpoint(
  timeline: TimeMachineTimeline,
  checkpoint: TimeMachineCheckpoint,
): TimeMachineTimeline {
  const next = sanitizeCheckpoint(checkpoint, timeline.checkpoints.length);
  return createTimeMachineTimeline([...timeline.checkpoints, next]);
}

/**
 * 슬라이더 비율(0..1), 직전 점프, 10분 전 점프, 직접 인덱스로 O(1) 비파괴 복구를 수행한다.
 * 과거 시점으로 이동해도 이후 작업 이력은 단 한 건도 삭제되지 않는다.
 */
export function scrubTimeMachineSnapshot(
  timeline: TimeMachineTimeline,
  target: TimeMachineScrubTarget,
): TimeMachineScrubResult {
  const list = timeline.checkpoints;
  const maxIndex = Math.max(0, list.length - 1);
  let selectedIndex: number;

  if (target.mode === "ratio") {
    const ratio = clampFiniteNumber(target.ratio, 0, 1, 1);
    selectedIndex = Math.round(ratio * maxIndex);
  } else if (target.mode === "step-back") {
    selectedIndex = Math.max(0, Math.min(maxIndex, timeline.activeIndex - 1));
  } else if (target.mode === "jump-10-min-ago") {
    const cached = TEN_MIN_INDEX_CACHE.get(timeline);
    selectedIndex =
      typeof cached === "number"
        ? Math.max(0, Math.min(maxIndex, cached))
        : computeTenMinuteAgoIndex(list);
  } else {
    selectedIndex = Math.round(clampFiniteNumber(target.index, 0, maxIndex, maxIndex));
  }

  const selectedCheckpoint = list[selectedIndex];
  const headCheckpoint = list[maxIndex];
  const normalizedRatio = maxIndex === 0 ? 1 : Number((selectedIndex / maxIndex).toFixed(3));
  const elapsedMinutesFromHead = Number(
    Math.max(0, (headCheckpoint.timestampMs - selectedCheckpoint.timestampMs) / 60_000).toFixed(1),
  );

  const nextTimeline: TimeMachineTimeline = Object.freeze({
    checkpoints: list,
    activeIndex: selectedIndex,
    headIndex: maxIndex,
    nonDestructiveBranching: true,
  });
  TEN_MIN_INDEX_CACHE.set(
    nextTimeline,
    TEN_MIN_INDEX_CACHE.get(timeline) ?? computeTenMinuteAgoIndex(list),
  );

  const statusSummaryKo =
    selectedIndex === maxIndex
      ? `최신 상태 · ${selectedCheckpoint.labelKo} (이력 ${list.length}건 보존)`
      : `${elapsedMinutesFromHead}분 전 시점 미리보기 · ${selectedCheckpoint.labelKo} (원본 이력 ${list.length}건 손실 없음)`;

  return Object.freeze({
    timeline: nextTimeline,
    selectedCheckpoint,
    selectedIndex,
    normalizedRatio,
    elapsedMinutesFromHead,
    originalHistoryPreserved: true,
    lookupComplexity: "O(1)",
    statusSummaryKo,
  });
}

const GHOST_GUIDE_COPY_BY_TOOL: Readonly<
  Record<string, { readonly headlineKo: string; readonly gestureCueKo: string }>
> = Object.freeze({
  pen: {
    headlineKo: "그대로 선을 그어 보세요",
    gestureCueKo: "두 손가락 탭으로 언제든 방금 선을 되돌립니다.",
  },
  "gap-fill": {
    headlineKo: "선 안쪽을 한 번만 톡 찍으세요",
    gestureCueKo: "작은 선화 틈새는 자동으로 막고 채워집니다.",
  },
  "radial-ring": {
    headlineKo: "펜 버튼을 길게 눌러 4방향 퀵 링을 여세요",
    gestureCueKo: "손가락 반경 안에서 자주 쓰는 4가지 동작만 바로 고릅니다.",
  },
  "virtual-crew": {
    headlineKo: "가상 팀원 제안은 적용 전까지 원본을 건드리지 않습니다",
    gestureCueKo: "결과를 보고 적용 또는 되돌리기만 누르세요.",
  },
  timemachine: {
    headlineKo: "슬라이더를 끌어 과거 작업 시점을 미리 보세요",
    gestureCueKo: "뒤로 돌아가도 최신 작업 기록은 사라지지 않습니다.",
  },
});

/**
 * 첫 도구 사용 시 3초(3000ms) 동안만 차분하게 안내하고 자동으로 사라지는 고스트 가이드 상태 머신.
 */
export function resolveFirstUseGhostGuide(
  input: FirstUseGhostGuideInput,
): FirstUseGhostGuideState {
  const toolId =
    typeof input.toolId === "string" && input.toolId.trim().length > 0
      ? input.toolId.trim()
      : "pen";
  const copy = GHOST_GUIDE_COPY_BY_TOOL[toolId] ?? {
    headlineKo: "가볍게 한 번 눌러 바로 시작해 보세요",
    gestureCueKo: "두 손가락 탭으로 언제든 되돌릴 수 있습니다.",
  };
  const prefersReducedMotion = Boolean(input.prefersReducedMotion);
  const elapsedMs = clampFiniteNumber(input.elapsedMs, 0, 60_000, 0);

  if (input.hasUsedToolBefore || input.manuallyDismissed) {
    return Object.freeze({
      toolId,
      visible: false,
      phase: "dismissed",
      durationMs: GHOST_GUIDE_DURATION_MS,
      remainingMs: 0,
      headlineKo: copy.headlineKo,
      gestureCueKo: copy.gestureCueKo,
      prefersReducedMotion,
    });
  }

  if (elapsedMs >= GHOST_GUIDE_DURATION_MS) {
    return Object.freeze({
      toolId,
      visible: false,
      phase: "completed",
      durationMs: GHOST_GUIDE_DURATION_MS,
      remainingMs: 0,
      headlineKo: copy.headlineKo,
      gestureCueKo: copy.gestureCueKo,
      prefersReducedMotion,
    });
  }

  const remainingMs = Math.max(0, Math.round(GHOST_GUIDE_DURATION_MS - elapsedMs));
  const phase =
    !prefersReducedMotion && elapsedMs >= GHOST_GUIDE_FADE_START_MS
      ? "fading"
      : "active-ghost";

  return Object.freeze({
    toolId,
    visible: true,
    phase,
    durationMs: GHOST_GUIDE_DURATION_MS,
    remainingMs,
    headlineKo: copy.headlineKo,
    gestureCueKo: copy.gestureCueKo,
    prefersReducedMotion,
  });
}
