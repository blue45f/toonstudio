/**
 * 브러시 그레인 질감 섹션(`grain.texture`)을 화면에서 고칠 때의 규칙 — 순수 함수.
 *
 * 진하기는 하나다. 엔진에는 값이 둘 있다. `grain.amount`는 렌더러의 일부 경로(종이 질감 에셋, 팁을
 * 표본으로 찍는 경로)와 내보내기가 amount > 0 으로 그레인을 켜고 끄는 값이고, 질감 섹션이 있으면
 * 샘플러가 세기로 쓰는 값은 `grain.texture.depth`다. 발자국 적분 경로는 섹션이 있으면 amount 를 보지
 * 않고 섹션을 그대로 적용한다. 그래서 둘이 어긋나면 "질감 진하기"를 움직여도 그림이 바뀌지 않거나
 * (섹션이 생긴 뒤에도 amount 만 쓰던 예전 화면의 결함) 팁 모양에 따라 결과가 갈린다. 여기서 만드는
 * 패치는 언제나 두 값을 같은 수로 쓴다.
 *
 * 진하기 0 은 끄기다. 높이 계열이 아닌 방식은 깊이 0 에서 아무 효과가 없어 섹션을 둔 채로 꺼진다.
 * 높이 계열(높이·선형 높이)은 깊이 0 이 "붓이 종이에 닿지 않음"이라 색이 전혀 묻지 않는다. 이 상태는
 * 꺼진 것으로 보이면서 획이 그려지지 않으므로 만들지 않는다 — 진하기를 내리면 가장 낮은 칸에서 멈추고,
 * 진하기 0 인 채로 높이 계열이 되면 기본 진하기로 켠다.
 *
 * 편집 뒤 섹션이 아무 효과 없는 기본 곱하기로 돌아오면 섹션을 지워(`texture: null`) 예전 그레인
 * 브러시와 같은 직렬화로 되돌린다. 이 화면이 다루지 않는 값(패턴 밝기·대비, 깊이 컨트롤)이 남은
 * 섹션은 지우지 않으며, 그 값들은 어떤 편집에서도 그대로 둔다.
 *
 * 숫자 범위는 엔진 정규화(`normalizeStudioBrushTextureSettingsV1`, 곧
 * `STUDIO_BRUSH_TEXTURE_LIMITS_V1`)가 정한다. 이 모듈은 범위를 따로 적지 않는다.
 */
import {
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
  normalizeStudioBrushTextureSettingsV1,
  studioBrushTextureIsPlainMultiplyV1,
  type NormalizedStudioBrushTextureSettingsV1,
  type StudioBrushTextureCombineModeV1,
} from "./studio-brush-texture-combine-v1";

import type { NormalizedStudioBrushGrainSettings } from "./studio-brush-material-dynamics";

/** 꺼진 브러시(진하기 0)를 질감 섹션 편집으로 켤 때 쓰는 진하기. 예전 체크박스가 쓰던 값과 같다. */
export const STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH = 0.5;

/** 높이 계열 섹션에서 진하기를 0 으로 내리면 대신 쓰는 값이자 진하기 슬라이더의 하한. 슬라이더 한 칸(1%)이다. */
export const STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH = 0.01;

/** 한 번의 편집. 적힌 항목만 바뀌고 나머지는 지금 값을 유지한다. */
export interface StudioBrushGrainTextureEdit {
  /** 질감 진하기 0..1. amount 와 texture.depth 에 같은 값으로 들어간다. */
  readonly strength?: number;
  readonly mode?: StudioBrushTextureCombineModeV1;
  readonly depthJitter?: number;
  readonly minimumDepth?: number;
  readonly invert?: boolean;
  readonly soft?: boolean;
  readonly invertForEraser?: boolean;
}

/** `updateStudioBrushDynamicsGrain`에 그대로 넘기는 패치. amount 와 섹션을 항상 함께 정한다. */
export interface StudioBrushGrainTexturePatch {
  readonly amount: number;
  readonly texture: NormalizedStudioBrushTextureSettingsV1 | null;
}

/** 섹션 조절 항목이 보여 주는 값. 섹션이 없는 브러시는 엔진 기본값(곱하기·흔들림 없음)으로 읽는다. */
export interface StudioBrushGrainTextureView {
  readonly mode: StudioBrushTextureCombineModeV1;
  /** 높이 계열 방식인가(높이·선형 높이). 진하기의 뜻이 달라 안내를 붙인다. */
  readonly heightMode: boolean;
  readonly depthJitter: number;
  readonly minimumDepth: number;
  readonly invert: boolean;
  readonly soft: boolean;
  readonly invertForEraser: boolean;
  /** 최소 깊이가 쓰이는 설정인가. 깊이 흔들림이 있거나 깊이 컨트롤이 걸린 섹션에서만 쓰인다. */
  readonly minimumDepthApplies: boolean;
}

