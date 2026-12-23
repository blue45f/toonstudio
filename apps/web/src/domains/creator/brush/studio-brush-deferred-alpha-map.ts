/**
 * 그리는 순간에 만드는 자국 그림.
 *
 * 도장마다 결이 다른 획은 나눠 쓸 그림이 없다. 계획할 때 모두 만들어 두면 긴 획이 메모리 한도에 걸리므로, 입력만 적어 두고
 * `alphas`를 읽는 순간 만든다.
 */

import type { StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

type AxisTaps = readonly (readonly (readonly [index: number, weight: number])[])[];

/** 한 축의 표본: 줄일 때는 덮는 구간의 평균, 늘릴 때는 두 이웃의 보간. */
function axisTaps(from: number, to: number): AxisTaps {
  const ratio = from / to;
  return Array.from({ length: to }, (_, target) => {
    if (ratio <= 1) {
      const center = (target + 0.5) * ratio - 0.5, left = Math.floor(center), weight = center - left;
      return [[Math.max(0, left), 1 - weight], [Math.min(from - 1, left + 1), weight]] as const;
    }
    const start = target * ratio, end = start + ratio;
    const taps: [number, number][] = [];
    for (let index = Math.floor(start); index < end && index < from; index += 1) {
      taps.push([index, (Math.min(end, index + 1) - Math.max(start, index)) / ratio]);
    }
    return taps;
  });
}

const RESIZED_TIPS = new WeakMap<StudioBrushTipAlphaMap, Map<number, StudioBrushTipAlphaMap>>();

/** 촉 그림을 자국 크기로 옮긴다. */
export function studioBrushTipAlphasAt(tip: StudioBrushTipAlphaMap, size: number): Float32Array {
  return tip.size === size ? tip.alphas : studioBrushTipAlphaMapAt(tip, size).alphas;
}

/** 같은 촉을 `size`칸으로 옮긴 그림. 이름(revision)이 없는 촉은 고쳐질 수 있어 기억하지 않는다. */
export function studioBrushTipAlphaMapAt(tip: StudioBrushTipAlphaMap, size: number): StudioBrushTipAlphaMap {
  if (tip.size === size) return tip;
  const known = tip.revision === undefined ? undefined : RESIZED_TIPS.get(tip) ?? new Map<number, StudioBrushTipAlphaMap>();
  const cached = known?.get(size);
  if (cached) return cached;
  const taps = axisTaps(tip.size, size), source = tip.alphas;
  const rows = new Float32Array(tip.size * size), alphas = new Float32Array(size * size);
  for (let y = 0; y < tip.size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      for (const [index, weight] of taps[x]!) sum += source[y * tip.size + index]! * weight;
      rows[y * size + x] = sum;
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      for (const [index, weight] of taps[y]!) sum += rows[index * size + x]! * weight;
      alphas[y * size + x] = sum;
    }
  }
  const resized = { ...tip, size, alphas, ...(tip.revision === undefined ? {} : { revision: `${tip.revision}@${size}` }) };
  if (known) RESIZED_TIPS.set(tip, known.set(size, resized));
  return resized;
}

let latest: { readonly owner: StudioBrushTipAlphaMap; readonly alphas: Float32Array } | null = null;

class DeferredAlphaMap implements StudioBrushTipAlphaMap {
  readonly deferred = true;
  readonly custom = true;
  readonly shape: StudioBrushTipAlphaMap["shape"];
  readonly softness: number;

  constructor(
    tip: StudioBrushTipAlphaMap,
    readonly size: number,
    private readonly nameOf: () => string | undefined,
    private readonly compose: () => Float32Array,
  ) {
    this.shape = tip.shape;
    this.softness = tip.softness;
  }

  /** 촉 그림 전체가 이름에 들어가 몇 KB나 된다. 도장마다 적어 두지 않고 물을 때 만든다. */
  get revision(): string | undefined {
    return this.nameOf();
  }

  /** 읽을 때마다 만든다. 바로 앞에 읽은 자국 하나만 기억한다. */
  get alphas(): Float32Array {
    if (latest?.owner !== this) latest = { owner: this, alphas: this.compose() };
    return latest.alphas;
  }
}

/** `nameOf`는 그림을 정하는 입력을 모두 이은 이름을 돌려준다. 도장 캐시와 획 비교가 이 이름만 본다. */
export function deferStudioBrushTipAlphaMap(
  tip: StudioBrushTipAlphaMap, size: number, nameOf: () => string | undefined, compose: () => Float32Array,
): StudioBrushTipAlphaMap {
  return new DeferredAlphaMap(tip, size, nameOf, compose);
}
