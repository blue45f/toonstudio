import {
  assertCutDimensions, assertCutRgbaBuffer, clamp01, createCutRgbaBuffer,
  CUT_MAX_DIMENSION_PX, CUT_PSD_FOLDERS, type CutProductionLayer, type CutRgbaBuffer,
} from "./cut-production-types";

import type { BubbleEl, El } from "../studio-element-model";

export type RegionalPromptRole = "character" | "background" | "prop" | "effect";
export const REGIONAL_PROMPT_ROLE_LABELS: Readonly<Record<RegionalPromptRole, string>> = Object.freeze({
  character: "캐릭터", background: "배경", prop: "소품", effect: "연출 효과",
});
export interface RegionalPromptSlot {
  readonly id: string; readonly role: RegionalPromptRole;
  readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number;
  readonly promptKo: string; readonly characterSlotId?: string;
}
export interface RegionalPromptMaskRegion { readonly slot: RegionalPromptSlot; readonly maskRgba: CutRgbaBuffer; readonly areaRatio: number; }
export interface RegionalPromptMaskPlanInput {
  readonly width: number; readonly height: number; readonly slots: readonly RegionalPromptSlot[];
  readonly featherPx?: number; readonly globalPromptKo?: string;
}
export interface RegionalPromptMaskPlan {
  readonly width: number; readonly height: number; readonly regions: readonly RegionalPromptMaskRegion[];
  readonly overlapPairs: readonly (readonly [string, string])[]; readonly combinedPromptDirective: string; readonly summaryKo: string;
}

export interface LocalInpaintRegionResult {
  readonly rgba: CutRgbaBuffer; readonly layer: CutProductionLayer; readonly inpaintedPixelCount: number; readonly summaryKo: string;
}
export interface CutOutpaintPadding { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number; }
export interface OutpaintExpandCanvasResult {
  readonly rgba: CutRgbaBuffer; readonly layer: CutProductionLayer; readonly addedPixelCount: number; readonly summaryKo: string;
}

export const AUTO_TYPESET_LANGS = ["ko", "en", "ja", "zh"] as const;
export type AutoTypesetLang = (typeof AUTO_TYPESET_LANGS)[number];
export const AUTO_TYPESET_LANG_LABELS: Readonly<Record<AutoTypesetLang, string>> = Object.freeze({
  ko: "한국어", en: "English", ja: "日本語", zh: "中文",
});
export interface LocalizeAndSmartTypesetInput {
  readonly elements: readonly El[]; readonly targetLang: AutoTypesetLang;
  readonly glossary?: Readonly<Record<string, string>>; readonly baseFontPx?: number;
}
export interface SmartTypesetEpisodeReport {
  readonly targetLang: AutoTypesetLang; readonly processedBubbleCount: number; readonly adjustedFontCount: number;
  readonly overflowRiskCount: number; readonly glossaryAppliedCount: number; readonly summaryKo: string;
}
export interface LocalizeAndSmartTypesetResult { readonly updatedElements: readonly El[]; readonly report: SmartTypesetEpisodeReport; }

const NDX: readonly number[] = [-1, 0, 1, -1, 1, -1, 0, 1];
const NDY: readonly number[] = [-1, -1, -1, 0, 0, 1, 1, 1];
const N_INV_DIST: readonly number[] = [Math.SQRT1_2, 1, Math.SQRT1_2, 1, 1, Math.SQRT1_2, 1, Math.SQRT1_2];
const N_HARMONIC: readonly number[] = [0.5, 1, 0.5, 1, 1, 0.5, 1, 0.5];
const MIN_FONT_PX = 10; const MAX_FONT_PX = 24;
const roundTo = (v: number, d: number): number => { const f = 10 ** d; return Math.round(v * f) / f; };
const clampByte = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
const makeLocalBgLayer = (id: string, name: string, rgba: CutRgbaBuffer): CutProductionLayer => ({
  id, name, role: "background", folder: CUT_PSD_FOLDERS.backgroundCrowd,
  rgba, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false },
});

