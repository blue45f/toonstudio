import { sha256HexPortable } from "../studio-sha256";
import type { BubbleEl, DrawEl, El, FrameEl } from "../studio-element-model";
import { assertCutRgbaBuffer, clamp01, type CutLightingMood, type CutRgbaBuffer } from "./cut-production-types";

export type RoughStoryboardShotType = "extreme-closeup" | "bust-shot" | "two-shot" | "full-shot" | "high-angle" | "low-angle";
export type RoughStoryboardLensId = "ultra-wide" | "wide" | "standard" | "telephoto";
export type RoughStoryboardCameraAngle = "low" | "eye" | "high";
export interface RoughStoryboardAnalysisResult {
  readonly shotType: RoughStoryboardShotType; readonly estimatedSubjectCount: number; readonly horizonYRatio: number;
  readonly tensionScore: number; readonly recommendedLensId: RoughStoryboardLensId;
  readonly recommendedCameraAngle: RoughStoryboardCameraAngle; readonly recommendedMood: CutLightingMood; readonly summaryKo: string;
}
export type MannequinTargetHand = "left" | "right" | "both";
export type MannequinPatchJointName = "spine" | "head" | "shoulderL" | "shoulderR" | "elbowL" | "elbowR" | "hipL" | "hipR" | "kneeL" | "kneeR";
export type JointRotationEulerDeg = readonly [number, number, number];
export type MannequinJointRotationPatch = Readonly<Record<MannequinPatchJointName, JointRotationEulerDeg>>;
export interface MannequinFingerCurls { readonly thumb: number; readonly index: number; readonly middle: number; readonly ring: number; readonly pinky: number }
export type DetectedHandPoseKind = "open" | "fist" | "pointing" | "relaxed";
export interface MannequinPoseAndHandExtractionResult {
  readonly targetHand: MannequinTargetHand; readonly torsoTiltDeg: number; readonly jointRotationsDeg: MannequinJointRotationPatch;
  readonly handCurls: { readonly left?: MannequinFingerCurls; readonly right?: MannequinFingerCurls };
  readonly detectedHandKind: DetectedHandPoseKind; readonly confidence: number; readonly summaryKo: string;
}
export type ScrollDropoffRiskKind = "dialogue-wall" | "monotonous-height" | "cramped-gutter" | "flat-opening";
export interface ScrollDropoffRisk {
  readonly id: string; readonly kind: ScrollDropoffRiskKind; readonly severity: "high" | "medium";
  readonly frameId: string; readonly relatedFrameIds?: readonly string[]; readonly yPx: number; readonly messageKo: string;
}
export interface EpisodeScrollRetentionReport {
  readonly frameCount: number; readonly totalScrollPx: number; readonly firstThreeScrollHookScore: number;
  readonly cliffhangerScore: number; readonly dropoffRisks: readonly ScrollDropoffRisk[]; readonly summaryKo: string;
}
export interface SeriesBibleStylePreset { readonly id: string; readonly labelKo: string; readonly paletteHexes: readonly string[]; readonly lineWeightPx: number }
export interface SeriesBibleAssetSlot { readonly id: string; readonly category: string; readonly name: string; readonly descriptionKo: string }
export interface SeriesBibleProvenanceSummary {
  readonly localProceduralCount: number; readonly serverAiCount: number; readonly byokAiCount: number;
  readonly unknownRightsCount: number; readonly summaryKo: string;
}
export interface SeriesBibleBundle {
  readonly bundleKind: "toonstudio-series-bible"; readonly formatRevision: 1; readonly seriesTitleKo: string;
  readonly mannequinBodyPresetId: string; readonly stylePresets: readonly SeriesBibleStylePreset[];
  readonly assetSlots: readonly SeriesBibleAssetSlot[]; readonly provenanceSummary: SeriesBibleProvenanceSummary; readonly integrityDigest: string;
}
export interface ExportSeriesBibleInput {
  readonly seriesTitleKo: string; readonly elements: readonly El[]; readonly stylePresets: readonly SeriesBibleStylePreset[];
  readonly assetSlots: readonly SeriesBibleAssetSlot[]; readonly mannequinBodyPresetId: string;
}
export interface ExportSeriesBibleResult {
  readonly json: string; readonly bundle: SeriesBibleBundle; readonly provenanceSummary: SeriesBibleProvenanceSummary; readonly byteLength: number;
}
export type ImportSeriesBibleResult = { readonly ok: true; readonly bundle: SeriesBibleBundle } | { readonly ok: false; readonly errorKo: string };

export const SERIES_BIBLE_MAX_BYTES = 512 * 1024;
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu, SHA256_RE = /^[0-9a-f]{64}$/u;
const SHOT_KO: Readonly<Record<RoughStoryboardShotType, string>> = Object.freeze({
  "extreme-closeup": "익스트림 클로즈업", "bust-shot": "바스트 샷", "two-shot": "투 샷",
  "full-shot": "풀 샷", "high-angle": "부감 하이앵글", "low-angle": "앙각 로우앵글",
});
const ENC = new TextEncoder();
const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo);
const roundTo = (v: number, d: number): number => { const f = 10 ** d; return Math.round(v * f) / f; };
function replaceAsciiControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    out += code < 0x20 || code === 0x7f ? " " : value[i]!;
  }
  return out;
}
const cleanStr = (v: unknown, max: number): string => (typeof v === "string" ? replaceAsciiControlChars(v).trim().slice(0, max) : "");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const lumaOf = (r: number, g: number, b: number): number => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
const cleanHexes = (arr: readonly unknown[]): string[] =>
  arr.filter((h): h is string => typeof h === "string" && HEX_RE.test(h.trim())).slice(0, 12).map((h) => h.trim().toUpperCase());

