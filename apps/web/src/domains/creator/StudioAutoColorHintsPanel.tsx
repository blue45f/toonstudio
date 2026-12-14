import { panelStatusText } from "./studio-panel-primary-status-i18n";
/** 선화와 색 힌트의 영역 계획을 표시하고, 명시한 적용 방식으로 원고에 전달한다. */

import { Copy, Crosshair, Info, Loader2, Paintbrush, Compass, TriangleAlert } from "lucide-react";
import { Suspense, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  convertAutoColorSeedsToUnderpaintingPins,
  requestStudioUnderpaintingOpen,
} from "./fill/studio-underpainting-open-request";

import {
  planStudioAutoColorHints,
  type StudioAutoColorHintPlan,
  type StudioAutoColorHintRequest,
  type StudioAutoColorHintRgba,
  type StudioAutoColorHintSeed,
  type StudioAutoColorHintImageDataLike,
} from "./studio-auto-color-hints";
import {
  appendStudioAutoColorScribbleSeed,
  applyStudioAutoColorHintsAdvancedFillBatch,
  applyStudioAutoColorHintsToPaintTarget,
  createStudioAutoColorBlankPaintTarget,
  STUDIO_AUTO_COLOR_SCRIBBLE_PALETTE,
  studioAutoColorScribbleSeedFromRecommendation,
  type StudioAutoColorApplyTargetMode,
} from "./studio-auto-color-hints-advanced-fill";
import { useStudioImageFillToolFocus } from "./ai/useStudioImageFillToolFocus";
import type { StudioAutoColorCanvasSeedHit } from "./studio-auto-color-hints-canvas-seed";
import {
  encodeStudioAutoColorHintImageToPngDataUrl,
  loadStudioAutoColorHintImageFromSrc,
} from "./studio-auto-color-hints-image-source";
import {
  createStudioAutoColorHintsDemoRequest,
  summarizeStudioAutoColorHintPlan,
  type StudioAutoColorHintPlanSummary,
} from "./studio-auto-color-hints-summary";

import { StudioAutoColorApplyControls } from "./fill/StudioAutoColorApplyControls";
import { StudioAutoColorWorkflowControls } from "./fill/StudioAutoColorWorkflowControls";
import { useStudioAutoColorCanvasHints } from "./fill/useStudioAutoColorCanvasHints";
import { useStudioAutoColorWorkflow } from "./fill/useStudioAutoColorWorkflow";
import { createStudioAutoColorWorkflowSelection } from "./fill/studio-auto-color-workflow-selection";
import { studioAutoColorWorkflowCopy as workflowCopy } from "./fill/studio-auto-color-workflow-ui-copy";
import type { StudioAutoColorWorkflowPort } from "./fill/studio-auto-color-workflow-contract";
import type { StudioAutoColorLayerPairOutput } from "./fill/studio-auto-color-layer-pair";
import { studioAutoColorPairCopy } from "./fill/studio-auto-color-layer-pair-copy";
import { BetaBadge } from "@/shared/components/ui/beta-badge";
import { StudioAiConnectionBadge } from "./ai/StudioAiConnectionBadge";
import { cx } from "@/shared/lib/cx";

export type { StudioAutoColorCanvasSeedHit } from "./studio-auto-color-hints-canvas-seed";

const controlFocusClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const LazyThreeLayerUnderpaintingPanel = lazyRetry(
  () => import("./fill/StudioUnderpaintingColorizePanel").then((m) => ({
    default: m.StudioUnderpaintingColorizePanel,
  })),
  "StudioUnderpaintingColorizePanel",
);

