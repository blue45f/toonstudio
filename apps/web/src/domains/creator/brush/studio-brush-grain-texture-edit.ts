/**
 * 브러시 그레인 질감 섹션(`grain.texture`)을 화면에서 고칠 때의 규칙 — 순수 함수.
 *
 * 진하기는 하나다. 엔진에는 값이 둘 있다. `grain.amount`는 렌더러의 일부 경로(종이 질감 에셋, 팁을
 * 표본으로 찍는 경로)와 내보내기가 amount > 0 으로 그레인을 켜고 끄는 값이고, 질감 섹션이 있으면
 * 샘플러가 세기로 쓰는 값은 `grain.texture.depth`다. 발자국 적분 경로는 섹션이 있으면 amount 를 보지
 * 않고 섹션을 그대로 적용한다. 그래서 둘이 어긋나면 "질감 진하기"를 움직여도 그림이 바뀌지 않거나
 * (섹션이 생긴 뒤에도 amount 만 쓰던 예전 화면의 결함) 팁 모양에 따라 결과가 갈린다. 여기서 만드는
 * 패치는 언제나 두 값을 같은 수로 쓴다. 종이 질감(R8) 소스는 amount 가 0 이면 어느 경로도 그레인을 쓰지
 * 않으므로, 그런 브러시는 섹션에 깊이가 남아 있어도 진하기 0(꺼짐)으로 읽고 그 진하기로 고친다. 진하기나 방식을
 * 고치기 전의 편집(체크박스·흔들림·최소 깊이)은 그 브러시를 꺼진 채로 둔다 — 예전 체크박스도 amount 를 건드리지
 * 않았다. 절차적 노이즈로 바꿀 때도 꺼진 채로 옮긴다(`studioBrushGrainTextureProceduralSourcePatch`).
 *
 * 진하기 0 은 끄기다. 높이 계열이 아닌 방식은 깊이 0 에서 아무 효과가 없어 섹션을 둔 채로 꺼진다.
 * 높이 계열(높이·선형 높이)은 깊이가 "붓이 종이에 눌리는 깊이"라 깊이 0 에서 색이 전혀 묻지 않고, 엔진이
 * 깊이를 1/255 단위로 반올림하므로 1/510 밑의 깊이도 0 과 같다. 그래서 높이 계열에서는 진하기 한 칸(1%)
 * 밑의 깊이를 모두 0 처럼 다룬다. 이 상태는 꺼진 것으로 보이면서 획이 그려지지 않으므로 만들지 않는다 —
 * 진하기를 내리면 1% 에서 멈추고, 그 밖의 편집(진하기 0 인 채로 높이 계열을 고르는 등)은 기본 진하기로 켠다.
 * 렌더러는 깊이 흔들림을 획마다 한 번 뽑으므로, 부드럽지 않은 높이 계열에서 낮게 뽑힌 획은 통째로 빈다. 펜 입력으로
 * 깊이를 바꾸는 획도 입력이 0 이면(기울기를 고른 채 마우스로 그으면) 통째로 빈다. 그래서 흔들림과 펜 입력이 깊이를
 * 1% 밑으로 내릴 수 있으면 최소 깊이를 칸 단위로 올린다. 이 하한에 붙은 최소 깊이는 진하기·흔들림·펜 입력·방식이
 * 바뀌면 새 하한을 따라 다시 내려온다 — 한 번 올라간 값이 남아 흔들림을 지우지 않도록. 선형 높이는 닿는 높이가 패턴보다 낮아도 패턴만큼 옅게 칠하므로 이 하한이면 획이 비지 않는다. 높이는
 * 닿는 높이가 패턴 값을 넘는 곳에만 칠해서, 하한이 빈 획을 막는 것은 패턴 값이 0 까지 내려가는 질감(대비가 있는
 * 절차적 노이즈)뿐이다. 가장 어두운 값도 밝은 매끄러운 종이 질감에서는 깊이가 얕으면 여전히 색이 묻지 않고, 화면
 * 안내가 이 한계를 알린다. 부드러운 질감은 깊이가 얕을수록 질감 없이 그대로 칠하므로 획이 비지 않아 올리지 않는다.
 *
 * 펜 입력은 도장마다 적용하는 표시(`perDab`)가 있는 깊이 컨트롤만 켜진 것으로 읽는다. 표시가 없는 예전 컨트롤은
 * 그림을 바꾼 적이 없으므로 꺼진 것으로 보이고, 입력을 고르기 전에는 값도 그대로 둔다(입력을 고르면 저장된 세기·곡선에서
 * 시작한다).
 *
 * 편집 뒤 섹션이 아무 효과 없는 기본 곱하기로 돌아오면 섹션을 지워(`texture: null`) 예전 그레인
 * 브러시와 같은 직렬화로 되돌린다. 이 화면이 다루지 않는 값(패턴 밝기·대비, 표시 없는 깊이 컨트롤)이 남은
 * 섹션은 지우지 않으며, 그 값들은 어떤 편집에서도 그대로 둔다. 예외는 하나다: 꺼진 종이 질감 브러시를 절차적
 * 노이즈로 옮길 때 부드럽지 않은 높이 계열 섹션은 꺼진 채로 남길 방법이 없어(깊이 0 은 빈 획) 통째로 지운다.
 *
 * 숫자 범위는 엔진 정규화(`normalizeStudioBrushTextureSettingsV1`, 곧
 * `STUDIO_BRUSH_TEXTURE_LIMITS_V1`)가 정한다. 이 모듈은 범위를 따로 적지 않는다.
 */
