import { readFileSync } from "node:fs";

import { VRMUtils } from "@pixiv/three-vrm";
import { Box3, BufferAttribute, Euler, MathUtils, Mesh, MeshBasicMaterial, Quaternion, Raycaster, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createStudioVrmBackpackStraps } from "./studio-vrm-backpack-straps";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { measureVrmPropRigMetrics, resolvePropAttachment } from "./studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "./studio-vrm-props";
import { buildStudioVrmSkinnedGarment, disposeStudioVrmSkinnedGarment } from "./studio-vrm-skinned-garment";
import { buildGarmentParts } from "./studio-vrm-wardrobe";
import { measureStudioVrmWardrobeMetrics } from "./StudioVrmWardrobePropsProjection";

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("후드집업 위의 백팩 어깨끈", () => {
  it.each(["sample.vrm", "Sendagaya_Shibu.vrm"])("%s 어깨를 넘고 조절구가 옷 앞에 오며, 탈착 뒤 원본이 남는다", async file => {
    const vrm = await loadBundledCharacter(file);
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    const chest = vrm.humanoid.getNormalizedBoneNode("chest");
    const def = propDefById("backpack"), item = createPropInstance("backpack", "field-trip");
    if (!chest || def?.geometrySource.kind !== "gltf" || !item?.rig) throw new Error("자동 백팩 준비 실패");
    const fit = resolvePropAttachment(def, item, measureVrmPropRigMetrics(vrm));
    const bytes = Uint8Array.from(readFileSync("apps/web/public" + def.geometrySource.url));
    const original = (await new GLTFLoader().parseAsync(bytes.buffer, "")).scene;
    const bag = original.clone(true);
    bag.quaternion.copy(chest.getWorldQuaternion(new Quaternion())).multiply(
      new Quaternion().setFromEuler(new Euler(...fit.rotationDeg.map(MathUtils.degToRad))),
    );
    bag.scale.setScalar(fit.scale);
    bag.position.copy(chest.localToWorld(new Vector3(...fit.socketPosition)))
      .sub(new Vector3(...fit.anchor.position).multiplyScalar(fit.scale).applyQuaternion(bag.quaternion));
    bag.updateMatrixWorld(true);

    const parts = buildGarmentParts("hoodie", measureStudioVrmWardrobeMetrics(vrm), 1.4);
    const materials = parts.map(() => new MeshBasicMaterial());
    const { surface } = buildStudioVrmSkinnedGarment({
      name: "wardrobe:outer:hoodie", root: vrm.scene, parts, materials,
      resolveBone: bone => vrm.humanoid.getRawBoneNode(bone),
    });
    if (!surface) throw new Error("후드집업 생성 실패");
    const piece = (name: string, root = bag) => {
      const mesh = root.getObjectByName("Backpack_" + name);
      if (!(mesh instanceof Mesh)) throw new Error("가방 부품 누락 " + name);
      return mesh;
    };
    const originalGeometry = piece("LeftShoulderStrap", original).geometry;
    const marker = (name: string) => {
      const node = bag.getObjectByName("Backpack_" + name);
      if (!node) throw new Error("가방 기준점 누락 " + name);
      return node;
    };
    const buckle = marker("LeftAdjuster"), initialPosition = buckle.position.clone();
    const zipper = piece("MainZipper"), fixedMetal = zipper.geometry;
    const outline = new Mesh(originalGeometry, new MeshBasicMaterial());
    outline.name = "Backpack_LeftShoulderStrap:outline";
    piece("LeftShoulderStrap").add(outline);
    const straps = createStudioVrmBackpackStraps(vrm, bag, item, fit.socketSource);
    if (!straps) throw new Error("가방끈 설치 실패");
    try {
      expect(straps.update()).toBe(false);
      expect(createStudioVrmBackpackStraps(vrm, bag, item, "derived")).toBeNull();
      for (const patch of [
        { mode: "custom" as const }, { autoScale: false }, { deltaScale: 1.1 },
        { deltaPosition: [0, 0.001, 0] as const }, { deltaRotationDeg: [1, 0, 0] as const },
      ]) {
        expect(createStudioVrmBackpackStraps(vrm, bag, { ...item, rig: { ...item.rig, ...patch } }, "measured")).toBeNull();
      }
      vrm.scene.add(surface.mesh);
      expect(straps.update()).toBe(true);
      const generated = piece("LeftShoulderStrap").geometry;
      expect(generated).not.toBe(originalGeometry);
      expect(outline.geometry).toBe(generated);
      expect(piece("LeftShoulderStrap", original).geometry).toBe(originalGeometry);
      const positions = generated.getAttribute("position");
      if (!(positions instanceof BufferAttribute)) throw new Error("끈 위치 속성 누락");
      const version = positions.version;
      expect(straps.update()).toBe(true);
      expect(positions.version).toBe(version);
      expect(zipper.geometry).not.toBe(fixedMetal);
      expect(piece("MainZipper", original).geometry).toBe(fixedMetal);
      const metal = zipper.geometry.attributes;
      const bounds = [new Box3(), new Box3(), new Box3()];
      const point = new Vector3(), rest = new Vector3();
      let fixedError = 0;
      for (let i = 0; i < metal.position.count; i++) {
        const part = metal._adjuster.getX(i);
        point.fromBufferAttribute(metal.position, i);
        bounds[part].expandByPoint(point);
        if (!part) fixedError = Math.max(fixedError, point.distanceTo(rest.fromBufferAttribute(fixedMetal.attributes.position, i)));
      }
      expect(fixedError).toBe(0);
      for (const [side, code, sign] of [["Left", 1, -1], ["Right", 2, 1]] as const) {
        const half = new Box3();
        for (let i = 0; i < positions.count; i++) {
          if (positions.getX(i) * sign > 0) half.expandByPoint(point.fromBufferAttribute(positions, i));
        }
        expect(half.max.y).toBeGreaterThan(0.16);
        const anchor = marker(side + "Adjuster");
        expect(bounds[code].getCenter(new Vector3()).distanceTo(anchor.position)).toBeLessThan(0.001);
        const center = anchor.getWorldPosition(new Vector3());
        const ray = new Raycaster(center, new Vector3(0, 0, 1).transformDirection(bag.matrixWorld));
        const [hit] = ray.intersectObject(surface.mesh, false);
        expect(hit?.face?.materialIndex).toBe(0);
        expect(hit?.distance).toBeGreaterThan(0.006);
        expect(hit?.distance).toBeLessThan(0.027);
      }
      const spine = vrm.humanoid.getRawBoneNode("spine");
      if (!spine) throw new Error("몸통 관절 누락");
      const before = buckle.position.clone();
      spine.rotateY(MathUtils.degToRad(3));
      vrm.scene.updateMatrixWorld(true);
      expect(straps.update()).toBe(true);
      expect(positions.version).toBeGreaterThan(version);
      expect(buckle.position.distanceTo(before)).toBeGreaterThan(0.001);
      surface.mesh.removeFromParent();
      expect(straps.update()).toBe(false);
      expect(piece("LeftShoulderStrap").geometry).toBe(originalGeometry);
      expect(outline.geometry).toBe(originalGeometry);
      expect(buckle.position).toEqual(initialPosition);
      expect(zipper.geometry).toBe(fixedMetal);
      const disposed = vi.fn();
      generated.addEventListener("dispose", disposed);
      vrm.scene.add(surface.mesh);
      expect(straps.update()).toBe(true);
      straps.dispose();
      straps.dispose();
      expect(disposed).toHaveBeenCalledTimes(1);
      expect(piece("LeftShoulderStrap").geometry).toBe(originalGeometry);
    } finally {
      straps.dispose();
      outline.material.dispose();
      surface.mesh.removeFromParent();
      disposeStudioVrmSkinnedGarment(surface);
      materials.forEach(material => material.dispose());
      VRMUtils.deepDispose(original);
      VRMUtils.deepDispose(vrm.scene);
    }
  });
});
