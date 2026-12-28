import {
  Bone, BufferGeometry, Float32BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute,
  Matrix4, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { addCharacterSurfaceInkStroke, createEmptyCharacterSurfaceInkDocument } from "../character-platform/surface-ink/character-surface-ink";
import {
  characterSurfaceObjectPath, characterSurfaceTopologyRevision, disposeCharacterSurfaceInkGroup,
  matchesCharacterSurfaceInkProjection, rebuildCharacterSurfaceInkGroup, reconcileCharacterSurfaceInkTopology,
} from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { measureStudioVrmWardrobeMetrics } from "./StudioVrmWardrobePropsProjection";
import { rememberStudioVrmAuthoringPositions } from "./studio-vrm-authoring-positions";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { FALLBACK_WARDROBE_METRICS, type WardrobeMetrics } from "./studio-vrm-wardrobe";
import { fitStudioVrmWardrobeHair } from "./studio-vrm-wardrobe-hair-fit";

afterEach(() => { vi.unstubAllGlobals(); });

function layers() {
  return { top: { itemId: "shirt", effectiveFit: 1 }, outer: { itemId: "cardigan", effectiveFit: 1 } };
}

const metricsForLocks: WardrobeMetrics = {
  ...FALLBACK_WARDROBE_METRICS, source: "raw-rig", torsoForward: [0, 0, 1],
  torso: {
    version: 1, source: "measured", sampleCount: 192, measuredRingCount: 5,
    rings: [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, halfWidth: 0.14, halfDepth: 0.065, centerX: 0, centerZ: 0 })),
  },
};