import {
  STUDIO_BRUSH_TEXTURE_HEIGHT_REACH_V1,
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
  normalizeStudioBrushTextureSettingsV1,
  resolveStudioBrushTextureLevelV1,
  studioBrushTextureDepthControlIsLiveV1,
  studioBrushTextureIsPlainMultiplyV1,
  type NormalizedStudioBrushTextureSettingsV1,
  type StudioBrushTextureCombineModeV1,
  type StudioBrushTextureDepthControlSettingsV1,
  type StudioBrushTextureDepthControlSourceV1,
} from "./studio-brush-texture-combine";

import type { NormalizedStudioBrushGrainSettings } from "./studio-brush-material-dynamics";

/** 꺼진 브러시(진하기 0)를 질감 섹션 편집으로 켤 때 쓰는 진하기. 예전 체크박스가 쓰던 값과 같다. */
export const STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH = 0.5;

/**
 * 높이 계열 섹션에서 진하기를 이보다 낮게 내리면 대신 쓰는 값이자 진하기 슬라이더의 하한. 슬라이더 한
 * 칸(1%)이다. 깊이 흔들림이 있어도 한 획의 깊이는 이 밑으로 내려가지 않는다.
 */
export const STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH = 0.01;

/** 최소 깊이 슬라이더 한 칸(1%)의 역수. 최소 깊이의 하한을 칸에 맞춰 올릴 때 쓴다. */
const MINIMUM_DEPTH_STEPS_PER_UNIT = 100;
/** 나눗셈의 부동소수 오차 때문에 하한이 한 칸 더 올라가지 않게 빼 두는 값. */
const STEP_ROUNDING_GUARD = 1e-9;
/**
 * 그레인 대비가 0 인 절차적 패턴이 실제로 닿는 범위의 끝. 패턴은 0 이상 1 미만이고 정확히 0 인 점은 격자 해시가
 * 0 인 곳(2³² 분의 1)뿐이라, 열린 구간 (0, 1)로 보고 양 끝을 이만큼 안쪽에서 잰다.
 */
const OPEN_PATTERN_EDGE = 1e-6;

/**
 * 절차적 노이즈 소스에서 방식이 그림에 주는 효과가 다른 방식과 같아지거나 아주 좁아지는 경우.
 * - `same-as-multiply`: 곱하기와 똑같은 그림이 된다.
 * - `no-texture`: 질감이 보이지 않는다(그레인을 끈 것과 같다).
 * - `soft-no-texture`: 부드러운 질감을 켠 높이 계열이라 질감이 보이지 않는다(부드러운 질감을 끄면 보인다).
 * - `darkest-specks`: 질감의 가장 어두운 점(패턴 값이 정확히 0 인 곳)에만 질감이 남는다.
 */
export type StudioBrushGrainTextureProceduralNote =
  | "same-as-multiply"
  | "no-texture"
  | "soft-no-texture"
  | "darkest-specks";

