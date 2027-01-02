import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { BubbleEl, El, FrameEl } from "../studio-element-model";
import {
  applyEmotionGeometryToBubble, applyGlobalFrameCutBorder, buildDrawingAssistConfigSnapshot,
  buildJoinedBubbleSfxTextElement, buildPaperSandwichLayers, generateQuickEffectOverlayLayer,
  getPaperLayerDrawGuardMessage, harmonizeForegroundToBackgroundLighting,
  mergeSpeechBubblesToConnectedElement, removeAllDialogueBubbles, resolveSelectionContextQuickActions,
  splitConnectedSpeechBubble, syncCanvasBubbleEditsBackToScript,
  type BubbleEmotionId, type DrawingAssistQuickPresetId, type PaperSubstratePresetId, type QuickEffectOverlayId,
} from "./cut-editor-paper-bubble-context-engine";
import {
  applyHandCurlPreset, convertMannequinPreviewToWebtoonLayers, createMannequinCamera,
  createMannequinLight, createMannequinRig, generateRegionBoundCutLayer, paste3dCompositionAcrossCuts,
  refineLiveSketchToCleanLineart, renderMannequinCutCameraPreview, snapMannequinRigToGround,
  syncWorkCameraAndCutComposition, transferTemplatePosePreservingAppearance, updateMannequinHairStyle,
  type MannequinBodyPresetId, type MannequinCameraAnglePreset, type MannequinHandPresetId,
  type MannequinJointAngles, type MannequinJointId, type MannequinLensId, type MannequinLightType, type MannequinTo2dSliders,
} from "./cut-inline-mannequin-3d-studio-engine";
import {
  applyCustomArtStylePreservingComposition, colorizeMultiCharacterWithPins, deleteCustomArtStylePreset,
  learnCustomArtStyleFromReferences, loadCustomArtStylePresets, propagateStyleOrCharacterSwapAcrossElements,
  saveCustomArtStylePreset, type CharacterColorPin, type CustomArtStylePreset, type MultiColorOutputMode,
} from "./cut-multicolor-pin-and-style-preset-engine";
import {
  buildCollaborationQrInviteSvg, composeTwoByTwoCutSheetRgba, exportDualModeCutPsd,
  extractPromoCleanPlateAndScript, fitDramaTimelineToVoiceAndLipsync, formatTextStoryboardTxt,
  PAGE_FORMAT_PRESETS, stitchVerticalWebtoonStripRgba, type DualModeCutPsdMode, type PageFormatPresetId,
} from "./cut-multiformat-export-and-drama-bridge";
import { triggerBinaryDownload } from "./cut-production-browser-io";
import { encodeRgbaToPngDataUrl, planCutProductionKonvaCommit } from "./cut-production-psd-and-canvas-plan";
import { CUT_MAX_DIMENSION_PX, DEFAULT_CUT_CHARACTER_PALETTE, type CutCharacterPalette } from "./cut-production-types";
import {
  analyzeEpisodeScrollRetentionAndHook, analyzeHandDrawnRoughStoryboardRgba,
  applyScrollRetentionRhythmAutofix, exportSeriesBibleAndProvenanceBundle,
  extractMannequinPoseAndHandFromImageRgba, importSeriesBibleBundle,
  type RoughStoryboardAnalysisResult,
} from "./cut-rough-pose-and-scroll-coach-engine";
import {
  analyzeScriptToStoryboardCuts, composeScriptDraftFromTags, extractConsistencyAssetSlots,
  MAX_CONSISTENCY_ARCHIVE_BYTES, parseConsistencyAssetsArchive, serializeConsistencyAssetsArchive,
  generatePairedCharacterSheetTenPack, importCrossProjectConsistencySlots, mapScriptVerbatimToCuts,
  planEmptyCutBatchQueue, recommendEmptyOrBridgeCutScenes, removeOrClearConsistencySlot,
  rewriteScriptDraftWithDirection, type ConsistencyAssetSlot, type ScriptWorkbenchFormatId,
} from "./cut-script-consistency-workbench-engine";

