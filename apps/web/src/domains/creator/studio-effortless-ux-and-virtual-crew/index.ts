/**
 * ToonStudio Track-11 초직관 접근성 UX · 의도 기반 시작 · 무전문용어 카탈로그 ·
 * 상황 인지 방사형 퀵 링 · 1인 작가 가상 팀원(Virtual Crew) · 규모별 UI ·
 * 비파괴 타임머신 가이드 배럴 모듈.
 */

import { deepFreeze } from "./effortless-ux-catalogs";
import {
  QUICK_START_INTENTS,
  RADIAL_TARGET_KINDS,
  STUDIO_SCALE_PRESETS,
  VIRTUAL_CREW_ROLES,
  type VirtualCrewLayerState,
  type VirtualCrewReviewDecision,
} from "./effortless-ux-types";
import {
  PLAIN_KOREAN_ACTION_CATALOG,
  QUICK_START_INTENT_CATALOG,
  RADIAL_QUICK_RING_CATALOG,
  STUDIO_SCALE_CATALOG,
  auditPlainKoreanForJargonLeaks,
  composeEffortlessWorkspacePreset,
  evaluateProgressiveProUnlocks,
  resolveContextRadialQuickRing,
  translateTechnicalActionToPlainKorean,
} from "./intent-start-jargon-and-radial-ring";
import {
  GHOST_GUIDE_COPY_BY_TOOL,
  VIRTUAL_CREW_PROFILES,
  appendTimeMachineCheckpoint,
  createTimeMachineTimeline,
  dispatchVirtualCrewTask,
  resolveFirstUseGhostGuide,
  resolveVirtualCrewReview,
  scrubTimeMachineSnapshot,
} from "./virtual-crew-and-timemachine";

export { deepFreeze };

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
  TimeMachineCheckpointInput,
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
  STANDARD_GESTURE_BINDINGS,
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
  GHOST_GUIDE_COPY_BY_TOOL,
  GHOST_GUIDE_DURATION_MS,
  VIRTUAL_CREW_PROFILES,
  appendTimeMachineCheckpoint,
  computeLocalSnapshotHash,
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

function collectAllUserFacingCopyStrings(): readonly string[] {
  const texts: string[] = [];
  for (const entry of PLAIN_KOREAN_ACTION_CATALOG) {
    texts.push(entry.plainKoreanLabel, entry.outcomeSummaryKo);
  }
  for (const scaleId of STUDIO_SCALE_PRESETS) {
    const spec = STUDIO_SCALE_CATALOG[scaleId];
    texts.push(spec.labelKo, spec.teamRangeKo, ...spec.collaborationHintsKo);
    if (spec.scaleControl) {
      texts.push(spec.scaleControl.plainLabelKo, spec.scaleControl.outcomeHintKo);
    }
    for (const tool of spec.secondaryProTools) {
      texts.push(tool.plainLabelKo, tool.outcomeHintKo);
    }
  }
  for (const intentId of QUICK_START_INTENTS) {
    const spec = QUICK_START_INTENT_CATALOG[intentId];
    texts.push(spec.labelKo, spec.subtitleKo);
    for (const tool of [...spec.coreTools, ...spec.collapsedTools]) {
      texts.push(tool.plainLabelKo, tool.outcomeHintKo);
    }
  }
  for (const targetKind of RADIAL_TARGET_KINDS) {
    const ring = RADIAL_QUICK_RING_CATALOG[targetKind];
    texts.push(ring.targetLabelKo);
    for (const action of ring.actions) {
      texts.push(action.plainLabelKo, action.outcomeKo);
    }
  }
  for (const role of VIRTUAL_CREW_ROLES) {
    const profile = VIRTUAL_CREW_PROFILES[role];
    texts.push(profile.roleNameKo, profile.specialtyKo);
  }
  const unlockReport = evaluateProgressiveProUnlocks({
    sessionWeek: 3,
    shortcutUseCount: 30,
    layerCountPeak: 10,
    completedCutCount: 25,
    printExportAttemptCount: 1,
  });
  for (const proposal of unlockReport.proposals) {
    texts.push(proposal.plainTitleKo, proposal.oneLineProposalKo, proposal.reasonKo);
  }
  for (const toolId of Object.keys(GHOST_GUIDE_COPY_BY_TOOL)) {
    const guide = resolveFirstUseGhostGuide({
      toolId,
      hasUsedToolBefore: false,
      elapsedMs: 500,
    });
    texts.push(guide.headlineKo, guide.gestureCueKo);
  }
  return texts;
}

