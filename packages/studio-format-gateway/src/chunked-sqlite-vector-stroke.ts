/**
 * `.clip` 획(과 말풍선 테두리)을 찍는 폭과 진하기를 선을 따라 구한다(31차 개정, 설계 문서 3.9절). 찍기를 하나씩 놓지 않고, 가운데 줄과 자리마다의
 * 폭으로 된 선으로 옮길 때 쓴다.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 저장된 획을 따라가며 찍는 코드를 정적 분석해(R1) 알아냈다. 디컴파일한 코드는 옮기지 않았고 식만 자체
 * 표현으로 적었다.
 * - 구간 안의 보간: 필압·기울기·속도·입출 계수는 t로 곧게, 각도는 `interpolateClipBrushPenAngle`로 잇는다.
 * - 폭·불투명도 배율을 고르는 규칙(점 플래그 `directWidth`·`directOpacity`), 뾰족한 끝(`sharpStart`·`sharpEnd`), 모서리 연장(`cornerExtension`).
 * - 점 하나로 된 획은 첫 찍기 자리가 0이고 `sharpEnd`가 없을 때만 한 번 찍고, 닫힌 점 하나는 찍지 않는다.
 * - 찍기 하나의 덮임: 안티에일리어싱의 가장자리 폭, 얇은 타원의 모양, 부드러운 끝의 분포(`clipSoftTipCoverage`), 겹친 찍기가 쌓이는 식.
 *
 * 이 저장소의 어림(CSP는 찍기를 그대로 겹쳐 그린다). 찍기를 겹친 획을 선에 수직으로 자른 단면을 수치로 적분해, 한가운데의 덮임을 진하기로, 칠한 양 ÷
 * 진하기를 폭으로 적는다. 그래서 폭 × 진하기는 CSP가 칠하는 양과 같다.
 * - 회전이 무작위면 타원의 수직 반지름은 그 범위의 평균에서 시작해, 흐름이 세고 찍기가 촘촘할수록 가장 넓은 쪽으로 다가간다(찍기를 수치로 겹쳐 본
 *   결과에 맞춘 식이다). 끝 모양 그림이 상자를 덮는 크기는 부르는 쪽이 `tipRatio`로 준다.
 * - 넣지 않은 것: 난수 효과(배율의 최대인 1로 본다), 끝 모양 그림의 무늬, 종이 질감, 겹친 둘째 브러시, 뾰족한 끝의 불투명도.
 */

import { CLIP_BRUSH_EFFECTOR_FLAG, clipBrushSize } from "./chunked-sqlite-brush";
import { clipBrushLineDirection, clipBrushStamp, interpolateClipBrushPenAngle, type ClipBrushStamp, type ClipBrushStampPoint } from "./chunked-sqlite-brush-stamp";
import { clipVectorSegmentCurve, type ClipVectorPolyline, type ClipVectorSegmentCurve } from "./chunked-sqlite-vector-path";
import { CLIP_VECTOR_POINT_FLAG, CLIP_VECTOR_POINT_VALUE, type ClipVectorObject } from "./chunked-sqlite-vector-types";

import type { ClipBrushEffector, ClipBrushEffectorColumn, ClipBrushStyle } from "./chunked-sqlite-brush-types";

type ClipStrokePath = Pick<ClipVectorObject, "curve" | "closed" | "points">;

/** 폭이 있는 선. 열마다 배열 하나이고 길이가 모두 같다. */
export interface ClipVectorStrokeLine {
  readonly x: Float64Array;
  readonly y: Float64Array;
  /**
   * 보이는 폭의 절반(px, 0 이상). 이웃한 꼭짓점 사이에서는 곧게 이어진다. 자리가 같은 꼭짓점이 이어지면 그 자리에서 폭이 바뀐다(점 플래그
   * `directWidth`가 다른 구간이 만나는 점과 뾰족한 끝).
   */
  readonly radius: Float64Array;
  /** 찍기가 겹친 뒤의 진하기(0~1). 객체의 불투명도는 들어 있지 않다. */
  readonly density: Float64Array;
}

/** 지우는 브러시의 합성 번호(`BrushStyle.CompositeMode`, 설계 문서 3.3절의 도구 전용 번호). */
const ERASE_COMPOSITE = 27;

