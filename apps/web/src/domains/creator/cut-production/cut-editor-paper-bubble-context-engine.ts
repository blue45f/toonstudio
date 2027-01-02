import {
  assertCutDimensions, assertCutRgbaBuffer, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS,
  type CutProductionLayer, type CutRgb,
} from "./cut-production-types";

import type { BubbleVariant } from "../studio-assets";
import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";

export const PAPER_SUBSTRATE_PRESET_IDS = ["hanji", "watercolor-paper", "newsprint", "manuscript-sheet", "coarse-grain"] as const;
export type PaperSubstratePresetId = (typeof PAPER_SUBSTRATE_PRESET_IDS)[number];
export const PAPER_SUBSTRATE_LABELS: Readonly<Record<PaperSubstratePresetId, string>> = Object.freeze({
  hanji: "한지", "watercolor-paper": "수채화지", newsprint: "신문지", "manuscript-sheet": "원고지", "coarse-grain": "거친 캔버스지",
});
export interface PaperSandwichResult {
  readonly presetId: PaperSubstratePresetId; readonly labelKo: string;
  readonly underlayLayer: CutProductionLayer; readonly grainOverlayLayer: CutProductionLayer;
}

export const DRAWING_ASSIST_QUICK_PRESETS = Object.freeze([
  Object.freeze({ id: "ruler-30cm", labelKo: "30cm 직선 자", descriptionKo: "직선·컷 테두리 스냅 보조" }),
  Object.freeze({ id: "symmetry-vertical", labelKo: "좌우 대칭 자", descriptionKo: "정면 얼굴·소품 수직 대칭 작화" }),
  Object.freeze({ id: "perspective-2pt", labelKo: "2점 투시 자", descriptionKo: "건물·실내 배경 2점 투시 안내" }),
  Object.freeze({ id: "stabilizer-35", labelKo: "손떨림 보정 35%", descriptionKo: "매끄러운 선화 보정 강도 35%" }),
  Object.freeze({ id: "pen-only-mode", labelKo: "펜 입력 전용", descriptionKo: "손바닥 터치 오입력 차단" }),
] as const);
export type DrawingAssistQuickPresetId = (typeof DRAWING_ASSIST_QUICK_PRESETS)[number]["id"];
export interface DrawingAssistConfigSnapshot {
  readonly enabledIds: readonly DrawingAssistQuickPresetId[]; readonly straightRulerEnabled: boolean;
  readonly symmetryMode: "none" | "vertical"; readonly perspectivePoints: 0 | 2;
  readonly stabilizerPercent: number; readonly penOnlyInput: boolean; readonly activeCount: number; readonly summaryKo: string;
}

export const BUBBLE_EMOTION_IDS = ["general", "serious", "action", "severe", "fury", "daily", "comedy", "custom"] as const;
export type BubbleEmotionId = (typeof BUBBLE_EMOTION_IDS)[number];
export const BUBBLE_EMOTION_LABELS: Readonly<Record<BubbleEmotionId, string>> = Object.freeze({
  general: "일반", serious: "진지", action: "액션", severe: "심각", fury: "격노", daily: "일상", comedy: "코미디", custom: "사용자 지정",
});
export interface BubbleEmotionGeometryParams {
  readonly numPoints: number; readonly sharpness: number; readonly dynamic: number; readonly needleSpace: number;
  readonly length: number; readonly thickness: number; readonly numCurves: number; readonly convexity: number;
}
export const BUBBLE_EMOTION_GEOMETRY_PRESETS: Readonly<Record<BubbleEmotionId, BubbleEmotionGeometryParams>> = Object.freeze({
  general: Object.freeze({ numPoints: 24, sharpness: 0.04, dynamic: 0.02, needleSpace: 0.5, length: 0.12, thickness: 2, numCurves: 0, convexity: 0.25 }),
  serious: Object.freeze({ numPoints: 16, sharpness: 0.18, dynamic: 0.05, needleSpace: 0.65, length: 0.16, thickness: 3, numCurves: 0, convexity: -0.05 }),
  action: Object.freeze({ numPoints: 22, sharpness: 0.78, dynamic: 0.28, needleSpace: 0.42, length: 0.34, thickness: 3.2, numCurves: 0, convexity: -0.35 }),
  severe: Object.freeze({ numPoints: 34, sharpness: 0.52, dynamic: 0.42, needleSpace: 0.3, length: 0.22, thickness: 2.6, numCurves: 14, convexity: -0.2 }),
  fury: Object.freeze({ numPoints: 26, sharpness: 0.96, dynamic: 0.36, needleSpace: 0.35, length: 0.44, thickness: 3.8, numCurves: 0, convexity: -0.65 }),
  daily: Object.freeze({ numPoints: 20, sharpness: 0.02, dynamic: 0.06, needleSpace: 0.6, length: 0.1, thickness: 1.8, numCurves: 4, convexity: 0.45 }),
  comedy: Object.freeze({ numPoints: 28, sharpness: 0.12, dynamic: 0.18, needleSpace: 0.55, length: 0.22, thickness: 2.4, numCurves: 12, convexity: 0.75 }),
  custom: Object.freeze({ numPoints: 20, sharpness: 0.25, dynamic: 0.12, needleSpace: 0.5, length: 0.2, thickness: 2.2, numCurves: 4, convexity: 0.1 }),
});

