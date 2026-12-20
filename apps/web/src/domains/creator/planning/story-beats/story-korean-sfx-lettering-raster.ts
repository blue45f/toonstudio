/**
 * 한국 웹툰 의성어·의태어(SFX) 음향 조형 분류(폭발 스타버스트 · 심장 파동 링 · 참격 섬광 · 질주 스트림) 및
 * 캡슐 세그먼트 SDF 한글 자모 스트로크 기반 독립 효과음 타이포 레이어(`04_효과음_타이포레이어`) 래스터라이저.
 */
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
  type RawRgbaBuffer,
} from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import type {
  PlotrCameraSide,
  PlotrCutCard,
  PlotrDocumentState,
  StoryCutImage,
} from "./story-beat-types";

export type KoreanSfxVisualArchetype =
  | "impact-burst"
  | "heartbeat-pulse"
  | "slash-flash"
  | "wind-glide";

export function classifyKoreanSfxArchetype(sfxText: string): KoreanSfxVisualArchetype {
  const s = sfxText.trim();
  if (/두근|콩닥|움찔/u.test(s)) return "heartbeat-pulse";
  if (/챙|번쩍|파앗|카앙|쨍/u.test(s)) return "slash-flash";
  if (/스윽|사락|휘이잉|쏴아|우웅/u.test(s)) return "wind-glide";
  return "impact-burst";
}

function retainCutHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

function sdfSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 1e-6 ? Math.max(0, Math.min(1, (pax * bax + pay * bay) / denom)) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h);
}

/**
 * 한글 SFX 음절 코드포인트로부터 결정론적 만화 손글씨 자모 골격 세그먼트(초성·중성·종성·느낌표)까지의 최소 SDF 거리를 평가한다.
 */
function evalStylizedHangulSfxGlyphSdf(
  nx: number,
  ny: number,
  codePoint: number,
): number {
  // nx, ny in [-1, 1] 글리프 로컬 좌표
  if (codePoint === 33) {
    // '!' 느낌표
    const bar = sdfSegment2D(nx, ny, 0.05, -0.78, -0.04, 0.25) - 0.14;
    const dot = Math.hypot(nx + 0.06, ny - 0.68) - 0.16;
    return Math.min(bar, dot);
  }
  if (codePoint === 8230 || codePoint === 46) {
    // '…' 말줄임표
    return Math.min(
      Math.hypot(nx + 0.45, ny - 0.15) - 0.13,
      Math.hypot(nx, ny - 0.15) - 0.13,
      Math.hypot(nx - 0.45, ny - 0.15) - 0.13,
    );
  }

  const isHangulSyllable = codePoint >= 0xac00 && codePoint <= 0xd7a3;
  const offset = isHangulSyllable ? codePoint - 0xac00 : codePoint;
  const choseong = isHangulSyllable ? Math.floor(offset / 588) : offset % 19;
  const jungseong = isHangulSyllable ? Math.floor((offset % 588) / 28) : (offset >> 3) % 21;
  const jongseong = isHangulSyllable ? offset % 28 : offset % 5;

  let d = 99;
  // 초성 상단·좌상단 역동적 사선 만화 획
  d = Math.min(d, sdfSegment2D(nx, ny, -0.68, -0.68, 0.34, -0.74));
  if (choseong % 3 === 0) {
    d = Math.min(d, sdfSegment2D(nx, ny, 0.32, -0.74, 0.18, -0.08));
    d = Math.min(d, sdfSegment2D(nx, ny, -0.62, -0.34, 0.26, -0.38));
  } else if (choseong % 3 === 1) {
    d = Math.min(d, sdfSegment2D(nx, ny, -0.64, -0.68, -0.58, -0.06));
    d = Math.min(d, sdfSegment2D(nx, ny, -0.58, -0.06, 0.3, -0.1));
  } else {
    const ring = Math.abs(Math.hypot(nx + 0.18, ny + 0.38) - 0.34);
    d = Math.min(d, ring);
  }

  // 중성 수직(ㅏ/ㅓ/ㅣ) 또는 수평(ㅗ/ㅜ/ㅡ) 기둥 획
  const isVerticalVowel = jungseong < 8 || jungseong === 20;
  if (isVerticalVowel) {
    d = Math.min(d, sdfSegment2D(nx, ny, 0.58, -0.78, 0.52, 0.24));
    d = Math.min(d, sdfSegment2D(nx, ny, 0.55, -0.28, 0.82, -0.3));
  } else {
    d = Math.min(d, sdfSegment2D(nx, ny, -0.72, 0.14, 0.72, 0.08));
    d = Math.min(d, sdfSegment2D(nx, ny, 0, -0.12, -0.02, 0.22));
  }

  // 종성 받침(ㅇ/ㄴ/ㅁ/ㄱ 등)
  if (jongseong > 0) {
    if (jongseong === 21) {
      d = Math.min(d, Math.abs(Math.hypot(nx + 0.04, ny - 0.56) - 0.24));
    } else {
      d = Math.min(d, sdfSegment2D(nx, ny, -0.46, 0.44, 0.48, 0.4));
      d = Math.min(d, sdfSegment2D(nx, ny, 0.48, 0.4, 0.42, 0.76));
      d = Math.min(d, sdfSegment2D(nx, ny, -0.46, 0.76, 0.42, 0.76));
    }
  }

  return d - 0.125;
}

