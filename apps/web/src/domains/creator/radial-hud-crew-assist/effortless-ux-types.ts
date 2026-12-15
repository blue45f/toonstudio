/**
 * ToonStudio Track-11 초직관 접근성 UX · 의도 기반 시작 · 무전문용어 카탈로그 ·
 * 상황 인지 방사형 퀵 링 · 1인 작가 가상 팀원(Virtual Crew) · 규모별 UI ·
 * 비파괴 타임머신 가이드 타입 계약.
 *
 * - 모든 수치 필드는 유한수(Number.isFinite)와 허용 범위로 정규화한다.
 * - 가상 팀원(Virtual Crew)은 원본 레이어를 직접 덮어쓰지 않고
 *   반드시 pending-review / ready-for-review -> accept | revert 계약을 따른다.
 */

export const STUDIO_SCALE_PRESETS = [
  "solo-creator",
  "writer-artist-duo",
  "assistant-pod",
  "small-studio",
  "enterprise-cp",
] as const;

export type StudioScalePreset = (typeof STUDIO_SCALE_PRESETS)[number];

export const QUICK_START_INTENTS = [
  "draw-first-cut",
  "color-lineart-fast",
  "lettering-and-balloons",
  "scene-lighting-mood",
  "deadline-export-check",
] as const;

export type QuickStartIntent = (typeof QUICK_START_INTENTS)[number];

export const RADIAL_TARGET_KINDS = [
  "lineart",
  "empty-canvas",
  "speech-balloon",
  "stage-3d",
] as const;

export type RadialTargetKind = (typeof RADIAL_TARGET_KINDS)[number];

export const VIRTUAL_CREW_ROLES = [
  "flat-color-assistant",
  "lighting-director",
  "deadline-qc-pd",
] as const;

export type VirtualCrewRole = (typeof VIRTUAL_CREW_ROLES)[number];

export type RadialSlotDirection = "north" | "east" | "south" | "west";

export type EffortlessToolCategory =
  | "draw"
  | "color"
  | "lettering"
  | "lighting"
  | "review"
  | "handoff";

export interface EffortlessToolAction {
  readonly id: string;
  readonly plainLabelKo: string;
  readonly outcomeHintKo: string;
  readonly shortcut: string;
  readonly category: EffortlessToolCategory;
  readonly priority: number;
}

export interface EffortlessWorkspaceInput {
  readonly scalePreset: StudioScalePreset;
  readonly intent: QuickStartIntent;
  readonly focusMode?: boolean;
  readonly viewportWidthPx?: number;
  readonly prefersReducedMotion?: boolean;
}

export interface EffortlessWorkspacePreset {
  readonly scalePreset: StudioScalePreset;
  readonly scaleLabelKo: string;
  readonly scaleTeamRangeKo: string;
  readonly intent: QuickStartIntent;
  readonly intentLabelKo: string;
  readonly intentSubtitleKo: string;
  readonly focusMode: boolean;
  readonly visibleControls: readonly EffortlessToolAction[];
  readonly visibleControlCount: number;
  readonly collapsedProTools: readonly EffortlessToolAction[];
  readonly collapsedProCount: number;
  readonly minControlBudget: 5;
  readonly maxControlBudget: 9;
  readonly withinControlBudget: boolean;
  readonly canvasVisibleAreaPct: number;
  readonly minRequiredCanvasPct: 82 | 88;
  readonly meetsCanvasBudget: boolean;
  readonly topContextBarHeightPx: 44;
  readonly accentOklch: string;
  readonly collaborationHintsKo: readonly string[];
  readonly motionDurationMs: number;
}

export interface SplitBeforeAfterPreviewConfig {
  readonly enabled: boolean;
  readonly transitionDurationMs: number;
  readonly defaultSplitRatio: number;
  readonly keyboardToggleKey: string;
  readonly dragHandleAriaLabelKo: string;
  readonly reducedMotionInstant: boolean;
}

export type PlainActionCategory =
  | "clean"
  | "color"
  | "lighting"
  | "lettering"
  | "print-export"
  | "stage";

export interface PlainKoreanActionEntry {
  readonly id: string;
  readonly technicalTerms: readonly string[];
  readonly plainKoreanLabel: string;
  readonly outcomeSummaryKo: string;
  readonly category: PlainActionCategory;
  readonly splitPreview: SplitBeforeAfterPreviewConfig;
  readonly estimatedLocalMs: number;
}