export type JoinedBubbleSfxStyle = "round-bubble" | "brush-pen" | "thriller-slash" | "horror-drip";
export type QuickActionCostLane = "local-free" | "cloud-free" | "byok";
export type SelectionContextMode = "empty-create" | "single-edit" | "multi-ref-compose";
export interface SelectionQuickAction { readonly id: string; readonly labelKo: string; readonly descriptionKo: string; readonly costLane: QuickActionCostLane; }
export interface SelectionContextQuickActionsResult { readonly mode: SelectionContextMode; readonly summaryKo: string; readonly actions: readonly SelectionQuickAction[]; }

export const QUICK_EFFECT_OVERLAY_IDS = [
  "focus-lines", "speed-lines", "fall-lines", "flash-burst",
  "screentone-10", "screentone-30", "screentone-60", "soft-bloom", "film-grain",
] as const;
export type QuickEffectOverlayId = (typeof QUICK_EFFECT_OVERLAY_IDS)[number];
export const QUICK_EFFECT_OVERLAY_LABELS: Readonly<Record<QuickEffectOverlayId, string>> = Object.freeze({
  "focus-lines": "집중선", "speed-lines": "스피드선", "fall-lines": "낙하선", "flash-burst": "섬광 버스트",
  "screentone-10": "망점 10%", "screentone-30": "망점 30%", "screentone-60": "망점 60%", "soft-bloom": "부드러운 빛번짐", "film-grain": "필름 입자",
});

const PAPER_BASE_RGB: Readonly<Record<PaperSubstratePresetId, CutRgb>> = Object.freeze({
  hanji: { r: 246, g: 240, b: 226 }, "watercolor-paper": { r: 251, g: 247, b: 238 },
  newsprint: { r: 231, g: 227, b: 215 }, "manuscript-sheet": { r: 252, g: 250, b: 244 }, "coarse-grain": { r: 242, g: 235, b: 221 },
});
const EMOTION_TO_VARIANT: Readonly<Record<BubbleEmotionId, BubbleVariant>> = Object.freeze({
  general: "speech", serious: "box", action: "shout", severe: "scared", fury: "angry", daily: "speech", comedy: "cloud-soft", custom: "speech",
});

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const CUT_HEADER_RE = /^\s*(\[?\s*(?:컷|CUT|장면|SCENE)\s*#?\s*(\d+)\s*\]?.*)$/iu;
const STAGE_LINE_RE = /^\s*(?:\(|\[|배경\s*:|지문\s*:|효과음\s*:|#)/u;
const SPEAKER_LINE_RE = /^(\s*[^:\n]{1,20}\s*:\s*)(.*)$/u;
const clampByte = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round(v))) : 0);
const clampNum = (v: number, min: number, max: number, fb: number): number => (Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb);
const roundTo = (v: number, d: number): number => { const f = 10 ** d; return Math.round(v * f) / f; };
const luma = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;
const setPx = (d: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number): void => {
  d[i] = clampByte(r); d[i + 1] = clampByte(g); d[i + 2] = clampByte(b); d[i + 3] = clampByte(a);
};
const hashNoise = (x: number, y: number, seed: number): number => {
  const n = Math.imul(x + 37, 374761393) ^ Math.imul(y + 91, 668265263) ^ Math.imul(seed, 2246822519);
  return (((n ^ (n >>> 13)) >>> 0) % 1000) / 1000;
};
const qa = (id: string, labelKo: string, descriptionKo: string, costLane: QuickActionCostLane): SelectionQuickAction =>
  ({ id, labelKo, descriptionKo, costLane });

let sfxIdSeq = 0;

/** 바탕지(underlay)와 곱하기 종이결(grain overlay) 2층 종이 깔기 레이어 쌍을 만든다. */
export function buildPaperSandwichLayers(
  width: number, height: number, presetId: PaperSubstratePresetId, intensity01 = 0.65,
): PaperSandwichResult {
  assertCutDimensions(width, height);
  const labelKo = PAPER_SUBSTRATE_LABELS[presetId];
  if (!labelKo) throw new RangeError(`지원하지 않는 종이 질감이에요: ${String(presetId)}`);
  const intensity = clamp01(intensity01); const base = PAPER_BASE_RGB[presetId];
  const underlayBuf = createCutRgbaBuffer(width, height); const grainBuf = createCutRgbaBuffer(width, height);
  const [mx0, mx1, my0, my1] = [Math.floor(width * 0.08), Math.floor(width * 0.92), Math.floor(height * 0.08), Math.floor(height * 0.92)];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 4; const n = hashNoise(x, y, presetId.length * 19);
    let delta = (n - 0.5) * 10; let grain: number;
    if (presetId === "hanji") {
      const f = Math.sin(x * 0.45 + y * 0.18 + n * 2.4) * 0.5 + 0.5; delta = (f - 0.5) * 14; grain = 246 - (f * 18 + n * 16) * intensity;
    } else if (presetId === "watercolor-paper") {
      const d = Math.sin(x * 0.55) * Math.cos(y * 0.55); delta = d * 8; grain = 247 - ((d * 0.5 + 0.5) * 22 + n * 10) * intensity;
    } else if (presetId === "newsprint") {
      grain = 238 - (((x + y) % 3 === 0 ? 12 : 0) + n * 26) * intensity;
    } else if (presetId === "manuscript-sheet") {
      if (x === mx0 || x === mx1 || y === my0 || y === my1) setPx(underlayBuf.data, i, 178, 212, 224, 255);
      grain = 250 - n * 14 * intensity;
    } else {
      const w = (x % 4 === 0 || y % 4 === 0) ? 18 : 0; delta = (n - 0.5) * 16 - w * 0.35; grain = 242 - (w + n * 28) * intensity;
    }
    if (underlayBuf.data[i + 3] === 0) setPx(underlayBuf.data, i, base.r + delta, base.g + delta * 0.95, base.b + delta * 0.85, 255);
    const gByte = clampByte(grain); setPx(grainBuf.data, i, gByte, gByte - 2, gByte - 5, 90 + intensity * 145);
  }
  return {
    presetId, labelKo,
    underlayLayer: { id: `paper-sandwich-underlay-${presetId}`, name: `${labelKo} 바탕지`, role: "background", folder: CUT_PSD_FOLDERS.backgroundCrowd, rgba: underlayBuf, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false } },
    grainOverlayLayer: { id: `paper-sandwich-grain-${presetId}`, name: `${labelKo} 종이결 오버레이`, role: "foreground-fx", folder: CUT_PSD_FOLDERS.foregroundFx, rgba: grainBuf, blendMode: "multiply", opacity: roundTo(0.25 + intensity * 0.55, 3), clipBelow: false, visible: true, source: { isServerAi: false } },
  };
}