/**
 * 절차적 노이즈는 커버리지 1 에 질감을 섞는다(종이 질감처럼 팁 알파가 커버리지로 들어가지 않는다). 커버리지
 * 1 에서 어둡게 min(1, 1−d+d·t)와 선형 번 lerp(1, max(0, t), d)는 곱하기 1−d+d·t 와 같고, 오버레이·색상
 * 닷지·색상 번은 패턴 값과 깊이에 상관없이 1 이다. 부드러운 질감은 깊이 1 의 결과를 깊이²만큼 섞을 뿐이고,
 * 뒤집기·밝기·대비는 패턴 값만, 깊이 흔들림은 깊이만 바꾸므로 이 관계는 어떤 섹션 값에서도 그대로다. 높이
 * 계열의 깊이 1 결과는 커버리지 1 에서 언제나 1 이라, 부드러운 높이 계열은 깊이와 상관없이 질감이 없다.
 * 하드 믹스는 패턴 값에 따라 달라 `hardMixProceduralNoteOf`가 따로 정한다.
 */
const PROCEDURAL_NOTES: Readonly<Partial<Record<StudioBrushTextureCombineModeV1, StudioBrushGrainTextureProceduralNote>>> = {
  darken: "same-as-multiply",
  "linear-burn": "same-as-multiply",
  overlay: "no-texture",
  "color-dodge": "no-texture",
  "color-burn": "no-texture",
};

/** 펜 입력으로 도장마다 깊이를 바꾸는 조절. 진하기가 가장 깊은 값이고, 세기가 그 밑으로 얼마나 얕아질지를 정한다. */
export interface StudioBrushGrainTexturePenDepth {
  readonly source: StudioBrushTextureDepthControlSourceV1;
  readonly strength: number;
  readonly curve: number;
  readonly invert: boolean;
}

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
  /** 펜 입력으로 깊이 바꾸기. 적힌 항목만 고치고, null 이면 끈다. */
  readonly penDepth?: Partial<StudioBrushGrainTexturePenDepth> | null;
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
  /** 펜 입력으로 깊이 바꾸기. 꺼져 있거나 표시 없는 예전 컨트롤이면 null 이다. */
  readonly penDepth: StudioBrushGrainTexturePenDepth | null;
  /** 최소 깊이가 쓰이는 설정인가. 깊이 흔들림이 있거나 펜 입력이 깊이를 바꾸는 섹션에서만 쓰인다. */
  readonly minimumDepthApplies: boolean;
  /**
   * 최소 깊이 슬라이더의 하한. 부드럽지 않은 높이 계열에서 깊이 흔들림과 펜 입력이 깊이를 1% 밑으로 내리지 않도록
   * 엔진 하한보다 올라간다.
   */
  readonly minimumDepthFloor: number;
  /**
   * 얕아진 깊이가 어떤 질감에서는 색을 전혀 묻히지 않을 수 있는 설정인가(`shallowDepthCanLeaveNoInkOf`). 화면은 최소
   * 깊이에 하한이 있어도 매끄러운 질감에서는 색이 묻지 않을 수 있다고 알린다.
   */
  readonly shallowDepthCanLeaveNoInk: boolean;
  /** 절차적 노이즈 소스에서 고른 방식이 곱하기와 같거나 질감을 지우거나 아주 좁게 남기면 그 사실, 아니면 null. */
  readonly proceduralNote: StudioBrushGrainTextureProceduralNote | null;
}

/** 그레인이 종이·무늬 그림을 읽는가. 그림은 획이 든 타일이거나 작품에 저장된 파일(R8)이다. */
function readsPaperImage(grain: NormalizedStudioBrushGrainSettings): boolean {
  return grain.source !== undefined || grain.tile !== undefined;
}

/**
 * 종이 질감 그림을 쓰는데 amount 가 0 인가. 이때 렌더러는 섹션 깊이와 상관없이 그레인을 쓰지 않는다 — 종이 질감
 * 경로는 amount > 0 일 때만 켜지고, 절차적 샘플러는 그림이 있으면 언제나 1 을 돌려준다.
 */
function paperGrainIsOff(grain: NormalizedStudioBrushGrainSettings): boolean {
  return readsPaperImage(grain) && grain.amount <= 0;
}