export interface TranslatePlainActionOptions {
  readonly prefersReducedMotion?: boolean;
  readonly splitRatio?: number;
}

export interface TranslatedPlainActionResult {
  readonly matched: boolean;
  readonly entry: PlainKoreanActionEntry | null;
  readonly inputQuery: string;
  readonly plainKoreanLabel: string;
  readonly outcomeSummaryKo: string;
  readonly splitPreview: SplitBeforeAfterPreviewConfig;
}

export interface JargonLeakFinding {
  readonly term: string;
  readonly index: number;
  readonly suggestedPlainKorean: string;
}

export interface JargonAuditReport {
  readonly clean: boolean;
  readonly leakedCount: number;
  readonly findings: readonly JargonLeakFinding[];
  readonly auditedText: string;
}

export interface RadialQuickAction {
  readonly slot: RadialSlotDirection;
  readonly angleDeg: 0 | 90 | 180 | 270;
  readonly id: string;
  readonly plainLabelKo: string;
  readonly outcomeKo: string;
  readonly shortcut: string;
  readonly accentOklch: string;
}

export interface TouchGestureBinding {
  readonly id: string;
  readonly gestureKo: string;
  readonly actionKo: string;
  readonly fingerCount: 2 | 3;
}

export interface ContextRadialQuickRingInput {
  readonly targetKind: RadialTargetKind;
  readonly anchorX?: number;
  readonly anchorY?: number;
  readonly viewportWidthPx?: number;
  readonly viewportHeightPx?: number;
  readonly ringRadiusPx?: number;
  readonly prefersReducedMotion?: boolean;
}

export interface ContextRadialQuickRing {
  readonly targetKind: RadialTargetKind;
  readonly targetLabelKo: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly ringRadiusPx: number;
  readonly actions: readonly [
    RadialQuickAction,
    RadialQuickAction,
    RadialQuickAction,
    RadialQuickAction,
  ];
  readonly gestureBindings: readonly TouchGestureBinding[];
  readonly prefersReducedMotion: boolean;
  readonly openDurationMs: number;
}

export interface CreatorSkillTelemetry {
  readonly sessionWeek: number;
  readonly shortcutUseCount: number;
  readonly layerCountPeak: number;
  readonly completedCutCount: number;
  readonly printExportAttemptCount: number;
  readonly dismissedUnlockIds?: readonly string[];
}

export type ProUnlockDomain =
  | "shortcut-macros"
  | "multi-layer-grading"
  | "print-cmyk-preflight"
  | "batch-crew-queue";

export interface ProUnlockProposal {
  readonly id: ProUnlockDomain;
  readonly plainTitleKo: string;
  readonly oneLineProposalKo: string;
  readonly unlocked: boolean;
  readonly dismissed: boolean;
  readonly progressPct: number;
  readonly reasonKo: string;
}

export interface ProgressiveProUnlockReport {
  readonly sessionWeek: number;
  readonly beginnerShieldActive: boolean;
  readonly maxVisibleBasicTools: number;
  readonly unlockedIds: readonly ProUnlockDomain[];
  readonly activeOneLineNudge: ProUnlockProposal | null;
  readonly proposals: readonly ProUnlockProposal[];
}

export type VirtualCrewReviewStatus =
  | "pending-review"
  | "ready-for-review"
  | "accepted"
  | "reverted";

export interface VirtualCrewLayerMetrics {
  readonly flatFillCoveragePct: number;
  readonly gapSealedCount: number;
  readonly lightingContrastScore: number;
  readonly qcIssueCount: number;
}

export interface VirtualCrewLayerState {
  readonly cutId: string;
  readonly revision: number;
  readonly layerHash: string;
  readonly summaryKo: string;
  readonly metrics: VirtualCrewLayerMetrics;
}

export interface VirtualCrewDiffItem {
  readonly regionKo: string;
  readonly beforeKo: string;
  readonly afterKo: string;
  readonly impactKind: "fill" | "lighting" | "qc";
}

export interface VirtualCrewProfile {
  readonly role: VirtualCrewRole;
  readonly roleNameKo: string;
  readonly specialtyKo: string;
  readonly accentOklch: string;
  readonly estimatedLocalMs: number;
}