/** 획이 지우개인지: 앞에 그린 같은 레이어의 획을 지운다(R1: 합성 번호 27의 이름이 "지우기"다). */
export function isClipEraserStyle(style: ClipBrushStyle | null | undefined): boolean {
  return style?.integers.CompositeMode === ERASE_COMPOSITE;
}

/** CSP의 뾰족한 끝에서 폭 배율에 곱하는 수(R1). */
const SHARP_WIDTH = 0.2;
/** 찍기의 크기가 1보다 작을 때 `StyleFlag` 0x8이 올리는 하한(R1). */
const FINE_TIP_RADIUS = 0.51;
/** 찍는 자리가 0인지 보는 여유(R1). */
const STAMP_EPSILON = 1e-8;
/** 폭이 곧게 이어지지 않는 구간을 반으로 나누는 횟수의 최대. */
const RADIUS_DEPTH = 5;
/** 접선을 재는 t의 간격. */
const TANGENT_STEP = 1e-3;

/** 뾰족한 끝의 폭 배율(다른 끝의 배율에 곱한다). 끝 모양 그림은 CSP에서 폭이 0.2배로 줄면서 불투명도가 0으로 사라지므로 0으로 적는다. */
function sharpRatio(style: ClipBrushStyle | null): number {
  if (style === null || (style.integers.StyleFlag & 0x10) !== 0) return 0;
  return (1 - style.values.Hardness) * SHARP_WIDTH;
}

/** 구간의 두 끝에서 쓰는 배율과, 효과가 이미 곱해진 배율인지(R1). `direct`가 한 끝에만 있으면 없는 쪽의 배율을 구간 내내 쓴다. */
function ratioEnds(startFlags: number, endFlags: number, direct: number, start: number, end: number): readonly [number, number, boolean] {
  const startDirect = (startFlags & direct) !== 0;
  const endDirect = (endFlags & direct) !== 0;
  if (startDirect && !endDirect) return [end, end, false];
  if (endDirect && !startDirect) return [start, start, false];
  return [start, end, startDirect];
}

/** 점 `index`의 칸 `column`. 가져오기가 칸을 싣지 않았으면(`vectorPointDetails`가 거짓) 효과가 없는 값이다. */
function pointValue(object: ClipStrokePath, index: number, column: "tilt" | "velocity" | "angle" | "fade" | "width" | "opacity"): number {
  const { details } = object.points;
  if (details === null) return column === "fade" || column === "width" || column === "opacity" ? 1 : 0;
  return details.values[index * CLIP_VECTOR_POINT_VALUE.stride + CLIP_VECTOR_POINT_VALUE[column]]!;
}

/** 점 `index` 자신의 값으로 찍는 점 값(R1: 모서리 연장이 쓴다). */
function pointPen(object: ClipStrokePath, index: number): ClipBrushStampPoint {
  const flags = object.points.flags[index]!;
  return {
    pressure: object.points.pressure[index]!,
    tilt: pointValue(object, index, "tilt"),
    velocity: pointValue(object, index, "velocity"),
    fade: pointValue(object, index, "fade"),
    angle: pointValue(object, index, "angle"),
    direction: 0,
    width: pointValue(object, index, "width"),
    opacity: pointValue(object, index, "opacity"),
    directSize: (flags & CLIP_VECTOR_POINT_FLAG.directWidth) !== 0,
    directFlow: (flags & CLIP_VECTOR_POINT_FLAG.directOpacity) !== 0,
  };
}

/** 구간 `segment`의 자리 t에서 찍기 계산에 드는 점 값(R1). 선의 방향은 0으로 둔다. */
function segmentPen(object: ClipStrokePath, segment: number, sharp: number): (t: number) => ClipBrushStampPoint {
  const { count, flags, pressure } = object.points;
  const end = (segment + 1) % count;
  const startFlags = flags[segment]!;
  const endFlags = flags[end]!;
  const ends = (column: Parameters<typeof pointValue>[2]): readonly [number, number] => [pointValue(object, segment, column), pointValue(object, end, column)];
  const [startWidth, endWidth] = ends("width");
  const width = ratioEnds(
    startFlags,
    endFlags,
    CLIP_VECTOR_POINT_FLAG.directWidth,
    (startFlags & CLIP_VECTOR_POINT_FLAG.sharpStart) !== 0 ? sharp * endWidth : startWidth,
    (endFlags & CLIP_VECTOR_POINT_FLAG.sharpEnd) !== 0 ? sharp * startWidth : endWidth,
  );
  const opacity = ratioEnds(startFlags, endFlags, CLIP_VECTOR_POINT_FLAG.directOpacity, ...ends("opacity"));
  const tilt = ends("tilt");
  const velocity = ends("velocity");
  const fade = ends("fade");
  const angle = ends("angle");
  const mix = ([from, to]: readonly [number, number, ...unknown[]], t: number): number => (1 - t) * from + t * to;
  return (t) => ({
    pressure: mix([pressure[segment]!, pressure[end]!], t),
    tilt: mix(tilt, t),
    velocity: mix(velocity, t),
    fade: mix(fade, t),
    angle: interpolateClipBrushPenAngle(angle[0], angle[1], t) ?? 0,
    direction: 0,
    width: mix(width, t),
    opacity: mix(opacity, t),
    directSize: width[2],
    directFlow: opacity[2],
  });
}

