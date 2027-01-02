import { STUDIO_ANIMATIC_KIND, STUDIO_ANIMATIC_VERSION, type StudioAnimaticDocument } from "../timeline/animatic-timeline";
import { STUDIO_ANIMATIC_SUBTITLE_MIN_DURATION_MS, exportStudioAnimaticSubtitlesToSrt, exportStudioAnimaticSubtitlesToVtt, formatGlobalSpanSubtitlesSrtAndVtt, normalizeStudioAnimaticSubtitleTrack, type StudioAnimaticSubtitleCue } from "../animatic/studio-animatic-subtitles";
import type { BubbleEl, El, FrameEl } from "../studio-element-model";
import { exportCutProductionToLayeredPsd, type CutLayeredPsdExportResult } from "./cut-production-psd-and-canvas-plan";
import { CUT_MAX_DIMENSION_PX, CUT_PSD_FOLDERS, assertCutDimensions, assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, type CutBlendMode, type CutLayerSourceMeta, type CutProductionLayer, type CutRgbaBuffer } from "./cut-production-types";
import { buildCutVoiceAndLipsyncTimeline, type CutLipsyncKeyframe } from "./cut-voice-lipsync-timeline-engine";

export const DEFAULT_DRAMA_CUT_DURATION_MS = 3_000;
const MAX_VERTICAL_STRIP_HEIGHT_PX = 32_768;
const MAX_VERTICAL_STRIP_PIXELS = 32_000_000;
const WARM_PAPER_RGBA: readonly [number, number, number, number] = [250, 248, 243, 255];
const BORDER_INK_RGBA: readonly [number, number, number, number] = [30, 28, 36, 255];

export interface DramaBridgeCutInput { readonly cutId: string; readonly speaker?: string; readonly dialogueText: string; readonly baseDurationMs?: number; }
export interface DramaBridgeCutTiming {
  readonly cutId: string; readonly startMs: number; readonly endMs: number;
  readonly baseDurationMs: number; readonly durationMs: number; readonly extendedByMs: number;
  readonly speaker?: string; readonly dialogueText: string; readonly visemeKeyframes: readonly CutLipsyncKeyframe[];
}
export interface DramaVisemeTrack { readonly cutId: string; readonly startMs: number; readonly durationMs: number; readonly keyframes: readonly CutLipsyncKeyframe[]; }
export interface DramaVoiceLipsyncBridgeResult {
  readonly cuts: readonly DramaBridgeCutTiming[];
  readonly visemeTracks: readonly DramaVisemeTrack[];
  readonly totalDurationMs: number;
  readonly extendedCutCount: number;
  readonly subtitleCues: readonly StudioAnimaticSubtitleCue[];
  readonly srt: string;
  readonly vtt: string;
}

export interface PromoExtractedDialogue {
  readonly index: number; readonly bubbleId: string; readonly variant: BubbleEl["variant"];
  readonly text: string; readonly x: number; readonly y: number;
}
export interface PromoCleanPlateResult {
  readonly cleanElements: readonly El[];
  readonly removedBubbleCount: number;
  readonly extractedDialogues: readonly PromoExtractedDialogue[];
}

export const PAGE_FORMAT_PRESET_IDS = [
  "naver-webtoon",
  "kakao-webtoon",
  "instatoon-square",
  "print-a4-bleed",
  "shortform-vertical",
  "storyboard-wide",
] as const;

export type PageFormatPresetId = (typeof PAGE_FORMAT_PRESET_IDS)[number];
export interface PageFormatPreset {
  readonly id: PageFormatPresetId; readonly widthPx: number; readonly heightPx: number;
  readonly bleedMm: number; readonly labelKo: string; readonly aspectLabel: string;
}