/** 화면의 "질감 진하기" 값. 섹션이 있으면 texture.depth, 없으면 amount. 꺼진 종이 질감 브러시는 0 이다. */
export function studioBrushGrainTextureStrength(grain: NormalizedStudioBrushGrainSettings): number {
  if (paperGrainIsOff(grain)) return 0;
  return grain.texture ? grain.texture.depth : grain.amount;
}

/**
 * 지금 섹션. 섹션이 없으면 진하기만 담은 기본 섹션으로 읽는다(나머지 값은 엔진 기본값). 깊이는 화면의 진하기라,
 * 꺼진 종이 질감 브러시에서 진하기가 아닌 편집이 섹션에 숨어 있던 깊이로 그레인을 켜지 않는다.
 */
function sectionOf(grain: NormalizedStudioBrushGrainSettings): NormalizedStudioBrushTextureSettingsV1 {
  const strength = studioBrushGrainTextureStrength(grain);
  if (!grain.texture) return normalizeStudioBrushTextureSettingsV1({ depth: strength });
  return grain.texture.depth === strength
    ? grain.texture
    : normalizeStudioBrushTextureSettingsV1({ ...grain.texture, depth: strength });
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/** 깊이 0 이 "효과 없음"이 아니라 "색이 묻지 않음"인 방식. */
function isHeightMode(mode: StudioBrushTextureCombineModeV1): boolean {
  return mode === "height" || mode === "linear-height";
}

/** 이 깊이를 살아 있는 진하기로 보는가. 높이 계열은 한 칸(1%) 밑을 0 과 같이 본다. */
function isLiveDepth(mode: StudioBrushTextureCombineModeV1, depth: number): boolean {
  return isHeightMode(mode) ? depth >= STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH : depth > 0;
}

/**
 * 깊이가 얕으면 색이 묻지 않는 섹션인가. 부드럽지 않은 높이 계열만 그렇다 — 부드러운 질감은 깊이 1 의 결과를
 * 깊이²만큼 원래 커버리지에 섞으므로, 깊이가 얕을수록 질감 없이 그대로 칠해진다.
 */
function inksNothingWhenShallow(section: NormalizedStudioBrushTextureSettingsV1): boolean {
  return isHeightMode(section.mode) && section.soft !== true;
}

/**
 * 최소 깊이가 없다면 깊이가 내려갈 수 있는 가장 낮은 비율. 흔들림은 1 − 흔들림까지, 도장마다 적용하는 펜 입력은 반응이
 * 0 일 때 1 − 세기까지 내리고 둘은 곱해진다. 표시 없는 예전 컨트롤은 깊이를 바꾸지 않는다.
 */
function lowestDepthRatioOf(section: NormalizedStudioBrushTextureSettingsV1): number {
  const penRatio = studioBrushTextureDepthControlIsLiveV1(section) ? 1 - (section.depthControl?.strength ?? 0) : 1;
  return (1 - section.depthJitter) * penRatio;
}

/**
 * 최소 깊이가 내려갈 수 있는 가장 낮은 값. 부드럽지 않은 높이 계열에서 흔들림과 펜 입력이 깊이(깊이 ×
 * max(최소 깊이, 가장 낮은 비율))를 1% 밑으로 내릴 수 있으면, 깊이 × 최소 깊이가 1% 이상이 되도록 칸 단위로
 * 올린다. 진하기가 살아 있지 않은 섹션은 다음 편집에서 진하기부터 고쳐지므로 엔진 하한을 그대로 둔다.
 */
function minimumDepthFloorOf(section: NormalizedStudioBrushTextureSettingsV1): number {
  const { min, max } = STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth;
  const lowest = lowestDepthRatioOf(section);
  if (!inksNothingWhenShallow(section) || lowest >= 1 || !isLiveDepth(section.mode, section.depth)) return min;
  if (section.depth * lowest >= STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH) return min;
  const steps = Math.ceil(
    (STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH / section.depth) * MINIMUM_DEPTH_STEPS_PER_UNIT - STEP_ROUNDING_GUARD,
  );
  return Math.min(max, Math.max(min, steps / MINIMUM_DEPTH_STEPS_PER_UNIT));
}

/**
 * 얕아진 깊이가 어떤 질감에서는 색을 전혀 묻히지 않을 수 있는가. 높이는 닿는 높이(12 × 깊이 × 커버리지)가 패턴 값보다
 * 큰 곳에만 칠한다. 패턴이 0 까지 내려가는 질감은 1% 하한으로 충분하지만, 가장 어두운 값도 밝은 매끄러운 질감
 * (켄트지는 104/255)은 깊이가 그 값의 1/12 밑이면 아무것도 묻지 않는다. 그래서 흔들림과 펜 입력이 깊이를
 * 1/12(닿는 높이가 가장 밝은 패턴 값에도 못 미칠 수 있는 깊이) 밑으로 내릴 수 있으면 그렇다고 본다. 선형 높이는
 * 닿는 높이가 낮아도 패턴만큼 옅게 칠할 뿐 비지 않고, 부드러운 질감은 얕을수록 그대로 칠하며, 최소 깊이가 100% 면
 * 깊이가 바뀌지 않는다.
 */
function shallowDepthCanLeaveNoInkOf(section: NormalizedStudioBrushTextureSettingsV1): boolean {
  if (section.mode !== "height" || section.soft === true) return false;
  const lowest = section.depth * Math.max(section.minimumDepth, lowestDepthRatioOf(section));
  return lowest < section.depth && lowest * STUDIO_BRUSH_TEXTURE_HEIGHT_REACH_V1 < 1;
}

/**
 * 편집 뒤의 최소 깊이. 지금 하한에 붙어 있는 값 — 도우미가 올렸거나 사용자가 슬라이더 맨 아래에 둔 값 — 은
 * 최소 깊이를 직접 고치지 않는 편집에서 새 하한을 따라 오르내린다. 그래서 진하기를 1% 까지 내렸다 올리거나 방식을
 * 높이 계열로 지나쳐 골라도 최소 깊이가 제자리로 돌아온다. 하한 위(또는 예전 저장본처럼 하한 밑)에 있던 값은
 * 사용자의 값으로 보고 그대로 두되, 새 하한보다 낮으면 하한까지만 올린다. 하한이 사용자의 값을 넘어 올라가면 그때부터
 * 하한에 붙으므로, 진하기를 다시 올리면 그 값이 아니라 새 하한으로 내려온다 — 하한에 가려진 값을 따로 기억할 곳이
 * 섹션에 없어서다. 하한은 도우미가 정한 칸 값이고 정규화는 범위를 자를 뿐이라, 붙어 있는지는 같은 계산의 결과와
 * 정확히 같은지로 가린다.
 */
function settledMinimumDepth(
  current: NormalizedStudioBrushTextureSettingsV1,
  next: NormalizedStudioBrushTextureSettingsV1,
  minimumDepthEdited: boolean,
): number {
  const floor = minimumDepthFloorOf(next);
  const currentFloor = minimumDepthFloorOf(current);
  const onFloor = !minimumDepthEdited
    && currentFloor > STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.min
    && current.minimumDepth === currentFloor;
  return onFloor ? floor : Math.max(next.minimumDepth, floor);
}

/**
 * 지워도 그림이 같은 섹션인가. 엔진의 순수 곱하기 판정에 최소 깊이 0 을 더한다 — 흔들림이 0 이라
 * 지금은 쓰이지 않는 최소 깊이라도 값이 남아 있으면 지우지 않는다.
 */
function isIdentitySection(section: NormalizedStudioBrushTextureSettingsV1): boolean {
  return studioBrushTextureIsPlainMultiplyV1(section) && section.minimumDepth === 0;
}

/**
 * 섹션이 남는데 진하기가 살아 있지 않을 때(0, 높이 계열은 1% 밑) 실제로 쓸 진하기.
 * - 높이 계열: 1% 밑을 두지 않는다. 진하기를 직접 내린 편집이면 가장 낮은 칸에서 멈추고, 그 밖의 편집
 *   (꺼진 브러시에서 높이 계열을 고르거나 1% 밑으로 저장된 브러시를 고치는 등)은 기본 진하기로 켠다.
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

/**
 * 요약 칩이 "꺼짐" 대신 진하기를 보이는가. 칩과 슬라이더가 같은 값을 읽도록 화면의 진하기가 0 보다 크면
 * 켜짐이다. 부드럽지 않은 높이 계열 섹션은 진하기가 0 이어도 그레인이 없는 것이 아니라 색이 묻지 않는 것이라
 * 켜짐으로 본다(부드러운 높이 계열의 진하기 0 은 질감 없이 그대로 칠해지므로 꺼짐이다). 꺼진 종이 질감 브러시는
 * 어떤 섹션이든 그레인 없이 그대로 칠해지므로 꺼짐이다.
 */
export function studioBrushGrainTextureIsOn(grain: NormalizedStudioBrushGrainSettings): boolean {
  if (paperGrainIsOff(grain)) return false;
  return studioBrushGrainTextureStrength(grain) > 0 || (grain.texture !== undefined && inksNothingWhenShallow(grain.texture));
}

/**
 * "질감 진하기" 슬라이더의 하한. 높이 계열 섹션만 0 까지 내려가지 않는다. 꺼진 종이 질감 브러시는 진하기 0 을
 * 그대로 보이도록 엔진 하한이다(진하기를 고치면 높이 계열은 1% 부터 켜진다).
 */
export function studioBrushGrainTextureMinimumStrength(grain: NormalizedStudioBrushGrainSettings): number {
  return grain.texture && isHeightMode(grain.texture.mode) && !paperGrainIsOff(grain)
    ? STUDIO_BRUSH_GRAIN_TEXTURE_HEIGHT_MINIMUM_STRENGTH
    : STUDIO_BRUSH_TEXTURE_LIMITS_V1.depth.min;
}

/**
 * 하드 믹스는 커버리지 1 에서 lerp(1, 1 + t > 1 ? 1 : 0, d)라, 레벨을 거친 패턴 값 t(밝기·대비·뒤집기를 적용한
 * 값)가 정확히 0 인 곳에만 질감을 남긴다. 절차적 노이즈의 패턴은 clamp01((노이즈 − 0.5)(1 + 4·그레인 대비) + 0.5)
 * 이고 노이즈는 0 이상 1 미만인 격자 해시를 섞은 값이라, 그레인 대비가 있으면 패턴이 0 과 1 에 닿고 없으면 열린
 * 구간 (0, 1) 안에만 머문다. 레벨 조정은 패턴에 대해 단조라(뒤집기는 방향만 바꾼다) t 의 가장 작은 값은 패턴 범위의
 * 한쪽 끝에서 나온다. 그 값이 0 이면 가장 어두운 점에 질감이 남고, 0 보다 크면 — 중립 레벨에 그레인 대비 0 이거나,
 * 가져온 브러시처럼 밝기를 올리거나 대비를 낮춘 레벨이면 — 그레인을 끈 것과 같은 획이다.
 */
function hardMixProceduralNoteOf(
  grain: NormalizedStudioBrushGrainSettings,
  section: NormalizedStudioBrushTextureSettingsV1,
): StudioBrushGrainTextureProceduralNote {
  const lowest = grain.contrast > 0 ? 0 : OPEN_PATTERN_EDGE;
  const highest = grain.contrast > 0 ? 1 : 1 - OPEN_PATTERN_EDGE;
  const darkest = Math.min(
    resolveStudioBrushTextureLevelV1(section, lowest),
    resolveStudioBrushTextureLevelV1(section, highest),
  );
  return darkest === 0 ? "darkest-specks" : "no-texture";
}

/** 절차적 노이즈 소스에서 지금 섹션이 곱하기와 같은 그림이거나 질감을 지우거나 아주 좁게 남기면 그 사실. */
function proceduralNoteOf(
  grain: NormalizedStudioBrushGrainSettings,
  section: NormalizedStudioBrushTextureSettingsV1,
): StudioBrushGrainTextureProceduralNote | null {
  // 종이 질감 그림은 팁 알파를 커버리지로 섞어 방식마다 그림이 달라 알릴 것이 없다.
  if (readsPaperImage(grain)) return null;
  if (isHeightMode(section.mode) && section.soft === true) return "soft-no-texture";
  if (section.mode === "hard-mix") return hardMixProceduralNoteOf(grain, section);
  return PROCEDURAL_NOTES[section.mode] ?? null;
}

/** 화면에 보일 펜 입력. 세기 0% 는 켜진 채로 보인다 — 세기를 끝까지 내리는 동안 고른 입력이 사라지지 않게. */
function penDepthOf(section: NormalizedStudioBrushTextureSettingsV1): StudioBrushGrainTexturePenDepth | null {
  const control = section.depthControl;
  if (control?.perDab !== true) return null;
  // "tilt"는 기울기의 예전 이름이다.
  const source = control.source === "tilt" ? "tilt-magnitude" : control.source;
  return { source, strength: control.strength, curve: control.curve, invert: control.invert };
}

/** 편집 뒤의 깊이 컨트롤. 펜 입력을 고치지 않는 편집은 표시 없는 예전 컨트롤까지 그대로 둔다. */
function editedDepthControl(
  current: NormalizedStudioBrushTextureSettingsV1["depthControl"],
  edit: StudioBrushGrainTextureEdit["penDepth"],
): StudioBrushTextureDepthControlSettingsV1 | null {
  if (edit === undefined) return current;
  if (edit === null) return null;
  return {
    source: edit.source ?? current?.source,
    strength: finiteOr(edit.strength, current?.strength ?? STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthControlStrength.max),
    curve: finiteOr(edit.curve, current?.curve ?? 1),
    invert: edit.invert ?? current?.invert,
    perDab: true,
  };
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
    penDepth: penDepthOf(section),
    minimumDepthApplies: section.depthJitter > 0 || studioBrushTextureDepthControlIsLiveV1(section),
    minimumDepthFloor: minimumDepthFloorOf(section),
    shallowDepthCanLeaveNoInk: shallowDepthCanLeaveNoInkOf(section),
    proceduralNote: proceduralNoteOf(grain, section),
  };
}