/** 끝 모양의 긴 반지름(px): 크기 효과와 폭 배율, `StyleFlag` 0x8의 하한(R1). 0 이하이거나 유한하지 않으면 0이다. */
function tipRadius(style: ClipBrushStyle | null, size: number, pen: ClipBrushStampPoint): number {
  const effector = style?.effectors.SizeEffector ?? null;
  let radius = (effector === null ? size : clipBrushSize(size, effector, pen, pen.directSize)) * pen.width;
  if (style !== null && (style.integers.StyleFlag & 0x8) !== 0 && FINE_TIP_RADIUS > radius) radius = FINE_TIP_RADIUS;
  return radius > 0 && Number.isFinite(radius) ? radius : 0;
}

/** 난수를 쓰지 않는 같은 설정. 난수는 배율을 줄이기만 하므로(최대 1) 겹친 찍기의 가장자리는 이 설정의 크기에 가깝다. */
function withoutRandom(style: ClipBrushStyle): ClipBrushStyle {
  const effectors = {} as Record<ClipBrushEffectorColumn, ClipBrushEffector | null>;
  for (const [name, effector] of Object.entries(style.effectors) as [ClipBrushEffectorColumn, ClipBrushEffector | null][]) {
    effectors[name] = effector === null ? null : { ...effector, flags: effector.flags & ~CLIP_BRUSH_EFFECTOR_FLAG.random };
  }
  return { ...style, effectors, integers: { ...style.integers, RotationEffector: style.integers.RotationEffector & ~CLIP_BRUSH_EFFECTOR_FLAG.random } };
}

const NO_FLIP = { chooseTip: () => ({ flip: false }) } as const;

/** 회전이 무작위로 흔들리는 범위(도, 한쪽). R1: 회전에 (난수 − 0.5) × `RotationRandom` × 360을 더한다. 타원은 반 바퀴마다 같으므로 90도까지만 본다. */
function rotationSwing({ integers, values }: ClipBrushStyle): number {
  const flags = CLIP_BRUSH_EFFECTOR_FLAG.enabled | CLIP_BRUSH_EFFECTOR_FLAG.random;
  return (integers.RotationEffector & flags) === flags ? Math.min(90, Math.abs(values.RotationRandom) * 180) : 0;
}

/** 흔들리는 회전에서 폭을 재 보는 각도의 수. */
const SWING_SAMPLES = 8;
/** 간격이 크기의 이 비율보다 넓으면, 무작위로 회전한 찍기들이 덮는 폭이 평균보다 넓어지지 않는다(수치로 겹쳐 본 결과에 맞췄다). */
const SWING_STEP = 0.36;

/** 찍기 하나가 덮는 타원(px). `turned`는 두께가 걸리는 축, `other`는 그 수직 축의 반지름이다. */
interface TipShape {
  readonly turned: number;
  readonly other: number;
  /** 가장자리가 옅어지는 폭(0이면 옅어지지 않는다). */
  readonly edge: number;
  /** 부드러운 끝의 분포를 읽을 때 타원의 바깥이 분포의 어디인지(1이면 끝). */
  readonly reach: number;
}

/** 안티에일리어싱 단계(`AntiAlias` 1~3)마다 가장자리가 안쪽으로 옅어지는 폭(px, R1). */
const EDGE_WIDTH = [0, 1.5, 2.5, 3.5] as const;
/** 두께가 1과 이만큼 안쪽이면 CSP는 타원이 아니라 원으로 그린다(R1). */
const ROUND_EPSILON = 1e-8;

