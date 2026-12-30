import { useMemo, useState } from "react";

import type { BubbleEl, El } from "../studio-element-model";
import {
  createDuoInteractionScene,
  DEFAULT_FACE_SURFACE_GUIDES,
  renderDuo3dSceneWithSurfaceGuideAndCastShadows,
  type DuoInteractionPresetId,
} from "./cut-duo-3d-pose-and-surface-paint-engine";
import {
  createMannequinCamera,
  createMannequinLight,
  createMannequinRig,
  renderMannequinCutCameraPreview,
  snapMannequinRigToGround,
} from "./cut-inline-mannequin-3d-studio-engine";
import { stitchVerticalWebtoonStripRgba } from "./cut-multiformat-export-and-drama-bridge";
import { buildSampleCharacterCutRgba, triggerBinaryDownload } from "./cut-production-browser-io";
import { encodeRgbaToPngDataUrl, planCutProductionKonvaCommit } from "./cut-production-psd-and-canvas-plan";
import {
  createCutRgbaBuffer,
  CUT_MAX_DIMENSION_PX,
  DEFAULT_CUT_CHARACTER_PALETTE,
  type CutCharacterPalette,
  type CutProductionLayer,
  type CutRgbaBuffer,
} from "./cut-production-types";
import {
  applyPuppetWarpToRgba,
  convertRgbaToLinesAndScreentones,
  fillFromReferenceLineartWithGapClose,
  type PuppetWarpPin,
  type ScreentonePatternId,
} from "./cut-puppet-warp-smart-fill-lt-engine";
import {
  buildRegionalPromptMaskPlan,
  inpaintMaskedRegionLocal,
  localizeAndSmartTypesetEpisode,
  outpaintExpandCutCanvas,
  type AutoTypesetLang,
  type SmartTypesetEpisodeReport,
} from "./cut-regional-inpaint-and-auto-typeset-engine";
import {
  applyAntiScrapingCloakFilter,
  buildProcessTimelapseAndProvenancePackage,
  planAndSliceWebtoonStripSmart,
  SLICE_PLATFORM_PRESETS,
  type ProtectedSliceRect,
  type SlicePlatformId,
} from "./cut-smart-slice-cloak-and-timelapse-engine";