export const PAGE_FORMAT_PRESETS: Readonly<Record<PageFormatPresetId, PageFormatPreset>> = Object.freeze({
  "naver-webtoon": Object.freeze({ id: "naver-webtoon", widthPx: 690, heightPx: 8_000, bleedMm: 0, labelKo: "네이버 웹툰 세로형", aspectLabel: "세로 스크롤 (690px)" }),
  "kakao-webtoon": Object.freeze({ id: "kakao-webtoon", widthPx: 720, heightPx: 8_000, bleedMm: 0, labelKo: "카카오 웹툰 세로형", aspectLabel: "세로 스크롤 (720px)" }),
  "instatoon-square": Object.freeze({ id: "instatoon-square", widthPx: 1_080, heightPx: 1_080, bleedMm: 0, labelKo: "인스타툰 정사각형", aspectLabel: "1:1" }),
  "print-a4-bleed": Object.freeze({ id: "print-a4-bleed", widthPx: 2_551, heightPx: 3_579, bleedMm: 3, labelKo: "인쇄용 A4 (재단 여백 3mm)", aspectLabel: "A4 300DPI" }),
  "shortform-vertical": Object.freeze({ id: "shortform-vertical", widthPx: 1_080, heightPx: 1_920, bleedMm: 0, labelKo: "숏폼 세로 영상", aspectLabel: "9:16" }),
  "storyboard-wide": Object.freeze({ id: "storyboard-wide", widthPx: 1_920, heightPx: 1_080, bleedMm: 0, labelKo: "와이드 스토리보드", aspectLabel: "16:9" }),
});

export interface TextStoryboardCutInput {
  readonly index: number; readonly shotType: string; readonly actionSummaryKo: string;
  readonly speaker?: string; readonly dialogue?: string;
}
export type DualModeCutPsdMode = "scene-folder-separated" | "merged-line-and-color";
export interface DualModeCutPsdInput {
  readonly width: number; readonly height: number; readonly layers: readonly CutProductionLayer[];
  readonly mode: DualModeCutPsdMode; readonly includePaperBackground: boolean;
}
export interface DualModeCutPsdResult extends CutLayeredPsdExportResult {
  readonly mode: DualModeCutPsdMode;
  readonly includePaperBackground: boolean;
  readonly hasServerAiSource: boolean;
  readonly layerSources: readonly CutLayerSourceMeta[];
}
export interface CollaborationQrInviteInput {
  readonly shareUrl: string;
  readonly projectTitleKo: string;
  readonly roleLabelKo: "편집 가능" | "읽기 전용" | "기존 권한";
}

function fillRgbaSolid(buf: CutRgbaBuffer, rgba: readonly [number, number, number, number]): void {
  for (let i = 0; i < buf.data.length; i += 4) buf.data.set(rgba, i);
}

function blendChannel(mode: CutBlendMode, cb: number, cs: number): number {
  if (mode === "multiply") return cb * cs;
  if (mode === "screen") return 1 - (1 - cb) * (1 - cs);
  if (mode === "overlay") return cb < 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
  return cs;
}

function compositePixel(
  dst: Uint8ClampedArray, dstIdx: number, sr: number, sg: number, sb: number,
  saByte: number, opacity: number, mode: CutBlendMode, clipBelow: boolean,
): void {
  const sa = (saByte / 255) * opacity;
  if (sa <= 0) return;
  const da = (dst[dstIdx + 3] ?? 0) / 255;
  if (clipBelow && da <= 0) return;
  const [cbR, cbG, cbB] = [(dst[dstIdx] ?? 0) / 255, (dst[dstIdx + 1] ?? 0) / 255, (dst[dstIdx + 2] ?? 0) / 255];
  const [csR, csG, csB] = [sr / 255, sg / 255, sb / 255];
  const [bR, bG, bB] = [blendChannel(mode, cbR, csR), blendChannel(mode, cbG, csG), blendChannel(mode, cbB, csB)];
  if (clipBelow) {
    dst[dstIdx] = Math.round(((1 - sa) * cbR + sa * bR) * 255);
    dst[dstIdx + 1] = Math.round(((1 - sa) * cbG + sa * bG) * 255);
    dst[dstIdx + 2] = Math.round(((1 - sa) * cbB + sa * bB) * 255);
    return;
  }
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  dst[dstIdx] = Math.round(((sa * (1 - da) * csR + sa * da * bR + (1 - sa) * da * cbR) / outA) * 255);
  dst[dstIdx + 1] = Math.round(((sa * (1 - da) * csG + sa * da * bG + (1 - sa) * da * cbG) / outA) * 255);
  dst[dstIdx + 2] = Math.round(((sa * (1 - da) * csB + sa * da * bB + (1 - sa) * da * cbB) / outA) * 255);
  dst[dstIdx + 3] = Math.round(outA * 255);
}