/**
 * 편집 하나를 그레인 패치로 바꾼다.
 * - 섹션이 남으면 `{ amount: 섹션 깊이, texture: 섹션 }` — 두 값이 항상 같다.
 * - 섹션이 남는데 진하기가 살아 있지 않으면(0, 높이 계열은 1% 밑) `strengthAtZero`가 정한 값을 두 곳에 쓴다.
 *   꺼진 종이 질감 브러시에서 진하기도 방식도 고치지 않는 편집은 예외로, 진하기 0 그대로 꺼진 채 둔다.
 * - 최소 깊이는 `settledMinimumDepth`가 정한다: 하한 밑에 두지 않고, 하한에 붙은 값은 하한을 따라간다.
 * - 그렇게 정한 섹션이 기본 곱하기면 `{ amount: 진하기, texture: null }`. 진하기를 살리기 전 값을 쓴다 — 기본
 *   곱하기는 진하기 0 이 곧 끄기라 살릴 까닭이 없다.
 */
export function studioBrushGrainTextureEditPatch(
  grain: NormalizedStudioBrushGrainSettings,
  edit: StudioBrushGrainTextureEdit,
): StudioBrushGrainTexturePatch {
  const current = sectionOf(grain);
  // 지금 섹션을 펼쳐 넣으므로 이 화면이 다루지 않는 밝기·대비가 그대로 따라간다.
  const next = normalizeStudioBrushTextureSettingsV1({
    ...current,
    mode: edit.mode ?? current.mode,
    depth: finiteOr(edit.strength, current.depth),
    depthJitter: finiteOr(edit.depthJitter, current.depthJitter),
    minimumDepth: finiteOr(edit.minimumDepth, current.minimumDepth),
    invert: edit.invert ?? current.invert,
    soft: edit.soft ?? (current.soft === true),
    invertForEraser: edit.invertForEraser ?? (current.invertForEraser === true),
    depthControl: editedDepthControl(current.depthControl, edit.penDepth),
  });
  // 숫자가 아닌 값은 위에서 지금 값으로 읽혔으므로, 그 항목을 고친 편집으로도 치지 않는다.
  const strengthEdited = Number.isFinite(edit.strength);
  // 꺼진 종이 질감 브러시는 진하기나 방식을 고치기 전에는 꺼진 채로 둔다(깊이 0 = 보이던 진하기). amount 0 이 종이
  // 질감 경로를 끄므로 높이 계열이라도 빈 획이 되지 않아, 기본 진하기로 켤 까닭이 없다.
  const staysPaperOff = paperGrainIsOff(grain) && !strengthEdited && next.mode === current.mode;
  const depth = isLiveDepth(next.mode, next.depth) || staysPaperOff
    ? next.depth
    : strengthAtZero(next.mode, strengthEdited, grain.texture !== undefined);
  const live = depth === next.depth ? next : normalizeStudioBrushTextureSettingsV1({ ...next, depth });
  const minimumDepth = settledMinimumDepth(current, live, Number.isFinite(edit.minimumDepth));
  const settled = minimumDepth === live.minimumDepth
    ? live
    : normalizeStudioBrushTextureSettingsV1({ ...live, minimumDepth });
  if (isIdentitySection(settled)) return { amount: next.depth, texture: null };
  return { amount: depth, texture: settled };
}

