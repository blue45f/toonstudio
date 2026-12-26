/**
 * Studio Dodge/Burn — 닷지·번·스펀지 브러시 순수 코어.
 * 포토샵의 암실 보정 삼형제를 재현한다: 닷지(dodge)는 지나간 자리를 밝게, 번(burn)은 어둡게,
 * 스펀지(sponge)는 채도를 올리거나 뺀다. 닷지/번은 톤 범위(어두운/중간/밝은 영역)별 가우시안
 * 가중으로 해당 톤만 집중 보정하고, 색조(Hue)는 HSL 왕복으로 보존한다.
 *
 * studio-smudge.ts 의 관례를 그대로 따른다:
 *   - 픽셀 공간(원본 자연 해상도) 좌표·in-place 변형·같은 참조 반환(smudgeStroke 계약).
 *   - 도장 자리는 retouch-dab-path 재사용(중복 금지 — smudge 가 flood-fill/magic-wand
 *     헬퍼를 재사용하는 것과 동일 정신). RGB↔HSL 도 studio-selective-hsl.ts 것을 재사용한다.
 *   - 하드니스 감쇠는 stampHealCloneDab(studio-heal-clone.ts)과 동일한 선형 엣지 페더
 *     (edgeStart = radius*hardness 부터 radius 까지 1→0).
 *
 * DOM 의존성 없음 — 이 파일 전체가 순수·결정적이다(Math.random/Date.now 금지). 캔버스/Image
 * 오케스트레이션(이미지 로드 → getImageData → dodgeBurnStroke → PNG 재인코딩)은 호출부
 * (StudioPage 의 applyDodgeBurnStroke)가 담당한다 — applyLiquifyStroke 와 동일 분리.
 */
import { hslToRgbInto, rgbToHslInto, type MutableHsl, type MutableRgb } from "./selective-hsl";
import { createRetouchDabPath, hasRetouchDabWeights, RETOUCH_MOST_DABS } from "./retouch-dab-path";
import {
  EMPTY_RETOUCH_STROKE_SESSION,
  trackRetouchTouchedArea,
  type RetouchStrokeSession,
  type RetouchStrokeSessionOptions,
} from "./retouch-stroke-session";
import type { SmudgePixelPoint } from "./smudge-path";
import { tryWasmDodgeBurnStrokeInPlace } from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { openRetouchTip, type RetouchTip, type RetouchTipDab } from "./retouch-tip";
import { clamp01, dodgeBurnBrushFalloff } from "./dodge-burn-brush";

// 픽셀 공간(원본 자연 해상도) 좌표 — smudge 와 같은 개념이라 타입을 공유한다.
export type DodgeBurnPixelPoint = SmudgePixelPoint;

export type DodgeBurnMode = "dodge" | "burn" | "sponge";
export type DodgeBurnRange = "shadows" | "midtones" | "highlights";
export type DodgeBurnSpongeMode = "saturate" | "desaturate";

export type DodgeBurnSettings = {
  /** 브러시 반경(px, 자연 해상도). */
  radiusPx: number;
  /** 0..1 — 1=하드 엣지, 0=최대 페더(HEAL_CLONE_HARDNESS_RANGE 와 동일 규약). */
  hardness: number;
  /** 노출(%, 1..100) — 도장(dab) 1개당 보정 강도로 환산된다. */
  exposure: number;
  mode: DodgeBurnMode;
  /** 닷지/번의 톤 범위 — sponge 모드에선 무시된다(포토샵 스펀지도 범위 개념이 없다). */
  range: DodgeBurnRange;
  /** sponge 모드 하위 동작 — dodge/burn 모드에선 무시된다. */
  sponge: DodgeBurnSpongeMode;
  /**
   * 톤 보호(Protect Tones) — 닷지로 명도를 높일 때 HSL 채도가 상대적으로 빠져 분필처럼 희뿌옇게
   * 탈색되는 현상을 막기 위해 채도를 보상한다(무채색 s=0 은 그대로 보호). 기본 false.
   */
  protectTones?: boolean;
  /**
   * CSP 발광 닷지(Glow Dodge) / 앰비언트 번 색온도 시프트(0..1).
   * 양수이면 유채색(s>0) 픽셀을 닷지할 때 따뜻한 황금빛(45°) 쪽으로, 번할 때 차가운 심연 청보라(235°)
   * 쪽으로 색조를 미세하게 회전시키며 채도를 끌어올려 웹툰 하이라이트·역광 발광 효과를 낸다. 기본 0.
   */
  colorGlowShift?: number;
  /** 그리기 브러시에서 빌린 붓끝. 있으면 둥근 감쇠와 hardness 대신 쓴다. */
  tip?: RetouchTip;
};