/** 한글 발화·립싱크 소요 시간에 맞춰 컷 길이를 기본 3000ms 이상으로 자동 연장하고 비짐·전역 자막(SRT·WebVTT)을 생성한다. */
export function fitDramaTimelineToVoiceAndLipsync(cuts: readonly DramaBridgeCutInput[]): DramaVoiceLipsyncBridgeResult {
  const timedCuts: DramaBridgeCutTiming[] = [];
  const visemeTracks: DramaVisemeTrack[] = [];
  let cursorMs = 0;
  let extendedCutCount = 0;

  for (let i = 0; i < cuts.length; i += 1) {
    const cut = cuts[i]!;
    const cutId = cut.cutId.trim() || `cut-${i + 1}`;
    const speaker = cut.speaker?.trim() || undefined;
    const dialogueText = cut.dialogueText.replace(/\s+/gu, " ").trim();
    const rawBase = cut.baseDurationMs;
    const baseDurationMs =
      typeof rawBase === "number" && Number.isFinite(rawBase) && rawBase > 0
        ? Math.max(STUDIO_ANIMATIC_SUBTITLE_MIN_DURATION_MS, Math.round(rawBase))
        : DEFAULT_DRAMA_CUT_DURATION_MS;

    const frame: FrameEl = { id: cutId, type: "frame", x: 0, y: 0, width: 800, height: 800 };
    const elements: El[] = dialogueText
      ? [frame, { id: `${cutId}-dlg`, type: "bubble", variant: "speech", text: dialogueText, x: 80, y: 80, width: 640, height: 240, fill: "#ffffff", textFill: "#111111", rotation: 0 }]
      : [frame];
    const voice = buildCutVoiceAndLipsyncTimeline(elements, { minCutDurationSec: Math.min(30, baseDurationMs / 1_000) });
    const seg = voice.segments[0];
    const durationMs = Math.max(baseDurationMs, Math.round((seg?.durationSec ?? baseDurationMs / 1_000) * 1_000));
    const extendedByMs = Math.max(0, durationMs - baseDurationMs);
    if (extendedByMs > 0) extendedCutCount += 1;
    const keyframes = seg?.lipsyncKeyframes ?? [{ timeSec: 0, viseme: "closed" as const, openRatio: 0, charHint: "" }];
    const startMs = cursorMs;
    cursorMs += durationMs;
    timedCuts.push({ cutId, startMs, endMs: cursorMs, baseDurationMs, durationMs, extendedByMs, speaker, dialogueText, visemeKeyframes: keyframes });
    visemeTracks.push({ cutId, startMs, durationMs, keyframes });
  }

  const usedSegIds = new Set<string>();
  const canUseAnimatic = timedCuts.length > 0 && timedCuts.length <= 180 && timedCuts.every((c) => c.durationMs <= 30_000);
  if (canUseAnimatic) {
    const doc: StudioAnimaticDocument = {
      kind: STUDIO_ANIMATIC_KIND, version: STUDIO_ANIMATIC_VERSION, workScope: "drama-voice-bridge",
      fps: 12, previewMode: "cuts", loop: false,
      segments: timedCuts.map((item, idx) => {
        const segId = usedSegIds.has(item.cutId) ? `${item.cutId}-${idx + 1}` : item.cutId;
        usedSegIds.add(segId);
        return {
          id: segId, pageId: `page-${idx + 1}`, cutId: item.cutId, label: item.cutId,
          holdMs: Math.min(30_000, Math.max(250, item.durationMs)),
          transition: { kind: "cut", durationMs: 0 },
          cameraKeyframes: [{ at: 0, panXPercent: 0, panYPercent: 0, zoom: 1, opacity: 1, easing: "linear" }],
          cues: item.dialogueText
            ? [{ id: "dialogue", kind: "dialogue", offsetMs: 0, subtitleDurationMs: item.durationMs, text: item.dialogueText.slice(0, 500), speaker: item.speaker }]
            : [],
          sourceRect: { x: 0, y: 0, width: 800, height: 100, stripY: idx * 100 },
        };
      }),
    };
    const formatted = formatGlobalSpanSubtitlesSrtAndVtt(doc, { allowCrossSegmentGlobalSpan: true });
    if (formatted.ok) {
      return { cuts: timedCuts, visemeTracks, totalDurationMs: cursorMs, extendedCutCount, subtitleCues: formatted.cues, srt: formatted.srt, vtt: formatted.vtt };
    }
  }
  const fallbackCues = normalizeStudioAnimaticSubtitleTrack(
    timedCuts.flatMap((item, idx) =>
      item.dialogueText
        ? [{ id: `${item.cutId}:dialogue`, segmentId: item.cutId, cueId: "dialogue", segmentIndex: idx, kind: "dialogue" as const, speaker: item.speaker, text: item.dialogueText, startMs: item.startMs, endMs: item.endMs }]
        : [],
    ),
  );
  return {
    cuts: timedCuts, visemeTracks, totalDurationMs: cursorMs, extendedCutCount,
    subtitleCues: fallbackCues,
    srt: exportStudioAnimaticSubtitlesToSrt(fallbackCues),
    vtt: exportStudioAnimaticSubtitlesToVtt(fallbackCues),
  };
}

