/**
 * 컷 스트립 · 장면별 시각 프롬프트 일괄 생성 · AI/로컬 이미지 생성 · 1클릭 선화 채색 ·
 * 무비 타임라인 · 선택 개수 반응형 프롬프트 바 · 말풍선/효과선 · 텐션 곡선 · 그림체 패널.
 *
 * - 아직 나뉜 컷이 0개인 초기 상태에서는 후반 편집·출력 패널을 자동 은닉해 첫 화면 인지 부하를 낮춘다.
 */
import {
  AlertTriangle,
  ChevronDown,
  Image as ImageIcon,
  MessageSquare,
  Paintbrush,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { resolveContextPromptMode } from "./story-beat-consistency-and-batch";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import {
  applyGlobalPanelBorder,
  auditReverseShotAxis,
  batchToggleCutBubbles,
  fixReverseShotAxisOnCut,
} from "./story-beat-script-cut-engine";
import {
  PLOTR_CAMERA_FRAMING_PRESETS,
  PLOTR_LIGHTING_MOOD_PRESETS,
  applyCutFramingPreset,
  applyCutLightingMood,
} from "./story-beat-visual-cut-renderer";
import type {
  PlotrCameraFramingId,
  PlotrCutCard,
  PlotrDocumentState,
  PlotrLightingMoodId,
  StoryWorkflowStageFilter,
} from "./story-beat-types";
import { PlotrCharacterConsistencySheet } from "./StoryBeatCharacterConsistencySheet";
import { PlotrConsistencyAssetStrip } from "./StoryBeatConsistencyAssetStrip";
import { PlotrTensionAndStylePanel } from "./StoryBeatTensionAndStylePanel";
import { StoryThreeDBlockingStrip } from "./StoryThreeDBlockingStrip";
import { storyEmptyCutsForBatch, useStoryImageGeneration } from "./use-story-image-generation";
import { StorySceneBatchControls } from "./StorySceneBatchControls";
import { assignStoryCutsToScene, storyProductionScenes } from "./story-scene-batch";
import { StoryImageGenerationStatus } from "./StoryImageGenerationStatus";
import { StoryStyleReferencePanel } from "./StoryStyleReferencePanel";
import { StoryColorControls } from "./StoryColorControls";
import { StoryCutSketchImport } from "./StoryCutSketchImport";
import { StoryCutImageAnalysisPanel } from "./StoryCutImageAnalysisPanel";
import { StoryNativeStageCutControl } from "./StoryNativeStageCutControl";
import { StoryProductionControls } from "./StoryProductionControls";
import { StoryMovieTimelinePanel } from "./StoryMovieTimelinePanel";
import { StoryWebtoonMobilePreflightCard } from "./StoryWebtoonMobilePreflightCard";
import { applyPreparedStoryCutEdit } from "./story-cut-local-raster-preparation";
import { useLocalStoryCutEdit } from "./use-local-story-cut-edit";
import { colorizeCutLineartOnDevice } from "./story-cut-canvas-edit-engine";
import { harmonizeSceneCutColorContinuity } from "./story-npr-effect-and-continuity";
import { createStoryPromptCut, storyPromptReferences } from "./story-prompt-cut";
import type { StoryCutImageOptions } from "./story-image-generation";
import type { DerivedThreeDBlockingSpec } from "./story-atelier-presets-and-blocking";
import { StoryContextPromptBar } from "./StoryVisualControlCards";
import { renderLocalContiCutImage } from "./story-local-conti-rasterizer";
import {
  populateDocumentScenePrompts,
  requestAiCutScenePromptRewrite,
} from "./story-scene-visual-prompt";
import { applyAiCutScenePromptRewrite } from "./story-ai-cut-prompt-rewrite";
import { StoryContiPerspectivesReviewCard } from "./StorySceneVisualPromptCard";
import { StoryCutCardItem } from "./StoryCutCardItem";
import { StoryEpisodeShotVarietyToolbar } from "./StoryEpisodeShotVarietyToolbar";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface PlotrCutStripAndAssetsPaneProps {
  readonly document: PlotrDocumentState;
  readonly expertMode: boolean;
  readonly stageFilter?: StoryWorkflowStageFilter;
  readonly initialSceneId?: string;
  readonly readOnly?: boolean;
  readonly readCurrent?: () => PlotrDocumentState;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
    guard?: () => boolean,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrCutStripAndAssetsPane(props: PlotrCutStripAndAssetsPaneProps) {
  return <ProjectCutStripAndAssetsPane key={props.document.projectId} {...props} />;
}

function ProjectCutStripAndAssetsPane({
  document,
  expertMode,
  stageFilter = "all",
  initialSceneId,
  readOnly = false,
  onUpdateDocument,
  readCurrent,
}: PlotrCutStripAndAssetsPaneProps) {
  const [selectedCutIds, setSelectedCutIds] = useState<readonly string[]>(() =>
    document.cuts[0] ? [document.cuts[0].id] : [],
  );
  const [promptInput, setPromptInput] = useState("");
  const [multiSelectCuts, setMultiSelectCuts] = useState(false);
  const [aiPromptBusyCutId, setAiPromptBusyCutId] = useState<string | null>(null);
  const [aiPromptError, setAiPromptError] = useState<{
    readonly cutId: string;
    readonly messageKo: string;
  } | null>(null);
  const promptRewriteAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    promptRewriteAbortRef.current?.abort();
    promptRewriteAbortRef.current = null;
  }, []);

  const images = useStoryImageGeneration({
    document,
    onChange: (next, guard) => onUpdateDocument(() => next, undefined, guard),
    readOnly,
    readCurrent,
  });
  const generateCut = images.generateCut;
  const batchColor = useLocalStoryCutEdit(document.projectId, readOnly || images.busy);
  const [pendingCut, setPendingCut] = useState<{ id: string; options: StoryCutImageOptions } | null>(null);
  useEffect(() => {
    if (!pendingCut || !document.cuts.some((cut) => cut.id === pendingCut.id)) return;
    setPendingCut(null);
    void generateCut(pendingCut.id, pendingCut.options);
  }, [pendingCut, document.cuts, generateCut]);

  const prevHasCutsRef = useRef(document.cuts.length > 0);
  useEffect(() => {
    const nowHasCuts = document.cuts.length > 0;
    if (!prevHasCutsRef.current && nowHasCuts && document.cuts[0]) {
      setSelectedCutIds([document.cuts[0].id]);
    }
    prevHasCutsRef.current = nowHasCuts;
  }, [document.cuts]);

  const validSelectedIds = useMemo(() => {
    const existing = new Set(document.cuts.map((c) => c.id));
    return selectedCutIds.filter((id) => existing.has(id));
  }, [document.cuts, selectedCutIds]);

  const primaryCut: PlotrCutCard | null = useMemo(() => {
    const firstId = validSelectedIds[0];
    return document.cuts.find((c) => c.id === firstId) ?? document.cuts[0] ?? null;
  }, [document.cuts, validSelectedIds]);

  const selectedAssetIds = useMemo(
    () => storyPromptReferences(document.cuts, validSelectedIds).referencedAssetIds,
    [document.cuts, validSelectedIds],
  );
  const promptMode = resolveContextPromptMode(
    validSelectedIds,
    validSelectedIds.length >= 2 ? selectedAssetIds : [],
  );
  const characterAssets = useMemo(
    () => document.assets.filter((asset) => asset.category === "character"),
    [document.assets],
  );
  const previousBlocking = useMemo(() => {
    if (!primaryCut) return null;
    const idx = document.cuts.findIndex((c) => c.id === primaryCut.id);
    const previous = idx > 0 ? document.cuts[idx - 1] : undefined;
    return previous?.locationName === primaryCut.locationName ? previous.blocking3d ?? null : null;
  }, [document.cuts, primaryCut]);

  const handleApplyThreeDBlocking = (cutId: string, derived: DerivedThreeDBlockingSpec) => {
    if (readOnly || images.busy || primaryCut?.id !== cutId) return;
    onUpdateDocument(
      (prev) =>
        prev.projectId !== document.projectId || !prev.cuts.some((cut) => cut.id === cutId)
          ? prev
          : {
              ...prev,
              cuts: prev.cuts.map((cut) =>
                cut.id === cutId
                  ? {
                      ...cut,
                      blocking3d: derived.blocking3d,
                      cameraSide: derived.cameraSide,
                      framingPreset: derived.framingPreset,
                      cameraShot: derived.cameraShot,
                      compositionBrief: `[3D 콘티] ${derived.cameraShot} · ${cut.actionSummary}`,
                    }
                  : cut,
              ),
            },
      `${primaryCut?.sceneTitle ?? "선택 컷"}에 3D 구도(${derived.cameraShot})를 반영했어요.`,
    );
  };

  const reverseShotWarnings = useMemo(() => auditReverseShotAxis(document.cuts), [document.cuts]);
  const reverseShotWarningCutIds = useMemo(
    () => new Set(reverseShotWarnings.map((w) => w.cutId)),
    [reverseShotWarnings],
  );
  const characterAudit = useMemo(
    () => auditCharacterConsistencyAcrossCuts(document.assets, document.cuts, document.codexEntries),
    [document.assets, document.cuts, document.codexEntries],
  );

  const handleChangeCutFraming = (cutId: string, framing: PlotrCameraFramingId) => {
    onUpdateDocument(
      (prev) => ({ ...prev, cuts: applyCutFramingPreset(prev.cuts, cutId, framing) }),
      resolveJosa(`카메라 구도를 '${PLOTR_CAMERA_FRAMING_PRESETS[framing].labelKo}'(으)로 바로 전환했어요.`),
    );
  };

  const handleChangeCutLightingMood = (cutId: string, mood: PlotrLightingMoodId) => {
    onUpdateDocument(
      (prev) => ({ ...prev, cuts: applyCutLightingMood(prev.cuts, cutId, mood) }),
      `조명 분위기를 '${PLOTR_LIGHTING_MOOD_PRESETS[mood].labelKo}' 무드로 바꿨어요.`,
    );
  };

  const handleToggleCutSelection = (cutId: string, multi: boolean) => {
    setSelectedCutIds((prev) => {
      if (!multi) return prev.length === 1 && prev[0] === cutId ? [] : [cutId];
      return prev.includes(cutId) ? prev.filter((id) => id !== cutId) : [...prev, cutId];
    });
  };

  const handleContextPromptSubmit = () => {
    const instruction = promptInput.trim();
    if (!instruction || images.busy || readOnly) return;
    if (promptMode.mode === "edit" && primaryCut) {
      void images.generateCut(primaryCut.id, { mode: primaryCut.generatedImage ? "edit" : "generate", instruction });
    } else {
      const created = createStoryPromptCut(document, instruction, validSelectedIds);
      onUpdateDocument((previous) => ({ ...previous, cuts: [...previous.cuts, created] }), "새 컷의 생성 요청을 준비했어요.");
      setSelectedCutIds([created.id]);
      setPendingCut({ id: created.id, options: { mode: "generate", instruction, referenceCutIds: validSelectedIds } });
    }
    setPromptInput("");
  };

  const handleStyleOnlyRestyle = () => {
    if (primaryCut?.generatedImage && !images.busy) void images.generateCut(primaryCut.id, { mode: "restyle" });
  };

  const handleBatchGenerateScenePrompts = () => {
    if (readOnly || document.cuts.length === 0) return;
    onUpdateDocument(
      (prev) => populateDocumentScenePrompts(prev, { overwriteEdited: false }),
      `전체 ${document.cuts.length}컷의 장면별 시각 프롬프트와 장면 환경을 생성했어요(직접 수정한 프롬프트와 기존 이미지는 보존).`,
    );
  };

  const handleRenderLocalContiForCut = (cutId: string) => {
    if (readOnly || images.busy) return;
    onUpdateDocument((prev) => {
      const target = prev.cuts.find((c) => c.id === cutId);
      if (!target) return prev;
      const rendered = renderLocalContiCutImage(prev, target);
      const retained =
        target.generatedImage && !target.sourceImages?.some((img) => img.dataUrl === target.generatedImage?.dataUrl)
          ? [...(target.sourceImages ?? []), target.generatedImage]
          : target.sourceImages;
      return {
        ...prev,
        cuts: prev.cuts.map((c) =>
          c.id === cutId
            ? { ...c, generatedImage: rendered, renderReady: true, ...(retained ? { sourceImages: retained.slice(-199) } : {}) }
            : c,
        ),
      };
    }, "선택한 컷에 온디바이스 로컬 콘티 이미지를 렌더링했어요.");
  };

  const handleBatchRenderEmptyLocalConti = () => {
    if (readOnly || images.busy) return;
    const targets = storyEmptyCutsForBatch(document.cuts);
    if (targets.length === 0) return;
    const targetSet = new Set(targets.map((c) => c.id));
    onUpdateDocument((prev) => {
      const withPrompts = populateDocumentScenePrompts(prev, { overwriteEdited: false });
      return {
        ...withPrompts,
        cuts: withPrompts.cuts.map((cut) =>
          targetSet.has(cut.id) && !cut.generatedImage
            ? { ...cut, generatedImage: renderLocalContiCutImage(withPrompts, cut), renderReady: true }
            : cut,
        ),
      };
    }, `빈 컷 ${targets.length}건에 장면 프롬프트 기반 로컬 콘티 이미지를 일괄 렌더링했어요.`);
  };

  const handleBatchAutoColorAllCuts = () => {
    if (!document.cuts.length) return;
    batchColor.run(signal => applyPreparedStoryCutEdit({
      snapshot: document, targetIds: document.cuts.map(cut => cut.id), lineartOnly: true, requireSameCutList: true,
      commit: onUpdateDocument, notice: `전체 ${document.cuts.length}컷에 인물 팔레트·조명 무드 셀 채색을 일괄 반영했어요.`,
      signal,
      edit: (prev, sources) => {
        let current = populateDocumentScenePrompts(prev, { overwriteEdited: false });
        for (const cut of current.cuts) current = colorizeCutLineartOnDevice(current, cut.id, { sourceBuffer: sources.get(cut.id) });
        return current;
      },
    }));
  };

  const handleBatchHarmonizeContinuity = () => {
    if (readOnly || images.busy || document.cuts.length < 2) return;
    onUpdateDocument(
      (prev) => harmonizeSceneCutColorContinuity(prev).nextDocument,
      "같은 장소를 공유하는 연속 컷들의 OKLab 밝기·색온도 편차를 기준 컷에 맞춰 균일하게 보정했어요.",
    );
  };

  const handleAiRewriteCutPrompt = async (cutId: string) => {
    if (readOnly || aiPromptBusyCutId) return;
    promptRewriteAbortRef.current?.abort();
    const controller = new AbortController();
    promptRewriteAbortRef.current = controller;
    setAiPromptBusyCutId(cutId);
    setAiPromptError(null);
    try {
      const latest = readCurrent ? readCurrent() : document;
      const rewritten = await requestAiCutScenePromptRewrite(latest, cutId, controller.signal);
      if (controller.signal.aborted) return;
      await onUpdateDocument(
        (prev) => applyAiCutScenePromptRewrite(prev, latest, cutId, rewritten),
        "장면 프롬프트를 구체 시각 묘사로 다듬었어요.",
        () => !controller.signal.aborted,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setAiPromptError({
          cutId,
          messageKo:
            err instanceof Error && err.message.trim()
              ? err.message
              : "AI 프롬프트 다듬기에 실패했어요. 잠시 후 다시 시도해 주세요.",
        });
      }
    } finally {
      if (promptRewriteAbortRef.current === controller) {
        promptRewriteAbortRef.current = null;
        setAiPromptBusyCutId(null);
      }
    }
  };

  const sceneNames = new Map(storyProductionScenes(document).map((scene) => [scene.id, scene.titleKo || "이름 없는 장면"]));
  const emptyCutCount = storyEmptyCutsForBatch(document.cuts).length;
  const selectedEmptyCutCount = storyEmptyCutsForBatch(document.cuts, validSelectedIds).length;
  const readyCutCount = document.cuts.length - emptyCutCount;
  const completionPct = document.cuts.length > 0 ? Math.round((readyCutCount / document.cuts.length) * 100) : 0;
  const activeRefCount = selectedAssetIds.length;
  const hasCuts = document.cuts.length > 0;
  const hasAssets = document.assets.length > 0;

  const showAssetsSection =
    stageFilter === "assets" ||
    (stageFilter === "all" && (hasAssets || hasCuts)) ||
    stageFilter === "cuts";
  const showBibleAndStyleSection =
    stageFilter === "assets" || (stageFilter === "all" && hasCuts);
  const showCutsSection = stageFilter === "all" || stageFilter === "cuts";
  const showOutputAndColorSection =
    stageFilter === "output" || (stageFilter === "all" && hasCuts);

  if (stageFilter === "script") return null;

  return (
    <div className="space-y-4">
      {showAssetsSection ? (
        <PlotrConsistencyAssetStrip
          document={document}
          primaryCut={primaryCut}
          onUpdateDocument={onUpdateDocument}
          onGenerateAsset={(id) => { void images.generateAsset(id); }}
          imageBusy={images.busy}
        />
      ) : null}

      {showBibleAndStyleSection ? (
        <>
          <PlotrCharacterConsistencySheet document={document} audit={characterAudit} onUpdateDocument={onUpdateDocument} />
          <StoryContiPerspectivesReviewCard document={document} disabled={images.busy || readOnly} onUpdateDocument={onUpdateDocument} />
        </>
      ) : null}

      {showCutsSection && hasCuts ? (
        <>
          <section aria-label="컷 일괄 작업 도구" className="space-y-2.5 rounded-xl border border-line bg-panel p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-fg-2">
                <span className="rounded-md bg-card px-2 py-0.5 font-semibold text-fg">{document.artStyle.labelKo}</span>
                <span className="tabular-nums">참조 {document.artStyle.referenceImages?.length ?? 0}장</span>
              </div>
              <div className="flex items-center gap-2 tabular-nums text-fg-2">
                <span>작화 {readyCutCount}/{document.cuts.length}컷</span>
                <span aria-hidden="true" className="h-1.5 w-20 overflow-hidden rounded-full bg-card">
                  <span style={{ width: `${completionPct}%` }} className="block h-full rounded-full bg-accent" />
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" data-testid="plotr-batch-assemble-btn" onClick={() => { void images.generateAll(); }} disabled={readOnly || images.busy || emptyCutCount === 0} className={`${BTN} border-accent bg-accent text-on-accent disabled:opacity-40`}>
                  <Play className="size-3.5" aria-hidden="true" />
                  <span className="tabular-nums">빈 컷 이미지 생성 ({emptyCutCount}컷)</span>
                </button>

                <button type="button" data-testid="story-batch-local-render-btn" onClick={handleBatchRenderEmptyLocalConti} disabled={readOnly || images.busy || emptyCutCount === 0} title={emptyCutCount === 0 ? "렌더링할 빈 컷이 없어요" : undefined} className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}>
                  <ImageIcon className="size-3.5 text-accent" aria-hidden="true" />
                  <span className="tabular-nums">로컬 콘티 ({emptyCutCount}컷)</span>
                </button>

                <button type="button" data-testid="story-batch-autocolor-btn" onClick={handleBatchAutoColorAllCuts} disabled={readOnly || images.busy || batchColor.busy} className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}>
                  <Paintbrush className="size-3.5 text-accent" aria-hidden="true" />
                  <span>전체 선화 채색</span>
                </button>

                <button type="button" data-testid="plotr-batch-bubbles-btn" onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: batchToggleCutBubbles(prev.cuts, true) }), "모든 컷에 대사·나레이션 말풍선을 올렸어요(수정한 대사는 그대로 유지돼요).")} className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}>
                  <MessageSquare className="size-3.5" aria-hidden="true" />
                  <span>말풍선 올리기</span>
                </button>
              </div>

              <details className="rounded-lg border border-line bg-card">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-semibold text-fg-2 hover:text-fg">
                  <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
                  <span>일괄 다듬기 더보기</span>
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </summary>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
                  <button type="button" data-testid="story-batch-scene-prompts-btn" onClick={handleBatchGenerateScenePrompts} disabled={readOnly || images.busy} className={`${BTN} border-accent/50 bg-accent-soft text-accent disabled:opacity-40`}>
                    <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                    <span className="tabular-nums">프롬프트 일괄 생성 ({document.cuts.length}컷)</span>
                  </button>

                  <button type="button" data-testid="story-batch-continuity-harmonize-btn" onClick={handleBatchHarmonizeContinuity} disabled={readOnly || images.busy || document.cuts.length < 2} className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}>
                    <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
                    <span>동일 장소 색감 연속성 보정</span>
                  </button>

                  <button type="button" data-testid="plotr-clear-bubbles-btn" onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: batchToggleCutBubbles(prev.cuts, false) }), "전체 말풍선을 지웠어요(수정해 둔 원본 대사와 효과선·효과음은 보존돼요).")} className={`${BTN} border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg disabled:opacity-40`}>
                    말풍선 지우기
                  </button>

                  {document.cuts.length > 1 ? (
                    <button type="button" aria-pressed={multiSelectCuts} onClick={() => { if (multiSelectCuts) setSelectedCutIds((ids) => ids.slice(0, 1)); setMultiSelectCuts(!multiSelectCuts); }} className={`${BTN} border-line bg-panel text-fg hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft`}>
                      여러 컷 선택
                    </button>
                  ) : null}
                  {validSelectedIds.length > 0 ? (
                    <button type="button" onClick={() => { void images.generateEmptyCuts(validSelectedIds); }} disabled={readOnly || images.busy || selectedEmptyCutCount === 0} className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}>
                      <Play className="size-3.5" aria-hidden="true" />
                      선택한 빈 컷 생성 ({selectedEmptyCutCount}컷)
                    </button>
                  ) : null}

                  {expertMode ? (
                    <label className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs text-fg-2">
                      <input type="checkbox" checked={document.panelBorderEnabled} onChange={(e) => onUpdateDocument((prev) => ({ ...prev, panelBorderEnabled: e.target.checked, cuts: applyGlobalPanelBorder(prev.cuts, e.target.checked, prev.panelBorderWidthPx) }))} />
                      <span>컷선</span>
                      <input type="range" min={1} max={8} value={document.panelBorderWidthPx} aria-label="컷선 굵기" onChange={(e) => { const widthPx = Number(e.target.value); onUpdateDocument((prev) => ({ ...prev, panelBorderWidthPx: widthPx, cuts: applyGlobalPanelBorder(prev.cuts, prev.panelBorderEnabled, widthPx) })); }} className="w-16 accent-accent" />
                      <span className="tabular-nums">{document.panelBorderWidthPx}px</span>
                    </label>
                  ) : null}
                </div>
              </details>
            </div>
            <StoryEpisodeShotVarietyToolbar
              document={document}
              disabled={readOnly || images.busy}
              onUpdateDocument={onUpdateDocument}
            />
          </section>

          <StorySceneBatchControls
            document={document}
            initialSceneId={initialSceneId}
            selectedCutIds={validSelectedIds}
            disabled={readOnly || images.busy}
            onAssign={(sceneId) => onUpdateDocument((previous) => (previous.projectId !== document.projectId ? previous : assignStoryCutsToScene(previous, validSelectedIds, sceneId)))}
            onGenerate={(sceneId) => { void images.generateScene(sceneId); }}
          />
        </>
      ) : null}

      <StoryImageGenerationStatus status={images.status} busy={images.busy} onCancel={images.cancel} onRetry={() => { void images.retryFailed(); }} disabled={readOnly} />

      {aiPromptError ? (
        <div role="alert" data-testid="story-ai-prompt-error" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bad/45 bg-bad/10 px-3 py-2.5 text-xs text-fg">
          <span>{aiPromptError.messageKo}</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => { void handleAiRewriteCutPrompt(aiPromptError.cutId); }}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              다시 시도
            </button>
            <button
              type="button"
              onClick={() => setAiPromptError(null)}
              className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
            >
              닫기
            </button>
          </div>
        </div>
      ) : null}

      {showCutsSection && reverseShotWarnings.length > 0 ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/45 bg-warn/10 px-3 py-2.5 text-xs text-warn">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>{reverseShotWarnings[0]!.messageKo}</span>
          </span>
          <button type="button" onClick={() => onUpdateDocument((prev) => ({ ...prev, cuts: fixReverseShotAxisOnCut(prev.cuts, reverseShotWarnings[0]!.cutId) }), "180° 리버스 샷 시선 축을 반대편으로 바로잡았어요.")} className={`${BTN} border-warn/50 bg-panel text-warn`}>
            시선 축 바로잡기
          </button>
        </div>
      ) : null}

      {showCutsSection && primaryCut && !primaryCut.generatedImage ? (
        <StoryCutSketchImport key={`sketch:${primaryCut.id}`} projectId={document.projectId} cut={primaryCut} disabled={readOnly || images.busy} onUpdateDocument={onUpdateDocument} />
      ) : null}
      {showCutsSection && primaryCut?.generatedImage ? (
        <StoryCutImageAnalysisPanel document={document} cutId={primaryCut.id} disabled={readOnly || images.busy} onUpdateDocument={onUpdateDocument} />
      ) : null}
      {showCutsSection && primaryCut ? (
        <StoryNativeStageCutControl document={document} cut={primaryCut} readOnly={readOnly} busy={images.busy} readCurrent={readCurrent} onUpdateDocument={onUpdateDocument} />
      ) : null}

      {showCutsSection && hasCuts ? (
        <StoryThreeDBlockingStrip
          key={`blocking:${primaryCut?.id ?? "empty"}`}
          activeCut={primaryCut}
          disabled={readOnly || images.busy}
          previousBlocking={previousBlocking}
          actorALabel={characterAssets[0]?.name ?? "주인공 A"}
          actorBLabel={characterAssets[1]?.name ?? "상대역 B"}
          onApplyBlocking={handleApplyThreeDBlocking}
        />
      ) : null}

      {showCutsSection ? (
        !hasCuts ? (
          <p className="rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-xs text-fg-2">
            장르 샘플을 고르거나 대본을 넣어 첫 컷을 나눠 보세요.
          </p>
        ) : (
          <ol aria-label="스토리보드 컷 목록" data-testid="plotr-cut-strip-list" className="grid gap-3 md:grid-cols-2">
            {document.cuts.map((cut, index) => (
              <StoryCutCardItem
                key={cut.id}
                document={document}
                cut={cut}
                index={index}
                isSelected={validSelectedIds.includes(cut.id)}
                isDetailOpen={validSelectedIds.includes(cut.id) || primaryCut?.id === cut.id}
                multiSelectCuts={multiSelectCuts}
                expertMode={expertMode}
                readOnly={readOnly}
                imagesBusy={images.busy}
                aiPromptBusy={aiPromptBusyCutId === cut.id}
                sceneName={cut.productionSceneId ? sceneNames.get(cut.productionSceneId) : undefined}
                characterProfiles={characterAudit.profiles}
                hasReverseShotWarning={reverseShotWarningCutIds.has(cut.id)}
                onToggleSelection={handleToggleCutSelection}
                onChangeFraming={handleChangeCutFraming}
                onChangeLightingMood={handleChangeCutLightingMood}
                onGenerateAiImage={(cutId) => { void images.generateCut(cutId, { mode: "generate" }); }}
                onRenderLocalConti={handleRenderLocalContiForCut}
                onAiRewritePrompt={(cutId) => { void handleAiRewriteCutPrompt(cutId); }}
                onUpdateDocument={onUpdateDocument}
              />
            ))}
          </ol>
        )
      ) : null}

      {showCutsSection ? (
        <fieldset disabled={images.busy || readOnly} className="min-w-0 border-0 p-0">
          <StoryContextPromptBar
            mode={promptMode.mode}
            badgeKo={promptMode.badgeKo}
            labelKo={promptMode.labelKo}
            hintKo={promptMode.hintKo}
            buttonLabelKo={promptMode.buttonLabelKo}
            activeRefCount={activeRefCount}
            artStyleLabelKo={document.artStyle.labelKo}
            promptInput={promptInput}
            canRestyleOnly={promptMode.mode === "edit" && Boolean(primaryCut?.generatedImage)}
            onPromptInputChange={setPromptInput}
            onSubmit={handleContextPromptSubmit}
            onRestyleOnly={handleStyleOnlyRestyle}
          />
        </fieldset>
      ) : null}

      {showBibleAndStyleSection ? (
        <>
          <StoryStyleReferencePanel
            document={document}
            readCurrent={readCurrent}
            onChange={(next, guard) => onUpdateDocument((current) => ({ ...current, artStyle: next.artStyle, updatedAtIso: next.updatedAtIso }), undefined, guard)}
            disabled={images.busy || readOnly}
          />
          <PlotrTensionAndStylePanel document={document} expertMode={expertMode} onUpdateDocument={onUpdateDocument} />
        </>
      ) : null}

      {showOutputAndColorSection ? (
        <>
          <StoryWebtoonMobilePreflightCard
            document={document}
            disabled={images.busy || readOnly}
            onUpdateDocument={onUpdateDocument}
          />
          <StoryColorControls document={document} disabled={images.busy || readOnly} />
          <StoryMovieTimelinePanel document={document} disabled={images.busy || readOnly} />
          <StoryProductionControls
            document={document}
            readCurrent={readCurrent ?? (() => document)}
            readOnly={readOnly}
            onUpdateDocument={onUpdateDocument}
            selectedCutIds={validSelectedIds}
            primaryCutId={primaryCut?.id ?? null}
            generationBusy={images.busy}
            onGenerateCut={images.generateCut}
            onCancelGeneration={images.cancel}
          />
        </>
      ) : null}
    </div>
  );
}

export default PlotrCutStripAndAssetsPane;