function countClusters(proj: Float32Array, w: number): number {
  const rad = Math.max(1, Math.floor(w * 0.02)), sm = new Float32Array(w);
  let peak = 0;
  for (let x = 0; x < w; x += 1) {
    let s = 0, c = 0;
    for (let k = Math.max(0, x - rad); k <= Math.min(w - 1, x + rad); k += 1) { s += proj[k]!; c += 1; }
    sm[x] = s / Math.max(1, c); if (sm[x]! > peak) peak = sm[x]!;
  }
  if (peak <= 0) return 0;
  const th = Math.max(1, peak * 0.16), minW = Math.max(2, Math.floor(w * 0.035)), maxGap = Math.max(2, Math.floor(w * 0.045));
  const segs: Array<[number, number]> = [];
  for (let x = 0, st = -1; x <= w; x += 1) {
    if (x < w && sm[x]! >= th) { if (st < 0) st = x; }
    else if (st >= 0) { const p = segs[segs.length - 1]; if (p && st - p[1] <= maxGap) p[1] = x - 1; else segs.push([st, x - 1]); st = -1; }
  }
  return Math.max(1, Math.min(5, segs.filter(([a, b]) => b - a + 1 >= minW).length || 1));
}

/** 손그림 러프 스케치 RGBA 버퍼에서 구도·인물 수·지평선·긴장도와 추천 렌즈/앵글/조명을 역추정한다. */
export function analyzeHandDrawnRoughStoryboardRgba(rgba: CutRgbaBuffer): RoughStoryboardAnalysisResult {
  assertCutRgbaBuffer(rgba);
  const { width: w, height: h, data } = rgba, total = w * h, ink = new Uint8Array(total), luma = new Float32Array(total);
  let inkN = 0, sumY = 0, topN = 0, botN = 0, midBoxN = 0, minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const p = y * w + x, i = p * 4, a = data[i + 3]! / 255, raw = lumaOf(data[i]!, data[i + 1]!, data[i + 2]!);
    luma[p] = 1 - a * (1 - raw);
    if (a < 0.18 || raw > 0.62) continue;
    ink[p] = 1; inkN += 1; sumY += y;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (y < h / 3) topN += 1; else if (y >= (h * 2) / 3) botN += 1;
    if (x >= w * 0.25 && x <= w * 0.75 && y >= h * 0.25 && y <= h * 0.75) midBoxN += 1;
  }
  if (inkN === 0) return { shotType: "bust-shot", estimatedSubjectCount: 0, horizonYRatio: 0.5, tensionScore: 0, recommendedLensId: "standard", recommendedCameraAngle: "eye", recommendedMood: "neutral-day", summaryKo: "러프 잉크가 감지되지 않아 눈높이 바스트 샷 기본값으로 제안했어요." };
  const thinH = new Float32Array(h), edgeH = new Float32Array(h), bandD = Math.max(3, Math.min(Math.floor(h * 0.06), 8));
  let totalEdges = 0, bestThin = 0, thinSum = 0, thinCnt = 0, bestEdge = 0, bestEdgeY = Math.floor(h * 0.5);
  if (w >= 3 && h >= 3) {
    for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) {
      const p = y * w + x, gx = Math.abs(luma[p + 1]! - luma[p - 1]!), gy = Math.abs(luma[p + w]! - luma[p - w]!);
      if (gx > 0.2 || gy > 0.2) totalEdges += 1;
      if (gy > 0.2 && gy > gx * 1.35) edgeH[y] = edgeH[y]! + gy;
      if (ink[p] && ink[p - 1] && y >= bandD && y < h - bandD && luma[(y - bandD) * w + x]! > 0.68 && luma[(y + bandD) * w + x]! > 0.68) thinH[y] = thinH[y]! + 1;
    }
    for (let y = Math.max(1, Math.floor(h * 0.12)); y <= Math.min(h - 2, Math.ceil(h * 0.88)); y += 1) {
      const tv = thinH[y - 1]! + thinH[y]! + thinH[y + 1]!, ev = edgeH[y - 1]! + edgeH[y]! + edgeH[y + 1]!;
      if (tv > bestThin + 0.01) { bestThin = tv; thinSum = y; thinCnt = 1; } else if (tv > 0 && Math.abs(tv - bestThin) <= 0.01) { thinSum += y; thinCnt += 1; }
      if (ev > bestEdge) { bestEdge = ev; bestEdgeY = y; }
    }
  }
  const mirY = h >= 3 ? clamp(h - 1 - bestEdgeY, 1, h - 2) : 0;
  const mirVal = h >= 3 ? edgeH[mirY - 1]! + edgeH[mirY]! + edgeH[mirY + 1]! : 0;
  const hasThin = bestThin >= Math.max(6, w * 0.28), hasEdge = !hasThin && bestEdge >= Math.max(10, w * 1.15) && mirVal < bestEdge * 0.72;
  const horizonYRatio = roundTo(clamp(hasThin ? thinSum / Math.max(1, thinCnt) / h : hasEdge ? bestEdgeY / h : clamp(0.5 + (sumY / inkN / h - 0.5) * 0.45, 0.25, 0.75), 0.12, 0.88), 3);
  const subjCol = new Float32Array(w);
  let subjInk = 0;
  for (let y = 0; y < h; y += 1) if (thinH[y]! < Math.max(5, w * 0.26)) for (let x = 0; x < w; x += 1) if (ink[y * w + x]) { subjCol[x] = subjCol[x]! + 1; subjInk += 1; }
  const estimatedSubjectCount = subjInk === 0 ? 0 : countClusters(subjCol, w);
  const inkCov = inkN / total, edgeDens = totalEdges / Math.max(1, (w - 2) * (h - 2));
  const tensionScore = Math.round(clamp01(clamp01(inkCov / 0.3) * 0.56 + clamp01(edgeDens / 0.14) * 0.26 + clamp01(Math.abs(horizonYRatio - 0.5) / 0.32) * 0.18) * 100);
  const recommendedCameraAngle: RoughStoryboardCameraAngle = horizonYRatio <= 0.34 ? "high" : horizonYRatio >= 0.66 ? "low" : "eye";
  const hSpan = (maxX - minX + 1) / w, vSpan = (maxY - minY + 1) / h, midCov = midBoxN / Math.max(1, total * 0.25);
  const shotType: RoughStoryboardShotType = recommendedCameraAngle === "high" ? "high-angle" : recommendedCameraAngle === "low" ? "low-angle"
    : estimatedSubjectCount >= 2 ? "two-shot"
      : inkCov >= 0.24 || (midCov >= 0.34 && hSpan >= 0.55 && vSpan >= 0.55) ? "extreme-closeup"
        : vSpan >= 0.72 && hSpan <= 0.58 && topN / inkN >= 0.1 && botN / inkN >= 0.12 ? "full-shot" : "bust-shot";
  const recommendedLensId: RoughStoryboardLensId = (shotType === "high-angle" || shotType === "low-angle") && tensionScore >= 55 ? "ultra-wide"
    : shotType === "high-angle" || shotType === "low-angle" || shotType === "full-shot" ? "wide" : shotType === "extreme-closeup" ? "telephoto" : "standard";
  const recommendedMood: CutLightingMood = tensionScore >= 65 || (shotType === "low-angle" && tensionScore >= 42) ? "dramatic-rim"
    : shotType === "high-angle" && tensionScore >= 36 ? "cool-night" : shotType === "two-shot" && tensionScore <= 38 ? "soft-romance"
      : tensionScore >= 40 ? "warm-sunset" : "neutral-day";
  return {
    shotType, estimatedSubjectCount, horizonYRatio, tensionScore, recommendedLensId, recommendedCameraAngle, recommendedMood,
    summaryKo: `${SHOT_KO[shotType]} 추정(인물 ${estimatedSubjectCount}명 · 지평선 ${Math.round(horizonYRatio * 100)}% · 긴장도 ${tensionScore}점).`,
  };
}