/** 섹션이 없으면 진하기만 담은 기본 섹션으로 읽는다. 나머지 값은 엔진 기본값이다. */
function sectionOf(grain: NormalizedStudioBrushGrainSettings): NormalizedStudioBrushTextureSettingsV1 {
  return grain.texture ?? normalizeStudioBrushTextureSettingsV1({ depth: grain.amount });
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/** 깊이 0 이 "효과 없음"이 아니라 "색이 묻지 않음"인 방식. */
function isHeightMode(mode: StudioBrushTextureCombineModeV1): boolean {
  return mode === "height" || mode === "linear-height";
}

/**
 * 지워도 그림이 같은 섹션인가. 엔진의 순수 곱하기 판정에 최소 깊이 0 을 더한다 — 흔들림이 0 이라
 * 지금은 쓰이지 않는 최소 깊이라도 값이 남아 있으면 지우지 않는다.
 */
function isIdentitySection(section: NormalizedStudioBrushTextureSettingsV1): boolean {
  return studioBrushTextureIsPlainMultiplyV1(section) && section.minimumDepth === 0;
}

/**
 * 섹션이 남는데 진하기가 0 일 때 실제로 쓸 진하기.
 * - 높이 계열: 0 을 두지 않는다. 진하기를 직접 내린 편집이면 가장 낮은 칸에서 멈추고, 그 밖의 편집
 *   (꺼진 브러시에서 높이 계열을 고르는 등)은 기본 진하기로 켠다.
 * - 그 밖의 방식: 섹션이 없던 꺼진 브러시가 섹션을 얻는 편집이면 기본 진하기로 켠다 — 고른 효과가
 *   보이고 진하기 표시가 맞도록. 진하기를 직접 0 으로 내렸거나 이미 섹션이 있던 브러시는 꺼진 채로 둔다.
 */
function strengthAtZero(
  mode: StudioBrushTextureCombineModeV1,
  strengthEdited: boolean,
  hadSection: boolean,
): number {
  if (isHeightMode(mode)) {
    return strengthEdited
      ? STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH
      : STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH;
  }
  return !strengthEdited && !hadSection ? STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH : 0;
}

/** 화면의 "질감 진하기" 값. 섹션이 있으면 texture.depth, 없으면 amount. */
export function studioBrushGrainTextureStrength(grain: NormalizedStudioBrushGrainSettings): number {
  return grain.texture ? grain.texture.depth : grain.amount;
}

/** "질감 진하기" 슬라이더의 하한. 높이 계열 섹션만 0 까지 내려가지 않는다. */
export function studioBrushGrainTextureMinimumStrength(grain: NormalizedStudioBrushGrainSettings): number {
  return grain.texture && isHeightMode(grain.texture.mode)
    ? STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH
    : STUDIO_BRUSH_TEXTURE_LIMITS_V1.depth.min;
}

export function studioBrushGrainTextureView(
  grain: NormalizedStudioBrushGrainSettings,
): StudioBrushGrainTextureView {
  const section = sectionOf(grain);
  return {
    mode: section.mode,
    heightMode: isHeightMode(section.mode),
    depthJitter: section.depthJitter,
    minimumDepth: section.minimumDepth,
    invert: section.invert,
    soft: section.soft === true,
    invertForEraser: section.invertForEraser === true,
    minimumDepthApplies: section.depthJitter > 0 || section.depthControl !== null,
  };
}

/**
 * 편집 하나를 그레인 패치로 바꾼다.
 * - 섹션이 필요 없으면(기본 곱하기) `{ amount: 진하기, texture: null }`.
 * - 섹션이 남으면 `{ amount: 섹션 깊이, texture: 섹션 }` — 두 값이 항상 같다.
 * - 섹션이 남는데 진하기가 0 이면 `strengthAtZero`가 정한 값을 두 곳에 쓴다.
 */
export function studioBrushGrainTextureEditPatch(
  grain: NormalizedStudioBrushGrainSettings,
  edit: StudioBrushGrainTextureEdit,
): StudioBrushGrainTexturePatch {
  const current = sectionOf(grain);
  // 지금 섹션을 펼쳐 넣으므로 이 화면이 다루지 않는 밝기·대비·깊이 컨트롤이 그대로 따라간다.
  const next = normalizeStudioBrushTextureSettingsV1({
    ...current,
    mode: edit.mode ?? current.mode,
    depth: finiteOr(edit.strength, current.depth),
    depthJitter: finiteOr(edit.depthJitter, current.depthJitter),
    minimumDepth: finiteOr(edit.minimumDepth, current.minimumDepth),
    invert: edit.invert ?? current.invert,
    soft: edit.soft ?? (current.soft === true),
    invertForEraser: edit.invertForEraser ?? (current.invertForEraser === true),
  });
  if (isIdentitySection(next)) return { amount: next.depth, texture: null };
  if (next.depth > 0) return { amount: next.depth, texture: next };
  // 숫자가 아닌 진하기는 위에서 지금 값으로 읽혔으므로, 진하기를 고친 편집으로도 치지 않는다.
  const strength = strengthAtZero(next.mode, Number.isFinite(edit.strength), grain.texture !== undefined);
  return {
    amount: strength,
    texture: strength > 0 ? normalizeStudioBrushTextureSettingsV1({ ...next, depth: strength }) : next,
  };
}

/**
 * 꺼진 그레인을 켜는 패치. 이미 켜져 있으면 null 이다. 종이 질감을 골랐는데 진하기가 0 이라 아무것도
 * 보이지 않는 일을 막는 데 쓴다. amount 와 진하기 가운데 하나라도 0 이면 꺼진 것으로 본다 — 종이 질감
 * 에셋은 amount 가 0 이면, 섹션은 깊이가 0 이면 그려지지 않는다. 켤 때는 화면에 보이던 진하기를 쓰고,
 * 그것이 0 이면 기본 진하기를 쓴다.
 */
export function studioBrushGrainTextureEnablePatch(
  grain: NormalizedStudioBrushGrainSettings,
): StudioBrushGrainTexturePatch | null {
  const strength = studioBrushGrainTextureStrength(grain);
  if (grain.amount > 0 && strength > 0) return null;
  return studioBrushGrainTextureEditPatch(grain, {
    strength: strength > 0 ? strength : STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH,
  });
}
