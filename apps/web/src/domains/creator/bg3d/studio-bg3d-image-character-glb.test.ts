import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { imageCharacterFixture } from "./studio-bg3d-image-character.test-fixture";
import { buildStudioBg3dSceneGlbGraph } from "./studio-bg3d-scene-glb-graph";
import { readStudioBg3dImageCharacterSource, studioBg3dImageCharacterFoot } from "./studio-bg3d-image-character-source";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document-types";

async function documentFor(bytes: Uint8Array<ArrayBuffer>, mode: "camera" | undefined, scale: [number, number, number] = [1, 1, 1]) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const attachment: StudioBg3dModelAttachment = { id: "image-attachment", name: "캐릭터.glb", mime: "model/gltf-binary", byteSize: bytes.length,
    hash: `sha256:${Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("")}`, source: "upload", metricPolicy: "authored-metres",
    rights: { status: "owned", commercialUse: true, attributionRequired: false } };
  const model = { ...createBgCustomModelInstance("stored-image", 0, scale), ...(mode ? { billboard: mode } : {}), id: "image-node" };
  const adapted = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: [model], attachmentByStorageModelId: new Map([[model.modelId, attachment]]) });
  return { ...adapted.document, camera: { ...adapted.document.camera, position: [4, 3, 8] as const, target: [0, 0.8, 0] as const } };
}

describe("이미지와 카메라 방향의 실제 장면 GLB 그래프", () => {
  it("원본 캐시를 건드리지 않고 투명도·UV·발 위치·저장 카메라 방향을 독립 그래프에 보존한다", async () => {
    const f = await imageCharacterFixture(), document = await documentFor(f.asset.bytes, "camera"), original = readStudioBg3dImageCharacterSource(f.root);
    if (!original) throw new Error("이미지 원본 없음");
    const matrix = f.root.matrix.clone(), geometry = original.mesh.geometry, sourceMaterial = original.mesh.material, textureVersion = f.texture.source.version, disposedTexture = vi.spyOn(f.texture, "dispose");
    const graph = await buildStudioBg3dSceneGlbGraph({ document, modelRoots: new Map([["image-attachment", { root: f.root, sourceBytes: f.asset.bytes, animations: [] }]]) });
    try {
      if (!graph.ok) throw new Error(`${graph.code}: ${graph.reason}`);
      const output = readStudioBg3dImageCharacterSource(graph.scene); if (!output) throw new Error("출력 이미지 판 메타데이터 없음");
      expect(output.metadata.facing).toBe("fixed"); expect(output.mesh.geometry).not.toBe(geometry);
      expect(output.mesh.material).toMatchObject({ transparent: true, opacity: 1, alphaTest: 0, depthWrite: false, side: THREE.DoubleSide });
      graph.scene.updateMatrixWorld(true);
      const camera = new THREE.PerspectiveCamera(); camera.position.fromArray(document.camera.position); camera.lookAt(...document.camera.target); camera.updateMatrixWorld(true);
      const normal = new THREE.Vector3(0, 0, 1).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(output.mesh.matrixWorld));
      expect(normal.dot(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2))).toBeCloseTo(1, 6);
      expect(studioBg3dImageCharacterFoot(graph.scene).distanceTo(new THREE.Vector3())).toBeLessThan(1e-6);
      expect(f.root.matrix.equals(matrix)).toBe(true); expect(original.mesh.geometry).toBe(geometry); expect(f.texture.source.version).toBe(textureVersion);
      graph.dispose(); expect(disposedTexture).not.toHaveBeenCalled(); expect(original.mesh.material).toBe(sourceMaterial);
    } finally { if (graph.ok) graph.dispose(); f.dispose(); }
  });
  it("GLB의 TRS로 보존할 수 없는 비균일 부모 보정은 조용히 왜곡하지 않고 실패하며 고정 방향은 지원한다", async () => {
    const f = await imageCharacterFixture();
    try {
      const input = { modelRoots: new Map([["image-attachment", { root: f.root, sourceBytes: f.asset.bytes, animations: [] }]]) };
      const failed = await buildStudioBg3dSceneGlbGraph({ ...input, document: await documentFor(f.asset.bytes, "camera", [2, 1, 1]) });
      expect(failed).toMatchObject({ ok: false, code: "unsupported-feature", reason: "billboard-nonuniform-parent-shear" });
      const fixed = await buildStudioBg3dSceneGlbGraph({ ...input, document: await documentFor(f.asset.bytes, undefined, [2, 1, 1]) });
      expect(fixed.ok).toBe(true); if (fixed.ok) fixed.dispose();
    } finally { f.dispose(); }
  });
});