// 표시 px 기준 범위 — HEAL_CLONE_RADIUS_RANGE 와 동일 관례(자연 해상도 환산은 호출자 몫).
export const DODGE_BURN_RADIUS_RANGE = { min: 6, max: 160, step: 1 } as const;
export const DODGE_BURN_HARDNESS_RANGE = { min: 0, max: 1, step: 0.05 } as const;
export const DODGE_BURN_EXPOSURE_RANGE = { min: 1, max: 100, step: 1 } as const;

/** 모드 선택 칩 목록 — HEAL_CLONE_MODES 와 동일 관례(패널이 id/라벨/설명으로 사용). */
export const DODGE_BURN_MODES: { id: DodgeBurnMode; label: string; tip: string }[] = [
  { id: "dodge", label: "닷지", tip: "지나간 자리를 밝게 보정해요. 암실 인화에서 빛을 가리는 기법이에요." },
  { id: "burn", label: "번", tip: "지나간 자리를 어둡게 보정해요. 암실 인화에서 빛을 더 쬐는 기법이에요." },
  { id: "sponge", label: "스펀지", tip: "지나간 자리의 채도를 올리거나 내려요." },
];

/** 톤 범위 선택 칩 목록 — 닷지/번에서만 쓰인다. */
export const DODGE_BURN_RANGES: { id: DodgeBurnRange; label: string; tip: string }[] = [
  { id: "shadows", label: "어두운 영역", tip: "그림자 톤을 집중해서 보정해요." },
  { id: "midtones", label: "중간 영역", tip: "중간 톤을 집중해서 보정해요. 기본값이에요." },
  { id: "highlights", label: "밝은 영역", tip: "하이라이트 톤을 집중해서 보정해요." },
];

/** 스펀지 하위 동작 칩 목록. */
export const DODGE_BURN_SPONGE_MODES: { id: DodgeBurnSpongeMode; label: string; tip: string }[] = [
  { id: "saturate", label: "채도 올리기", tip: "지나간 자리의 색을 더 선명하게 만들어요." },
  { id: "desaturate", label: "채도 빼기", tip: "지나간 자리의 색을 회색 쪽으로 빼요." },
];

// 리샘플 간격 = radiusPx * 이 비율(WET_MIX_STEP_RATIO 와 동일값 — 도장 겹침 밀도 통일).
const DODGE_BURN_STEP_RATIO = 0.35;
// Rust 커널이 한 획에 찍는 도장 수. 그보다 긴 획은 끝이 잘리므로 여기서 직접 그린다.
const RUST_MOST_DABS = 2000;
// 도장 1개당 최대 보정 비율(노출 100%·브러시 중심·톤 가중 1 기준). 도장이 STEP_RATIO 간격으로
// 겹쳐 누적되므로(반경당 ~3개) 1보다 훨씬 작아야 한 번 지나가는 스트로크가 즉시 클리핑되지
// 않는다 — 포토샵의 "여러 번 문지를수록 점점 진해지는" 에어브러시 누적 감각을 재현하는 상수.
const DODGE_BURN_DAB_GAIN = 0.16;

// 톤 범위 가중 가우시안 중심/폭 — 중간 영역은 L=0.5 에서 1, 어두운/밝은 영역은 양 끝에 치우친
// 중심을 쓴다(정확히 0/1 중심이면 반대쪽 절반이 사실상 전멸해 브러시가 "안 먹는" 느낌이 된다).
const DODGE_BURN_RANGE_CENTER: Record<DodgeBurnRange, number> = {
  shadows: 0.15,
  midtones: 0.5,
  highlights: 0.85,
};
const DODGE_BURN_RANGE_SIGMA = 0.22;

const GLOW_DODGE_WARM_HUE_DEG = 45;
const AMBIENT_BURN_COOL_HUE_DEG = 235;

const DODGE_BURN_HSL_SCRATCH: MutableHsl = { h: 0, s: 0, l: 0 };
const DODGE_BURN_RGB_SCRATCH: MutableRgb = { r: 0, g: 0, b: 0 };

function buildDodgeBurnTonalWeightLut(range: DodgeBurnRange): Float64Array {
  const lut = new Float64Array(511);
  for (let sum = 0; sum <= 510; sum += 1) {
    lut[sum] = dodgeBurnTonalWeight(sum / 510, range);
  }
  return lut;
}