export function isPaperSandwichElement(el: El | null | undefined): boolean {
  if (!el) return false;
  if (el.id.includes("paper-sandwich-") || el.groupId === "paper-sandwich" || el.psdGroupId === "paper-sandwich") return true;
  const name = el.name ?? "";
  return name.includes("바탕지") || name.includes("종이결 오버레이") || name.includes("종이 깔기");
}

export function getPaperLayerDrawGuardMessage(selectedEl: El | null | undefined): string | null {
  return isPaperSandwichElement(selectedEl) ? "종이 질감 레이어에는 직접 그릴 수 없어요. 선화나 채색 레이어를 선택한 뒤 그려 주세요." : null;
}

export function buildDrawingAssistConfigSnapshot(enabledIds: readonly DrawingAssistQuickPresetId[]): DrawingAssistConfigSnapshot {
  const validSet = new Set<DrawingAssistQuickPresetId>(DRAWING_ASSIST_QUICK_PRESETS.map((p) => p.id));
  const unique = [...new Set(enabledIds.filter((id): id is DrawingAssistQuickPresetId => validSet.has(id)))];
  const has = (id: DrawingAssistQuickPresetId): boolean => unique.includes(id);
  const labels = DRAWING_ASSIST_QUICK_PRESETS.filter((p) => has(p.id)).map((p) => p.labelKo);
  return {
    enabledIds: unique, straightRulerEnabled: has("ruler-30cm"), symmetryMode: has("symmetry-vertical") ? "vertical" : "none",
    perspectivePoints: has("perspective-2pt") ? 2 : 0, stabilizerPercent: has("stabilizer-35") ? 35 : 0,
    penOnlyInput: has("pen-only-mode"), activeCount: unique.length,
    summaryKo: labels.length > 0 ? `활성 작화 보조: ${labels.join(" · ")}` : "활성 작화 보조 없음",
  };
}