/**
 * 규모별 컨트롤 예산(5~9)·단축키 고유성·캔버스 면적(>=82%/88%)·전 영역 무전문용어 감사·
 * 4방향 방사형 퀵 링·가상 팀원 비파괴 보안 계약·타임머신 분기 및 고스트 가이드를 자가 점검한다.
 */
export function runEffortlessUxAndVirtualCrewSelfCheck(): EffortlessUxSelfCheckReport {
  const presets = STUDIO_SCALE_PRESETS.flatMap((scalePreset) =>
    QUICK_START_INTENTS.flatMap((intent) => [
      composeEffortlessWorkspacePreset({ scalePreset, intent, viewportWidthPx: 1440 }),
      composeEffortlessWorkspacePreset({ scalePreset, intent, viewportWidthPx: 375 }),
      composeEffortlessWorkspacePreset({ scalePreset, intent, focusMode: true, viewportWidthPx: 1440 }),
    ]),
  );

  const allPresetsValid = presets.every((p) => {
    const shortcuts = p.visibleControls.map((c) => c.shortcut);
    const uniqueShortcuts = new Set(shortcuts).size === shortcuts.length;
    const scaleCtrl = STUDIO_SCALE_CATALOG[p.scalePreset].scaleControl;
    const focusPreservesScaleCtrl =
      !p.focusMode ||
      !scaleCtrl ||
      p.collapsedProTools.some((t) => t.id === scaleCtrl.id);
    return (
      p.withinControlBudget &&
      p.visibleControlCount >= 5 &&
      p.visibleControlCount <= 7 &&
      uniqueShortcuts &&
      focusPreservesScaleCtrl &&
      p.meetsCanvasBudget &&
      p.canvasVisibleAreaPct >= (p.focusMode ? 88 : 82)
    );
  });

  const atrous = translateTechnicalActionToPlainKorean("À-Trous");
  const hangulLookup = translateTechnicalActionToPlainKorean("어두운 컷 노이즈 걷어내기");
  const shortNoise = translateTechnicalActionToPlainKorean("a");
  const hangulNonMatch = translateTechnicalActionToPlainKorean("2단 명암");
  const sdf = translateTechnicalActionToPlainKorean("SDF Gap-Close");
  const cmyk = translateTechnicalActionToPlainKorean("CMYK TAC 320%");
  const allCopyClean = collectAllUserFacingCopyStrings().every(
    (copy) => auditPlainKoreanForJargonLeaks(copy).clean,
  );
  const plainCatalogValid =
    PLAIN_KOREAN_ACTION_CATALOG.length >= 12 &&
    atrous.plainKoreanLabel === "어두운 컷 노이즈 걷어내기" &&
    hangulLookup.matched &&
    hangulLookup.entry?.id === "denoise-dark-cut" &&
    !shortNoise.matched &&
    !hangulNonMatch.matched &&
    sdf.plainKoreanLabel === "선화 틈새 막고 깔끔 채색" &&
    cmyk.plainKoreanLabel === "인쇄소 잉크 번짐 미리 잡기" &&
    atrous.splitPreview.transitionDurationMs === 200 &&
    allCopyClean;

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
  const week1Capped = evaluateProgressiveProUnlocks({
    sessionWeek: 1,
    shortcutUseCount: 100,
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
  const lockedProgressCapped = week1Capped.proposals
    .filter((p) => !p.unlocked)
    .every((p) => p.progressPct <= 99);
  const unlockValid =
    week1.beginnerShieldActive &&
    week1.maxVisibleBasicTools === 7 &&
    week1.activeOneLineNudge === null &&
    lockedProgressCapped &&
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
  const laterLayer: VirtualCrewLayerState = {
    ...baseLayer,
    revision: 4,
    layerHash: "snap-selfcheck-r4-later",
    summaryKo: "이후 작가가 추가한 선화",
  };
  const crewValid = VIRTUAL_CREW_ROLES.every((role) => {
    const proposal = dispatchVirtualCrewTask({ role, currentLayerState: baseLayer });
    const pendingTask = dispatchVirtualCrewTask({
      role,
      currentLayerState: baseLayer,
      initialStatus: "pending-review",
    });
    const pendingAcceptBlocked = resolveVirtualCrewReview(pendingTask, "accept", baseLayer);
    const unknownDecisionBlocked = resolveVirtualCrewReview(
      proposal,
      "Revert" as unknown as VirtualCrewReviewDecision,
      baseLayer,
    );
    const staleAcceptBlocked = resolveVirtualCrewReview(proposal, "accept", laterLayer);
    const accepted = resolveVirtualCrewReview(proposal, "accept", baseLayer);
    const staleLateRevertBlocked = resolveVirtualCrewReview(
      accepted.updatedTask,
      "revert",
      laterLayer,
    );
    const cleanRollback = resolveVirtualCrewReview(
      accepted.updatedTask,
      "revert",
      accepted.resultingLayerState,
    );

    return (
      proposal.status === "ready-for-review" &&
      proposal.localCostKrw === 0 &&
      proposal.overwritesOriginalDirectly === false &&
      !pendingAcceptBlocked.appliedToCanvas &&
      !unknownDecisionBlocked.appliedToCanvas &&
      !staleAcceptBlocked.appliedToCanvas &&
      staleAcceptBlocked.resultingLayerState.layerHash === laterLayer.layerHash &&
      accepted.appliedToCanvas &&
      accepted.resultingLayerState.revision === baseLayer.revision + 1 &&
      !staleLateRevertBlocked.rolledBackAppliedChange &&
      staleLateRevertBlocked.resultingLayerState.layerHash === laterLayer.layerHash &&
      cleanRollback.rolledBackAppliedChange &&
      cleanRollback.resultingLayerState.layerHash === baseLayer.layerHash
    );
  });

  const tieTimeline = createTimeMachineTimeline([
    { id: "tie-0", timestampMs: 0, labelKo: "시작", actionKind: "sketch", layerRevision: 1, snapshotHash: "snap-t0", canvasPreviewNoteKo: "초기" },
    { id: "tie-1", timestampMs: 1_200_000, labelKo: "최신", actionKind: "color", layerRevision: 2, snapshotHash: "snap-t1", canvasPreviewNoteKo: "최신" },
  ]);
  const tieJump = scrubTimeMachineSnapshot(tieTimeline, { mode: "jump-10-min-ago" });
  const branched = appendTimeMachineCheckpoint(tieJump.timeline, {
    id: "tie-branch",
    timestampMs: 1_300_000,
    labelKo: "분기 채색",
    actionKind: "color",
    layerRevision: 3,
    snapshotHash: "snap-tb",
    canvasPreviewNoteKo: "분기",
  });
  const stepBackParent = scrubTimeMachineSnapshot(branched, { mode: "step-back" });
  const ghostNaN = resolveFirstUseGhostGuide({
    toolId: "constructor",
    hasUsedToolBefore: false,
    elapsedMs: Number.NaN,
  });
  const timemachineValid =
    tieJump.selectedIndex === 0 &&
    tieJump.originalHistoryPreserved &&
    stepBackParent.selectedCheckpoint.id === "tie-0" &&
    !ghostNaN.visible &&
    ghostNaN.phase === "completed" &&
    typeof ghostNaN.headlineKo === "string" &&
    ghostNaN.headlineKo.length > 0;

  const checks: readonly EffortlessUxSelfCheckItem[] = Object.freeze([
    {
      id: "scale-intent-budget-and-canvas",
      passed: allPresetsValid,
      detailKo: `5규모×5의도×3조건(${presets.length}조합) 노출 5~7개·단축키 중복 0건·캔버스 >=82%(집중 >=88%)`,
    },
    {
      id: "plain-korean-jargon-free-catalog",
      passed: plainCatalogValid,
      detailKo: `무전문용어 카탈로그 ${PLAIN_KOREAN_ACTION_CATALOG.length}종·NFC 한글 조회·전 영역 누출 0건`,
    },
    {
      id: "context-radial-four-actions",
      passed: radialValid,
      detailKo: "상황 인지 4대상 × 딱 4액션 · 2/3손가락 제스처 검증",
    },
    {
      id: "progressive-pro-unlock-shield",
      passed: unlockValid,
      detailKo: "1주차 7도구 보호·미해금 99% 상한·숙련 1줄 제안 검증",
    },
    {
      id: "virtual-crew-non-destructive-contract",
      passed: crewValid,
      detailKo: "가상 팀원 3인 해시 대조·상태 가드·알 수 없는 결정 차단·롤백 계약 검증",
    },
    {
      id: "timemachine-and-ghost-guide",
      passed: timemachineValid,
      detailKo: "10분 전 동점 가드·parentId 분기 step-back·고스트 fail-closed 검증",
    },
  ]);

  return Object.freeze({
    ok: checks.every((item) => item.passed),
    checks,
  });
}