/** 8비트 채널 합(max + min, 0..510)으로 색인하는 톤 범위별 가우시안 가중 LUT. `(max + min) / 510` Math.exp 와 0-ULP 동일. */
export const DODGE_BURN_TONAL_WEIGHT_LUT: Readonly<Record<DodgeBurnRange, Float64Array>> = {
  shadows: buildDodgeBurnTonalWeightLut("shadows"),
  midtones: buildDodgeBurnTonalWeightLut("midtones"),
  highlights: buildDodgeBurnTonalWeightLut("highlights"),
};

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * 360도 색상환에서 최단 호(Shortest Arc)를 따라 hueDeg 를 targetHueDeg 쪽으로 t(0..1) 만큼 회전한다.
 */
export function shiftHueShortestArc(hueDeg: number, targetHueDeg: number, t: number): number {
  const safeH = ((Number.isFinite(hueDeg) ? hueDeg : 0) % 360 + 360) % 360;
  const safeTarget = ((Number.isFinite(targetHueDeg) ? targetHueDeg : 0) % 360 + 360) % 360;
  const blend = clamp01(t);
  if (blend <= 0) return safeH;
  const delta = ((safeTarget - safeH + 540) % 360) - 180;
  return (safeH + delta * blend + 360) % 360;
}

/**
 * 톤 범위 가중(0..1) — HSL 명도 L(0..1)이 선택한 범위 중심에서 얼마나 가까운지의 가우시안.
 * 중간 영역은 L=0.5 에서 정확히 1. 순수, 결정적.
 */
export function dodgeBurnTonalWeight(lightness: number, range: DodgeBurnRange): number {
  const l = clamp01(lightness);
  const d = l - DODGE_BURN_RANGE_CENTER[range];
  return Math.exp(-(d * d) / (2 * DODGE_BURN_RANGE_SIGMA * DODGE_BURN_RANGE_SIGMA));
}

/**
 * 도장(dab) 1개 적용 — data(RGBA, w*h*4)를 제자리에서 변형한다. 각 픽셀:
 *   1) RGB→HSL(studio-selective-hsl 재사용).
 *   2) amount = (exposure/100) * DODGE_BURN_DAB_GAIN * 브러시 감쇠 * (닷지/번이면 톤 가중).
 *   3) 닷지: L을 1 쪽으로 amount 비율만큼 보간(l + (1-l)*amount) — 절대 오버슈트하지 않는다.
 *      번: L을 0 쪽으로(l - l*amount). 기본은 색조 h·채도 s 그대로, protectTones/colorGlowShift 설정 시
 *      유채색의 분필화 방지 채도 보상 및 발광 색온도 시프트를 적용한다.
 *      스펀지: s ± amount(클램프 0..1). 무채색(s=0)은 건드리지 않는다 — h가 정의되지 않아
 *      채도를 올리면 존재하지 않던 빨강 색조가 발명되는 사고를 막는다(회색 보호,
 *      applySelectiveHsl 의 무채색 보호와 동일 정신).
 *   4) HSL→RGB 복원. 알파는 절대 바꾸지 않으며 완전 투명(a=0) 픽셀은 건너뛴다.
 * 이미지 경계 밖은 클램프된 박스로 안전하게 무시된다(크래시 없음). 순수, 결정적, 도장당 추가
 * 할당 없음(픽셀 루프는 지역 변수만 사용).
 */