/** 8개 형태 매개변수로 요소 로컬 좌표계(0..width, 0..height) 안에 꼭 맞는 감정 말풍선 폴리곤을 생성한다. */
export function buildParametricEmotionBubblePolygon(width: number, height: number, params: BubbleEmotionGeometryParams): number[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new RangeError("말풍선 크기는 0보다 큰 유한한 숫자여야 해요.");
  const numPoints = Math.round(clampNum(params.numPoints, 6, 48, 20));
  const sharpness = clamp01(params.sharpness); const dynamic = clamp01(params.dynamic);
  const needleSpace = clamp01(params.needleSpace); const length = clampNum(params.length, 0.05, 0.65, 0.2);
  const numCurves = Math.round(clampNum(params.numCurves, 0, 24, 0)); const convexity = clampNum(params.convexity, -1, 1, 0);
  const count = sharpness > 0.3 ? Math.max(12, numPoints * 2) : Math.max(8, numPoints);
  const cx = width * 0.5; const cy = height * 0.5;
  const rx = Math.max(2, cx - Math.min(width, height) * 0.04); const ry = Math.max(2, cy - Math.min(width, height) * 0.04);
  const coords: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const isPeak = i % 2 === 0;
    const theta = (i / count) * Math.PI * 2 + (sharpness > 0.3 && !isPeak ? (needleSpace - 0.5) * (Math.PI / count) * 0.7 : 0);
    const spikeTerm = sharpness > 0.3 ? (isPeak ? 1 : 1 - length * sharpness * (0.65 + (1 - convexity) * 0.2)) : 1 - length * sharpness * 0.25 * (isPeak ? 0 : 1);
    const curveTerm = numCurves > 0 ? 1 + Math.abs(Math.sin(theta * numCurves * 0.5)) * length * 0.45 * (convexity >= 0 ? 1 : -0.75) : 1 + Math.cos(theta * 2) * convexity * 0.04;
    const scale = clampNum(spikeTerm * curveTerm * (1 + (hashNoise(i * 13, numPoints, Math.round(sharpness * 100)) - 0.5) * dynamic * 0.26), 0.32, 1.0, 0.85);
    coords.push(roundTo(clampNum(cx + Math.cos(theta) * rx * scale, 0, width, cx), 2), roundTo(clampNum(cy + Math.sin(theta) * ry * scale, 0, height, cy), 2));
  }
  return coords;
}

export function applyEmotionGeometryToBubble(
  bubble: BubbleEl, emotionId: BubbleEmotionId, overrides?: Partial<BubbleEmotionGeometryParams>,
): BubbleEl {
  const base = BUBBLE_EMOTION_GEOMETRY_PRESETS[emotionId];
  if (!base) throw new RangeError(`지원하지 않는 말풍선 감정 프리셋이에요: ${String(emotionId)}`);
  const merged: BubbleEmotionGeometryParams = { ...base, ...overrides };
  const outlineStyle = emotionId === "severe" ? "rough" : emotionId === "comedy" ? "wobbly" : undefined;
  const { outlineStyle: _prevOutline, ...restBubble } = bubble;
  return {
    ...restBubble, variant: emotionId === "custom" ? bubble.variant : EMOTION_TO_VARIANT[emotionId],
    strokeWidth: roundTo(clampNum(merged.thickness, 1, 12, 2), 2),
    customShapePoints: buildParametricEmotionBubblePolygon(bubble.width, bubble.height, merged),
    ...(outlineStyle ? { outlineStyle } : {}),
  };
}

/** 두 말풍선을 하나의 연결(이중) 말풍선 요소로 병합한다. */
export function mergeSpeechBubblesToConnectedElement(b1: BubbleEl, b2: BubbleEl): BubbleEl {
  const minX = Math.min(b1.x, b2.x); const minY = Math.min(b1.y, b2.y);
  const width = Math.max(24, roundTo(Math.max(b1.x + b1.width, b2.x + b2.width) - minX, 2));
  const height = Math.max(24, roundTo(Math.max(b1.y + b1.height, b2.y + b2.height) - minY, 2));
  const polygon = buildParametricEmotionBubblePolygon(width, height, {
    numPoints: 24, sharpness: 0.06, dynamic: 0.02, needleSpace: 0.5, length: 0.14, thickness: b1.strokeWidth ?? 2, numCurves: 2, convexity: 0.35,
  });
  return {
    ...b1, id: `merged-${b1.id}-${b2.id}`, variant: "double", text: [b1.text.trim(), b2.text.trim()].filter(Boolean).join("\n\n"),
    x: roundTo(minX, 2), y: roundTo(minY, 2), width, height, customShapePoints: polygon,
  };
}