/** 9:16 홍보 숏폼 제작을 위해 원본 요소를 변형하지 않고 말풍선과 대본을 분리한다. */
export function extractPromoCleanPlateAndScript(elements: readonly El[]): PromoCleanPlateResult {
  const cleanElements: El[] = [];
  const bubbles: Extract<El, { type: "bubble" }>[] = [];
  for (const el of elements) {
    if (el.type === "bubble") bubbles.push(el);
    else cleanElements.push(el);
  }
  const extractedDialogues = [...bubbles]
    .filter((b) => !b.hidden && b.text.trim().length > 0)
    .sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))
    .map((bubble, idx) => ({ index: idx + 1, bubbleId: bubble.id, variant: bubble.variant, text: bubble.text.trim(), x: bubble.x, y: bubble.y }));
  return { cleanElements, removedBubbleCount: bubbles.length, extractedDialogues };
}

/** 이미지 생성 이전 단계에서도 바로 검토·공유할 수 있는 UTF-8 텍스트 스토리보드를 만든다. */
export function formatTextStoryboardTxt(cuts: readonly TextStoryboardCutInput[]): string {
  const header = `[텍스트 스토리보드]\n총 ${cuts.length}컷`;
  if (cuts.length === 0) return `${header}\n\n(등록된 컷이 없습니다)\n`;
  const blocks = cuts.map((cut) => {
    const num = String(Math.max(1, Math.round(cut.index))).padStart(2, "0");
    const shot = cut.shotType.replace(/\s+/gu, " ").trim() || "미정";
    const action = cut.actionSummaryKo.replace(/\r\n?/gu, "\n").trim() || "(연출 설명 없음)";
    const speaker = cut.speaker?.replace(/\s+/gu, " ").trim();
    const dialogue = cut.dialogue?.replace(/\r\n?/gu, "\n").trim();
    const line = dialogue ? (speaker ? `대사: ${speaker} - "${dialogue}"` : `대사: "${dialogue}"`) : "대사: (무대사)";
    return `#${num} [${shot}]\n연출: ${action}\n${line}`;
  });
  return `${header}\n\n${blocks.join("\n\n")}\n`;
}

/** 최대 4개의 컷 버퍼를 테두리가 있는 정사각형 2×2 컷 시트 RGBA 버퍼로 합성한다. */
export function composeTwoByTwoCutSheetRgba(cutBuffers: readonly CutRgbaBuffer[], cellSizePx = 512, borderPx = 8): CutRgbaBuffer {
  const [cell, border] = [Math.round(cellSizePx), Math.round(borderPx)];
  if (!Number.isSafeInteger(cell) || cell < 1 || !Number.isSafeInteger(border) || border < 0) {
    throw new RangeError("2×2 시트의 셀 크기는 1px 이상, 테두리는 0px 이상 정수여야 해요.");
  }
  const sheetSize = cell * 2 + border * 3;
  const out = createCutRgbaBuffer(sheetSize, sheetSize);
  fillRgbaSolid(out, [255, 255, 255, 255]);
  const framePx = border >= 6 ? 2 : border >= 1 ? 1 : 0;

  for (let slot = 0; slot < 4; slot += 1) {
    const cellX = border + (slot % 2) * (cell + border);
    const cellY = border + Math.floor(slot / 2) * (cell + border);
    if (framePx > 0) {
      for (let y = cellY - framePx; y < cellY + cell + framePx; y += 1) {
        for (let x = cellX - framePx; x < cellX + cell + framePx; x += 1) {
          if (x >= cellX && x < cellX + cell && y >= cellY && y < cellY + cell) continue;
          out.data.set(BORDER_INK_RGBA, (y * sheetSize + x) * 4);
        }
      }
    }
    const src = cutBuffers[slot];
    if (!src) continue;
    assertCutRgbaBuffer(src);
    const scale = Math.min(cell / src.width, cell / src.height);
    const [drawW, drawH] = [Math.max(1, Math.round(src.width * scale)), Math.max(1, Math.round(src.height * scale))];
    const [offX, offY] = [cellX + Math.floor((cell - drawW) / 2), cellY + Math.floor((cell - drawH) / 2)];
    for (let dy = 0; dy < drawH; dy += 1) {
      const sy = Math.min(src.height - 1, Math.floor((dy * src.height) / drawH));
      for (let dx = 0; dx < drawW; dx += 1) {
        const sx = Math.min(src.width - 1, Math.floor((dx * src.width) / drawW));
        const sIdx = (sy * src.width + sx) * 4;
        compositePixel(out.data, ((offY + dy) * sheetSize + (offX + dx)) * 4, src.data[sIdx]!, src.data[sIdx + 1]!, src.data[sIdx + 2]!, src.data[sIdx + 3]!, 1, "normal", false);
      }
    }
  }
  return out;
}