function scanRuns(mask: Uint8Array, w: number, fixed: number, s: number, e: number, horiz: boolean): { readonly runs: number; readonly span: number } {
  let runs = 0, on = false, lo = -1, hi = -1;
  for (let i = s; i <= e; i += 1) {
    if (mask[horiz ? fixed * w + i : i * w + fixed]! > 0) { if (!on) { runs += 1; on = true; } if (lo < 0) lo = i; hi = i; } else on = false;
  }
  return { runs, span: lo >= 0 ? hi - lo + 1 : 0 };
}

function extractDistalHandCurls(mask: Uint8Array, w: number, h: number, rx0: number, rx1: number, ry0: number, ry1: number): { readonly kind: DetectedHandPoseKind; readonly curls: MannequinFingerCurls } {
  const x0 = clamp(Math.floor(rx0), 0, w - 1), x1 = clamp(Math.ceil(rx1), x0, w - 1), y0 = clamp(Math.floor(ry0), 0, h - 1), y1 = clamp(Math.ceil(ry1), y0, h - 1);
  let mnX = x1, mxX = x0, mnY = y1, mxY = y0, n = 0;
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) if (mask[y * w + x]) { n += 1; if (x < mnX) mnX = x; if (x > mxX) mxX = x; if (y < mnY) mnY = y; if (y > mxY) mxY = y; }
  if (n < 6) return { kind: "relaxed", curls: { thumb: 0.25, index: 0.25, middle: 0.3, ring: 0.35, pinky: 0.4 } };
  const rw = Math.max(1, mxX - mnX + 1), rh = Math.max(1, mxY - mnY + 1), sol = n / (rw * rh);
  const topA = scanRuns(mask, w, clamp(mnY + Math.floor(rh * 0.14), mnY, mxY), mnX, mxX, true), topB = scanRuns(mask, w, clamp(mnY + Math.floor(rh * 0.26), mnY, mxY), mnX, mxX, true);
  const baseH = scanRuns(mask, w, clamp(mnY + Math.floor(rh * 0.72), mnY, mxY), mnX, mxX, true), baseV = scanRuns(mask, w, clamp(mnX + Math.floor(rw * 0.5), mnX, mxX), mnY, mxY, false);
  const sideA = scanRuns(mask, w, clamp(mnX + Math.floor(rw * 0.14), mnX, mxX), mnY, mxY, false), sideB = scanRuns(mask, w, clamp(mxX - Math.floor(rw * 0.14), mnX, mxX), mnY, mxY, false);
  const peaks = Math.max(topA.runs, topB.runs, sideA.runs, sideB.runs), tipRatio = Math.min(topA.span / Math.max(1, baseH.span), Math.min(sideA.span, sideB.span) / Math.max(1, baseV.span));
  if (peaks >= 3) return { kind: "open", curls: { thumb: 0.12, index: 0.06, middle: 0.06, ring: 0.1, pinky: 0.14 } };
  if (tipRatio <= 0.44 && sol < 0.62) return { kind: "pointing", curls: { thumb: 0.78, index: 0.08, middle: 0.92, ring: 0.95, pinky: 0.95 } };
  if (sol >= 0.56 && peaks <= 1) return { kind: "fist", curls: { thumb: 0.88, index: 0.94, middle: 0.96, ring: 0.97, pinky: 0.97 } };
  const c = roundTo(clamp01((sol - 0.2) / 0.55) * 0.55 + 0.15, 3);
  return { kind: "relaxed", curls: { thumb: roundTo(c * 0.85, 3), index: roundTo(c * 0.9, 3), middle: c, ring: roundTo(clamp01(c * 1.08), 3), pinky: roundTo(clamp01(c * 1.12), 3) } };
}