/**
 * 찍기 값에서 덮는 모양을 구한다(R1). 원과 타원의 가장자리 폭은 짧은 반지름을 넘지 않는다. 짧은 반지름이 가장자리 폭의 절반 + 2보다 작은 타원은
 * 회전한 직사각형(짧은 쪽 max(짧은 반지름 − 0.5, 절반), 긴 쪽 max(긴 반지름 − 0.8, 0.8배), 긴 쪽 끝만 옅어진다)으로 그리므로 넓이가 같은 타원으로
 * 바꾼다. 끝 모양 그림은 `tipRatio`배로 줄인 타원으로 본다.
 */
function tipShape({ size, thickness, antiAlias }: ClipBrushStamp, image: boolean, tipRatio: number): TipShape {
  if (image) return { turned: size * thickness * tipRatio, other: size * tipRatio, edge: 0, reach: 1 };
  const turned = size * thickness;
  const short = Math.min(turned, size);
  const long = Math.max(turned, size);
  const edge = Math.min(short, EDGE_WIDTH[antiAlias] ?? 0);
  if (Math.abs(thickness - 1) <= ROUND_EPSILON || !(short < edge / 2 + 2)) return { turned, other: size, edge, reach: 1 };
  const half = Math.max(long - 0.8, long * 0.8);
  const fade = edge > 0 ? Math.min(edge + 1.5, Math.max(0, half - 0.75)) : 0;
  const thin = Math.max(short - 0.5, short / 2) * Math.sqrt(4 / Math.PI);
  const wide = (half - fade / 2) * Math.sqrt(4 / Math.PI);
  const reach = Math.sqrt((thin * wide) / (short * long));
  return thickness < 1 ? { turned: thin, other: wide, edge: 0, reach } : { turned: wide, other: thin, edge: 0, reach };
}

/**
 * 타원을 선의 방향에 수직으로 잰 반지름. 두께는 회전한 가로축에 걸리고 `StyleFlag` 0x40이면 세로축에 걸린다(R1). (`dx`, `dy`)는 선의 방향이고 길이가
 * 0이면 가로로 가는 선으로 본다. 회전이 무작위면(`swing`) 평균에서 시작해, 흐름이 세고 찍기가 촘촘할수록 가장 넓은 쪽으로 다가간다.
 */
function acrossRadius({ turned, other }: TipShape, { rotation, thicknessAxisFlag, step, size, flow }: ClipBrushStamp, swing: number, dx: number, dy: number): number {
  if (turned === other) return other;
  const line = dx === 0 && dy === 0 ? 0 : Math.atan2(dy, dx);
  const at = (turn: number): number => {
    const angle = line - ((rotation + turn) * Math.PI) / 180;
    // 선의 수직 방향을 끝 모양의 축으로 나눈 성분이다.
    const x = Math.sin(angle);
    const y = Math.cos(angle);
    return thicknessAxisFlag ? Math.hypot(x * other, y * turned) : Math.hypot(x * turned, y * other);
  };
  if (swing === 0) return at(0);
  let sum = 0;
  let widest = 0;
  for (let index = 0; index < SWING_SAMPLES; index += 1) {
    const radius = at(swing * ((2 * index + 1) / SWING_SAMPLES - 1));
    sum += radius;
    if (radius > widest) widest = radius;
  }
  const mean = sum / SWING_SAMPLES;
  return mean + (widest - mean) * flow * Math.max(0, 1 - step / size / SWING_STEP);
}

/** 부드러운 끝의 분포(R1): 가운데에서 `distance`(끝이 1)만큼 떨어진 자리의 덮임. 굳기 `hardness`가 클수록 안쪽의 평평한 자리가 넓다. */
export function clipSoftTipCoverage(distance: number, hardness: number): number {
  if (!(distance < 1)) return 0;
  const flat = hardness * 1.3 - 0.3;
  if (distance < flat) return 1;
  const share = (distance - flat) / (1 - flat);
  return share < 0.5 ? 1 - 2 * share * share : 2 * (1 - share) ** 2;
}

/** 단위 원으로 본 찍기 하나의 덮임. */
interface TipCover {
  readonly flow: number;
  /** 가장자리가 옅어지는 폭(반지름이 1). */
  readonly edge: number;
  /** 부드러운 끝의 굳기(1이면 굳은 끝)와, 원의 바깥이 분포의 어디인지. */
  readonly hardness: number;
  readonly reach: number;
}

