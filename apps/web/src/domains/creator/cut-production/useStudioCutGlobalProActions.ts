import { useMemo, useState } from "react";

import type { El } from "../studio-element-model";
import {
  createDuoInteractionScene,
  DEFAULT_FACE_SURFACE_GUIDES,
  renderDuo3dSceneWithSurfaceGuideAndCastShadows,
  type DuoInteractionPresetId,
} from "./cut-duo-3d-pose-and-surface-paint-engine";
import { createMannequinLight } from "./cut-inline-mannequin-3d-studio-engine";
import { triggerBinaryDownload } from "./cut-production-browser-io";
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
  type LocalProcessProvenanceLedger,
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

function encodeRgbaPng(rgba: CutRgbaBuffer): Uint8Array {
  const b64 = encodeRgbaToPngDataUrl(rgba).split(",")[1] ?? "";
  if (!b64) throw new Error("분할 PNG 변환에 실패했어요.");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function resizeCutForSlice(src: CutRgbaBuffer, width: number): CutRgbaBuffer {
  const height = Math.max(1, Math.round(src.height * width / src.width));
  if (height > CUT_MAX_DIMENSION_PX) throw new Error("이 작화 결과는 현재 분할 해상도 상한을 초과해요.");
  const out = createCutRgbaBuffer(width, height);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(src.height - 1, Math.floor(y * src.height / height));
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(src.width - 1, Math.floor(x * src.width / width));
      const si = (sy * src.width + sx) * 4;
      const di = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) out.data[di + channel] = src.data[si + channel] ?? 0;
    }
  }
  return out;
}