/** 사진·웹캠 실루엣 RGBA에서 몸통 PCA 기울기·사지 회전·손가락 굽힘(0~1)을 온디바이스로 추출한다. */
export function extractMannequinPoseAndHandFromImageRgba(rgba: CutRgbaBuffer, targetHand: MannequinTargetHand = "both"): MannequinPoseAndHandExtractionResult {
  assertCutRgbaBuffer(rgba);
  const { width: w, height: h, data } = rgba, total = w * h;
  let bN = 0, bTr = 0, bgR = 0, bgG = 0, bgB = 0;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += (y === 0 || y === h - 1 ? 1 : Math.max(1, w - 1))) {
    const i = (y * w + x) * 4; bN += 1;
    if (data[i + 3]! < 30) bTr += 1; else { bgR += data[i]!; bgG += data[i + 1]!; bgB += data[i + 2]!; }
  }
  const opB = Math.max(1, bN - bTr), transBg = bTr / Math.max(1, bN) >= 0.6, mR = bgR / opB, mG = bgG / opB, mB = bgB / opB, bgLum = lumaOf(mR, mG, mB), mask = new Uint8Array(total);
  let fgN = 0, sumX = 0, sumY = 0, minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const p = y * w + x, i = p * 4;
    if (data[i + 3]! < 40) continue;
    if (!transBg && Math.hypot(data[i]! - mR, data[i + 1]! - mG, data[i + 2]! - mB) < 38 && !(bgLum >= 0.78 && lumaOf(data[i]!, data[i + 1]!, data[i + 2]!) <= 0.58)) continue;
    mask[p] = 1; fgN += 1; sumX += x; sumY += y;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const z: JointRotationEulerDeg = [0, 0, 0], nc: MannequinFingerCurls = { thumb: 0.25, index: 0.25, middle: 0.3, ring: 0.35, pinky: 0.4 };
  if (fgN < 8) return { targetHand, torsoTiltDeg: 0, jointRotationsDeg: { spine: z, head: z, shoulderL: z, shoulderR: z, elbowL: z, elbowR: z, hipL: z, hipR: z, kneeL: z, kneeR: z }, handCurls: { ...(targetHand !== "right" ? { left: nc } : {}), ...(targetHand !== "left" ? { right: nc } : {}) }, detectedHandKind: "relaxed", confidence: 0, summaryKo: "전경 실루엣이 감지되지 않아 기본 중립 포즈로 초기화했어요." };
  const cx = sumX / fgN, cy = sumY / fgN, bW = Math.max(1, maxX - minX + 1), bH = Math.max(1, maxY - minY + 1), tY0 = Math.floor(minY + bH * 0.16), tY1 = Math.ceil(minY + bH * 0.66), shY = minY + bH * 0.28;
  let tN = 0, tX = 0, tY = 0, tXX = 0, tYY = 0, tXY = 0, aX = 0, aY = 0, aXX = 0, aYY = 0, aXY = 0;
  let ul = 0, ur = 0, ll = 0, lr = 0, wLN = 0, wLX = 0, wLY = 0, wRN = 0, wRX = 0, wRY = 0, loMin = maxX, loMax = minX, tpMin = maxX, tpMax = minX;
  for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) {
    if (!mask[y * w + x]) continue;
    const rx = x - minX, ry = y - minY;
    aX += rx; aY += ry; aXX += rx * rx; aYY += ry * ry; aXY += rx * ry;
    if (y >= tY0 && y <= tY1) { tN += 1; tX += rx; tY += ry; tXX += rx * rx; tYY += ry * ry; tXY += rx * ry; }
    if (y < cy) { if (x < cx) ul += 1; else ur += 1; } else { if (x < cx) ll += 1; else lr += 1; }
    if (y < minY + bH * 0.45) { if (x < tpMin) tpMin = x; if (x > tpMax) tpMax = x; }
    if (y < minY + bH * 0.62) { if (x < cx - bW * 0.16) { wLN += 1; wLX += x; wLY += y; } else if (x > cx + bW * 0.16) { wRN += 1; wRX += x; wRY += y; } }
    else { if (x < loMin) loMin = x; if (x > loMax) loMax = x; }
  }
  const pN = tN >= 12 ? tN : fgN, pX = tN >= 12 ? tX : aX, pY = tN >= 12 ? tY : aY;
  const mu20 = (tN >= 12 ? tXX : aXX) / pN - (pX / pN) ** 2, mu02 = (tN >= 12 ? tYY : aYY) / pN - (pY / pN) ** 2, mu11 = (tN >= 12 ? tXY : aXY) / pN - (pX / pN) * (pY / pN);
  const torsoTiltDeg = roundTo(clamp(-0.5 * Math.atan2(2 * mu11, mu02 - mu20) * (180 / Math.PI), -45, 45), 1);
  const wing = (n: number, sx: number, sy: number, ax: number): { readonly lift: number; readonly out: number } =>
    n < 4 ? { lift: 0.08, out: 0.1 } : { lift: clamp01(0.35 + clamp((shY - sy / n) / Math.max(1, bH * 0.28), -1, 1) * 0.52 + clamp01(Math.abs(sx / n - ax) / Math.max(1, bW * 0.34)) * 0.24), out: clamp01(Math.abs(sx / n - ax) / Math.max(1, bW * 0.34)) };
  const armL = wing(wLN, wLX, wLY, cx - bW * 0.14), armR = wing(wRN, wRX, wRY, cx + bW * 0.14);
  const stride = clamp01(Math.max(0, loMax - loMin) / Math.max(1, bH * 0.52)), legB = (lr - ll) / Math.max(1, ll + lr), upB = (ur - ul) / Math.max(1, ul + ur);
  const lean = roundTo(clamp((0.5 - (cy - minY) / bH) * 28, -16, 18), 1), r1 = (v: number): number => roundTo(v, 1);
  const jointRotationsDeg: MannequinJointRotationPatch = {
    spine: [lean, 0, torsoTiltDeg], head: [r1(-lean * 0.35), r1(upB * 18), r1(-torsoTiltDeg * 0.45)],
    shoulderL: [r1(-armL.lift * 68), r1(armL.out * 18), r1(12 + armL.lift * 112)], shoulderR: [r1(-armR.lift * 68), r1(-armR.out * 18), r1(-(12 + armR.lift * 112))],
    elbowL: [r1(-(16 + (1 - armL.out * 0.5) * 42 + armL.lift * 32)), 0, r1(armL.lift * 18)], elbowR: [r1(-(16 + (1 - armR.out * 0.5) * 42 + armR.lift * 32)), 0, r1(-armR.lift * 18)],
    hipL: [r1(-stride * 28 + Math.max(0, -legB) * 22), 0, r1(stride * 18)], hipR: [r1(-stride * 28 + Math.max(0, legB) * 22), 0, r1(-stride * 18)],
    kneeL: [r1(8 + stride * 34 + Math.max(0, -legB) * 20), 0, 0], kneeR: [r1(8 + stride * 34 + Math.max(0, legB) * 20), 0, 0],
  };
  const fullBody = bH / bW >= 1.6 && Math.max(0, tpMax - tpMin + 1) / bW >= 0.55 && scanRuns(mask, w, clamp(minY + Math.floor(bH * 0.16), minY, maxY), minX, maxX, true).runs < 3 && (wLN >= 10 || wRN >= 10);
  const leftRes = targetHand !== "right" ? extractDistalHandCurls(mask, w, h, minX, fullBody && wLN >= 10 ? minX + bW * 0.28 : maxX, minY, fullBody && wLN >= 10 ? minY + bH * 0.65 : maxY) : undefined;
  const rightRes = targetHand !== "left" ? extractDistalHandCurls(mask, w, h, fullBody && wRN >= 10 ? maxX - bW * 0.28 : minX, maxX, minY, fullBody && wRN >= 10 ? minY + bH * 0.65 : maxY) : undefined;
  const detectedHandKind = rightRes?.kind ?? leftRes?.kind ?? "relaxed", fgRatio = fgN / total;
  const confidence = roundTo(clamp(Math.min(1, fgRatio / 0.06) * (fgRatio <= 0.85 ? 0.92 : 0.65), 0.05, 0.95), 2);
  return {
    targetHand, torsoTiltDeg, jointRotationsDeg, detectedHandKind, confidence,
    handCurls: { ...(leftRes ? { left: leftRes.curls } : {}), ...(rightRes ? { right: rightRes.curls } : {}) },
    summaryKo: `실루엣 포즈 추출 완료(몸통 기울기 ${torsoTiltDeg}°, 손 형태 ${detectedHandKind}, 신뢰도 ${Math.round(confidence * 100)}%).`,
  };
}

