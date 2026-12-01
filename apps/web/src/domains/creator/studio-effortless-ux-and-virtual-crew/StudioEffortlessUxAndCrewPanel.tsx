/**
 * ToonStudio Track-11 초직관 시작 · 4방향 방사형 퀵 링 · 1인 작가 가상 팀원(Virtual Crew) ·
 * 비파괴 타임머신 인터랙티브 스튜디오 패널.
 *
 * - Calm Atelier 순수 OKLCH 및 시맨틱 토큰 전용(원시 hex/rgb/hsl · 바이올렛 270~320° 0건).
 * - 전역 전환 클래스 · Web Storage · 기본 빈 객체 props 미사용.
 * - min-h-11 · [word-break:keep-all] · tabular-nums · motion-reduce 규칙 준수.
 */

import {
  Check,
  Compass,
  History,
  Layers,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import { StudioRadialQuickRingSvg } from "./StudioRadialQuickRingSvg";
import {
  QUICK_START_INTENTS,
  RADIAL_TARGET_KINDS,
  STUDIO_SCALE_PRESETS,
  VIRTUAL_CREW_ROLES,
  type EffortlessWorkspacePreset,
  type QuickStartIntent,
  type RadialTargetKind,
  type StudioScalePreset,
  type TimeMachineCheckpointInput,
  type VirtualCrewLayerState,
  type VirtualCrewReviewOutcome,
  type VirtualCrewRole,
  type VirtualCrewTaskProposal,
} from "./effortless-ux-types";
import {
  QUICK_START_INTENT_CATALOG,
  RADIAL_QUICK_RING_CATALOG,
  STUDIO_SCALE_CATALOG,
  composeEffortlessWorkspacePreset,
  evaluateProgressiveProUnlocks,
  resolveContextRadialQuickRing,
  translateTechnicalActionToPlainKorean,
} from "./intent-start-jargon-and-radial-ring";
import {
  VIRTUAL_CREW_PROFILES,
  appendTimeMachineCheckpoint,
  createTimeMachineTimeline,
  dispatchVirtualCrewTask,
  resolveFirstUseGhostGuide,
  resolveVirtualCrewReview,
  scrubTimeMachineSnapshot,
} from "./virtual-crew-and-timemachine";

export interface StudioEffortlessUxAndCrewPanelProps {
  readonly initialScalePreset?: StudioScalePreset;
  readonly initialIntent?: QuickStartIntent;
  readonly initialRadialTarget?: RadialTargetKind;
  readonly initialReducedMotion?: boolean;
  readonly initialViewportWidthPx?: number;
  readonly className?: string;
  readonly onPresetChange?: (preset: EffortlessWorkspacePreset) => void;
  readonly onCrewReviewResolved?: (outcome: VirtualCrewReviewOutcome) => void;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent`;
const BTN_SOLID = `${BTN_BASE} border-accent bg-accent text-on-accent hover:opacity-95`;

const SAMPLE_JARGON_QUERIES = Object.freeze([
  { id: "atrous", query: "À-Trous", badgeKo: "야간 노이즈" },
  { id: "sdf", query: "SDF Gap-Close", badgeKo: "선화 틈새" },
  { id: "cmyk", query: "CMYK TAC 320%", badgeKo: "인쇄 잉크" },
]);

const INITIAL_LAYER_STATE: VirtualCrewLayerState = Object.freeze({
  cutId: "ep05-cut-03",
  revision: 4,
  layerHash: "snap-ep05c03r04",
  summaryKo: "주인공 선화 및 1차 러프 말풍선 배치 완료",
  metrics: {
    flatFillCoveragePct: 38,
    gapSealedCount: 2,
    lightingContrastScore: 54,
    qcIssueCount: 3,
  },
});

const BASE_TIME_MS = 1_764_576_000_000;
const INITIAL_TIMEMACHINE_CHECKPOINTS: readonly TimeMachineCheckpointInput[] = Object.freeze([
  { id: "cp-1", timestampMs: BASE_TIME_MS - 18 * 60_000, labelKo: "컷 프레임 나누기", actionKind: "sketch", layerRevision: 1, snapshotHash: "snap-tm-01", canvasPreviewNoteKo: "세로 3컷 구도 분할 완료" },
  { id: "cp-2", timestampMs: BASE_TIME_MS - 10 * 60_000, labelKo: "인물 선화 정리", actionKind: "sketch", layerRevision: 2, snapshotHash: "snap-tm-02", canvasPreviewNoteKo: "표정·손동작 펜선 확정" },
  { id: "cp-3", timestampMs: BASE_TIME_MS - 4 * 60_000, labelKo: "말풍선 초안 배치", actionKind: "lettering", layerRevision: 3, snapshotHash: "snap-tm-03", canvasPreviewNoteKo: "대사 3개 어절 줄바꿈 정렬" },
  { id: "cp-4", timestampMs: BASE_TIME_MS, labelKo: "현재 작업 상태", actionKind: "autosave", layerRevision: 4, snapshotHash: "snap-tm-04", canvasPreviewNoteKo: "밑색·조명 가상 팀원 요청 대기" },
]);

export function StudioEffortlessUxAndCrewPanel(
  props: StudioEffortlessUxAndCrewPanelProps,
): ReactElement {
  const sliderId = useId();
  const initialScale = props.initialScalePreset ?? "solo-creator";
  const initialIntent = props.initialIntent ?? "draw-first-cut";

  const [scalePreset, setScalePreset] = useState<StudioScalePreset>(initialScale);
  const [intent, setIntent] = useState<QuickStartIntent>(initialIntent);
  const [focusMode, setFocusMode] = useState<boolean>(
    STUDIO_SCALE_CATALOG[initialScale].defaultFocusMode,
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(props.initialReducedMotion ?? false);
  const [radialTarget, setRadialTarget] = useState<RadialTargetKind>(
    props.initialRadialTarget ?? "lineart",
  );
  const [selectedRadialActionId, setSelectedRadialActionId] = useState<string>("radial-gap-fill");
  const [selectedJargonQuery, setSelectedJargonQuery] = useState<string>("À-Trous");

  const [canvasLayerState, setCanvasLayerState] = useState<VirtualCrewLayerState>(INITIAL_LAYER_STATE);
  const [crewTasks, setCrewTasks] = useState<
    Partial<Record<VirtualCrewRole, VirtualCrewTaskProposal>>
  >({});
  const [crewFeedbackKo, setCrewFeedbackKo] = useState<string>(
    "가상 팀원에게 작업을 맡기면 원본을 건드리지 않고 비교용 미리보기만 준비합니다.",
  );
  const [taskCounter, setTaskCounter] = useState<number>(1);

  const [timeline, setTimeline] = useState(() =>
    createTimeMachineTimeline(INITIAL_TIMEMACHINE_CHECKPOINTS),
  );
  const [ghostDismissed, setGhostDismissed] = useState<boolean>(false);

  const viewportWidthPx = props.initialViewportWidthPx ?? 1440;

  const workspacePreset = useMemo(
    () =>
      composeEffortlessWorkspacePreset({
        scalePreset,
        intent,
        focusMode,
        viewportWidthPx,
        prefersReducedMotion: reducedMotion,
      }),
    [scalePreset, intent, focusMode, viewportWidthPx, reducedMotion],
  );

  const plainAction = useMemo(
    () =>
      translateTechnicalActionToPlainKorean(selectedJargonQuery, {
        prefersReducedMotion: reducedMotion,
      }),
    [selectedJargonQuery, reducedMotion],
  );

  const radialRing = useMemo(
    () =>
      resolveContextRadialQuickRing({
        targetKind: radialTarget,
        anchorX: 640,
        anchorY: 400,
        viewportWidthPx,
        viewportHeightPx: 900,
        prefersReducedMotion: reducedMotion,
      }),
    [radialTarget, viewportWidthPx, reducedMotion],
  );

  const proUnlockReport = useMemo(
    () =>
      evaluateProgressiveProUnlocks({
        sessionWeek: scalePreset === "solo-creator" ? 1 : 2,
        shortcutUseCount: scalePreset === "solo-creator" ? 6 : 28,
        layerCountPeak: scalePreset === "solo-creator" ? 4 : 9,
        completedCutCount: scalePreset === "solo-creator" ? 5 : 14,
        printExportAttemptCount: scalePreset === "enterprise-cp" ? 1 : 0,
      }),
    [scalePreset],
  );

  const activeScrub = useMemo(
    () => scrubTimeMachineSnapshot(timeline, { mode: "index", index: timeline.activeIndex }),
    [timeline],
  );

  const ghostGuide = useMemo(
    () =>
      resolveFirstUseGhostGuide({
        toolId: "radial-ring",
        hasUsedToolBefore: false,
        elapsedMs: 1100,
        manuallyDismissed: ghostDismissed,
        prefersReducedMotion: reducedMotion,
      }),
    [ghostDismissed, reducedMotion],
  );

  const notifyPreset = (
    nextScale: StudioScalePreset,
    nextIntent: QuickStartIntent,
    nextFocus: boolean,
  ): void => {
    if (props.onPresetChange) {
      props.onPresetChange(
        composeEffortlessWorkspacePreset({
          scalePreset: nextScale,
          intent: nextIntent,
          focusMode: nextFocus,
          viewportWidthPx,
          prefersReducedMotion: reducedMotion,
        }),
      );
    }
  };

  const handleScaleSelect = (nextScale: StudioScalePreset): void => {
    const nextFocus = STUDIO_SCALE_CATALOG[nextScale].defaultFocusMode;
    setScalePreset(nextScale);
    setFocusMode(nextFocus);
    notifyPreset(nextScale, intent, nextFocus);
  };

  const handleIntentSelect = (nextIntent: QuickStartIntent): void => {
    setIntent(nextIntent);
    notifyPreset(scalePreset, nextIntent, focusMode);
  };

  const handleDispatchCrew = (role: VirtualCrewRole): void => {
    const proposal = dispatchVirtualCrewTask({
      role,
      currentLayerState: canvasLayerState,
      cutTitleKo: "5화 3컷",
      targetMoodKo: "저녁 노을",
      taskSequence: taskCounter,
    });
    setTaskCounter((c) => c + 1);
    setCrewTasks((prev) => ({ ...prev, [role]: proposal }));
    setCrewFeedbackKo(
      `${proposal.roleNameKo} 미리보기가 준비됐습니다(로컬 ₩0). 적용 또는 되돌리기를 선택하세요.`,
    );
  };

  const handleCrewDecision = (role: VirtualCrewRole, decision: "accept" | "revert"): void => {
    const proposal = crewTasks[role];
    if (!proposal) return;
    const outcome = resolveVirtualCrewReview(proposal, decision, canvasLayerState);
    setCrewTasks((prev) => ({ ...prev, [role]: outcome.updatedTask }));
    setCanvasLayerState(outcome.resultingLayerState);
    setCrewFeedbackKo(outcome.feedbackKo);

    if (outcome.appliedToCanvas) {
      setTimeline((prev) =>
        appendTimeMachineCheckpoint(prev, {
          id: `cp-crew-${outcome.updatedTask.taskId}`,
          timestampMs: BASE_TIME_MS + taskCounter * 60_000,
          labelKo: `${proposal.roleNameKo} 제안 적용`,
          actionKind: "virtual-crew-accept",
          layerRevision: outcome.resultingLayerState.revision,
          snapshotHash: outcome.resultingLayerState.layerHash,
          canvasPreviewNoteKo: outcome.resultingLayerState.summaryKo,
        }),
      );
    }
    if (props.onCrewReviewResolved) {
      props.onCrewReviewResolved(outcome);
    }
  };

  const selectedRadialAction =
    radialRing.actions.find((a) => a.id === selectedRadialActionId) ?? radialRing.actions[0];

  return (
    <section
      aria-label="초직관 시작 · 방사형 퀵 링 · 가상 팀원 · 타임머신 스튜디오"
      className={`rounded-2xl border border-line bg-canvas p-4 text-fg ${props.className ?? ""}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all]">
            초직관 작업실 · 가상 팀원 &amp; 비파괴 타임머신
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            규모와 오늘 작업 의도만 고르면 꼭 필요한 5~7개 도구만 남기고 캔버스를 넓게 확보합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span data-testid="effortless-canvas-badge" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg">
            <Layers className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            캔버스 {workspacePreset.canvasVisibleAreaPct.toFixed(1)}% (기준 ≥{workspacePreset.minRequiredCanvasPct}%)
          </span>
          <span data-testid="effortless-control-count-badge" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg">
            <SlidersHorizontal className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            노출 도구 {workspacePreset.visibleControlCount}개 (5~9 예산)
          </span>
          <span data-testid="canvas-revision-badge" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg-2">
            <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            원본 r{canvasLayerState.revision}
          </span>
        </div>
      </header>

      {ghostGuide.visible ? (
        <div data-testid="first-use-ghost-guide" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs text-fg">
          <div className="space-y-0.5 [word-break:keep-all]">
            <p className="font-semibold text-accent">{ghostGuide.headlineKo}</p>
            <p className="text-fg-2">
              {ghostGuide.gestureCueKo} (3초 안내 · 남은 {(ghostGuide.remainingMs / 1000).toFixed(1)}초)
            </p>
          </div>
          <button type="button" data-testid="ghost-guide-dismiss" onClick={() => setGhostDismissed(true)} className={BTN_IDLE}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            닫기
          </button>
        </div>
      ) : null}

      <div className="mt-4 space-y-3 rounded-2xl border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="group" aria-label="작업실 규모 프리셋" className="flex flex-wrap gap-1.5">
            {STUDIO_SCALE_PRESETS.map((id) => {
              const active = id === scalePreset;
              return (
                <button key={id} type="button" data-testid={`scale-preset-${id}`} aria-pressed={active} onClick={() => handleScaleSelect(id)} className={active ? BTN_ACTIVE : BTN_IDLE}>
                  {STUDIO_SCALE_CATALOG[id].labelKo}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-testid="toggle-focus-mode"
              aria-pressed={focusMode}
              onClick={() => {
                const next = !focusMode;
                setFocusMode(next);
                notifyPreset(scalePreset, intent, next);
              }}
              className={focusMode ? BTN_ACTIVE : BTN_IDLE}
            >
              집중 모드
            </button>
            <button type="button" data-testid="toggle-reduced-motion" aria-pressed={reducedMotion} onClick={() => setReducedMotion((v) => !v)} className={reducedMotion ? BTN_ACTIVE : BTN_IDLE}>
              동작 줄이기
            </button>
          </div>
        </div>

        <div role="tablist" aria-label="오늘 시작 의도" className="flex flex-wrap gap-1.5">
          {QUICK_START_INTENTS.map((intentId) => {
            const selected = intentId === intent;
            return (
              <button key={intentId} type="button" role="tab" aria-selected={selected} data-testid={`quick-intent-${intentId}`} onClick={() => handleIntentSelect(intentId)} className={selected ? BTN_SOLID : BTN_IDLE}>
                {QUICK_START_INTENT_CATALOG[intentId].labelKo}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-fg-2 [word-break:keep-all]" data-testid="workspace-preset-summary">
          {workspacePreset.scaleLabelKo} ({workspacePreset.scaleTeamRangeKo}) · {workspacePreset.intentSubtitleKo}
        </p>

        <ul data-testid="effortless-visible-controls" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {workspacePreset.visibleControls.map((tool) => (
            <li key={tool.id} className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs">
              <span className="font-semibold text-fg [word-break:keep-all]">{tool.plainLabelKo}</span>
              <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[11px] text-fg-2 tabular-nums">{tool.shortcut}</kbd>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs">
          <div className="space-y-0.5 [word-break:keep-all]">
            <p className="font-semibold text-fg" data-testid="plain-korean-translated-label">
              쉬운 한글 결과: {plainAction.plainKoreanLabel}
            </p>
            <p className="text-fg-2 tabular-nums">
              {plainAction.outcomeSummaryKo} · 반갈라 비교 {plainAction.splitPreview.transitionDurationMs}ms
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_JARGON_QUERIES.map((sample) => (
              <button key={sample.id} type="button" data-testid={`jargon-sample-${sample.id}`} aria-pressed={selectedJargonQuery === sample.query} onClick={() => setSelectedJargonQuery(sample.query)} className={selectedJargonQuery === sample.query ? BTN_ACTIVE : BTN_IDLE}>
                {sample.badgeKo}
              </button>
            ))}
          </div>
        </div>

        <details className="rounded-xl border border-line bg-card p-2.5 text-xs">
          <summary className="cursor-pointer font-semibold text-fg [word-break:keep-all]">
            접혀 있는 고급 도구 {workspacePreset.collapsedProCount}개 ·{" "}
            {proUnlockReport.beginnerShieldActive
              ? "초보 1주차 단순 7도구 보호 중"
              : proUnlockReport.activeOneLineNudge
                ? `제안: ${proUnlockReport.activeOneLineNudge.oneLineProposalKo}`
                : "숙련 도구 준비 완료"}
          </summary>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {workspacePreset.collapsedProTools.map((tool) => (
              <span key={tool.id} className="rounded-lg border border-line bg-panel px-2.5 py-1 text-fg-2">
                {tool.plainLabelKo} ({tool.shortcut})
              </span>
            ))}
          </div>
        </details>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <Compass className="h-4 w-4 text-accent" aria-hidden="true" />
              상황 인지 4방향 방사형 퀵 링
            </h3>
            <span className="rounded-lg border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums">
              반경 {radialRing.ringRadiusPx}px · 딱 4액션
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="펜이 닿은 대상 전환">
            {RADIAL_TARGET_KINDS.map((kind) => {
              const active = kind === radialTarget;
              return (
                <button
                  key={kind}
                  type="button"
                  data-testid={`radial-target-${kind}`}
                  aria-pressed={active}
                  onClick={() => {
                    setRadialTarget(kind);
                    setSelectedRadialActionId(RADIAL_QUICK_RING_CATALOG[kind].actions[0].id);
                  }}
                  className={active ? BTN_ACTIVE : BTN_IDLE}
                >
                  {RADIAL_QUICK_RING_CATALOG[kind].targetLabelKo}
                </button>
              );
            })}
          </div>

          <StudioRadialQuickRingSvg ring={radialRing} selectedSlotId={selectedRadialAction.id} onSelectAction={setSelectedRadialActionId} />

          <p className="text-xs text-fg-2 [word-break:keep-all]" data-testid="radial-action-outcome">
            선택 동작: <strong className="text-fg">{selectedRadialAction.plainLabelKo}</strong> — {selectedRadialAction.outcomeKo}
          </p>

          <div className="flex flex-wrap gap-1.5 text-[11px] text-fg-2">
            {radialRing.gestureBindings.map((g) => (
              <span key={g.id} className="rounded-lg border border-line bg-card px-2 py-1">
                {g.gestureKo} = {g.actionKo}
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-line bg-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <Users className="h-4 w-4 text-accent" aria-hidden="true" />
              1인 작가 가상 팀원 (비파괴 제안)
            </h3>
            <span className="rounded-lg border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums">
              로컬 ₩0 · 자동 덮어쓰기 금지
            </span>
          </div>

          <p className="text-xs text-fg-2 [word-break:keep-all]" data-testid="virtual-crew-feedback">
            {crewFeedbackKo}
          </p>

          <div className="space-y-2.5">
            {VIRTUAL_CREW_ROLES.map((role) => {
              const profile = VIRTUAL_CREW_PROFILES[role];
              const task = crewTasks[role];
              const inReview = task?.status === "ready-for-review" || task?.status === "pending-review";

              return (
                <article key={role} data-testid={`crew-card-${role}`} className="space-y-2 rounded-xl border border-line bg-card p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-fg [word-break:keep-all]">{profile.roleNameKo}</p>
                      <p className="text-fg-2 [word-break:keep-all]">{profile.specialtyKo}</p>
                    </div>
                    <span data-testid={`crew-status-${role}`} className="rounded-lg border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums">
                      {task ? task.status : "대기"} · ₩0
                    </span>
                  </div>

                  {task ? (
                    <p className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-fg-2 [word-break:keep-all]">
                      {task.diffSummaryKo}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-1.5">
                    {inReview ? (
                      <>
                        <button type="button" data-testid={`crew-accept-${role}`} onClick={() => handleCrewDecision(role, "accept")} className={BTN_SOLID}>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          적용
                        </button>
                        <button type="button" data-testid={`crew-revert-${role}`} onClick={() => handleCrewDecision(role, "revert")} className={BTN_IDLE}>
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          되돌리기
                        </button>
                      </>
                    ) : (
                      <button type="button" data-testid={`crew-dispatch-${role}`} onClick={() => handleDispatchCrew(role)} className={BTN_IDLE}>
                        작업 맡기기
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-2.5 rounded-2xl border border-line bg-panel p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={sliderId} className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
            <History className="h-4 w-4 text-accent" aria-hidden="true" />
            비파괴 타임머신 스크러버 (되돌리기 공포 0%)
          </label>
          <span className="rounded-lg border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums">
            {activeScrub.selectedIndex + 1}/{timeline.checkpoints.length} · 원본 이력 100% 보존
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            id={sliderId}
            data-testid="timemachine-slider"
            type="range"
            min={0}
            max={100}
            value={Math.round(activeScrub.normalizedRatio * 100)}
            onChange={(e) => {
              const res = scrubTimeMachineSnapshot(timeline, { mode: "ratio", ratio: Number(e.target.value) / 100 });
              setTimeline(res.timeline);
            }}
            className="min-h-11 flex-1 cursor-pointer accent-current"
          />
          <button type="button" data-testid="timemachine-step-back" onClick={() => setTimeline((prev) => scrubTimeMachineSnapshot(prev, { mode: "step-back" }).timeline)} className={BTN_IDLE}>
            직전으로
          </button>
          <button type="button" data-testid="timemachine-jump-10m" onClick={() => setTimeline((prev) => scrubTimeMachineSnapshot(prev, { mode: "jump-10-min-ago" }).timeline)} className={BTN_IDLE}>
            10분 전
          </button>
        </div>

        <p className="text-fg-2 tabular-nums [word-break:keep-all]" data-testid="timemachine-status">
          {activeScrub.statusSummaryKo} — {activeScrub.selectedCheckpoint.canvasPreviewNoteKo}
        </p>
      </div>
    </section>
  );
}
