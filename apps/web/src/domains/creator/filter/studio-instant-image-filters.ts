/**
 * 즉시 이미지 필터 5종(Blur · Brightness · Contrast · Saturate · Hue) 순수 커널 +
 * ±5 중앙 스냅 + 지능형 리소스 캐시 연동.
 */

import { getSharedResourceCache } from "@/shared/runtime/intelligent-resource-cache";

export interface InstantImageFilterValues {
  /** 흐림 (0..24 px) */
  readonly blurPx: number;
  /** 밝기 (-100..100, ±5 스냅 -> 0) */
  readonly brightnessPct: number;
  /** 대비 (-100..100, ±5 스냅 -> 0) */
  readonly contrastPct: number;
  /** 채도 (-100..100, ±5 스냅 -> 0) */
  readonly saturatePct: number;
  /** 색조 회전 (-180..180 deg, ±5 스냅 -> 0) */
  readonly hueDeg: number;
}

export const DEFAULT_INSTANT_IMAGE_FILTERS: InstantImageFilterValues = Object.freeze({
  blurPx: 0,
  brightnessPct: 0,
  contrastPct: 0,
  saturatePct: 0,
  hueDeg: 0,
});

export interface InstantImageFilterSliderSpec {
  readonly key: keyof InstantImageFilterValues;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: string;
}

export const INSTANT_IMAGE_FILTER_SPECS: readonly InstantImageFilterSliderSpec[] = Object.freeze([
  { key: "blurPx", labelKo: "흐림 (Blur)", labelEn: "Blur", min: 0, max: 24, step: 0.5, unit: "px" },
  { key: "brightnessPct", labelKo: "밝기 (Brightness)", labelEn: "Brightness", min: -100, max: 100, step: 1, unit: "%" },
  { key: "contrastPct", labelKo: "대비 (Contrast)", labelEn: "Contrast", min: -100, max: 100, step: 1, unit: "%" },
  { key: "saturatePct", labelKo: "채도 (Saturate)", labelEn: "Saturation", min: -100, max: 100, step: 1, unit: "%" },
  { key: "hueDeg", labelKo: "색조 (Hue)", labelEn: "Hue", min: -180, max: 180, step: 1, unit: "°" },
]);

export function snapCenterFiveFilterValue(rawValue: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, rawValue));
  if (min < 0 && Math.abs(clamped) <= 5) {
    return 0;
  }
  return clamped;
}

export function normalizeInstantImageFilterValues(
  values: Partial<InstantImageFilterValues>,
): InstantImageFilterValues {
  return {
    blurPx: Math.max(0, Math.min(24, Number((values.blurPx ?? 0).toFixed(1)))),
    brightnessPct: snapCenterFiveFilterValue(Math.round(values.brightnessPct ?? 0), -100, 100),
    contrastPct: snapCenterFiveFilterValue(Math.round(values.contrastPct ?? 0), -100, 100),
    saturatePct: snapCenterFiveFilterValue(Math.round(values.saturatePct ?? 0), -100, 100),
    hueDeg: snapCenterFiveFilterValue(Math.round(values.hueDeg ?? 0), -180, 180),
  };
}

export function buildInstantCssFilterString(rawValues: InstantImageFilterValues): string {
  const v = normalizeInstantImageFilterValues(rawValues);
  const parts: string[] = [];
  if (v.blurPx > 0) parts.push(`blur(${v.blurPx}px)`);
  if (v.brightnessPct !== 0) parts.push(`brightness(${100 + v.brightnessPct}%)`);
  if (v.contrastPct !== 0) parts.push(`contrast(${100 + v.contrastPct}%)`);
  if (v.saturatePct !== 0) parts.push(`saturate(${100 + v.saturatePct}%)`);
  if (v.hueDeg !== 0) parts.push(`hue-rotate(${v.hueDeg}deg)`);
  return parts.length > 0 ? parts.join(" ") : "none";
}

