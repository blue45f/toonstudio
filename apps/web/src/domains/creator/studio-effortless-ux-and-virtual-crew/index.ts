/**
 * ToonStudio Track-11 초직관 접근성 UX · 의도 기반 시작 · 무전문용어 카탈로그 ·
 * 상황 인지 방사형 퀵 링 · 1인 작가 가상 팀원(Virtual Crew) · 규모별 UI ·
 * 비파괴 타임머신 가이드 배럴 모듈.
 */

import {
  QUICK_START_INTENTS,
  RADIAL_TARGET_KINDS,
  STUDIO_SCALE_PRESETS,
  VIRTUAL_CREW_ROLES,
  type VirtualCrewLayerState,
} from "./effortless-ux-types";
import {
  PLAIN_KOREAN_ACTION_CATALOG,
  auditPlainKoreanForJargonLeaks,
  composeEffortlessWorkspacePreset,
  evaluateProgressiveProUnlocks,
  resolveContextRadialQuickRing,
  translateTechnicalActionToPlainKorean,
} from "./intent-start-jargon-and-radial-ring";
import {
  createTimeMachineTimeline,
  dispatchVirtualCrewTask,
  resolveFirstUseGhostGuide,
  resolveVirtualCrewReview,
  scrubTimeMachineSnapshot,
} from "./virtual-crew-and-timemachine";

export {
  QUICK_START_INTENTS,
  RADIAL_TARGET_KINDS,
  STUDIO_SCALE_PRESETS,
  VIRTUAL_CREW_ROLES,
} from "./effortless-ux-types";

export type {
  ContextRadialQuickRing,
  ContextRadialQuickRingInput,
  CreatorSkillTelemetry,
  DispatchVirtualCrewTaskInput,
  EffortlessToolAction,
  EffortlessToolCategory,
  EffortlessWorkspaceInput,
  EffortlessWorkspacePreset,
  FirstUseGhostGuideInput,
  FirstUseGhostGuideState,
  GhostGuidePhase,
  JargonAuditReport,
  JargonLeakFinding,
  PlainActionCategory,
  PlainKoreanActionEntry,
  ProUnlockDomain,
  ProUnlockProposal,
  ProgressiveProUnlockReport,
  QuickStartIntent,
  RadialQuickAction,
  RadialSlotDirection,
  RadialTargetKind,
  SplitBeforeAfterPreviewConfig,
  StudioScalePreset,
  TimeMachineActionKind,
  TimeMachineCheckpoint,
  TimeMachineScrubResult,
  TimeMachineScrubTarget,
  TimeMachineTimeline,
  TouchGestureBinding,
  TranslatePlainActionOptions,
  TranslatedPlainActionResult,
  VirtualCrewDiffItem,
  VirtualCrewLayerMetrics,
  VirtualCrewLayerState,
  VirtualCrewProfile,
  VirtualCrewReviewDecision,
  VirtualCrewReviewOutcome,
  VirtualCrewReviewStatus,
  VirtualCrewRole,
  VirtualCrewTaskProposal,
} from "./effortless-ux-types";

export {
  EFFORTLESS_CONTROL_BUDGET,
  PLAIN_KOREAN_ACTION_CATALOG,
  QUICK_START_INTENT_CATALOG,
  RADIAL_QUICK_RING_CATALOG,
  STUDIO_SCALE_CATALOG,
  auditPlainKoreanForJargonLeaks,
  clampFiniteNumber,
  composeEffortlessWorkspacePreset,
  evaluateProgressiveProUnlocks,
  resolveContextRadialQuickRing,
  sanitizeNonNegativeInt,
  translateTechnicalActionToPlainKorean,
} from "./intent-start-jargon-and-radial-ring";

export {
  GHOST_GUIDE_DURATION_MS,
  VIRTUAL_CREW_PROFILES,
  appendTimeMachineCheckpoint,
  createTimeMachineTimeline,
  dispatchVirtualCrewTask,
  markVirtualCrewTaskReady,
  resolveFirstUseGhostGuide,
  resolveVirtualCrewReview,
  scrubTimeMachineSnapshot,
} from "./virtual-crew-and-timemachine";

