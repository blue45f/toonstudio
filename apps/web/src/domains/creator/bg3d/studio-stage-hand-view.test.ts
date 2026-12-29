import { readFileSync } from "node:fs";

import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { Bone, Group, PerspectiveCamera, Scene, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { resolveStageActorDetail } from "./studio-bg3d-actor-detail";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { createStudioVrmHandPose } from "../vrm/studio-vrm-hand-poses";
import { buildStudioVrmSpawnPose } from "../vrm/studio-vrm-poser-helpers";
import { applyFingerRotations, applyPoseToVrm } from "../vrm/studio-vrm-poser-utils";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { readStageHandViewDirection } from "./studio-stage-hand-view";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";

const sides = ["left", "right"] as const;

async function load(model: string, id: string) {
  vi.stubGlobal("self", globalThis);
  const bytes = readFileSync(new URL(`../../../../public/vrm/${model}.vrm`, import.meta.url));
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error(model + " 골격 누락");
  VRMUtils.combineSkeletons(vrm.scene);
  VRMUtils.rotateVRM0(vrm);
  const pose = buildStudioVrmSpawnPose(vrm, id);
  expect(applyPoseToVrm(vrm, pose.bones, pose.yOffset)).toBe(true);
  applyFingerRotations(vrm, pose.fingerEdits);
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  rememberStagePortraitRig(vrm.scene, vrm.humanoid);
  return vrm;
}

function direction(root: Object3D, side: typeof sides[number]) {
  const view = readStageHandViewDirection(root, side);
  if (!view) throw new Error(side + " 손등 구도 누락");
  expect(view.length()).toBeCloseTo(1, 8);
  return view;
}

afterEach(() => vi.unstubAllGlobals());

describe("장면 인물의 손등을 향한 촬영 방향", () => {
  it.each([
    ["sample", "sample-vrm"],
    ["AliciaSolid", "alicia"],
    ["toonstudio-hero-v1/rofan-empress", "ts-vrm-hero-v1-rofan-empress"],
  ])("%s의 손가락을 펴고 V자와 주먹을 만들어도 같은 쪽 손등과 손가락 사이가 보인다", async (file, id) => {
    const vrm = await load(file, id);
    const position = (key: Parameters<typeof vrm.humanoid.getRawBoneNode>[0]) => {
      const joint = vrm.humanoid.getRawBoneNode(key);
      if (!joint) throw new Error(key + " 관절 누락");
      return new Vector3().setFromMatrixPosition(joint.matrixWorld);
    };
    for (const side of sides) {
      const first = direction(vrm.scene, side);
      const width = position(`${side}IndexProximal`).sub(position(`${side}LittleProximal`)).normalize();
      const projected = (axis: Vector3) => width.clone().projectOnPlane(axis).length();
      if (file === "sample") expect(projected(new Vector3(0, 0, 1))).toBeLessThan(0.12);
      expect(projected(first)).toBeGreaterThan(0.94);
      const center = position(`${side}MiddleProximal`);
      const other = position(side === "left" ? "rightHand" : "leftHand");
      expect(first.dot(other.sub(center))).toBeLessThan(0);
      expect(first.dot(position("hips").sub(center))).toBeLessThan(0);
      for (const pose of ["open", "peace", "fist"] as const) {
        applyFingerRotations(vrm, createStudioVrmHandPose(side, pose));
        vrm.update(0);
        vrm.scene.updateMatrixWorld(true);
        const next = direction(vrm.scene, side);
        expect(first.dot(next)).toBeGreaterThan(0.999);
        if (pose === "fist") {
          // 접힌 중지 끝은 손바닥 쪽이다. 좌우 모두 손등 카메라에서 멀어져야 한다.
          const inward = position(`${side}MiddleDistal`).sub(center).normalize();
          expect(next.dot(inward)).toBeLessThan(-0.8);
        }
      }
    }
  });

  it("원고의 손등을 향해 돌린 뒤 얼굴은 원래 각도로 맞추고, 수동 회전은 존중한다", async () => {
    const vrm = await load("sample", "sample-vrm");
    const { characters: [source] } = createStudioShared3dSceneSession([{
      elementId: "lead", scene: createStudioVrmSceneDocument(), label: "루미",
      stageTransform: { position: [0, 0, 0], rotationY: 0 },
    }]);
    if (!source) throw new Error("원고 누락");
    const camera = new PerspectiveCamera();
    const group = new Group().add(vrm.scene);
    vrm.scene.userData.studioShared3dCharacterElementId = source.elementId;
    new Scene().add(group, camera);
    const view: StudioBg3dCameraSettings = {
      position: [0, 1, 4], target: [0, 1, 0], fovDegrees: 39, nearClip: 0.08,
      projection: "perspective", lensShift: [0.015, -0.02], up: [0, 1, 0],
    };
    const host = (current = view) => createHost({
      captureRef: { current: { camera } }, effectiveSelectedSharedCharacter: source,
      effectiveSelectedSharedCharacterElementId: source.elementId, sharedCharacters: [source],
      sharedCharacterStatuses: { [source.runtimeKey]: "ready" }, sharedCharacterCaptureElementIds: [source.elementId],
      viewportApiRef: { current: { readFramingState: () => ({ view: current, viewportAspect: 1.4 }) } },
    });
    const axis = (c: StudioBg3dCameraSettings) => new Vector3(...c.position).sub(new Vector3(...c.target)).normalize();
    const h = host();
    const failed = (reason: string) => ({ ok: false, reason });
    expect(resolveStageActorDetail(h, "leftHand")).toEqual(failed("loading"));
    expect(resolveStageActorDetail({ ...h, sharedCharacterCaptureElementIds: [] }, "leftHand")).toEqual(failed("hidden"));
    expect(resolveStageActorDetail({ ...h, sharedCharacterStatuses: { [source.runtimeKey]: "unavailable" } }, "leftHand"))
      .toEqual(failed("unavailable"));
    expect(resolveStageActorDetail({ ...h, sharedCharacters: [{ ...source, placementHash: "sha256:stale" }] }, "leftHand"))
      .toEqual(failed("selection"));
    const remove = registerStudioSixPassActor(group, source);
    try {
      const side = resolveStageActorDetail(h, "sideView");
      if (!side.ok) throw new Error(side.reason);
      expect(axis(side.camera).y).toBeCloseTo(Math.sin(Math.PI / 15), 7);
      const close = resolveStageActorDetail(h, "leftHand", { handView: true });
      if (!close.ok) throw new Error(close.reason);
      expect(close.original).toEqual(view);
      expect(axis(close.camera).dot(direction(vrm.scene, "left"))).toBeCloseTo(1, 7);
      const previous = { before: close.original, after: close.camera };
      for (const shot of ["figure", "headshot", "rightHand"] as const) {
        const normal = resolveStageActorDetail(host(close.camera), shot, { handView: false, previous });
        if (!normal.ok) throw new Error(normal.reason);
        expect(axis(normal.camera).distanceTo(axis(view))).toBeLessThan(1e-7);
      }
      const manual = { ...view, position: [1, 1.5, 4] as const };
      const moved = resolveStageActorDetail(host(manual), "headshot", { handView: true, previous });
      if (!moved.ok) throw new Error(moved.reason);
      expect(axis(moved.camera).distanceTo(axis(manual))).toBeLessThan(1e-7);
      const locked = resolveStageActorDetail(host({ ...view, twoPointLocked: true }), "rightHand", { handView: true });
      if (!locked.ok) throw new Error(locked.reason);
      expect(locked.camera.twoPointLocked).toBe(true);
      expect(axis(locked.camera).y).toBeCloseTo(0, 7);
      expect(axis(locked.camera).x).toBeLessThan(-0.7);
      expect(axis(view).z).toBe(1);
    } finally {
      remove?.();
    }
  });

  it.each(["desktop", "mobile"] as const)("기본 인물 %s 스킨의 회전과 반사 배율에 맞춰 시점도 옮긴다", async profile => {
    const { root } = await loadStageActor("seoyun", profile);
    const skin = findStageWebtoonSkin(root);
    if (!skin) throw new Error("서윤 스킨 누락");
    const parent = new Group().add(root);
    parent.updateMatrixWorld(true);
    const original = sides.map(side => direction(skin.body, side));
    parent.position.set(3, -1, 0.5);
    parent.rotation.set(-0.2, 0.8, 0.3);
    parent.scale.set(-1.3, 1.3, 1.3);
    parent.updateMatrixWorld(true);
    const update = vi.spyOn(parent, "updateMatrixWorld");
    sides.forEach((side, i) => {
      const hand = original[i];
      if (!hand) throw new Error(side + " 손등 방향 누락");
      const expected = hand.transformDirection(parent.matrixWorld);
      expect(direction(root, side).distanceTo(expected)).toBeLessThan(1e-8);
    });
    expect(update).not.toHaveBeenCalled();
  });

  function fixture() {
    const root = new Group(), wrist = new Bone(), other = new Bone();
    const index = new Bone(), middle = new Bone(), ring = new Bone(), little = new Bone();
    root.add(wrist, other);
    wrist.add(index, middle, ring, little);
    index.position.set(0.3, 1, 0);
    middle.position.set(0.1, 1, 0);
    ring.position.set(-0.1, 1, 0);
    little.position.set(-0.3, 1, 0);
    other.position.set(-2, 1, 0);
    const bones = new Map([
      ["leftHand", wrist], ["leftIndexProximal", index], ["leftMiddleProximal", middle],
      ["leftRingProximal", ring], ["leftLittleProximal", little], ["rightHand", other],
    ]);
    rememberStagePortraitRig(root, { getRawBoneNode: key => bones.get(key) ?? null });
    root.updateMatrixWorld(true);
    return { root, wrist, other, index, middle, little, bones };
  }

  it("다른 손 쪽을 피하고 손등 바로 앞이 막히면 현재 구도를 유지할 수 있게 한다", () => {
    const { root, other, middle } = fixture();
    const view = direction(root, "left");
    expect(view.z).toBeGreaterThan(0.94);
    other.position.copy(middle.position).add(new Vector3(1, 0, 0.2));
    root.updateMatrixWorld(true);
    expect(direction(root, "left").dot(new Vector3(1, 0, 0.2))).toBeLessThan(1e-7);
    other.position.copy(middle.position).add(view);
    root.updateMatrixWorld(true);
    expect(readStageHandViewDirection(root, "left")).toBeNull();
  });

  it("다른 손에 연결되거나 뒤바뀐 첫마디, 퇴화·비유한 좌표를 거부한다", () => {
    for (const change of ["missing", "foreign", "reversed", "flat", "nan"]) {
      const { root, index, other, little, bones } = fixture();
      if (change === "missing") bones.delete("leftMiddleProximal");
      if (change === "foreign") other.add(index);
      if (change === "reversed") bones.set("leftIndexProximal", little).set("leftLittleProximal", index);
      if (change === "flat") index.position.copy(little.position);
      if (change === "nan") index.position.x = NaN;
      root.updateMatrixWorld(true);
      expect(readStageHandViewDirection(root, "left"), change).toBeNull();
    }
  });
});