/** 연결된 말풍선을 두 개의 독립 편집 가능한 말풍선으로 다시 분리한다. */
export function splitConnectedSpeechBubble(merged: BubbleEl): [BubbleEl, BubbleEl] {
  const raw = merged.text; let textA: string; let textB: string;
  const paraIdx = raw.indexOf("\n\n");
  if (paraIdx >= 0) { textA = raw.slice(0, paraIdx).trim(); textB = raw.slice(paraIdx + 2).trim(); }
  else if (raw.includes("\n")) { const lines = raw.split("\n"); const m = Math.ceil(lines.length / 2); textA = lines.slice(0, m).join("\n").trim(); textB = lines.slice(m).join("\n").trim(); }
  else { const words = raw.trim().split(/\s+/u).filter(Boolean); const m = Math.ceil(words.length / 2); textA = words.slice(0, m).join(" "); textB = words.slice(m).join(" "); }
  const horiz = merged.width >= merged.height * 1.15; const gap = 8;
  const partW = horiz ? Math.max(20, roundTo((merged.width - gap) * 0.5, 2)) : merged.width;
  const partH = horiz ? merged.height : Math.max(20, roundTo((merged.height - gap) * 0.5, 2));
  const { customShapePoints: _dropped, ...rest } = merged;
  const base: BubbleEl = { ...rest, variant: merged.variant === "double" ? "speech" : merged.variant };
  return [
    { ...base, id: `${merged.id}-part-a`, text: textA, width: partW, height: partH },
    { ...base, id: `${merged.id}-part-b`, text: textB, x: horiz ? roundTo(merged.x + partW + gap, 2) : merged.x, y: horiz ? merged.y : roundTo(merged.y + partH + gap, 2), width: partW, height: partH },
  ];
}

/** 시각적 행 클러스터링으로 좌→우, 위→아래 읽기 순서로 결정론적으로 정렬한다. */
function sortByVisualReadingOrder<T extends { readonly id: string; readonly x: number; readonly y: number }>(
  items: readonly T[],
  rowTolerance: number,
): T[] {
  if (items.length <= 1) return [...items];
  const coord = (v: number): number => (Number.isFinite(v) ? v : 0);
  const byXYId = (a: T, b: T): number =>
    coord(a.x) - coord(b.x) || coord(a.y) - coord(b.y) || a.id.localeCompare(b.id);
  const byY = [...items].sort((a, b) => coord(a.y) - coord(b.y) || coord(a.x) - coord(b.x) || a.id.localeCompare(b.id));
  const sorted: T[] = [];
  let row: T[] = [byY[0]!];
  let rowAnchorY = coord(byY[0]!.y);
  for (let i = 1; i < byY.length; i += 1) {
    const item = byY[i]!;
    const itemY = coord(item.y);
    if (itemY - rowAnchorY <= rowTolerance) {
      row.push(item);
    } else {
      row.sort(byXYId);
      sorted.push(...row);
      row = [item];
      rowAnchorY = itemY;
    }
  }
  row.sort(byXYId);
  sorted.push(...row);
  return sorted;
}

/** 캔버스에서 편집한 말풍선 대사를 기존 대본의 컷 구조와 화자 접두를 유지하며 양방향 동기화한다. */
export function syncCanvasBubbleEditsBackToScript(
  scriptText: string,
  frames: readonly FrameEl[],
  bubbles: readonly (BubbleEl & { readonly hidden?: boolean; readonly frameClipId?: string })[],
): string {
  const sortedFrames = sortByVisualReadingOrder(frames, 20);
  const visibleBubbles = sortByVisualReadingOrder(
    bubbles.filter((b) => !b.hidden && b.text.trim().length > 0),
    12,
  );
  const perCut = new Map<number, string[]>();
  for (const b of visibleBubbles) {
    let cutNo = 1;
    if (sortedFrames.length > 0) {
      const cx = b.x + b.width * 0.5; const cy = b.y + b.height * 0.5;
      const idx = b.frameClipId ? sortedFrames.findIndex((f) => f.id === b.frameClipId) : sortedFrames.findIndex((f) => cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height);
      if (idx >= 0) cutNo = idx + 1;
      else continue;
    }
    perCut.set(cutNo, [...(perCut.get(cutNo) ?? []), b.text.trim().replace(/\s*\n+\s*/gu, " / ")]);
  }
  if (!perCut.size) return scriptText;
  const lines = scriptText.replace(/\r\n/gu, "\n").split("\n");
  if (!lines.some((line) => CUT_HEADER_RE.test(line))) {
    if (scriptText.trim()) return scriptText;
    const total = Math.max(sortedFrames.length, ...perCut.keys(), 1);
    return Array.from({ length: total }, (_, idx) => [`[컷 ${idx + 1}]`, ...(perCut.get(idx + 1) ?? [])].join("\n")).join("\n\n").trim();
  }
  const out: string[] = []; const seenCuts = new Set<number>(); let currentCut: number | null = null; let cursor = 0;
  const flush = () => { if (currentCut === null) return; const l = perCut.get(currentCut) ?? []; while (cursor < l.length) out.push(l[cursor++]!); };
  for (const line of lines) {
    const hm = CUT_HEADER_RE.exec(line);
    if (hm) { flush(); currentCut = Number.parseInt(hm[2]!, 10); seenCuts.add(currentCut); cursor = 0; out.push(line); continue; }
    if (currentCut === null || line.trim() === "" || STAGE_LINE_RE.test(line)) { out.push(line); continue; }
    const list = perCut.get(currentCut) ?? [];
    const sm = SPEAKER_LINE_RE.exec(line);
    if (sm && cursor < list.length) {
      const nextText = list[cursor++]!;
      out.push(!SPEAKER_LINE_RE.test(nextText) ? `${sm[1]}${nextText}` : nextText);
    } else out.push(line);
  }
  flush();
  for (const [cutNo, list] of [...perCut.entries()].sort((a, b) => a[0] - b[0])) {
    if (!seenCuts.has(cutNo) && list.length > 0) { if (out.length > 0 && out[out.length - 1] !== "") out.push(""); out.push(`[컷 ${cutNo}]`, ...list); }
  }
  return out.join("\n").trim();
}