import type { StudioCutProductionModel, useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";

const WORK_W = 192;
const WORK_H = 256;
const clampDim = (n: number): number => Math.max(1, Math.min(CUT_MAX_DIMENSION_PX, Math.round(Number.isFinite(n) ? n : WORK_W)));
let proStampSeq = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(proStampSeq += 1).toString(36)}`;

export type PuppetQuickBendId = "tilt-head" | "raise-arm" | "sway-hair";
export const PUPPET_QUICK_BEND_LABELS: Readonly<Record<PuppetQuickBendId, string>> = Object.freeze({
  "tilt-head": "고개 기울이기",
  "raise-arm": "팔 동작 강조",
  "sway-hair": "머리·의상 나부낌",
});

const PUPPET_PRESET_PINS: Readonly<Record<PuppetQuickBendId, readonly PuppetWarpPin[]>> = Object.freeze({
  "tilt-head": [
    { id: "anchor-pelvis", fromX: 0.5, fromY: 0.62, toX: 0.5, toY: 0.62, stiffness: 1.6 },
    { id: "anchor-feet", fromX: 0.5, fromY: 0.9, toX: 0.5, toY: 0.9, stiffness: 1.8 },
    { id: "move-head", fromX: 0.5, fromY: 0.18, toX: 0.56, toY: 0.2, stiffness: 1.2 },
  ],
  "raise-arm": [
    { id: "anchor-torso", fromX: 0.5, fromY: 0.48, toX: 0.5, toY: 0.48, stiffness: 1.8 },
    { id: "move-left-hand", fromX: 0.26, fromY: 0.5, toX: 0.2, toY: 0.34, stiffness: 1.2 },
    { id: "move-right-hand", fromX: 0.74, fromY: 0.5, toX: 0.8, toY: 0.42, stiffness: 1.1 },
  ],
  "sway-hair": [
    { id: "anchor-face", fromX: 0.5, fromY: 0.22, toX: 0.5, toY: 0.22, stiffness: 1.8 },
    { id: "sway-hair-tip", fromX: 0.6, fromY: 0.34, toX: 0.7, toY: 0.31, stiffness: 1.0 },
    { id: "sway-hem", fromX: 0.56, fromY: 0.72, toX: 0.65, toY: 0.7, stiffness: 1.0 },
  ],
});

const SLICE_FILENAME_SLUGS: Readonly<Record<SlicePlatformId, string>> = Object.freeze({
  naver: "vertical-690",
  kakao: "vertical-720",
  "global-canvas": "vertical-800",
  tapas: "vertical-940",
});

function parseGlossaryPairs(raw: string): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  for (const token of raw.split(/[,;\n]/u)) {
    const idx = token.indexOf("=");
    if (idx <= 0) continue;
    const k = token.slice(0, idx).trim();
    const v = token.slice(idx + 1).trim();
    if (!k || !v || k === "__proto__" || k === "constructor" || k === "prototype") continue;
    out[k] = v;
  }
  return out;
}

function blendNormalizedChannel(mode: CutProductionLayer["blendMode"], bg: number, fg: number): number {
  if (mode === "multiply") return bg * fg;
  if (mode === "screen") return 1 - (1 - bg) * (1 - fg);
  if (mode === "overlay") return bg < 0.5 ? 2 * bg * fg : 1 - 2 * (1 - bg) * (1 - fg);
  return fg;
}

function compositeVisibleLayersRgba(layers: readonly CutProductionLayer[]): CutRgbaBuffer | null {
  const visible = layers.filter((layer) => layer.visible && layer.opacity > 0);
  if (visible.length === 0) return null;
  let width = 1;
  let height = 1;
  for (const layer of visible) {
    width = Math.max(width, layer.rgba.width);
    height = Math.max(height, layer.rgba.height);
  }
  const out = createCutRgbaBuffer(width, height);
  for (const layer of visible) {
    const { width: lw, height: lh, data: src } = layer.rgba;
    const sameSize = lw === width && lh === height;
    const op = Math.max(0, Math.min(1, layer.opacity));
    for (let y = 0; y < height; y += 1) {
      const sy = sameSize ? y : Math.min(lh - 1, Math.floor((y * lh) / height));
      for (let x = 0; x < width; x += 1) {
        const sx = sameSize ? x : Math.min(lw - 1, Math.floor((x * lw) / width));
        const si = (sy * lw + sx) * 4;
        const sa = ((src[si + 3] ?? 0) / 255) * op;
        if (sa <= 0) continue;
        const di = (y * width + x) * 4;
        const da = (out.data[di + 3] ?? 0) / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0) continue;
        for (let c = 0; c < 3; c += 1) {
          const fg = (src[si + c] ?? 0) / 255;
          const bg = (out.data[di + c] ?? 0) / 255;
          const blended = blendNormalizedChannel(layer.blendMode, bg, fg);
          const mixed = (sa * (1 - da) * fg + sa * da * blended + da * (1 - sa) * bg) / outA;
          out.data[di + c] = Math.max(0, Math.min(255, Math.round(mixed * 255)));
        }
        out.data[di + 3] = Math.max(0, Math.min(255, Math.round(outA * 255)));
      }
    }
  }
  return out;
}

function downloadRgbaPng(rgba: CutRgbaBuffer, filename: string): boolean {
  const b64 = encodeRgbaToPngDataUrl(rgba).split(",")[1] ?? "";
  if (!b64) return false;
  try {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    triggerBinaryDownload(bin, "image/png", filename);
    return true;
  } catch {
    return false;
  }
}

export function useStudioCutGlobalProActions(
  model: StudioCutProductionModel,
  pipe: ReturnType<typeof useStudioCutProductionPipeline>,
) {
  const [duoPreset, setDuoPreset] = useState<DuoInteractionPresetId>("sword-clash");
  const [duoHeightDiffCm, setDuoHeightDiffCm] = useState(12);
  const [duoShowGuides, setDuoShowGuides] = useState(true);
  const [duoPreviewUrl, setDuoPreviewUrl] = useState<string | null>(null);
  const [duoSummary, setDuoSummary] = useState<string | null>(null);

  const [puppetBend, setPuppetBend] = useState<PuppetQuickBendId>("tilt-head");
  const [gapClosePx, setGapClosePx] = useState(4);
  const expandTrapPx = 1;
  const [ltPattern, setLtPattern] = useState<ScreentonePatternId>("dot");
  const ltLpi = 55;
  const ltLevels: 2 | 3 = 3;
  const [ltPreviewUrl, setLtPreviewUrl] = useState<string | null>(null);

  const [typesetLang, setTypesetLang] = useState<AutoTypesetLang>("en");
  const [glossaryText, setGlossaryText] = useState("서연=Seoyeon, 민재=Minjae");
  const [typesetReport, setTypesetReport] = useState<SmartTypesetEpisodeReport | null>(null);
  const [regionalSummary, setRegionalSummary] = useState<string | null>(null);

  const [slicePlatform, setSlicePlatform] = useState<SlicePlatformId>("naver");
  const [sliceSummary, setSliceSummary] = useState<string | null>(null);
  const [cloakStrengthPct, setCloakStrengthPct] = useState(45);
  const [creatorSignature, setCreatorSignature] = useState("toonstudio-creator");
  const [cloakSummary, setCloakSummary] = useState<string | null>(null);
  const [timelapsePreviewUrl, setTimelapsePreviewUrl] = useState<string | null>(null);

  const activePalette: CutCharacterPalette = useMemo(() => (pipe.lockedDna ? {
    ...DEFAULT_CUT_CHARACTER_PALETTE,
    primaryOutfit: pipe.lockedDna.paletteHexes[0] ?? DEFAULT_CUT_CHARACTER_PALETTE.primaryOutfit,
    secondaryOutfit: pipe.lockedDna.paletteHexes[1] ?? DEFAULT_CUT_CHARACTER_PALETTE.secondaryOutfit,
    inkColor: pipe.lockedDna.styleDna.lineColorHex || DEFAULT_CUT_CHARACTER_PALETTE.inkColor,
  } : DEFAULT_CUT_CHARACTER_PALETTE), [pipe.lockedDna]);

  const getWorkingRgba = (): CutRgbaBuffer => {
    const composite = pipe.output ? compositeVisibleLayersRgba(pipe.output.layers) : null;
    if (composite) return composite;
    if (pipe.referenceRgba) return pipe.referenceRgba;
    return buildSampleCharacterCutRgba(WORK_W, WORK_H, activePalette);
  };

  const getWorkingLineartRgba = (): CutRgbaBuffer => {
    const line = pipe.output?.layers.find((l) => l.role === "lineart")?.rgba;
    if (line) return line;
    const sample = getWorkingRgba();
    return convertRgbaToLinesAndScreentones({ rgba: sample, pattern: "dot", lpi: 55, angleDeg: 45, toneLevels: 2, inkHex: activePalette.inkColor }).lineartLayer.rgba;
  };

  const commitLayers = (
    layers: readonly CutProductionLayer[],
    idPrefix: string,
    okMessage: string,
    targetHeightOverride?: number,
  ): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 반영을 중단했어요."); return false; }
    const plan = planCutProductionKonvaCommit({
      existingElements: model.elements, layers,
      canvasWidth: clampDim(pipe.cutContext.width), canvasHeight: clampDim(targetHeightOverride ?? pipe.cutContext.height),
      x: pipe.cutContext.originX, y: pipe.cutContext.originY, idPrefix,
      ...(pipe.cutContext.activeFrameId ? { frameClipId: pipe.cutContext.activeFrameId, insertAfterFrameId: pipe.cutContext.activeFrameId } : {}),
    });
    pipe.setErrorMessage(null);
    model.commit(plan.elements);
    pipe.setStatusMessage(okMessage);
    return true;
  };

  const commitElements = (nextElements: readonly El[], okMessage: string): boolean => {
    if (pipe.locked) { pipe.setErrorMessage("편집 잠금 상태에서는 캔버스에 반영할 수 없어요."); return false; }
    const ticket = model.captureStudioMutationTicket();
    if (!model.canApplyStudioMutation(ticket)) { pipe.setErrorMessage("편집 상태가 바뀌어 반영을 중단했어요."); return false; }
    pipe.setErrorMessage(null);
    model.commit([...nextElements]);
    pipe.setStatusMessage(okMessage);
    return true;
  };

  const renderAndOptionallyCommitDuo = (shouldCommit: boolean) => {
    const scene = createDuoInteractionScene({ presetId: duoPreset, heightDiffCm: duoHeightDiffCm, paletteA: activePalette });
    const rendered = renderDuo3dSceneWithSurfaceGuideAndCastShadows({
      scene, light: createMannequinLight({ type: "directional" }),
      width: WORK_W, height: WORK_H,
      surfaceMarks: DEFAULT_FACE_SURFACE_GUIDES,
      showSurfaceGuides: duoShowGuides,
    });
    if (shouldCommit) {
      if (commitLayers(rendered.flatLayers, nextId("duo3d"), `${rendered.summaryKo} · 2D ${rendered.flatLayers.length}층 삽입 완료(₩0)`)) {
        setDuoPreviewUrl(encodeRgbaToPngDataUrl(rendered.compositeRgba));
        setDuoSummary(rendered.summaryKo);
      }
    } else {
      setDuoPreviewUrl(encodeRgbaToPngDataUrl(rendered.compositeRgba));
      setDuoSummary(rendered.summaryKo);
      pipe.setStatusMessage(rendered.summaryKo);
    }
  };

  const runPuppetWarpCommit = () => {
    const res = applyPuppetWarpToRgba(getWorkingRgba(), PUPPET_PRESET_PINS[puppetBend], { layerName: `퍼펫 변형 (${PUPPET_QUICK_BEND_LABELS[puppetBend]})` });
    commitLayers([res.warpedLayer], nextId("puppet"), res.summaryKo);
  };

  const runGapCloseFillCommit = () => {
    const res = fillFromReferenceLineartWithGapClose({
      lineartRgba: getWorkingLineartRgba(),
      seeds: [
        { xRatio: 0.5, yRatio: 0.24, colorHex: activePalette.skin ?? "#F6D8C6" },
        { xRatio: 0.5, yRatio: 0.54, colorHex: activePalette.primaryOutfit ?? "#355C8C" },
      ],
      gapClosePx, expandTrapPx,
    });
    commitLayers([res.fillLayer], nextId("gapfill"), res.summaryKo);
  };

  const runLtScreentoneCommit = () => {
    const res = convertRgbaToLinesAndScreentones({
      rgba: getWorkingRgba(), pattern: ltPattern, lpi: ltLpi, angleDeg: 45, toneLevels: ltLevels, inkHex: activePalette.inkColor,
    });
    if (commitLayers(res.layers, nextId("lt"), res.summaryKo)) {
      setLtPreviewUrl(encodeRgbaToPngDataUrl(res.shadowToneLayer.rgba));
    }
  };

  const runRegionalInpaintCommit = () => {
    const src = getWorkingRgba();
    const plan = buildRegionalPromptMaskPlan({
      width: src.width, height: src.height,
      slots: [
        { id: "slot-bg-top", role: "background", x0: 0, y0: 0, x1: 1, y1: 0.28, promptKo: "상단 배경 톤 유지·복원" },
        { id: "slot-char", role: "character", x0: 0.18, y0: 0.24, x1: 0.82, y1: 0.94, promptKo: "주인공 중앙 구도 고정" },
      ],
    });
    const holeMask = plan.regions[0]?.maskRgba ?? createCutRgbaBuffer(src.width, src.height);
    const inpainted = inpaintMaskedRegionLocal(src, holeMask, 16);
    if (commitLayers([inpainted.layer], nextId("inpaint"), `${inpainted.summaryKo} · ${plan.summaryKo}`)) {
      setRegionalSummary(plan.summaryKo);
    }
  };

  const runOutpaintVerticalCommit = () => {
    const src = getWorkingRgba();
    const maxPadY = Math.floor((CUT_MAX_DIMENSION_PX - src.height) / 2);
    if (maxPadY < 1) {
      pipe.setErrorMessage("이미 최대 세로 해상도에 도달해 더 확장할 수 없어요.");
      return;
    }
    const padY = Math.min(maxPadY, Math.max(16, Math.round(src.height * 0.15)));
    try {
      const expanded = outpaintExpandCutCanvas(src, { top: padY, bottom: padY, left: 0, right: 0 });
      const scaledHeight = clampDim(pipe.cutContext.height * (expanded.rgba.height / src.height));
      commitLayers([expanded.layer], nextId("outpaint"), expanded.summaryKo, scaledHeight);
    } catch (error) {
      pipe.setErrorMessage(error instanceof Error ? error.message : "세로 확장을 처리하지 못했어요.");
    }
  };

  const runSmartTypesetCommit = () => {
    const res = localizeAndSmartTypesetEpisode({
      elements: model.elements,
      targetLang: typesetLang,
      glossary: parseGlossaryPairs(glossaryText),
    });
    if (commitElements(res.updatedElements, res.report.summaryKo)) {
      setTypesetReport(res.report);
    }
  };

  const runSmartVerticalSlice = () => {
    const sample = getWorkingRgba();
    const strip = stitchVerticalWebtoonStripRgba([sample, sample, sample], 36);
    const visibleBubbles = model.elements.filter((e): e is Extract<El, { type: "bubble" }> => e.type === "bubble" && !e.hidden);
    const protectedRects: ProtectedSliceRect[] = visibleBubbles.length > 0
      ? visibleBubbles.map((b: BubbleEl) => ({
          id: b.id, x: Math.max(0, Math.round((b.x / Math.max(1, model.canvasW)) * strip.width)),
          y: Math.max(0, Math.round((b.y / Math.max(1, model.canvasH)) * strip.height)),
          width: Math.max(8, Math.round((b.width / Math.max(1, model.canvasW)) * strip.width)),
          height: Math.max(8, Math.round((b.height / Math.max(1, model.canvasH)) * strip.height)),
          kind: "bubble",
        }))
      : [{ id: "guard-center", x: 16, y: Math.round(strip.height * 0.45), width: strip.width - 32, height: 48, kind: "bubble" }];
    const preset = SLICE_PLATFORM_PRESETS[slicePlatform];
    const scaledMaxHeight = Math.max(2, Math.round(sample.width * (preset.maxSliceHeightPx / preset.targetWidthPx)));
    const sliced = planAndSliceWebtoonStripSmart({
      stripRgba: strip,
      protectedRects,
      platformId: slicePlatform,
      maxSliceHeightOverridePx: scaledMaxHeight,
    });
    const slug = SLICE_FILENAME_SLUGS[slicePlatform];
    for (const slice of sliced.slices) {
      const part = String(slice.index + 1).padStart(2, "0");
      if (!downloadRgbaPng(slice.rgba, `toonstudio-smart-slice-${slug}-${part}.png`)) {
        pipe.setErrorMessage("분할 PNG 변환에 실패했어요.");
        return;
      }
    }
    const summaryKo = `현재 컷 3회 반복 예시 스트립 ${sliced.slices.length}개 모두 저장됨 · ${sliced.summaryKo}`;
    setSliceSummary(summaryKo);
    pipe.setStatusMessage(summaryKo);
  };

  const runAntiScrapingCloakCommit = () => {
    const res = applyAntiScrapingCloakFilter({
      rgba: getWorkingRgba(),
      strength01: cloakStrengthPct / 100,
      creatorSignature: creatorSignature.trim() || "toonstudio-creator",
    });
    if (commitLayers([res.protectedLayer], nextId("cloak"), res.summaryKo)) {
      setCloakSummary(res.summaryKo);
    }
  };

  const exportTimelapseProvenancePackage = () => {
    const rig = snapMannequinRigToGround(createMannequinRig({ palette: activePalette }));
    const step1 = renderMannequinCutCameraPreview(rig, createMannequinCamera(), createMannequinLight(), 120, 160).rgba;
    const now = new Date().toISOString();
    const hasServerAiLineart = Boolean(pipe.output?.layers.some((l) => l.role === "lineart" && l.source.isServerAi));
    const hasServerAiFinish = Boolean(pipe.output?.layers.some((l) => l.visible && l.source.isServerAi));
    const pkg = buildProcessTimelapseAndProvenancePackage({
      titleKo: pipe.output ? "작업 공정 타임랩스 · 출처 증빙" : "작업 공정 타임랩스 · 출처 증빙 (예시(샘플 기반))",
      stages: [
        { stageId: "s1-guide", labelKo: "1단계 구도 밑그림", rgba: step1, timestampIso: now, isServerAi: false },
        { stageId: "s2-lineart", labelKo: "2단계 선화 정리", rgba: getWorkingLineartRgba(), timestampIso: now, isServerAi: hasServerAiLineart },
        { stageId: "s3-finish", labelKo: "3단계 채색 마감", rgba: getWorkingRgba(), timestampIso: now, isServerAi: hasServerAiFinish },
      ],
    });
    setTimelapsePreviewUrl(encodeRgbaToPngDataUrl(pkg.contactSheetRgba));
    triggerBinaryDownload(new TextEncoder().encode(pkg.manifestJson), "application/json;charset=utf-8", `toonstudio-process-provenance-${nextId("log")}.json`);
    pipe.setStatusMessage(pkg.summaryKo);
  };

  return {
    duoPreset, setDuoPreset, duoHeightDiffCm, setDuoHeightDiffCm, duoShowGuides, setDuoShowGuides, duoPreviewUrl, duoSummary,
    renderAndOptionallyCommitDuo,
    puppetBend, setPuppetBend, gapClosePx, setGapClosePx, expandTrapPx, ltPattern, setLtPattern, ltLpi, ltLevels, ltPreviewUrl,
    runPuppetWarpCommit, runGapCloseFillCommit, runLtScreentoneCommit,
    typesetLang, setTypesetLang, glossaryText, setGlossaryText, typesetReport, regionalSummary,
    runRegionalInpaintCommit, runOutpaintVerticalCommit, runSmartTypesetCommit,
    slicePlatform, setSlicePlatform, sliceSummary, cloakStrengthPct, setCloakStrengthPct,
    creatorSignature, setCreatorSignature, cloakSummary, timelapsePreviewUrl,
    runSmartVerticalSlice, runAntiScrapingCloakCommit, exportTimelapseProvenancePackage,
  };
}
