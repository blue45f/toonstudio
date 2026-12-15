import type { BgPrimitiveKind } from "../workspace/background-3d-metadata";
import type { StudioBg3dProceduralBudgetUsage } from "./studio-bg3d-procedural-starter-pack";

/** 기존 공용 도형의 실제 삼각형 수다. 시각 품질 점수로 사용하지 않는다. */
export const STUDIO_BG3D_PRIMITIVE_TRIANGLE_COUNTS = Object.freeze({
  box: 12,
  cylinder: 64,
  plane: 2,
  sphere: 720,
  hemisphere: 552,
  cone: 48,
  pyramid: 8,
  triangularPrism: 12,
  hexPrism: 24,
  torus: 576,
  tube: 48,
  ring: 64,
  capsule: 544,
} satisfies Record<BgPrimitiveKind, number>);

export function estimateStudioBg3dProceduralParts(
  parts: readonly { readonly kind: BgPrimitiveKind }[],
): StudioBg3dProceduralBudgetUsage {
  return Object.freeze({
    nodes: parts.length,
    triangles: parts.reduce((total, part) => total + STUDIO_BG3D_PRIMITIVE_TRIANGLE_COUNTS[part.kind], 0),
    // 현재 뷰포트는 파츠마다 표면과 선 오버레이를 그린다.
    drawCalls: parts.length * 2,
    materials: parts.length * 2,
    textures: 0,
  });
}