/** 여러 컷 버퍼를 간격(gutterPx)을 두고 세로 스크롤 웹툰 한 장으로 이어 붙인다. */
export function stitchVerticalWebtoonStripRgba(cutBuffers: readonly CutRgbaBuffer[], gutterPx = 16): CutRgbaBuffer {
  if (cutBuffers.length === 0) throw new RangeError("세로 스트립으로 이어 붙일 컷이 최소 1개 이상 필요해요.");
  const gutter = Math.round(gutterPx);
  if (!Number.isSafeInteger(gutter) || gutter < 0) throw new RangeError("컷 간격은 0px 이상 정수여야 해요.");
  let maxWidth = 0;
  let totalHeight = gutter * (cutBuffers.length - 1);
  for (const buf of cutBuffers) {
    assertCutRgbaBuffer(buf);
    if (buf.width > maxWidth) maxWidth = buf.width;
    totalHeight += buf.height;
  }
  if (maxWidth > CUT_MAX_DIMENSION_PX || totalHeight > MAX_VERTICAL_STRIP_HEIGHT_PX || maxWidth * totalHeight > MAX_VERTICAL_STRIP_PIXELS) {
    throw new RangeError(`세로 스트립 크기가 허용 범위(${CUT_MAX_DIMENSION_PX}×${MAX_VERTICAL_STRIP_HEIGHT_PX}px · 최대 3,200만 픽셀)를 넘겼어요.`);
  }
  const out: CutRgbaBuffer = { width: maxWidth, height: totalHeight, data: new Uint8ClampedArray(maxWidth * totalHeight * 4) };
  fillRgbaSolid(out, [255, 255, 255, 255]);
  let cursorY = 0;
  for (const src of cutBuffers) {
    const offX = Math.floor((maxWidth - src.width) / 2);
    for (let y = 0; y < src.height; y += 1) {
      for (let x = 0; x < src.width; x += 1) {
        const sIdx = (y * src.width + x) * 4;
        compositePixel(out.data, ((cursorY + y) * maxWidth + (offX + x)) * 4, src.data[sIdx]!, src.data[sIdx + 1]!, src.data[sIdx + 2]!, src.data[sIdx + 3]!, 1, "normal", false);
      }
    }
    cursorY += src.height + gutter;
  }
  return out;
}

function flattenLayersRgba(width: number, height: number, layers: readonly CutProductionLayer[]): CutRgbaBuffer {
  const out = createCutRgbaBuffer(width, height);
  for (const layer of layers) {
    if (!layer.visible) continue;
    assertCutRgbaBuffer(layer.rgba);
    const [limW, limH, opacity] = [Math.min(width, layer.rgba.width), Math.min(height, layer.rgba.height), clamp01(layer.opacity)];
    for (let y = 0; y < limH; y += 1) {
      for (let x = 0; x < limW; x += 1) {
        const sIdx = (y * layer.rgba.width + x) * 4;
        compositePixel(out.data, (y * width + x) * 4, layer.rgba.data[sIdx]!, layer.rgba.data[sIdx + 1]!, layer.rgba.data[sIdx + 2]!, layer.rgba.data[sIdx + 3]!, opacity, layer.blendMode, layer.clipBelow);
      }
    }
  }
  return out;
}

