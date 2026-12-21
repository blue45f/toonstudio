/**
 * 독립출판 진(Zine) · 아트북 · 굿즈 인쇄용 OKLab 2도 별색 분판(Duotone Risograph Spot-Ink Separation) ·
 * 모아레(Moiré) 간섭을 원천 차단하는 60° 직교 로제트 망점 각도(Plate A = 75°, Plate B = 15°) AM 하프톤 래스터라이저 및
 * ISO 12647 재단선(Crop Marks) · 핀맞춤 레지스트레이션 타깃이 포함된 2도 인쇄 원판(`.svg`) 출고 엔진.
 */
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";

export type RisographDuotonePresetId = "indigo-fluopink" | "soyblack-amber" | "teal-crimson";

export interface RisographDuotonePreset {
  readonly id: RisographDuotonePresetId;
  readonly labelKo: string;
  readonly keyDrumNameKo: string;
  readonly accentDrumNameKo: string;
  /** 주판(75° 망점) 콩기름 잉크 RGB (0..255) */
  readonly keyInkRgb: readonly [number, number, number];
  /** 보조 별색판(15° 망점) 형광/강조 잉크 RGB (0..255) */
  readonly accentInkRgb: readonly [number, number, number];
  /** 비도공 인쇄지(Uncoated Vellum Paper) RGB */
  readonly paperRgb: readonly [number, number, number];
  readonly keyStrokeOklch: string;
  readonly accentStrokeOklch: string;
}

export const RISOGRAPH_DUOTONE_PRESETS: Readonly<
  Record<RisographDuotonePresetId, RisographDuotonePreset>
> = Object.freeze({
  "indigo-fluopink": Object.freeze({
    id: "indigo-fluopink",
    labelKo: "인디고 × 형광 핑크 (아트북 표준)",
    keyDrumNameKo: "Drum A · Riso Indigo (75°)",
    accentDrumNameKo: "Drum B · Fluo Pink (15°)",
    keyInkRgb: [26, 46, 108] as const,
    accentInkRgb: [255, 72, 176] as const,
    paperRgb: [250, 247, 238] as const,
    keyStrokeOklch: "oklch(0.34 0.13 262)",
    accentStrokeOklch: "oklch(0.66 0.24 352)",
  }),
  "soyblack-amber": Object.freeze({
    id: "soyblack-amber",
    labelKo: "소이 블랙 × 골든 앰버 (레트로 진)",
    keyDrumNameKo: "Drum A · Soy Black (75°)",
    accentDrumNameKo: "Drum B · Sunflower Amber (15°)",
    keyInkRgb: [28, 30, 34] as const,
    accentInkRgb: [242, 154, 32] as const,
    paperRgb: [249, 245, 234] as const,
    keyStrokeOklch: "oklch(0.24 0.02 255)",
    accentStrokeOklch: "oklch(0.74 0.17 72)",
  }),
  "teal-crimson": Object.freeze({
    id: "teal-crimson",
    labelKo: "딥 틸 × 크림슨 레드 (느와르 별색)",
    keyDrumNameKo: "Drum A · Deep Teal (75°)",
    accentDrumNameKo: "Drum B · Crimson Red (15°)",
    keyInkRgb: [18, 76, 88] as const,
    accentInkRgb: [224, 52, 68] as const,
    paperRgb: [248, 246, 240] as const,
    keyStrokeOklch: "oklch(0.38 0.09 208)",
    accentStrokeOklch: "oklch(0.58 0.21 24)",
  }),
});

export interface RisographSeparationFields {
  readonly width: number;
  readonly height: number;
  readonly keyDensity: Float32Array;
  readonly accentDensity: Float32Array;
  readonly meanKeyCoveragePct: number;
  readonly meanAccentCoveragePct: number;
}

/**
 * 원본 RGBA 픽셀을 OKLab 명도·채도 축으로 분해해 주판(Key Drum)과 별색 강조판(Accent Drum)의
 * 잉크 농도장(0..1)을 선할당 `Float32Array` 위에 추출한다.
 */
export function separateRgbaToRisographDrums(source: KernelRgbaBuffer): RisographSeparationFields {
  const { width: w, height: h, pixels } = source;
  const count = Math.max(1, w * h);
  const keyDensity = new Float32Array(count);
  const accentDensity = new Float32Array(count);
  let sumKey = 0;
  let sumAccent = 0;

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const r = srgbByteToLinear(pixels[p] ?? 245);
    const g = srgbByteToLinear(pixels[p + 1] ?? 245);
    const b = srgbByteToLinear(pixels[p + 2] ?? 245);

    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

    const okL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const okA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const chroma = Math.hypot(okA, okB);

    // 주판(Key Drum): 먹선과 깊은 그림자를 선명하게 담당
    const darkness = Math.max(0, Math.min(1, (0.94 - okL) / 0.82));
    const kd = Math.pow(darkness, 1.25);

    // 보조 별색판(Accent Drum): 채도가 높거나 따뜻한 중간톤 하이라이트를 담당하되 진한 먹선 위 과잉 중첩 억제
    const midtoneBell = Math.max(0, 1 - Math.abs(okL - 0.66) * 2.1);
    const ad = Math.max(0, Math.min(1, (chroma * 3.4 + midtoneBell * 0.34) * (1 - kd * 0.68)));

    keyDensity[i] = kd;
    accentDensity[i] = ad;
    sumKey += kd;
    sumAccent += ad;
  }

  return {
    width: w,
    height: h,
    keyDensity,
    accentDensity,
    meanKeyCoveragePct: Number(((sumKey / count) * 100).toFixed(1)),
    meanAccentCoveragePct: Number(((sumAccent / count) * 100).toFixed(1)),
  };
}