function clampSpanPair(a: number, b: number, dim: number): readonly [number, number] {
  const ca = clamp01(a); const cb = clamp01(b);
  let lo = Math.min(ca, cb); let hi = Math.max(ca, cb);
  const minSpan = Math.min(0.02, Math.max(1 / dim, 0.01));
  if (hi <= lo) {
    if (lo + minSpan <= 1) hi = roundTo(lo + minSpan, 4);
    else { lo = roundTo(Math.max(0, 1 - minSpan), 4); hi = 1; }
  }
  return [lo, hi];
}

function buildFeatheredRegionMask(width: number, height: number, slot: RegionalPromptSlot, featherPx?: number): CutRgbaBuffer {
  const mask = createCutRgbaBuffer(width, height);
  const px0 = slot.x0 * width; const px1 = slot.x1 * width;
  const py0 = slot.y0 * height; const py1 = slot.y1 * height;
  const boxMin = Math.max(1, Math.min(px1 - px0, py1 - py0));
  const feather = featherPx !== undefined && Number.isFinite(featherPx)
    ? Math.max(0, Math.min(boxMin * 0.4, featherPx))
    : Math.min(boxMin * 0.4, Math.max(1.5, Math.min(24, boxMin * 0.14)));

  const sx = Math.max(0, Math.floor(px0)); const ex = Math.min(width, Math.ceil(px1));
  const sy = Math.max(0, Math.floor(py0)); const ey = Math.min(height, Math.ceil(py1));
  for (let y = sy; y < ey; y += 1) {
    const cy = y + 0.5;
    if (cy < py0 || cy > py1) continue;
    const distY = Math.min(cy - py0, py1 - cy);
    for (let x = sx; x < ex; x += 1) {
      const cx = x + 0.5;
      if (cx < px0 || cx > px1) continue;
      const u = feather > 0 ? clamp01(Math.min(cx - px0, px1 - cx, distY) / feather) : 1;
      const idx = (y * width + x) * 4;
      mask.data[idx] = 255; mask.data[idx + 1] = 255; mask.data[idx + 2] = 255;
      mask.data[idx + 3] = Math.max(1, clampByte(u * u * (3 - 2 * u) * 255));
    }
  }
  return mask;
}

/** 정규화 영역 슬롯별 페더링 알파 마스크, 겹침 쌍, 구조화 프롬프트 지시문을 생성한다. */
export function buildRegionalPromptMaskPlan(input: RegionalPromptMaskPlanInput): RegionalPromptMaskPlan {
  assertCutDimensions(input.width, input.height);
  const { width, height } = input;
  const regions: RegionalPromptMaskRegion[] = input.slots.map((raw, idx) => {
    const [x0, x1] = clampSpanPair(raw.x0, raw.x1, width);
    const [y0, y1] = clampSpanPair(raw.y0, raw.y1, height);
    const charId = raw.characterSlotId?.trim();
    const slot: RegionalPromptSlot = {
      id: raw.id.trim() || `region-${idx + 1}`, role: raw.role, x0, y0, x1, y1,
      promptKo: raw.promptKo.trim(), ...(charId ? { characterSlotId: charId } : {}),
    };
    return { slot, maskRgba: buildFeatheredRegionMask(width, height, slot, input.featherPx), areaRatio: roundTo((x1 - x0) * (y1 - y0), 4) };
  });

  const overlapPairs: (readonly [string, string])[] = [];
  for (let i = 0; i < regions.length; i += 1) {
    const a = regions[i]!.slot;
    for (let j = i + 1; j < regions.length; j += 1) {
      const b = regions[j]!.slot;
      if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1e-6) {
        overlapPairs.push([a.id, b.id]);
      }
    }
  }

  const lines: string[] = [];
  const globalPrompt = input.globalPromptKo?.trim();
  if (globalPrompt) lines.push(`[GLOBAL] ${globalPrompt}`);
  lines.push(`[CANVAS ${width}x${height} | REGIONS=${regions.length} | OVERLAPS=${overlapPairs.length}]`);
  for (const { slot } of regions) {
    const bbox = `${slot.x0.toFixed(3)},${slot.y0.toFixed(3)},${slot.x1.toFixed(3)},${slot.y1.toFixed(3)}`;
    const charTag = slot.characterSlotId ? ` char=${slot.characterSlotId}` : "";
    lines.push(`[REGION:${slot.id} role=${slot.role} bbox=${bbox}${charTag}] ${slot.promptKo || `${REGIONAL_PROMPT_ROLE_LABELS[slot.role]} 영역`}`);
  }
  if (overlapPairs.length > 0) lines.push(`[OVERLAP_BLEND ${overlapPairs.map(([a, b]) => `${a}<->${b}`).join(", ")}]`);

  const summaryKo = regions.length === 0
    ? `지정된 프롬프트 영역이 없어요(${width}×${height}px).`
    : overlapPairs.length > 0
      ? `영역 ${regions.length}개 마스크(${width}×${height}px)를 생성했고 겹침 ${overlapPairs.length}쌍을 페더링 합성 대상으로 기록했어요.`
      : `영역 ${regions.length}개 마스크(${width}×${height}px)를 겹침 없이 분할 생성했어요.`;
  return { width, height, regions, overlapPairs, combinedPromptDirective: lines.join("\n"), summaryKo };
}