export const removeAllDialogueBubbles = (elements: readonly El[]): El[] => elements.filter((el) => el.type !== "bubble");

export function applyGlobalFrameCutBorder(
  elements: readonly El[],
  options: { readonly enabled: boolean; readonly strokeWidthPx: number; readonly strokeHex?: string },
): El[] {
  const strokeHex = options.strokeHex && HEX_RE.test(options.strokeHex.trim()) ? options.strokeHex.trim().toUpperCase() : undefined;
  const strokeWidth = options.enabled ? roundTo(clampNum(options.strokeWidthPx, 0.5, 24, 2), 2) : 0;
  return elements.map((el) => (el.type === "frame" ? { ...el, strokeWidth, ...(strokeHex ? { stroke: strokeHex } : {}) } : el));
}

export function buildJoinedBubbleSfxTextElement(input: {
  readonly text: string; readonly style: JoinedBubbleSfxStyle; readonly x: number; readonly y: number;
}): TextEl {
  sfxIdSeq += 1;
  const text = input.text.trim() || "쾅!";
  const presets: Record<JoinedBubbleSfxStyle, Partial<TextEl>> = {
    "round-bubble": { fontSize: 52, fill: "#FF5A5F", stroke: "#FFFFFF", strokeWidth: 10, paintOrder: "stroke", letterSpacing: -3, fontStyle: "bold", font: "Pretendard, sans-serif", shadowColor: "#1E1C24", shadowBlur: 4, shadowOffsetX: 2, shadowOffsetY: 3, shadowOpacity: 0.45, rotation: -3 },
    "brush-pen": { fontSize: 58, fill: "#18181B", stroke: "#FFFFFF", strokeWidth: 7, paintOrder: "stroke", letterSpacing: -2, fontStyle: "bold italic", font: "Gungsuh, serif", skewX: -8, rotation: -4 },
    "thriller-slash": { fontSize: 56, fill: "#E11D48", stroke: "#09090B", strokeWidth: 8, paintOrder: "stroke", letterSpacing: -4, fontStyle: "bold italic", font: "Pretendard, sans-serif", skewX: -14, rotation: -7 },
    "horror-drip": { fontSize: 54, fill: "#1C1917", stroke: "#7F1D1D", strokeWidth: 6, paintOrder: "stroke", letterSpacing: -1, fontStyle: "bold", font: "Batang, serif", textVerticalRatio: 128, shadowColor: "#450A0A", shadowBlur: 10, shadowOffsetX: 0, shadowOffsetY: 6, shadowOpacity: 0.65, rotation: 2 },
  };
  const cfg = presets[input.style]; const fontSize = cfg.fontSize ?? 52;
  return {
    id: `sfx-joined-${input.style}-${sfxIdSeq}`, type: "text", text, x: roundTo(input.x, 2), y: roundTo(input.y, 2),
    width: Math.max(96, Math.round(text.length * fontSize * 0.95)), fontSize, fill: cfg.fill ?? "#18181B",
    rotation: cfg.rotation ?? 0, sfxPresetId: `joined-${input.style}`, ...cfg,
  };
}

