import { Brush, Download, FileUp, Image, Info, Palette, PenTool, Plus, RotateCcw, SplitSquareHorizontal, Wand2 } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react";

import {
  LAYERED_DRAWING_STAGES,
  type LayeredDrawingStage,
  type LayeredStageGenerationResponse,
} from "@toonstudio/contracts/layered-stage-pipeline";
import {
  processStabilizedInkStroke,
  type InkPressureCurveId,
  type SimplePointerStrokePoint,
} from "@toonstudio/studio-brush-platform/pressure-stabilization-presets";
import { LAYERED_PSD_LIMITS } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { useApp } from "@/shared/lib/store"; import { resolveJosa } from "@/shared/lib/resolve-josa";

import { StudioDetailSection } from "../components/StudioDetailSection";

import {
  balloonSafeZoneShortBadgeKo,
  type BalloonSafeZoneMaskLayout,
} from "../ai/studio-comfy-balloon-safezone-mask";
import {
  stageStudioComfyFaceSheet,
  stageStudioComfyLineartGuide,
} from "../ai/studio-comfy-lineart-guide-bridge";
import {
  clearStagedContiForLayeredStage,
  publishComfyRecipeRestoreRequest,
  readStagedContiForLayeredStage,
  roundtripStageLabelKo,
  subscribeContiForLayeredStage,
  type ContiRoundtripTargetStage,
  type StudioContiToLayeredStagePacket,
} from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  clampRegion, MAX_WORKBENCH_LAYER_PIXELS, MOOD_LIGHTING_PALETTES, paintStrokeOnLayer, STAGE_METADATA,
  type MoodLightingId, type RegionRectBounds, type RegisteredCharacterSheetEntry, type WorkbenchDocumentState, type WorkbenchRasterLayer,
} from "./layered-stage-canvas-engine";
import { LayeredStageIllustrationPanels } from "./LayeredStageIllustrationPanels";
import { LayeredStageArtworkCanvas } from "./LayeredStageArtworkCanvas";
import { layeredStageDragRegion, type LayeredStageCanvasGesture } from "./layered-stage-canvas-gesture";
import { LayeredStageBrushInspector } from "./LayeredStageBrushInspector";
import { LayeredStageCharacterSheetPanel, type CharacterSheetSubmission } from "./LayeredStageCharacterSheetPanel";
import {
  importDocumentComfyRecipeSidecarJson,
  loadDocumentLayerRecipes,
  mergeLayerComfyRecipeMapsWithoutLoss,
  saveLayerComfyRecipe,
  serializeDocumentComfyRecipeSidecarJson,
  serializeLayerComfyRecipeManifestJson,
  type LayerComfyRecipeMap,
} from "./layered-stage-comfy-recipe-store";
import { LayeredStageCollabAndGuideControls, LayeredStageControlNetGuideActions } from "./LayeredStageCollabAndGuideControls";
import { LayeredStageComfyRecipeCard } from "./LayeredStageComfyRecipeCard";
import { assertWorkbenchLayeredExportFits } from "./layered-stage-export-budget";
import {
  activeLayerControlNetGuideDataUrl, assertGeneratedAssetDecodes, assetReference, exportWorkbenchPng, generatedAssetBlob, layerFromGeneratedAsset, layerFromLocalImage, layerFromRoundtripDataUrl, regionReference,
} from "./layered-stage-image-assets";
import { LayeredStageIncomingContiBanner } from "./LayeredStageIncomingContiBanner";
import type { IncomingLayeredPsd } from "./LayeredStageIncomingPsdBanner";
import { LayeredStageLayerDock, type RegionGenerationMode } from "./LayeredStageLayerDock";
import { LayeredStageDocumentTransferControls } from "./LayeredStageDocumentTransferControls";
import { captureLayeredStageStorageGuard } from "./layered-stage-storage-authority";
import { expandLayerForStroke, insertGeneratedStageLayers, isLayerVisible, moveWorkbenchLayer } from "./layered-stage-layer-tree";
import { exportWorkbenchToLayeredPsd, importLayeredPsdIntoWorkbench } from "./layered-stage-storage-and-psd";
import { LayeredStageProjectSession } from "./LayeredStageProjectSession";
import { layeredProjectDocumentId, useLayeredStageDocument } from "./use-layered-stage-document";
import { useLayeredStageGeneration, type LayeredStageOperation } from "./use-layered-stage-generation";

const ICON_BUTTON = "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";
const STAGE_ICONS = [Brush, PenTool, Palette, Image];