interface FrameMetric { readonly frame: FrameEl; readonly dialogueChars: number; readonly isHeavyText: boolean; readonly gutterBeforePx: number | null }
const visibleFrames = (els: readonly El[]): FrameEl[] =>
  els.filter((el): el is FrameEl => el.type === "frame" && !el.hidden).sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));

function computeFrameMetrics(els: readonly El[], frames: readonly FrameEl[]): FrameMetric[] {
  const byId = new Map(frames.map((f, i) => [f.id, i])), buckets: BubbleEl[][] = frames.map(() => []);
  for (const el of els) {
    if (el.hidden || el.type !== "bubble") continue;
    const pinned = el.frameClipId ? byId.get(el.frameClipId) : undefined;
    if (pinned !== undefined) { buckets[pinned]!.push(el); continue; }
    const cx = el.x + el.width * 0.5, cy = el.y + el.height * 0.5;
    const idx = frames.findIndex((f) => cx >= f.x - 16 && cx <= f.x + f.width + 16 && cy >= f.y - 16 && cy <= f.y + f.height + 16);
    if (idx >= 0) buckets[idx]!.push(el);
  }
  return frames.map((frame, i) => {
    const bs = buckets[i]!, dialogueChars = bs.reduce((s, b) => s + b.text.replace(/\s+/gu, "").length, 0);
    const bArea = bs.reduce((s, b) => s + Math.max(0, b.width * b.height), 0), prev = i > 0 ? frames[i - 1] : undefined;
    const gutterBeforePx = prev && Math.abs(frame.y - prev.y) >= 12 ? Math.round(frame.y - (prev.y + prev.height)) : null;
    return { frame, dialogueChars, isHeavyText: dialogueChars >= 36 || bs.length >= 3 || bArea / Math.max(1, frame.width * frame.height) >= 0.28, gutterBeforePx };
  });
}

function collectRuns(ms: readonly FrameMetric[], match: (cur: FrameMetric, head: FrameMetric) => boolean, startPred?: (m: FrameMetric) => boolean): Array<readonly FrameMetric[]> {
  const out: Array<readonly FrameMetric[]> = [];
  for (let i = 0; i < ms.length;) {
    if (startPred && !startPred(ms[i]!)) { i += 1; continue; }
    let j = i + 1;
    while (j < ms.length && match(ms[j]!, ms[i]!)) j += 1;
    if (j - i >= 3) out.push(ms.slice(i, j));
    i = j;
  }
  return out;
}
const sameHeight = (a: FrameMetric, b: FrameMetric): boolean => Math.abs(a.frame.height - b.frame.height) <= Math.max(8, b.frame.height * 0.03);

