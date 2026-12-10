/**
 * 필터 갤러리 매개변수 명세 만들기·읽기. 스케치·텍스처·스타일화 커널이 같이 쓴다.
 *
 * 읽기 함수는 명세의 min/max/default 를 그대로 numberParam·stringParam·booleanParam·colorParam 에 넘겨 화면 명세와
 * 커널이 서로 다른 범위를 쓰는 일을 막는다. 조건부 표시(visibleWhen) 규칙을 붙이는 함수와 그 판정도 여기 두고, 판정은
 * 대화상자가 컨트롤을 그릴 때 쓴다.
 */
import { booleanParam, colorParam, numberParam, stringParam } from "./studio-filter-gallery-kernel-utils";
import { clipStudioFilterGalleryText } from "./studio-filter-gallery-types";

import type {
  StudioFilterGalleryParamSpec, StudioFilterGalleryParamVisibility, StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

export type Rgb = readonly [number, number, number];
export type SliderSpec = Extract<StudioFilterGalleryParamSpec, { readonly control: "slider" }>;
export type ColorSpec = Extract<StudioFilterGalleryParamSpec, { readonly control: "color" }>;
export type ToggleSpec = Extract<StudioFilterGalleryParamSpec, { readonly control: "toggle" }>;
export type TextSpec = Extract<StudioFilterGalleryParamSpec, { readonly control: "text" }>;
export type Option<T extends string> = { readonly value: T; readonly label: string };
export interface SelectSpec<T extends string> {
  readonly key: string;
  readonly label: string;
  readonly control: "select";
  readonly options: readonly Option<T>[];
  readonly default: T;
  readonly visibleWhen?: StudioFilterGalleryParamVisibility;
}

/** 정수 단계(step 1) 슬라이더 명세. suffix 는 값 뒤에 붙는 단위(예: "%")다. */
export function paramSlider(key: string, label: string, min: number, max: number, value: number, suffix?: string): SliderSpec {
  const spec: SliderSpec = { key, label, control: "slider", min, max, step: 1, default: value };
  return suffix === undefined ? spec : { ...spec, suffix };
}

/** 선택 명세. 선택지 값 유니온이 readSelect 의 반환 형식이 된다. */
export function paramSelect<T extends string>(key: string, label: string, options: readonly Option<T>[], value: T): SelectSpec<T> {
  return { key, label, control: "select", options, default: value };
}

/** [값, 이름] 쌍을 선택지 목록으로 바꾼다. */
export function paramChoices<T extends string>(...pairs: readonly (readonly [T, string])[]): readonly Option<T>[] {
  return pairs.map(([value, label]) => ({ value, label }));
}

/** 켜고 끄는 토글 명세. */
export const paramToggle = (key: string, label: string, value: boolean): ToggleSpec => ({ key, label, control: "toggle", default: value });

/** #rrggbb 색 명세. */
export const paramColor = (key: string, label: string, value: string): ColorSpec => ({ key, label, control: "color", default: value });

/** 한 줄 글자 입력 명세. maxLength 는 받을 수 있는 최대 글자 수(코드 포인트)다. */
export const paramText = (key: string, label: string, value: string, maxLength: number): TextSpec =>
  ({ key, label, control: "text", default: value, maxLength });

/** 명세에 조건부 표시 규칙을 붙인다: 같은 효과의 매개변수 key(선택·토글)의 지금 값이 equals 중 하나일 때만 이 컨트롤을 보인다. */
export function paramVisibleWhen<S extends { readonly key: string }>(
  spec: S,
  key: string,
  ...equals: readonly (string | boolean)[]
): S & { readonly visibleWhen: StudioFilterGalleryParamVisibility } {
  return { ...spec, visibleWhen: { key, equals } };
}

/**
 * 조건부 표시(visibleWhen) 판정: 이 명세의 컨트롤을 지금 매개변수에서 보일지 답한다. 화면 표시에만 쓴다.
 *
 * 규칙이 없으면 늘 보인다. 기준 매개변수는 같은 효과의 명세(specs)에서 찾아 커널과 같은 규칙으로 읽으므로, 저장된 값이 없거나
 * 틀리면(형식이 다르거나 선택지 밖) 기본값으로 판단한다. 기준 키가 명세에 없거나 선택·토글이 아니면 숨기지 않는다(잘못 적은 규칙
 * 때문에 컨트롤이 영영 사라지지 않게). 기준 컨트롤 자신의 규칙은 따라가지 않는 한 단계 규칙이다.
 */
export function isStudioFilterGalleryParamVisible(
  spec: StudioFilterGalleryParamSpec,
  specs: readonly StudioFilterGalleryParamSpec[],
  params: StudioFilterGalleryParams,
): boolean {
  const rule = spec.visibleWhen;
  if (!rule) return true;
  const controller = specs.find((candidate) => candidate.key === rule.key);
  if (controller?.control === "toggle") return rule.equals.includes(booleanParam(params, controller.key, controller.default));
  if (controller?.control === "select") {
    const values = controller.options.map((option) => option.value);
    return rule.equals.includes(stringParam(params, controller.key, values, controller.default));
  }
  return true;
}

/** 슬라이더 값을 명세 범위로 잘라 읽는다(숫자가 아니면 기본값). */
export const readSlider = (params: StudioFilterGalleryParams, spec: SliderSpec): number =>
  numberParam(params, spec.key, spec.default, spec.min, spec.max);

/** 선택 값을 읽는다(선택지 밖이면 기본값). */
export const readSelect = <T extends string>(params: StudioFilterGalleryParams, spec: SelectSpec<T>): T =>
  stringParam(params, spec.key, spec.options.map((option) => option.value), spec.default);

/** 글자 값을 읽는다(글자가 아니면 기본값). 제어 문자를 빼고 최대 글자 수로 자른다. */
export function readText(params: StudioFilterGalleryParams, spec: TextSpec): string {
  const raw = params[spec.key];
  return typeof raw === "string" ? clipStudioFilterGalleryText(raw, spec.maxLength) : spec.default;
}

/** 토글 값을 읽는다(불리언이 아니면 기본값). */
export const readToggle = (params: StudioFilterGalleryParams, spec: ToggleSpec): boolean =>
  booleanParam(params, spec.key, spec.default);

/** 색 값을 [r, g, b] 로 읽는다(형식이 틀리면 명세 기본색). */
export function readColor(params: StudioFilterGalleryParams, spec: ColorSpec): Rgb {
  const hex = spec.default;
  const fallback: Rgb = [
    Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16),
  ];
  return colorParam(params, spec.key, fallback);
}
