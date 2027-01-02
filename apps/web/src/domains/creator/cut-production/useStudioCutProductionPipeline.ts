import { useEffect, useMemo, useRef, useState } from "react";

import { extractCanvasCutCrowdContext } from "../auto-bg-crowd/canvas-cut-crowd-context";
import { type AutoBgThemeId } from "../auto-bg-crowd/auto-bg-crowd-palettes";
import { generateBackgroundImage } from "../ai/studio-ai-client";
import { studioPersonalImageRoutes, useStudioPersonalImageRoute } from "../ai/studio-ai-personal-image-route";
import {
  completeStudioServerText, generateStudioServerFreeImage,
  useStudioServerFreeImageQuota, useStudioServerFreeImageStatus,
} from "../workspace/server-ai-client";
import { apply3dRelightToColorLayers, buildCustomSerial3dReshootPreset, DEFAULT_CUT_3D_CAMERA_CONFIG, type CutCustom3dCameraConfig } from "./cut-3d-relight-bridge";
import { auditCutConsistencyLocal, requestAiVisionCutCritique, type CutAiVisionCritiqueResult, type CutConsistencyAuditResult } from "./cut-consistency-qa-autofix";
import { buildEpisodeBatchCutPlan, convertBlueSketchToInkSource, generateLocalForegroundFxLayer, inferCutMoodFromDialogue, type CutForegroundFxStyle } from "./cut-foreground-fx-and-batch";
import { decomposeAiColoredImageToWebtoonLayers, generateLocalCutLayeredColoring } from "./cut-layered-coloring-engine";
import { extractLocalCutLineart } from "./cut-lineart-extractor";
import {
  buildLocalKoreanThemeBackdropLayer, buildSampleCharacterCutRgba, compositeLayersToDataUrl,
  decodeImageDataUrlToRgba, fetchCutCreditCascadeSnapshot, readFileAsDataUrl, triggerBinaryDownload,
  type CutCreditCascadeSnapshot,
} from "./cut-production-browser-io";
import { encodeRgbaToPngDataUrl, exportCutProductionToLayeredPsd, planCutProductionKonvaCommit } from "./cut-production-psd-and-canvas-plan";
import {
  CUT_POSE_LABELS, DEFAULT_CUT_CHARACTER_PALETTE,
  type CutCharacterPalette, type CutLightingMood, type CutPosePreset, type CutProductionLayer, type CutRgbaBuffer,
} from "./cut-production-types";
import { generateLocalCutSketchDraft } from "./cut-sketch-draft-engine";

import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";
import type { Serial3dAssetBundle, Serial3dReshootFrame, SerialExtractedAssetPack } from "../serial-asset-automation/serial-asset-automation-types";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { StudioCutProductionTabId } from "./studio-cut-production-open";

export type CutExecutionEngine = "cloud-free" | "byok" | "local";
export type StudioCutProductionModel = Pick<StudioInspectorAsideModel,
  "canvasW" | "canvasH" | "elements" | "selected" | "masterEditMode" | "activeSurfaceReviewLocked"
  | "collaborationDocumentLocked" | "commit" | "captureStudioMutationTicket" | "canApplyStudioMutation"> & {
  readonly projectTitle?: string;
};

export interface CutRunOutput {
  readonly width: number;
  readonly height: number;
  readonly layers: readonly CutProductionLayer[];
  readonly beforePreviewUrl: string;
  readonly afterPreviewUrl: string;
  readonly usedEngine: CutExecutionEngine;
  readonly usedModelLabel: string;
}

const WORK_W = 192;
const WORK_H = 256;