/** 연재 회차의 초반 3스크롤(2400px) 훅·이탈 위험(대사벽·단조 높이·좁은 거터·평탄 오프닝)·엔딩 여운 점수를 분석한다. */
export function analyzeEpisodeScrollRetentionAndHook(elements: readonly El[], canvasW: number): EpisodeScrollRetentionReport {
  const frames = visibleFrames(elements);
  if (frames.length === 0) return { frameCount: 0, totalScrollPx: 0, firstThreeScrollHookScore: 0, cliffhangerScore: 0, dropoffRisks: [], summaryKo: "표시 중인 컷이 없어 스크롤 이탈 위험을 분석하지 않았어요." };
  const safeW = Number.isFinite(canvasW) && canvasW > 0 ? canvasW : 800, metrics = computeFrameMetrics(elements, frames);
  const firstY = frames[0]!.y, maxBot = frames.reduce((m, f) => Math.max(m, f.y + f.height), firstY);
  const totalScrollPx = Math.max(0, Math.round(firstY < 0 ? maxBot - firstY : maxBot)), risks: ScrollDropoffRisk[] = [];
  for (let i = 1; i < metrics.length; i += 1) {
    const cur = metrics[i]!, prev = metrics[i - 1]!;
    if (cur.gutterBeforePx !== null && cur.gutterBeforePx < 32) risks.push({ id: `cramped-gutter:${cur.frame.id}`, kind: "cramped-gutter", severity: cur.gutterBeforePx < 12 ? "high" : "medium", frameId: cur.frame.id, relatedFrameIds: [prev.frame.id], yPx: Math.round(cur.frame.y), messageKo: `앞 컷과의 세로 거터(${cur.gutterBeforePx}px)가 32px 미만이라 호흡이 답답해요.` });
  }
  for (const run of collectRuns(metrics, (c) => c.isHeavyText, (m) => m.isHeavyText)) risks.push({ id: `dialogue-wall:${run[0]!.frame.id}`, kind: "dialogue-wall", severity: run.length >= 4 ? "high" : "medium", frameId: run[0]!.frame.id, relatedFrameIds: run.map((m) => m.frame.id), yPx: Math.round(run[0]!.frame.y), messageKo: `${run.length}컷 연속 대사 밀도가 높아 스크롤 이탈 위험이 커요.` });
  for (const run of collectRuns(metrics, sameHeight)) risks.push({ id: `monotonous-height:${run[0]!.frame.id}`, kind: "monotonous-height", severity: run.length >= 4 ? "high" : "medium", frameId: run[0]!.frame.id, relatedFrameIds: run.map((m) => m.frame.id), yPx: Math.round(run[0]!.frame.y), messageKo: `${run.length}컷 연속 세로 높이가 같아 화면 리듬이 단조로워요.` });
  const opening = metrics.filter((m) => m.frame.y < firstY + 2400), opH = opening.map((m) => m.frame.height);
  const opAvgH = opH.reduce((a, b) => a + b, 0) / Math.max(1, opH.length), hVar = (Math.max(...opH) - Math.min(...opH)) / Math.max(1, opAvgH);
  const opHeavy = opening.filter((m) => m.isHeavyText).length / Math.max(1, opening.length), opChars = opening.reduce((s, m) => s + m.dialogueChars, 0) / Math.max(1, opening.length);
  const opCramped = opening.filter((m) => m.gutterBeforePx !== null && m.gutterBeforePx < 32).length;
  const hasHook = opening.some((m) => m.frame.height >= Math.max(480, safeW * 0.72) || Boolean(m.frame.points?.length) || m.frame.storyBeat?.type === "climax");
  const varPts = opening.length === 1 ? (hasHook ? 30 : 14) : clamp01(hVar / 0.45) * 28 + (hasHook ? 10 : 0);
  const firstThreeScrollHookScore = Math.round(clamp(varPts + clamp01(1 - opHeavy * 0.7 - Math.max(0, opChars - 28) / 80) * 34 + clamp01(1 - opCramped * 0.35) * 20 + (opening.length >= 2 && opening.length <= 7 ? 8 : 3), 0, 100));
  if ((opening.length >= 2 && hVar < 0.14 && !hasHook) || firstThreeScrollHookScore < 52) risks.push({ id: `flat-opening:${opening[0]!.frame.id}`, kind: "flat-opening", severity: firstThreeScrollHookScore < 42 ? "high" : "medium", frameId: opening[0]!.frame.id, yPx: Math.round(opening[0]!.frame.y), messageKo: "초반 3스크롤(2400px) 구간에 강약 변주나 시각 훅 컷이 부족해요." });
  const last = metrics[metrics.length - 1]!, avgH = metrics.reduce((s, m) => s + m.frame.height, 0) / metrics.length;
  const hPts = clamp01((last.frame.height / Math.max(1, avgH) - 0.55) / 0.85) * 28 + clamp01(last.frame.height / Math.max(420, safeW * 0.78)) * 17;
  const gPts = last.gutterBeforePx === null ? 18 : clamp01((last.gutterBeforePx - 16) / 136) * 40;
  const pPts = last.dialogueChars <= 28 || last.frame.storyBeat?.type === "climax" || Boolean(last.frame.points?.length) ? 15 : Math.max(3, 15 - Math.round((last.dialogueChars - 28) / 6));
  const cliffhangerScore = Math.round(clamp(hPts + gPts + pPts, 0, 100));
  return { frameCount: frames.length, totalScrollPx, firstThreeScrollHookScore, cliffhangerScore, dropoffRisks: risks, summaryKo: `총 ${frames.length}컷(${totalScrollPx}px) · 초반 훅 ${firstThreeScrollHookScore}점 · 엔딩 여운 ${cliffhangerScore}점 · 위험 ${risks.length}건.` };
}

