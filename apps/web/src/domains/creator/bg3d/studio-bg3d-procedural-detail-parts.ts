import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { StudioBg3dProceduralStarterPart } from "./studio-bg3d-procedural-starter-pack";

type Vec3 = readonly [number, number, number];
type DetailShape = "box" | "cylinder" | "sphere" | "capsule";
export type ProceduralDetailMaterial = "wood" | "painted-metal" | "rubber";

const MATERIALS = Object.freeze({
  wood: { color: "#ab8057", roughness: 0.66, metalness: 0 },
  "painted-metal": { color: "#40515b", roughness: 0.48, metalness: 0.18 },
  rubber: { color: "#303238", roughness: 0.88, metalness: 0 },
});

// makeGeometry의 원기둥 지름은 0.6, 캡슐 높이는 1.3이다. scale을 미터 치수로 오인하지 않는다.
const SHAPE_DIMENSIONS: Readonly<Record<DetailShape, Vec3>> = Object.freeze({
  box: [1, 1, 1], cylinder: [0.6, 1, 0.6], sphere: [1, 1, 1], capsule: [0.6, 1.3, 0.6],
});

function materialOverride(material: ProceduralDetailMaterial): NonNullable<BgPrimitive["materialOverride"]> {
  return Object.freeze({
    ...MATERIALS[material], colorMode: "replace", colorStrength: 1, opacityMultiplier: 1,
    emissiveColor: "#000000", emissiveIntensity: 0, wireframe: false, doubleSided: false,
  });
}

/** 새로운 조립 초안에만 적용한다. 기존 프리셋의 도형이나 저장 장면을 수정하지 않는다. */
export function proceduralDetailPart(
  id: string, name: string, kind: DetailShape, center: Vec3, dimensions: Vec3,
  material: ProceduralDetailMaterial,
): StudioBg3dProceduralStarterPart {
  if (dimensions.some((size) => !Number.isFinite(size) || size < 0.001 || size > 100)
    || center.some((value) => !Number.isFinite(value) || Math.abs(value) > 100)) {
    throw new RangeError("조립 파츠의 미터 치수가 유효하지 않아요.");
  }
  const unit = SHAPE_DIMENSIONS[kind];
  const offset: Vec3 = [center[0], center[1], center[2]];
  const scale: [number, number, number] = [dimensions[0] / unit[0], dimensions[1] / unit[1], dimensions[2] / unit[2]];
  return Object.freeze({
    id, name, kind, offset: Object.freeze(offset),
    scale: Object.freeze(scale), rotation: Object.freeze([0, 0, 0] as const),
    color: MATERIALS[material].color, materialOverride: materialOverride(material),
  });
}

/** 막힌 상자를 창으로 부르지 않고 네 개의 프레임 사이를 실제 빈 개구부로 남긴다. */
export function proceduralOpenFrame(
  id: string, center: Vec3, dimensions: Vec3, rail: number, material: ProceduralDetailMaterial,
): readonly StudioBg3dProceduralStarterPart[] {
  const [width, height, depth] = dimensions;
  if (!Number.isFinite(rail) || rail <= 0 || rail * 2 >= Math.min(width, height)) {
    throw new RangeError("창틀 두께가 개구부 치수를 벗어났어요.");
  }
  return [-1, 1].flatMap((side) => [
    proceduralDetailPart(`${id}-jamb-${side < 0 ? "left" : "right"}`, "세로 창틀", "box",
      [center[0] + side * (width - rail) / 2, center[1], center[2]], [rail, height, depth], material),
    proceduralDetailPart(`${id}-rail-${side < 0 ? "bottom" : "top"}`, "가로 창틀", "box",
      [center[0], center[1] + side * (height - rail) / 2, center[2]], [width - 2 * rail, rail, depth], material),
  ]);
}

/** 상판과 테두리의 두께를 따로 만든다. 베벨 처리나 시각 검수 완료로 표시하지 않는다. */
export function proceduralEdgedSlab(
  id: string, center: Vec3, dimensions: Vec3, edgeWidth: number, material: ProceduralDetailMaterial,
): readonly StudioBg3dProceduralStarterPart[] {
  const [width, height, depth] = dimensions;
  if (!Number.isFinite(edgeWidth) || edgeWidth <= 0 || edgeWidth * 2 >= Math.min(width, depth) || height <= 0.006) {
    throw new RangeError("상판 테두리 치수가 유효하지 않아요.");
  }
  return [
    proceduralDetailPart(`${id}-core`, "상판", "box", center, [width - edgeWidth * 2, height, depth - edgeWidth * 2], material),
    ...[-1, 1].flatMap((side) => [
      proceduralDetailPart(`${id}-edge-${side < 0 ? "front" : "back"}`, "상판 앞뒤 테두리", "box",
        [center[0], center[1] - 0.003, center[2] + side * (depth - edgeWidth) / 2], [width, height - 0.006, edgeWidth], material),
      proceduralDetailPart(`${id}-edge-${side < 0 ? "left" : "right"}`, "상판 좌우 테두리", "box",
        [center[0] + side * (width - edgeWidth) / 2, center[1] - 0.003, center[2]], [edgeWidth, height - 0.006, depth - edgeWidth * 2], material),
    ]),
  ];
}