export interface LayeredStageWorkbenchActivity {
  readonly documentIdentity: string;
  readonly saving: boolean;
  readonly processing: boolean;
  readonly storageError: string | null;
  readonly operationError: string | null;
}
interface WorkbenchProps {
  readonly projectId?: string;
  readonly onActivityChange?: (activity: LayeredStageWorkbenchActivity) => void;
  readonly incomingPsd?: IncomingLayeredPsd;
  readonly onDismissPsd?: (id: string) => void;
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function StudioLayeredStageWorkbench(props: WorkbenchProps = {}) {
  const actorId = useAuthActorId();
  const authGeneration = useApp((state) => state.authGeneration);
  // 계정 변경·로그아웃은 보관 원고와 진행 중 요청을 같은 렌더에서 분리한다.
  const documentId = layeredProjectDocumentId(props.projectId);
  return <LayeredStageProjectSession key={JSON.stringify([actorId, authGeneration])} documentId={documentId} onActivityChange={props.onActivityChange}>
    {(active, pending, report, handoffId) => <LayeredStageWorkspace key={active} actorId={actorId} documentId={active} handoffId={handoffId}
      {...props} onActivityChange={report} incomingPsd={pending || active !== documentId ? undefined : props.incomingPsd} />}
  </LayeredStageProjectSession>;
}

function LayeredStageWorkspace({ actorId, documentId, handoffId, projectId, onActivityChange, incomingPsd, onDismissPsd }: WorkbenchProps & { readonly actorId: string | null; readonly documentId: string; readonly handoffId?: string }) {
  const bt = useBilingual("StudioLayeredStageWorkbench");
  const uid = useId();
  const documentState = useLayeredStageDocument(actorId, documentId);
  const doc = documentState.document;
  const sessionRevision = getAuthSessionRevision();
  const [panel, setPanel] = useState<"local" | "tools" | null>(null);
  const [illustrationBusy, setIllustrationBusy] = useState(false);
  const [manuscriptBusy, setManuscriptBusy] = useState(false);
  const documentIdentity = documentState.documentIdentity;
  const previousDocumentIdentity = useRef(documentIdentity);
  const [tool, setTool] = useState<"ink-pen" | "eraser" | "region-select">("ink-pen");
  const [brushSizePx, setBrushSizePx] = useState(12);
  const [brushOpacityPct, setBrushOpacityPct] = useState(100);
  const [stabilizationPct, setStabilizationPct] = useState(35);
  const [pressureThickness, setPressureThickness] = useState(true);
  const [pressureCurveId, setPressureCurveId] = useState<InkPressureCurveId>("curve-1");
  const [selectedColorHex, setSelectedColorHex] = useState("#232128");
  const [selection, setSelection] = useState<RegionRectBounds>({ kind: "rect", x: 64, y: 36, width: 384, height: 440 });
  const [sceneDraft, setSceneDraft] = useState<{ identity: string; text: string }>();
  const sceneInstruction = sceneDraft?.identity === documentIdentity ? sceneDraft.text : "선택 영역의 구도와 캐릭터를 유지하며 선과 색을 정리";
  const [moodId, setMoodId] = useState<MoodLightingId>("sunlit-station");
  const [compare, setCompare] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [balloonSafeZoneLayout, setBalloonSafeZoneLayout] = useState<BalloonSafeZoneMaskLayout>("none");
  const [layerRecipes, setLayerRecipes] = useState<LayerComfyRecipeMap>({});
  const [recipesLoading, setRecipesLoading] = useState(true);
  const restoreRecipes = (recipes: LayerComfyRecipeMap) => {
    documentState.edit((previous) => ({ ...previous, layerRecipes: recipes }));
    setLayerRecipes(recipes);
  };
  useEffect(() => {
    if (documentState.hydrating) return;
    if (documentState.loadFailed) { setRecipesLoading(false); return; }
    let cancelled = false;
    setLayerRecipes(doc.layerRecipes ?? {}); setRecipesLoading(true);
    void loadDocumentLayerRecipes(actorId, doc.documentId, doc.layerRecipes).then((recipes) => {
      if (!cancelled) setLayerRecipes(recipes);
    }).catch((cause: unknown) => {
      if (!cancelled) setLocalError(cause instanceof Error ? cause.message : "레시피를 읽지 못했어요.");
    }).finally(() => { if (!cancelled) setRecipesLoading(false); });
    return () => { cancelled = true; };
  }, [actorId, doc.documentId, doc.layerRecipes, documentIdentity, documentState.hydrating, documentState.loadFailed]);
  const [incomingConti, setIncomingConti] = useState(() => readStagedContiForLayeredStage(actorId, documentId));
  useEffect(() => subscribeContiForLayeredStage(actorId, setIncomingConti, documentId), [actorId, documentId]);
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokePreviewRef = useRef<HTMLCanvasElement | null>(null);
  const previewFrame = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sidecarInputRef = useRef<HTMLInputElement | null>(null);
  const points = useRef<SimplePointerStrokePoint[]>([]);
  const dragStart = useRef<{ readonly x: number; readonly y: number } | null>(null);
  const gesture = useRef<LayeredStageCanvasGesture | null>(null);
  const activeLayer = doc.layers.find((layer) => layer.id === doc.activeLayerId);
  const selectedCharacter = doc.characters.find((character) => character.characterId === doc.selectedCharacterId);
  const region = clampRegion(selection, doc.canvasWidth, doc.canvasHeight);

  const applyResult = async (operation: LayeredStageOperation, response: LayeredStageGenerationResponse, signal: AbortSignal) => {
    const assertCurrentDocument = () => {
      if (!documentState.isCurrentDocument(operation.documentId) || doc.canvasWidth !== operation.canvasWidth || doc.canvasHeight !== operation.canvasHeight) {
        throw new Error(bt("요청 후 작업 중인 원고가 바뀌어 결과를 적용하지 않았어요.", "The active artwork changed after the request; results were not applied."));
      }
    };
    assertCurrentDocument();
    if (operation.kind === "region") {
      const fresh = response.assets.filter((asset) => !doc.layers.some((layer) =>
        layer.kind === "raster" && layer.sourceAssetId === asset.id));
      const pixels = doc.layers.reduce((total, layer) => total + (layer.kind === "raster" ? layer.width * layer.height : 0), 0)
        + fresh.length * operation.region.width * operation.region.height;
      if (pixels > MAX_WORKBENCH_LAYER_PIXELS) throw new Error(bt("레이어 픽셀 한도를 넘어 결과를 적용하지 못했어요. 원고를 저장한 뒤 크기를 줄여 주세요.",
        "The layer pixel limit was exceeded. Save the document and reduce its size."));
      if (fresh.some((asset) => !operation.body.targetStages.includes(asset.stage) || asset.view !== undefined)) {
        throw new Error(bt("요청한 작화 공정과 응답 이미지가 일치하지 않아요.", "The delivered image does not match the requested stage."));
      }
      assertWorkbenchLayeredExportFits(doc, fresh.map((asset) => ({
        kind: "raster", name: STAGE_METADATA[asset.stage].labelKo + " · " + asset.id.slice(-8),
        width: operation.region.width, height: operation.region.height,
      })));
      const layers = await Promise.all(fresh.map((asset) => layerFromGeneratedAsset({
        asset, region: operation.region, rights: response.commercialRights, characterId: operation.characterId,
      })));
      if (signal.aborted) return;
      assertCurrentDocument();
      if (layers.length > 0) documentState.edit((previous) => ({
        ...previous, layers: insertGeneratedStageLayers(previous.layers, layers),
        activeLayerId: layers[0]?.id ?? previous.activeLayerId,
        activeStage: layers[0]?.stage ?? previous.activeStage,
      }));
    } else {
      const current = doc.characters.find((character) => character.characterId === operation.characterId);
      if (operation.body.mode === "feedback" && !current) throw new Error(bt("수정할 원본 캐릭터를 찾을 수 없어요.", "The original character is missing."));
      const merged = new Map((current?.assets ?? []).map((asset) => [asset.view + ":" + asset.modality, asset]));
      for (const asset of response.assets) {
        if (!asset.view || !asset.modality) throw new Error(bt("캐릭터 구도 또는 이미지 종류가 빠졌어요.", "Character view or image type is missing."));
        await assertGeneratedAssetDecodes(asset, signal);
        merged.set(asset.view + ":" + asset.modality, asset);
      }
      if (signal.aborted) return;
      assertCurrentDocument();
      const assets = [...merged.values()];
      const changed = !current || assets.some((asset) => !current.assets.some((old) => old.id === asset.id));
      if (changed) documentState.edit((previous) => {
        const entry = {
          characterId: operation.characterId, name: operation.body.characterName,
          brief: current?.brief ?? operation.body.conversationBrief,
          assets, commercialRights: response.commercialRights,
          feedbackRevision: (current?.feedbackRevision ?? 0) + (operation.body.mode === "feedback" ? 1 : 0),
        };
        return { ...previous, characters: current
          ? previous.characters.map((character) => character.characterId === entry.characterId ? entry : character)
          : [...previous.characters, entry], selectedCharacterId: entry.characterId };
      });
    }
  };
  const generation = useLayeredStageGeneration({ actorId, onResult: applyResult });
  const discardPendingGeneration = generation.discardPending;
  const documentChanged = previousDocumentIdentity.current !== documentIdentity;
  useLayoutEffect(() => {
    if (previousDocumentIdentity.current === documentIdentity) return;
    previousDocumentIdentity.current = documentIdentity;
    discardPendingGeneration();
  }, [documentIdentity, discardPendingGeneration]);
  const saving = !documentState.hydrating && !documentState.saved && !documentState.storageError && documentState.revision > 0;
  const processing = preparing || illustrationBusy || manuscriptBusy || documentState.retryingStorage || documentState.importing || (!documentChanged && generation.busy);
  const operationError = documentChanged ? null : localError ?? generation.error ?? (generation.result?.failures.map((failure) => failure.message).join(" ") || null);
  const storageError = documentState.storageError;
  // 다른 제작 탭에서도 실제 진행·실패를 알린다. 저장·생성 권위와 재시도는 기존 훅에 둔다.
  useLayoutEffect(() => {
    onActivityChange?.({ documentIdentity, saving, processing, storageError, operationError });
  }, [documentIdentity, saving, processing, storageError, operationError, onActivityChange]);
  const editorBusy = documentState.hydrating || documentState.retryingStorage || documentState.importing || recipesLoading || generation.busy || preparing;
  const locked = editorBusy || illustrationBusy || manuscriptBusy;
  const generationDisabledReason = !actorId ? bt("로그인하면 생성 서버를 사용할 수 있어요.", "Sign in to use image generation.")
    : generation.statusLoading ? bt("생성 서버 준비 상태를 확인 중이에요.", "Checking generation availability.")
      : generation.statusError ?? (!generation.status?.configured
        ? bt("생성 제공자가 준비되지 않았어요. 직접 그리기와 파일 작업은 사용할 수 있어요.", "The generation provider is not ready. Drawing and file editing remain available.")
        : !generation.status.references.configured
          ? bt("참고 이미지를 처리할 제공자가 준비되어야 원고와 캐릭터를 유지하며 생성할 수 있어요.", "A reference-image provider is required to preserve the artwork and character.")
          : null);

  const edit = (update: (previous: WorkbenchDocumentState) => WorkbenchDocumentState) => {
    if (locked) return;
    try { documentState.edit(update); setLocalError(null); }
    catch (cause) { setLocalError(cause instanceof Error ? cause.message : bt("편집을 적용하지 못했어요.", "Could not apply the edit.")); }
  };
  useEffect(() => () => { if (previewFrame.current !== null) cancelAnimationFrame(previewFrame.current); }, []);
  const clearStrokePreview = () => {
    if (previewFrame.current !== null) cancelAnimationFrame(previewFrame.current);
    previewFrame.current = null;
    const canvas = strokePreviewRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  };
  const previewStroke = () => {
    if (previewFrame.current !== null) return;
    previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = null;
      const canvas = strokePreviewRef.current;
      const context = canvas?.getContext("2d");
      const first = points.current[0];
      const active = gesture.current;
      if (!canvas || !context || !first || !active) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.save();
      context.scale(canvas.width / active.canvasWidth, canvas.height / active.canvasHeight);
      context.strokeStyle = active.tool === "eraser" ? "#777777" : active.colorHex;
      context.fillStyle = active.colorHex;
      context.globalAlpha = active.opacityPercent / 100;
      context.lineWidth = active.tool === "eraser" ? Math.min(active.brush.baseSizePx, 3) : active.brush.baseSizePx;
      context.lineCap = "round"; context.lineJoin = "round";
      if (active.tool === "eraser") context.setLineDash([5, 4]);
      context.beginPath(); context.moveTo(first.x, first.y);
      for (const point of points.current.slice(1)) context.lineTo(point.x, point.y);
      if (points.current.length === 1) context.lineTo(first.x + 0.01, first.y);
      context.stroke(); context.restore();
    });
  };

  const position = (event: { readonly clientX: number; readonly clientY: number }) => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    return {
      x: Math.min(doc.canvasWidth - 1, Math.max(0, (event.clientX - (bounds?.left ?? 0)) * doc.canvasWidth / Math.max(1, bounds?.width ?? 1))),
      y: Math.min(doc.canvasHeight - 1, Math.max(0, (event.clientY - (bounds?.top ?? 0)) * doc.canvasHeight / Math.max(1, bounds?.height ?? 1))),
    };
  };
  const pointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (locked || event.button !== 0 || gesture.current) return;
    if (tool !== "region-select" && (activeLayer?.kind !== "raster" || activeLayer.stage !== doc.activeStage || !isLayerVisible(activeLayer, doc.layers))) return;
    gesture.current = {
      pointerId: event.pointerId, tool, layer: activeLayer?.kind === "raster" ? activeLayer : undefined,
      documentId: documentIdentity, canvasWidth: doc.canvasWidth, canvasHeight: doc.canvasHeight,
      colorHex: selectedColorHex, opacityPercent: brushOpacityPct,
      brush: { baseSizePx: brushSizePx, stabilizationPercent: stabilizationPct,
        pressureAffectsThickness: pressureThickness, curveId: pressureCurveId },
    };
    const point = position(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    points.current = [];
    if (tool === "region-select") { dragStart.current = point; return; }
    points.current = [{ ...point, pressure: event.pointerType === "pen" ? event.pressure : 0.5, tMs: event.timeStamp }];
    previewStroke();
  };
  const pointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = gesture.current;
    if (locked || !active || event.pointerId !== active.pointerId) return;
    const point = position(event);
    const start = dragStart.current;
    if (active.tool === "region-select" && start) {
      setSelection(layeredStageDragRegion(start, point, active.canvasWidth, active.canvasHeight));
      return;
    }
    if (points.current.length === 0) return;
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent];
    for (const sample of samples) {
      if (points.current.length >= 10_000) break;
      points.current.push({ ...position(sample), pressure: event.pointerType === "pen" ? sample.pressure : 0.5, tMs: sample.timeStamp });
    }
    previewStroke();
  };
  const pointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = gesture.current;
    if (!active || event.pointerId !== active.pointerId) return;
    gesture.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    dragStart.current = null;
    clearStrokePreview();
    const raw = points.current;
    points.current = [];
    if (locked || raw.length === 0 || !active.layer || !documentState.isCurrentDocument(active.documentId)
      || doc.canvasWidth !== active.canvasWidth || doc.canvasHeight !== active.canvasHeight
      || doc.layers.find((layer) => layer.id === active.layer?.id) !== active.layer) return;
    const end = position(event);
    const stroke = processStabilizedInkStroke([...raw, { ...end, pressure: raw.at(-1)?.pressure ?? 0.5, tMs: event.timeStamp }], active.brush);
    edit((previous) => {
      if (previous.canvasWidth !== active.canvasWidth || previous.canvasHeight !== active.canvasHeight
        || previous.layers.find((layer) => layer.id === active.layer?.id) !== active.layer) return previous;
      return { ...previous, layers: previous.layers.map((layer) => layer.kind === "raster" && layer === active.layer
        ? paintStrokeOnLayer(expandLayerForStroke(layer, stroke, previous.canvasWidth, previous.canvasHeight), stroke,
          { tool: active.tool === "eraser" ? "eraser" : "ink-pen", colorHex: active.colorHex, opacityPercent: active.opacityPercent }) : layer) };
    });
  };
  const pointerCancel = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerId !== gesture.current?.pointerId) return;
    gesture.current = null;
    points.current = [];
    dragStart.current = null;
    clearStrokePreview();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const withPreparation = async (run: () => Promise<void>) => {
    if (locked || preparingRef.current) return;
    preparingRef.current = true;
    setPreparing(true);
    setLocalError(null);
    try { await run(); }
    catch (cause) { setLocalError(cause instanceof Error ? cause.message : bt("작업을 처리하지 못했어요.", "Could not complete the operation.")); }
    finally { preparingRef.current = false; setPreparing(false); }
  };
  const generateRegion = (mode: RegionGenerationMode) => {
    if (generationDisabledReason) return;
    void withPreparation(async () => {
      const references = [regionReference(doc, region)];
      for (const asset of (selectedCharacter?.assets.filter((image) => image.view === "front") ?? []).slice(0, 2)) {
        references.push(await assetReference(asset));
      }
      const mood = MOOD_LIGHTING_PALETTES.find((item) => item.id === moodId)?.labelKo ?? "";
      void generation.run({
        kind: "region", documentId: documentIdentity, canvasWidth: doc.canvasWidth, canvasHeight: doc.canvasHeight,
        region, characterId: doc.selectedCharacterId,
        body: {
          requestId: crypto.randomUUID(), projectId: doc.documentId,
          targetStages: mode === "lineart-and-coloring" ? ["lineart", "coloring"] : [mode],
          regionMask: region, characterId: doc.selectedCharacterId,
          sceneInstruction: sceneInstruction.trim() + "\n조명·분위기: " + mood,
          backgroundReferenceRef: null, storedQuality: doc.storedQuality, references,
        },
      });
    });
  };
  const generateCharacter = (submission: CharacterSheetSubmission) => withPreparation(async () => {
    if (generationDisabledReason) return;
    const references = [...submission.references];
    if (submission.mode === "feedback") {
      const original = doc.characters.find((character) => character.characterId === submission.characterId);
      const asset = original?.assets.find((image) => image.view === "front" && image.modality === "color") ?? original?.assets[0];
      if (!asset) throw new Error(bt("수정할 캐릭터의 원본 이미지가 없어요.", "The character has no reference image to update."));
      if (references.length > 3) throw new Error(bt("피드백은 기존 시트와 함께 추가 참고 이미지를 3장까지 사용해요.", "Feedback accepts up to three extra images alongside the existing sheet."));
      references.unshift(await assetReference(asset));
    }
    void generation.run({
      kind: "character", documentId: documentIdentity, canvasWidth: doc.canvasWidth, canvasHeight: doc.canvasHeight,
      characterId: submission.characterId ?? "character-" + crypto.randomUUID(),
      body: {
        requestId: crypto.randomUUID(), characterName: submission.name, conversationBrief: submission.brief,
        mode: submission.mode, references, ...(submission.views ? { selectedFeedbackViews: [...submission.views] } : {}),
      },
    });
  });

  const importFile = (file: File) => void withPreparation(async () => {
    if (/\.(psd|psb)$/iu.test(file.name)) {
      if (file.size > LAYERED_PSD_LIMITS.maxBytes) throw new Error(bt("PSD·PSB는 128MiB 이하 파일을 지원해요.", "PSD and PSB files must be at most 128 MiB."));
      const next = importLayeredPsdIntoWorkbench(doc, new Uint8Array(await file.arrayBuffer()), file.name);
      documentState.replace(next, documentState.revision);
      setSelection(clampRegion(selection, next.canvasWidth, next.canvasHeight));
    } else {
      const layer = await layerFromLocalImage(file, doc);
      documentState.edit((previous) => ({ ...previous, layers: insertGeneratedStageLayers(previous.layers, [layer]), activeLayerId: layer.id }));
    }
    setNotice(bt("원고를 불러왔어요. 폴더와 레이어의 순서·표시 상태를 유지해요.", "Artwork imported with layer and folder order and visibility preserved."));
  });
  const exportFile = async (format: "psd" | "psb" | "png") => {
    setLocalError(null);
    try {
      const name = (doc.title.trim().replace(/[^\w가-힣-]+/gu, "-") || "toonstudio-cut").slice(0, 120);
      if (format === "png") download(await exportWorkbenchPng(doc), name + ".png");
      else download(new Blob([new Uint8Array(exportWorkbenchToLayeredPsd(doc, format))],
        { type: "application/octet-stream" }), name + "." + format);
      setNotice(bt("원고 파일을 내보냈어요.", "The artwork file was exported."));
    } catch (cause) { setLocalError(cause instanceof Error ? cause.message : bt("파일을 내보내지 못했어요.", "Could not export the file.")); }
  };
  const exportRecipeSidecar = () => {
    setLocalError(null);
    try {
      const name = (doc.title.trim().replace(/[^\w가-힣-]+/gu, "-") || "toonstudio-cut").slice(0, 120);
      const json = serializeDocumentComfyRecipeSidecarJson({
        documentId: doc.documentId,
        documentTitle: doc.title,
        layers: doc.layers.map((l) => ({ id: l.id, name: l.name, ...(l.kind === "raster" ? { stage: l.stage } : {}) })),
        recipes: layerRecipes,
      });
      download(new Blob([json], { type: "application/json;charset=utf-8" }), `${name}.recipe-manifest.json`);
      setNotice(bt("사이드카 레시피 매니페스트(.recipe-manifest.json)를 내보냈어요.", "Exported sidecar provenance recipe manifest."));
    } catch (cause) { setLocalError(cause instanceof Error ? cause.message : bt("레시피 매니페스트를 내보내지 못했어요.", "Could not export recipe manifest.")); }
  };
  const importRecipeSidecar = (file: File) => void withPreparation(async () => {
    const guard = captureLayeredStageStorageGuard(() => {
      if (!documentState.isCurrentDocument(documentIdentity)) throw new Error("현재 원고가 바뀌어 레시피 가져오기를 중단했어요.");
    });
    const rawJson = await file.text();
    guard.assertCurrent();
    const imported = await importDocumentComfyRecipeSidecarJson({
      actorId,
      targetDocumentId: doc.documentId,
      targetLayers: doc.layers.map((l) => ({ id: l.id, name: l.name, ...(l.kind === "raster" ? { stage: l.stage } : {}) })),
      rawJson,
      assertCurrent: guard.assertCurrent,
      embeddedRecipes: layerRecipes,
    });
    guard.assertCurrent();
    restoreRecipes(imported.nextRecipes);
    setNotice(bt(`사이드카 레시피 ${imported.importedCount}건을 검증 후 복원했어요.`, `Restored ${imported.importedCount} sidecar recipe(s).`));
  });
  const selectStage = (stage: LayeredDrawingStage) => edit((previous) => ({
    ...previous, activeStage: stage,
    activeLayerId: previous.layers.find((layer) => layer.kind === "raster" && layer.stage === stage)?.id ?? previous.activeLayerId,
  }));
  const addBlankLayer = () => {
    const pixels = doc.layers.reduce((total, layer) => total + (layer.kind === "raster" ? layer.width * layer.height : 0), 0);
    if (pixels + doc.canvasWidth * doc.canvasHeight > MAX_WORKBENCH_LAYER_PIXELS) {
      setLocalError(bt("레이어 픽셀 한도를 넘었어요. 원고를 저장한 뒤 크기를 줄여 주세요.", "The layer pixel limit was exceeded. Save the artwork and reduce its size."));
      return;
    }
    const name = STAGE_METADATA[doc.activeStage].labelKo + " · " + bt("새 레이어", "New layer");
    try { assertWorkbenchLayeredExportFits(doc, [{ kind: "raster", name, width: doc.canvasWidth, height: doc.canvasHeight }]); }
    catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : bt("레이어 파일 크기 한도를 넘었어요.", "The layered file size limit was exceeded."));
      return;
    }
    const layer: WorkbenchRasterLayer = {
      kind: "raster", id: "manual-" + crypto.randomUUID(), parentId: null, name,
      stage: doc.activeStage, visible: true, opacity: 1, blendMode: STAGE_METADATA[doc.activeStage].defaultBlend,
      x: 0, y: 0, width: doc.canvasWidth, height: doc.canvasHeight,
      rgba: new Uint8Array(doc.canvasWidth * doc.canvasHeight * 4), characterId: null, commercialRights: null,
    };
    edit((previous) => ({ ...previous, layers: insertGeneratedStageLayers(previous.layers, [layer]), activeLayerId: layer.id }));
  };
  const sendActiveLayerToControlNet = () => {
    setLocalError(null);
    try {
      const { dataUrl, layerLabelKo } = activeLayerControlNetGuideDataUrl(doc, {
        balloonSafeZoneLayout,
      });
      const maskBadge = balloonSafeZoneShortBadgeKo(balloonSafeZoneLayout);
      const staged = stageStudioComfyLineartGuide({
        actorId,
        origin: "2d-layered-canvas",
        labelKo: `${doc.title.trim() || "웹툰 원고"} · ${layerLabelKo}`,
        suggestedFileName: "canvas_layer_guide.png",
        dataUrl,
        balloonSafeZoneLayout,
      });
      setNotice(
        bt(
          `"${layerLabelKo}"(${staged.width}×${staged.height}${maskBadge ? ` · ${maskBadge}` : ""}) 레이어를 파일 저장 없이 시나리오 워크벤치 ControlNet Lineart 가이드로 넘겼어요.`,
          `Sent layer "${layerLabelKo}" (${staged.width}×${staged.height}) directly to the Scenario Workbench ControlNet Lineart guide.`,
        ),
      );
    } catch (cause) {
      setLocalError(
        cause instanceof Error
          ? cause.message
          : bt("현재 레이어를 ControlNet 가이드로 변환하지 못했어요.", "Could not stage the current layer as a ControlNet guide."),
      );
    }
  };

  return (
    <section aria-labelledby={uid + "-heading"} data-layered-stage-workbench="true"
      className="min-w-0 [word-break:keep-all]">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={uid + "-heading"} className="sr-only">
            {bt("레이어 작화", "Layered artwork")}
          </h2>
          <p role="status" aria-label={bt("원고 저장 상태", "Document save status")} className="m-0 text-sm text-fg-2">
            {documentId === "local-layered-document" ? bt("기본 원고", "Default artwork") : bt("작품별 원고", "Project artwork")} · {documentState.hydrating ? bt("원고 불러오는 중", "Loading artwork")
              : documentState.storageError ? bt("자동 저장 확인 필요", "Autosave needs attention")
                : documentState.saved ? bt("자동 저장됨", "Saved automatically") : bt("저장 중", "Saving")}
          </p>
        </div>
        <input ref={fileInputRef} type="file" accept=".psd,.psb,image/png,image/jpeg,image/webp" hidden
          onChange={(event) => { const file = event.target.files?.[0]; if (file) importFile(file); event.currentTarget.value = ""; }} />
        <MoreMenu
          label={bt("원고 더보기", "Artwork more")}
          items={[
            { id: "local", label: bt("기기에서 작화", "On-device illustration"), icon: Brush, active: panel === "local", disabled: illustrationBusy, onSelect: () => setPanel(panel === "local" ? null : "local") },
            { id: "tools", label: bt("작화 도구 15종", "15 illustration tools"), icon: Wand2, active: panel === "tools", disabled: illustrationBusy, onSelect: () => setPanel(panel === "tools" ? null : "tools") },
            { id: "compare", label: bt("전후 비교", "Compare"), icon: SplitSquareHorizontal, active: compare, onSelect: () => setCompare((value) => !value) },
            { id: "import", label: bt("가져오기", "Import"), icon: FileUp, disabled: locked, onSelect: () => fileInputRef.current?.click() },
            { id: "files", label: bt("내보내기·원고 되살리기", "Export and restore"), icon: Download, active: filesOpen, onSelect: () => setFilesOpen((value) => !value) },
          ]}
        />
      </header>
      <LayeredStageIllustrationPanels actorId={actorId} sessionRevision={sessionRevision} session={documentState}
        panel={panel} region={region} generation={generation} handoffId={handoffId} editorBusy={editorBusy}
        illustrationBusy={illustrationBusy} onIllustrationBusy={setIllustrationBusy}
        manuscriptBusy={manuscriptBusy} onManuscriptBusy={setManuscriptBusy} />
      {/* 내보내기와 되살리기는 메뉴에서 펼친다. 접어 두어도 진행 중 작업과 알림은 살아 있다. */}
      <div hidden={!filesOpen && !incomingPsd} data-layered-files="true" className="mt-3 space-y-3 border-y border-line py-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} disabled={documentState.hydrating} onClick={() => void exportFile("psd")}>{bt("레이어 PSD", "Layered PSD")}</button>
              <button type="button" className={BUTTON} disabled={documentState.hydrating} onClick={() => void exportFile("psb")}>{bt("PSB 저장", "Save PSB")}</button>
              <button type="button" className={BUTTON} disabled={documentState.hydrating} onClick={() => void exportFile("png")}>{bt("PNG 저장", "Save PNG")}</button>
              <button type="button" data-testid="layered-export-recipe-sidecar-btn" className={BUTTON} disabled={documentState.hydrating} onClick={exportRecipeSidecar}>{bt("사이드카 레시피 내보내기", "Export recipe sidecar")}</button>
              <input ref={sidecarInputRef} data-testid="layered-import-recipe-sidecar-input" type="file" accept=".json,application/json" hidden onChange={(event) => { const f = event.target.files?.[0]; if (f) importRecipeSidecar(f); event.currentTarget.value = ""; }} />
              <button type="button" data-testid="layered-import-recipe-sidecar-btn" className={BUTTON} disabled={locked} onClick={() => sidecarInputRef.current?.click()}>{bt("사이드카 레시피 복원", "Restore recipe sidecar")}</button>
              <LayeredStageCollabAndGuideControls key={JSON.stringify([actorId, sessionRevision, documentIdentity])}
                actorId={actorId} documentIdentity={documentIdentity}
                doc={doc}
                moodId={moodId}
                selectedColorHex={selectedColorHex}
                balloonSafeZoneLayout={balloonSafeZoneLayout}
                layerRecipes={layerRecipes}
                locked={locked}
                hydrating={documentState.hydrating}
                buttonClass={BUTTON}
                onDownloadBlob={download}
                onRestoreRecipes={restoreRecipes}
                onSelectColorHex={setSelectedColorHex}
                onNotice={(msg) => { setLocalError(null); setNotice(msg); }}
                onError={(msg) => setLocalError(msg)}
              />
            </div>
          <LayeredStageControlNetGuideActions layout={balloonSafeZoneLayout} disabled={documentState.hydrating}
            buttonClass={BUTTON} onChangeLayout={setBalloonSafeZoneLayout} onSend={sendActiveLayerToControlNet} />
      <LayeredStageDocumentTransferControls actorId={actorId} documentState={documentState} locked={locked}
        buttonClass={BUTTON} layerRecipes={layerRecipes} onRestoreRecipes={restoreRecipes}
        incomingPsd={incomingPsd} onDismissPsd={onDismissPsd} onDownloadBlob={download} />
      </div>
      {documentState.storageError ? <div role="alert" className="mt-3 rounded-xl border border-bad/40 p-3 text-xs text-fg">
        <p>{documentState.storageError}</p>
        <button type="button" className={cn(BUTTON, "mt-2")} disabled={locked || !documentState.canRetryLoad} onClick={documentState.retryStorage}>{bt("저장소 다시 확인", "Check storage again")}</button>
      </div> : null}
      <LayeredStageIncomingContiBanner
        packet={incomingConti}
        locked={locked}
        onDismiss={() => {
          clearStagedContiForLayeredStage(actorId, documentId);
          setIncomingConti(null);
        }}
        onApply={(packet: StudioContiToLayeredStagePacket, targetStage: ContiRoundtripTargetStage) =>
          void withPreparation(async () => {
            const layer = await layerFromRoundtripDataUrl({
              dataUrl: packet.dataUrl,
              mime: packet.mime,
              layerName: `${roundtripStageLabelKo(targetStage)} · ${packet.labelKo}`,
              targetStage,
              state: doc,
            });
            const usedPixels = doc.layers.reduce(
              (sum, item) => sum + (item.kind === "raster" ? item.width * item.height : 0),
              0,
            );
            if (usedPixels + layer.width * layer.height > MAX_WORKBENCH_LAYER_PIXELS) {
              throw new Error(bt("레이어 픽셀 한도를 넘었어요. 원고를 저장한 뒤 크기를 줄여 주세요.", "The layer pixel limit was exceeded."));
            }
            assertWorkbenchLayeredExportFits(doc, [
              { kind: "raster", name: layer.name, width: layer.width, height: layer.height },
            ]);
            const nextRecipes = packet.recipeSnapshot
              ? mergeLayerComfyRecipeMapsWithoutLoss(layerRecipes, { [layer.id]: packet.recipeSnapshot }) : layerRecipes;
            documentState.edit((previous) => ({ ...previous, activeStage: targetStage, activeLayerId: layer.id,
              layers: insertGeneratedStageLayers(previous.layers, [layer]), layerRecipes: nextRecipes }));
            if (packet.recipeSnapshot) {
              const guard = captureLayeredStageStorageGuard(() => {
                if (!documentState.isCurrentDocument(documentIdentity)) throw new Error("현재 원고가 바뀌어 레시피 저장을 중단했어요.");
              });
              const recipes = await saveLayerComfyRecipe(actorId, doc.documentId, layer.id, packet.recipeSnapshot, guard, layerRecipes);
              guard.assertCurrent();
              restoreRecipes(recipes);
            }
            clearStagedContiForLayeredStage(actorId, documentId);
            setIncomingConti(null);
            setNotice(bt(`역전송된 콘티를 ${roundtripStageLabelKo(targetStage)} 레이어로 삽입했어요. 펜선 수정과 실행 취소·PSD 저장이 모두 그대로 동작해요.`, `Inserted the roundtrip conti into ${targetStage}.`));
          })
        }
      />
      {activeLayer && layerRecipes[activeLayer.id] ? (
        <LayeredStageComfyRecipeCard
          layerName={activeLayer.name}
          recipe={layerRecipes[activeLayer.id]!}
          locked={documentState.hydrating}
          onRestoreToRuntime={(recipe) => {
            publishComfyRecipeRestoreRequest(recipe, actorId);
            setNotice(bt(`"${activeLayer.name}" 레이어의 ComfyUI 레시피(${recipe.templateId} · 시드 #${recipe.seed})를 시나리오 런타임으로 복원 요청했어요.`, `Restored ComfyUI recipe (#${recipe.seed}) to Scenario Runtime.`));
          }}
          onDownloadManifest={(recipe) => {
            const json = serializeLayerComfyRecipeManifestJson({ documentId: doc.documentId, documentTitle: doc.title, layerId: activeLayer.id, layerName: activeLayer.name, recipe });
            download(new Blob([json], { type: "application/json;charset=utf-8" }), `comfy-recipe-${activeLayer.id.slice(0, 24)}.json`);
            setNotice(bt("선택 레이어의 ComfyUI 레시피 매니페스트(.json)를 저장했어요.", "Saved ComfyUI provenance manifest JSON."));
          }}
        />
      ) : null}
      <div className="mt-2 flex items-center gap-1">
        <div role="tablist" aria-label={bt("4단계 작화 공정", "Four drawing stages")} className="grid min-w-0 flex-1 grid-cols-4 gap-1 sm:max-w-md">
          {LAYERED_DRAWING_STAGES.map((stage, index) => {
            const Icon = STAGE_ICONS[index] ?? Brush;
            return <button key={stage} type="button" role="tab" id={uid + "-tab-" + stage}
            aria-selected={doc.activeStage === stage} aria-controls={uid + "-canvas-panel"} tabIndex={doc.activeStage === stage ? 0 : -1}
            disabled={locked} onClick={() => selectStage(stage)} onKeyDown={(event) => {
              const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              const target = event.key === "Home" ? 0 : event.key === "End" ? 3 : offset ? (index + offset + 4) % 4 : -1;
              const next = LAYERED_DRAWING_STAGES[target];
              if (!next) return;
              event.preventDefault(); selectStage(next);
              document.getElementById(uid + "-tab-" + next)?.focus();
            }} className={cn("flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 border-b-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-55",
              doc.activeStage === stage ? "border-accent text-fg" : "border-transparent text-fg-2 hover:text-fg")}>
            <Icon size={20} aria-hidden="true" />
            {bt(STAGE_METADATA[stage].labelKo, STAGE_METADATA[stage].labelEn)}
          </button>; })}
        </div>
        <button type="button" className={ICON_BUTTON} disabled={locked} onClick={addBlankLayer} aria-label={bt("새 레이어", "New layer")}><Plus size={20} aria-hidden="true" /></button>
        <button type="button" className={ICON_BUTTON} disabled={locked || !documentState.canUndo} onClick={documentState.undo} aria-label={bt("실행 취소", "Undo")}><RotateCcw size={20} aria-hidden="true" /></button>
      </div>
      {localError || generation.error ? <p role="alert" className="mt-3 rounded-xl border border-bad/40 p-3 text-xs text-fg">{localError ?? generation.error}</p> : null}
      <div className="mt-4 grid gap-4 xl:grid-cols-[240px_minmax(0,1fr)_310px]">
        <fieldset disabled={locked} className="min-w-0">
          <legend className="sr-only">{bt("브러시 설정", "Brush settings")}</legend>
          <LayeredStageBrushInspector uid={uid} tool={tool} brushSizePx={brushSizePx} brushOpacityPct={brushOpacityPct}
            stabilizationPct={stabilizationPct} pressureThickness={pressureThickness} pressureCurveId={pressureCurveId}
            selectedColorHex={selectedColorHex} onToolChange={setTool} onBrushSizeChange={setBrushSizePx}
            onBrushOpacityChange={setBrushOpacityPct} onStabilizationChange={setStabilizationPct}
            onPressureThicknessChange={setPressureThickness} onPressureCurveChange={setPressureCurveId} onColorChange={setSelectedColorHex} />
        </fieldset>
        <div id={uid + "-canvas-panel"} role="tabpanel" aria-labelledby={uid + "-tab-" + doc.activeStage}
          className="order-first flex min-w-0 flex-col items-center justify-start gap-3 xl:order-none">
          <div className="relative w-full overflow-hidden rounded-xl border border-line bg-white"
            style={{ aspectRatio: doc.canvasWidth + "/" + doc.canvasHeight, maxWidth: Math.min(640, 520 * doc.canvasWidth / doc.canvasHeight) }}>
            <LayeredStageArtworkCanvas document={doc} canvasRef={canvasRef}
              label={bt("4단계 웹툰 레이어 작화 캔버스", "Layered drawing canvas")}
              compare={compare} compareSplit={compareSplit} selection={selection} onError={setLocalError}
              onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
              onPointerCancel={pointerCancel} onLostPointerCapture={pointerCancel} />
            <canvas ref={strokePreviewRef} aria-hidden="true" data-layered-stroke-preview="true"
              width={Math.max(1, Math.round(doc.canvasWidth * Math.min(1, 1024 / Math.max(doc.canvasWidth, doc.canvasHeight))))}
              height={Math.max(1, Math.round(doc.canvasHeight * Math.min(1, 1024 / Math.max(doc.canvasWidth, doc.canvasHeight))))}
              className="pointer-events-none absolute inset-0 size-full" />
          </div>
          {compare ? <label className="flex w-full items-center gap-3 text-xs text-fg-2">
            <span>{bt("스케치 전후 비교 분할", "Sketch comparison split")}</span>
            <input type="range" min={0} max={100} value={compareSplit} onChange={(event) => setCompareSplit(Number(event.target.value))}
              className="min-h-11 min-w-0 flex-1 accent-accent" /><span>{compareSplit}%</span>
          </label> : <p className="text-xs text-fg-2">{bt("현재 레이어", "Current layer")}: {activeLayer?.name} · {region.width}×{region.height}px</p>}
        </div>
        <LayeredStageLayerDock layers={doc.layers} activeLayerId={doc.activeLayerId} sceneInstruction={sceneInstruction}
          descriptionSource={actorId && documentId === layeredProjectDocumentId(projectId) ? { ownerId: actorId, projectId: projectId ?? "local", documentIdentity,
            isCurrent: () => getAuthUserId() === actorId && getAuthSessionRevision() === sessionRevision && documentState.isCurrentDocument(documentIdentity) } : undefined}
          moodId={moodId} locked={locked} generationDisabledReason={generationDisabledReason}
          onSceneInstructionChange={(text) => setSceneDraft({ identity: documentIdentity, text })} onMoodChange={setMoodId} onGenerateRegion={generateRegion}
          onSelectLayer={(layerId, stage) => edit((previous) => ({ ...previous, activeLayerId: layerId, activeStage: stage }))}
          onToggleVisibility={(layerId) => edit((previous) => ({ ...previous, layers: previous.layers.map((layer) => layer.id === layerId ? { ...layer, visible: !layer.visible } : layer) }))}
          onMoveLayer={(index, delta) => edit((previous) => ({ ...previous, layers: moveWorkbenchLayer(previous.layers, index, delta) }))}
          onChangeLayerOpacity={(layerId, opacity) => edit((previous) => ({ ...previous, layers: previous.layers.map((layer) => layer.id === layerId ? { ...layer, opacity } : layer) }))} />
      </div>
      <div className="mt-4 space-y-2 text-xs leading-5 text-fg-2" aria-live="polite">
        {generation.busy || preparing ? <p role="status">{bt("요청을 처리 중이에요. 완료된 이미지만 원고에 반영해요.", "Processing. Only delivered images will be applied.")}</p> : null}
        {generation.busy ? <button type="button" className={BUTTON} onClick={generation.cancel}>{bt("생성 요청 중단", "Stop generation request")}</button> : null}
        {generation.result ? <>
          <p role="status">{bt("서버 확인 결과", "Server result")}: {generation.result.status === "complete" ? bt("완료", "Complete") : generation.result.status === "partial" ? bt("일부 전달", "Partially delivered") : generation.result.status === "processing" ? bt("처리 중", "Processing") : bt("실패", "Failed")} · {bt("전달", "Delivered")} {generation.result.assets.length}
            {bt("장", " images")} · {generation.result.settlement.committedCredits}{bt("크레딧 정산", " credits charged")}</p>
          {generation.result.assets.length > 0 ? <div className="flex flex-wrap gap-2">
            {generation.result.assets.map((asset, index) => <button key={asset.id} type="button" className={BUTTON}
              onClick={() => { try { download(generatedAssetBlob(asset), "generated-" + (index + 1) + (asset.contentType === "image/jpeg" ? ".jpg" : asset.contentType === "image/webp" ? ".webp" : ".png")); }
                catch (cause) { setLocalError(cause instanceof Error ? cause.message : bt("원본 이미지를 저장하지 못했어요.", "Could not save the original image.")); } }}>
              {bt("전달 이미지 저장", "Save delivered image")} {index + 1}</button>)}
          </div> : null}
          {generation.result.failures.map((failure, index) => <p key={failure.code + index} role="alert">{failure.message}</p>)}
        </> : null}
        {generation.canRetry ? <button type="button" className={BUTTON} disabled={locked} onClick={generation.retry}>{generation.canRetryApplication ? bt("전달 결과 원고 적용 재시도", "Apply the delivered result again") : bt("같은 요청 확인·재시도", "Check or retry the same request")}</button> : null}
        {generation.statusError ? <button type="button" className={BUTTON} disabled={locked} onClick={generation.refreshStatus}>{bt("생성 서버 다시 확인", "Check the generation server")}</button> : null}
        {notice ? <p role="status">{notice}</p> : null}
      </div>
      <div className="mt-4"><LayeredStageCharacterSheetPanel characters={doc.characters} selectedCharacterId={doc.selectedCharacterId}
        locked={locked} generationDisabledReason={generationDisabledReason}
        onSelectCharacter={(characterId) => edit((previous) => ({ ...previous, selectedCharacterId: characterId }))}
        onGenerate={generateCharacter}
        onSendFaceSheetToComfy={(character: RegisteredCharacterSheetEntry) => {
          setLocalError(null);
          try {
            const asset = character.assets.find((a) => a.view === "front" && a.modality === "color")
              ?? character.assets.find((a) => a.view === "front")
              ?? character.assets[0];
            if (!asset) throw new Error(bt("전송할 캐릭터 시트 이미지가 없어요.", "No character sheet image is available."));
            const staged = stageStudioComfyFaceSheet({
              actorId,
              characterName: character.name,
              view: asset.view ?? "front",
              modality: asset.modality ?? "color",
              dataUrl: `data:${asset.contentType};base64,${asset.base64}`,
            });
            setNotice(bt(resolveJosa(`"${staged.labelKo}"(${staged.width}×${staged.height})을(를) 시나리오 워크벤치 IPAdapter FaceID 기준으로 넘겼어요.`), `Sent "${staged.labelKo}" to IPAdapter FaceID.`));
          } catch (cause) {
            setLocalError(cause instanceof Error ? cause.message : bt("캐릭터 시트를 전송하지 못했어요.", "Could not send character sheet."));
          }
        }}
        onSendLayerAndCharacterHybrid={(character: RegisteredCharacterSheetEntry) => {
          setLocalError(null);
          try {
            const asset = character.assets.find((a) => a.view === "front" && a.modality === "color")
              ?? character.assets.find((a) => a.view === "front")
              ?? character.assets[0];
            if (!asset) throw new Error(bt("전송할 캐릭터 시트 이미지가 없어요.", "No character sheet image is available."));
            const { dataUrl, layerLabelKo } = activeLayerControlNetGuideDataUrl(doc, { balloonSafeZoneLayout });
            stageStudioComfyLineartGuide({
              actorId,
              origin: "2d-layered-canvas",
              labelKo: `${doc.title.trim() || "웹툰 원고"} · ${layerLabelKo}`,
              suggestedFileName: "canvas_layer_guide.png",
              dataUrl,
              balloonSafeZoneLayout,
            });
            const face = stageStudioComfyFaceSheet({
              actorId,
              characterName: character.name,
              view: asset.view ?? "front",
              modality: asset.modality ?? "color",
              dataUrl: `data:${asset.contentType};base64,${asset.base64}`,
            });
            setNotice(bt(resolveJosa(`"${layerLabelKo}" 선화 레이어와 "${face.labelKo}"을(를) 선화·얼굴 복합(Hybrid) 브리지로 동시 전송했어요.`), `Sent layer "${layerLabelKo}" and "${face.labelKo}" for Hybrid lock.`));
          } catch (cause) {
            setLocalError(cause instanceof Error ? cause.message : bt("복합 브리지 전송에 실패했어요.", "Hybrid bridge handoff failed."));
          }
        }} /></div>
      <StudioDetailSection title={bt("파일·생성 안내", "File and generation details")} icon={<Info size={16} />} className="mt-4">
        <p className="text-xs leading-5 text-fg-2">{bt(
          "PSD·PSB 지원: 8비트 RGB 래스터·폴더. 색상 프로필·마스크·효과·텍스트·스마트 객체가 포함된 파일은 원본 앱에서 호환 사본을 준비해 주세요.",
          "PSD/PSB support: 8-bit RGB raster layers and folders. Prepare a compatible copy in the original app for files with color profiles, masks, effects, text or smart objects.")}</p>
        <p className="text-xs leading-5 text-fg-2">{generation.status
          ? bt("서버 계정 플랜", "Server account plan") + ": " + generation.status.account.planId
            + " · " + bt("무료 이미지 풀 · 이미지당 0크레딧", "Free image pool · 0 credits per image")
          : bt("그리기·PSD 작업은 이 기기에 저장돼요. AI 생성에는 로그인이 필요해요.", "Drawing and PSD work stay on this device. AI generation requires sign-in.")}</p>
        <p className="text-xs leading-5 text-fg-2">{generation.status?.commercialRights.rightsNoticeKo
          ?? bt("상업 이용 권한은 원고와 생성 제공자의 약관을 따르며 여기서 임의로 부여하지 않아요.", "Commercial rights depend on the artwork and provider terms; this workbench does not grant them.")}</p>
      </StudioDetailSection>
    </section>
  );
}