function getElBounds(el: El): { readonly topY: number; readonly cx: number; readonly cy: number } {
  if (el.type === "draw") {
    let mnX = Infinity, mxX = -Infinity, mnY = Infinity, mxY = -Infinity;
    for (let i = 0; i + 1 < el.points.length; i += 2) { const px = el.points[i]!, py = el.points[i + 1]!; if (px < mnX) mnX = px; if (px > mxX) mxX = px; if (py < mnY) mnY = py; if (py > mxY) mxY = py; }
    return Number.isFinite(mnY) ? { topY: mnY, cx: (mnX + mxX) * 0.5, cy: (mnY + mxY) * 0.5 } : { topY: 0, cx: 0, cy: 0 };
  }
  if (el.type === "sticker") return { topY: el.y, cx: el.x, cy: el.y };
  if (el.type === "text") return { topY: el.y, cx: el.x + (el.width || 120) * 0.5, cy: el.y + (el.fontSize || 24) * 0.6 };
  return { topY: el.y, cx: el.x + el.width * 0.5, cy: el.y + el.height * 0.5 };
}

function shiftElY(el: El, dy: number): El {
  if (dy === 0) return el;
  if (el.type === "draw") return { ...el, points: el.points.map((v, i) => (i % 2 === 1 ? v + dy : v)), ...(el.symmetry ? { symmetry: { ...el.symmetry, centerY: el.symmetry.centerY + dy } } : {}) } as DrawEl;
  if (el.type === "bubble") return { ...el, y: el.y + dy, ...(el.tailAnchorPoint ? { tailAnchorPoint: { ...el.tailAnchorPoint, y: el.tailAnchorPoint.y + dy } } : {}), ...(el.extraTailAnchorPoints ? { extraTailAnchorPoints: el.extraTailAnchorPoints.map((pt) => ({ ...pt, y: pt.y + dy })) } : {}) };
  return { ...el, y: el.y + dy };
}

/** 좁은 거터·단조 높이·엔딩 직전 호흡 여백을 비파괴로 확장하고 하단 프레임과 귀속/하위 요소(DrawEl points 포함)를 동기 이동한다. */
export function applyScrollRetentionRhythmAutofix(elements: readonly El[]): El[] {
  const frames = visibleFrames(elements);
  if (frames.length < 2) return [...elements];
  const metrics = computeFrameMetrics(elements, frames);
  const monoIds = new Set(collectRuns(metrics, sameHeight).flatMap((run) => run.slice(1).map((m) => m.frame.id)));
  const deltaById = new Map<string, number>([[frames[0]!.id, 0]]);
  let cum = 0;
  for (let i = 1; i < metrics.length; i += 1) {
    const prev = metrics[i - 1]!, cur = metrics[i]!;
    if (cur.gutterBeforePx === null) { deltaById.set(cur.frame.id, cum); continue; }
    let target = cur.gutterBeforePx;
    if (cur.gutterBeforePx < 32) target = Math.max(target, prev.isHeavyText ? 80 : 64);
    if (prev.isHeavyText && cur.isHeavyText) target = Math.max(target, 84);
    if (monoIds.has(cur.frame.id)) target = Math.max(target, i % 2 === 0 ? 104 : 76);
    if (i === metrics.length - 1 || cur.frame.storyBeat?.type === "climax") target = Math.max(target, 144);
    cum += Math.max(0, target - cur.gutterBeforePx);
    deltaById.set(cur.frame.id, cum);
  }
  if (cum === 0) return [...elements];
  return elements.map((el) => {
    if (el.type === "frame") { const dy = deltaById.get(el.id) ?? 0; return dy === 0 ? el : { ...el, y: el.y + dy }; }
    if (el.type === "adjustment" && !el.frameClipId) return el;
    if (el.frameClipId && deltaById.has(el.frameClipId)) return shiftElY(el, deltaById.get(el.frameClipId)!);
    const { topY, cx, cy } = getElBounds(el);
    const hit = frames.find((f) => cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height);
    if (hit) return shiftElY(el, deltaById.get(hit.id) ?? 0);
    let dy = 0;
    for (const f of frames) if (topY >= f.y - 12) dy = deltaById.get(f.id) ?? 0;
    return shiftElY(el, dy);
  });
}

function summarizeProvenance(elements: readonly El[]): SeriesBibleProvenanceSummary {
  let localProceduralCount = 0, serverAiCount = 0, byokAiCount = 0, unknownRightsCount = 0;
  for (const el of elements) {
    if (el.type === "image") {
      if (el.aiProvenance) { if (el.aiProvenance.transport === "byok") byokAiCount += 1; else serverAiCount += 1; }
      else if (el.proceduralSvg || el.bg3dScene || el.vrmScene || el.bg3dLtBundleReference || el.hokusaiLiveReceipt || el.livingInkReceipt || el.builtinRasterAssetId || el.bundleSourceCredit || el.stockImageCredit || el.communityAssetCredit || el.sourceRights || el.adjustmentLayer || el.filterPageComposite || el.emeresSourceId) localProceduralCount += 1;
      else unknownRightsCount += 1;
    } else if (el.type === "frame") {
      const prov = el.aiProvenance ?? el.storyBeat?.textAiProvenance;
      if (prov) { if (prov.transport === "byok") byokAiCount += 1; else serverAiCount += 1; } else localProceduralCount += 1;
    } else localProceduralCount += 1;
  }
  return { localProceduralCount, serverAiCount, byokAiCount, unknownRightsCount, summaryKo: `로컬·절차 ${localProceduralCount}건 · 서버 AI ${serverAiCount}건 · BYOK AI ${byokAiCount}건 · 권리 미확인 ${unknownRightsCount}건.` };
}

const bundleDigest = (payload: Omit<SeriesBibleBundle, "integrityDigest">): string => sha256HexPortable(ENC.encode(JSON.stringify(payload)));
const failImport = (errorKo: string): ImportSeriesBibleResult => ({ ok: false, errorKo });

