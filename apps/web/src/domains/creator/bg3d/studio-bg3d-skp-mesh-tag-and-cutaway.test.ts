import { parseSkp } from "openskp";
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";

import { applyStudioBg3dSkpSourceCamera } from "./studio-bg3d-skp-camera-restore-command";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { extractStudioBg3dSkpSceneManifest } from "./studio-bg3d-skp-scene-manifest";
import { studioBg3dSkpGeometryTransform } from "./studio-bg3d-skp-scene-source";
import { createStudioBg3dSkpSceneSourceVffBytes } from "./studio-bg3d-skp-scene-source.test-fixture";
import { inspectStudioBg3dSkpSourceSelection } from "./studio-bg3d-skp-source-read-command";
import {
  filterStudioBg3dSkpPrimitivesByTags,
  mergeStudioBg3dSkpPrimitivesByMaterial,
  type StudioBg3dSkpPrimitive,
} from "./studio-bg3d-skp-mesh-merge";
import { createBg3dWallCutawayRuntime } from "./studio-bg3d-wall-cutaway-runtime";

import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";

function makeTriPrimitive(materialIndex: number, skpTag?: string): StudioBg3dSkpPrimitive {
  return {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    materialIndex,
    geomName: `${skpTag ?? "none"}_${materialIndex}`,
    ...(skpTag ? { skpTag } : {}),
  };
}

describe("ABLER/Snaptoon SKP 태그 버킷 · 원근 카메라 · 무명 벽면 컷어웨이", () => {
  it("같은 재질이라도 서로 다른 SketchUp 태그는 별도 드로 콜로 유지하고 숨김 태그 필터를 지원한다", () => {
    const merged = mergeStudioBg3dSkpPrimitivesByMaterial([
      makeTriPrimitive(0, "지붕"),
      makeTriPrimitive(0, "지붕"),
      makeTriPrimitive(0, "외벽"),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.map((m) => m.skpTag)).toEqual(["지붕", "외벽"]);
    expect(merged[0]!.geomName).toBe("merged_tag_지붕_mat_0");

    const visibleOnly = filterStudioBg3dSkpPrimitivesByTags(merged, ["지붕"]);
    expect(visibleOnly).toHaveLength(1);
    expect(visibleOnly[0]!.skpTag).toBe("외벽");
  });

  it("원근 장면 카메라도 명시적 추정 동의(allowPerspectiveVerticalFovEstimate) 시 원근 투영과 FOV를 적용한다", () => {
    const bytes = new Uint8Array(createStudioBg3dSkpSceneSourceVffBytes());
    const manifest = extractStudioBg3dSkpSceneManifest(parseSkp(bytes.buffer));
    if (!manifest.ok) throw new Error(manifest.detail);
    const source = {
      version: 1 as const,
      status: "available" as const,
      manifest: manifest.value,
      reason: null,
      geometryTransform: studioBg3dSkpGeometryTransform(),
    };
    const perspPage = source.manifest.pages.items.find((p) => !p.parallel);
    expect(perspPage).toBeDefined();

    const root = new Group();
    root.userData.toonstudioSkpSceneSource = source;
    let camera: StudioBg3dCameraSettings = { position: [5, 5, 5], target: [0, 0, 0], fovDegrees: 50, nearClip: 0.1 };
    const model = { id: "inst", modelId: "m1", position: [0, 0, 0] as const, rotation: [0, 0, 0] as const, scale: [1, 1, 1] as const };
    const host = {
      open: true,
      modelRenderer: { isWebGLRenderer: true },
      addGeneratedParts: vi.fn(() => false as const),
      selectedIdsRef: { current: new Set([model.id]) },
      selectedIds: new Set([model.id]),
      physicsRuntimeSourceRef: { current: { primitives: [], customModels: [model] } },
      modelRootCacheRef: {
        current: new Map([[studioBg3dModelCacheKey(model.modelId, "webgl"), { root, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"), record: { id: model.modelId } }]]),
      },
      viewportApiRef: { current: { readView: () => camera } },
      cameraLensInteractionLocked: () => false,
      updateCameraLens: (patch: (c: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => {
        camera = { ...camera, ...patch(camera) };
        return true;
      },
    };
    const scopeKey = inspectStudioBg3dSkpSourceSelection(host).scopeKey!;

    expect(applyStudioBg3dSkpSourceCamera(host, { scopeKey, pageKey: perspPage!.key }).ok).toBe(false);
    const applied = applyStudioBg3dSkpSourceCamera(host, {
      scopeKey,
      pageKey: perspPage!.key,
      allowPerspectiveVerticalFovEstimate: true,
    });
    expect(applied).toMatchObject({ ok: true, pageName: perspPage!.name });
    expect(camera.projection).toBe("perspective");
    expect(camera.fovDegrees).toBeCloseTo(perspPage!.fov, 4);
  });

  it("BG_Wall_* 이름이 없는 일반 GLB/SKP 외벽·천장도 경계 상자 기하로 자동 컷어웨이한다", () => {
    const southWall = {
      name: "SkpMesh_004",
      visible: true,
      castShadow: true,
      receiveShadow: true,
      isMesh: true,
      material: { colorWrite: true, depthWrite: true },
      userData: { boundingBox: { min: [-3, 0, 2.8] as const, max: [3, 3, 3.0] as const } },
    };
    const ceilingPanel = {
      name: "SkpMesh_009",
      visible: true,
      castShadow: true,
      receiveShadow: true,
      isMesh: true,
      material: { colorWrite: true, depthWrite: true },
      userData: { boundingBox: { min: [-3, 2.9, -3] as const, max: [3, 3.0, 3] as const } },
    };
    const tableProp = {
      name: "SkpMesh_Chair",
      visible: true,
      castShadow: true,
      receiveShadow: true,
      isMesh: true,
      material: { colorWrite: true, depthWrite: true },
      userData: { boundingBox: { min: [-0.4, 0, -0.4] as const, max: [0.4, 0.8, 0.4] as const } },
    };
    const root = { name: "ImportedRoom", visible: true, children: [southWall, ceilingPanel, tableProp] };
    const runtime = createBg3dWallCutawayRuntime(root);
    const result = runtime.update(
      { position: [0, 4.5, 6], target: [0, 1, 0] },
      { center: [0, 1.5, 0], size: [6, 3, 6] },
    );

    expect(result.matchedRoles).toContain("south");
    expect(result.matchedRoles).toContain("ceiling");
    expect(southWall.material.colorWrite).toBe(false);
    expect(ceilingPanel.material.colorWrite).toBe(false);
    expect(tableProp.material.colorWrite).toBe(true);
    runtime.restoreAll();
    expect(southWall.material.colorWrite).toBe(true);
  });
});