function resolveMergedLayerSource(layers: readonly CutProductionLayer[]): CutLayerSourceMeta {
  const aiLayer = layers.find((layer) => layer.visible && layer.source.isServerAi);
  return aiLayer ? { ...aiLayer.source } : { isServerAi: false };
}

/** 5폴더 분리형 또는 경량 2레이어(선화+통합 채색) 이중 모드 PSD를 생성한다. */
export function exportDualModeCutPsd(input: DualModeCutPsdInput): DualModeCutPsdResult {
  assertCutDimensions(input.width, input.height);
  let paperBg: CutRgbaBuffer | undefined;
  if (input.includePaperBackground) {
    paperBg = createCutRgbaBuffer(input.width, input.height);
    fillRgbaSolid(paperBg, WARM_PAPER_RGBA);
  }
  if (input.mode === "scene-folder-separated") {
    const layerSources = input.layers.map((layer) => ({ ...layer.source }));
    return {
      ...exportCutProductionToLayeredPsd({ width: input.width, height: input.height, layers: input.layers, backgroundRgba: paperBg }),
      mode: input.mode,
      includePaperBackground: input.includePaperBackground,
      hasServerAiSource: layerSources.some((source) => source.isServerAi),
      layerSources,
    };
  }
  const colorInputs = input.layers.filter((l) => l.role !== "lineart" && l.role !== "rough-sketch");
  const lineInputs = input.layers.filter((l) => l.role === "lineart");
  const mergedLayers: CutProductionLayer[] = [
    { id: "merged-color", name: "통합 채색", role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba: flattenLayersRgba(input.width, input.height, colorInputs), blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: resolveMergedLayerSource(colorInputs) },
    { id: "merged-lineart", name: "통합 선화", role: "lineart", folder: CUT_PSD_FOLDERS.characterColor, rgba: flattenLayersRgba(input.width, input.height, lineInputs), blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: resolveMergedLayerSource(lineInputs) },
  ];
  const layerSources = mergedLayers.map((layer) => ({ ...layer.source }));
  return {
    ...exportCutProductionToLayeredPsd({ width: input.width, height: input.height, layers: mergedLayers, backgroundRgba: paperBg }),
    mode: input.mode,
    includePaperBackground: input.includePaperBackground,
    hasServerAiSource: layerSources.some((source) => source.isServerAi),
    layerSources,
  };
}

function stripAsciiControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) out += value[i]!;
  }
  return out;
}

function escapeXml(value: string): string {
  return stripAsciiControlChars(value).replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;").replace(/'/gu, "&#39;");
}

