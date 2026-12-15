/**
 * 눈 하이라이트(G10) 모양 5종 — 아바타 포지 동공 하이라이트 카탈로그(`VROID_EYE_HIGHLIGHT_STYLES`, VRoid 공개 가이드
 * 기반)의 이름 · 설명 · 기본 반지름 · 보조 광점 수를 그대로 쓰고, 그 설명을 도형으로 옮긴 것이다.
 *
 * 도형은 [-1, 1]² 상자 좌표(위가 +y)의 원 · 다각형 · 호 띠의 합집합이다. 상자 가운데(0, 0)가 주 광점이고, 하이라이트
 * 위치(오프셋)는 이 점을 옮긴다. 상자 반 폭 `extent` 는 크기 1 에서의 눈동자 반지름 배수다. 같은 정의에서
 * GPU 마스크(결정론적 래스터)와 UI 미리보기(SVG)를 함께 만든다.
 */
import {
  CHARACTER_EYE_HIGHLIGHT_SHAPES,
  type CharacterEyeHighlightShape,
} from "../../contracts/character-document/character-eye-highlight";
import { VROID_EYE_HIGHLIGHT_STYLES, type VroidEyeHighlightStyleId } from "../../vrm/studio-vroid-atelier-presets";

type Point = readonly [number, number];

export type CharacterEyeHighlightPrimitive =
  | { readonly kind: "circle"; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly kind: "polygon"; readonly points: readonly Point[] }
  /** 중심 (cx, cy), 반지름 r 의 원호를 따라 굵기 width 인 띠. 각도는 도(반시계, +x 가 0°). */
  | { readonly kind: "arc"; readonly cx: number; readonly cy: number; readonly r: number; readonly width: number; readonly from: number; readonly to: number };

export interface CharacterEyeHighlightShapeSpec {
  readonly id: CharacterEyeHighlightShape;
  readonly labelKo: string;
  readonly hintKo: string;
  /** 크기 1 에서 상자 반 폭(눈동자 반지름 단위). */
  readonly extent: number;
  readonly primitives: readonly CharacterEyeHighlightPrimitive[];
}

/** 래스터 한 변(px). 2의 거듭제곱이라 밉맵을 만든다. */
export const CHARACTER_EYE_HIGHLIGHT_MASK_SIZE = 128;
const SUPERSAMPLE = 4;
/** 카탈로그의 `primaryRadius` 는 주 광점 반지름 비율이다. 이 배수를 곱해 눈동자 반지름 단위로 쓴다. */
const PRIMARY_SCALE = 1.5;

type CatalogCheck = [VroidEyeHighlightStyleId] extends [CharacterEyeHighlightShape]
  ? [CharacterEyeHighlightShape] extends [VroidEyeHighlightStyleId] ? true : never : never;
const CATALOG_MATCHES: CatalogCheck = true;

function rotate([x, y]: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [x * cos - y * sin, x * sin + y * cos];
}

function star(cx: number, cy: number, outer: number, inner: number, tips: number): Point[] {
  const points: Point[] = [];
  for (let index = 0; index < tips * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = Math.PI / 2 + (index * Math.PI) / tips;
    points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
  }
  return points;
}

/** 고전 하트 곡선(x = 16 sin³t, y = 13 cos t − 5 cos 2t − 2 cos 3t − cos 4t)을 반 폭 `half` 로 줄인 다각형. */
function heart(cx: number, cy: number, half: number): Point[] {
  const points: Point[] = [];
  for (let step = 0; step < 48; step += 1) {
    const t = (step / 48) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    points.push([cx + (x / 16) * half, cy + ((y + 2.5) / 16) * half]);
  }
  return points;
}

function slit(cx: number, cy: number, halfLength: number, halfWidth: number, tilt: number): Point[] {
  return ([[0, halfLength], [halfWidth, 0], [0, -halfLength], [-halfWidth, 0]] as const)
    .map((point) => rotate(point, tilt))
    .map(([x, y]) => [cx + x, cy + y] as const);
}

/** 카탈로그 설명을 도형으로 옮긴 것. 주 광점 반지름 = primaryRadius × 1.5 (눈동자 반지름 단위) ÷ extent. */
function primitivesFor(id: CharacterEyeHighlightShape, primary: number): { extent: number; primitives: CharacterEyeHighlightPrimitive[] } {
  switch (id) {
    case "classic-round": {
      // 크게 하나 + 대각선 아래에 작은 보조 광점 하나.
      const extent = 1.1;
      return { extent, primitives: [
        { kind: "circle", cx: 0, cy: 0, r: primary / extent },
        { kind: "circle", cx: 0.6, cy: -0.68, r: 0.09 },
      ] };
    }
    case "romance-double-sparkle": {
      // 위아래로 이어지는 두 광점 + 작은 반짝임.
      const extent = 1.15;
      return { extent, primitives: [
        { kind: "circle", cx: 0, cy: 0, r: primary / extent },
        { kind: "circle", cx: 0.34, cy: -0.66, r: 0.15 },
        { kind: "circle", cx: -0.42, cy: -0.36, r: 0.06 },
      ] };
    }
    case "starlight-ring": {
      // 네 갈래 성광 + 눈동자 아래쪽을 따라가는 반사 고리 + 작은 성광 둘.
      const extent = 1.25;
      const outer = primary / extent * 1.25;
      return { extent, primitives: [
        { kind: "polygon", points: star(0, 0, outer, outer * 0.26, 4) },
        { kind: "arc", cx: 0.26, cy: -0.3, r: 0.6, width: 0.07, from: 205, to: 335 },
        { kind: "circle", cx: 0.52, cy: -0.12, r: 0.04 },
        { kind: "circle", cx: -0.16, cy: -0.5, r: 0.03 },
      ] };
    }
    case "heart-glint": {
      const extent = 1;
      return { extent, primitives: [
        { kind: "polygon", points: heart(0, 0, primary / extent) },
        { kind: "circle", cx: 0.55, cy: -0.6, r: 0.08 },
      ] };
    }
    case "sharp-slit": {
      // 비스듬한 가는 마름모 광택 + 작은 점.
      const extent = 0.9;
      return { extent, primitives: [
        { kind: "polygon", points: slit(0, 0, primary / extent * 2.6, primary / extent * 0.42, -24) },
        { kind: "circle", cx: 0.5, cy: -0.55, r: 0.06 },
      ] };
    }
  }
}

