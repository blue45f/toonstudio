import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioBg3dThreeStaticInstanceBatch, excludeStudioBg3dBatch, isStudioBg3dBatchExcluded } from "./studio-bg3d-three-instancing";

const PLACEMENTS = [
  { id: "a", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
  { id: "b", position: [10, 0, 0], rotation: [0, 0, 0], scale: [2, 2, 2] },
  { id: "c", position: [20, 0, 0], rotation: [0, Math.PI / 2, 0], scale: [1, 1, 1] },
] as const;

describe("Studio BG3D Three static instancing", () => {
  it("turns repeated multi-mesh models into one draw per source mesh with stable pick IDs", () => {
    const source = new THREE.Group();
    source.scale.setScalar(0.5);
    const material = new THREE.MeshStandardMaterial();
    const first = new THREE.Mesh(new THREE.BoxGeometry(), material);
    first.position.set(2, 0, 0);
    first.layers.set(3);
    first.frustumCulled = false;
    const second = new THREE.Mesh(new THREE.SphereGeometry(), material);
    second.position.set(0, 3, 0);
    source.add(first, second);

    const result = createStudioBg3dThreeStaticInstanceBatch(source, PLACEMENTS);
    expect(result).toMatchObject({
      ok: true,
      sourceDrawCalls: 6,
      batchedDrawCalls: 2,
      avoidedDrawCalls: 4,
    });
    if (!result.ok) throw new Error(result.code);
    expect(result.resolveInstanceId(1)).toBe("b");
    expect(result.resolveInstanceId(99)).toBeNull();
    expect(result.meshes[0]?.layers.mask).toBe(first.layers.mask);
    expect(result.meshes[0]?.frustumCulled).toBe(false);
    const matrix = new THREE.Matrix4();
    result.meshes[0]?.getMatrixAt(1, matrix);
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    matrix.decompose(position, rotation, scale);
    expect(position.toArray()).toEqual([12, 0, 0]);
    expect(scale.toArray()).toEqual([1, 1, 1]);

    const dispose = vi.spyOn(result.meshes[0]!, "dispose");
    const disposeGeometry = vi.spyOn(first.geometry, "dispose");
    const disposeMaterial = vi.spyOn(material, "dispose");
    result.dispose();
    result.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(disposeGeometry).not.toHaveBeenCalled();
    expect(disposeMaterial).not.toHaveBeenCalled();
    expect(source.children).toHaveLength(2);
    first.geometry.dispose();
    second.geometry.dispose();
    material.dispose();
  });

  it("rejects unsafe renderables, materials, and transforms instead of changing output", () => {
    const transparentRoot = new THREE.Group();
    transparentRoot.add(new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 }),
    ));
    expect(createStudioBg3dThreeStaticInstanceBatch(transparentRoot, PLACEMENTS))
      .toEqual({ ok: false, code: "transparent-or-custom-material" });

    const lineRoot = new THREE.Group();
    lineRoot.add(new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial()));
    expect(createStudioBg3dThreeStaticInstanceBatch(lineRoot, PLACEMENTS))
      .toEqual({ ok: false, code: "unsupported-renderable" });

    const meshRoot = new THREE.Group();
    meshRoot.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    expect(createStudioBg3dThreeStaticInstanceBatch(meshRoot, [
      PLACEMENTS[0],
      { ...PLACEMENTS[1], scale: [-1, 1, 1] },
    ])).toEqual({ ok: false, code: "invalid-placements" });

    expect(createStudioBg3dThreeStaticInstanceBatch(meshRoot, [
      PLACEMENTS[0],
      { ...PLACEMENTS[1], position: [10_001, 0, 0] },
    ])).toEqual({ ok: false, code: "invalid-placements" });

    const customMaterialRoot = new THREE.Group();
    const customMaterial = new THREE.MeshStandardMaterial();
    customMaterial.onBeforeCompile = () => undefined;
    customMaterialRoot.add(new THREE.Mesh(new THREE.BoxGeometry(), customMaterial));
    expect(createStudioBg3dThreeStaticInstanceBatch(customMaterialRoot, PLACEMENTS))
      .toEqual({ ok: false, code: "transparent-or-custom-material" });

    const instancedRoot = new THREE.Group();
    instancedRoot.add(new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial(),
      2,
    ));
    expect(createStudioBg3dThreeStaticInstanceBatch(instancedRoot, PLACEMENTS))
      .toEqual({ ok: false, code: "unsupported-renderable" });

    const mirroredRoot = new THREE.Group();
    const mirroredParent = new THREE.Group();
    mirroredParent.scale.set(-1, 1, 1);
    mirroredParent.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    mirroredRoot.add(mirroredParent);
    expect(createStudioBg3dThreeStaticInstanceBatch(mirroredRoot, PLACEMENTS))
      .toEqual({ ok: false, code: "unsupported-renderable" });

    const shearedRoot = new THREE.Group();
    const shearedMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    shearedMesh.matrixAutoUpdate = false;
    shearedMesh.matrix.makeShear(0.25, 0, 0, 0, 0, 0);
    shearedRoot.add(shearedMesh);
    expect(createStudioBg3dThreeStaticInstanceBatch(shearedRoot, PLACEMENTS))
      .toEqual({ ok: false, code: "unsupported-renderable" });
  });

  it("counts grouped multi-material render passes instead of only mesh objects", () => {
    const root = new THREE.Group();
    const geometry = new THREE.BoxGeometry();
    geometry.clearGroups();
    geometry.addGroup(0, 6, 0);
    geometry.addGroup(6, 6, 1);
    const materials = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
    root.add(new THREE.Mesh(geometry, materials));

    const result = createStudioBg3dThreeStaticInstanceBatch(root, PLACEMENTS);
    expect(result).toMatchObject({
      ok: true,
      sourceDrawCalls: 6,
      batchedDrawCalls: 2,
      avoidedDrawCalls: 4,
    });
    if (result.ok) result.dispose();
    geometry.dispose();
    for (const material of materials) material.dispose();
  });

  it("복제본 하나의 전단만 제외하고 나머지 세 개와 배율을 되돌린 네 개를 다시 묶는다", () => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const root = new THREE.Group().add(part);
    part.rotation.z = Math.PI / 4;
    const fourth = { ...PLACEMENTS[0], id: "d", scale: [2, 1, 1] as const };
    const failed = createStudioBg3dThreeStaticInstanceBatch(root, [...PLACEMENTS, fourth]);
    if (failed.ok) throw new Error("전단이 생기는 배율입니다.");
    const excluded = excludeStudioBg3dBatch(new Set(), root, failed);
    const eligible = (scale: readonly [number, number, number]) => [...PLACEMENTS, { ...fourth, scale }]
      .filter(item => !isStudioBg3dBatchExcluded(excluded, root, item.scale));
    for (const [scale, ids] of [
      [[2, 1, 1], ["a", "b", "c"]], [[1, 1, 1], ["a", "b", "c", "d"]], [[1, 1, 2], ["a", "b", "c", "d"]],
    ] as const) {
      const result = createStudioBg3dThreeStaticInstanceBatch(root, eligible(scale));
      if (!result.ok) throw new Error("정상 배율을 다시 묶지 못했습니다.");
      expect(result.instanceIds).toEqual(ids);
      result.dispose();
    }
    expect(isStudioBg3dBatchExcluded(excluded, root.clone(), fourth.scale)).toBe(false);
    const incompatible = excludeStudioBg3dBatch(excluded, root, { ok: false, code: "transparent-or-custom-material" });
    expect(isStudioBg3dBatchExcluded(incompatible, root, [1, 1, 1])).toBe(true);
    part.geometry.dispose();
    part.material.dispose();
  });

  it("회전된 하위 메시와 축별 배율이 전단을 만들 때는 인스턴스용 법선 변환을 쓰지 않는다", () => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const source = new THREE.Group().add(part);
    part.rotation.z = Math.PI / 4;
    const placements = [{ ...PLACEMENTS[0], scale: [2, 1, 1] as const }, PLACEMENTS[1]];
    expect(createStudioBg3dThreeStaticInstanceBatch(source, placements)).toEqual({
      ok: false, code: "unsupported-renderable", excludedScales: ["2,1,1"],
    });
    part.rotation.z = Math.PI / 2;
    const orthogonal = createStudioBg3dThreeStaticInstanceBatch(source, placements);
    expect(orthogonal.ok).toBe(true);
    if (orthogonal.ok) orthogonal.dispose();
    part.geometry.dispose();
    part.material.dispose();
  });

  it("precomputes each placement matrix once across multi-mesh sources with identical world transforms", () => {
    const source = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    const meshA = new THREE.Mesh(new THREE.BoxGeometry(), material);
    meshA.position.set(1, 2, 3);
    const meshB = new THREE.Mesh(new THREE.BoxGeometry(), material);
    meshB.position.set(-4, 0.5, 2);
    const meshC = new THREE.Mesh(new THREE.BoxGeometry(), material);
    meshC.position.set(0, -1, 5);
    source.add(meshA, meshB, meshC);

    const setFromEulerSpy = vi.spyOn(THREE.Quaternion.prototype, "setFromEuler");
    try {
      const result = createStudioBg3dThreeStaticInstanceBatch(source, PLACEMENTS);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.code);
      // Precomputed once per placement (3) rather than once per sourceMesh × placement (9).
      expect(setFromEulerSpy).toHaveBeenCalledTimes(PLACEMENTS.length);

      const expected = new THREE.Matrix4();
      const actual = new THREE.Matrix4();
      const euler = new THREE.Euler(0, 0, 0, "XYZ");
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scl = new THREE.Vector3();
      const sourceMeshes = [meshA, meshB, meshC];
      for (let m = 0; m < sourceMeshes.length; m += 1) {
        for (let p = 0; p < PLACEMENTS.length; p += 1) {
          const placement = PLACEMENTS[p]!;
          euler.set(placement.rotation[0], placement.rotation[1], placement.rotation[2], "XYZ");
          expected
            .compose(
              pos.set(placement.position[0], placement.position[1], placement.position[2]),
              quat.setFromEuler(euler),
              scl.set(placement.scale[0], placement.scale[1], placement.scale[2]),
            )
            .multiply(sourceMeshes[m]!.matrixWorld);
          result.meshes[m]!.getMatrixAt(p, actual);
          expect(actual.elements).toEqual(Array.from(Float32Array.from(expected.elements)));
        }
      }
      result.dispose();
    } finally {
      setFromEulerSpy.mockRestore();
      meshA.geometry.dispose();
      meshB.geometry.dispose();
      meshC.geometry.dispose();
      material.dispose();
    }
  });
});