// ISO/IEC 18004 Byte-mode QR Code (Version 1~6, Error Correction Level L, Mask 0 -> BCH format bits 0x77c4)
const QR_VER_SPECS: readonly { readonly ver: number; readonly size: number; readonly dataCw: number; readonly ecPerBlock: number; readonly blocks: number; readonly align: readonly number[] }[] = [
  { ver: 1, size: 21, dataCw: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { ver: 2, size: 25, dataCw: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { ver: 3, size: 29, dataCw: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { ver: 4, size: 33, dataCw: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { ver: 5, size: 37, dataCw: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { ver: 6, size: 41, dataCw: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
];
const QR_FORMAT_L_MASK0 = 0x77c4;

function gfMul(a: number, b: number): number {
  let [x, y, res] = [a, b, 0];
  for (let i = 0; i < 8; i += 1) {
    if ((y & 1) !== 0) res ^= x;
    const hi = x & 0x80;
    x = (x << 1) & 0xff;
    if (hi !== 0) x ^= 0x1d;
    y >>= 1;
  }
  return res;
}

function rsRemainder(data: readonly number[], ecLen: number): number[] {
  let gen = [1];
  let root = 1;
  for (let i = 0; i < ecLen; i += 1) {
    const next = new Array<number>(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j += 1) {
      next[j] = (next[j] ?? 0) ^ gen[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(gen[j]!, root);
    }
    gen = next;
    root = gfMul(root, 2);
  }
  const rem = new Array<number>(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem.shift()!;
    rem.push(0);
    for (let j = 0; j < ecLen; j += 1) rem[j] = rem[j]! ^ gfMul(gen[j + 1]!, factor);
  }
  return rem;
}

const QR_MAX_PAYLOAD_BYTES = 134;

function encodeQrMatrixIso18004(text: string): { readonly size: number; readonly modules: readonly Uint8Array[] } {
  const payload = new TextEncoder().encode(text);
  if (payload.length > QR_MAX_PAYLOAD_BYTES) {
    throw new RangeError(
      `QR 초대 URL이 최대 길이(${QR_MAX_PAYLOAD_BYTES}바이트)를 초과했어요 (${payload.length}바이트).`,
    );
  }
  const spec = QR_VER_SPECS.find((s) => payload.length + 2 <= s.dataCw)!;
  const bits: number[] = [0, 1, 0, 0]; // Byte mode indicator (0100)
  for (let b = 7; b >= 0; b -= 1) bits.push((payload.length >> b) & 1);
  for (const byte of payload) for (let b = 7; b >= 0; b -= 1) bits.push((byte >> b) & 1);
  const maxBits = spec.dataCw * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataCws: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) val = (val << 1) | bits[i + b]!;
    dataCws.push(val);
  }
  for (let pad = 0; dataCws.length < spec.dataCw; pad += 1) dataCws.push(pad % 2 === 0 ? 0xec : 0x11);
  const blockDataLen = Math.floor(spec.dataCw / spec.blocks);
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = dataCws.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }
  const finalCws: number[] = [];
  for (let i = 0; i < blockDataLen; i += 1) for (const blk of dataBlocks) finalCws.push(blk[i]!);
  for (let i = 0; i < spec.ecPerBlock; i += 1) for (const blk of ecBlocks) finalCws.push(blk[i]!);

  const n = spec.size;
  const modules = Array.from({ length: n }, () => new Uint8Array(n));
  const isFunc = Array.from({ length: n }, () => new Uint8Array(n));
  const setFunc = (r: number, c: number, dark: boolean) => { if (r >= 0 && r < n && c >= 0 && c < n) { modules[r]![c] = dark ? 1 : 0; isFunc[r]![c] = 1; } };
  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr += 1) for (let dc = -1; dc <= 7; dc += 1) {
      const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
      setFunc(r0 + dr, c0 + dc, dist !== 2 && dist !== 4);
    }
  };
  drawFinder(0, 0); drawFinder(0, n - 7); drawFinder(n - 7, 0);
  for (let i = 0; i < n; i += 1) { if (!isFunc[6]![i]) setFunc(6, i, i % 2 === 0); if (!isFunc[i]![6]) setFunc(i, 6, i % 2 === 0); }
  for (const ar of spec.align) for (const ac of spec.align) {
    if (isFunc[ar]![ac]) continue;
    for (let dr = -2; dr <= 2; dr += 1) for (let dc = -2; dc <= 2; dc += 1) setFunc(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  for (let i = 0; i < 15; i += 1) {
    const bit = ((QR_FORMAT_L_MASK0 >> i) & 1) === 1;
    if (i < 6) setFunc(i, 8, bit); else if (i < 8) setFunc(i + 1, 8, bit); else setFunc(n - 15 + i, 8, bit);
    if (i < 8) setFunc(8, n - 1 - i, bit); else if (i < 9) setFunc(8, 15 - i, bit); else setFunc(8, 14 - i, bit);
  }
  setFunc(n - 8, 8, true); // Dark module (4*v + 9, 8)
  let bitIdx = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step += 1) {
      const upward = ((right + 1) & 2) === 0;
      const r = upward ? n - 1 - step : step;
      for (const c of [right, right - 1]) {
        if (isFunc[r]![c]) continue;
        const cwIdx = bitIdx >> 3;
        const rawBit = cwIdx < finalCws.length ? ((finalCws[cwIdx]! >> (7 - (bitIdx & 7))) & 1) === 1 : false;
        modules[r]![c] = (rawBit !== ((r + c) % 2 === 0)) ? 1 : 0; // Mask 0: (r + c) % 2 === 0
        bitIdx += 1;
      }
    }
  }
  return { size: n, modules };
}

/** 외부 네트워크 없이 태블릿·모바일 카메라로 실제 스캔 가능한 ISO/IEC 18004 QR 초대 카드 SVG를 생성한다. */
export function buildCollaborationQrInviteSvg(input: CollaborationQrInviteInput): string {
  const cleanUrl = stripAsciiControlChars(input.shareUrl).trim() || "https://www.toonstudio.cloud/studio";
  const safeTitle = escapeXml(input.projectTitleKo.trim() || "제목 없는 프로젝트");
  const safeRole = escapeXml(input.roleLabelKo);
  const isLinkOnly = input.roleLabelKo === "기존 권한";
  const qrTitle = isLinkOnly ? "링크 QR" : "협업 초대 QR";
  const urlPreview = escapeXml(cleanUrl.length > 42 ? `${cleanUrl.slice(0, 39)}...` : cleanUrl);
  const { size: grid, modules } = encodeQrMatrixIso18004(cleanUrl);
  const qrBoxPx = 144;
  const cell = Number((qrBoxPx / grid).toFixed(3));
  const [originX, originY] = [Number((160 - (cell * grid) / 2).toFixed(2)), Number((158 - (cell * grid) / 2).toFixed(2))];
  const isFinderCell = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= grid - 7) || (r >= grid - 7 && c < 7);
  let dataPath = "";
  for (let r = 0; r < grid; r += 1) {
    for (let c = 0; c < grid; c += 1) {
      if (isFinderCell(r, c) || modules[r]![c] !== 1) continue;
      dataPath += `M${(originX + c * cell).toFixed(2)},${(originY + r * cell).toFixed(2)}h${cell}v${cell}h-${cell}z`;
    }
  }
  const finders = ([[0, 0], [grid - 7, 0], [0, grid - 7]] as const)
    .map(([fc, fr]) => {
      const [fx, fy] = [Number((originX + fc * cell).toFixed(2)), Number((originY + fr * cell).toFixed(2))];
      return `<rect x="${fx}" y="${fy}" width="${(cell * 7).toFixed(2)}" height="${(cell * 7).toFixed(2)}" fill="#1C2420"/>`
        + `<rect x="${(fx + cell).toFixed(2)}" y="${(fy + cell).toFixed(2)}" width="${(cell * 5).toFixed(2)}" height="${(cell * 5).toFixed(2)}" fill="#FFFFFF"/>`
        + `<rect x="${(fx + cell * 2).toFixed(2)}" y="${(fy + cell * 2).toFixed(2)}" width="${(cell * 3).toFixed(2)}" height="${(cell * 3).toFixed(2)}" fill="#1C2420"/>`;
    })
    .join("");
  const badgeFill = input.roleLabelKo === "편집 가능" ? "#1F4435" : "#EFECE3";
  const badgeText = input.roleLabelKo === "편집 가능" ? "#FAF8F3" : "#1F4435";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="320" height="320" role="img" aria-label="${safeTitle} ${qrTitle} (${safeRole})">`
    + `<title>${safeTitle} - ${safeRole}</title>`
    + `<rect x="4" y="4" width="312" height="312" rx="16" fill="#FAF8F3" stroke="#D9D4C7" stroke-width="2"/>`
    + `<text x="24" y="34" font-family="Pretendard,-apple-system,sans-serif" font-size="15" font-weight="700" fill="#1C2420">${safeTitle}</text>`
    + `<rect x="24" y="42" width="84" height="20" rx="10" fill="${badgeFill}" stroke="#1F4435" stroke-width="1"/>`
    + `<text x="66" y="56" text-anchor="middle" font-family="Pretendard,-apple-system,sans-serif" font-size="11" font-weight="600" fill="${badgeText}">${safeRole}</text>`
    + `<rect x="72" y="70" width="176" height="176" rx="10" fill="#FFFFFF" stroke="#D9D4C7" stroke-width="1.5"/>`
    + `<g data-qr-finders="3">${finders}</g>`
    + `<path data-qr-matrix="true" data-qr-standard="ISO-18004" data-qr-size="${grid}" d="${dataPath}" fill="#1C2420"/>`
    + `<text x="160" y="270" text-anchor="middle" font-family="Pretendard,-apple-system,sans-serif" font-size="11" fill="#4B5550">${urlPreview}</text>`
    + `<text x="160" y="292" text-anchor="middle" font-family="Pretendard,-apple-system,sans-serif" font-size="11" fill="#68726C">${isLinkOnly ? "기존 링크 전달용 · 권한 부여 아님" : "태블릿·모바일 협업 전달용 로컬 초대 카드"}</text>`
    + `</svg>`;
}