describe("원본 장발과 겹쳐 입은 상의", () => {
  it("루미의 좌우 앞가닥을 가슴 앞으로 빼고, 고개를 돌려 다시 입어도 같은 결과를 낸다", async () => {
    const vrm = await loadBundledCharacter("sample.vrm");
    vrm.update(0);
    const metrics = measureStudioVrmWardrobeMetrics(vrm);
    const hair = vrm.scene.getObjectByName("Hair");
    const spine = vrm.humanoid.getRawBoneNode("spine"), head = vrm.humanoid.getRawBoneNode("head");
    if (!(hair instanceof SkinnedMesh) || !head || !spine || !metrics.torsoForward) throw new Error("루미의 모발 또는 리그가 없습니다.");
    const inverse = hair.skeleton.boneInverses[hair.skeleton.bones.findIndex(bone => bone === spine)];
    if (!inverse) throw new Error("척추 바인드 행렬이 없습니다.");
    const toSpine = inverse.clone().multiply(hair.bindMatrix);
    const up = new Vector3(...metrics.up), forward = new Vector3(...metrics.torsoForward);
    const left = up.clone().cross(forward);
    const original = hair.geometry, before = original.getAttribute("position");
    vrm.scene.updateMatrixWorld(true);
    hair.computeBoundingBox();
    hair.computeBoundingSphere();
    const box = hair.boundingBox, sphere = hair.boundingSphere;
    const revision = characterSurfaceTopologyRevision("lumi", hair, vrm.scene);
    const release = fitStudioVrmWardrobeHair(vrm, metrics, layers());
    const fitted = hair.geometry, after = fitted.getAttribute("position");
    expect(characterSurfaceTopologyRevision("lumi", hair, vrm.scene)).toBe(revision);
    expect(hair.boundingBox).not.toBe(box);
    expect(hair.boundingSphere).not.toBe(sphere);
    expect(hair.boundingBox).not.toBeNull();
    expect(hair.boundingSphere).not.toBeNull();
    expect(hair.boundingBox?.isEmpty()).toBe(false);
    expect(hair.boundingSphere?.radius).toBeGreaterThan(0);
    const at = new Vector3(), delta = new Vector3();
    let leftLocks = 0, rightLocks = 0, rootShift = 0, across = 0;
    for (let i = 0; i < before.count; i++) {
      at.fromBufferAttribute(before, i).applyMatrix4(toSpine);
      delta.fromBufferAttribute(after, i).applyMatrix4(toSpine).sub(at);
      const y = at.dot(up), advance = delta.dot(forward);
      if (y > metrics.spineToNeck * 1.17) rootShift = Math.max(rootShift, delta.length());
      across = Math.max(across, Math.abs(delta.dot(left)), Math.abs(delta.dot(up)));
      if (y < metrics.spineToNeck && at.dot(forward) > 0 && advance > 0.003) {
        if (at.dot(left) > 0) leftLocks++;
        else rightLocks++;
      }
    }
    release();
    expect(Math.min(leftLocks, rightLocks)).toBeGreaterThan(10);
    expect(rootShift).toBe(0);
    expect(across).toBeLessThan(1e-6);
    expect(hair.geometry).toBe(original);
    expect(hair.boundingBox).toBe(box);
    expect(hair.boundingSphere).toBe(sphere);
    head.rotateY(0.68);
    spine.rotateX(-0.35);
    vrm.scene.updateMatrixWorld(true);
    const restore = fitStudioVrmWardrobeHair(vrm, metrics, layers());
    expect(hair.geometry.getAttribute("position").array).toEqual(after.array);
    expect(characterSurfaceTopologyRevision("lumi", hair, vrm.scene)).toBe(revision);
    restore();
    expect(hair.geometry).toBe(original);
  });

  it("앞머리 보정과 겹쳐 입기를 거쳐도 펜선은 모발을 따르고 사용자가 바꾼 표면만 구분한다", async () => {
    const vrm = await loadBundledCharacter("sample.vrm");
    const spine = vrm.humanoid.getRawBoneNode("spine");
    if (!(spine instanceof Bone)) throw new Error("척추 본이 없습니다.");
    const source = new BufferGeometry();
    const position = new InterleavedBufferAttribute(new InterleavedBuffer(new Float32Array([
      0.08, 0.17, 0.049, 1, 0.10, 0.17, 0.05, 1, 0.08, 0.19, 0.05, 1, 0.08, 0.45, 0.055, 1,
    ]), 4), 3, 0);
    source.setAttribute("position", position);
    source.setIndex([0, 1, 2]);
    source.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(16), 4));
    source.setAttribute("skinWeight", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    const material = new MeshBasicMaterial();
    const hair = new SkinnedMesh(source, material);
    hair.name = "HairStrand";
    hair.bind(new Skeleton([spine], [new Matrix4()]), new Matrix4());
    vrm.scene.add(hair);
    const meshAssetId = characterSurfaceObjectPath(hair, vrm.scene);
    const topologyRevision = characterSurfaceTopologyRevision("lumi", hair, vrm.scene);
    // 앞머리에서 이미 바뀐 두 점 중 첫 점만 옷에도 닿는다.
    position.setZ(0, 0.05);
    position.setZ(3, 0.05);
    position.needsUpdate = true;
    rememberStudioVrmAuthoringPositions(position, new Float32Array([0, 0.08, 0.17, 0.049, 3, 0.08, 0.45, 0.055]));
    const anchor = {
      meshAssetId, topologyRevision, primitiveIndex: 0, triangleIndex: 0, pressure: 0.5, width: 1,
      localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
      skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const,
    };
    const drawing = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", {
      strokeId: "hair", meshAssetId, topologyRevision, status: "valid",
      anchors: [{ ...anchor, barycentric: [1, 0, 0] }, { ...anchor, barycentric: [0, 1, 0] }],
      style: {
        color: "#111111", widthMode: "surface", baseWidth: 0.002, opacity: 1, taperStart: 0, taperEnd: 0,
        pressureWidth: 0, pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true,
      },
    });
    const group = rebuildCharacterSurfaceInkGroup(vrm.scene, drawing);
    const line = group.children[0]?.children[0];
    if (!(line instanceof SkinnedMesh)) throw new Error("모발에 그린 획이 없습니다.");
    const z = () => line.geometry.getAttribute("position").getZ(0);
    const originalZ = z();
    const release = fitStudioVrmWardrobeHair(vrm, metricsForLocks, layers());
    try {
      vrm.scene.updateMatrixWorld(true);
      expect(z()).toBeGreaterThan(originalZ + 0.01);
      expect(matchesCharacterSurfaceInkProjection(vrm.scene, drawing, "lumi")).toBe(true);
      expect(reconcileCharacterSurfaceInkTopology(drawing, "lumi", vrm.scene)).toBe(drawing);
      const fitted = hair.geometry.getAttribute("position");
      fitted.setZ(0, 0.16);
      fitted.needsUpdate = true;
      expect(matchesCharacterSurfaceInkProjection(vrm.scene, drawing, "lumi")).toBe(false);
      expect(reconcileCharacterSurfaceInkTopology(drawing, "lumi", vrm.scene).layers[0]?.strokes[0]?.status).toBe("needs-reprojection");
      release();
      vrm.scene.updateMatrixWorld(true);
      expect(z()).toBeCloseTo(originalZ, 6);
      expect(matchesCharacterSurfaceInkProjection(vrm.scene, drawing, "lumi")).toBe(true);
    } finally {
      release();
      disposeCharacterSurfaceInkGroup(group);
      hair.removeFromParent();
      hair.skeleton.dispose();
      material.dispose();
      source.dispose();
    }
  });

  it.each([true, false])("앞뒤 가닥 두께와 스킨, 모프를 보존하고 착장 사본만 한 번씩 해제한다. 상대 모프 %s", async relative => {
    const vrm = await loadBundledCharacter("sample.vrm");
    const spine = vrm.humanoid.getRawBoneNode("spine");
    if (!(spine instanceof Bone)) throw new Error("척추 본이 없습니다.");
    const metrics = metricsForLocks;
    const source = new BufferGeometry();
    const points = [0.08, 0.17, 0.05, 0.08, 0.17, 0.063, 0.08, 0.17, -0.05, 0.08, 0.45, 0.05];
    source.setAttribute("position", new Float32BufferAttribute(points, 3));
    source.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(16), 4));
    source.setAttribute("skinWeight", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    source.morphTargetsRelative = relative;
    const morph = new Float32BufferAttribute(points.map((v, i) => (relative ? 0 : v) + (i % 3 === 2 ? 0.004 : 0)), 3);
    morph.name = "sway";
    source.morphAttributes.position = [morph];
    const material = new MeshBasicMaterial();
    material.name = "Hair_00_HAIR";
    const hair = new SkinnedMesh(source, material), custom = new SkinnedMesh(source, material);
    const skeleton = new Skeleton([spine], [new Matrix4()]);
    for (const mesh of [hair, custom]) mesh.bind(skeleton, new Matrix4());
    custom.userData.toonSpectrumAvatarForge = true;
    vrm.scene.add(hair, custom);
    const influences = hair.morphTargetInfluences;
    if (!influences) throw new Error("모프가 없습니다.");
    influences[0] = 0.6;
    const disposed = vi.spyOn(source, "dispose");
    const wardrobe = layers();
    const empty = fitStudioVrmWardrobeHair(vrm, metrics, {});
    expect(hair.geometry).toBe(source);
    empty();
    const missing = fitStudioVrmWardrobeHair(vrm, { ...metrics, torso: null }, wardrobe);
    expect(hair.geometry).toBe(source);
    missing();

    const release = fitStudioVrmWardrobeHair(vrm, metrics, wardrobe);
    const fitted = hair.geometry, position = fitted.getAttribute("position");
    const dispose = vi.spyOn(fitted, "dispose");
    expect(fitted).not.toBe(source);
    expect(custom.geometry).toBe(source);
    expect(position.getZ(0)).toBeGreaterThan(0.08);
    expect(position.getZ(1) - position.getZ(0)).toBeCloseTo(0.013, 6);
    expect(position.getZ(2)).toBeLessThan(-0.08);
    expect(position.getZ(3)).toBeCloseTo(0.05, 6);
    expect(fitted.morphAttributes.position?.[0]?.getZ(0)).toBeCloseTo((relative ? 0 : position.getZ(0)) + 0.004, 6);
    expect(hair.morphTargetInfluences).toBe(influences);
    expect(influences[0]).toBe(0.6);
    expect(hair.skeleton).toBe(skeleton);
    expect(fitted.getAttribute("skinWeight").array).toEqual(source.getAttribute("skinWeight").array);
    expect(source.getAttribute("position").getZ(0)).toBeCloseTo(0.05, 6);

    const next = fitStudioVrmWardrobeHair(vrm, metrics, { top: wardrobe.top });
    release();
    expect(dispose).toHaveBeenCalledOnce();
    expect(hair.geometry).not.toBe(source);
    expect(hair.geometry).not.toBe(fitted);
    next();
    next();
    expect(hair.geometry).toBe(source);
    const last = fitStudioVrmWardrobeHair(vrm, metrics, wardrobe);
    const replacement = source.clone();
    hair.geometry = replacement;
    last();
    expect(hair.geometry).toBe(replacement);
    expect(disposed).not.toHaveBeenCalled();
    replacement.dispose();
  });
});