export const CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS: readonly CharacterEyeHighlightShapeSpec[] = Object.freeze(
  CHARACTER_EYE_HIGHLIGHT_SHAPES.map((id) => {
    const style = VROID_EYE_HIGHLIGHT_STYLES.find((entry) => entry.id === id);
    if (!style || !CATALOG_MATCHES) throw new Error(`눈 하이라이트 모양 ${id} 이 카탈로그에 없어요.`);
    const { extent, primitives } = primitivesFor(id, style.primaryRadius * PRIMARY_SCALE);
    return Object.freeze({ id, labelKo: style.labelKo, hintKo: style.hintKo, extent, primitives: Object.freeze(primitives) });
  }),
);

export function characterEyeHighlightShapeSpec(id: CharacterEyeHighlightShape): CharacterEyeHighlightShapeSpec {
  return CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS.find((spec) => spec.id === id) ?? CHARACTER_EYE_HIGHLIGHT_SHAPE_SPECS[0]!;
}

function insidePolygon(x: number, y: number, points: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function insidePrimitive(x: number, y: number, primitive: CharacterEyeHighlightPrimitive): boolean {
  if (primitive.kind === "circle") return (x - primitive.cx) ** 2 + (y - primitive.cy) ** 2 <= primitive.r ** 2;
  if (primitive.kind === "polygon") return insidePolygon(x, y, primitive.points);
  const dx = x - primitive.cx;
  const dy = y - primitive.cy;
  if (Math.abs(Math.hypot(dx, dy) - primitive.r) > primitive.width / 2) return false;
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  return angle >= primitive.from && angle <= primitive.to;
}

/** 상자 좌표 (x, y) 가 모양 안인지. */
export function isInsideCharacterEyeHighlightShape(spec: CharacterEyeHighlightShapeSpec, x: number, y: number): boolean {
  return spec.primitives.some((primitive) => insidePrimitive(x, y, primitive));
}

/**
 * 모양의 알파 마스크(한 변 `size`, 행 우선, 첫 행이 상자 아래 y = −1). 4×4 표본의 덮임 비율이라 가장자리가 부드럽고,
 * 같은 입력은 언제나 같은 바이트다. GPU 텍스처는 첫 행을 v = 0 으로 읽으므로 상자 좌표와 방향이 같다.
 */
export function rasterizeCharacterEyeHighlightShape(spec: CharacterEyeHighlightShapeSpec, size = CHARACTER_EYE_HIGHLIGHT_MASK_SIZE): Uint8Array {
  const mask = new Uint8Array(size * size);
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      let hits = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const x = ((column + (sx + 0.5) / SUPERSAMPLE) / size) * 2 - 1;
          const y = ((row + (sy + 0.5) / SUPERSAMPLE) / size) * 2 - 1;
          if (isInsideCharacterEyeHighlightShape(spec, x, y)) hits += 1;
        }
      }
      mask[row * size + column] = Math.round((hits / samples) * 255);
    }
  }
  return mask;
}

export type CharacterEyeHighlightSvgElement =
  | { readonly kind: "circle"; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly kind: "polygon"; readonly points: string }
  | { readonly kind: "path"; readonly d: string };

/** UI 미리보기용 SVG 요소(viewBox 0 0 100 100, y 아래 +). 래스터와 같은 도형 정의에서 만든다. */
export function characterEyeHighlightSvgElements(spec: CharacterEyeHighlightShapeSpec): readonly CharacterEyeHighlightSvgElement[] {
  const sx = (x: number) => Number((50 + x * 50).toFixed(2));
  const sy = (y: number) => Number((50 - y * 50).toFixed(2));
  return spec.primitives.map((primitive): CharacterEyeHighlightSvgElement => {
    if (primitive.kind === "circle") return { kind: "circle", cx: sx(primitive.cx), cy: sy(primitive.cy), r: Number((primitive.r * 50).toFixed(2)) };
    if (primitive.kind === "polygon") return { kind: "polygon", points: primitive.points.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ") };
    const at = (radius: number, degrees: number): Point => [primitive.cx + radius * Math.cos((degrees * Math.PI) / 180), primitive.cy + radius * Math.sin((degrees * Math.PI) / 180)];
    const outer = primitive.r + primitive.width / 2;
    const inner = primitive.r - primitive.width / 2;
    const [ax, ay] = at(outer, primitive.from);
    const [bx, by] = at(outer, primitive.to);
    const [cx, cy] = at(inner, primitive.to);
    const [dx, dy] = at(inner, primitive.from);
    const large = primitive.to - primitive.from > 180 ? 1 : 0;
    // SVG 는 y 가 아래로 자라므로 반시계 호가 sweep 0 이다.
    return { kind: "path", d: `M${sx(ax)} ${sy(ay)}A${outer * 50} ${outer * 50} 0 ${large} 0 ${sx(bx)} ${sy(by)}`
      + `L${sx(cx)} ${sy(cy)}A${inner * 50} ${inner * 50} 0 ${large} 1 ${sx(dx)} ${sy(dy)}Z` };
  });
}