/** 단면을 재는 자리의 수(가운데에서 끝까지). */
const SECTION_SAMPLES = 8;
/** 한 자리에서 한쪽으로 세는 찍기의 최대. 더 촘촘하면 건너뛰며 세고 거듭제곱으로 메운다. */
const SECTION_STAMPS = 16;
/** 찍기 사이의 자리를 고르게 평균할 때 덮임을 재는 거리의 최대(반지름이 1). */
const SECTION_SPACING = 0.2;
/** 덮이지 않은 몫이 이보다 작으면 다 덮인 것으로 본다. */
const COVERED = 1e-3;

/** 가운데에서 `offset`만큼 떨어진 자리에 `gap`마다 놓인 찍기가 겹친 덮임. 자리와 찍기의 어긋남(위상)은 고르게 평균한다. */
function sectionCover({ flow, edge, hardness, reach }: TipCover, gap: number, buildUp: boolean, offset: number): number {
  const half = Math.sqrt(1 - offset * offset);
  if (edge === 0 && hardness === 1) {
    // 어디서나 같은 덮임이면 겹치는 수는 이웃한 두 정수를 오간다.
    const count = (2 * half) / gap;
    const whole = Math.floor(count);
    return buildUp ? 1 - (1 - flow) ** whole * (1 - flow * (count - whole)) : flow * Math.min(1, count);
  }
  const phases = Math.max(1, Math.ceil(gap / (2 * SECTION_SPACING)));
  const skip = Math.max(1, half / (gap * SECTION_STAMPS));
  const spacing = (gap * skip) / (2 * phases);
  // 위상마다 덮이지 않은 몫. 가까운 차례로 놓인 자리의 위상은 0, 1, …, 1, 0이 되풀이된다.
  const left: number[] = [];
  for (let index = 0; ; index += 1) {
    const along = (index + 0.5) * spacing;
    if (!(along < half)) break;
    const distance = Math.sqrt(offset * offset + along * along);
    const rim = edge > 0 ? Math.min(1, (1 - distance) / edge) : 1;
    const rest = 1 - flow * (hardness < 1 ? rim * clipSoftTipCoverage(distance * reach, hardness) : rim);
    const turn = index % (2 * phases);
    const phase = Math.min(turn, 2 * phases - 1 - turn);
    const before = left[phase] ?? 1;
    left[phase] = buildUp ? before * rest : Math.min(before, rest);
    if (phases === 1 && left[0]! < COVERED) break;
  }
  let sum = 0;
  for (const rest of left) sum += 1 - (skip > 1 && buildUp ? rest ** skip : rest);
  return sum / phases;
}

/**
 * 선에 수직으로 자른 단면. 찍기를 단위 원으로 보고(타원은 늘리면 원이 된다) 겹친 덮임(R1: 남은 만큼의 비율로 쌓이고, 쌓지 않는 설정은 가장 진한 값)을
 * 구한다. `width`는 덮임을 가운데에서 끝까지 더한 값(0~1), `peak`는 한가운데의 덮임이다.
 */
function strokeSection(cover: TipCover, gap: number, buildUp: boolean): { width: number; peak: number } {
  let sum = 0;
  for (let index = 0; index < SECTION_SAMPLES; index += 1) sum += sectionCover(cover, gap, buildUp, (index + 0.5) / SECTION_SAMPLES);
  return { width: sum / SECTION_SAMPLES, peak: sectionCover(cover, gap, buildUp, 0) };
}

interface StrokeWidth {
  readonly radius: number;
  readonly density: number;
}

const NOTHING: StrokeWidth = Object.freeze({ radius: 0, density: 1 });

/** 찍기 하나의 값에서 그 자리의 폭과 진하기를 구한다. 계산할 수 없으면 null이다. */
function stampWidth(style: ClipBrushStyle, stamp: ClipBrushStamp, tipRatio: number, dx: number, dy: number): StrokeWidth | null {
  const { StyleFlag } = style.integers;
  const image = (StyleFlag & 0x10) !== 0;
  const hardness = !image && 0.99999999 > style.values.Hardness ? style.values.Hardness : 1;
  const shape = tipShape(stamp, image, tipRatio);
  const across = acrossRadius(shape, stamp, rotationSwing(style), dx, dy);
  // 선을 따라 잰 반지름은 타원의 넓이 ÷ 수직 반지름이다.
  const gap = (stamp.step * across) / (shape.turned * shape.other);
  if (!(gap > 0) || !(across > 0) || !Number.isFinite(across) || !Number.isFinite(stamp.flow)) return null;
  const { width, peak } = strokeSection({ flow: stamp.flow, edge: shape.edge / across, hardness, reach: shape.reach }, gap, (StyleFlag & 0x1000) === 0);
  if (!(peak > 0)) return NOTHING;
  return { radius: (across * width) / peak, density: Math.min(1, Math.max(0, stamp.opacity * peak)) };
}