/** 작품 바이블·스타일 프리셋·에셋 슬롯·출처 무결성 영수증을 휴대형 검증 JSON 번들로 내보낸다. */
export function exportSeriesBibleAndProvenanceBundle(input: ExportSeriesBibleInput): ExportSeriesBibleResult {
  const stylePresets = input.stylePresets.slice(0, 64).map((p, i) => ({
    id: cleanStr(p.id, 80) || `style-${i + 1}`, labelKo: cleanStr(p.labelKo, 80) || `스타일 ${i + 1}`,
    paletteHexes: cleanHexes(p.paletteHexes), lineWeightPx: roundTo(clamp(p.lineWeightPx, 0.2, 24), 2),
  }));
  const assetSlots = input.assetSlots.slice(0, 256).map((s, i) => ({
    id: cleanStr(s.id, 80) || `slot-${i + 1}`, category: cleanStr(s.category, 40) || "prop",
    name: cleanStr(s.name, 80) || `슬롯 ${i + 1}`, descriptionKo: cleanStr(s.descriptionKo, 240),
  }));
  const provenanceSummary = summarizeProvenance(input.elements);
  const unsigned: Omit<SeriesBibleBundle, "integrityDigest"> = {
    bundleKind: "toonstudio-series-bible", formatRevision: 1,
    seriesTitleKo: cleanStr(input.seriesTitleKo, 120) || "제목 없는 연재작",
    mannequinBodyPresetId: cleanStr(input.mannequinBodyPresetId, 80) || "standard-webtoon",
    stylePresets, assetSlots, provenanceSummary,
  };
  const bundle: SeriesBibleBundle = { ...unsigned, integrityDigest: bundleDigest(unsigned) };
  const json = JSON.stringify(bundle);
  return { json, bundle, provenanceSummary, byteLength: ENC.encode(json).byteLength };
}

/** 휴대형 시리즈 바이블 JSON을 512KB 용량 제한·엄격 스키마·SHA-256 무결성 검증 후 안전하게 복원한다. */
export function importSeriesBibleBundle(rawJson: string): ImportSeriesBibleResult {
  if (typeof rawJson !== "string" || !rawJson.trim()) return failImport("비어 있는 번들 문자열은 가져올 수 없어요.");
  if (rawJson.length > SERIES_BIBLE_MAX_BYTES || ENC.encode(rawJson).byteLength > SERIES_BIBLE_MAX_BYTES) return failImport("시리즈 바이블 번들은 512KB 이하만 가져올 수 있어요.");
  let parsed: unknown;
  try { parsed = JSON.parse(rawJson); } catch { return failImport("올바른 JSON 형식이 아니에요."); }
  if (!isObj(parsed) || parsed.bundleKind !== "toonstudio-series-bible" || parsed.formatRevision !== 1) return failImport("지원하지 않는 시리즈 바이블 번들 형식이에요.");
  const seriesTitleKo = cleanStr(parsed.seriesTitleKo, 120), mannequinBodyPresetId = cleanStr(parsed.mannequinBodyPresetId, 80);
  if (!seriesTitleKo || !mannequinBodyPresetId || !Array.isArray(parsed.stylePresets) || parsed.stylePresets.length > 64 || !Array.isArray(parsed.assetSlots) || parsed.assetSlots.length > 256 || !isObj(parsed.provenanceSummary)) return failImport("번들 필수 필드 또는 배열 구조가 올바르지 않아요.");
  const stylePresets: SeriesBibleStylePreset[] = [], assetSlots: SeriesBibleAssetSlot[] = [];
  for (const raw of parsed.stylePresets) {
    if (!isObj(raw) || !Array.isArray(raw.paletteHexes) || typeof raw.lineWeightPx !== "number" || !Number.isFinite(raw.lineWeightPx)) return failImport("스타일 프리셋 항목이 올바르지 않아요.");
    const id = cleanStr(raw.id, 80), labelKo = cleanStr(raw.labelKo, 80);
    if (!id || !labelKo) return failImport("스타일 프리셋의 id 또는 이름이 비어 있어요.");
    stylePresets.push({ id, labelKo, paletteHexes: cleanHexes(raw.paletteHexes), lineWeightPx: roundTo(clamp(raw.lineWeightPx, 0.2, 24), 2) });
  }
  for (const raw of parsed.assetSlots) {
    if (!isObj(raw)) return failImport("에셋 슬롯 항목이 객체가 아니에요.");
    const id = cleanStr(raw.id, 80), category = cleanStr(raw.category, 40), name = cleanStr(raw.name, 80);
    if (!id || !category || !name) return failImport("에셋 슬롯 필수 필드가 비어 있어요.");
    assetSlots.push({ id, category, name, descriptionKo: cleanStr(raw.descriptionKo, 240) });
  }
  const ps = parsed.provenanceSummary, counts = [ps.localProceduralCount, ps.serverAiCount, ps.byokAiCount, ps.unknownRightsCount];
  if (!counts.every((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)) return failImport("출처 집계 값이 음이 아닌 정수가 아니에요.");
  const provenanceSummary: SeriesBibleProvenanceSummary = {
    localProceduralCount: counts[0] as number, serverAiCount: counts[1] as number, byokAiCount: counts[2] as number, unknownRightsCount: counts[3] as number,
    summaryKo: cleanStr(ps.summaryKo, 240) || `로컬·절차 ${counts[0]}건 · 서버 AI ${counts[1]}건 · BYOK AI ${counts[2]}건 · 권리 미확인 ${counts[3]}건.`,
  };
  const digest = typeof parsed.integrityDigest === "string" ? parsed.integrityDigest.trim().toLowerCase() : "";
  const unsigned: Omit<SeriesBibleBundle, "integrityDigest"> = { bundleKind: "toonstudio-series-bible", formatRevision: 1, seriesTitleKo, mannequinBodyPresetId, stylePresets, assetSlots, provenanceSummary };
  if (!SHA256_RE.test(digest) || bundleDigest(unsigned) !== digest) return failImport("번들 무결성 해시가 일치하지 않아 가져오기를 중단했어요.");
  return { ok: true, bundle: { ...unsigned, integrityDigest: digest } };
}