export interface StudioAutoColorHintsPanelProps {
  /** Optional line-art pixels. When omitted, the panel plans against a demo fixture. */
  readonly image?: StudioAutoColorHintImageDataLike | null;
  /**
   * Selected image layer `src` (data URL / same-origin URL). When `image`/`request` are absent,
   * pixels are decoded on Run (with auto-color max-pixel downscale). Browser only.
   */
  readonly imageSrc?: string | null;
  readonly targetKey?: string;
  readonly workflow?: StudioAutoColorWorkflowPort;
  readonly onWorkflowActiveChange?: (active: boolean) => void;
  readonly onApplyLayerPair?: (output: StudioAutoColorLayerPairOutput) => boolean | void;
  readonly layerPairUnavailableReason?: string | null;
  /** Optional color seeds; when omitted, the panel uses its scribble seed list. */
  readonly seeds?: readonly StudioAutoColorHintSeed[];
  /** Optional full request override (image/seeds/options). Wins over image/seeds props. */
  readonly request?: StudioAutoColorHintRequest | null;
  /** Notified after a successful plan (never mutates document). */
  readonly onPlan?: (plan: StudioAutoColorHintPlan) => void;
  /** Optional external runner; defaults to sync pure planner. */
  readonly onRun?: (request: StudioAutoColorHintRequest, signal?: AbortSignal) => StudioAutoColorHintPlan | Promise<StudioAutoColorHintPlan>;
  /**
   * Explicit apply path: parent patches the selected image `src` with the painted PNG.
   * Without this handler the apply button stays hidden (plan-only safety).
   */
  readonly onApplyResult?: (dataUrl: string) => boolean | void;
  /**
   * Multi-layer path: parent inserts a new transparent paint image above the line art.
   * When omitted, only "선택 레이어" apply remains available.
   */
  readonly onApplyNewLayer?: (payload: {
    readonly dataUrl: string;
    readonly width: number;
    readonly height: number;
    readonly name: string;
  }) => boolean | void;
  /**
   * When true (or toggled via UI), the parent should intercept canvas clicks and feed
   * `canvasSeedHit` image-local samples. Omitted handlers keep arming local-only (UI still works
   * for demo, but stage clicks need the page wiring).
   */
  readonly scribbleCanvasArmed?: boolean;
  readonly onScribbleCanvasArmedChange?: (armed: boolean) => void;
  /** One-shot canvas seed from StudioPage stage click (image-local planner pixels). */
  readonly canvasSeedHit?: StudioAutoColorCanvasSeedHit | null;
  /** Batch of freehand-stroke samples (processed once per nonce set). */
  readonly canvasSeedHits?: readonly StudioAutoColorCanvasSeedHit[] | null;
  readonly onCanvasSeedHitConsumed?: () => void;
  /** Planner pixel size of the last resolved line-art image (for parent stage mapping). */
  readonly onPlanImageSize?: (size: { width: number; height: number } | null) => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
  }
  return false;
}

