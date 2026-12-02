/**
 * ToonStudio 어댑티브 모션·생성형 크롬 UI 및 작가 화풍·안티슬롭 스티어링 패널.
 *
 * - Calm Atelier 순수 OKLCH 토큰 전용(원시 색상 0건 · 바이올렛 270~320° 0건).
 * - 전역 전환 클래스 · Web Storage · 기본 빈 객체 props 미사용.
 * - min-h-11 터치 영역 · [word-break:keep-all] · tabular-nums · motion-reduce 규칙 준수.
 */

import { Activity, CheckCircle2, Layers, ShieldCheck, SlidersHorizontal, Wand2 } from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import {
  CREATIVE_INTENT_CHROME_CATALOG,
  STUDIO_CREATIVE_INTENTS,
  computeGenerativeStudioChromeLayout,
  resolveStudioMotionChannelPlan,
  simulateSpringTrajectory,
  type GenerativeStudioChromeLayout,
  type MotionInteractionKind,
  type StudioCreativeIntent,
} from "./adaptive-motion-and-generative-chrome";
import {
  auditAndSteerWebtoonCopy,
  buildIsolatedHereticQualityRecipe,
  distillCreatorStyleProfile,
  projectOutSlopDirections,
  type CreatorCutStyleSample,
  type DistilledCreatorStyleProfile,
  type SlopDirectionVector,
} from "./style-steering-and-antislop-distiller";

export interface StudioAdaptiveMotionAndStylePanelProps {
  readonly initialIntent?: StudioCreativeIntent;
  readonly initialZoomFactor?: number;
  readonly initialViewportWidthPx?: number;
  readonly initialReducedMotion?: boolean;
  readonly initialOwnerConsentVerified?: boolean;
  readonly className?: string;
  readonly onIntentChange?: (layout: GenerativeStudioChromeLayout) => void;
  readonly onStyleDistilled?: (profile: DistilledCreatorStyleProfile) => void;
}

interface SpringPresetSpec {
  readonly id: "precision-snap" | "pinch-fling" | "calm-pan";
  readonly labelKo: string;
  readonly stiffness: number;
  readonly mass: number;
  readonly initialVelocity: number;
  readonly interaction: MotionInteractionKind;
}

const SPRING_PRESETS: readonly SpringPresetSpec[] = Object.freeze([
  { id: "precision-snap", labelKo: "정밀 펜선 스냅", stiffness: 360, mass: 1, initialVelocity: 0, interaction: "shared-layout-transition" },
  { id: "pinch-fling", labelKo: "핀치·회전 플링", stiffness: 280, mass: 1, initialVelocity: 6.5, interaction: "canvas-pinch-rotate-fling" },
  { id: "calm-pan", labelKo: "부드러운 컷 이동", stiffness: 180, mass: 1.1, initialVelocity: 2.2, interaction: "vertical-cut-scroll-scrub" },
]);

const DEMO_CREATOR_SAMPLES: readonly CreatorCutStyleSample[] = Object.freeze([
  {
    cutId: "ep04-cut-01",
    lineWidthPxList: [0.85, 1.35, 1.8, 2.6],
    celLuminanceStops: [0.91, 0.62, 0.31],
    anchorColorsOklch: [
      { l: 0.24, c: 0.025, h: 68, weight: 3, role: "ink" },
      { l: 0.87, c: 0.048, h: 62, weight: 4, role: "skin" },
      { l: 0.94, c: 0.015, h: 82, weight: 5, role: "bg" },
      { l: 0.56, c: 0.13, h: 156, weight: 2, role: "accent" },
    ],
    bubblePaddingRatio: 0.24,
    dialogueCharsPerBubble: 24,
    ownerOwned: true,
  },
  {
    cutId: "ep04-cut-02",
    lineWidthPxList: [0.9, 1.5, 2.2, 2.9],
    celLuminanceStops: [0.89, 0.58, 0.29],
    anchorColorsOklch: [
      { l: 0.22, c: 0.02, h: 72, weight: 3, role: "ink" },
      { l: 0.85, c: 0.052, h: 58, weight: 4, role: "skin" },
      { l: 0.92, c: 0.02, h: 78, weight: 5, role: "bg" },
      { l: 0.62, c: 0.14, h: 48, weight: 2, role: "accent" },
    ],
    bubblePaddingRatio: 0.22,
    dialogueCharsPerBubble: 28,
    ownerOwned: true,
  },
]);