export interface ClipVectorStrokeLineOptions {
  /** 이웃한 꼭짓점 사이의 폭이 실제 폭에서 벗어나도 되는 거리(px, 0보다 커야 한다). */
  readonly tolerance: number;
  /** 꼭짓점 수의 한도. 넘으면 결과가 null이다. 기본은 한도가 없다. */
  readonly maxVertices?: number;
  /** 끝 모양 그림을 쓰는 설정(`StyleFlag` 0x10)에서, 그림과 넓이가 같은 원의 반지름이 그림 긴 변의 절반의 몇 배인지. 기본은 1이다. */
  readonly tipRatio?: number;
}

/**
 * 꺾은선 `line`(`clipVectorPolyline`이나 `clipBalloonOutlinePieces`가 `object`로 만든 것)의 자리마다 찍는 폭과 진하기를 구한다. `size`는 브러시
 * 크기(획의 `brushSize`, 말풍선의 `lineSize`: 반지름 px)다. `style`이 null이면(설정을 읽지 않았거나 찾지 못했다) 필압과 관계없이 `size`에 폭 배율만
 * 곱하고 진하기는 1이다.
 *
 * 폭이 곧게 변하지 않는 구간에는 꼭짓점을 더한다. 모서리 연장(점 플래그 `cornerExtension`)이 그 점의 폭 밖으로 나오면, 점에서 연장의 끝으로 갔다가
 * 돌아오는 꼭짓점 둘을 넣는다(원을 찍으며 따라가면 CSP처럼 뾰족한 모서리가 된다).
 */
