/**
 * 원클릭 룩 강도 — 룩 패치를 강도 t(0..1)만큼만 적용한 패치로 바꾼다(빈자리 순위 72 "퀵 필터 강도",
 * Lightroom·Instagram 류 룩 강도 슬라이더). t=1 은 원래 패치 그대로, t=0 은 빈 패치(룩 없음)다.
 *
 * 룩은 필터 필드의 절대값 묶음이라 필드마다 중립값으로 다가가는 길이 다르다.
 *   - 0 이 중립인 숫자(밝기·대비·채도·색상·색온도)는 t 를 곱한다.
 *   - 세기 키가 있는 객체(글로우·망점·입자·먹 번짐·빛·사진 필터·스케치·스타일화·명료도·생동감·색 균형)는 그 키만 t 를 곱한다.
 *   - 곡선은 각 점을 대각선(항등) 쪽으로 보간하고, 포스터화 단계는 상한(20단계) 쪽으로 늘려 덜 거칠게 한다.
 *   - 흑백(grayscale)은 켜고 끄기뿐이라 생동감 채도(−100 이면 회색)로 바꿔 t 만큼만 뺀다.
 *   - 세피아·선화·그라데이션 맵처럼 세기가 없는 필드와 모르는 필드는 그대로 둔다(t>0 이면 켜짐).
 */
import { STUDIO_POSTERIZE_MAX_LEVELS } from "./filter-primitives";

import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { RgbShift } from "../studio-color-balance";

/** 룩 강도 슬라이더(%) 범위. */
export const STUDIO_LOOK_STRENGTH_RANGE = { min: 0, max: 100, step: 5, default: 100 } as const;

type LookPatch = Partial<ImageFilterFields>;

const ZERO_NEUTRAL_NUMBERS = ["brightness", "contrast", "saturation", "hue", "temperature"] as const;

function scaled(value: number, t: number): number {
  return Math.round(value * t * 1000) / 1000;
}

export function studioLookPatchAtStrength(patch: LookPatch, strength: number): LookPatch {
  const t = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 1;
  if (t >= 1) return patch;
  if (t <= 0) return {};
  const out: LookPatch = { ...patch };
  for (const key of ZERO_NEUTRAL_NUMBERS) {
    const value = patch[key];
    if (typeof value === "number") out[key] = scaled(value, t);
  }
  if (typeof patch.posterize === "number" && patch.posterize < STUDIO_POSTERIZE_MAX_LEVELS) {
    out.posterize = Math.round(patch.posterize + (STUDIO_POSTERIZE_MAX_LEVELS - patch.posterize) * (1 - t));
  }
  if (patch.curve) out.curve = patch.curve.map((point) => ({ x: point.x, y: scaled(point.y - point.x, t) + point.x }));
  if (patch.clarity) out.clarity = { clarity: scaled(patch.clarity.clarity, t), dehaze: scaled(patch.clarity.dehaze, t) };
  if (patch.colorBalance) {
    const shift = (rgb: RgbShift): RgbShift => [scaled(rgb[0], t), scaled(rgb[1], t), scaled(rgb[2], t)];
    out.colorBalance = {
      ...patch.colorBalance,
      shadows: shift(patch.colorBalance.shadows),
      midtones: shift(patch.colorBalance.midtones),
      highlights: shift(patch.colorBalance.highlights),
    };
  }
  if (patch.glow) out.glow = { ...patch.glow, strength: scaled(patch.glow.strength, t) };
  if (patch.halftone) out.halftone = { ...patch.halftone, strength: scaled(patch.halftone.strength, t) };
  if (patch.grain) out.grain = { ...patch.grain, amount: scaled(patch.grain.amount, t) };
  if (patch.inkWash) out.inkWash = { ...patch.inkWash, strength: scaled(patch.inkWash.strength, t) };
  if (patch.light) out.light = { ...patch.light, intensity: scaled(patch.light.intensity, t) };
  if (patch.photoFilter) out.photoFilter = { ...patch.photoFilter, density: scaled(patch.photoFilter.density, t) };
  if (patch.sketch) out.sketch = { ...patch.sketch, strength: scaled(patch.sketch.strength, t) };
  if (patch.stylize) out.stylize = { ...patch.stylize, strength: scaled(patch.stylize.strength, t) };
  const vibrance = patch.vibrance
    ? { vibrance: scaled(patch.vibrance.vibrance, t), saturation: scaled(patch.vibrance.saturation, t) }
    : undefined;
  if (patch.grayscale === true) {
    // 흑백을 끄고 생동감 채도에서 100·t 를 뺀다(t=1 에 가까울수록 회색, −100 아래로는 자른다).
    delete out.grayscale;
    const base = vibrance ?? { vibrance: 0, saturation: 0 };
    out.vibrance = { ...base, saturation: Math.max(-100, Math.min(100, base.saturation - scaled(100, t))) };
  } else if (vibrance) {
    out.vibrance = vibrance;
  }
  return out;
}