export interface KoreanSfxStampSpec {
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusPx: number;
  readonly sfxText: string;
}

/**
 * 대상 RGBA 레이어(투명 독립 효과음 레이어 또는 컷 합성 버퍼) 위에
 * 음향 조형 배지(스타버스트·파동·섬광)와 이중 테두리 한글 SFX 타이포그래피를 무할당 루프로 합성한다.
 */
export function rasterizeKoreanSfxOnRgba(
  targetRgba: Uint8Array | Uint8ClampedArray,
  canvasWidth: number,
  canvasHeight: number,
  spec: KoreanSfxStampSpec,
): void {
  const cleanText = spec.sfxText.trim().slice(0, 6);
  if (!cleanText) return;

  const archetype = classifyKoreanSfxArchetype(cleanText);
  const { centerX: cx, centerY: cy, radiusPx: r } = spec;
  const glyphs = Array.from(cleanText).map((ch) => ch.codePointAt(0) ?? 33);

  const palette =
    archetype === "impact-burst"
      ? { fillTop: [255, 224, 72] as const, fillBot: [242, 74, 46] as const, aura: [255, 118, 52] as const }
      : archetype === "heartbeat-pulse"
        ? { fillTop: [255, 198, 224] as const, fillBot: [228, 72, 134] as const, aura: [244, 114, 168] as const }
        : archetype === "slash-flash"
          ? { fillTop: [238, 252, 255] as const, fillBot: [92, 198, 255] as const, aura: [130, 224, 255] as const }
          : { fillTop: [236, 248, 255] as const, fillBot: [126, 174, 232] as const, aura: [164, 206, 248] as const };

  const minX = Math.max(0, Math.floor(cx - r * 1.45));
  const maxX = Math.min(canvasWidth - 1, Math.ceil(cx + r * 1.45));
  const minY = Math.max(0, Math.floor(cy - r * 1.05));
  const maxY = Math.min(canvasHeight - 1, Math.ceil(cy + r * 1.05));

  // 1) 배후 음향 에너지 오라(스타버스트 / 심장 파동 링 / 참격 섬광)
  for (let y = minY; y <= maxY; y += 1) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - cx;
      const dist = Math.hypot(dx * 0.82, dy * 1.08);
      const angle = Math.atan2(dy, dx);
      let auraAlpha = 0;

      if (archetype === "impact-burst") {
        const spikes = r * (0.76 + 0.28 * Math.abs(Math.cos(angle * 7)));
        if (dist <= spikes) {
          auraAlpha = dist > spikes - 2.2 ? 0.92 : 0.34;
        }
      } else if (archetype === "heartbeat-pulse") {
        const ring1 = Math.abs(dist - r * 0.66);
        const ring2 = Math.abs(dist - r * 0.92);
        if (ring1 < 2.2 || ring2 < 1.6) auraAlpha = 0.62;
      } else if (archetype === "slash-flash") {
        const rotU = dx * 0.86 - dy * 0.5;
        const rotV = dx * 0.5 + dy * 0.86;
        if (Math.abs(rotU) < r * 1.32 && Math.abs(rotV) < Math.max(1.8, r * 0.16 * (1 - Math.abs(rotU) / (r * 1.35)))) {
          auraAlpha = 0.76;
        }
      } else {
        const waveY = dy - Math.sin((dx / Math.max(1, r)) * 3.4) * (r * 0.16);
        if (Math.abs(dx) < r * 1.2 && Math.abs(waveY) < r * 0.22) auraAlpha = 0.42;
      }

      if (auraAlpha <= 0.02) continue;
      const isEdge = archetype === "impact-burst" && auraAlpha > 0.8;
      const sr = isEdge ? 24 : palette.aura[0];
      const sg = isEdge ? 26 : palette.aura[1];
      const sb = isEdge ? 36 : palette.aura[2];

      const p = (y * canvasWidth + x) * 4;
      const dstA = (targetRgba[p + 3] ?? 0) / 255;
      const outA = auraAlpha + dstA * (1 - auraAlpha);
      targetRgba[p] = Math.round((sr * auraAlpha + (targetRgba[p] ?? 0) * dstA * (1 - auraAlpha)) / outA);
      targetRgba[p + 1] = Math.round((sg * auraAlpha + (targetRgba[p + 1] ?? 0) * dstA * (1 - auraAlpha)) / outA);
      targetRgba[p + 2] = Math.round((sb * auraAlpha + (targetRgba[p + 2] ?? 0) * dstA * (1 - auraAlpha)) / outA);
      targetRgba[p + 3] = Math.round(outA * 255);
    }
  }

  // 2) 이중 아웃라인(흰색 바깥 테두리 + 먹선 안쪽 테두리 + 그라데이션 코어) 한글 SFX 글리프
  const glyphCount = glyphs.length;
  const glyphHalfSize = Math.max(7, Math.min(r * 0.48, (r * 1.18) / Math.max(1.4, glyphCount * 0.72)));
  const stepX = glyphHalfSize * 1.62;
  const startX = cx - ((glyphCount - 1) * stepX) * 0.5;
  // 우상향 역동적 만화 기울기 (-8deg)
  const tiltSlope = -0.14;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      let minGlyphSdf = 99;
      for (let g = 0; g < glyphCount; g += 1) {
        const gx = startX + g * stepX;
        const gy = cy + (g - (glyphCount - 1) * 0.5) * stepX * tiltSlope;
        const nx = (x - gx + (y - gy) * 0.14) / glyphHalfSize;
        const ny = (y - gy) / glyphHalfSize;
        if (Math.abs(nx) > 1.35 || Math.abs(ny) > 1.35) continue;
        const d = evalStylizedHangulSfxGlyphSdf(nx, ny, glyphs[g]!);
        if (d < minGlyphSdf) minGlyphSdf = d;
      }

      if (minGlyphSdf > 0.28) continue;
      let sr: number;
      let sg: number;
      let sb: number;
      let cov = 1;

      if (minGlyphSdf <= 0) {
        const gyT = Math.max(0, Math.min(1, (y - (cy - glyphHalfSize)) / Math.max(1, glyphHalfSize * 2)));
        sr = Math.round(palette.fillTop[0] + (palette.fillBot[0] - palette.fillTop[0]) * gyT);
        sg = Math.round(palette.fillTop[1] + (palette.fillBot[1] - palette.fillTop[1]) * gyT);
        sb = Math.round(palette.fillTop[2] + (palette.fillBot[2] - palette.fillTop[2]) * gyT);
      } else if (minGlyphSdf <= 0.14) {
        sr = 18;
        sg = 20;
        sb = 30;
      } else {
        sr = 252;
        sg = 253;
        sb = 255;
        cov = Math.max(0, Math.min(1, (0.28 - minGlyphSdf) / 0.14));
      }

      const p = (y * canvasWidth + x) * 4;
      const dstA = (targetRgba[p + 3] ?? 0) / 255;
      const outA = cov + dstA * (1 - cov);
      if (outA <= 1e-4) continue;
      targetRgba[p] = Math.round((sr * cov + (targetRgba[p] ?? 0) * dstA * (1 - cov)) / outA);
      targetRgba[p + 1] = Math.round((sg * cov + (targetRgba[p + 1] ?? 0) * dstA * (1 - cov)) / outA);
      targetRgba[p + 2] = Math.round((sb * cov + (targetRgba[p + 2] ?? 0) * dstA * (1 - cov)) / outA);
      targetRgba[p + 3] = Math.round(outA * 255);
    }
  }
}

