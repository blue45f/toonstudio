import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { StudioHumanoidBoneName } from "../studio-humanoid-bones";

import { STUDIO_VRM_BODY_SHAPE_GAINS, studioVrmBodyShapeMorphName, type StudioVrmBodyShape } from "./studio-vrm-body-shape-core";
import { createStudioVrmBodyShapeRuntime } from "./studio-vrm-body-shape-runtime";
import {
  NEUTRAL_STUDIO_VRM_PROPORTIONS,
  STUDIO_VRM_REFERENCE_BONE_SNAPSHOT,
  sanitizeStudioVrmProportions,
} from "./studio-vrm-proportion-core";
import { createStudioVrmProportionRigRuntime, type StudioVrmProportionRigAdapter } from "./studio-vrm-proportion-rig-runtime";

/** 기준 골격 본과, 왼쪽 허벅지 · 종아리에 스킨한 고리 메시. 어댑터의 둘레 훅은 실제 둘레 런타임이다. */
function createFixture() {
  const root = new THREE.Group();
  const bones = new Map<StudioHumanoidBoneName, THREE.Bone>();
  for (const rest of STUDIO_VRM_REFERENCE_BONE_SNAPSHOT.bones) {
    const bone = new THREE.Bone();
    bone.position.fromArray(rest.restOffset);
    bones.set(rest.name, bone);
  }
  for (const rest of STUDIO_VRM_REFERENCE_BONE_SNAPSHOT.bones) {
    (rest.parent ? bones.get(rest.parent)! : root).add(bones.get(rest.name)!);
  }
  root.updateMatrixWorld(true);
  const skeletonBones = [...bones.values()];
  const hip = bones.get("leftUpperLeg")!.getWorldPosition(new THREE.Vector3());
  const positions: number[] = [];
  const skinIndex: number[] = [];
  for (const [drop, bone] of [[0.15, "leftUpperLeg"], [0.6, "leftLowerLeg"]] as const) {
    for (let step = 0; step < 6; step += 1) {
      const angle = (step / 6) * Math.PI * 2;
      positions.push(hip.x + 0.06 * Math.cos(angle), hip.y - drop, hip.z + 0.06 * Math.sin(angle));
      skinIndex.push(skeletonBones.indexOf(bones.get(bone)!), 0, 0, 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinIndex.map((_value, index) => (index % 4 === 0 ? 1 : 0)), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(skeletonBones));

  const lookup = (name: StudioHumanoidBoneName) => bones.get(name) ?? null;
  const bodyShapeRuntime = createStudioVrmBodyShapeRuntime(root, lookup);
  const colliderShapes: (StudioVrmBodyShape | undefined)[] = [];
  let failSprings = 0;
  const adapter: StudioVrmProportionRigAdapter = {
    root,
    getModelGeneration: () => 1,
    getRawBoneNode: lookup,
    resetNormalizedPoseAndSyncRawRest: () => {
      root.updateMatrixWorld(true);
      return true;
    },
    rebuildNormalizedRig: () => true,
    setSpringBoneInitState: () => {
      if (failSprings <= 0) return true;
      failSprings -= 1;
      return false;
    },
    syncSpringBoneColliderShapes: (_scale, _roots, bodyShape) => {
      colliderShapes.push(bodyShape);
      return true;
    },
    applyBodyShape: bodyShapeRuntime.apply,
    reapplyAuthoredPose: () => true,
  };
  const created = createStudioVrmProportionRigRuntime(adapter, { headLength: STUDIO_VRM_REFERENCE_BONE_SNAPSHOT.headLength });
  if (!created.ok) throw new Error(created.message);
  const influence = (key: "thighThickness" | "calfThickness") => {
    const index = mesh.morphTargetDictionary?.[studioVrmBodyShapeMorphName(key)];
    return index === undefined ? 0 : mesh.morphTargetInfluences?.[index] ?? 0;
  };
  const read = () => {
    root.updateMatrixWorld(true);
    mesh.skeleton.update();
    return Array.from({ length: 12 }, (_unused, index) => mesh.getVertexPosition(index, new THREE.Vector3()).toArray());
  };
  return {
    colliderShapes,
    failNextSprings: (count: number) => { failSprings = count; },
    influence,
    mesh,
    read,
    runtime: created.runtime,
  };
}

const withShape = (bodyShape: StudioVrmBodyShape, patch: Partial<typeof NEUTRAL_STUDIO_VRM_PROPORTIONS> = {}) =>
  sanitizeStudioVrmProportions({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, ...patch, bodyShape });

describe("proportion rig runtime with body shape", () => {
  it("applies the girth after the raw writes and returns every influence to 0 at neutral", () => {
    const fixture = createFixture();
    const base = fixture.read();
    const applied = fixture.runtime.apply(withShape({ thighThickness: 1, calfThickness: -0.5 }, { legLength: 1.2 }));
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.stages.slice(0, 4)).toEqual([
      "reset-normalized-pose-and-sync-raw-rest",
      "write-raw-proportion-targets",
      "apply-body-shape",
      "rebuild-normalized-rig",
    ]);
    expect(applied.authoredProportions.bodyShape).toEqual({ thighThickness: 1, calfThickness: -0.5 });
    expect(fixture.influence("thighThickness")).toBeCloseTo(STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness, 12);
    expect(fixture.influence("calfThickness")).toBeCloseTo(-0.5 * STUDIO_VRM_BODY_SHAPE_GAINS.calfThickness, 12);
    // 콜라이더도 같은 둘레 값으로 맞춘다.
    expect(fixture.colliderShapes.at(-1)).toEqual({ thighThickness: 1, calfThickness: -0.5 });

    const neutral = fixture.runtime.apply(NEUTRAL_STUDIO_VRM_PROPORTIONS);
    expect(neutral.ok).toBe(true);
    expect(fixture.influence("thighThickness")).toBe(0);
    expect(fixture.influence("calfThickness")).toBe(0);
    expect(fixture.read()).toEqual(base);
    expect(fixture.colliderShapes.at(-1)).toBeUndefined();
  });

  it("puts the committed girth back when a later stage fails and is recovered", () => {
    const fixture = createFixture();
    expect(fixture.runtime.apply(withShape({ thighThickness: 0.5 })).ok).toBe(true);
    const committed = fixture.read();
    fixture.failNextSprings(1);
    const failed = fixture.runtime.apply(withShape({ thighThickness: -1, calfThickness: 1 }));
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.recovery).toBe("restored");
    expect(fixture.influence("thighThickness")).toBeCloseTo(0.5 * STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness, 12);
    expect(fixture.influence("calfThickness")).toBe(0);
    expect(fixture.read()).toEqual(committed);
    expect(fixture.colliderShapes.at(-1)).toEqual({ thighThickness: 0.5 });
  });

  it("falls back to the committed girth when recovery fails as well", () => {
    const fixture = createFixture();
    expect(fixture.runtime.apply(withShape({ thighThickness: 0.5 })).ok).toBe(true);
    const committed = fixture.read();
    fixture.failNextSprings(2);
    const failed = fixture.runtime.apply(withShape({ thighThickness: -1, calfThickness: 1 }));
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.recovery).toBe("reload-required");
    expect(fixture.influence("thighThickness")).toBeCloseTo(0.5 * STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness, 12);
    expect(fixture.influence("calfThickness")).toBe(0);
    expect(fixture.read()).toEqual(committed);
  });

  it("restores neutral girth on restore and dispose", () => {
    const fixture = createFixture();
    const base = fixture.read();
    expect(fixture.runtime.apply(withShape({ thighThickness: 1 })).ok).toBe(true);
    expect(fixture.runtime.restore().ok).toBe(true);
    expect(fixture.influence("thighThickness")).toBe(0);
    expect(fixture.runtime.apply(withShape({ thighThickness: 1 })).ok).toBe(true);
    expect(fixture.runtime.dispose().ok).toBe(true);
    expect(fixture.influence("thighThickness")).toBe(0);
    expect(fixture.read()).toEqual(base);
  });
});