function rotateRgbHue(r: number, g: number, b: number, deg: number): [number, number, number] {
  if (deg === 0) return [r, g, b];
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lumR = 0.213;
  const lumG = 0.715;
  const lumB = 0.072;
  const nr =
    r * (lumR + cos * (1 - lumR) + sin * -lumR) +
    g * (lumG + cos * -lumG + sin * -lumG) +
    b * (lumB + cos * -lumB + sin * (1 - lumB));
  const ng =
    r * (lumR + cos * -lumR + sin * 0.143) +
    g * (lumG + cos * (1 - lumG) + sin * 0.14) +
    b * (lumB + cos * -lumB + sin * -0.283);
  const nb =
    r * (lumR + cos * -lumR + sin * -(1 - lumR)) +
    g * (lumG + cos * -lumG + sin * lumG) +
    b * (lumB + cos * (1 - lumB) + sin * lumB);
  return [
    Math.max(0, Math.min(255, Math.round(nr))),
    Math.max(0, Math.min(255, Math.round(ng))),
    Math.max(0, Math.min(255, Math.round(nb))),
  ];
}

/**
 * 결정적 RGBA 픽셀 버퍼 즉시 필터 처리 + `IntelligentResourceCache` 결과 캐싱.
 */
export function applyInstantImageFiltersCached(input: {
  readonly layerKey: string;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly values: InstantImageFilterValues;
}): Uint8ClampedArray {
  const norm = normalizeInstantImageFilterValues(input.values);
  const signature = `${norm.blurPx}:${norm.brightnessPct}:${norm.contrastPct}:${norm.saturatePct}:${norm.hueDeg}`;
  const cacheKey = `filtered-layer:${input.layerKey}:${input.width}x${input.height}:${signature}`;
  const cache = getSharedResourceCache();
  const hit = cache.get<Uint8ClampedArray>(cacheKey);
  if (hit) {
    return hit;
  }

  const out = new Uint8ClampedArray(input.rgba);
  const brightFactor = (100 + norm.brightnessPct) / 100;
  const contrastFactor = Math.max(0, (100 + norm.contrastPct) / 100);
  const satFactor = Math.max(0, (100 + norm.saturatePct) / 100);

  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    let r = out[i]! * brightFactor;
    let g = out[i + 1]! * brightFactor;
    let b = out[i + 2]! * brightFactor;

    if (contrastFactor !== 1) {
      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;
    }

    if (satFactor !== 1) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = lum + (r - lum) * satFactor;
      g = lum + (g - lum) * satFactor;
      b = lum + (b - lum) * satFactor;
    }

    if (norm.hueDeg !== 0) {
      const rotated = rotateRgbHue(r, g, b, norm.hueDeg);
      r = rotated[0];
      g = rotated[1];
      b = rotated[2];
    }

    out[i] = Math.max(0, Math.min(255, Math.round(r)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  }

  // 간이 1회 박스 흐림(미리보기용 빠른 근사)
  if (norm.blurPx > 0 && input.width >= 3 && input.height >= 3) {
    const passes = norm.blurPx >= 8 ? 2 : 1;
    let current = out;
    for (let p = 0; p < passes; p += 1) {
      const blurred = new Uint8ClampedArray(current.length);
      for (let y = 0; y < input.height; y += 1) {
        for (let x = 0; x < input.width; x += 1) {
          let sr = 0;
          let sg = 0;
          let sb = 0;
          let sa = 0;
          let count = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            const ny = Math.max(0, Math.min(input.height - 1, y + dy));
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = Math.max(0, Math.min(input.width - 1, x + dx));
              const idx = (ny * input.width + nx) * 4;
              sr += current[idx]!;
              sg += current[idx + 1]!;
              sb += current[idx + 2]!;
              sa += current[idx + 3]!;
              count += 1;
            }
          }
          const dst = (y * input.width + x) * 4;
          blurred[dst] = Math.round(sr / count);
          blurred[dst + 1] = Math.round(sg / count);
          blurred[dst + 2] = Math.round(sb / count);
          blurred[dst + 3] = Math.round(sa / count);
        }
      }
      current = blurred;
    }
    cache.set(cacheKey, current, {
      kind: "filtered-layer",
      byteSize: current.byteLength,
      scopeId: "studio-filter",
      ttlMs: 120_000,
    });
    return current;
  }

  cache.set(cacheKey, out, {
    kind: "filtered-layer",
    byteSize: out.byteLength,
    scopeId: "studio-filter",
    ttlMs: 120_000,
  });
  return out;
}
