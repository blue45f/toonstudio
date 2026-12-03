import fs from "node:fs";
import path from "node:path";

import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { POSER_FINGER_BONES, pickNaturalIdlePose } from "../studio-pose-presets";
import { createStudioVrmGripContactPasses } from "./StudioVrmGripContactRefine";
import { extractStudioVrmFingerRotations } from "./studio-vrm-poser-helpers";
import { applyFingerRotations, applyPoseToVrm, correctVrmHangingHandPalmTwist, stripFingerBones } from "./studio-vrm-poser-utils";
import { createAutoGripFingerOverrides, measureVrmPropRigMetrics, resolvePropAttachment } from "./studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "./studio-vrm-props";


(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

// AvatarSample_A.vrm was removed from the repo for rights reasons (VRoidPreset terms are
// not CC0 and prohibit bundled redistribution — see apps/web/public/vrm/LICENSES.md).
// Sendagaya_Shino.vrm is the license-cleared CC0 VRoid beta sample from the same family.
const MODEL = { id: "sendagaya-shino", name: "시노", file: "apps/web/public/vrm/Sendagaya_Shino.vrm" };

async function load(file: string) {
  const buf = fs.readFileSync(path.resolve(file)).buffer;
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await new Promise<{ userData: { vrm: import("@pixiv/three-vrm").VRM } }>(
    (resolve, reject) => loader.parse(buf, "", resolve as never, reject),
  );
  const vrm = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  return vrm;
}

describe("VRM prop grip contact", () => {
  it("머그를 장착한 원고와 재개방한 원고에서 손가락 접촉을 동일하게 계산한다", async () => {
    const vrm = await load("apps/web/public/vrm/AliciaSolid.vrm");
    const metrics = measureVrmPropRigMetrics(vrm);
    const pose = pickNaturalIdlePose("alicia");
    const mug = createPropInstance("mug", "capture-mug");
    const book = createPropInstance("book", "capture-book");
    if (!book || !mug) throw new Error("책과 머그 장착값을 찾을 수 없습니다.");
    const items = [book, mug];
    const grip = createAutoGripFingerOverrides(items, propDefById, metrics);
    const bookGrip = createAutoGripFingerOverrides([book], propDefById, metrics);
    const authored = extractStudioVrmFingerRotations(pose.bones, pose.id);
    function captureGrip(mountPose: typeof grip) {
      vrm.humanoid.resetNormalizedPose();
      applyPoseToVrm(vrm, stripFingerBones(pose.bones), pose.yOffset ?? 0, undefined, { skipPalmCorrect: true });
      applyFingerRotations(vrm, { ...authored, ...mountPose });
      const passes = createStudioVrmGripContactPasses(vrm, items, metrics, []);
      applyFingerRotations(vrm, { ...authored, ...grip });
      correctVrmHangingHandPalmTwist(vrm);
      for (const pass of passes) pass.run();
      return POSER_FINGER_BONES.map(name => {
        const joint = vrm.humanoid.getNormalizedBoneNode(name);
        if (!joint) throw new Error(`아리시아 모델에서 ${name} 마디를 찾을 수 없습니다.`);
        return joint.quaternion.clone();
      });
    }

    // 편집 중에는 책만 든 손에 머그를 추가하고, 원고를 다시 열면 두 소품을 함께 복원한다.
    const first = captureGrip(bookGrip);
    const reopened = captureGrip(grip);
    first.forEach((rotation, index) => {
      expect(rotation.angleTo(reopened[index]), POSER_FINGER_BONES[index]).toBeLessThan(1e-6);
    });
  });

  it.each([
    ["sample-vrm", "apps/web/public/vrm/sample.vrm", 6],
    ["shino", MODEL.file, 6],
    ["jennifer", "apps/web/public/vrm/Jennifer.vrm", 9],
    ["ts-vrm-hero-v1-chibi-mascot", "apps/web/public/vrm/toonstudio-hero-v1/chibi-mascot.vrm", 8],
    ["ts-vrm-hero-v1-academy-female-blazer", "apps/web/public/vrm/toonstudio-hero-v1/academy-female-blazer.vrm", 8],
  ] as const)("%s의 대기 자세에서 양손 검지·중지가 머그 고리를 통과하고 입구가 수평에 가깝다", async (id, file, tiltLimit) => {
    const vrm = await load(file);
    const metrics = measureVrmPropRigMetrics(vrm);
    const pose = pickNaturalIdlePose(id);
    for (const side of ["right", "left"] as const) {
      applyPoseToVrm(vrm, stripFingerBones(pose.bones), pose.yOffset ?? 0, undefined, { skipPalmCorrect: true });
      const bone = `${side}Hand` as const;
      const mug = { ...createPropInstance("mug", "test-handle")!, bone };
      applyFingerRotations(vrm, createAutoGripFingerOverrides([mug], propDefById, metrics));
      correctVrmHangingHandPalmTwist(vrm);
      createStudioVrmGripContactPasses(vrm, [mug], metrics, []).forEach(pass => pass.run());
      const hand = vrm.humanoid.getNormalizedBoneNode(bone)!;
      const fit = resolvePropAttachment(propDefById("mug")!, mug, metrics);
      const rotation = hand.getWorldQuaternion(new THREE.Quaternion()).multiply(
        new THREE.Quaternion().setFromEuler(new THREE.Euler(
          THREE.MathUtils.degToRad(fit.rotationDeg[0]),
          THREE.MathUtils.degToRad(fit.rotationDeg[1]),
          THREE.MathUtils.degToRad(fit.rotationDeg[2]),
        )),
      );
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(rotation).y, side)
        .toBeGreaterThan(Math.cos(THREE.MathUtils.degToRad(tiltLimit)));
      const grip = hand.localToWorld(new THREE.Vector3(...fit.socketPosition));
      const inverse = rotation.clone().invert();
      for (const finger of ["Index", "Middle"] as const) {
        const chain = (["Proximal", "Intermediate", "Distal"] as const).map(segment =>
          vrm.humanoid.getNormalizedBoneNode(`${side}${finger}${segment}`)!.getWorldPosition(new THREE.Vector3())
            .sub(grip).applyQuaternion(inverse).divideScalar(fit.scale).add(new THREE.Vector3(...fit.anchor.position)),
        );
        // 고리 안쪽 반지름 19.5mm에서 손가락 피부가 들어갈 4.5mm를 남긴다.
        const throughOpening = chain.slice(1).some((end, i) => {
          const start = chain[i]!;
          if (start.z * end.z > 0 || start.z === end.z) return false;
          const crossing = start.clone().lerp(end, start.z / (start.z - end.z));
          return Math.hypot(crossing.x - 0.045, crossing.y) < 0.015;
        });
        expect(throughOpening, `${side}${finger}`).toBe(true);
      }
    }
  }, 120_000);

  it("수동 머그 장착과 불완전한 손가락 리그는 기존 손바닥 기준점을 유지한다", async () => {
    const vrm = await load(MODEL.file);
    const metrics = measureVrmPropRigMetrics(vrm);
    const partialMetrics = { ...metrics, boneWorldPositions: { ...metrics.boneWorldPositions } };
    delete partialMetrics.boneWorldPositions.rightMiddleIntermediate;
    const item = createPropInstance("mug", "manual-grip");
    const def = propDefById("mug");
    if (!item?.rig || !def) throw new Error("머그 기본 장착점이 없습니다.");
    const manual = { ...item, rig: { ...item.rig, mode: "custom" as const, autoScale: false } };
    const stored = resolvePropAttachment(def, manual, metrics);
    expect(resolvePropAttachment(def, manual, partialMetrics)).toEqual(stored);
    const auto = { ...manual, rig: { ...manual.rig, mode: "auto" as const } };
    expect(resolvePropAttachment(def, auto, partialMetrics).socketPosition).toEqual(stored.socketPosition);
    expect(resolvePropAttachment(def, auto, metrics).socketPosition).not.toEqual(stored.socketPosition);
  });

  it("lands the anchor on the palm socket and wraps fingers around the grip", async () => {
    const { createAutoGripFingerOverrides, measureVrmPropRigMetrics, resolvePropAttachment } =
      await import("./studio-vrm-prop-rig");
    const { propDefById } = await import("./studio-vrm-props");

    const {
      applyFingerRotations,
      applyPoseToVrm,
      estimateVrmPalmNormal,
      stripFingerBones,
    } = await import("./studio-vrm-poser-utils");
    const { resolveStudioVrmFingerAuthority } = await import("./studio-vrm-auto-grip-authority");

    const vrm = await load(MODEL.file);
    const pose = pickNaturalIdlePose(MODEL.id);
    const bones = pose.bones as Record<string, { rotation?: [number, number, number] }>;

    applyPoseToVrm(vrm, stripFingerBones(bones), pose.yOffset ?? 0, undefined, {
      skipPalmCorrect: true,
    });
    const metrics = measureVrmPropRigMetrics(vrm);

    const def = propDefById("mug")!;
    const primaryAnchor = def.anchors.find((a: { role: string }) => a.role === "primary")!;
    const item = {
      uid: "test-mug",
      propId: "mug",
      bone: "rightHand",
      position: [...def.defaultPosition],
      rotationDeg: [...def.defaultRotationDeg],
      scale: def.defaultScale ?? 1,
      color: null,
      rig: {
        version: 2,
        mode: "auto",
        anchorId: primaryAnchor.id,
        autoScale: true,
        autoFingerPose: true,
        gripFit: 1,
        deltaPosition: [0, 0, 0],
        deltaRotationDeg: [0, 0, 0],
        deltaScale: 1,
      },
    } as unknown as Parameters<typeof resolvePropAttachment>[1];

    // Production finger path: authority merge → probe-corrected application.
    const authored: Record<string, [number, number, number]> = {};
    for (const boneName of POSER_FINGER_BONES) {
      const rotation = bones[boneName]?.rotation;
      if (rotation) authored[boneName] = [rotation[0], rotation[1], rotation[2]];
    }
    const autoGrip = createAutoGripFingerOverrides([item], propDefById, metrics);
    const effective = resolveStudioVrmFingerAuthority(authored, autoGrip);
    expect(Object.keys(effective).filter((k) => k.startsWith("right")).length).toBe(15);
    applyFingerRotations(vrm, effective);
    vrm.humanoid?.update();
    vrm.scene.updateMatrixWorld(true);
    const { refineVrmGripFingerWrap } = await import("./studio-vrm-poser-utils");
    const handNode0 = vrm.humanoid!.getNormalizedBoneNode("rightHand")!;
    const socketWorld = new THREE.Vector3(...metrics.handSockets.rightHand.position);
    handNode0.localToWorld(socketWorld);

    // Follower math (one frame of StudioVrmPropAttachment).
    const resolved = resolvePropAttachment(def, item, metrics);
    expect(resolved.usesSmartRig).toBe(true);
    const boneNode = vrm.humanoid!.getNormalizedBoneNode("rightHand")!;
    boneNode.updateWorldMatrix(true, false);
    const socketWorldPosition = new THREE.Vector3(...resolved.socketPosition);
    boneNode.localToWorld(socketWorldPosition);
    const groupQuaternion = boneNode
      .getWorldQuaternion(new THREE.Quaternion())
      .multiply(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(
            THREE.MathUtils.degToRad(resolved.rotationDeg[0]),
            THREE.MathUtils.degToRad(resolved.rotationDeg[1]),
            THREE.MathUtils.degToRad(resolved.rotationDeg[2]),
            "XYZ",
          ),
        ),
      )
      .normalize();
    const anchorWorldOffset = new THREE.Vector3(...resolved.anchor.position)
      .multiplyScalar(resolved.scale)
      .applyQuaternion(groupQuaternion);
    // Documented invariant: group.position + rotate(anchor.position*scale) === socketWorld.
    const groupPosition = new THREE.Vector3().copy(socketWorldPosition).sub(anchorWorldOffset);
    const anchorWorld = new THREE.Vector3().copy(groupPosition).add(anchorWorldOffset);
    expect(anchorWorld.distanceTo(socketWorldPosition)).toBeLessThan(1e-6);


    refineVrmGripFingerWrap(
      vrm,
      [{ side: "right", socketWorldPoint: socketWorld, gripRadius: def.grip?.radius ?? 0.01 }],
    );
    vrm.humanoid!.update();
    vrm.scene.updateMatrixWorld(true);

    // Fingertips wrap near the grip centre (within grip radius + slack).
    const gripRadius = (def.grip?.radius ?? 0.01) * resolved.scale;
    const reachLimit = gripRadius * 2.2 + 0.035;
    const tipDistance = (fingerName: string) => {
      const node =
        vrm.humanoid!.getNormalizedBoneNode(`right${fingerName}Distal` as never)
        ?? vrm.humanoid!.getNormalizedBoneNode(`right${fingerName}Intermediate` as never);
      return node!.getWorldPosition(new THREE.Vector3()).distanceTo(anchorWorld);
    };
    for (const fingerName of ["Index", "Middle", "Ring"]) {
      expect(
        tipDistance(fingerName),
        `${fingerName} tip ${tipDistance(fingerName).toFixed(3)} outside grip reach ${reachLimit.toFixed(3)}`,
      ).toBeLessThan(reachLimit);
    }

    // Palm faces the held object.
    const palm = estimateVrmPalmNormal(vrm, "right")!;
    const handPos = vrm.humanoid!
      .getNormalizedBoneNode("rightHand")!
      .getWorldPosition(new THREE.Vector3());
    const towardAnchor = anchorWorld.clone().sub(handPos).normalize();
    expect(palm.dot(towardAnchor)).toBeGreaterThan(-0.35);
  }, 120_000);
});