export function useStudioCutProductionPipeline(model: StudioCutProductionModel, initialTab: StudioCutProductionTabId = "cut") {
  const [activeTab, setActiveTab] = useState<StudioCutProductionTabId>(initialTab);
  const [engine, setEngine] = useState<CutExecutionEngine>("local");
  const [pose, setPose] = useState<CutPosePreset>("three-quarter");
  const [mood, setMood] = useState<CutLightingMood>("neutral-day");
  const [bgTheme, setBgTheme] = useState<AutoBgThemeId>("seoul-street");
  const [fxStyle, setFxStyle] = useState<CutForegroundFxStyle>("none");
  const [lineWidth, setLineWidth] = useState(1.6);
  const [palette] = useState<CutCharacterPalette>(DEFAULT_CUT_CHARACTER_PALETTE);
  const [autoMood, setAutoMood] = useState(true);
  const [customPrompt, setCustomPrompt] = useState("한국 웹툰 로맨스판타지·현대물 깔끔한 셀 채색 컷");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [output, setOutput] = useState<CutRunOutput | null>(null);
  const [audit, setAudit] = useState<CutConsistencyAuditResult | null>(null);
  const [critique, setCritique] = useState<CutAiVisionCritiqueResult | null>(null);
  const [cascade, setCascade] = useState<CutCreditCascadeSnapshot | null>(null);
  const [extractedDna, setExtractedDna] = useState<SerialExtractedAssetPack | null>(null);
  const [lockedDna, setLockedDna] = useState<SerialExtractedAssetPack | null>(null);
  const [referenceRgba, setReferenceRgba] = useState<CutRgbaBuffer | null>(null);
  const [bundle3d, setBundle3d] = useState<Serial3dAssetBundle | null>(null);
  const [selectedAngleId, setSelectedAngleId] = useState<string>("three-quarter-left");
  const [reshootGuideFrame, setReshootGuideFrame] = useState<Serial3dReshootFrame | null>(null);
  const [cameraConfig, setCameraConfig] = useState<CutCustom3dCameraConfig>(DEFAULT_CUT_3D_CAMERA_CONFIG);
  const [rightsStatus, setRightsStatus] = useState<StudioLift3dLibraryRights>("unknown");
  const abortRef = useRef<AbortController | null>(null);
  const modelRef = useRef(model);
  modelRef.current = model;
  const freeImageStatus = useStudioServerFreeImageStatus();
  const freeImageQuota = useStudioServerFreeImageQuota();
  const hasByokImage = useStudioPersonalImageRoute();
  const locked = model.masterEditMode || model.activeSurfaceReviewLocked || model.collaborationDocumentLocked;
  const cutContext = useMemo(() => extractCanvasCutCrowdContext({
    canvasW: model.canvasW, canvasH: model.canvasH, elements: model.elements, selectedId: model.selected?.id ?? null,
  }), [model.canvasH, model.canvasW, model.elements, model.selected?.id]);

  useEffect(() => { setActiveTab(initialTab); }, [initialTab]);
  useEffect(() => {
    const controller = new AbortController();
    void fetchCutCreditCascadeSnapshot(controller.signal).then((next) => { if (next) setCascade(next); });
    return () => { controller.abort(); abortRef.current?.abort(); };
  }, []);

  const beginAsync = () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const ticket = modelRef.current.captureStudioMutationTicket();
    setBusy(true);
    setErrorMessage(null);
    return {
      controller,
      isAlive: () => !controller.signal.aborted && abortRef.current === controller && modelRef.current.canApplyStudioMutation(ticket),
      end: () => { if (abortRef.current === controller) { abortRef.current = null; setBusy(false); } },
    };
  };

  const applyAuditForLayers = (layers: readonly CutProductionLayer[], nextMood: CutLightingMood, nextWidth: number) => {
    const base = layers.find((l) => l.role === "base-color");
    const line = layers.find((l) => l.role === "lineart");
    if (!base || !line) { setAudit(null); return; }
    setAudit(auditCutConsistencyLocal({ lockedDna, baseColorLayer: base, lineartLayer: line, currentLineWidth: nextWidth, currentMood: nextMood, speechBubbleBoxes: cutContext.speechBubbleBoxes }));
  };

  const runCutPipeline = async (override?: { readonly mood?: CutLightingMood; readonly lineWidth?: number; readonly fxStyle?: CutForegroundFxStyle }) => {
    setErrorMessage(null); setCritique(null);
    const inferred = autoMood ? inferCutMoodFromDialogue(model.elements, cutContext.activeFrameId) : null;
    const activeMood = override?.mood ?? (mood !== "neutral-day" ? mood : inferred?.mood ?? mood);
    const activeLineW = override?.lineWidth ?? lockedDna?.cutDirectingPayload.recommendedBrushWidthPx ?? lineWidth;
    const activeFx = override?.fxStyle ?? (fxStyle !== "none" ? fxStyle : inferred?.fxStyle ?? fxStyle);
    const activePalette: CutCharacterPalette = lockedDna ? {
      ...palette, primaryOutfit: lockedDna.paletteHexes[0] ?? palette.primaryOutfit,
      secondaryOutfit: lockedDna.paletteHexes[1] ?? palette.secondaryOutfit, inkColor: lockedDna.styleDna.lineColorHex || palette.inkColor,
    } : palette;
    if (engine === "local") {
      const bgLayer = buildLocalKoreanThemeBackdropLayer(WORK_W, WORK_H, bgTheme, activeMood);
      const sketch = generateLocalCutSketchDraft({
        width: WORK_W, height: WORK_H, pose, paletteHint: activePalette,
        ...(reshootGuideFrame ? { reshootGuideRgba: { width: reshootGuideFrame.width, height: reshootGuideFrame.height, data: reshootGuideFrame.lineartRgba } } : {}),
        ...(lockedDna ? { perspective: { horizonYRatio: lockedDna.perspective.horizonYRatio } } : {}),
      });
      const lineart = extractLocalCutLineart(convertBlueSketchToInkSource(sketch.layer.rgba), { lineWidth: activeLineW, detail: 0.62, inkColor: activePalette.inkColor });
      const rawColor = generateLocalCutLayeredColoring(lineart.layer.rgba, { palette: activePalette, mood: activeMood });
      const color = reshootGuideFrame
        ? { ...rawColor, ...apply3dRelightToColorLayers({ baseColorLayer: rawColor.baseColorLayer, celShadowLayer: rawColor.celShadowLayer, highlightLayer: rawColor.highlightLayer, reshootFrame: reshootGuideFrame, mood: activeMood, rimIntensity: cameraConfig.rimIntensity }) }
        : rawColor;
      const fxLayer = generateLocalForegroundFxLayer(WORK_W, WORK_H, activeFx, 37);
      const layers: CutProductionLayer[] = [sketch.layer, bgLayer, color.baseColorLayer, color.celShadowLayer, color.highlightLayer, lineart.layer, ...(fxLayer.visible ? [fxLayer] : [])];
      setOutput({ width: WORK_W, height: WORK_H, layers, beforePreviewUrl: encodeRgbaToPngDataUrl(sketch.layer.rgba), afterPreviewUrl: compositeLayersToDataUrl(WORK_W, WORK_H, layers.slice(1)), usedEngine: "local", usedModelLabel: reshootGuideFrame ? "온디바이스 ₩0 + 3D 광원 리라이팅" : "온디바이스 ₩0" });
      applyAuditForLayers(layers, activeMood, activeLineW);
      setStatusMessage(inferred ? `5단계 로컬 컷 작화 완료 (${inferred.matchedCueKo})` : "5단계 로컬 컷 작화 완료");
      return;
    }
    const op = beginAsync();
    try {
      const prompt = [customPrompt.trim(), `포즈: ${CUT_POSE_LABELS[pose]}`, `조명: ${activeMood}`, `배경 테마: ${bgTheme}`, lockedDna?.directingPromptHint ?? ""].filter(Boolean).join(", ");
      let dataUrl = ""; let usedModelLabel = ""; let sourceMeta: CutProductionLayer["source"];
      if (engine === "cloud-free") {
        const res = await generateStudioServerFreeImage({ prompt }, op.controller.signal);
        if (!op.isAlive()) return;
        if (!res.ok) { setErrorMessage(`${res.error} (자동 로컬 대체 없이 중단했어요. 온디바이스 레인으로 직접 바꿀 수 있어요.)`); return; }
        dataUrl = res.data.dataUrl; usedModelLabel = `${res.data.provider} · ${res.data.model}`;
        sourceMeta = { isServerAi: true, provider: res.data.provider, model: res.data.model, transport: "server", createdAt: new Date().toISOString() };
      } else {
        const route = studioPersonalImageRoutes()[0];
        if (!route) { setErrorMessage("연결된 개인 이미지 API 키(BYOK)가 없어요. 통합 AI 설정에서 OpenAI·Gemini 등 키를 등록해 주세요."); return; }
        const res = await generateBackgroundImage({ baseUrl: route.baseUrl, apiKey: route.apiKey, textModel: route.textModel, imageModel: route.imageModel, imageGenerationPath: route.imageGenerationPath, imageEditPath: route.imageEditPath, chatCompletionsPath: route.chatCompletionsPath }, prompt, { signal: op.controller.signal });
        if (!op.isAlive()) return;
        if (!res.ok) { setErrorMessage(`${res.error} (자동 대체 없이 중단했어요.)`); return; }
        dataUrl = res.data.dataUrl; usedModelLabel = `BYOK · ${res.data.model}`;
        sourceMeta = { isServerAi: true, provider: "byok", model: res.data.model, transport: "byok", createdAt: new Date().toISOString() };
      }
      const decoded = await decodeImageDataUrlToRgba(dataUrl, WORK_W, WORK_H, op.controller.signal);
      if (!op.isAlive()) return;
      const split = decomposeAiColoredImageToWebtoonLayers(decoded, { mood: activeMood, source: sourceMeta, inkColor: activePalette.inkColor });
      const layers: CutProductionLayer[] = [split.baseColorLayer, split.celShadowLayer, split.highlightLayer, split.lineartLayer];
      setOutput({ width: WORK_W, height: WORK_H, layers, beforePreviewUrl: dataUrl, afterPreviewUrl: compositeLayersToDataUrl(WORK_W, WORK_H, layers), usedEngine: engine, usedModelLabel });
      applyAuditForLayers(layers, activeMood, activeLineW);
      setStatusMessage(`${usedModelLabel} 결과를 선화·밑색·셀 명암·하이라이트 4층으로 분해했어요.`);
    } catch (error) {
      if (op.isAlive()) setErrorMessage(error instanceof Error ? error.message : "컷 생성 요청 중 오류가 발생했어요.");
    } finally { op.end(); }
  };

  const commitCurrentCutToCanvas = () => {
    if (!output || locked) { setErrorMessage(locked ? "편집 잠금 상태에서는 캔버스에 넣을 수 없어요." : "먼저 컷 작화를 실행해 주세요."); return; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { setErrorMessage("편집 상태가 바뀌어 삽입을 중단했어요."); return; }
    const plan = planCutProductionKonvaCommit({
      existingElements: model.elements, layers: output.layers, canvasWidth: cutContext.width, canvasHeight: cutContext.height,
      x: cutContext.originX, y: cutContext.originY, idPrefix: `cut-${Date.now().toString(36)}`,
      ...(cutContext.activeFrameId ? { frameClipId: cutContext.activeFrameId, insertAfterFrameId: cutContext.activeFrameId } : {}),
    });
    setErrorMessage(null);
    model.commit(plan.elements);
    setStatusMessage(`레이어 ${plan.insertedElementIds.length}장을 말풍선 아래에 삽입했어요 (AI 출처 기록 ${plan.aiProvenanceCount}건).`);
  };

  const runEpisodeBatch = () => {
    if (locked) { setErrorMessage("편집 잠금 상태에서는 일괄 삽입할 수 없어요."); return; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { setErrorMessage("편집 상태가 바뀌어 일괄 실행을 중단했어요."); return; }
    const batchPalette: CutCharacterPalette = lockedDna ? {
      ...palette, primaryOutfit: lockedDna.paletteHexes[0] ?? palette.primaryOutfit,
      secondaryOutfit: lockedDna.paletteHexes[1] ?? palette.secondaryOutfit, inkColor: lockedDna.styleDna.lineColorHex || palette.inkColor,
    } : palette;
    const batch = buildEpisodeBatchCutPlan(model.elements, {
      canvasW: model.canvasW, canvasH: model.canvasH, pose, mood, palette: batchPalette,
      lineWidth: lockedDna?.cutDirectingPayload.recommendedBrushWidthPx ?? lineWidth,
      autoMoodFromDialogue: autoMood, includeForegroundFx: true,
    });
    if (batch.totalFrames === 0) { setErrorMessage("현재 페이지에 보이는 컷 프레임이 없어요."); return; }
    setErrorMessage(null);
    model.commit(batch.elements);
    setStatusMessage(`보이는 컷 ${batch.totalFrames}개에 레이어 ${batch.totalInsertedLayers}장을 일괄 삽입했어요 (AI 출처 0건).`);
  };

  const downloadCutPsd = () => {
    if (!output) { setErrorMessage("먼저 컷 작화를 실행해 주세요."); return; }
    const bgLayer = output.layers.find((l) => l.role === "background");
    const nonBgLayers = bgLayer ? output.layers.filter((l) => l !== bgLayer) : output.layers;
    const psd = exportCutProductionToLayeredPsd({ width: output.width, height: output.height, layers: nonBgLayers, ...(bgLayer ? { backgroundRgba: bgLayer.rgba } : {}) });
    triggerBinaryDownload(psd.bytes, "image/vnd.adobe.photoshop", `toonstudio-cut-${Date.now().toString(36)}.psd`);
    setStatusMessage(`표준 PSD 레이어 호환 5폴더 PSD(${psd.layerCount}레이어)를 내려받았어요.`);
  };

  const runAiVisionCritique = async () => {
    if (!audit) { setErrorMessage("먼저 컷 작화를 실행해 일관성 점수를 계산해 주세요."); return; }
    const op = beginAsync();
    try {
      const res = await requestAiVisionCutCritique({ audit, pose: CUT_POSE_LABELS[pose], mood, ...(lockedDna ? { lockedDnaSummaryKo: lockedDna.summaryKo } : {}) }, { completeText: (inp, sig) => completeStudioServerText({ task: "assistant", promptVersion: 1, ...inp }, sig), signal: op.controller.signal });
      if (!op.isAlive()) return;
      if (!res.ok) { setErrorMessage(res.message); return; }
      setCritique(res.data); setStatusMessage(`AI 검수 완료 (${res.data.provider} · ${res.data.model})`);
    } catch (error) {
      if (op.isAlive()) setErrorMessage(error instanceof Error ? error.message : "AI 검수 요청 중 오류가 발생했어요.");
    } finally { op.end(); }
  };

  const applyAutoFix = () => {
    if (!audit) return;
    const nextMood = critique?.recommendedMood ?? audit.recommendedMood;
    const nextLineW = critique?.recommendedLineWidth ?? audit.recommendedLineWidth;
    setMood(nextMood); setLineWidth(nextLineW);
    void runCutPipeline({ mood: nextMood, lineWidth: nextLineW });
  };

  const analyzeSerialCutFile = async (file: File) => {
    const op = beginAsync();
    try {
      const rgba = await decodeImageDataUrlToRgba(await readFileAsDataUrl(file), 160, 160, op.controller.signal);
      const { extractSerialCutAssetPack } = await import("../serial-asset-automation/serial-cut-reverse-extractor");
      if (!op.isAlive()) return;
      const pack = extractSerialCutAssetPack(rgba, { labelKo: file.name.replace(/\.[^.]+$/u, "") || "연재 컷" });
      setReferenceRgba(rgba); setExtractedDna(pack); setStatusMessage(`역분석 완료: ${pack.summaryKo}`);
    } catch (error) {
      if (op.isAlive()) setErrorMessage(error instanceof Error ? error.message : "컷 분석에 실패했어요.");
    } finally { op.end(); }
  };

  const loadSampleSerialCut = async () => {
    const op = beginAsync();
    try {
      const rgba = buildSampleCharacterCutRgba(160, 160, palette);
      const { extractSerialCutAssetPack } = await import("../serial-asset-automation/serial-cut-reverse-extractor");
      if (!op.isAlive()) return;
      setReferenceRgba(rgba); setExtractedDna(extractSerialCutAssetPack(rgba, { labelKo: "샘플 연재 컷" }));
      setStatusMessage("샘플 연재 컷 DNA·팔레트·투시를 추출했어요.");
    } catch (error) {
      if (op.isAlive()) setErrorMessage(error instanceof Error ? error.message : "샘플 컷 생성에 실패했어요.");
    } finally { op.end(); }
  };

  const convertTo3dAndReshoot = async () => {
    if (!referenceRgba) { setErrorMessage("먼저 연재 컷을 불러오거나 샘플 컷을 생성해 주세요."); return; }
    const op = beginAsync();
    try {
      const { convertSerialCutAssetTo3dAndReshoot } = await import("../serial-asset-automation/serial-3d-lift-and-reshoot");
      if (!op.isAlive()) return;
      const preset = buildCustomSerial3dReshootPreset(cameraConfig);
      const res = convertSerialCutAssetTo3dAndReshoot(referenceRgba, { name: extractedDna?.labelKo || "연재 에셋", subject: "character", frameWidth: 128, frameHeight: 128, ...(extractedDna ? { perspectiveEstimate: extractedDna.perspective } : {}), angles: [preset, { ...preset, id: "three-quarter-left", labelKo: "반측면 좌", yawDeg: -36, pitchDeg: 6 }, { ...preset, id: "three-quarter-right", labelKo: "반측면 우", yawDeg: 36, pitchDeg: 6 }, { ...preset, id: "high-angle", labelKo: "하이 앵글", yawDeg: -16, pitchDeg: 34 }, { ...preset, id: "low-angle", labelKo: "로우 앵글", yawDeg: 16, pitchDeg: -24 }, { ...preset, id: "back-three-quarter", labelKo: "후면 반측면", yawDeg: 142, pitchDeg: 10 }] });
      if (!res.ok) { setErrorMessage(res.detail); return; }
      setBundle3d(res.bundle); setSelectedAngleId(res.bundle.frames[0]?.id ?? "front");
      setStatusMessage(`3D GLB(${res.bundle.metrics.triangleCount} 삼각형) + 6앵글 재촬영 완료`);
    } catch (error) {
      if (op.isAlive()) setErrorMessage(error instanceof Error ? error.message : "3D 변환 중 오류가 발생했어요.");
    } finally { op.end(); }
  };

  const register3dInLibrary = async () => {
    if (!bundle3d) return;
    const op = beginAsync();
    try {
      const { registerSerial3dBundleInBg3dLibrary } = await import("../serial-asset-automation/serial-3d-lift-and-reshoot");
      if (!op.isAlive()) return;
      const res = await registerSerial3dBundleInBg3dLibrary(bundle3d, { status: rightsStatus, commercialUse: rightsStatus !== "unknown" }, { ...(extractedDna ? { perspectiveEstimate: extractedDna.perspective } : {}) });
      if (!op.isAlive()) return;
      if (!res.ok) { setErrorMessage(res.detail); return; }
      const rightsLabel = rightsStatus === "owned" ? "직접 제작" : rightsStatus === "public-domain" ? "퍼블릭 도메인" : "미확인";
      setStatusMessage(`3D 배경 라이브러리에 등록했어요 (권리: ${rightsLabel}).`);
    } catch (error) {
      if (op.isAlive()) setErrorMessage(error instanceof Error ? error.message : "3D 라이브러리 등록 중 오류가 발생했어요.");
    } finally { op.end(); }
  };

  const sendReshootFrameToCutTab = (frame: Serial3dReshootFrame) => {
    setReshootGuideFrame(frame); if (extractedDna) setLockedDna(extractedDna);
    setActiveTab("cut"); setStatusMessage(`'${frame.labelKo}' 3D 밑그림과 광원 명암을 5단계 작화 탭으로 전달했어요.`);
  };

  const replaceOutputLayers = (nextLayers: readonly CutProductionLayer[], label: string, nextMood = mood, nextLineW = lineWidth) => {
    if (nextLayers.length === 0) return;
    const previewLayers = nextLayers.filter((l) => l.role !== "rough-sketch");
    const width = output?.width ?? WORK_W;
    const height = output?.height ?? WORK_H;
    setOutput({
      width,
      height,
      layers: nextLayers,
      beforePreviewUrl: output?.beforePreviewUrl ?? encodeRgbaToPngDataUrl(nextLayers[0]!.rgba),
      afterPreviewUrl: compositeLayersToDataUrl(width, height, previewLayers.length > 0 ? previewLayers : nextLayers),
      usedEngine: output?.usedEngine ?? "local",
      usedModelLabel: label,
    });
    applyAuditForLayers(nextLayers, nextMood, nextLineW);
  };

  return {
    activeTab, setActiveTab, engine, setEngine, pose, setPose, mood, setMood, bgTheme, setBgTheme, fxStyle, setFxStyle,
    lineWidth, setLineWidth, autoMood, setAutoMood, customPrompt, setCustomPrompt, busy, statusMessage, setStatusMessage, errorMessage, setErrorMessage,
    output, replaceOutputLayers, audit, critique, cascade, freeImageStatus, freeImageQuota, hasByokImage, locked, cutContext,
    extractedDna, setExtractedDna, lockedDna, setLockedDna, referenceRgba, bundle3d, selectedAngleId, setSelectedAngleId,
    reshootGuideFrame, setReshootGuideFrame, cameraConfig, setCameraConfig, rightsStatus, setRightsStatus,
    runCutPipeline, commitCurrentCutToCanvas, runEpisodeBatch, downloadCutPsd, runAiVisionCritique, applyAutoFix,
    analyzeSerialCutFile, loadSampleSerialCut, convertTo3dAndReshoot, register3dInLibrary, sendReshootFrameToCutTab,
    downloadGlb: () => { if (bundle3d) triggerBinaryDownload(bundle3d.glbBytes, bundle3d.glbMimeType, bundle3d.glbFileName); },
  };
}