/** These derivative actions have no source-lineage contract for external or AI inputs yet. */
export function globalProSourceError(pipe: Pick<ReturnType<typeof useStudioCutProductionPipeline>, "output" | "referenceRgba" | "busy">): string | null {
  if (pipe.busy) return "진행 중인 컷 작화가 끝날 때까지 기다려 주세요.";
  if (!pipe.output || !pipe.output.layers.some((layer) => layer.visible && layer.opacity > 0)) return "먼저 5단계 컷 작화에서 온디바이스 결과를 만들어 주세요.";
  if (pipe.output.usedEngine !== "local" || pipe.output.layers.some((layer) => layer.source.isServerAi) || pipe.referenceRgba) {
    return "AI·외부 참조 원본의 권리와 출처를 유지하는 연결이 준비되지 않아 이 변형·내보내기는 지원하지 않아요.";
  }
  return null;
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
  const [glossaryText, setGlossaryText] = useState("");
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

  const sourceError = globalProSourceError(pipe);
  const getWorkingRgba = (): CutRgbaBuffer | null => {
    if (sourceError || !pipe.output) {
      pipe.setErrorMessage(sourceError ?? "실제 작화 결과가 없어요.");
      return null;
    }
    return compositeVisibleLayersRgba(pipe.output.layers);
  };

  const getWorkingLineartRgba = (): CutRgbaBuffer | null => {
    const src = getWorkingRgba();
    if (!src) return null;
    const line = pipe.output?.layers.find((l) => l.role === "lineart" && l.visible && l.opacity > 0)?.rgba;
    if (line) return line;
    return convertRgbaToLinesAndScreentones({ rgba: src, pattern: "dot", lpi: 55, angleDeg: 45, toneLevels: 2, inkHex: activePalette.inkColor }).lineartLayer.rgba;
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
    const src = getWorkingRgba();
    if (!src) return;
    const res = applyPuppetWarpToRgba(src, PUPPET_PRESET_PINS[puppetBend], { layerName: `퍼펫 변형 (${PUPPET_QUICK_BEND_LABELS[puppetBend]})` });
    commitLayers([res.warpedLayer], nextId("puppet"), res.summaryKo);
  };

  const runGapCloseFillCommit = () => {
    const lineartRgba = getWorkingLineartRgba();
    if (!lineartRgba) return;
    const res = fillFromReferenceLineartWithGapClose({
      lineartRgba,
      seeds: [
        { xRatio: 0.5, yRatio: 0.24, colorHex: activePalette.skin ?? "#F6D8C6" },
        { xRatio: 0.5, yRatio: 0.54, colorHex: activePalette.primaryOutfit ?? "#355C8C" },
      ],
      gapClosePx, expandTrapPx,
    });
    commitLayers([res.fillLayer], nextId("gapfill"), res.summaryKo);
  };

  const runLtScreentoneCommit = () => {
    const src = getWorkingRgba();
    if (!src) return;
    const res = convertRgbaToLinesAndScreentones({
      rgba: src, pattern: ltPattern, lpi: ltLpi, angleDeg: 45, toneLevels: ltLevels, inkHex: activePalette.inkColor,
    });
    if (commitLayers(res.layers, nextId("lt"), res.summaryKo)) {
      setLtPreviewUrl(encodeRgbaToPngDataUrl(res.shadowToneLayer.rgba));
    }
  };

  const runRegionalInpaintCommit = () => {
    const src = getWorkingRgba();
    if (!src) return;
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
    if (!src) return;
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
    const source = getWorkingRgba();
    if (!source) return;
    setSliceSummary(null);
    try {
      const preset = SLICE_PLATFORM_PRESETS[slicePlatform];
      const strip = resizeCutForSlice(source, preset.targetWidthPx);
      const { speechBubbleBoxes, usesFallbackDefaults, width, height } = pipe.cutContext;
      const protectedRects: ProtectedSliceRect[] = usesFallbackDefaults ? [] : speechBubbleBoxes.map((box) => ({
        x: Math.round(box.x * strip.width / width), y: Math.round(box.y * strip.height / height),
        width: Math.max(1, Math.round(box.width * strip.width / width)),
        height: Math.max(1, Math.round(box.height * strip.height / height)), kind: "bubble",
      }));
      // Keep the uncompressed PNG fallback within the selected size cap as well.
      const maxRowsByPngBytes = Math.max(2, Math.floor((preset.maxFileSizeKb * 1024 - 32768) / (4 * strip.width + 1)));
      const sliced = planAndSliceWebtoonStripSmart({
        stripRgba: strip, protectedRects, platformId: slicePlatform,
        maxSliceHeightOverridePx: Math.min(preset.maxSliceHeightPx, maxRowsByPngBytes),
      });
      if (sliced.protectedViolationsCount > 0) throw new Error("선택한 분할 규격으로는 말풍선 영역을 피할 수 없어요.");
      const files = sliced.slices.map((slice) => ({
        bytes: encodeRgbaPng(slice.rgba),
        name: `toonstudio-smart-slice-${SLICE_FILENAME_SLUGS[slicePlatform]}-${String(slice.index + 1).padStart(2, "0")}.png`,
      }));
      if (files.some((file) => file.bytes.byteLength > preset.maxFileSizeKb * 1024)) {
        throw new Error("선택한 규격의 PNG 파일 크기 제한을 초과해 다운로드하지 않았어요.");
      }
      for (const file of files) triggerBinaryDownload(file.bytes, "image/png", file.name);
      pipe.setErrorMessage(null);
      const summary = `현재 작화 결과 1컷 ${source.width}×${source.height}px → ${strip.width}×${strip.height}px · 말풍선 미합성 · PNG ${files.length}개 다운로드 요청`;
      setSliceSummary(summary);
      pipe.setStatusMessage(summary);
    } catch (error) {
      pipe.setErrorMessage(error instanceof Error ? error.message : "분할 PNG 준비에 실패했어요.");
    }
  };

  const runAntiScrapingCloakCommit = () => {
    const src = getWorkingRgba();
    if (!src) return;
    const res = applyAntiScrapingCloakFilter({
      rgba: src, strength01: cloakStrengthPct / 100,
      creatorSignature: creatorSignature.trim() || "toonstudio-creator",
    });
    const summary = `시각 신호 필터 적용 · PSNR ${res.psnrDb.toFixed(1)} dB (수집·학습 방지 효과 미검증)`;
    if (commitLayers([{ ...res.protectedLayer, name: "실험적 시각 신호 필터" }], nextId("cloak"), summary)) {
      setCloakSummary(summary);
    }
  };

  const exportTimelapseProvenancePackage = () => {
    if (!getWorkingRgba() || !pipe.output) return;
    try {
      const capturedAt = new Date().toISOString();
      const layers = pipe.output.layers.filter((layer) => layer.visible && layer.opacity > 0);
      const pkg = buildProcessTimelapseAndProvenancePackage({
        titleKo: "현재 작화 레이어 스냅샷",
        stages: layers.map((layer) => ({
          stageId: layer.id, labelKo: layer.name, rgba: layer.rgba, timestampIso: capturedAt, isServerAi: false,
        })),
      });
      // A capture made now is not a recorded editing history or proof of human authorship.
      const ledger = JSON.parse(pkg.manifestJson) as LocalProcessProvenanceLedger;
      const report = {
        reportKind: "toonstudio-layer-snapshot", formatRevision: 1, capturedAt,
        note: "현재 작화 레이어의 스냅샷이며 실제 시간순 작업기록 또는 제작·권리 증빙이 아닙니다.",
        layers: ledger.stages.map(({ stageId, labelKo, width, height, sha256, hashMode }) => ({
          id: stageId, labelKo, width, height, sha256, hashMode,
        })),
      };
      setTimelapsePreviewUrl(encodeRgbaToPngDataUrl(pkg.contactSheetRgba));
      triggerBinaryDownload(new TextEncoder().encode(JSON.stringify(report, null, 2)), "application/json;charset=utf-8", `toonstudio-layer-snapshot-${nextId("log")}.json`);
      pipe.setErrorMessage(null);
      pipe.setStatusMessage(`현재 레이어 ${layers.length}개 스냅샷 JSON 다운로드 요청 (작업 이력·권리 증빙 아님)`);
    } catch (error) {
      pipe.setErrorMessage(error instanceof Error ? error.message : "레이어 스냅샷을 준비하지 못했어요.");
    }
  };

  return {
    sourceError,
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
