/**
 * 단면 절단 평면(Section Plane)과 가림 벽 자동 투명화(Wall Cutaway)의 통합 조율 브리지.
 * `studio-bg3d-section-plane-caps.ts`의 `clipMeshBySectionPlane`과
 * 실제 입력 메시가 있을 때만 기하 통계를 만든다. 뷰포트는 정본 section runtime을 사용한다.
 */

import {
  computeStudioBg3dSectionPlane,
  type StudioBg3dSectionPlaneState,
} from "./studio-bg3d-section-plane";
import {
  clipMeshBySectionPlane,
  coordinateSectionPlanesWithCutaway,
  type Bg3dSectionPlane,
  type CombinedCutawayAndSectionState,
  type SectionableSolidMesh,
} from "./studio-bg3d-section-plane-caps";
import {
  type Bg3dWallCutawayConfig,
  type Bg3dWallCutawayEvaluation,
} from "./studio-bg3d-wall-cutaway-runtime";

export interface StudioBg3dSectionCapSummary {
  readonly enabled: boolean;
  readonly cutawayEnabled: boolean;
  readonly activeSectionPlaneCount: number;
  readonly cutawayHiddenWallCount: number;
  readonly effectiveRenderStrategy: CombinedCutawayAndSectionState["effectiveRenderStrategy"];
  readonly capLoopCount: number;
  readonly capTriangleCount: number;
  readonly capAreaM2: number;
}

/**
 * 활성 단면 평면(Section Plane)과 가림 벽 자동 투명화(Wall Cutaway)를
 * 실제 평가 결과와 입력 메시에서만 조율한다. 참조 상자로 장면의 채움을 대신하지 않는다.
 */
export function evaluateStudioBg3dSectionCapCoordination(
  sectionPlane: StudioBg3dSectionPlaneState,
  cutawayConfig: Bg3dWallCutawayConfig,
  options: {
    readonly cutawayEvaluation?: Bg3dWallCutawayEvaluation | null;
    readonly mesh?: SectionableSolidMesh;
  } = {},
): {
  readonly summary: StudioBg3dSectionCapSummary;
  readonly capPositions: Float32Array | null;
  readonly capNormals: Float32Array | null;
  readonly capIndices: Uint32Array | null;
} {
  const equation = computeStudioBg3dSectionPlane(sectionPlane);
  const effectiveCutawayEvaluation = options.cutawayEvaluation ?? null;

  const sectionSpecs: Bg3dSectionPlane[] = equation
    ? [
        {
          id: `section-${sectionPlane.axis}`,
          labelKo: `${sectionPlane.axis.toUpperCase()}축 단면`,
          enabled: true,
          originWorldM: [
            sectionPlane.axis === "x" ? sectionPlane.offset : 0,
            sectionPlane.axis === "y" ? sectionPlane.offset : 0,
            sectionPlane.axis === "z" ? sectionPlane.offset : 0,
          ],
          keepNormalWorld: [equation.normal[0], equation.normal[1], equation.normal[2]],
          capStyle: "architectural-hatch",
          capColorToken: "var(--color-warn)",
          hatchSpacingM: 0.25,
          hatchAngleDeg: 45,
        },
      ]
    : [];

  const coordinated = coordinateSectionPlanesWithCutaway(sectionSpecs, effectiveCutawayEvaluation);

  if (!equation || coordinated.activeSectionPlanes.length === 0 || !options.mesh) {
    return {
      summary: {
        enabled: Boolean(equation),
        cutawayEnabled: cutawayConfig.enabled,
        activeSectionPlaneCount: coordinated.activeSectionPlanes.length,
        cutawayHiddenWallCount: coordinated.shadowPreservingWallRoles.length,
        effectiveRenderStrategy: coordinated.effectiveRenderStrategy,
        capLoopCount: 0,
        capTriangleCount: 0,
        capAreaM2: 0,
      },
      capPositions: null,
      capNormals: null,
      capIndices: null,
    };
  }

  const primaryPlane = coordinated.activeSectionPlanes[0];
  if (!primaryPlane) throw new Error("단면 평면을 확인하지 못했어요.");
  const clipped = clipMeshBySectionPlane(options.mesh, primaryPlane);

  return {
    summary: {
      enabled: true,
      cutawayEnabled: cutawayConfig.enabled,
      activeSectionPlaneCount: coordinated.activeSectionPlanes.length,
      cutawayHiddenWallCount: coordinated.shadowPreservingWallRoles.length,
      effectiveRenderStrategy: coordinated.effectiveRenderStrategy,
      capLoopCount: clipped.capContourLoops.length,
      capTriangleCount: clipped.capTriangleCount,
      capAreaM2: clipped.capAreaM2,
    },
    capPositions: clipped.capPositions.length > 0 ? clipped.capPositions : null,
    capNormals: clipped.capNormals.length > 0 ? clipped.capNormals : null,
    capIndices: clipped.capIndices.length > 0 ? clipped.capIndices : null,
  };
}