import type { StudioCutProductionModel, useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const WORK_W = 192;
const WORK_H = 256;
const clampCutDim = (n: number): number => Math.max(1, Math.min(CUT_MAX_DIMENSION_PX, Math.round(Number.isFinite(n) ? n : WORK_W)));
const DEFAULT_PINS: readonly CharacterColorPin[] = [
  { slot: "A", xRatio: 0.34, yRatio: 0.44, colorHex: "#3E5D82", secondaryHex: "#F6D8C6", labelKo: "주인공 A" },
  { slot: "B", xRatio: 0.68, yRatio: 0.48, colorHex: "#8C4A5E", secondaryHex: "#F2D4C0", labelKo: "상대역 B" },
];
const DEFAULT_SLIDERS: MannequinTo2dSliders = {
  lineStrength: 0.8, poseStrength: 0.85, styleWeight: 0.72, variationStrength: 0.28,
  faceClarity: 0.78, preservePreGenColor: true, paperlessTransparentLineart: true,
};
let stampCounter = 0;
const nextStamp = () => `${Date.now().toString(36)}-${(stampCounter += 1).toString(36)}`;

const DEFAULT_COLLAB_SHARE_URL = "https://www.toonstudio.cloud/studio";

function resolveSafeCollaborationShareUrl(): string {
  if (typeof location === "undefined") return DEFAULT_COLLAB_SHARE_URL;
  try {
    const parsed = new URL(location.href);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return DEFAULT_COLLAB_SHARE_URL;
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return DEFAULT_COLLAB_SHARE_URL;
  }
}

export function useStudioCutAllInOneStudioActions(
  model: StudioCutProductionModel,
  pipe: ReturnType<typeof useStudioCutProductionPipeline>,
) {
  const [format, setFormat] = useState<ScriptWorkbenchFormatId>("webtoon-scroll");
  const [genreKo, setGenreKo] = useState("현대 로맨스판타지");
  const [moodKo, setMoodKo] = useState("긴장감 있는 대치");
  const [logline, setLogline] = useState("비 오는 옥상에서 잃어버린 서약서를 두고 두 인물이 맞선다.");
  const [rewriteDirection, setRewriteDirection] = useState("주인공을 더 냉소적으로");
  const [scriptText, setScriptText] = useState("[컷 1] 비 오는 옥상, 서연이 우산을 내려놓는다.\n서연: 여기까지 온 이유가 뭐야?\n[컷 2] 민재가 젖은 서약서를 들어 보인다.\n민재: 진실은 네 손에 있었어.");
  const [followUpQuestions, setFollowUpQuestions] = useState<readonly string[]>([]);
  const [cuts, setCuts] = useState(() => analyzeScriptToStoryboardCuts({ text: "[컷 1] 비 오는 옥상, 서연이 우산을 내려놓는다.\n서연: 여기까지 온 이유가 뭐야?\n[컷 2] 민재가 젖은 서약서를 들어 보인다.\n민재: 진실은 네 손에 있었어.", inputMode: "script", format: "webtoon-scroll" }));
  const [slots, setSlots] = useState<ConsistencyAssetSlot[]>(() => extractConsistencyAssetSlots(cuts));
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const assetImportSeq = useRef(0);
  const [tenPackPreviewUrl, setTenPackPreviewUrl] = useState<string | null>(null);
  const [multiOutputMode, setMultiOutputMode] = useState<MultiColorOutputMode>("base-shadow-highlight");
  const [stylePresets, setStylePresets] = useState<readonly CustomArtStylePreset[]>([]);
  const [styleDbError, setStyleDbError] = useState<string | null>(null);
  const [styleLabel, setStyleLabel] = useState("내 연재 기본 화풍");
  const styleLoadedRef = useRef(false);
  const mountedRef = useRef(true);
  const styleOpSeqRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const [bodyPreset, setBodyPreset] = useState<MannequinBodyPresetId>("standard-webtoon");
  const [rig, setRig] = useState(() => snapMannequinRigToGround(createMannequinRig({ presetId: "standard-webtoon" })));
  const [lensId, setLensId] = useState<MannequinLensId>("standard");
  const [cameraAngle, setCameraAngle] = useState<MannequinCameraAnglePreset>("eye");
  const [lightType, setLightType] = useState<MannequinLightType>("directional");
  const [handPreset, setHandPreset] = useState<MannequinHandPresetId>("open");
  const [sliders, setSliders] = useState<MannequinTo2dSliders>(DEFAULT_SLIDERS);
  const [roughReport, setRoughReport] = useState<RoughStoryboardAnalysisResult | null>(null);
  const [paperPreset, setPaperPreset] = useState<PaperSubstratePresetId>("hanji");
  const [assistIds, setAssistIds] = useState<readonly DrawingAssistQuickPresetId[]>(["ruler-30cm", "stabilizer-35"]);
  const [effectKind, setEffectKind] = useState<QuickEffectOverlayId>("focus-lines");
  const [bubbleEmotion, setBubbleEmotion] = useState<BubbleEmotionId>("action");
  const [cutBorderEnabled, setCutBorderEnabled] = useState(true);
  const [cutBorderWidth, setCutBorderWidth] = useState(3);
  const [pageFormatPreset, setPageFormatPreset] = useState<PageFormatPresetId>("naver-webtoon");
  const [psdMode, setPsdMode] = useState<DualModeCutPsdMode>("scene-folder-separated");
  const [includePaperBg, setIncludePaperBg] = useState(false);
  const [qrInvitePreviewUrl, setQrInvitePreviewUrl] = useState<string | null>(null);
  const [qrShareUrl, setQrShareUrl] = useState("");

  const activePalette: CutCharacterPalette = useMemo(() => (pipe.lockedDna ? {
    ...DEFAULT_CUT_CHARACTER_PALETTE,
    primaryOutfit: pipe.lockedDna.paletteHexes[0] ?? DEFAULT_CUT_CHARACTER_PALETTE.primaryOutfit,
    secondaryOutfit: pipe.lockedDna.paletteHexes[1] ?? DEFAULT_CUT_CHARACTER_PALETTE.secondaryOutfit,
    inkColor: pipe.lockedDna.styleDna.lineColorHex || DEFAULT_CUT_CHARACTER_PALETTE.inkColor,
  } : DEFAULT_CUT_CHARACTER_PALETTE), [pipe.lockedDna]);

  const camera = useMemo(() => createMannequinCamera({ lensId, anglePreset: cameraAngle }), [cameraAngle, lensId]);
  const light = useMemo(() => createMannequinLight({ type: lightType }), [lightType]);
  const mannequinPreview = useMemo(
    () => (pipe.activeTab === "mannequin" ? renderMannequinCutCameraPreview(rig, camera, light, WORK_W, WORK_H) : null),
    [camera, light, pipe.activeTab, rig],
  );
  const mannequinPreviewUrl = useMemo(
    () => (mannequinPreview ? encodeRgbaToPngDataUrl(mannequinPreview.rgba) : ""),
    [mannequinPreview],
  );
  const getMannequinPreview = () => mannequinPreview ?? renderMannequinCutCameraPreview(rig, camera, light, WORK_W, WORK_H);
  const bridgeProposals = useMemo(() => recommendEmptyOrBridgeCutScenes({ prevSummaryKo: cuts[0]?.actionSummaryKo, nextSummaryKo: cuts[cuts.length - 1]?.actionSummaryKo, format }), [cuts, format]);
  const selectedElements = useMemo<readonly El[]>(() => (model.selected ? [model.selected] : []), [model.selected]);
  const selectionContext = useMemo(() => resolveSelectionContextQuickActions(selectedElements), [selectedElements]);
  const paperGuardMessage = useMemo(() => getPaperLayerDrawGuardMessage(model.selected), [model.selected]);
  const assistSnapshot = useMemo(() => buildDrawingAssistConfigSnapshot(assistIds), [assistIds]);
  const scrollReport = useMemo(() => analyzeEpisodeScrollRetentionAndHook(model.elements, model.canvasW), [model.canvasW, model.elements]);
  const queuePlan = useMemo(() => planEmptyCutBatchQueue({ frames: model.elements.filter((e): e is FrameEl => e.type === "frame" && !e.hidden), elements: model.elements, slots }), [model.elements, slots]);

  const refreshStylePresets = useCallback(async () => {
    const seq = ++styleOpSeqRef.current;
    try {
      const loaded = await loadCustomArtStylePresets();
      if (!mountedRef.current || seq !== styleOpSeqRef.current) return;
      setStylePresets(loaded);
      setStyleDbError(null);
    } catch (error) {
      if (!mountedRef.current || seq !== styleOpSeqRef.current) return;
      styleLoadedRef.current = false;
      setStyleDbError(error instanceof Error ? error.message : "SQLite 화풍 보관함을 불러오지 못했어요.");
    }
  }, []);

  useEffect(() => {
    if (pipe.activeTab !== "script" || styleLoadedRef.current) return;
    styleLoadedRef.current = true;
    void refreshStylePresets();
  }, [pipe.activeTab, refreshStylePresets]);

  const commitChecked = (nextElements: readonly El[], okMessage: string): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 반영을 중단했어요."); return false; }
    pipe.setErrorMessage(null);
    model.commit([...nextElements]);
    pipe.setStatusMessage(okMessage);
    return true;
  };

  const generateTagDraft = () => {
    const draft = composeScriptDraftFromTags({ format, genreKo, moodKo, targetAudienceKo: "20대 웹툰", lengthPreset: "medium", logline });
    setScriptText(draft.draftText);
    setFollowUpQuestions(draft.followUpQuestions);
    const parsed = analyzeScriptToStoryboardCuts({ text: draft.draftText, inputMode: "script", format });
    setCuts(parsed);
    setSlots((prev) => extractConsistencyAssetSlots(parsed, prev));
    pipe.setStatusMessage(draft.summaryKo);
  };

  const applyRewriteDirection = () => {
    const res = rewriteScriptDraftWithDirection(scriptText, rewriteDirection);
    setScriptText(res.draftText);
    const parsed = analyzeScriptToStoryboardCuts({ text: res.draftText, inputMode: "script", format });
    setCuts(parsed);
    setSlots((prev) => extractConsistencyAssetSlots(parsed, prev));
    pipe.setStatusMessage(res.summaryKo);
  };

  const runScriptAnalysis = (verbatim: boolean) => {
    const parsed = verbatim ? mapScriptVerbatimToCuts(scriptText, format) : analyzeScriptToStoryboardCuts({ text: scriptText, inputMode: "script", format });
    setCuts(parsed);
    setSlots((prev) => extractConsistencyAssetSlots(parsed, prev));
    pipe.setStatusMessage(verbatim ? `대본 원문 그대로 ${parsed.length}컷을 1:1 매핑했어요(₩0).` : `대본을 ${parsed.length}컷 글콘티와 3분류 소재로 분해했어요.`);
  };

  const applyExternalScriptText = (nextText: string, okMessage: string) => {
    setScriptText(nextText);
    const parsed = analyzeScriptToStoryboardCuts({ text: nextText, inputMode: "script", format });
    setCuts(parsed);
    setSlots((prev) => extractConsistencyAssetSlots(parsed, prev));
    pipe.setErrorMessage(null);
    pipe.setStatusMessage(okMessage);
  };

  const handleClearOrRemoveSlot = (slotId: string) => {
    const res = removeOrClearConsistencySlot(slots, slotId);
    setSlots(res.slots);
    pipe.setStatusMessage(res.action === "cleared-image" ? "슬롯 이미지만 비우고 빈 슬롯으로 되돌렸어요." : "빈 소재 슬롯을 삭제했어요.");
  };

  const fillOrImportCrossProjectSlots = async (file: File) => {
    if (file.size > MAX_CONSISTENCY_ARCHIVE_BYTES) { pipe.setErrorMessage("소재 파일은 최대 12MB까지 가져올 수 있어요."); return; }
    const seq = ++assetImportSeq.current;
    const ticket = model.captureStudioMutationTicket();
    try {
      const external = parseConsistencyAssetsArchive(await file.text());
      if (!mountedRef.current || seq !== assetImportSeq.current) return;
      if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("작업 상태가 바뀌어 소재 가져오기를 중단했어요."); return; }
      const res = importCrossProjectConsistencySlots(slotsRef.current, external, { appendNew: false });
      setSlots(res.slots);
      pipe.setErrorMessage(null);
      pipe.setStatusMessage(`선택한 소재 파일 이름 매칭: ${res.filledCount}칸 채움 · ${res.skippedCount}칸 유지`);
    } catch (error) {
      if (!mountedRef.current || seq !== assetImportSeq.current) return;
      pipe.setErrorMessage(error instanceof Error ? error.message : "소재 파일을 불러오지 못했어요.");
    }
  };

  const exportConsistencySlots = () => {
    try {
      const json = serializeConsistencyAssetsArchive(slots);
      triggerBinaryDownload(new TextEncoder().encode(json), "application/json;charset=utf-8", `toonstudio-consistency-assets-${nextStamp()}.json`);
      pipe.setStatusMessage("현재 소재 파일을 내려받았어요. 다른 작품에서 파일로 가져올 수 있어요.");
    } catch (error) { pipe.setErrorMessage(error instanceof Error ? error.message : "소재 파일을 만들지 못했어요."); }
  };

  const generateCharacterTenPack = () => {
    const charSlot = slots.find((s) => s.category === "character");
    const pack = generatePairedCharacterSheetTenPack({ characterName: charSlot?.name || "주인공", palette: activePalette, width: 96, height: 128 });
    const preview = encodeRgbaToPngDataUrl(pack.previewSheet);
    setTenPackPreviewUrl(preview);
    if (charSlot) setSlots((prev) => prev.map((s) => (s.id === charSlot.id ? { ...s, imageDataUrl: preview } : s)));
    pipe.setStatusMessage(`${pack.characterName} 5구도 선화+무선화 채색 10장 페어 시트를 생성했어요(₩0).`);
  };

  const runEmptyCutBatchCommit = () => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return; }
    if (queuePlan.queuedEmptyFrameIds.length === 0) { pipe.setStatusMessage("모든 컷에 이미지가 채워져 있어 건너뛰었어요."); return; }
    let nextElements = [...model.elements];
    const sampleLayers = convertMannequinPreviewToWebtoonLayers(getMannequinPreview(), sliders, activePalette).layers;
    for (const frameId of queuePlan.queuedEmptyFrameIds) {
      const frame = nextElements.find((e): e is FrameEl => e.type === "frame" && e.id === frameId);
      if (!frame) continue;
      nextElements = planCutProductionKonvaCommit({ existingElements: nextElements, layers: sampleLayers, canvasWidth: clampCutDim(frame.width), canvasHeight: clampCutDim(frame.height), x: frame.x, y: frame.y, idPrefix: `batch-${frame.id}-${nextStamp()}`, frameClipId: frame.id, insertAfterFrameId: frame.id }).elements;
    }
    commitChecked(nextElements, `빈 컷 ${queuePlan.queuedEmptyFrameIds.length}개에 동일한 마네킹 초안을 배치했어요(기존 완성 컷 ${queuePlan.skippedFilledFrameIds.length}개 보존).`);
  };

  const runMultiCharacterPinColoring = () => {
    const lineLayer = pipe.output?.layers.find((l) => l.role === "lineart");
    const lineRgba = lineLayer?.rgba ?? convertMannequinPreviewToWebtoonLayers(getMannequinPreview(), sliders, activePalette).lineartLayer.rgba;
    const res = colorizeMultiCharacterWithPins({ lineartRgba: lineRgba, pins: DEFAULT_PINS, outputMode: multiOutputMode, mood: pipe.mood, ...(lineLayer ? { preserveSource: lineLayer.source } : {}) });
    pipe.replaceOutputLayers(res.layers, `다인물 A·B 핀 마킹 채색 (${multiOutputMode})`);
    pipe.setStatusMessage(`인물 A·B 핀 마킹으로 ${res.layers.length}개 층을 분리 채색했어요 (${multiOutputMode}).`);
  };

  const learnAndSaveStylePreset = async () => {
    const sourceBuf = pipe.referenceRgba ?? pipe.output?.layers.find((l) => l.role === "base-color")?.rgba;
    if (!sourceBuf) { pipe.setErrorMessage("실제 참고 이미지나 현재 채색 결과가 필요해요."); return; }
    const learned = learnCustomArtStyleFromReferences([sourceBuf], styleLabel.trim() || "내 연재 화풍");
    const seq = ++styleOpSeqRef.current;
    try {
      const saved = await saveCustomArtStylePreset(learned);
      if (!mountedRef.current || seq !== styleOpSeqRef.current) return;
      setStylePresets(saved);
      setStyleDbError(null);
      pipe.setStatusMessage(`'${learned.labelKo}' 화풍을 SQLite 보관함에 저장했어요.`);
    } catch (error) {
      if (!mountedRef.current || seq !== styleOpSeqRef.current) return;
      const msg = error instanceof Error ? error.message : "SQLite 화풍 저장에 실패했어요.";
      setStyleDbError(msg);
      pipe.setErrorMessage(msg);
    }
  };

  const applySavedStyle = (preset: CustomArtStylePreset) => {
    const targetLayers = pipe.output?.layers ?? convertMannequinPreviewToWebtoonLayers(getMannequinPreview(), sliders, activePalette).layers;
    const swapped = applyCustomArtStylePreservingComposition(targetLayers, preset);
    pipe.replaceOutputLayers(swapped, `구도 유지 화풍 교체 · ${preset.labelKo}`);
    pipe.setStatusMessage(`구도는 유지하고 '${preset.labelKo}' 화풍만 교체했어요.`);
  };

  const removeSavedStyle = async (id: string) => {
    const seq = ++styleOpSeqRef.current;
    try {
      const next = await deleteCustomArtStylePreset(id);
      if (!mountedRef.current || seq !== styleOpSeqRef.current) return;
      setStylePresets(next);
      setStyleDbError(null);
      pipe.setStatusMessage("저장된 화풍 프리셋을 삭제했어요.");
    } catch (error) {
      if (!mountedRef.current || seq !== styleOpSeqRef.current) return;
      const msg = error instanceof Error ? error.message : "화풍 프리셋 삭제에 실패했어요.";
      setStyleDbError(msg);
      pipe.setErrorMessage(msg);
    }
  };

  const propagateStyleToAllFrames = () => {
    const activeStyle = stylePresets[0];
    const next = propagateStyleOrCharacterSwapAcrossElements(model.elements, {
      nextStrokeHex: activeStyle?.inkHex ?? activePalette.inkColor,
      nextBgHex: activeStyle?.paletteHexes[0] ?? "#FAF8F3",
    });
    commitChecked(next, "현재 화풍 테두리·톤을 모든 컷에 일괄 동기화했어요.");
  };

  const selectBodyPreset = (nextId: MannequinBodyPresetId) => {
    setBodyPreset(nextId);
    setRig((prev) => snapMannequinRigToGround(createMannequinRig({ presetId: nextId, hair: prev.hair, palette: activePalette })));
  };

  const applyHandPreset = (preset: MannequinHandPresetId) => {
    setHandPreset(preset);
    setRig((prev) => applyHandCurlPreset(prev, "both", preset));
  };

  const applyHairPartKeepColor = () => {
    setRig((prev) => updateMannequinHairStyle(prev, { hairFront: "curtain-part", hairBack: "high-ponytail", hairMainHex: "#992222", keepHairMainColor: true }));
    pipe.setStatusMessage("앞·뒷머리 파츠를 바꾸고 기존 헤어 주색상을 잠금 유지했어요.");
  };

  const transferActionTemplatePose = () => {
    const template = applyHandCurlPreset(createMannequinRig({ presetId: "heroic-broad" }), "both", "fist");
    setRig((prev) => snapMannequinRigToGround(transferTemplatePosePreservingAppearance(prev, template)));
    pipe.setStatusMessage("내 캐릭터 외형·체형은 유지하고 액션 템플릿 포즈·좌표만 이식했어요.");
  };

  const convertMannequinTo2dAndCommit = () => {
    const res = convertMannequinPreviewToWebtoonLayers(getMannequinPreview(), sliders, activePalette);
    pipe.replaceOutputLayers(res.layers, "3D 마네킹 5슬라이더 → 2D 4층 평면화 (₩0)");
    const plan = planCutProductionKonvaCommit({ existingElements: model.elements, layers: res.layers, canvasWidth: pipe.cutContext.width, canvasHeight: pipe.cutContext.height, x: pipe.cutContext.originX, y: pipe.cutContext.originY, idPrefix: `mq2d-${nextStamp()}`, ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}) });
    commitChecked(plan.elements, `3D 마네킹 구도를 용지 없는 투명 선화·채색 ${res.layers.length}층으로 삽입했어요(₩0).`);
  };

  const pasteCompositionAcrossAllCuts = () => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return; }
    const frames = model.elements.filter((e): e is FrameEl => e.type === "frame" && !e.hidden);
    if (frames.length === 0) { pipe.setErrorMessage("구도를 복제할 컷 프레임이 캔버스에 없어요."); return; }
    const workCam = createMannequinCamera({ lensId, anglePreset: cameraAngle, yawDeg: camera.yawDeg });
    const synced = syncWorkCameraAndCutComposition(workCam, camera, "work-to-cut");
    const pasted = paste3dCompositionAcrossCuts({ rig, camera: synced.cutCamera, light }, frames.map((f) => f.id), { alternateReverse180: true });
    let nextElements = [...model.elements];
    for (const item of pasted) {
      const frame = frames.find((f) => f.id === item.frameId);
      if (!frame) continue;
      const preview = renderMannequinCutCameraPreview(item.composition.rig, item.composition.camera, item.composition.light, WORK_W, WORK_H);
      const layers = convertMannequinPreviewToWebtoonLayers(preview, sliders, activePalette).layers;
      nextElements = planCutProductionKonvaCommit({
        existingElements: nextElements, layers, canvasWidth: clampCutDim(frame.width), canvasHeight: clampCutDim(frame.height),
        x: frame.x, y: frame.y, idPrefix: `paste3d-${frame.id}-${nextStamp()}`, frameClipId: frame.id, insertAfterFrameId: frame.id,
      }).elements;
    }
    commitChecked(nextElements, `현재 3D 구도를 ${pasted.length}개 컷에 180° 리버스 축을 유지하며 복제·삽입했어요(₩0).`);
  };

  const runRoughStoryboardAndPhotoPose = () => {
    const sample = pipe.referenceRgba ?? getMannequinPreview().rgba;
    const rough = analyzeHandDrawnRoughStoryboardRgba(sample);
    const extracted = extractMannequinPoseAndHandFromImageRgba(sample, "both");
    setRoughReport(rough);
    setLensId(rough.recommendedLensId);
    setCameraAngle(rough.recommendedCameraAngle);
    pipe.setMood(rough.recommendedMood);
    setRig((prev) => {
      const nextJoints: Record<MannequinJointId, { pitchDeg: number; yawDeg: number; rollDeg: number }> = { ...prev.joints };
      for (const [jointKey, tuple] of Object.entries(extracted.jointRotationsDeg) as [keyof typeof extracted.jointRotationsDeg, readonly [number, number, number]][]) {
        nextJoints[jointKey] = { pitchDeg: tuple[0], yawDeg: tuple[1], rollDeg: tuple[2] };
      }
      return snapMannequinRigToGround({
        ...prev,
        joints: nextJoints as MannequinJointAngles,
        hands: {
          left: extracted.handCurls.left ?? prev.hands.left,
          right: extracted.handCurls.right ?? prev.hands.right,
        },
      });
    });
    pipe.setStatusMessage(`${pipe.referenceRgba ? "참고 이미지 추정" : "마네킹 예시 분석"} · ${rough.summaryKo} · ${extracted.summaryKo}`);
  };

  const runLiveSketchAndRegionInsert = () => {
    const refined = refineLiveSketchToCleanLineart(getMannequinPreview().rgba, { smoothingPct: assistSnapshot.stabilizerPercent, inkHex: activePalette.inkColor });
    const regionLayer = generateRegionBoundCutLayer({ width: WORK_W, height: WORK_H, region: { x0: 0.14, y0: 0.18, x1: 0.86, y1: 0.88 }, characterPalettes: [activePalette], mode: "character-lineart", labelKo: "지정 영역 선화" });
    const plan = planCutProductionKonvaCommit({ existingElements: model.elements, layers: [refined.layer, regionLayer], canvasWidth: pipe.cutContext.width, canvasHeight: pipe.cutContext.height, x: pipe.cutContext.originX, y: pipe.cutContext.originY, idPrefix: `reg-${nextStamp()}`, ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}) });
    commitChecked(plan.elements, `마네킹 선화(선 보정 ${assistSnapshot.stabilizerPercent}%) + 고정 영역 예시 2층을 삽입했어요(₩0).`);
  };

  const applyPaperSandwichToCanvas = () => {
    const sandwich = buildPaperSandwichLayers(WORK_W, WORK_H, paperPreset, 0.45);
    const plan = planCutProductionKonvaCommit({ existingElements: model.elements, layers: [sandwich.underlayLayer, sandwich.grainOverlayLayer], canvasWidth: pipe.cutContext.width, canvasHeight: pipe.cutContext.height, x: pipe.cutContext.originX, y: pipe.cutContext.originY, idPrefix: `paper-${nextStamp()}`, ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}) });
    commitChecked(plan.elements, `'${paperPreset}' 종이 깔기(바탕 종이 + 위 종이결 2층)를 삽입했어요(₩0).`);
  };

  const applyQuickEffectToCanvas = () => {
    const fx = generateQuickEffectOverlayLayer(WORK_W, WORK_H, effectKind);
    const baseBg = pipe.output?.layers.find((l) => l.role === "background");
    const layer = baseBg ? harmonizeForegroundToBackgroundLighting(fx, baseBg, 0.3) : fx;
    const plan = planCutProductionKonvaCommit({ existingElements: model.elements, layers: [layer], canvasWidth: pipe.cutContext.width, canvasHeight: pipe.cutContext.height, x: pipe.cutContext.originX, y: pipe.cutContext.originY, idPrefix: `qfx-${nextStamp()}`, ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}) });
    commitChecked(plan.elements, `효과 오버레이('${effectKind}')를 삽입했어요(₩0).`);
  };

  const applyEmotionBubbleAction = () => {
    const target = model.selected?.type === "bubble" && !model.selected.hidden ? model.selected : null;
    if (!target) { pipe.setErrorMessage("적용할 말풍선을 먼저 선택해 주세요."); return; }
    const updated = applyEmotionGeometryToBubble(target, bubbleEmotion);
    commitChecked(model.elements.map((e) => (e.id === target.id ? updated : e)), `말풍선에 '${bubbleEmotion}' 감정 기하 프리셋을 적용했어요.`);
  };

  const mergeOrSplitBubblesAction = () => {
    const visibleBubbles = model.elements.filter((e): e is Extract<El, { type: "bubble" }> => e.type === "bubble" && !e.hidden);
    if (visibleBubbles.length === 0) { pipe.setErrorMessage("병합하거나 분리할 말풍선이 없어요."); return; }
    const selectedBubble = model.selected?.type === "bubble" && !model.selected.hidden ? model.selected : null;
    if (!selectedBubble) { pipe.setErrorMessage("병합·분리할 말풍선을 먼저 선택해 주세요."); return; }
    if (selectedBubble.variant === "double") {
      const [b1, b2] = splitConnectedSpeechBubble(selectedBubble);
      commitChecked(model.elements.flatMap<El>((e) => (e.id === selectedBubble.id ? [b1, b2] : [e])), "선택한 이어진 말풍선을 2개로 분리했어요.");
      return;
    }
    if (visibleBubbles.length >= 2) {
      const primary = selectedBubble;
      const frameId = (bubble: BubbleEl) => {
        const clipId = "frameClipId" in bubble && typeof bubble.frameClipId === "string"
          ? bubble.frameClipId
          : null;
        if (clipId) {
          return model.elements.some((e) => e.type === "frame" && !e.hidden && e.id === clipId)
            ? clipId
            : null;
        }
        const cx = bubble.x + bubble.width / 2; const cy = bubble.y + bubble.height / 2;
        return model.elements.find(e => e.type === "frame" && !e.hidden && cx >= e.x && cx <= e.x + e.width && cy >= e.y && cy <= e.y + e.height)?.id ?? null;
      };
      const scope = frameId(primary);
      const pool = visibleBubbles.filter(b => b.id !== primary.id && scope !== null && frameId(b) === scope && b.groupId === primary.groupId);
      if (!pool.length) { pipe.setErrorMessage("같은 컷의 인접 말풍선이 필요해요."); return; }
      const cx = primary.x + primary.width * 0.5;
      const cy = primary.y + primary.height * 0.5;
      const secondary = [...pool].sort((a, b) => (
        Math.hypot(a.x + a.width * 0.5 - cx, a.y + a.height * 0.5 - cy) - Math.hypot(b.x + b.width * 0.5 - cx, b.y + b.height * 0.5 - cy)
      ))[0]!;
      const merged = mergeSpeechBubblesToConnectedElement(primary, secondary);
      const next: El[] = model.elements.flatMap<El>((e) => (e.id === primary.id ? [merged] : e.id === secondary.id ? [] : [e]));
      commitChecked(next, "인접 말풍선 2개를 이어진 말풍선으로 병합했어요.");
      return;
    }
    pipe.setErrorMessage("연결 말풍선을 선택하거나 같은 컷의 두 말풍선이 필요해요.");
  };

  const syncBubblesBackAction = () => {
    const frames = model.elements.filter((e): e is FrameEl => e.type === "frame" && !e.hidden);
    const bubbles = model.elements.filter((e): e is BubbleEl => e.type === "bubble");
    const synced = syncCanvasBubbleEditsBackToScript(scriptText, frames, bubbles);
    if (synced === scriptText) { pipe.setStatusMessage("매핑할 컷 대사가 없거나 변경이 없어요. 원본 대본을 유지했어요."); return; }
    setScriptText(synced);
    pipe.setStatusMessage("매핑된 캔버스 말풍선 대사를 원본 대본에 역반영했어요.");
  };

  const toggleCutBordersAction = () => {
    const next = applyGlobalFrameCutBorder(model.elements, { enabled: cutBorderEnabled, strokeWidthPx: cutBorderWidth });
    commitChecked(next, cutBorderEnabled ? `전 컷 테두리(컷선)를 ${cutBorderWidth}px로 적용했어요.` : "전 컷 테두리(컷선)를 숨겼어요.");
  };

  const insertBubbleSfxAndRemoveDialogues = (action: "sfx" | "clear-bubbles") => {
    if (action === "clear-bubbles") {
      commitChecked(removeAllDialogueBubbles(model.elements), "대사 말풍선만 일괄 제거했어요(효과음·컷 유지).");
      return;
    }
    const sfx = buildJoinedBubbleSfxTextElement({ text: "콰아앙!", style: "round-bubble", x: pipe.cutContext.originX + 24, y: pipe.cutContext.originY + 24 });
    commitChecked([...model.elements, sfx], "연결 방울 외곽선 한국어 효과음을 삽입했어요.");
  };

  const runScrollCoachAutofix = () => {
    const fixed = applyScrollRetentionRhythmAutofix(model.elements);
    commitChecked(fixed, `스크롤 리듬 자동 조율 완료 (초반 훅 ${scrollReport.firstThreeScrollHookScore}점 · 엔딩 ${scrollReport.cliffhangerScore}점)`);
  };

  const exportMultiformatArtifact = (kind: "txt" | "srt" | "sheet2x2" | "strip" | "dual-psd" | "qr" | "bible" | "promo-clean") => {
    const enc = new TextEncoder();
    if (kind === "txt") {
      triggerBinaryDownload(enc.encode(formatTextStoryboardTxt(cuts)), "text/plain;charset=utf-8", `toonstudio-storyboard-${nextStamp()}.txt`);
      pipe.setStatusMessage("글콘티 텍스트(.txt)를 내려받았어요.");
    } else if (kind === "srt") {
      const drama = fitDramaTimelineToVoiceAndLipsync(cuts.map((c) => ({ cutId: c.id, speaker: c.speaker, dialogueText: c.dialogue || c.actionSummaryKo })));
      triggerBinaryDownload(enc.encode(drama.srt), "text/plain;charset=utf-8", `toonstudio-global-subtitles-${nextStamp()}.srt`);
      pipe.setStatusMessage(`전역 자막 SRT(${drama.subtitleCues.length}큐 · 총 ${(drama.totalDurationMs / 1000).toFixed(1)}초)를 내려받았어요.`);
    } else if (kind === "sheet2x2" || kind === "strip") {
      const fmtSpec = PAGE_FORMAT_PRESETS[pageFormatPreset];
      const sample = pipe.output?.layers.find((l) => l.role === "base-color")?.rgba ?? getMannequinPreview().rgba;
      const cellSize = Math.max(96, Math.min(320, Math.round(fmtSpec.widthPx / 4)));
      const gutter = fmtSpec.bleedMm > 0 ? 20 : Math.max(8, Math.round(fmtSpec.widthPx / 60));
      const rgba = kind === "sheet2x2"
        ? composeTwoByTwoCutSheetRgba([sample, sample, sample, sample], cellSize, fmtSpec.bleedMm > 0 ? 8 : 4)
        : stitchVerticalWebtoonStripRgba([sample, sample], gutter);
      const b64 = encodeRgbaToPngDataUrl(rgba).split(",")[1] ?? "";
      if (!b64) { pipe.setErrorMessage("PNG 인코딩에 실패했어요."); return; }
      let bin: Uint8Array;
      try { bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { pipe.setErrorMessage("PNG 변환 중 오류가 발생했어요."); return; }
      triggerBinaryDownload(bin, "image/png", `toonstudio-preview-${kind}-${pageFormatPreset}-${nextStamp()}.png`);
      pipe.setStatusMessage(`${fmtSpec.labelKo} 배치 미리보기 PNG를 내려받았어요. 현재 이미지 반복 레이아웃이며 실제 여러 컷 출고본은 아니에요.`);
    } else if (kind === "dual-psd") {
      const fmtSpec = PAGE_FORMAT_PRESETS[pageFormatPreset];
      const layers = pipe.output?.layers ?? convertMannequinPreviewToWebtoonLayers(getMannequinPreview(), sliders, activePalette).layers;
      const psd = exportDualModeCutPsd({ width: layers[0]!.rgba.width, height: layers[0]!.rgba.height, layers, mode: psdMode, includePaperBackground: includePaperBg });
      triggerBinaryDownload(psd.bytes, "image/vnd.adobe.photoshop", `toonstudio-dual-${pageFormatPreset}-${psdMode}-${nextStamp()}.psd`);
      pipe.setStatusMessage(`${fmtSpec.labelKo} 듀얼 모드 PSD(${psd.layerCount}레이어 · 용지 ${includePaperBg ? "포함" : "투명"})를 내려받았어요.`);
    } else if (kind === "qr") {
      try {
        let shareUrl = resolveSafeCollaborationShareUrl();
        if (qrShareUrl.trim()) {
          const url = new URL(qrShareUrl.trim());
          if (url.protocol !== "https:" || !["www.toonstudio.cloud", "toonstudio.cloud"].includes(url.hostname) || url.username || url.password) {
            throw new Error("실제 툰스튜디오 HTTPS 링크를 입력해 주세요.");
          }
          shareUrl = url.href;
        }
        const rawTitle = (model.projectTitle || (typeof document !== "undefined" ? document.title : "")).trim();
        const svg = buildCollaborationQrInviteSvg({ shareUrl, projectTitleKo: rawTitle || "툰스튜디오 작업", roleLabelKo: "기존 권한" });
        setQrInvitePreviewUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
        triggerBinaryDownload(enc.encode(svg), "image/svg+xml;charset=utf-8", `toonstudio-link-qr-${nextStamp()}.svg`);
        pipe.setStatusMessage("작업 링크 QR을 내려받았어요. 새로운 협업 권한이나 초대는 만들지 않아요.");
      } catch (error) {
        setQrInvitePreviewUrl(null);
        pipe.setErrorMessage(error instanceof Error ? error.message : "링크를 확인해 주세요.");
      }
    } else if (kind === "bible") {
      const bundle = exportSeriesBibleAndProvenanceBundle({
        seriesTitleKo: `${genreKo} 작품 바이블`, elements: model.elements,
        stylePresets: stylePresets.map((p) => ({ id: p.id, labelKo: p.labelKo, paletteHexes: p.paletteHexes, lineWeightPx: p.lineWeightPx })),
        assetSlots: slots.map((s) => ({ id: s.id, category: s.category, name: s.name, descriptionKo: s.descriptionKo })),
        mannequinBodyPresetId: bodyPreset,
      });
      const verified = importSeriesBibleBundle(bundle.json);
      if (!verified.ok) { pipe.setErrorMessage(verified.errorKo); return; }
      triggerBinaryDownload(enc.encode(bundle.json), "application/json;charset=utf-8", `toonstudio-series-bible-${nextStamp()}.toonbible.json`);
      pipe.setStatusMessage(`휴대형 작품 바이블 검증·저장 완료 (${bundle.provenanceSummary.summaryKo})`);
    } else {
      const clean = extractPromoCleanPlateAndScript(model.elements);
      commitChecked(clean.cleanElements, `홍보숏폼 클린 판 적용: 말풍선 ${clean.removedBubbleCount}개 분리·대사 ${clean.extractedDialogues.length}건 추출`);
    }
  };

  return {
    format, setFormat, genreKo, setGenreKo, moodKo, setMoodKo, logline, setLogline,
    rewriteDirection, setRewriteDirection, scriptText, setScriptText, followUpQuestions,
    cuts, slots, tenPackPreviewUrl, multiOutputMode, setMultiOutputMode, stylePresets, styleDbError,
    styleLabel, setStyleLabel, queuePlan, bridgeProposals,
    bodyPreset, rig, lensId, setLensId, cameraAngle, setCameraAngle, lightType, setLightType,
    handPreset, sliders, setSliders, mannequinPreviewUrl, roughReport,
    selectionContext, paperGuardMessage, paperPreset, setPaperPreset, assistIds, assistSnapshot,
    effectKind, setEffectKind, bubbleEmotion, setBubbleEmotion, cutBorderEnabled, setCutBorderEnabled,
    cutBorderWidth, setCutBorderWidth, scrollReport, pageFormatPreset, setPageFormatPreset,
    psdMode, setPsdMode, includePaperBg, setIncludePaperBg, qrInvitePreviewUrl, qrShareUrl, setQrShareUrl,
    toggleAssistId: (id: DrawingAssistQuickPresetId) => setAssistIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
    generateTagDraft, applyRewriteDirection, runScriptAnalysis, applyExternalScriptText, handleClearOrRemoveSlot,
    fillOrImportCrossProjectSlots, exportConsistencySlots, generateCharacterTenPack, runEmptyCutBatchCommit,
    runMultiCharacterPinColoring, refreshStylePresets, learnAndSaveStylePreset, applySavedStyle, removeSavedStyle,
    propagateStyleToAllFrames, selectBodyPreset, applyHandPreset, applyHairPartKeepColor,
    transferActionTemplatePose, convertMannequinTo2dAndCommit, pasteCompositionAcrossAllCuts,
    runRoughStoryboardAndPhotoPose, runLiveSketchAndRegionInsert, applyPaperSandwichToCanvas,
    applyQuickEffectToCanvas, applyEmotionBubbleAction, mergeOrSplitBubblesAction,
    syncBubblesBackAction, toggleCutBordersAction, insertBubbleSfxAndRemoveDialogues,
    runScrollCoachAutofix, exportMultiformatArtifact,
  };
}