const DEMO_SLOP_DIRECTIONS: readonly SlopDirectionVector[] = Object.freeze([
  { id: "axis-translationese", axis: "translationese", labelKo: "번역투 축", vector: [1, 0.2, 0, 0] },
  { id: "axis-sycophancy", axis: "sycophancy", labelKo: "과잉 아첨 축", vector: [0.2, 1, 0.1, 0] },
  { id: "axis-cliche", axis: "cliche", labelKo: "상투어 축", vector: [0, 0, 1, 0.15] },
]);

const DEFAULT_DRAFT_COPY =
  "정말 훌륭한 질문입니다. 이 기능은 작가가 선화를 빠르게 정리하는 것이 중요합니다. 또한 네온 그라데이션을 덜어내고 바로 적용됩니다.";

const SVG_OKLCH = Object.freeze({
  canvas: "var(--color-canvas, oklch(0.97 0.008 82))",
  grid: "oklch(0.62 0.015 76 / 0.35)",
  axis: "oklch(0.48 0.016 74 / 0.65)",
  target: "oklch(0.56 0.13 156)",
  velBand: "oklch(0.58 0.11 215 / 0.18)",
  textMuted: "var(--color-fg-2, oklch(0.45 0.014 74))",
});

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent`;
const BTN_SOLID = `${BTN_BASE} border-accent bg-accent text-on-accent hover:opacity-95`;

interface SpringCurveSvgProps {
  readonly accentOklch: string;
  readonly reducedMotion: boolean;
  readonly trajectory: ReturnType<typeof simulateSpringTrajectory>;
}

function SpringCurvePreviewSvg(svgProps: SpringCurveSvgProps): ReactElement {
  const { accentOklch, reducedMotion, trajectory } = svgProps;
  const width = 560;
  const height = 188;
  const padL = 44;
  const padR = 20;
  const padT = 22;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxTime = trajectory.samples[trajectory.samples.length - 1]?.timeSec || 0.9;

  const mapX = (timeSec: number): number => padL + (timeSec / Math.max(0.001, maxTime)) * plotW;
  const mapY = (normProgress: number): number => {
    const clamped = Math.min(1.35, Math.max(-0.15, normProgress));
    return padT + (1 - (clamped + 0.15) / 1.5) * plotH;
  };

  const curvePoints = trajectory.samples
    .map((pt) => `${mapX(pt.timeSec).toFixed(1)},${mapY(pt.normalizedProgress).toFixed(1)}`)
    .join(" ");
  const baselineY = mapY(0);
  const targetY = mapY(1);
  const areaPoints = `${mapX(0).toFixed(1)},${baselineY.toFixed(1)} ${curvePoints} ${mapX(maxTime).toFixed(1)},${baselineY.toFixed(1)}`;
  const settleTime = trajectory.settledAtSec ?? maxTime;

  return (
    <svg
      role="img"
      data-testid="rk4-spring-curve-svg"
      aria-label={
        reducedMotion
          ? "동작 줄이기 활성화 상태: 즉시 정착 계단 응답 곡선"
          : `RK4 임계 감쇠 스프링 응답 곡선 (감쇠비 ${trajectory.dampingRatio}, 최대 오버슈트 ${trajectory.maxOvershoot})`
      }
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full rounded-xl border border-line bg-panel text-fg"
    >
      <rect x={0} y={0} width={width} height={height} rx={12} fill={SVG_OKLCH.canvas} />
      {[0, 0.5, 1.0].map((tick) => {
        const y = mapY(tick);
        return (
          <g key={tick}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke={tick === 1 ? SVG_OKLCH.target : SVG_OKLCH.grid}
              strokeDasharray={tick === 1 ? "5 4" : undefined}
              strokeWidth={tick === 1 ? 1.25 : 1}
            />
            <text x={padL - 8} y={y + 3.5} textAnchor="end" fontSize={10} fill={SVG_OKLCH.textMuted}>
              {Math.round(tick * 100)}%
            </text>
          </g>
        );
      })}
      <line x1={padL} y1={padT} x2={padL} y2={height - padB} stroke={SVG_OKLCH.axis} strokeWidth={1} />
      <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke={SVG_OKLCH.axis} strokeWidth={1} />
      <polygon points={areaPoints} fill={SVG_OKLCH.velBand} />
      <polyline points={curvePoints} fill="none" stroke={accentOklch} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={mapX(settleTime)} cy={targetY} r={4.5} fill={SVG_OKLCH.target} />
      <text x={width - padR} y={14} textAnchor="end" fontSize={10} fill={SVG_OKLCH.textMuted}>
        {reducedMotion ? "즉시 전환(0ms)" : `정착 ${Math.round(settleTime * 1000)}ms · ζ=${trajectory.dampingRatio}`}
      </text>
      <text x={padL} y={height - 10} fontSize={10} fill={SVG_OKLCH.textMuted}>0ms</text>
      <text x={width - padR} y={height - 10} textAnchor="end" fontSize={10} fill={SVG_OKLCH.textMuted}>{Math.round(maxTime * 1000)}ms</text>
    </svg>
  );
}

export function StudioAdaptiveMotionAndStylePanel(props: StudioAdaptiveMotionAndStylePanelProps): ReactElement {
  const consentCheckboxId = useId();
  const copyTextareaId = useId();

  const [intent, setIntent] = useState<StudioCreativeIntent>(props.initialIntent ?? "sketch");
  const [zoomFactor, setZoomFactor] = useState<number>(props.initialZoomFactor ?? 1.0);
  const [reducedMotion, setReducedMotion] = useState<boolean>(props.initialReducedMotion ?? false);
  const [simulateFrameDrop, setSimulateFrameDrop] = useState<boolean>(false);
  const [springPresetId, setSpringPresetId] = useState<SpringPresetSpec["id"]>("precision-snap");
  const [ownerConsentVerified, setOwnerConsentVerified] = useState<boolean>(props.initialOwnerConsentVerified ?? true);
  const [sourceOwnership, setSourceOwnership] = useState<"creator-owned" | "third-party">("creator-owned");
  const [draftCopy, setDraftCopy] = useState<string>(DEFAULT_DRAFT_COPY);
  const [distillTriggeredCount, setDistillTriggeredCount] = useState<number>(0);

  const viewportWidthPx = props.initialViewportWidthPx ?? 1440;
  const activePreset = SPRING_PRESETS.find((p) => p.id === springPresetId) ?? SPRING_PRESETS[0];

  const chromeLayout = useMemo(
    () => computeGenerativeStudioChromeLayout({ intent, zoomFactor, viewportWidthPx, prefersReducedMotion: reducedMotion }),
    [intent, zoomFactor, viewportWidthPx, reducedMotion],
  );

  const motionPlan = useMemo(
    () =>
      resolveStudioMotionChannelPlan({
        interaction: activePreset.interaction,
        intent,
        prefersReducedMotion: reducedMotion,
        refreshRateHz: 120,
        recentFrameTimeMs: simulateFrameDrop ? 23.4 : 6.4,
        droppedFramesWindow: simulateFrameDrop ? 7 : 0,
        initialVelocity: activePreset.initialVelocity,
        scrollProgress: 0.62,
      }),
    [activePreset, intent, reducedMotion, simulateFrameDrop],
  );

  const springTrajectory = useMemo(
    () =>
      simulateSpringTrajectory({
        initialPosition: 0,
        targetPosition: 1,
        initialVelocity: activePreset.initialVelocity,
        config: { stiffness: activePreset.stiffness, mass: activePreset.mass, enforceCriticalDamping: true },
        durationSec: 0.85,
        sampleCount: 44,
        prefersReducedMotion: reducedMotion,
      }),
    [activePreset, reducedMotion],
  );

  const distillation = useMemo(
    () =>
      distillCreatorStyleProfile({
        creatorId: "creator-local-atelier",
        seriesTitle: "새벽 공방 일지",
        ownerConsentVerified,
        sourceOwnership,
        consentReceiptId: ownerConsentVerified ? `consent-local-2026-${distillTriggeredCount + 1}` : "",
        allowThirdPartyStyleScraping: false,
        samples: DEMO_CREATOR_SAMPLES,
      }),
    [ownerConsentVerified, sourceOwnership, distillTriggeredCount],
  );

  const hereticRecipe = useMemo(
    () =>
      buildIsolatedHereticQualityRecipe({
        modelPathOrId: "local-models/qwen-ko-dialogue-7b",
        saveDirectory: "local-adapters/atelier-antislop-v1",
        objective: "anti-slop-korean-dialogue",
        creatorStyleDigestSha256: distillation.ok ? distillation.profile.digestSha256 : undefined,
        allowSafetyGuardrailBypass: false,
        allowThirdPartyStyleScraping: false,
      }),
    [distillation],
  );

  const copyAudit = useMemo(() => auditAndSteerWebtoonCopy(draftCopy), [draftCopy]);

  const vectorProjection = useMemo(
    () =>
      projectOutSlopDirections(
        [
          0.35 + copyAudit.axisBreakdown.translationese * 0.25,
          0.2 + copyAudit.axisBreakdown.sycophancy * 0.3,
          0.15 + copyAudit.axisBreakdown.cliche * 0.25,
          0.9,
        ],
        DEMO_SLOP_DIRECTIONS,
        { protectedSafetyBasis: [[0, 0, 0, 1]] },
      ),
    [copyAudit.axisBreakdown],
  );

  const handleIntentSelect = (nextIntent: StudioCreativeIntent): void => {
    setIntent(nextIntent);
    if (props.onIntentChange) {
      props.onIntentChange(
        computeGenerativeStudioChromeLayout({ intent: nextIntent, zoomFactor, viewportWidthPx, prefersReducedMotion: reducedMotion }),
      );
    }
  };

  const handleTriggerDistill = (): void => {
    setDistillTriggeredCount((c) => c + 1);
    if (distillation.ok && props.onStyleDistilled) {
      props.onStyleDistilled(distillation.profile);
    }
  };

  return (
    <section
      aria-label="어댑티브 모션·크롬 및 클린룸 스타일 스티어링 스튜디오"
      className={`rounded-2xl border border-line bg-canvas p-4 text-fg ${props.className ?? ""}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all]">
            어댑티브 모션·크롬 &amp; 클린룸 화풍 스티어링
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            창작 단계마다 5~9개 핵심 도구만 노출하고, 본인 승인 원고의 화풍과 한국어 대사 리듬을 로컬에서 정교하게 보정합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span data-testid="canvas-area-badge" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg">
            <Layers className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            캔버스 {chromeLayout.canvasVisibleAreaPct.toFixed(1)}% (기준 ≥{chromeLayout.minRequiredCanvasPct}%)
          </span>
          <span data-testid="action-budget-badge" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg">
            <SlidersHorizontal className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            핵심 액션 {chromeLayout.visibleActionCount}개 (5~9 예산)
          </span>
          <span data-testid="motion-tier-badge" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg-2">
            <Activity className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            {motionPlan.compositorTier} · {motionPlan.frameBudgetMs}ms
          </span>
        </div>
      </header>

      <div className="mt-4 space-y-3 rounded-2xl border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="6대 창작 의도 전환" className="flex flex-wrap gap-1.5">
            {STUDIO_CREATIVE_INTENTS.map((intentId) => {
              const entry = CREATIVE_INTENT_CHROME_CATALOG[intentId];
              const isSelected = intentId === intent;
              return (
                <button
                  key={intentId}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-testid={`intent-tab-${intentId}`}
                  onClick={() => handleIntentSelect(intentId)}
                  className={isSelected ? BTN_ACTIVE : BTN_IDLE}
                >
                  {entry.labelKo}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" data-testid="toggle-precision-zoom" aria-pressed={zoomFactor >= 2.0} onClick={() => setZoomFactor((z) => (z >= 2.0 ? 1.0 : 2.4))} className={zoomFactor >= 2.0 ? BTN_ACTIVE : BTN_IDLE}>
              줌 {zoomFactor.toFixed(1)}x
            </button>
            <button type="button" data-testid="toggle-reduced-motion" aria-pressed={reducedMotion} onClick={() => setReducedMotion((v) => !v)} className={reducedMotion ? BTN_ACTIVE : BTN_IDLE}>
              동작 줄이기
            </button>
            <button type="button" data-testid="toggle-frame-drop" aria-pressed={simulateFrameDrop} onClick={() => setSimulateFrameDrop((v) => !v)} className={simulateFrameDrop ? BTN_ACTIVE : BTN_IDLE}>
              프레임 드롭 대응
            </button>
          </div>
        </div>

        <p className="text-xs text-fg-2 [word-break:keep-all]" data-testid="intent-summary">
          {chromeLayout.intentSummaryKo} — {motionPlan.rationaleKo}
        </p>

        <ul data-testid="visible-actions-list" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {chromeLayout.visibleActions.map((action) => (
            <li key={action.id} className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2 text-xs">
              <span className="font-semibold text-fg [word-break:keep-all]">{action.labelKo}</span>
              <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[11px] text-fg-2 tabular-nums">{action.shortcut}</kbd>
            </li>
          ))}
        </ul>

        <details className="rounded-xl border border-line bg-card p-2.5 text-xs">
          <summary className="cursor-pointer font-semibold text-fg [word-break:keep-all]">
            접혀 있는 보조 도구 {chromeLayout.collapsedSecondaryCount}개 · 합성기 전용 속성({motionPlan.compositorOnlyProperties.join(", ")})
          </summary>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {chromeLayout.collapsedSecondaryActions.map((item) => (
              <span key={item.id} className="rounded-lg border border-line bg-panel px-2.5 py-1 text-fg-2">
                {item.labelKo} ({item.shortcut})
              </span>
            ))}
          </div>
        </details>
      </div>

      <div className="mt-4 space-y-3 rounded-2xl border border-line bg-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">RK4 임계 감쇠 스프링 응답 미리보기</h3>
            <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
              주 채널: {motionPlan.primaryChannel} · 전환식: {motionPlan.cssTransitionValue}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SPRING_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`spring-preset-${preset.id}`}
                aria-pressed={preset.id === springPresetId}
                onClick={() => setSpringPresetId(preset.id)}
                className={preset.id === springPresetId ? BTN_ACTIVE : BTN_IDLE}
              >
                {preset.labelKo}
              </button>
            ))}
          </div>
        </div>
        <SpringCurvePreviewSvg accentOklch={chromeLayout.accentOklch} reducedMotion={reducedMotion} trajectory={springTrajectory} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-line bg-panel p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
              작가 본인 화풍 로컬 증류
            </h3>
            <span className="rounded-lg border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-fg-2 tabular-nums">외부 전송 0B</span>
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-xs">
            <label htmlFor={consentCheckboxId} className="flex min-h-11 cursor-pointer items-center gap-2 font-medium text-fg [word-break:keep-all]">
              <input id={consentCheckboxId} data-testid="creator-consent-checkbox" type="checkbox" checked={ownerConsentVerified} onChange={(e) => setOwnerConsentVerified(e.target.checked)} className="h-4 w-4 accent-current" />
              작가 본인 소유 원고임을 확인하고 로컬 화풍 증류에 동의합니다.
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" data-testid="ownership-creator-btn" aria-pressed={sourceOwnership === "creator-owned"} onClick={() => setSourceOwnership("creator-owned")} className={sourceOwnership === "creator-owned" ? BTN_ACTIVE : BTN_IDLE}>
                본인 원고 표본
              </button>
              <button type="button" data-testid="ownership-third-party-btn" aria-pressed={sourceOwnership === "third-party"} onClick={() => setSourceOwnership("third-party")} className={sourceOwnership === "third-party" ? BTN_ACTIVE : BTN_IDLE}>
                타인 화풍 차단 확인
              </button>
              <button type="button" data-testid="distill-style-btn" onClick={handleTriggerDistill} className={BTN_SOLID}>
                로컬 증류 갱신
              </button>
            </div>
          </div>

          {!distillation.ok ? (
            <div role="alert" data-testid="style-distill-blocked" className="rounded-xl border border-line-strong bg-card p-3 text-xs font-medium text-bad [word-break:keep-all]">
              차단됨({distillation.code}): {distillation.reasonKo}
            </div>
          ) : (
            <div data-testid="style-distill-result" className="space-y-2.5 rounded-xl border border-line bg-card p-3 text-xs">
              <div className="grid grid-cols-2 gap-2 tabular-nums">
                <div>
                  <span className="text-fg-2">선화 굵기 분포</span>
                  <p className="font-semibold text-fg">
                    {distillation.profile.lineWidthDistribution.minPx}~{distillation.profile.lineWidthDistribution.maxPx}px (중위 {distillation.profile.lineWidthDistribution.medianPx}px)
                  </p>
                </div>
                <div>
                  <span className="text-fg-2">셀 명암({distillation.profile.celShadingModel.tierCount}단)</span>
                  <p className="font-semibold text-fg">
                    휘도비 {distillation.profile.celShadingModel.keyToShadowRatio}:1 · 말풍선 {distillation.profile.speechBubbleRhythm.avgCharsPerBubble}자
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {distillation.profile.oklchPaletteAnchors.map((anchor) => (
                  <span key={anchor.role} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 tabular-nums">
                    <span aria-hidden="true" className="h-3.5 w-3.5 rounded-full border border-line-strong" style={{ backgroundColor: anchor.cssOklch }} />
                    <span>{anchor.role}</span>
                    <span className="text-fg-2">{anchor.cssOklch}</span>
                  </span>
                ))}
              </div>
              <p data-testid="style-digest-sha256" className="truncate font-mono text-[11px] text-fg-2">
                SHA-256: {distillation.profile.digestSha256}
              </p>
              {hereticRecipe.ok && (
                <details className="rounded-lg border border-line bg-panel p-2 text-[11px]">
                  <summary className="cursor-pointer font-semibold text-fg [word-break:keep-all]">
                    격리 로컬 heretic 어댑터 레시피 ({hereticRecipe.exportStrategy} · 가드레일 잠금)
                  </summary>
                  <p className="mt-1 text-fg-2 [word-break:keep-all]">{hereticRecipe.summaryKo}</p>
                </details>
              )}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-2xl border border-line bg-panel p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
              <Wand2 className="h-4 w-4 text-accent" aria-hidden="true" />
              한국어 대사·문구 안티슬롭 진단
            </h3>
            <span data-testid="naturalness-score-badge" className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-fg tabular-nums">
              <CheckCircle2 className="h-3.5 w-3.5 text-good" aria-hidden="true" />
              자연스러움 {copyAudit.naturalnessScore}점
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={copyTextareaId} className="block text-xs font-semibold text-fg-2">검수할 대사·기획 초안</label>
            <textarea
              id={copyTextareaId}
              data-testid="antislop-copy-input"
              rows={3}
              value={draftCopy}
              onChange={(e) => setDraftCopy(e.target.value)}
              className={`w-full rounded-xl border border-line bg-card p-2.5 text-xs text-fg ${FOCUS_RING}`}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-2 tabular-nums">
            <span data-testid="orthogonal-residual-badge">
              직교 투영 잔차:{" "}
              {vectorProjection.ok
                ? `${vectorProjection.maxNormalizedResidual.toExponential(2)} (${vectorProjection.orthogonalityVerified ? "검증 통과" : "미달"})`
                : vectorProjection.code}
            </span>
            <span>
              말풍선 길이: 평균 {copyAudit.dialogueCadence.avgCharsPerSentence}자 (
              {copyAudit.dialogueCadence.bubbleFitStatus === "fit" ? "적합" : "줄바꿈 권장"})
            </span>
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-fg">다듬은 자연어 제안</span>
              <button type="button" data-testid="apply-steered-copy-btn" onClick={() => setDraftCopy(copyAudit.steeredText)} className={BTN_IDLE}>
                교정문 적용
              </button>
            </div>
            <p data-testid="antislop-steered-output" className="text-fg [word-break:keep-all]">
              {copyAudit.steeredText || "문장을 입력하면 실시간으로 번역투와 슬롭 표현을 점검합니다."}
            </p>
            {copyAudit.findings.length > 0 && (
              <ul data-testid="antislop-findings-list" className="space-y-1 border-t border-line pt-2 text-[11px] text-fg-2">
                {copyAudit.findings.map((finding, idx) => (
                  <li key={`${finding.ruleId}-${idx}`} className="[word-break:keep-all]">
                    <span className="font-semibold text-fg">[{finding.axis}]</span> &ldquo;{finding.matchedText}&rdquo; → {finding.suggestionKo}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