/** 마스크(alpha >= 128) 구멍을 경계 안쪽 시딩과 경계 보존 확산 보간으로 로컬 복원한다. */
export function inpaintMaskedRegionLocal(rgba: CutRgbaBuffer, maskRgba: CutRgbaBuffer, iterations = 18): LocalInpaintRegionResult {
  assertCutRgbaBuffer(rgba);
  assertCutRgbaBuffer(maskRgba);
  if (rgba.width !== maskRgba.width || rgba.height !== maskRgba.height) {
    throw new RangeError("원본과 마스크 버퍼 크기가 일치해야 해요.");
  }

  const { width, height } = rgba; const total = width * height;
  const iters = Math.max(4, Math.min(64, Math.round(Number.isFinite(iterations) ? iterations : 18)));
  const out = createCutRgbaBuffer(width, height); out.data.set(rgba.data);
  const isHole = new Uint8Array(total); const known = new Uint8Array(total); const holes: number[] = [];
  for (let p = 0; p < total; p += 1) {
    if ((maskRgba.data[p * 4 + 3] ?? 0) >= 128) { isHole[p] = 1; holes.push(p); } else known[p] = 1;
  }

  if (holes.length > 0 && holes.length < total) {
    const cur = new Float32Array(rgba.data); const nxt = new Float32Array(cur);
    const enqueued = new Uint8Array(total); let frontier: number[] = [];
    for (const p of holes) {
      const x = p % width; const y = (p - x) / width;
      for (let k = 0; k < 8; k += 1) {
        const nx = x + NDX[k]!; const ny = y + NDY[k]!;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && known[ny * width + nx] === 1) { frontier.push(p); enqueued[p] = 1; break; }
      }
    }

    // 경계 안쪽 시딩: 알려진 8이웃 거리 가중 평균으로 층별 초기화
    while (frontier.length > 0) {
      const nextFrontier: number[] = [];
      for (const p of frontier) {
        const x = p % width; const y = (p - x) / width;
        let wSum = 0; let cSum = 0; let rs = 0; let gs = 0; let bs = 0; let as = 0;
        for (let k = 0; k < 8; k += 1) {
          const nx = x + NDX[k]!; const ny = y + NDY[k]!;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const np = ny * width + nx;
          if (known[np] !== 1) continue;
          const ni = np * 4; const w = N_INV_DIST[k]!; const na = cur[ni + 3] ?? 0;
          const cw = w * Math.max(0.05, na / 255);
          wSum += w; cSum += cw;
          rs += (cur[ni] ?? 0) * cw; gs += (cur[ni + 1] ?? 0) * cw; bs += (cur[ni + 2] ?? 0) * cw; as += na * w;
        }
        if (wSum > 0) { const i = p * 4; nxt[i] = rs / cSum; nxt[i + 1] = gs / cSum; nxt[i + 2] = bs / cSum; nxt[i + 3] = as / wSum; }
      }
      for (const p of frontier) { const i = p * 4; cur.set(nxt.subarray(i, i + 4), i); known[p] = 1; }
      for (const p of frontier) {
        const x = p % width; const y = (p - x) / width;
        for (let k = 0; k < 8; k += 1) {
          const nx = x + NDX[k]!; const ny = y + NDY[k]!;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const np = ny * width + nx;
          if (isHole[np] === 1 && known[np] === 0 && enqueued[np] === 0) { enqueued[np] = 1; nextFrontier.push(np); }
        }
      }
      frontier = nextFrontier;
    }

    // 경계 보존 조화 확산 보간
    const twoSigmaSq = 2 * 28 * 28;
    for (let iter = 0; iter < iters; iter += 1) {
      for (const p of holes) {
        const x = p % width; const y = (p - x) / width;
        const i = p * 4; const cr = cur[i]!; const cg = cur[i + 1]!; const cb = cur[i + 2]!;
        let wSum = 0; let rs = 0; let gs = 0; let bs = 0; let as = 0;
        for (let k = 0; k < 8; k += 1) {
          const nx = x + NDX[k]!; const ny = y + NDY[k]!;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const ni = (ny * width + nx) * 4;
          const na = cur[ni + 3]!;
          if (na <= 0.5) continue;
          const nr = cur[ni]!; const ng = cur[ni + 1]!; const nb = cur[ni + 2]!;
          const diffSq = ((nr - cr) ** 2 + (ng - cg) ** 2 + (nb - cb) ** 2) / 3;
          const w = N_HARMONIC[k]! * (na / 255) * (0.15 + 0.85 * Math.exp(-diffSq / twoSigmaSq));
          wSum += w; rs += nr * w; gs += ng * w; bs += nb * w; as += na * w;
        }
        if (wSum > 0) { nxt[i] = rs / wSum; nxt[i + 1] = gs / wSum; nxt[i + 2] = bs / wSum; nxt[i + 3] = as / wSum; }
      }
      for (const p of holes) { const i = p * 4; cur.set(nxt.subarray(i, i + 4), i); }
    }
    for (const p of holes) {
      const i = p * 4;
      out.data[i] = clampByte(cur[i]!); out.data[i + 1] = clampByte(cur[i + 1]!);
      out.data[i + 2] = clampByte(cur[i + 2]!); out.data[i + 3] = clampByte(cur[i + 3]!);
    }
  }

  const inpaintedPixelCount = holes.length < total ? holes.length : 0;
  const summaryKo = inpaintedPixelCount === 0
    ? "복원할 마스크 영역이 없어 원본 버퍼를 그대로 유지했어요."
    : `마스크 영역 ${inpaintedPixelCount.toLocaleString("ko-KR")}px를 ${iters}회 경계 보존 확산으로 로컬 복원했어요.`;
  return { rgba: out, layer: makeLocalBgLayer("cut-local-inpaint", "국소 복원 레이어", out), inpaintedPixelCount, summaryKo };
}