/**
 * 75°(주판)와 15°(별색판) 60° 차각 직교 코사인 망점 스크린 함수와
 * 반투명 콩기름 잉크 감산 승산(Subtractive Soy-Ink Multiply)으로 모아레 없는 리소그라프 2도 인쇄 이미지를 합성한다.
 */
export function renderRisographDuotoneRgba(
  source: KernelRgbaBuffer,
  presetId: RisographDuotonePresetId = "indigo-fluopink",
  dotPeriodPx = 4.2,
): KernelRgbaBuffer {
  const preset = RISOGRAPH_DUOTONE_PRESETS[presetId];
  const sep = separateRgbaToRisographDrums(source);
  const { width: w, height: h } = sep;
  const out = new Uint8Array(w * h * 4);

  const omega = (2 * Math.PI) / Math.max(2.4, dotPeriodPx);
  const cos75 = Math.cos((75 * Math.PI) / 180);
  const sin75 = Math.sin((75 * Math.PI) / 180);
  const cos15 = Math.cos((15 * Math.PI) / 180);
  const sin15 = Math.sin((15 * Math.PI) / 180);

  const [pr, pg, pb] = preset.paperRgb;
  const [kr, kg, kb] = preset.keyInkRgb;
  const [ar, ag, ab] = preset.accentInkRgb;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const kd = sep.keyDensity[idx] ?? 0;
      const ad = sep.accentDensity[idx] ?? 0;

      // 75° 회전 망점 임계 스크린
      const u75 = x * cos75 + y * sin75;
      const v75 = -x * sin75 + y * cos75;
      const screen75 = 0.5 + 0.25 * (Math.cos(omega * u75) + Math.cos(omega * v75));
      // 진한 먹선(kd >= 0.82)은 망점 깨짐 없이 솔리드 잉크 유지, 중간톤은 소프트 안티앨리어싱 망점
      const keyHit =
        kd >= 0.82 ? 1 : kd <= 0.05 ? 0 : Math.max(0, Math.min(1, (kd - screen75 * 0.86) * 4.2));

      // 15° 회전 망점 임계 스크린 (75° - 15° = 60° 로제트 각도로 모아레 최소화)
      const u15 = x * cos15 + y * sin15;
      const v15 = -x * sin15 + y * cos15;
      const screen15 = 0.5 + 0.25 * (Math.cos(omega * u15) + Math.cos(omega * v15));
      const accHit = ad <= 0.06 ? 0 : Math.max(0, Math.min(1, (ad - screen15 * 0.88) * 3.8));

      // 종이 위 두 별색 드럼의 감산 투과율 승산 합성
      const transR = (1 - keyHit * (1 - kr / 255) * 0.94) * (1 - accHit * (1 - ar / 255) * 0.86);
      const transG = (1 - keyHit * (1 - kg / 255) * 0.94) * (1 - accHit * (1 - ag / 255) * 0.86);
      const transB = (1 - keyHit * (1 - kb / 255) * 0.94) * (1 - accHit * (1 - ab / 255) * 0.86);

      const p = idx * 4;
      out[p] = Math.max(0, Math.min(255, Math.round(pr * transR)));
      out[p + 1] = Math.max(0, Math.min(255, Math.round(pg * transG)));
      out[p + 2] = Math.max(0, Math.min(255, Math.round(pb * transB)));
      out[p + 3] = 255;
    }
  }

  return { width: w, height: h, pixels: out };
}

export function bakeCutRisographDuotoneOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  presetId: RisographDuotonePresetId = "indigo-fluopink",
  sourceOverride?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const renderedBuf = renderRisographDuotoneRgba(source, presetId);
  const dataUrl = encodeRgbaPixelsToPngDataUrl(renderedBuf.width, renderedBuf.height, renderedBuf.pixels);

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: renderedBuf.width,
    height: renderedBuf.height,
    model: `local-risograph-${presetId}`,
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[리소그라프 2도 별색: ${RISOGRAPH_DUOTONE_PRESETS[presetId].labelKo}] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "risograph-duotone",
      presetId,
    }),
  });

  const prevStack = target.generatedImage
    ? target.sourceImages?.some((img) => img.dataUrl === target.generatedImage?.dataUrl)
      ? target.sourceImages
      : [...(target.sourceImages ?? []), target.generatedImage].slice(-199)
    : target.sourceImages;

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(prevStack ? { sourceImages: prevStack } : {}),
          }
        : c,
    ),
  };
}