/**
 * 꺼진 그레인을 켜는 패치. 이미 켜져 있으면 null 이다. 종이 질감을 골랐는데 진하기가 0 이라 아무것도
 * 보이지 않는 일을 막는 데 쓴다. amount 가 0 이거나 진하기가 살아 있지 않으면(0, 높이 계열은 1% 밑) 꺼진
 * 것으로 본다 — 종이 질감 에셋은 amount 가 0 이면, 섹션은 깊이가 0 이면(높이 계열은 1% 밑이면) 그려지지
 * 않는다. 켤 때는 화면에 보이던 진하기를 쓰고, 그것이 살아 있지 않으면 기본 진하기를 쓴다.
 */
export function studioBrushGrainTextureEnablePatch(
  grain: NormalizedStudioBrushGrainSettings,
): StudioBrushGrainTexturePatch | null {
  const strength = studioBrushGrainTextureStrength(grain);
  const live = grain.texture ? isLiveDepth(grain.texture.mode, strength) : strength > 0;
  if (grain.amount > 0 && live) return null;
  return studioBrushGrainTextureEditPatch(grain, {
    strength: live ? strength : STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH,
  });
}

/**
 * 종이·무늬 그림을 고를 때 그림과 함께 쓸 패치. 꺼진 그레인은 켜고, 절차적 노이즈에서 옮길 때는 진하기를 기본 진하기까지
 * 올린다 — 노이즈는 20% 밑에서도 얼룩이 뚜렷하지만 그림은 그 진하기에서 거의 보이지 않는다. 그림끼리 옮길 때와 높이
 * 계열(진하기가 붓이 눌리는 깊이라 얕아야 결이 보인다)은 진하기를 그대로 둔다.
 */