/** 현재 캔버스 선택 상태(빈 캔버스 / 단일 요소 / 다중 요소)에 맞춘 문맥 빠른 작업과 비용 레인을 계산한다. */
export function resolveSelectionContextQuickActions(selectedElements: readonly El[]): SelectionContextQuickActionsResult {
  if (selectedElements.length === 0) {
    return {
      mode: "empty-create", summaryKo: "빈 캔버스: 새 컷 초안·종이 질감·말풍선을 바로 추가할 수 있어요.",
      actions: [
        qa("create-cut-draft", "컷 초안 생성", "포즈와 구도로 로컬 컷 러프 생성", "local-free"),
        qa("add-paper-sandwich", "종이 질감 깔기", "바탕지와 곱하기 종이결 2층 적용", "local-free"),
        qa("add-emotion-bubble", "감정 말풍선 추가", "8종 감정 프리셋 말풍선 배치", "local-free"),
        qa("add-joined-sfx", "이어진 효과음 넣기", "외곽선 결합형 효과음 텍스트 삽입", "local-free"),
        qa("generate-bg-byok", "배경 장면 생성", "사용자 키로 상세 배경 렌더링", "byok"),
      ],
    };
  }
  if (selectedElements.length === 1) {
    const el = selectedElements[0]!;
    if (el.type === "bubble") {
      return {
        mode: "single-edit", summaryKo: "말풍선 1개 선택됨: 감정 형태 변경과 대본 동기화를 실행할 수 있어요.",
        actions: [
          qa("bubble-emotion-shape", "감정 형태 바꾸기", "8종 감정 매개변수 폴리곤 적용", "local-free"),
          qa("sync-bubble-script", "대본에 대사 반영", "편집한 대사를 대본 컷에 동기화", "local-free"),
          qa("polish-dialogue-cloud", "대사 톤 다듬기", "무료 클라우드 텍스트 보조 제안", "cloud-free"),
        ],
      };
    }
    if (el.type === "frame") {
      return {
        mode: "single-edit", summaryKo: "컷 프레임 1개 선택됨: 테두리 정리와 연출 효과를 적용할 수 있어요.",
        actions: [
          qa("frame-global-border", "전역 컷 테두리 맞추기", "페이지 전체 컷 선 두께·색 통일", "local-free"),
          qa("frame-quick-effect", "9종 연출 효과 얹기", "집중선·망점·빛번짐 즉시 생성", "local-free"),
          qa("frame-style-swap", "컷 스타일 일괄 교체", "선택 프레임의 색감과 인물 갱신", "local-free"),
        ],
      };
    }
    return {
      mode: "single-edit", summaryKo: "요소 1개 선택됨: 핀 채색·화풍 적용·효과 오버레이로 편집할 수 있어요.",
      actions: [
        qa("multicolor-pin-fill", "다중 핀 자동 채색", "A~F 핀과 먹선 장벽으로 분리 채색", "local-free"),
        qa("apply-art-style", "커스텀 화풍 입히기", "구도와 출처를 유지하며 색감 변환", "local-free"),
        qa("add-quick-effect", "9종 효과 오버레이", "집중선·스피드선·망점·필름 입자 추가", "local-free"),
        qa("refine-detail-byok", "고해상도 마감 보정", "사용자 키 기반 상세 보정 실행", "byok"),
      ],
    };
  }
  const hasTwoBubbles = selectedElements.filter((el) => el.type === "bubble").length >= 2;
  return {
    mode: "multi-ref-compose", summaryKo: `요소 ${selectedElements.length}개 선택됨: 다중 참조 합성·화풍 학습·조명 정합을 실행할 수 있어요.`,
    actions: [
      ...(hasTwoBubbles ? [qa("merge-bubbles", "말풍선 하나로 합치기", "선택한 두 말풍선을 연결형으로 병합", "local-free")] : []),
      qa("learn-custom-style", "참고 이미지로 화풍 학습", "최대 3장에서 색감·먹선·대비 추출", "local-free"),
      qa("harmonize-fg-bg", "전경·배경 조명 맞추기", "배경 환경광에 전경 톤 자동 정합", "local-free"),
      qa("propagate-cut-swap", "선택 컷 일괄 교체", "스타일·인물 변경을 컷 전체로 전파", "local-free"),
      qa("compose-multi-ref-byok", "다중 참조 컷 합성", "선택 레퍼런스 기반 새 컷 생성", "byok"),
    ],
  };
}