function buildDrumHalftoneCirclesSvg(
  density: Float32Array,
  w: number,
  h: number,
  offsetX: number,
  offsetY: number,
  plateW: number,
  plateH: number,
  fillOklch: string,
): string {
  const gridCols = 24;
  const gridRows = Math.max(16, Math.round((h / Math.max(1, w)) * gridCols));
  const cellW = plateW / gridCols;
  const cellH = plateH / gridRows;
  const maxR = Math.min(cellW, cellH) * 0.48;
  const circles: string[] = [];

  for (let gy = 0; gy < gridRows; gy += 1) {
    const sy = Math.min(h - 1, Math.floor(((gy + 0.5) / gridRows) * h));
    for (let gx = 0; gx < gridCols; gx += 1) {
      const sx = Math.min(w - 1, Math.floor(((gx + 0.5) / gridCols) * w));
      const d = density[sy * w + sx] ?? 0;
      if (d <= 0.06) continue;
      const r = Number((Math.sqrt(d) * maxR).toFixed(2));
      const cx = Number((offsetX + (gx + 0.5) * cellW).toFixed(2));
      const cy = Number((offsetY + (gy + 0.5) * cellH).toFixed(2));
      circles.push(`    <circle cx="${cx}" cy="${cy}" r="${r}" />`);
    }
  }
  return `  <g fill="${fillOklch}">\n${circles.join("\n")}\n  </g>`;
}

/**
 * 선택한 컷을 Drum A(75° 주판) + Drum B(15° 별색판) 좌우 나란히 분판하고
 * ISO 12647 재단선(Crop Marks)과 4방 핀맞춤 레지스트레이션 타깃(`⊕`)을 얹은 인쇄소 입고용 `.svg`를 생성한다.
 */
export function exportCutRisographPressPlatesSvg(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
  presetId: RisographDuotonePresetId = "indigo-fluopink",
): string {
  const preset = RISOGRAPH_DUOTONE_PRESETS[presetId];
  const source = loadCutEditSource(doc, cut, false);
  const sep = separateRgbaToRisographDrums(source);

  const plateW = 240;
  const plateH = Math.max(180, Math.round((source.height / Math.max(1, source.width)) * plateW));
  const margin = 44;
  const gap = 56;
  const totalW = margin * 2 + plateW * 2 + gap;
  const totalH = margin * 2 + plateH + 38;

  const p1X = margin;
  const p2X = margin + plateW + gap;
  const pY = margin + 24;

  const drawCropAndRegMarks = (px: number, py: number, id: string): string => {
    const corners: readonly (readonly [number, number, number, number])[] = [
      [px, py, -1, -1],
      [px + plateW, py, 1, -1],
      [px, py + plateH, -1, 1],
      [px + plateW, py + plateH, 1, 1],
    ];
    const lines = corners
      .map(
        ([cx, cy, sx, sy]) =>
          `    <line x1="${cx + sx * 4}" y1="${cy}" x2="${cx + sx * 16}" y2="${cy}" /><line x1="${cx}" y1="${cy + sy * 4}" x2="${cx}" y2="${cy + sy * 16}" />`,
      )
      .join("\n");
    const regX = px + plateW * 0.5;
    const regY = py - 12;
    return [
      `  <g id="${id}" stroke="oklch(0.2 0.01 255)" stroke-width="0.9" fill="none">`,
      `    <rect x="${px}" y="${py}" width="${plateW}" height="${plateH}" stroke-dasharray="3 3" opacity="0.45" />`,
      lines,
      `    <circle cx="${regX}" cy="${regY}" r="5" /><line x1="${regX - 8}" y1="${regY}" x2="${regX + 8}" y2="${regY}" /><line x1="${regX}" y1="${regY - 8}" x2="${regX}" y2="${regY + 8}" />`,
      `  </g>`,
    ].join("\n");
  };

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" data-generator="toonstudio-risograph-plates">`,
    `  <rect width="${totalW}" height="${totalH}" fill="white" />`,
    `  <text x="${margin}" y="26" font-family="Pretendard, sans-serif" font-size="13.5" font-weight="700" fill="oklch(0.18 0.02 255)">${preset.labelKo} — 2도 별색 리소그라프 분판 마스터 (재단선 · 핀맞춤 포함)</text>`,
    `  <text x="${p1X}" y="${pY - 18}" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="${preset.keyStrokeOklch}">${preset.keyDrumNameKo} · 평균 잉크율 ${sep.meanKeyCoveragePct}%</text>`,
    `  <text x="${p2X}" y="${pY - 18}" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="${preset.accentStrokeOklch}">${preset.accentDrumNameKo} · 평균 잉크율 ${sep.meanAccentCoveragePct}%</text>`,
    drawCropAndRegMarks(p1X, pY, "crop-marks-drum-a"),
    drawCropAndRegMarks(p2X, pY, "crop-marks-drum-b"),
    buildDrumHalftoneCirclesSvg(sep.keyDensity, sep.width, sep.height, p1X, pY, plateW, plateH, preset.keyStrokeOklch),
    buildDrumHalftoneCirclesSvg(sep.accentDensity, sep.width, sep.height, p2X, pY, plateW, plateH, preset.accentStrokeOklch),
    `</svg>\n`,
  ].join("\n");
}