export function resolveCutSfxAnchor(
  panelLeftX: number,
  panelTopY: number,
  panelW: number,
  panelH: number,
  cameraSide: PlotrCameraSide,
): { readonly centerX: number; readonly centerY: number; readonly radiusPx: number } {
  const sfxOnRight = cameraSide === "left";
  return {
    centerX: Math.round(panelLeftX + panelW * (sfxOnRight ? 0.74 : 0.26)),
    centerY: Math.round(panelTopY + panelH * 0.74),
    radiusPx: Math.max(18, Math.min(46, Math.round(Math.min(panelW, panelH) * 0.16))),
  };
}

/** 선택 컷 이미지 위에 한글 만화 효과음(SFX) 조형 타이포그래피를 실픽셀로 스탬핑한다. */
export function bakeCutKoreanSfxStampOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  overrideSfxText?: string,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const sfxText = (overrideSfxText ?? target.sfxText).trim() || "쾅!";

  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지의 형식이나 크기는 로컬 편집에서 지원하지 않아요. 원본은 변경하지 않았어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });

  const out = new Uint8Array(source.pixels);
  const anchor = resolveCutSfxAnchor(0, 0, source.width, source.height, target.cameraSide);
  rasterizeKoreanSfxOnRgba(out, source.width, source.height, {
    ...anchor,
    sfxText,
  });

  const dataUrl = encodeRgbaPixelsToPngDataUrl(source.width, source.height, out);
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: source.width,
    height: source.height,
    model: "local-korean-sfx-letterer",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[한글 효과음 타이포 스탬프:${sfxText}] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      sfxStamp: sfxText,
    }),
  });
  const retained = retainCutHistory(target);

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            sfxText,
            generatedImage: rendered,
            renderReady: true,
            ...(retained ? { sourceImages: retained } : {}),
          }
        : c,
    ),
  };
}
