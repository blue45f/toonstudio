import { CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { getStudioBg3dProceduralStarterAsset, STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID } from "./studio-bg3d-procedural-starter-pack";
import { resolveStudioBg3dCameraNearClip, resolveStudioBg3dCameraUpVector } from "./studio-bg3d-camera-orientation";
import {
  createDefaultStudioBg3dSceneDocument,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
} from "../contracts/studio-bg3d-scene-document-core";
import { makeGeometry } from "../studio-background-3d-primitives";
import { prepareStudioMarketplaceProceduralScene } from "./studio-marketplace-procedural-scene";

const current = { isCurrent: () => true };
const first = CREATOR_MARKETPLACE_PROCEDURAL_RECIPES[0]!;

describe("승인된 절차형 소재의 독립 장면 준비", () => {
  it.each(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES)("$key: 실제 자산의 모든 도형과 예산을 보존하고 저장·복원한다", (recipe) => {
    const before = createDefaultStudioBg3dSceneDocument();
    const beforeJson = serializeStudioBg3dSceneDocument(before);
    const scene = prepareStudioMarketplaceProceduralScene(recipe.recipeId, current);
    const assets = recipe.placements.map((placement) => getStudioBg3dProceduralStarterAsset(placement.assetId));
    expect(assets.every(Boolean)).toBe(true);
    expect(scene.nodes.length).toBe(assets.reduce((sum, asset) => sum + asset!.budget.nodes, 0));
    expect(new Set(scene.nodes.map((node) => node.id)).size).toBe(scene.nodes.length);
    expect(scene.nodes.every((node) => node.kind === "primitive")).toBe(true);
    expect(scene.attachments).toEqual([]);
    const serialized = serializeStudioBg3dSceneDocument(scene);
    expect(serialized).not.toBeNull();
    expect(parseStudioBg3dSceneDocument(serialized!)).toEqual(scene);
    expect(serializeStudioBg3dSceneDocument(before)).toBe(beforeJson);
    expect(scene).not.toBe(before);

    let actualTriangles = 0;
    for (const node of scene.nodes) {
      if (node.kind !== "primitive") throw new Error("primitive가 아닌 도형이에요.");
      const geometry = makeGeometry(node.primitiveKind);
      actualTriangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
      geometry.dispose();
    }
    const declaredTriangles = assets.reduce((sum, asset) => sum + asset!.budget.triangles, 0);
    expect(actualTriangles).toBeLessThanOrEqual(declaredTriangles);
    expect(declaredTriangles).toBeLessThanOrEqual(scene.budgets.complexity.maxTriangles);
    expect(scene.nodes.length).toBeLessThanOrEqual(scene.budgets.complexity.maxNodes);
    expect(assets.reduce((sum, asset) => sum + asset!.budget.drawCalls, 0)).toBeLessThanOrEqual(scene.budgets.complexity.maxDrawCalls);
    expect(assets.reduce((sum, asset) => sum + asset!.budget.materials, 0)).toBeLessThanOrEqual(scene.budgets.complexity.maxMaterials);
  });

  it.each(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES)("$key: 실제 mesh의 모든 꼭짓점이 좁은 화면과 데스크톱 camera 안에 들어온다", (recipe) => {
    const scene = prepareStudioMarketplaceProceduralScene(recipe.recipeId, current);
    for (const aspect of [0.5, 16 / 9]) {
      const camera = new PerspectiveCamera(scene.camera.fovDegrees, aspect, resolveStudioBg3dCameraNearClip(scene.camera.nearClip), 100_000);
      camera.position.set(...scene.camera.position);
      camera.up.set(...resolveStudioBg3dCameraUpVector(scene.camera));
      camera.lookAt(new Vector3(...scene.camera.target));
      camera.zoom = scene.camera.zoom ?? 1;
      camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
      for (const node of scene.nodes) {
        if (node.kind !== "primitive") throw new Error("primitive가 아닌 도형이에요.");
        const geometry = makeGeometry(node.primitiveKind);
        try {
          const position = geometry.getAttribute("position");
          const matrix = new Matrix4().compose(new Vector3(...node.transform.position),
            new Quaternion().setFromEuler(new Euler(...node.transform.rotation, "XYZ")), new Vector3(...node.transform.scale));
          for (let index = 0; index < position.count; index += 1) {
            const projected = new Vector3().fromBufferAttribute(position, index).applyMatrix4(matrix).project(camera);
            expect(Math.abs(projected.x)).toBeLessThan(1);
            expect(Math.abs(projected.y)).toBeLessThan(1);
            expect(projected.z).toBeGreaterThan(-1);
            expect(projected.z).toBeLessThan(1);
          }
        } finally { geometry.dispose(); }
      }
    }
  });

  it("승강장은 역사 벽 앞쪽에서, 복도는 열린 입구에서 바라보고 다른 공간은 기본 방향을 유지한다", () => {
    const view = (key: string) => prepareStudioMarketplaceProceduralScene(
      CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.find((recipe) => recipe.key === key)!.recipeId, current,
    ).camera;
    const platform = view("space/subway-platform");
    expect(platform.position[2]).toBeLessThan(platform.target[2]);
    expect(platform.position[1]).toBeGreaterThan(platform.target[1]);
    const corridor = view("space/scifi-corridor");
    expect(corridor.position[2]).toBeGreaterThan(corridor.target[2]);
    expect(corridor.position[0]).toBeCloseTo(corridor.target[0]);
    expect(corridor.position[1]).toBeCloseTo(corridor.target[1]);
    const regular = view("space/studio-apartment");
    expect(regular.position.every((coordinate, axis) => coordinate > regular.target[axis]!)).toBe(true);
  });

  it("조합은 승인된 인물과 공간 두 자산만 사용한다", () => {
    const recipe = CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.find((entry) => entry.category === "scene")!;
    expect(recipe.placements.map((entry) => entry.assetId)).toEqual([
      "ts3d-scene-studio-apartment-v1", "ts3d-character-seated-reader-v1",
    ]);
    const scene = prepareStudioMarketplaceProceduralScene(recipe.recipeId, current);
    expect(scene.nodes.some((node) => node.name.includes("독서") || node.name.includes("읽는"))).toBe(true);
    expect(scene.nodes.some((node) => node.name.includes("아파트"))).toBe(true);
  });

  it("알 수 없는 ID·초과 용량·유효하지 않은 예산을 거절한다", () => {
    expect(() => prepareStudioMarketplaceProceduralScene("market-procedural/unknown", current)).toThrow(/승인되지/);
    const defaults = createDefaultStudioBg3dSceneDocument().budgets.complexity;
    for (const field of ["maxNodes", "maxTriangles", "maxDrawCalls", "maxMaterials"] as const) {
      for (const value of [0, -1, NaN, 0.5]) {
        expect(() => prepareStudioMarketplaceProceduralScene(first.recipeId, {
          ...current, limits: { ...defaults, [field]: value },
        })).toThrow(/안전하게/);
      }
    }
  });

  it("취소·계정 변경을 준비 전과 준비 중에 확인하며 기존 문서를 수정하지 않는다", () => {
    const signal = AbortSignal.abort();
    expect(() => prepareStudioMarketplaceProceduralScene(first.recipeId, { ...current, signal })).toThrow();
    expect(() => prepareStudioMarketplaceProceduralScene(first.recipeId, { isCurrent: () => false })).toThrow(/취소/);
    const changesDuringPreparation = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false);
    expect(() => prepareStudioMarketplaceProceduralScene(first.recipeId, { isCurrent: changesDuringPreparation })).toThrow(/취소/);
  });

  it("STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID와 공식 3D 4종 블루프린트가 정확한 형상과 카메라 프레이밍으로 독립 장면을 준비한다", () => {
    const cases = [
      { ref: STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID, expectedPart: "바닥" },
      { ref: `studio-bg3d-preset:${STUDIO_BG3D_PROCEDURAL_STARTER_PACK_ID}`, expectedPart: "바닥" },
      { ref: "knight-longsword-model", expectedPart: "롱소드 검신" },
      { ref: "smart-device-bundle", expectedPart: "스마트폰 본체" },
      { ref: "antique-tea-table-and-cup", expectedPart: "로얄 찻잔" },
      { ref: "procedural-joseon-hanok", expectedPart: "대청마루" },
    ] as const;

    for (const item of cases) {
      const scene = prepareStudioMarketplaceProceduralScene(item.ref, current);
      expect(scene.nodes.length).toBeGreaterThan(0);
      expect(scene.nodes.some((node) => node.name.includes(item.expectedPart))).toBe(true);
      expect(new Set(scene.nodes.map((node) => node.id)).size).toBe(scene.nodes.length);
      const serialized = serializeStudioBg3dSceneDocument(scene);
      expect(serialized).not.toBeNull();
      expect(parseStudioBg3dSceneDocument(serialized!)).toEqual(scene);

      for (const aspect of [0.5, 16 / 9]) {
        const camera = new PerspectiveCamera(
          scene.camera.fovDegrees,
          aspect,
          resolveStudioBg3dCameraNearClip(scene.camera.nearClip),
          100_000,
        );
        camera.position.set(...scene.camera.position);
        camera.up.set(...resolveStudioBg3dCameraUpVector(scene.camera));
        camera.lookAt(new Vector3(...scene.camera.target));
        camera.zoom = scene.camera.zoom ?? 1;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        for (const node of scene.nodes) {
          if (node.kind !== "primitive") throw new Error("primitive가 아닌 도형이에요.");
          const geometry = makeGeometry(node.primitiveKind);
          try {
            const position = geometry.getAttribute("position");
            const matrix = new Matrix4().compose(
              new Vector3(...node.transform.position),
              new Quaternion().setFromEuler(new Euler(...node.transform.rotation, "XYZ")),
              new Vector3(...node.transform.scale),
            );
            for (let index = 0; index < position.count; index += 1) {
              const projected = new Vector3().fromBufferAttribute(position, index).applyMatrix4(matrix).project(camera);
              expect(Math.abs(projected.x)).toBeLessThan(1);
              expect(Math.abs(projected.y)).toBeLessThan(1);
              expect(projected.z).toBeGreaterThan(-1);
              expect(projected.z).toBeLessThan(1);
            }
          } finally {
            geometry.dispose();
          }
        }
      }
    }
  });
});
