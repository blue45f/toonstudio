import { readFile } from "node:fs/promises";
import { join } from "node:path";

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it, vi } from "vitest";

import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";
import { STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-custom-part-material";
import { cloneStudioVrmPropAssetRoot, disposeStudioVrmPropAssetRoot } from "./studio-vrm-prop-asset-runtime";
import { propDefById } from "./studio-vrm-props";
import { applyStudioVrmPropTint } from "./studio-vrm-prop-material";
import { batchStudioVrmPropSurfaces, canBatchStudioVrmProp } from "./studio-vrm-prop-surface-batching";

it("장면의 착용 검사나 부품별 변형에 필요한 원본 메시를 교체하지 않는다", () => {
  expect(canBatchStudioVrmProp({ propId: "book", bone: "leftHand" }, true)).toBe(true);
  expect(canBatchStudioVrmProp({ propId: "mug", bone: "rightHand" }, true)).toBe(true);
  expect(canBatchStudioVrmProp({ propId: "glasses", bone: "head" }, true)).toBe(false);
  expect(canBatchStudioVrmProp({ propId: "glasses", bone: "head" }, false)).toBe(true);
  expect(canBatchStudioVrmProp({ propId: "backpack", bone: "chest" }, false)).toBe(false);
  expect(canBatchStudioVrmProp({ propId: "petalHairClip", bone: "head" }, false)).toBe(false);
});

function propParts() {
  const root = new THREE.Group();
  const parent = new THREE.Group();
  parent.position.set(2, -1, 4);
  parent.rotation.x = Math.PI / 2;
  parent.scale.set(1, 2, 1);
  root.add(parent);
  const geometry = new THREE.BoxGeometry();
  geometry.clearGroups();
  const material = new THREE.MeshStandardMaterial();
  material.userData.toonspectrum_tintable = true;
  const first = new THREE.Mesh(geometry, material);
  const second = new THREE.Mesh(geometry, material);
  // 두 부품이 맞닿은 모서리도 외곽선 법선은 부품별로 유지해야 한다.
  first.position.x = -0.5;
  first.rotation.z = Math.PI / 2;
  second.position.set(1, 0.5, 0.5);
  second.scale.setScalar(2);
  parent.add(new THREE.Group(), first, new THREE.Group(), second, new THREE.Group());
  return { root, parent, geometry, material, first, second };
}

function surfaces(root: THREE.Object3D, outline = false) {
  const meshes: THREE.Mesh[] = [];
  root.updateWorldMatrix(true, true);
  root.traverseVisible(node => {
    if (node instanceof THREE.Mesh && (node.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true) === outline) {
      meshes.push(node);
    }
  });
  return meshes;
}

// 인덱스 재배치와 메시 순서에 관계없이 월드 좌표·법선·UV와 각 삼각형의 정점 순서를 비교한다.
function triangles(meshes: THREE.Mesh[]) {
  return meshes.flatMap(({ geometry, matrixWorld }) => {
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrixWorld);
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const uv = geometry.getAttribute("uv");
    const count = geometry.index?.count ?? position.count;
    expect(count % 3).toBe(0);
    return Array.from({ length: count / 3 }, (_, triangle) => [0, 1, 2].flatMap(corner => {
      const offset = triangle * 3 + corner;
      const index = geometry.index?.getX(offset) ?? offset;
      const point = new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(matrixWorld);
      const direction = new THREE.Vector3().fromBufferAttribute(normal, index).applyNormalMatrix(normalMatrix);
      return [...point.toArray(), ...direction.toArray(), uv.getX(index), uv.getY(index)];
    }).map(value => Math.round(value * 100000)).join(","));
  }).sort();
}