/** 9종 즉시 연출 오버레이(집중선·스피드선·낙하선·섬광·망점 3단·빛번짐·필름 입자)를 로컬 절차 생성한다. */
export function generateQuickEffectOverlayLayer(width: number, height: number, kind: QuickEffectOverlayId): CutProductionLayer {
  assertCutDimensions(width, height);
  const labelKo = QUICK_EFFECT_OVERLAY_LABELS[kind];
  if (!labelKo) throw new RangeError(`지원하지 않는 효과 오버레이예요: ${String(kind)}`);
  const buf = createCutRgbaBuffer(width, height);
  const cx = width * 0.5; const cy = height * 0.5; const maxR = Math.hypot(cx, cy) || 1;
  const blendMode: CutProductionLayer["blendMode"] = kind === "flash-burst" || kind === "soft-bloom" ? "screen" : kind === "film-grain" ? "overlay" : "multiply";
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 4;
    if (kind === "focus-lines") {
      const r = Math.hypot(x - cx, y - cy) / maxR;
      if (r > 0.36 && Math.abs(Math.sin(Math.atan2(y - cy, x - cx) * 28)) > 0.88) setPx(buf.data, i, 24, 24, 30, (r - 0.36) * 320);
    } else if (kind === "speed-lines") {
      if (hashNoise(0, y, 71) > 0.72) setPx(buf.data, i, 28, 28, 36, (0.25 + Math.abs(x / Math.max(1, width - 1) - 0.5) * 1.5) * 195);
    } else if (kind === "fall-lines") {
      if (hashNoise(x, 0, 89) > 0.72) setPx(buf.data, i, 32, 34, 44, (0.2 + (y / Math.max(1, height - 1)) * 0.8) * 185);
    } else if (kind === "flash-burst") {
      const r = Math.hypot(x - cx, y - cy) / maxR; const burst = Math.pow(Math.abs(Math.cos(Math.atan2(y - cy, x - cx) * 10)), 4);
      setPx(buf.data, i, 255, 248, 224, clamp01((1 - r * 0.82) * (0.4 + burst * 0.6)) * 235);
    } else if (kind === "screentone-10" || kind === "screentone-30" || kind === "screentone-60") {
      const rad = kind === "screentone-10" ? 0.9 : kind === "screentone-30" ? 1.55 : 2.15;
      if (Math.hypot((x % 5) - 2, (y % 5) - 2) <= rad) setPx(buf.data, i, 26, 26, 32, 210);
    } else if (kind === "soft-bloom") {
      const f = clamp01(1 - Math.hypot(x - cx, y - cy) / maxR); setPx(buf.data, i, 255, 236, 214, f * f * 180);
    } else {
      const g = clampByte(96 + hashNoise(x, y, 131) * 120); setPx(buf.data, i, g, g, g, 115);
    }
  }
  return {
    id: `quick-fx-${kind}`, name: labelKo, role: "foreground-fx", folder: CUT_PSD_FOLDERS.foregroundFx,
    rgba: buf, blendMode, opacity: 0.9, clipBelow: false, visible: true, source: { isServerAi: false },
  };
}

/** 배경 레이어의 평균 환경광 색조와 밝기에 맞춰 전경 레이어를 정합하며 fgLayer.source를 보존한다. */
export function harmonizeForegroundToBackgroundLighting(
  fgLayer: CutProductionLayer, bgLayer: CutProductionLayer, strength01 = 0.55,
): CutProductionLayer {
  assertCutRgbaBuffer(fgLayer.rgba); assertCutRgbaBuffer(bgLayer.rgba);
  const strength = clamp01(strength01);
  let [bgR, bgG, bgB, bgCount, fgLumSum, fgCount] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < bgLayer.rgba.data.length; i += 4) if (bgLayer.rgba.data[i + 3]! >= 16) { bgR += bgLayer.rgba.data[i]!; bgG += bgLayer.rgba.data[i + 1]!; bgB += bgLayer.rgba.data[i + 2]!; bgCount += 1; }
  for (let i = 0; i < fgLayer.rgba.data.length; i += 4) if (fgLayer.rgba.data[i + 3]! >= 16) { fgLumSum += luma(fgLayer.rgba.data[i]!, fgLayer.rgba.data[i + 1]!, fgLayer.rgba.data[i + 2]!); fgCount += 1; }
  const ambR = bgCount > 0 ? bgR / bgCount : 128; const ambG = bgCount > 0 ? bgG / bgCount : 128; const ambB = bgCount > 0 ? bgB / bgCount : 128;
  const lumDelta = (luma(ambR, ambG, ambB) - (fgCount > 0 ? fgLumSum / fgCount : 128)) * strength * 0.42;
  const out = createCutRgbaBuffer(fgLayer.rgba.width, fgLayer.rgba.height); const w = strength * 0.55;
  for (let i = 0; i < fgLayer.rgba.data.length; i += 4) {
    const a = fgLayer.rgba.data[i + 3]!; if (a === 0) continue;
    const r = fgLayer.rgba.data[i]!; const g = fgLayer.rgba.data[i + 1]!; const b = fgLayer.rgba.data[i + 2]!;
    setPx(out.data, i, r * (1 - w) + (r * (0.45 + (ambR / 255) * 0.85) * 0.7 + ambR * 0.3) * w + lumDelta, g * (1 - w) + (g * (0.45 + (ambG / 255) * 0.85) * 0.7 + ambG * 0.3) * w + lumDelta, b * (1 - w) + (b * (0.45 + (ambB / 255) * 0.85) * 0.7 + ambB * 0.3) * w + lumDelta, a);
  }
  return { ...fgLayer, rgba: out, source: { ...fgLayer.source } };
}