export function applyDodgeBurnDab(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  center: DodgeBurnPixelPoint,
  settings: DodgeBurnSettings,
  laid?: RetouchTipDab,
  dabRadiusPx?: number,
  dabExposure?: number,
): void {
  const rawRadius = dabRadiusPx !== undefined ? dabRadiusPx : settings.radiusPx;
  const rawExposure = dabExposure !== undefined ? dabExposure : settings.exposure;
  const R = Number.isFinite(rawRadius) ? Math.max(0, rawRadius) : 0;
  const exposure = Number.isFinite(rawExposure) ? rawExposure : 0;
  if (R <= 0 || exposure <= 0 || w <= 0 || h <= 0) return;
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return;

  const gain = Math.min(1, exposure / 100) * DODGE_BURN_DAB_GAIN;
  if (gain <= 0) return;
  const { mode, range, sponge, hardness } = settings;
  const protectTones = Boolean(settings.protectTones);
  const glowShift = clamp01(settings.colorGlowShift ?? 0);
  const tonalLut = DODGE_BURN_TONAL_WEIGHT_LUT[range];
  const rSq = R * R;

  const { minX, maxX, minY, maxY } = laid ?? {
    minX: clampInt(Math.floor(center.x - R), 0, w - 1), maxX: clampInt(Math.ceil(center.x + R), 0, w - 1),
    minY: clampInt(Math.floor(center.y - R), 0, h - 1), maxY: clampInt(Math.ceil(center.y + R), 0, h - 1),
  };
  if (minX > maxX || minY > maxY) return;

  const hsl = DODGE_BURN_HSL_SCRATCH;
  const rgb = DODGE_BURN_RGB_SCRATCH;
  let cell = 0;
  for (let y = minY; y <= maxY; y++) {
    const dy = y - center.y;
    const dySq = dy * dy;
    for (let x = minX; x <= maxX; x++) {
      // dab 루프의 픽셀마다 Math.hypot 를 호출하지 않도록 제곱거리로 먼저 잘라낸다.
      const dx = x - center.x;
      const dSq = dx * dx + dySq;
      if (!laid && dSq > rSq) continue;
      const falloff = laid ? laid.weights[cell++]! : dodgeBurnBrushFalloff(Math.sqrt(dSq), R, hardness);
      if (falloff <= 0) continue;
      const idx = (y * w + x) * 4;
      if (data[idx + 3] === 0) continue; // 완전 투명 — 보이지 않는 색을 보정하지 않는다.

      const r = data[idx]!;
      const g = data[idx + 1]!;
      const b = data[idx + 2]!;
      rgbToHslInto(r, g, b, hsl);
      let nextH = hsl.h;
      let nextS = hsl.s;
      let nextL = hsl.l;
      if (mode === "sponge") {
        if (hsl.s <= 0) continue; // 무채색 보호 — hue 미정의 픽셀에 채도를 발명하지 않는다.
        const amount = gain * falloff;
        nextS = clamp01(sponge === "saturate" ? hsl.s + amount : hsl.s - amount);
        if (nextS === hsl.s) continue;
      } else {
        const maxByte = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minByte = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const tonalWeight = tonalLut[maxByte + minByte] ?? dodgeBurnTonalWeight(hsl.l, range);
        const amount = gain * falloff * tonalWeight;
        if (amount <= 0) continue;
        nextL = clamp01(mode === "dodge" ? hsl.l + (1 - hsl.l) * amount : hsl.l - hsl.l * amount);
        if (hsl.s > 0 && (protectTones || glowShift > 0)) {
          const chromaBoost = (protectTones ? 0.65 : 0) + glowShift * 0.85;
          nextS = clamp01(hsl.s + (1 - hsl.s) * amount * Math.min(1.2, chromaBoost));
          if (glowShift > 0) {
            const targetHue = mode === "dodge" ? GLOW_DODGE_WARM_HUE_DEG : AMBIENT_BURN_COOL_HUE_DEG;
            nextH = shiftHueShortestArc(hsl.h, targetHue, amount * glowShift * 0.75);
          }
        }
        if (nextL === hsl.l && nextS === hsl.s && nextH === hsl.h) continue;
      }
      hslToRgbInto(nextH, nextS, nextL, rgb);
      data[idx] = rgb.r;
      data[idx + 1] = rgb.g;
      data[idx + 2] = rgb.b;
      // 알파(idx+3)는 그대로.
    }
  }
}

/** 긋는 동안 이어서 보정한다. 도장끼리 서로 읽지 않으므로 점을 어떻게 나눠 넣어도 결과는 같다. */
export function createDodgeBurnStrokeSession(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  settings: DodgeBurnSettings,
  { dabLimit = RETOUCH_MOST_DABS, beforeDab }: RetouchStrokeSessionOptions = {},
): RetouchStrokeSession {
  const exposure = Number.isFinite(settings.exposure) ? settings.exposure : 0;
  if (exposure <= 0 || w <= 0 || h <= 0) return EMPTY_RETOUCH_STROKE_SESSION;
  // sanitizePositive(studio-node-edit.ts)와 동일한 정신 — 비양수/NaN 반경은 최소 1px 로.
  const safeRadius = Number.isFinite(settings.radiusPx) ? Math.max(1, settings.radiusPx) : 1;
  const dabSettings: DodgeBurnSettings =
    settings.radiusPx === safeRadius ? settings : { ...settings, radiusPx: safeRadius };
  const path = createRetouchDabPath(safeRadius * DODGE_BURN_STEP_RATIO, dabLimit);
  const area = trackRetouchTouchedArea(w, h, safeRadius, beforeDab);
  const tip = settings.tip
    ? openRetouchTip(settings.tip, path.dabs, { radius: safeRadius, gap: safeRadius * DODGE_BURN_STEP_RATIO, width: w, height: h })
    : null;
  let applied = 0;
  let ended = false;
  const applyNew = () => {
    if (tip && applied === 0) {
      const start = tip.start(ended);
      if (start === null) return null;
      applied = start;
    }
    for (; applied < path.dabs.length; applied += 1) {
      const dab = path.dabs[applied]!;
      const radiusPx = Math.max(1, safeRadius * dab.size);
      if (tip && applied > 0) area.touch(path.dabs[applied - 1]!, radiusPx);
      area.touch(dab, radiusPx);
      const laid = tip?.lay(applied);
      applyDodgeBurnDab(
        data,
        w,
        h,
        dab,
        dabSettings,
        laid,
        radiusPx,
        exposure * dab.strength * (laid?.travel ?? 1),
      );
    }
    return area.take();
  };
  return {
    extend(added) {
      path.extend(added);
      return applyNew();
    },
    finish() {
      path.end();
      ended = true;
      return applyNew();
    },
  };
}