function rgbaCss(color: StudioAutoColorHintRgba): string {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${(color[3] / 255).toFixed(3)})`;
}

async function resolveRequest(input: {
  image?: StudioAutoColorHintImageDataLike | null;
  imageSrc?: string | null;
  seeds: readonly StudioAutoColorHintSeed[];
  request?: StudioAutoColorHintRequest | null;
}): Promise<{
  request: StudioAutoColorHintRequest;
  usingDemo: boolean;
  image: StudioAutoColorHintImageDataLike;
}> {
  if (input.request) {
    return {
      request: input.request,
      usingDemo: false,
      image: input.request.image,
    };
  }
  if (input.image) {
    return {
      request: {
        image: input.image,
        seeds: input.seeds,
      },
      usingDemo: false,
      image: input.image,
    };
  }
  if (typeof input.imageSrc === "string" && input.imageSrc.length > 0) {
    const image = await loadStudioAutoColorHintImageFromSrc(input.imageSrc);
    return {
      request: {
        image,
        seeds: input.seeds,
      },
      usingDemo: false,
      image,
    };
  }
  const demo = createStudioAutoColorHintsDemoRequest();
  const seeds = input.seeds.length > 0 ? input.seeds : demo.seeds;
  return {
    request: {
      ...demo,
      seeds,
    },
    usingDemo: true,
    image: demo.image,
  };
}

export function StudioAutoColorHintsPanel({
  image = null,
  imageSrc = null,
  seeds: seedsProp,
  request = null,
  onPlan,
  onRun,
  onApplyResult,
  onApplyNewLayer,
  onApplyLayerPair,
  layerPairUnavailableReason,
  targetKey,
  workflow,
  onWorkflowActiveChange,
  scribbleCanvasArmed,
  onScribbleCanvasArmedChange,
  canvasSeedHit = null,
  canvasSeedHits = null,
  onCanvasSeedHitConsumed,
  onPlanImageSize,
}: StudioAutoColorHintsPanelProps) {
  const titleId = useId();
  const helpId = useId();
  const summaryId = useId();
  const rootRef = useStudioImageFillToolFocus<HTMLElement>("auto-color"); // AI 작업 바로가기의 열기 요청을 받으면 스크롤·초점

  const [legacyBusy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<StudioAutoColorHintPlanSummary | null>(null);
  const planRef = useRef<StudioAutoColorHintPlan | null>(null);
  const plannedImageRef = useRef<StudioAutoColorHintImageDataLike | null>(null);
  const [usingDemo, setUsingDemo] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [applyStatus, setApplyStatus] = useState<string | null>(null);
  const [showThreeLayerBridge, setShowThreeLayerBridge] = useState(false);
  const [workflowSelection, setWorkflowSelection] = useState(() => createStudioAutoColorWorkflowSelection(workflow));
  const [activePaletteId, setActivePaletteId] = useState(
    STUDIO_AUTO_COLOR_SCRIBBLE_PALETTE[0]!.id,
  );
  const [applyTargetMode, setApplyTargetMode] = useState<StudioAutoColorApplyTargetMode>(workflow ? "line-base-layers" : onApplyNewLayer ? "new-paint-layer" : "selected");
  const [localCanvasArmed, setLocalCanvasArmed] = useState(false);

  const activePalette =
    STUDIO_AUTO_COLOR_SCRIBBLE_PALETTE.find((entry) => entry.id === activePaletteId)
    ?? STUDIO_AUTO_COLOR_SCRIBBLE_PALETTE[0]!;
  const canvasHints = useStudioAutoColorCanvasHints({
    scopeKey: workflow ? JSON.stringify([workflow.scopeKey, workflowSelection.sourceLayerId]) : targetKey,
    enabled: !seedsProp && (!workflow || (workflowSelection.characterKind === "strokes" && workflow.selectedLayerId === workflowSelection.sourceLayerId)),
    color: activePalette.color, hit: canvasSeedHit, hits: canvasSeedHits, onConsumed: onCanvasSeedHitConsumed,
  });
  const { seeds: scribbleSeeds, setSeeds: setScribbleSeeds } = canvasHints;
  const effectiveSeeds = seedsProp ?? scribbleSeeds;
  const inputs = useMemo(() => ({ image, imageSrc, seeds: effectiveSeeds, request, targetKey }), [image, imageSrc, effectiveSeeds, request, targetKey]);
  const activeInputs = useRef<typeof inputs | null>(null);
  const [plannedInputs, setPlannedInputs] = useState<typeof inputs | null>(null);
  useLayoutEffect(() => {
    activeInputs.current = inputs;
    return () => { activeInputs.current = null; };
  }, [inputs]);
  const clearSourceSize = useEffectEvent(() => onPlanImageSize?.(null));
  const sourceSizeScope = workflow ? JSON.stringify([workflow.scopeKey, workflowSelection.sourceLayerId]) : imageSrc;
  useLayoutEffect(() => () => clearSourceSize(), [image, sourceSizeScope, request]);
  const legacyPlanIsCurrent = inputs === plannedInputs;
  const legacySameLineArt = plannedInputs !== null && plannedInputs.image === image && plannedInputs.imageSrc === imageSrc && plannedInputs.request === request && plannedInputs.targetKey === targetKey;
  const canvasArmed = scribbleCanvasArmed ?? localCanvasArmed;

  function setCanvasArmed(next: boolean) {
    setLocalCanvasArmed(next);
    onScribbleCanvasArmedChange?.(next);
  }

  const flow = useStudioAutoColorWorkflow({
    port: workflow, selection: workflowSelection, onSelection: setWorkflowSelection,
    getHints: canvasHints.getCurrent, externalSeeds: seedsProp, onRun,
    onDisarm: () => { canvasHints.cancelPending(); setCanvasArmed(false); },
    onPrepared: prepared => {
      plannedImageRef.current = prepared.sourceImage; planRef.current = prepared.plan;
      setPlannedInputs(inputs); setUsingDemo(false); setError(null);
      setSummary(summarizeStudioAutoColorHintPlan(prepared.plan)); onPlan?.(prepared.plan);
      onPlanImageSize?.({ width: prepared.sourceImage.width, height: prepared.sourceImage.height });
    },
  });
  const retainWorkflow = Boolean(workflow && (flow.automatic || flow.running || flow.hasOwned || canvasArmed));
  useLayoutEffect(() => {
    onWorkflowActiveChange?.(retainWorkflow);
    return () => onWorkflowActiveChange?.(false);
  }, [onWorkflowActiveChange, retainWorkflow]);
  const busy = legacyBusy || flow.running;
  const planIsCurrent = workflow ? flow.planIsCurrent : legacyPlanIsCurrent;
  const sameLineArt = workflow ? flow.sameLineArt : legacySameLineArt;
  const legacyTargets = !workflow || (!flow.automatic && !flow.hasOwned && workflowSelection.characterKind === "strokes"
    && !workflowSelection.splitBackground && workflow.selectedLayerId === workflowSelection.sourceLayerId);
  const pairReason = workflow ? flow.unavailableReason : layerPairUnavailableReason;
  const available = {
    selected: legacyTargets && Boolean(onApplyResult), "new-paint-layer": legacyTargets && Boolean(onApplyNewLayer),
    "line-base-layers": (Boolean(workflow) || Boolean(onApplyLayerPair)) && !pairReason,
  };
  const canApply = available[applyTargetMode] && !canvasHints.pending && (workflow && applyTargetMode === "line-base-layers"
    ? flow.hasCurrentPlan : planIsCurrent && summary?.status === "ready" && summary.operationCount > 0);

  async function runPlanner() {
    if (busy || applying) return;
    if (workflow) { flow.plan(); return; }
    setBusy(true);
    setError(null);
    setCopyStatus(null);
    setApplyStatus(null);
    try {
      const resolved = await resolveRequest(inputs);
      if (activeInputs.current !== inputs) return;
      setUsingDemo(resolved.usingDemo);
      plannedImageRef.current = resolved.image;
      onPlanImageSize?.({
        width: resolved.image.width,
        height: resolved.image.height,
      });
      const nextPlan = await Promise.resolve(
        onRun ? onRun(resolved.request) : planStudioAutoColorHints(resolved.request),
      );
      if (activeInputs.current !== inputs) return;
      setPlannedInputs(inputs);
      planRef.current = nextPlan;
      setSummary(summarizeStudioAutoColorHintPlan(nextPlan));
      onPlan?.(nextPlan);
    } catch (caught) {
      if (activeInputs.current !== inputs) return;
      setSummary(null);
      planRef.current = null;
      plannedImageRef.current = null;
      onPlanImageSize?.(null);
      setError(
        caught instanceof Error
          ? caught.message
          : panelStatusText("studio.panelStatus.autoColorHints.planComputeFailed", "자동 채색 힌트 계획을 계산하지 못했어요."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function applyPlan() {
    if (workflow && applyTargetMode === "line-base-layers") { flow.apply(); return; }
    const activePlan = planRef.current;
    const plannedImage = plannedImageRef.current;
    if (!planIsCurrent || !activePlan || !plannedImage) {
      setError(panelStatusText("studio.panelStatus.autoColorHints.noPlan", "적용할 계획이 없어요. 먼저 힌트 계획을 실행하세요."));
      return;
    }
    if (activePlan.status !== "ready" || activePlan.operations.length === 0) {
      setError(panelStatusText("studio.panelStatus.autoColorHints.noOperations", "준비된 연산이 없어 적용할 수 없어요. 시드를 조정한 뒤 다시 계획하세요."));
      return;
    }
    const usePair = applyTargetMode === "line-base-layers";
    if (usePair && (!onApplyLayerPair || layerPairUnavailableReason)) {
      setError(layerPairUnavailableReason || studioAutoColorPairCopy("disconnected"));
      return;
    }
    const useNewLayer = applyTargetMode === "new-paint-layer";
    if (useNewLayer && !onApplyNewLayer) {
      setError(panelStatusText("studio.panelStatus.autoColorHints.newLayerPathMissing", "새 채색 레이어 적용 경로가 연결되지 않았어요."));
      return;
    }
    if (!usePair && !useNewLayer && !onApplyResult) {
      setError("선택 레이어 적용 경로가 연결되지 않았어요.");
      return;
    }
    setApplying(true);
    setError(null);
    setApplyStatus(null);
    try {
      if (usePair) {
        const { buildStudioAutoColorHintLayerPair } = await import("./fill/studio-auto-color-layer-pair");
        if (activeInputs.current !== inputs) return;
        const pair = buildStudioAutoColorHintLayerPair(activePlan, plannedImage);
        const output = {
          baseDataUrl: encodeStudioAutoColorHintImageToPngDataUrl(pair.base),
          lineDataUrl: encodeStudioAutoColorHintImageToPngDataUrl(pair.line),
          width: pair.base.width, height: pair.base.height,
        };
        if (activeInputs.current !== inputs) return;
        if (onApplyLayerPair!(output) === false) throw new Error(studioAutoColorPairCopy("changed"));
        setApplyStatus(studioAutoColorPairCopy("applied"));
        return;
      }
      const batch = useNewLayer
        ? applyStudioAutoColorHintsToPaintTarget({
            plan: activePlan,
            paintTarget: createStudioAutoColorBlankPaintTarget(
              plannedImage.width,
              plannedImage.height,
            ),
            referenceImage: plannedImage,
          })
        : applyStudioAutoColorHintsAdvancedFillBatch({
            plan: activePlan,
            target: plannedImage,
            referenceImage: plannedImage,
          });
      if (!batch.ok) {
        setError(batch.reason);
        return;
      }
      if (batch.status === "noop") {
        setApplyStatus("칠할 픽셀이 없어 적용을 건너뛰었어요.");
        return;
      }
      const dataUrl = encodeStudioAutoColorHintImageToPngDataUrl(batch.imageData);
      if (useNewLayer) {
        const accepted = onApplyNewLayer!({
          dataUrl,
          width: batch.imageData.width,
          height: batch.imageData.height,
          name: "채색",
        });
        if (accepted === false) throw new Error("채색을 적용하지 못했어요. 편집 권한과 선택 레이어를 확인해 주세요.");
        setApplyStatus(
          `새 채색 레이어 생성 · 연산 ${batch.jobCount.toLocaleString("ko-KR")} · 픽셀 ${batch.paintedPixelCount.toLocaleString("ko-KR")}`,
        );
      } else {
        if (onApplyResult!(dataUrl) === false) throw new Error("채색을 적용하지 못했어요. 편집 권한과 선택 레이어를 확인해 주세요.");
        setApplyStatus(
          `선택 레이어 적용 · 연산 ${batch.jobCount.toLocaleString("ko-KR")} · 픽셀 ${batch.paintedPixelCount.toLocaleString("ko-KR")}`,
        );
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : panelStatusText("studio.panelStatus.autoColorHints.batchApplyFailed", "고급 채우기 배치를 적용하지 못했어요."),
      );
    } finally {
      setApplying(false);
    }
  }

  function addRecommendationSeed(componentLabel: number, x: number, y: number) {
    if (seedsProp) return;
    const seed = studioAutoColorScribbleSeedFromRecommendation({
      componentLabel,
      x,
      y,
      color: activePalette.color,
    });
    setScribbleSeeds((prev) => appendStudioAutoColorScribbleSeed(prev, seed));
    setApplyStatus(
      `스크리블 시드 추가 · ${activePalette.label} @ (${x}, ${y}) · 다시 계획하세요`,
    );
  }

  async function copyPlan() {
    if (!summary) return;
    const ok = await copyTextToClipboard(summary.copyText);
    setCopyStatus(ok ? "요약을 클립보드에 복사했어요." : panelStatusText("studio.panelStatus.autoColorHints.copyFailed", "클립보드에 복사하지 못했어요. 요약을 직접 선택해 복사하세요."));
  }

  async function openThreeLayerEngine() {
    const sourceImage = plannedImageRef.current ?? image ?? null;
    const { markingStrokes, characterPalettes } = convertAutoColorSeedsToUnderpaintingPins(
      effectiveSeeds,
      sourceImage?.width ?? 256,
      sourceImage?.height ?? 256,
      "CUT-01",
    );
    requestStudioUnderpaintingOpen({
      cutId: "CUT-01",
      sourceHintsSeedCount: effectiveSeeds.length,
      image: sourceImage ? { width: sourceImage.width, height: sourceImage.height, data: new Uint8ClampedArray(sourceImage.data) } : null,
      imageSrc,
      markingStrokes,
      characterPalettes,
    });
    setShowThreeLayerBridge((prev) => !prev);
  }

  return (
    <section ref={rootRef}
      data-studio-auto-color-hints-panel="true"
      data-testid="studio-auto-color-hints-panel"
      aria-labelledby={titleId}
      aria-busy={busy || applying}
      className="w-full min-w-0 overflow-hidden rounded-xl border border-line bg-panel/60"
    >
      <header className="border-b border-line px-3 py-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
              <Compass size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 id={titleId} className="text-sm font-bold text-fg">
                  자동 채색 힌트
                </h3>
                <BetaBadge title="자동 채색 힌트는 베타라 계획 결과가 바뀔 수 있어요." />
                <StudioAiConnectionBadge kind="local" />
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                {workflow ? workflowCopy(flow.automatic ? "automaticHeader" : "manualHeader") : "스크리블 시드로 영역을 정한 뒤 계획하고, 확인한 다음에만 고급 채우기로 한꺼번에 적용해요."}
              </p>
            </div>
          </div>
          <span
            role="status"
            className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-full border border-accent/30 bg-accent-soft/60 px-2 text-xs font-semibold text-accent"
            title={workflow ? workflowCopy(flow.automatic ? "automaticOn" : "automaticOff") : "자동 덮어쓰기 없음 · 적용은 명시 버튼"}
            aria-label={workflow ? workflowCopy(flow.automatic ? "automaticOn" : "automaticOff") : "계획만 세우고 픽셀에는 자동으로 적용하지 않아요"}
          >
            {workflow ? workflowCopy(flow.automatic ? "automaticOn" : "automaticOff") : "계획 전용"}
          </span>
        </div>
      </header>

      <div className="space-y-3 p-3">
        {workflow ? <StudioAutoColorWorkflowControls selection={workflowSelection} sources={workflow.sourceOptions}
          selectedLayerId={workflow.selectedLayerId} onSelectSource={flow.selectSource}
          onChange={next => { flow.configure(next); setApplyTargetMode("line-base-layers"); }}
          automatic={flow.automatic} running={flow.running} queued={flow.queued}
          onAutomaticChange={enabled => { setApplyTargetMode("line-base-layers"); flow.setAutomatic(enabled); }}
          unavailableReason={flow.unavailableReason} automaticUnavailableReason={flow.automaticUnavailableReason}
          backgroundStatus={flow.backgroundStatus} status={flow.status} /> : null}
        <p
          id={helpId}
          className="flex min-h-11 min-w-0 items-start gap-2 rounded-lg border border-line bg-card/40 px-3 py-2 text-xs leading-relaxed text-fg-3"
        >
          <Info size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0 break-words">
            {workflow ? workflowCopy(flow.automatic ? "automaticHeader" : "manualHelp") : "색을 고른 뒤 권장 영역에 스크리블 시드를 붙이고 계획을 실행하세요. 적용은 아래 「고급 채우기로 적용」을 눌러야 일어나고, 충돌이 있으면 막혀요."}
          </span>
        </p>

        {/* 직접 그린 힌트와 이미지 힌트는 선택한 입력만 사용한다. */}
        <div
          data-studio-auto-color-scribble="true" hidden={Boolean(workflow) && workflowSelection.characterKind !== "strokes"}
          className="space-y-2 rounded-lg border border-line bg-card/40 p-2.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-fg-2">
            <Paintbrush size={14} className="text-accent" aria-hidden="true" />
            스크리블 시드 색
          </div>
          <button
            type="button"
            data-studio-auto-color-canvas-scribble="true"
            aria-pressed={canvasArmed}
            disabled={
              Boolean(seedsProp) || Boolean(workflow && workflow.selectedLayerId !== workflowSelection.sourceLayerId) ||
              ((busy || applying) && !canvasArmed)
            }
            onClick={() => setCanvasArmed(!canvasArmed)}
            className={cx(
              "flex min-h-11 w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition-colors",
              canvasArmed
                ? "border-accent/50 bg-accent-soft/40 text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised",
              "disabled:cursor-not-allowed disabled:opacity-40",
              controlFocusClass,
            )}
          >
            <Crosshair size={15} aria-hidden="true" />
            <span className="min-w-0">
              <span className="block">캔버스에 시드 찍기</span>
              <span className="mt-0.5 block font-normal leading-snug text-fg-3">
                {canvasArmed
                  ? "켜짐 · 선화 위를 드래그하면 획을 따라 시드가 찍혀요"
                  : "정렬하거나 반전한 선화 위를 클릭하거나 드래그해 시드를 찍어요"}
              </span>
            </span>
          </button>
          <div
            role="radiogroup"
            aria-label="스크리블 시드 색"
            className="flex flex-wrap gap-1.5"
          >
            {STUDIO_AUTO_COLOR_SCRIBBLE_PALETTE.map((entry) => {
              const active = entry.id === activePalette.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={entry.label}
                  title={entry.label}
                  onClick={() => setActivePaletteId(entry.id)}
                  className={cx(
                    "grid size-11 place-items-center rounded-lg border transition-colors",
                    active
                      ? "border-accent ring-2 ring-accent/35"
                      : "border-line hover:border-line-strong",
                    controlFocusClass,
                  )}
                  style={{ background: rgbaCss(entry.color) }}
                />
              );
            })}
          </div>
          <p className="text-xs leading-relaxed text-fg-3">
            활성: <span className="font-semibold text-fg-2">{activePalette.label}</span>
            {" · "}
            시드 {effectiveSeeds.length.toLocaleString("ko-KR")}개
            {!seedsProp && scribbleSeeds.length > 0 ? (
              <>
                {" · "}
                <button
                  type="button"
                  className={cx("inline-flex min-h-11 min-w-11 items-center font-semibold text-accent underline-offset-2 hover:underline", controlFocusClass)}
                  onClick={() => setScribbleSeeds([])}
                >
                  시드 비우기
                </button>
              </>
            ) : null}
          </p>
          <button
            type="button"
            data-testid="auto-color-hints-open-three-layer-btn"
            onClick={() => void openThreeLayerEngine()}
            className={cx("inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg hover:bg-raised", controlFocusClass)}
          >
            3층 A~F 분리 채색 엔진과 동기화 · {showThreeLayerBridge ? "닫기" : "열기"}
          </button>
          {showThreeLayerBridge ? (
            <Suspense fallback={<div className="h-20 rounded-lg border border-line bg-panel/40" aria-busy="true" aria-label="3층 채색 도구" />}>
              <LazyThreeLayerUnderpaintingPanel
                activeCanvasLineartSrc={imageSrc ?? null}
                onActivity={(msg) => setApplyStatus(msg)}
              />
            </Suspense>
          ) : null}
        </div>

        <button
          type="button"
          aria-describedby={helpId}
          onClick={() => {
            void runPlanner();
          }}
          disabled={busy || applying}
          className={cx(
            "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-accent bg-accent px-3 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2",
            "disabled:cursor-not-allowed disabled:border-line disabled:bg-raised disabled:text-fg-3 disabled:opacity-60",
            controlFocusClass,
          )}
        >
          {busy ? (
            <Loader2
              size={16}
              className="animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : (
            <Compass size={16} aria-hidden="true" />
          )}
          {busy ? panelStatusText("studio.panelStatus.autoColorHints.planning", "계획 계산 중…") : "힌트 계획 실행"}
        </button>

        {summary && !planIsCurrent && <p role="status" className="text-xs text-fg-2">선화 또는 색 힌트가 바뀌었어요. 현재 내용으로 힌트 계획을 다시 실행하세요.</p>}
        {usingDemo && summary ? (
          <p className="text-center text-xs leading-relaxed text-fg-3">
            데모 선화로 계산했어요. 이미지 레이어를 선택한 뒤 다시 실행하면 그 선화를 써요.
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="flex min-h-11 min-w-0 items-start gap-2 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-warn"
          >
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        ) : null}

        {summary ? (
          <div
            id={summaryId}
            className="space-y-2 rounded-lg border border-line bg-card/50 p-3"
            aria-live="polite"
          >
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 text-xs font-semibold text-fg-1">{summary.headline}</p>
              <span
                className={cx(
                  "inline-flex min-h-7 shrink-0 items-center rounded-full border px-2 text-xs font-semibold",
                  summary.status === "ready"
                    ? "border-good/30 bg-good/10 text-good"
                    : "border-warn/35 bg-warn/10 text-warn",
                )}
              >
                {summary.statusLabel}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="rounded-md border border-line bg-panel/40 px-2 py-1.5">
                <dt className="text-fg-3">영역</dt>
                <dd className="font-semibold text-fg-1">{summary.regionCount.toLocaleString("ko-KR")}</dd>
              </div>
              <div className="rounded-md border border-line bg-panel/40 px-2 py-1.5">
                <dt className="text-fg-3">제안 연산</dt>
                <dd className="font-semibold text-fg-1">
                  {summary.operationCount.toLocaleString("ko-KR")}
                </dd>
              </div>
              <div className="rounded-md border border-line bg-panel/40 px-2 py-1.5">
                <dt className="text-fg-3">충돌</dt>
                <dd className="font-semibold text-fg-1">
                  {summary.conflictCount.toLocaleString("ko-KR")}
                </dd>
              </div>
              <div className="rounded-md border border-line bg-panel/40 px-2 py-1.5">
                <dt className="text-fg-3">권장 시드</dt>
                <dd className="font-semibold text-fg-1">
                  {summary.recommendationCount.toLocaleString("ko-KR")}
                </dd>
              </div>
            </dl>

            <ul className="max-h-40 space-y-1 overflow-y-auto text-xs leading-relaxed text-fg-3">
              {summary.detailLines.map((line, index) => (
                <li key={`${index}:${line.slice(0, 24)}`} className="break-words">
                  {line}
                </li>
              ))}
            </ul>

            {sameLineArt && planRef.current && planRef.current.recommendations.length > 0 && !seedsProp && (!workflow || workflowSelection.characterKind === "strokes") ? (
              <div className="space-y-1.5 rounded-md border border-line bg-panel/30 p-2">
                <p className="text-xs font-semibold text-fg-2">권장 영역에 스크리블 시드</p>
                <div className="flex flex-wrap gap-1.5">
                  {planRef.current.recommendations.slice(0, 8).map((rec) => (
                    <button
                      key={`rec-${rec.componentLabel}`}
                      type="button"
                      data-studio-auto-color-scribble-add="true"
                      onClick={() => addRecommendationSeed(rec.componentLabel, rec.seed.x, rec.seed.y)}
                      className={cx("inline-flex min-h-11 min-w-11 items-center rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:text-accent", controlFocusClass)}
                    >
                      영역 #{rec.componentLabel} · {activePalette.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid gap-2">
              <button
                type="button"
                onClick={() => { void copyPlan(); }}
                className={cx("inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:bg-card", controlFocusClass)}
              >
                <Copy size={14} aria-hidden="true" />
                계획 복사
              </button>

              {onApplyResult || onApplyNewLayer || onApplyLayerPair || workflow ? (
                <StudioAutoColorApplyControls mode={applyTargetMode} onChange={setApplyTargetMode}
                  available={available} layerPairUnavailableReason={pairReason}
                  canApply={canApply} busy={busy} applying={applying} onApply={() => void applyPlan()} />
              ) : null}
            </div>

            {copyStatus ? <p className="text-center text-xs text-fg-3" role="status">{copyStatus}</p> : null}
            {applyStatus ? <p className="text-center text-xs text-fg-3" role="status">{applyStatus}</p> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
