import {
  findCreatorMarketplaceOfficial3dRecipeByRef,
  type CreatorMarketplaceOfficial3dRecipe,
} from "@toonstudio/contracts/creator-marketplace-official-3d-recipes";
import { findCreatorMarketplaceProceduralRecipe } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { Box3, Euler, Matrix4, Quaternion, Vector3, type BufferGeometry } from "three";

import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import {
  estimateStudioBg3dProceduralParts,
  planStudioBg3dProceduralStarterInsertion,
  STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID,
  type StudioBg3dProceduralBudgetUsage,
} from "./studio-bg3d-procedural-starter-pack";
import { findStudioMarketplaceOfficial3dBlueprint } from "./studio-marketplace-official-3d-blueprints";
import {
  createDefaultStudioBg3dSceneDocument,
  normalizeStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
} from "../contracts/studio-bg3d-scene-document-core";
import { makeGeometry } from "../studio-background-3d-primitives";

import type {
  StudioBg3dComplexityBudget,
  StudioBg3dMarketplaceProvenance,
  StudioBg3dPrimitiveNode,
  StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document-types";

type SceneLimits = Pick<StudioBg3dComplexityBudget, "maxNodes" | "maxTriangles" | "maxDrawCalls" | "maxMaterials">;

function readPrimitiveBounds(nodes: readonly StudioBg3dPrimitiveNode[]): Box3 {
  const geometries = new Map<StudioBg3dPrimitiveNode["primitiveKind"], BufferGeometry>();
  const bounds = new Box3();
  try {
    for (const node of nodes) {
      let geometry = geometries.get(node.primitiveKind);
      if (!geometry) {
        geometry = makeGeometry(node.primitiveKind);
        geometry.computeBoundingBox();
        geometries.set(node.primitiveKind, geometry);
      }
      if (!geometry.boundingBox) throw new Error("도형의 경계를 확인하지 못했어요.");
      const transform = new Matrix4().compose(new Vector3(...node.transform.position),
        new Quaternion().setFromEuler(new Euler(...node.transform.rotation, "XYZ")), new Vector3(...node.transform.scale));
      bounds.union(geometry.boundingBox.clone().applyMatrix4(transform));
    }
    return bounds;
  } finally {
    for (const geometry of geometries.values()) geometry.dispose();
  }
}

export interface StudioMarketplaceProceduralSceneScope {
  readonly isCurrent: () => boolean;
  readonly signal?: AbortSignal;
  /** 기기가 더 작은 예산을 제시할 수 있지만 문서 기본 상한을 늘릴 수는 없다. */
  readonly limits?: SceneLimits;
  /** 마켓 3D 프리셋·오피셜 3D 출처와 라이선스 정본을 장면 문서에 함께 보존한다. */
  readonly provenance?: StudioBg3dMarketplaceProvenance;
}

function assertCurrent(scope: StudioMarketplaceProceduralSceneScope): void {
  scope.signal?.throwIfAborted();
  if (!scope.isCurrent()) throw new DOMException("마켓 장면 준비를 취소했어요.", "AbortError");
}

function assertWithinLimits(usage: StudioBg3dProceduralBudgetUsage, limits: SceneLimits): void {
  const validLimits = Object.values(limits).every((limit) => Number.isSafeInteger(limit) && limit >= 0);
  if (!validLimits) throw new Error("마켓 장면을 안전하게 준비할 수 없어요. invalid-budget");
  if (usage.nodes > limits.maxNodes) throw new Error("마켓 장면을 안전하게 준비할 수 없어요. node-budget-exceeded");
  if (usage.triangles > limits.maxTriangles) throw new Error("마켓 장면을 안전하게 준비할 수 없어요. triangle-budget-exceeded");
  if (usage.drawCalls > limits.maxDrawCalls) throw new Error("마켓 장면을 안전하게 준비할 수 없어요. draw-call-budget-exceeded");
  if (usage.materials > limits.maxMaterials) throw new Error("마켓 장면을 안전하게 준비할 수 없어요. material-budget-exceeded");
}

const DEFAULT_PROCEDURAL_STARTER_STAGE_RECIPE = Object.freeze({
  name: "절차형 3D 구도용 스튜디오 룸",
  placements: Object.freeze([
    Object.freeze({
      assetId: "ts3d-scene-studio-apartment-v1",
      origin: Object.freeze([0, 0, 0]) as readonly [number, number, number],
      yawRadians: 0,
    }),
  ]),
  cameraPosition: Object.freeze([7, 5, 9]) as readonly [number, number, number],
});

/** 현재 편집 문서·저장소를 받지 않고, 승인된 자산으로 독립 장면 하나만 준비한다. */
export function prepareStudioMarketplaceProceduralScene(
  runtimeRef: string,
  scope: StudioMarketplaceProceduralSceneScope,
): StudioBg3dSceneDocument {
  assertCurrent(scope);
  const normalizedRef = runtimeRef.replace(/^studio-bg3d-preset:/u, "");
  const officialBlueprint = findStudioMarketplaceOfficial3dBlueprint(normalizedRef);
  const recipe: Pick<CreatorMarketplaceOfficial3dRecipe, "name" | "placements"> & { key?: string; cameraPosition?: readonly [number, number, number] } | null =
    officialBlueprint
      ? null
      : normalizedRef === STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID
        ? DEFAULT_PROCEDURAL_STARTER_STAGE_RECIPE
        : findCreatorMarketplaceProceduralRecipe(runtimeRef) ?? findCreatorMarketplaceOfficial3dRecipeByRef(runtimeRef);
  if (!officialBlueprint && !recipe) throw new Error("승인되지 않은 마켓 절차형 소재예요.");
  const base = createDefaultStudioBg3dSceneDocument();
  const limits: SceneLimits = {
    maxNodes: Math.min(base.budgets.complexity.maxNodes, scope.limits?.maxNodes ?? Infinity),
    maxTriangles: Math.min(base.budgets.complexity.maxTriangles, scope.limits?.maxTriangles ?? Infinity),
    maxDrawCalls: Math.min(base.budgets.complexity.maxDrawCalls, scope.limits?.maxDrawCalls ?? Infinity),
    maxMaterials: Math.min(base.budgets.complexity.maxMaterials, scope.limits?.maxMaterials ?? Infinity),
  };
  const nodes: StudioBg3dPrimitiveNode[] = [];
  if (officialBlueprint) {
    assertCurrent(scope);
    const budget = estimateStudioBg3dProceduralParts(officialBlueprint.parts);
    assertWithinLimits(budget, limits);
    for (const part of officialBlueprint.parts) {
      assertCurrent(scope);
      nodes.push({
        id: `market-official-3d.${part.id}`,
        name: `${officialBlueprint.name} · ${part.name}`,
        kind: "primitive",
        primitiveKind: part.kind,
        color: part.color,
        transform: {
          position: [...part.position],
          rotation: [...part.rotation],
          scale: [...part.scale],
        },
        visible: true,
        locked: false,
        castsShadow: true,
        receivesShadow: true,
      });
    }
  } else if (recipe) {
    let usage: StudioBg3dProceduralBudgetUsage = { nodes: 0, triangles: 0, drawCalls: 0, materials: 0, textures: 0 };
    for (const [index, placement] of recipe.placements.entries()) {
      assertCurrent(scope);
      const plan = planStudioBg3dProceduralStarterInsertion({
        assetId: placement.assetId,
        occupiedNodeIds: nodes.map((node) => node.id),
        currentUsage: usage,
        limits,
        instanceId: `market-procedural-${index}`,
        origin: placement.origin,
        yawRadians: placement.yawRadians,
      });
      if (!plan.ok) throw new Error(`마켓 장면을 안전하게 준비할 수 없어요. ${plan.reason}`);
      usage = plan.nextUsage;
      nodes.push(...plan.primitives.map((primitive): StudioBg3dPrimitiveNode => ({
        id: primitive.id,
        name: primitive.name ?? recipe.name,
        kind: "primitive",
        primitiveKind: primitive.kind,
        color: primitive.color,
        transform: { position: primitive.position, rotation: primitive.rotation, scale: primitive.scale },
        visible: true, locked: false, castsShadow: true, receivesShadow: true,
      })));
    }
  }
  const bounds = readPrimitiveBounds(nodes);
  // 승강장은 역사 벽 반대편에서, 복도는 열린 입구에서 바라본다.
  // 승인된 두 레시피의 시작 방향만 다르게 하고 거리·중심은 실제 경계로 맞춘다.
  const cameraSource = officialBlueprint?.cameraPosition ?? recipe?.cameraPosition;
  const position: [number, number, number] = cameraSource
    ? [cameraSource[0], cameraSource[1], cameraSource[2]]
    : recipe?.key === "space/subway-platform"
      ? [-8, 8, -15]
      : recipe?.key === "space/scifi-corridor" ? [0, 1, 9] : [7, 5, 9];
  const camera = fitStudioBg3dCameraToBounds({
    camera: { ...base.camera, projection: "perspective", position, target: [0, 1, 0] },
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    // 세로로 좁은 뷰포트에서도 전체 도형이 들어오도록 여유를 둔다.
    viewportAspect: 0.5,
    padding: 1.15,
  });
  if (!camera) throw new Error("마켓 장면을 화면 안에 맞추지 못했어요.");
  const scene = normalizeStudioBg3dSceneDocument({
    ...base,
    camera,
    attachments: [],
    nodes,
    ...(scope.provenance ? { marketplaceProvenance: scope.provenance } : {}),
  });
  if (scene.nodes.length !== nodes.length || scene.nodes.length === 0 || !serializeStudioBg3dSceneDocument(scene)) {
    throw new Error("마켓 장면의 모든 도형을 보존하지 못했어요.");
  }
  assertCurrent(scope);
  return scene;
}