export interface DispatchVirtualCrewTaskInput {
  readonly role: VirtualCrewRole;
  readonly currentLayerState: VirtualCrewLayerState;
  readonly cutTitleKo?: string;
  readonly targetMoodKo?: string;
  readonly requestNoteKo?: string;
  readonly initialStatus?: "pending-review" | "ready-for-review";
  readonly taskSequence?: number;
}

export interface VirtualCrewTaskProposal {
  readonly taskId: string;
  readonly role: VirtualCrewRole;
  readonly roleNameKo: string;
  readonly roleSubtitleKo: string;
  readonly cutId: string;
  readonly status: VirtualCrewReviewStatus;
  readonly awaitingCreatorDecision: boolean;
  readonly overwritesOriginalDirectly: false;
  readonly requiresExplicitApproval: true;
  readonly localCostKrw: 0;
  readonly estimatedLocalMs: number;
  readonly beforeSnapshot: VirtualCrewLayerState;
  readonly stagedPreviewSnapshot: VirtualCrewLayerState;
  readonly diffSummaryKo: string;
  readonly diffItems: readonly VirtualCrewDiffItem[];
  readonly decidedAtIso: string | null;
  readonly decisionNoteKo: string | null;
}

export type VirtualCrewReviewDecision = "accept" | "revert";

export interface VirtualCrewReviewOutcome {
  readonly decision: VirtualCrewReviewDecision;
  readonly appliedToCanvas: boolean;
  readonly rolledBackAppliedChange: boolean;
  readonly resultingLayerState: VirtualCrewLayerState;
  readonly updatedTask: VirtualCrewTaskProposal;
  readonly rollbackAvailable: boolean;
  readonly feedbackKo: string;
}

export type TimeMachineActionKind =
  | "sketch"
  | "color"
  | "lighting"
  | "lettering"
  | "virtual-crew-accept"
  | "autosave";

export interface TimeMachineCheckpointInput {
  readonly id: string;
  readonly timestampMs: number;
  readonly labelKo: string;
  readonly actionKind: TimeMachineActionKind;
  readonly layerRevision: number;
  readonly snapshotHash: string;
  readonly canvasPreviewNoteKo: string;
  readonly parentId?: string | null;
}

export interface TimeMachineCheckpoint {
  readonly id: string;
  readonly timestampMs: number;
  readonly labelKo: string;
  readonly actionKind: TimeMachineActionKind;
  readonly layerRevision: number;
  readonly snapshotHash: string;
  readonly canvasPreviewNoteKo: string;
  readonly parentId: string | null;
}

export interface TimeMachineTimeline {
  readonly checkpoints: readonly TimeMachineCheckpoint[];
  readonly activeIndex: number;
  readonly headIndex: number;
  readonly nonDestructiveBranching: true;
}

export type TimeMachineScrubTarget =
  | { readonly mode: "ratio"; readonly ratio: number }
  | { readonly mode: "step-back" }
  | { readonly mode: "jump-10-min-ago" }
  | { readonly mode: "index"; readonly index: number };

export interface TimeMachineScrubResult {
  readonly timeline: TimeMachineTimeline;
  readonly selectedCheckpoint: TimeMachineCheckpoint;
  readonly selectedIndex: number;
  readonly normalizedRatio: number;
  readonly elapsedMinutesFromHead: number;
  readonly originalHistoryPreserved: true;
  readonly lookupComplexity: "O(1)";
  readonly statusSummaryKo: string;
}

export type GhostGuidePhase =
  | "active-ghost"
  | "fading"
  | "dismissed"
  | "completed";

export interface FirstUseGhostGuideInput {
  readonly toolId: string;
  readonly hasUsedToolBefore: boolean;
  readonly elapsedMs: number;
  readonly manuallyDismissed?: boolean;
  readonly prefersReducedMotion?: boolean;
}

export interface FirstUseGhostGuideState {
  readonly toolId: string;
  readonly visible: boolean;
  readonly phase: GhostGuidePhase;
  readonly durationMs: 3000;
  readonly remainingMs: number;
  readonly headlineKo: string;
  readonly gestureCueKo: string;
  readonly prefersReducedMotion: boolean;
}