export function clipVectorStrokeLine(object: ClipStrokePath, line: ClipVectorPolyline, style: ClipBrushStyle | null, size: number, options: ClipVectorStrokeLineOptions): ClipVectorStrokeLine | null {
  const { count, flags, details } = object.points;
  const maxVertices = options.maxVertices ?? Infinity;
  const xs: number[] = [];
  const ys: number[] = [];
  const radii: number[] = [];
  const densities: number[] = [];
  const steady = style === null ? null : withoutRandom(style);
  const tipRatio = style !== null && (style.integers.StyleFlag & 0x10) !== 0 ? (options.tipRatio ?? 1) : 1;
  const sharp = sharpRatio(style);

  let segment = -1;
  let curve: ClipVectorSegmentCurve = () => ({ x: 0, y: 0 });
  let pen: (t: number) => ClipBrushStampPoint = () => pointPen(object, 0);
  const enter = (next: number): void => {
    segment = next;
    curve = clipVectorSegmentCurve(object, next);
    pen = segmentPen(object, next, sharp);
  };
  /** 꼭짓점을 더한다. 자리와 폭이 앞 꼭짓점과 같으면 더하지 않는다. */
  const push = (x: number, y: number, { radius, density }: StrokeWidth): void => {
    const last = xs.length - 1;
    if (last >= 0 && xs[last] === x && ys[last] === y && Math.abs(radii[last]! - radius) <= STAMP_EPSILON) return;
    xs.push(x);
    ys.push(y);
    radii.push(radius);
    densities.push(density);
  };
  /** 점 값 `value`로 (`dx`, `dy`) 방향으로 가는 선의 폭과 진하기. */
  const measure = (value: ClipBrushStampPoint, dx: number, dy: number): StrokeWidth => {
    const tip = tipRadius(style, size, value);
    if (tip === 0) return NOTHING;
    if (style === null || steady === null) return { radius: tip, density: 1 };
    const stamp = clipBrushStamp(steady, { ...value, direction: clipBrushLineDirection(dx, dy) }, size, { state: 0 }, NO_FLIP);
    return (typeof stamp === "string" ? null : stampWidth(style, stamp, tipRatio, dx, dy)) ?? { radius: tip, density: 1 };
  };
  const measureAt = (t: number): StrokeWidth => {
    const before = curve(Math.max(0, t - TANGENT_STEP));
    const after = curve(Math.min(1, t + TANGENT_STEP));
    return measure(pen(t), after.x - before.x, after.y - before.y);
  };
  /** 점 `index`의 모서리 연장이 그 점의 폭 밖으로 나오면 갔다가 돌아온다(R1: 연장의 끝으로 갈수록 폭이 뾰족한 끝의 배율로 줄어든다). */
  const pushExtension = (index: number): void => {
    if (details === null || (flags[index]! & CLIP_VECTOR_POINT_FLAG.cornerExtension) === 0) return;
    const at = index * CLIP_VECTOR_POINT_VALUE.stride;
    const length = details.values[at + CLIP_VECTOR_POINT_VALUE.cornerLength]!;
    const x = object.points.x[index]!;
    const y = object.points.y[index]!;
    const toX = x + details.values[at + CLIP_VECTOR_POINT_VALUE.cornerX]! * length;
    const toY = y + details.values[at + CLIP_VECTOR_POINT_VALUE.cornerY]! * length;
    const own = pointPen(object, index);
    const start = measure(own, toX - x, toY - y);
    const tip = measure({ ...own, width: own.width * sharp }, toX - x, toY - y);
    if (!(length + tip.radius > start.radius + options.tolerance) || !Number.isFinite(toX) || !Number.isFinite(toY)) return;
    push(x, y, start);
    push(toX, toY, { ...tip, density: start.density });
    push(x, y, start);
  };
  /** 두 자리 사이의 폭이 곧은 선에서 벗어나면 가운데에 꼭짓점을 더한다. */
  const refine = (from: number, to: number, fromRadius: number, toRadius: number, depth: number): void => {
    const at = (share: number): StrokeWidth => measureAt(from + (to - from) * share);
    const middle = at(0.5);
    const bend = Math.max(
      Math.abs(middle.radius - (fromRadius + toRadius) / 2),
      Math.abs(at(0.25).radius - (3 * fromRadius + toRadius) / 4),
      Math.abs(at(0.75).radius - (fromRadius + 3 * toRadius) / 4),
    );
    if (depth === 0 || !(bend > options.tolerance)) return;
    const t = (from + to) / 2;
    refine(from, t, fromRadius, middle.radius, depth - 1);
    const { x, y } = curve(t);
    push(x, y, middle);
    refine(t, to, middle.radius, toRadius, depth - 1);
  };

  const vertices = line.x.length;
  if (count === 1 && vertices > 0) {
    const offset = details === null ? 0 : details.values[CLIP_VECTOR_POINT_VALUE.stampOffset]!;
    if (!object.closed && (flags[0]! & CLIP_VECTOR_POINT_FLAG.sharpEnd) === 0 && Math.abs(offset) <= STAMP_EPSILON) {
      push(line.x[0]!, line.y[0]!, measure(pointPen(object, 0), 0, 0));
      pushExtension(0);
    }
  }
  let width = NOTHING;
  for (let at = 1; at < vertices && count > 1; at += 1) {
    if (xs.length > maxVertices) return null;
    const x = line.x[at - 1]!;
    const y = line.y[at - 1]!;
    const from = line.t[at - 1]!;
    if (line.segment[at - 1] !== segment) {
      enter(line.segment[at - 1]!);
      width = measureAt(from);
      push(x, y, width);
      if (from === 0) {
        pushExtension(segment);
        push(x, y, width);
      }
    }
    const to = line.segment[at] === segment ? line.t[at]! : 1;
    const next = measureAt(to);
    // 두 꼭짓점의 거리가 폭보다 짧으면 사이의 변화는 양 끝에 찍힌 원에 가려진다.
    if (Math.hypot(line.x[at]! - x, line.y[at]! - y) > Math.max(width.radius, next.radius)) refine(from, to, width.radius, next.radius, RADIUS_DEPTH);
    width = next;
    push(line.x[at]!, line.y[at]!, width);
    // 마지막 점에서 끝나면 그 점의 연장도 찍는다. 닫힌 둘레가 처음 점으로 돌아온 것이면 처음에 이미 찍었다.
    const end = (segment + 1) % count;
    if (at === vertices - 1 && to === 1 && !(line.segment[0] === end && line.t[0] === 0)) pushExtension(end);
  }
  if (xs.length > maxVertices) return null;
  return { x: Float64Array.from(xs), y: Float64Array.from(ys), radius: Float64Array.from(radii), density: Float64Array.from(densities) };
}