export function studioBrushGrainTexturePictureSourcePatch(
  grain: NormalizedStudioBrushGrainSettings,
): StudioBrushGrainTexturePatch | null {
  const faint = !readsPaperImage(grain) && !isHeightMode(sectionOf(grain).mode)
    && studioBrushGrainTextureStrength(grain) < STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH;
  return faint
    ? studioBrushGrainTextureEditPatch(grain, { strength: STUDIO_BRUSH_GRAIN_TEXTURE_FALLBACK_STRENGTH })
    : studioBrushGrainTextureEnablePatch(grain);
}

/**
 * 절차적 노이즈를 고를 때 소스와 함께 쓸 패치. 소스만 바꾸면 되면 null 이다. `noiseStrength`는 노이즈를 떠날 때의
 * 진하기로, 알면 그 진하기로 되돌린다(높이 계열은 진하기의 뜻이 달라 그대로 둔다).
 *
 * 꺼진 종이 질감 브러시는 섹션에 깊이가 숨어 있어도 꺼짐·진하기 0 으로 보이는데, 절차적 노이즈의 발자국 경로는
 * amount 를 보지 않고 섹션을 그대로 적용하므로 소스만 바꾸면 숨은 깊이로 켜진다. 그래서 보이던 그대로 꺼진 채
 * 옮긴다: amount 0, 섹션 깊이 0. 부드럽지 않은 높이 계열은 깊이 0 에서 색이 묻지 않아 섹션을 남기면 빈 획이 되므로
 * 섹션을 지우고(진하기를 올리면 곱하기로 켜진다), 남은 섹션이 기본 곱하기여도 지운다.
 */
export function studioBrushGrainTextureProceduralSourcePatch(
  grain: NormalizedStudioBrushGrainSettings,
  noiseStrength: number | null = null,
): StudioBrushGrainTexturePatch | null {
  const section = sectionOf(grain);
  if (!paperGrainIsOff(grain)) {
    return noiseStrength === null || isHeightMode(section.mode) ? null : studioBrushGrainTextureEditPatch(grain, { strength: noiseStrength });
  }
  return inksNothingWhenShallow(section) || isIdentitySection(section)
    ? { amount: 0, texture: null }
    : { amount: 0, texture: section };
}