export { StudioEffortlessUxAndCrewPanel } from "./StudioEffortlessUxAndCrewPanel";
export type { StudioEffortlessUxAndCrewPanelProps } from "./StudioEffortlessUxAndCrewPanel";
export { StudioRadialQuickRingSvg } from "./StudioRadialQuickRingSvg";
export type { StudioRadialQuickRingSvgProps } from "./StudioRadialQuickRingSvg";

export interface EffortlessUxSelfCheckItem {
  readonly id: string;
  readonly passed: boolean;
  readonly detailKo: string;
}

export interface EffortlessUxSelfCheckReport {
  readonly ok: boolean;
  readonly checks: readonly EffortlessUxSelfCheckItem[];
}

/**
 * 규모별 컨트롤 예산(5~9), 캔버스 면적(>=82%/88%), 무전문용어 매핑, 4방향 방사형 퀵 링,
 * 가상 팀원 비파괴 검토 계약, 타임머신·고스트 가이드 불변식을 한 번에 자가 점검한다.
 */
export function runEffortlessUxAndVirtualCrewSelfCheck(): EffortlessUxSelfCheckReport {
  const presets = STUDIO_SCALE_PRESETS.flatMap((scalePreset) =>
    QUICK_START_INTENTS.map((intent) => composeEffortlessWorkspacePreset({ scalePreset, intent })),
  );
  const allPresetsValid = presets.every(
    (p) =>
      p.withinControlBudget &&
      p.visibleControlCount >= 5 &&
      p.visibleControlCount <= 7 &&
      p.meetsCanvasBudget &&
      p.canvasVisibleAreaPct >= (p.focusMode ? 88 : 82),
  );

  const atrous = translateTechnicalActionToPlainKorean("À-Trous");
  const sdf = translateTechnicalActionToPlainKorean("SDF Gap-Close");
  const cmyk = translateTechnicalActionToPlainKorean("CMYK TAC 320%");
  const catalogCopyClean = PLAIN_KOREAN_ACTION_CATALOG.every(
    (entry) =>
      auditPlainKoreanForJargonLeaks(`${entry.plainKoreanLabel} ${entry.outcomeSummaryKo}`).clean,
  );
  const plainCatalogValid =
    PLAIN_KOREAN_ACTION_CATALOG.length >= 12 &&
    atrous.plainKoreanLabel === "어두운 컷 노이즈 걷어내기" &&
    sdf.plainKoreanLabel === "선화 틈새 막고 깔끔 채색" &&
    cmyk.plainKoreanLabel === "인쇄소 잉크 번짐 미리 잡기" &&
    atrous.splitPreview.transitionDurationMs === 200 &&
    catalogCopyClean;

  const radialValid = RADIAL_TARGET_KINDS.every((targetKind) => {
    const ring = resolveContextRadialQuickRing({ targetKind });
    return (
      ring.actions.length === 4 &&
      ring.gestureBindings.some((g) => g.fingerCount === 2) &&
      ring.gestureBindings.some((g) => g.fingerCount === 3)
    );
  });

  const week1 = evaluateProgressiveProUnlocks({
    sessionWeek: 1,
    shortcutUseCount: 4,
    layerCountPeak: 3,
    completedCutCount: 2,
    printExportAttemptCount: 0,
  });
  const week2 = evaluateProgressiveProUnlocks({
    sessionWeek: 2,
    shortcutUseCount: 30,
    layerCountPeak: 9,
    completedCutCount: 15,
    printExportAttemptCount: 1,
  });
  const unlockValid =
    week1.beginnerShieldActive &&
    week1.maxVisibleBasicTools === 7 &&
    week1.activeOneLineNudge === null &&
    !week2.beginnerShieldActive &&
    week2.activeOneLineNudge !== null;

  const baseLayer: VirtualCrewLayerState = {
    cutId: "selfcheck-cut-01",
    revision: 2,
    layerHash: "snap-selfcheck-r2",
    summaryKo: "자가 점검 기준 레이어",
    metrics: {
      flatFillCoveragePct: 40,
      gapSealedCount: 1,
      lightingContrastScore: 55,
      qcIssueCount: 2,
    },
  };
  const crewValid = VIRTUAL_CREW_ROLES.every((role) => {
    const proposal = dispatchVirtualCrewTask({ role, currentLayerState: baseLayer });
    const reverted = resolveVirtualCrewReview(proposal, "revert");
    const accepted = resolveVirtualCrewReview(proposal, "accept");
    return (
      proposal.status === "ready-for-review" &&
      proposal.localCostKrw === 0 &&
      proposal.overwritesOriginalDirectly === false &&
      reverted.resultingLayerState.revision === baseLayer.revision &&
      reverted.resultingLayerState.layerHash === baseLayer.layerHash &&
      accepted.appliedToCanvas &&
      accepted.resultingLayerState.revision === baseLayer.revision + 1
    );
  });

  const timeline = createTimeMachineTimeline([
    {
      id: "sc-1",
      timestampMs: 600_000,
      labelKo: "10분 전 선화",
      actionKind: "sketch",
      layerRevision: 1,
      snapshotHash: "snap-sc-1",
      canvasPreviewNoteKo: "초기 선화",
    },
    {
      id: "sc-2",
      timestampMs: 1_200_000,
      labelKo: "현재 컷",
      actionKind: "color",
      layerRevision: 2,
      snapshotHash: "snap-sc-2",
      canvasPreviewNoteKo: "밑색 완료",
    },
  ]);
  const jumped = scrubTimeMachineSnapshot(timeline, { mode: "jump-10-min-ago" });
  const ghostActive = resolveFirstUseGhostGuide({
    toolId: "pen",
    hasUsedToolBefore: false,
    elapsedMs: 1000,
  });
  const ghostDone = resolveFirstUseGhostGuide({
    toolId: "pen",
    hasUsedToolBefore: false,
    elapsedMs: 3000,
  });
  const timemachineValid =
    jumped.selectedIndex === 0 &&
    jumped.originalHistoryPreserved &&
    jumped.timeline.checkpoints.length === 2 &&
    ghostActive.visible &&
    !ghostDone.visible &&
    ghostDone.phase === "completed";

  const checks: readonly EffortlessUxSelfCheckItem[] = Object.freeze([
    {
      id: "scale-intent-budget-and-canvas",
      passed: allPresetsValid,
      detailKo: `5규모×5의도(${presets.length}조합) 노출 5~7개 및 캔버스 >=82%(집중 >=88%)`,
    },
    {
      id: "plain-korean-jargon-free-catalog",
      passed: plainCatalogValid,
      detailKo: `무전문용어 카탈로그 ${PLAIN_KOREAN_ACTION_CATALOG.length}종·0.2초 반갈라·누출 0건`,
    },
    {
      id: "context-radial-four-actions",
      passed: radialValid,
      detailKo: `상황 인지 4대상 × 딱 4액션 · 2/3손가락 제스처 검증`,
    },
    {
      id: "progressive-pro-unlock-shield",
      passed: unlockValid,
      detailKo: "1주차 7도구 초보 보호 및 숙련 임계치 1줄 제안 해금 검증",
    },
    {
      id: "virtual-crew-non-destructive-contract",
      passed: crewValid,
      detailKo: "가상 팀원 3인 로컬 ₩0·원본 무변경·accept/revert 계약 검증",
    },
    {
      id: "timemachine-and-ghost-guide",
      passed: timemachineValid,
      detailKo: "O(1) 비파괴 타임머신 스크럽 및 첫 도구 3초 고스트 가이드 검증",
    },
  ]);

  return Object.freeze({
    ok: checks.every((item) => item.passed),
    checks,
  });
}