function strokeLength(points: readonly DodgeBurnPixelPoint[]): number {
  return points.reduce((length, { x, y }, index) => {
    const before = points[index - 1];
    return before ? length + Math.hypot(x - before.x, y - before.y) : length;
  }, 0);
}

/**
 * 스트로크 적용 — data 를 제자리에서 변형하고 같은 참조를 반환한다(smudgeStroke 계약과 동일 —
 * 호출부가 imageData.data 를 그대로 넘기고 그대로 쓴다).
 *
 * points 는 리샘플 전 원시 스트로크(자연 픽셀 좌표, 화면 반전이 이미 걷힌 상태 — 반전 처리는
 * wrapper 책임, smudgeStroke 와 동일 규약). smudge 와 달리 점 1개(탭)도 유효하다 — 포토샵
 * 닷지/번은 클릭 한 번으로도 도장 1개를 찍는다. points 가 비었거나 exposure <= 0 이면 무변화로
 * data 를 그대로 반환한다.
 *
 * 알고리즘: retouch-dab-path 로 radius*0.35 간격 도장 위치를 얻은 뒤 각 위치에 applyDodgeBurnDab 를
 * 적용한다. 도장이 겹치며 누적되는 것이 의도된 동작이다(같은 자리를 천천히 지날수록 진해지는 에어브러시 감각).
 */
export function dodgeBurnStroke(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  points: readonly DodgeBurnPixelPoint[],
  settings: DodgeBurnSettings,
): Uint8ClampedArray {
  if (points.length < 1 || w <= 0 || h <= 0) return data;
  const exposure = Number.isFinite(settings.exposure) ? settings.exposure : 0;
  if (exposure <= 0) return data;
  // sanitizePositive(studio-node-edit.ts)와 동일한 정신 — 비양수/NaN 반경은 최소 1px 로.
  const safeRadius = Number.isFinite(settings.radiusPx) ? Math.max(1, settings.radiusPx) : 1;
  const dabSettings: DodgeBurnSettings =
    settings.radiusPx === safeRadius ? settings : { ...settings, radiusPx: safeRadius };

  // Rust 커널은 둥근 붓만 알고, 도장마다 다른 크기·세기를 받지 않는다.
  if (
    !settings.tip &&
    !hasRetouchDabWeights(points) &&
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    data.length >= w * h * 4 &&
    points.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y)) &&
    strokeLength(points) < safeRadius * DODGE_BURN_STEP_RATIO * (RUST_MOST_DABS - 2)
  ) {
    const ptsXy = new Float32Array(points.length * 2);
    for (let k = 0; k < points.length; k += 1) {
      ptsXy[k * 2] = points[k]!.x;
      ptsXy[k * 2 + 1] = points[k]!.y;
    }
    const kernelMode =
      dabSettings.mode === "dodge"
        ? "dodge"
        : dabSettings.mode === "burn"
          ? "burn"
          : dabSettings.sponge === "saturate"
            ? "sponge-saturate"
            : "sponge-desaturate";
    if (
      tryWasmDodgeBurnStrokeInPlace(data.subarray(0, w * h * 4), w, h, ptsXy, {
        radiusPx: safeRadius,
        hardness: dabSettings.hardness,
        exposure,
        mode: kernelMode,
        range: dabSettings.range,
        protectTones: Boolean(dabSettings.protectTones),
        colorGlowShift: clamp01(dabSettings.colorGlowShift ?? 0),
      })
    ) {
      return data;
    }
  }
  const session = createDodgeBurnStrokeSession(data, w, h, dabSettings);
  session.extend(points);
  session.finish();
  return data;
}