describe("장착 소품의 정적 메시 결합", () => {
  it.each([
    { propId: "book", count: 22, expected: 5 },
    { propId: "mug", count: 9, expected: 6 },
    { propId: "glasses", count: 17, expected: 7 },
  ])("$propId 실제 파일에 색을 다시 입혀도 원본과 접촉 검사 복제본은 그대로다", async ({ propId, count, expected }) => {
    const source = propDefById(propId)?.geometrySource;
    if (source?.kind !== "gltf") throw new Error("원본 소품이 없습니다.");
    const bytes = await readFile(join(import.meta.dirname, "../../../../public", source.url));
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
    const rendered = await cloneStudioVrmPropAssetRoot(scene);
    const contact = await cloneStudioVrmPropAssetRoot(scene);
    const before = surfaces(rendered);
    const collision = surfaces(contact);
    expect(before).toHaveLength(count);
    const originals = before.map(mesh => [mesh.geometry, mesh.material] as const);
    const elements = (root: THREE.Object3D) => surfaces(root).reduce((sum, { geometry }) =>
      sum + (geometry.index?.count ?? geometry.getAttribute("position").count), 0);
    const originalCount = elements(scene);
    for (const tint of ["#ce6387", "#2a537c"]) {
      const releaseTint = applyStudioVrmPropTint(rendered, propId, tint);
      const releaseToon = harmonizeStudioVrmPropObject(rendered, null, { propId });
      const releaseBatch = batchStudioVrmPropSurfaces(rendered);
      try {
        const meshes = surfaces(rendered);
        expect(meshes).toHaveLength(expected);
        expect(elements(rendered)).toBe(originalCount);
        expect(meshes.some(({ material }) => !Array.isArray(material) && "color" in material
          && material.color instanceof THREE.Color && material.color.getHexString() === tint.slice(1))).toBe(true);
        for (const model of [scene, contact]) {
          const current = surfaces(model);
          expect(current).toHaveLength(count);
          current.forEach((mesh, index) => {
            expect(mesh.geometry).toBe(originals[index][0]);
            expect(mesh.material).toBe(originals[index][1]);
            if (model === contact) expect(mesh).toBe(collision[index]);
          });
        }
      } finally {
        releaseBatch();
        releaseToon();
        releaseTint();
      }
      expect(surfaces(rendered, true)).toHaveLength(0);
      expect(surfaces(rendered)).toHaveLength(count);
      surfaces(rendered).forEach((mesh, index) => {
        expect(mesh).toBe(before[index]);
        expect(mesh.geometry).toBe(originals[index][0]);
        expect(mesh.material).toBe(originals[index][1]);
      });
    }
    disposeStudioVrmPropAssetRoot(scene);
  });

  it.each([true, false])("색조·형상과 형제 순서를 보존하고 결합한 지오메트리만 한 번 해제한다 (외곽선 %s)", includeOutlines => {
    const { root, parent, geometry, material, first, second } = propParts();
    if (!includeOutlines) {
      geometry.rotateY(Math.PI / 4);
      first.scale.set(1, 2, 3);
    }
    const order = [...parent.children];
    const otherAttachment = root.clone();
    const restoreTint = applyStudioVrmPropTint(root, "petalHairClip", "#c25783");
    const restoreMaterial = harmonizeStudioVrmPropObject(root, null, { includeOutlines });
    const bodyMaterial = first.material;
    const bodies = surfaces(root);
    const outlines = surfaces(root, true);
    expect(bodies).toHaveLength(2);
    expect(outlines).toHaveLength(includeOutlines ? 2 : 0);
    const bodyTriangles = triangles(bodies);
    const outlineTriangles = triangles(outlines);
    expect(bodyTriangles).toHaveLength(24);
    const sources = new Set([...bodies, ...outlines].flatMap(mesh => [mesh.geometry, ...[mesh.material].flat()]));
    const originalDisposals = [...sources, material].map(resource => vi.spyOn(resource, "dispose"));

    const restore = batchStudioVrmPropSurfaces(root);
    const merged = surfaces(root);
    const lines = surfaces(root, true);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.material).toBe(bodyMaterial);
    expect(bodyMaterial.color.getHexString()).toBe("c25783");
    expect(merged[0]?.castShadow).toBe(true);
    expect(lines).toHaveLength(includeOutlines ? 1 : 0);
    if (includeOutlines) {
      expect(outlines.map(mesh => mesh.material)).toContain(lines[0]?.material);
      expect(lines[0]?.castShadow).toBe(false);
    }
    expect(triangles(merged)).toEqual(bodyTriangles);
    expect(triangles(lines)).toEqual(outlineTriangles);
    expect(triangles(surfaces(otherAttachment))).toEqual(bodyTriangles);
    expect(material.color.getHexString()).toBe("ffffff");
    const disposals = [...merged, ...lines].map(mesh => vi.spyOn(mesh.geometry, "dispose"));
    restore();
    restore();
    for (const dispose of disposals) expect(dispose).toHaveBeenCalledOnce();
    for (const dispose of originalDisposals) expect(dispose).not.toHaveBeenCalled();
    expect(parent.children.map(node => node.id)).toEqual(order.map(node => node.id));
    expect(triangles(surfaces(root))).toEqual(bodyTriangles);
    expect(triangles(surfaces(root, true))).toEqual(outlineTriangles);
    restoreMaterial();
    restoreTint();
    for (const part of [first, second]) {
      expect(part.parent).toBe(parent);
      expect(part.geometry).toBe(geometry);
      expect(part.material).toBe(material);
      expect(part.children).toHaveLength(0);
    }
    expect(material.color.getHexString()).toBe("ffffff");
    geometry.dispose();
    material.dispose();
  });

  const exclusions: Record<string, (parts: ReturnType<typeof propParts>) => void | { includeOutlines: boolean }> = {
    "투명 재질": ({ material }) => { material.transparent = true; },
    "서로 다른 재질": ({ first, material }) => { first.material = material.clone(); },
    "서로 다른 부모": ({ root, first }) => { root.add(first); },
    "음수 배율": ({ first }) => { first.scale.x = -1; },
    "일반 자식 노드": ({ first }) => { first.add(new THREE.Group()); },
    "표정 타깃": ({ geometry }) => {
      geometry.morphAttributes.position = [geometry.getAttribute("position").clone()];
    },
    "애니메이션": ({ root, first }) => {
      const move = new THREE.VectorKeyframeTrack(`${first.uuid}.position`, [0, 1], [0, 0, 0, 1, 0, 0]);
      root.animations.push(new THREE.AnimationClip("move", 1, [move]));
    },
    "스킨 메시": ({ parent, first, geometry, material }) => {
      parent.remove(first).add(new THREE.SkinnedMesh(geometry, material));
    },
    "외곽선이 있는 비균일 배율": ({ first }) => {
      first.scale.y = 2;
      return { includeOutlines: true };
    },
  };

  it.each(Object.entries(exclusions))("%s 조건에서는 원래 부품을 그대로 그린다", (_, setup) => {
    const parts = propParts();
    const options = setup(parts) ?? { includeOutlines: false };
    const restoreMaterial = harmonizeStudioVrmPropObject(parts.root, null, options);
    const ids = () => surfaces(parts.root).map(mesh => mesh.id);
    const before = ids();
    const restore = batchStudioVrmPropSurfaces(parts.root);
    expect(ids()).toEqual(before);
    restore();
    expect(ids()).toEqual(before);
    restoreMaterial();
    if (parts.first.material !== parts.material) parts.first.material.dispose();
    parts.geometry.dispose();
    parts.material.dispose();
  });
});