function mirrorIndex(coord: number, limit: number): number {
  if (limit <= 1) return 0;
  const period = (limit - 1) * 2;
  const mod = ((coord % period) + period) % period;
  return mod >= limit ? period - mod : mod;
}

function sampleSmooth3x3(rgba: CutRgbaBuffer, cx: number, cy: number, radius: number): readonly [number, number, number, number] {
  const { width, height, data } = rgba;
  const step = Math.max(1, Math.min(4, radius));
  let rs = 0; let gs = 0; let bs = 0; let as = 0; let wSum = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    const sy = Math.max(0, Math.min(height - 1, cy + dy * step));
    for (let dx = -1; dx <= 1; dx += 1) {
      const sx = Math.max(0, Math.min(width - 1, cx + dx * step));
      const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
      const idx = (sy * width + sx) * 4;
      rs += (data[idx] ?? 0) * w; gs += (data[idx + 1] ?? 0) * w; bs += (data[idx + 2] ?? 0) * w; as += (data[idx + 3] ?? 0) * w;
      wSum += w;
    }
  }
  return [rs / wSum, gs / wSum, bs / wSum, as / wSum];
}

function deterministicPaperGrain(x: number, y: number): number {
  let h = (Math.imul(x + 37, 374761393) ^ Math.imul(y + 17, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  const white = ((h ^ (h >>> 16)) / 0xffffffff) * 2 - 1;
  return white * 0.65 + (Math.sin(x * 0.19 + y * 0.08) + Math.cos(y * 0.23 - x * 0.07)) * 0.175;
}

/** 컷 캔버스를 사방 여백만큼 확장하고 반사 그라데이션·미세 질감으로 경계를 자연스럽게 합성한다. */
export function outpaintExpandCutCanvas(rgba: CutRgbaBuffer, padding: CutOutpaintPadding): OutpaintExpandCanvasResult {
  assertCutRgbaBuffer(rgba);
  const clampPad = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  const top = clampPad(padding.top); const right = clampPad(padding.right); const bottom = clampPad(padding.bottom); const left = clampPad(padding.left);
  const outW = rgba.width + left + right; const outH = rgba.height + top + bottom;
  if (outW > CUT_MAX_DIMENSION_PX || outH > CUT_MAX_DIMENSION_PX) {
    throw new RangeError(`확장 캔버스 크기(${outW}×${outH}px)가 최대 한도(${CUT_MAX_DIMENSION_PX}px)를 넘었어요.`);
  }
  assertCutDimensions(outW, outH);
  const out = createCutRgbaBuffer(outW, outH); const { width: srcW, height: srcH } = rgba;
  for (let sy = 0; sy < srcH; sy += 1) {
    out.data.set(rgba.data.subarray(sy * srcW * 4, (sy + 1) * srcW * 4), ((sy + top) * outW + left) * 4);
  }
  const addedPixelCount = outW * outH - srcW * srcH;
  if (addedPixelCount > 0) {
    let meanR = 0; let meanG = 0; let meanB = 0; let meanSamples = 0;
    if (top > 0 || bottom > 0) {
      for (let x = 0; x < srcW; x += 1) {
        if (top > 0) { const ti = x * 4; meanR += rgba.data[ti] ?? 0; meanG += rgba.data[ti + 1] ?? 0; meanB += rgba.data[ti + 2] ?? 0; meanSamples += 1; }
        if (bottom > 0) { const bi = ((srcH - 1) * srcW + x) * 4; meanR += rgba.data[bi] ?? 0; meanG += rgba.data[bi + 1] ?? 0; meanB += rgba.data[bi + 2] ?? 0; meanSamples += 1; }
      }
    }
    if (left > 0 || right > 0) {
      for (let y = 0; y < srcH; y += 1) {
        if (left > 0) { const li = y * srcW * 4; meanR += rgba.data[li] ?? 0; meanG += rgba.data[li + 1] ?? 0; meanB += rgba.data[li + 2] ?? 0; meanSamples += 1; }
        if (right > 0) { const ri = (y * srcW + srcW - 1) * 4; meanR += rgba.data[ri] ?? 0; meanG += rgba.data[ri + 1] ?? 0; meanB += rgba.data[ri + 2] ?? 0; meanSamples += 1; }
      }
    }
    const denom = Math.max(1, meanSamples); meanR /= denom; meanG /= denom; meanB /= denom;

    const fadeScale = Math.max(10, Math.min(outW, outH) * 0.35);
    for (let oy = 0; oy < outH; oy += 1) {
      const ry = oy - top; const inY = ry >= 0 && ry < srcH;
      for (let ox = 0; ox < outW; ox += 1) {
        const rx = ox - left;
        if (inY && rx >= 0 && rx < srcW) continue;
        const dx = rx < 0 ? -rx : rx >= srcW ? rx - (srcW - 1) : 0;
        const dy = ry < 0 ? -ry : ry >= srcH ? ry - (srcH - 1) : 0;
        const dist = Math.hypot(dx, dy);
        const u = clamp01(dist / fadeScale); const fade = u * u * (3 - 2 * u);
        const edge = sampleSmooth3x3(rgba, Math.max(0, Math.min(srcW - 1, rx)), Math.max(0, Math.min(srcH - 1, ry)), 1);
        const mirror = sampleSmooth3x3(rgba, mirrorIndex(rx, srcW), mirrorIndex(ry, srcH), Math.min(4, 1 + Math.floor(dist / 6)));
        const mMix = 0.25 + 0.55 * clamp01(dist / 8);
        const shift = ry < 0 ? 10 * fade : ry >= srcH ? -8 * fade : 0;
        const grain = deterministicPaperGrain(ox, oy) * 3.8 * clamp01(dist / 3);
        const fBlend = fade * 0.45;
        const dstIdx = (oy * outW + ox) * 4;
        out.data[dstIdx] = clampByte((edge[0] * (1 - mMix) + mirror[0] * mMix) * (1 - fBlend) + (meanR + shift) * fBlend + grain);
        out.data[dstIdx + 1] = clampByte((edge[1] * (1 - mMix) + mirror[1] * mMix) * (1 - fBlend) + (meanG + shift) * fBlend + grain);
        out.data[dstIdx + 2] = clampByte((edge[2] * (1 - mMix) + mirror[2] * mMix) * (1 - fBlend) + (meanB + shift * 0.9) * fBlend + grain * 0.9);
        out.data[dstIdx + 3] = clampByte(edge[3] * (1 - mMix * 0.5) + mirror[3] * (mMix * 0.5));
      }
    }
  }

  const summaryKo = `캔버스를 ${srcW}×${srcH}px에서 ${outW}×${outH}px로 확장해 ${addedPixelCount.toLocaleString("ko-KR")}px 배경을 합성했어요.`;
  return { rgba: out, layer: makeLocalBgLayer("cut-local-outpaint", "캔버스 확장 배경 레이어", out), addedPixelCount, summaryKo };
}

function applyGlossaryLongestFirst(text: string, entries: readonly (readonly [string, string])[]): { readonly text: string; readonly count: number } {
  if (entries.length === 0 || text.length === 0) return { text, count: 0 };
  let out = ""; let pos = 0; let count = 0;
  while (pos < text.length) {
    let hit = false;
    for (const [key, val] of entries) {
      if (text.startsWith(key, pos)) { out += val; pos += key.length; count += 1; hit = true; break; }
    }
    if (!hit) { out += text[pos] ?? ""; pos += 1; }
  }
  return { text: out, count };
}

const charWidthEm = (ch: string): number => (ch === " " ? 0.36 : (ch.codePointAt(0) ?? 0) >= 0x1100 ? 1.0 : 0.58);
const measureStrPx = (text: string, fontPx: number): number => { let em = 0; for (const ch of text) em += charWidthEm(ch); return em * fontPx; };

function wrapByChars(text: string, maxW: number, fontPx: number): string[] {
  const lines: string[] = []; let cur = ""; let curW = 0;
  for (const ch of text) {
    const cw = charWidthEm(ch) * fontPx;
    if (cur.length > 0 && curW + cw > maxW) { lines.push(cur); cur = ch; curW = cw; }
    else { cur += ch; curW += cw; }
  }
  if (cur.length > 0 || lines.length === 0) lines.push(cur);
  return lines;
}

function wrapTextForLang(text: string, maxW: number, fontPx: number, lang: AutoTypesetLang) {
  const lines: string[] = []; const spacePx = charWidthEm(" ") * fontPx; let hadForcedWordBreak = false;
  for (const rawPara of text.replace(/\r\n?/gu, "\n").split("\n")) {
    const para = rawPara.trim();
    if (para.length === 0) { lines.push(""); continue; }
    if (lang === "ja" || lang === "zh") { lines.push(...wrapByChars(para, maxW, fontPx)); continue; }
    let cur = ""; let curW = 0;
    for (const word of para.split(/\s+/u)) {
      const wordW = measureStrPx(word, fontPx);
      if (cur.length > 0 && curW + spacePx + wordW <= maxW) { cur = `${cur} ${word}`; curW += spacePx + wordW; continue; }
      if (cur.length > 0) lines.push(cur);
      if (wordW <= maxW) { cur = word; curW = wordW; }
      else {
        hadForcedWordBreak = true;
        const parts = wrapByChars(word, maxW, fontPx);
        lines.push(...parts.slice(0, -1));
        cur = parts[parts.length - 1] ?? ""; curW = measureStrPx(cur, fontPx);
      }
    }
    if (cur.length > 0) lines.push(cur);
  }
  return { lines, maxLineWidthPx: lines.reduce((acc, l) => Math.max(acc, measureStrPx(l, fontPx)), 0), hadForcedWordBreak };
}

/** 용어집 고정 치환과 언어별 줄바꿈·타원 안전영역 자동 폰트 맞춤으로 에피소드 말풍선을 일괄 식자한다. */
export function localizeAndSmartTypesetEpisode(input: LocalizeAndSmartTypesetInput): LocalizeAndSmartTypesetResult {
  const { elements, targetLang, glossary, baseFontPx } = input;
  const sortedGlossary: (readonly [string, string])[] = glossary
    ? Object.entries(glossary).filter(([k]) => k.length > 0).sort(([a], [b]) => b.length - a.length || a.localeCompare(b))
    : [];
  let processedBubbleCount = 0; let adjustedFontCount = 0; let overflowRiskCount = 0; let glossaryAppliedCount = 0;

  const updatedElements: El[] = elements.map((el) => {
    if (el.type !== "bubble" || el.hidden) return el;
    const bubble: Extract<El, { type: "bubble" }> = el;
    processedBubbleCount += 1;
    const sub = applyGlossaryLongestFirst(bubble.text, sortedGlossary);
    glossaryAppliedCount += sub.count;

    const safeW = Math.max(8, bubble.width * 0.72); const safeH = Math.max(8, bubble.height * 0.68);
    const lineHeight = typeof bubble.lineHeight === "number" && Number.isFinite(bubble.lineHeight) && bubble.lineHeight >= 0.9 ? bubble.lineHeight : 1.25;
    const rawStart = bubble.fontSize ?? baseFontPx ?? 14;
    const normalizedText = sub.text.replace(/\r\n?/gu, "\n").replace(/([^\n])\n([^\n])/gu, "$1 $2");
    const startFont = Math.max(MIN_FONT_PX, Math.min(Math.max(MAX_FONT_PX, Math.round(Number.isFinite(bubble.fontSize ?? NaN) ? bubble.fontSize! : MAX_FONT_PX)), Math.round(Number.isFinite(rawStart) ? rawStart : 14)));
    let chosenFont = MIN_FONT_PX; let chosenWrap = wrapTextForLang(normalizedText, safeW, MIN_FONT_PX, targetLang);
    let fittedClean = false; let fallbackFit: { readonly font: number; readonly wrap: typeof chosenWrap } | null = null;
    for (let fontPx = startFont; fontPx >= MIN_FONT_PX; fontPx -= 1) {
      const wrap = wrapTextForLang(normalizedText, safeW, fontPx, targetLang);
      const fitsBox = wrap.lines.length * fontPx * lineHeight <= safeH && wrap.maxLineWidthPx <= safeW + 0.5;
      if (fitsBox && !wrap.hadForcedWordBreak) { chosenFont = fontPx; chosenWrap = wrap; fittedClean = true; break; }
      if (fitsBox && !fallbackFit) fallbackFit = { font: fontPx, wrap };
    }
    if (!fittedClean && fallbackFit) { chosenFont = fallbackFit.font; chosenWrap = fallbackFit.wrap; fittedClean = true; }
    if (!fittedClean) overflowRiskCount += 1;
    if (chosenFont !== (bubble.fontSize ?? startFont)) adjustedFontCount += 1;

    const nextBubble: BubbleEl & typeof el = { ...bubble, text: chosenWrap.lines.join("\n"), fontSize: chosenFont };
    return nextBubble;
  });

  const summaryKo = `${AUTO_TYPESET_LANG_LABELS[targetLang]} 말풍선 ${processedBubbleCount}개를 자동 식자했어요(용어 치환 ${glossaryAppliedCount}건, 글자 크기 조정 ${adjustedFontCount}건, 넘침 위험 ${overflowRiskCount}건).`;
  return { updatedElements, report: { targetLang, processedBubbleCount, adjustedFontCount, overflowRiskCount, glossaryAppliedCount, summaryKo } };
}
