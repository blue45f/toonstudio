import { Bone, BoxGeometry, CylinderGeometry, Euler, Group, MathUtils, Mesh, MeshStandardMaterial, Quaternion, Scene, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createStudioVrmBeanieContact } from "./studio-vrm-beanie-contact";
import { createStudioVrmLinkedWornPropCheck } from "./studio-vrm-linked-appearance-prop-check";
import { HAIR_CLIP_ANCHORS } from "./studio-vrm-prop-anchors";
import { DEFAULT_VRM_PROP_RIG_METRICS, resolvePropAttachment, scaleVrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createStudioVrmSmartPropPose } from "./studio-vrm-smart-prop-pose";
import { createPropInstance, propDefById } from "./studio-vrm-props";

import type { VRM } from "@pixiv/three-vrm";

function outfit(id: string, manual = false, measureHair = false) {
  const instance = createPropInstance(id, "worn");
  const definition = propDefById(id);
  if (!instance?.rig || !definition) throw new Error("소품 정의가 필요합니다.");
  instance.rig.deltaPosition = [0.012, 0.001, 0.015];
  instance.rig.deltaRotationDeg = [6, -15, 9];
  instance.rig.deltaScale = 0.94;
  if (manual) {
    delete instance.rig;
    instance.position = [0.1, -0.02, 0.03];
    instance.rotationDeg = [16, 22, -9];
    instance.scale = 1.1;
  }
  const body = scaleVrmPropRigMetrics(DEFAULT_VRM_PROP_RIG_METRICS, { height: 1.08, width: 0.89 });
  const metrics = measureHair ? { ...body, head: 0.18, faceSocket: {
    ...body.faceSocket, surfaceMeasured: true, surfaceCrownHeight: 0.22, beanieRimLift: 0.026,
  } } : body;
  const binding = resolvePropAttachment(definition, instance, metrics);
  const stage = new Scene();
  const scene = new Group();
  scene.visible = false;
  scene.position.set(-0.64, 0.042, 0.32);
  scene.rotation.y = 0.6;
  if (!measureHair) scene.scale.set(0.89, 1.08, 0.89);
  const bone = new Bone();
  bone.position.set(-0.02, 1.35, 0.008);
  bone.rotation.set(0.16, -0.3, 0.02);
  scene.add(bone);
  const follower = new Group();
  follower.visible = false;
  stage.add(scene, follower);
  const object = new Group();
  const material = new MeshStandardMaterial({ color: instance.color ?? "#ffffff" });
  material.userData.toonspectrum_tintable = instance.color !== null;
  const mesh = new Mesh(new BoxGeometry(0.02, 0.03, 0.04), material);
  object.add(mesh);
  const [x, y, z] = binding.rotationDeg;
  const rotation = new Quaternion().setFromEuler(new Euler(
    MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z),
  ));
  if (manual) {
    bone.add(object);
    object.position.set(...instance.position);
    object.quaternion.copy(rotation);
    object.scale.setScalar(instance.scale);
  } else {
    follower.add(object);
    follower.quaternion.copy(bone.getWorldQuaternion(new Quaternion())).multiply(rotation).normalize();
    follower.scale.setScalar(binding.scale);
    follower.position.copy(bone.localToWorld(new Vector3(...binding.socketPosition)))
      .sub(new Vector3(...binding.anchor.position).multiplyScalar(binding.scale).applyQuaternion(follower.quaternion));
  }
  const vrm = { scene, humanoid: { getNormalizedBoneNode: (name: string) => name === instance.bone ? bone : null } } as unknown as VRM;
  const check = () => createStudioVrmLinkedWornPropCheck({
    vrm, instance, metrics, object, follower: manual ? null : follower,
  });
  return {
    check, bone, object, scene, follower, mesh, material, instance, definition, metrics,
    release() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

describe("공유 장면 캐릭터의 실제 착용 소품", () => {
  it.each(["glasses", "ribbon", "tiara", "hairpin_painted_v1", "backpack"])(
    "%s 장착을 비균일 체형·캐릭터 회전·수동 보정까지 반영한 월드 좌표로 확인한다", (id) => {
      const input = outfit(id);
      try {
        const verify = input.check();
        expect(verify()).toBe(true);
        input.scene.visible = true;
        expect(verify()).toBe(false);
        input.follower.visible = true;
        expect(verify()).toBe(true);
        const scale = input.follower.scale.clone();
        input.follower.scale.y *= 0.8;
        expect(verify()).toBe(false);
        input.follower.scale.copy(scale);
        input.follower.position.x += 0.005;
        expect(verify()).toBe(false);
        input.follower.position.x -= 0.005;
        expect(verify()).toBe(true);
        input.follower.rotateY(0.02);
        expect(verify()).toBe(false);
      } finally {
        input.release();
      }
    },
  );

  it("짧은 머리의 비니는 수동 조절 뒤에도 모발에 맞춘 경사와 축별 배율을 확인한다", () => {
    const { check, instance, definition, metrics, bone, follower, material, release } = outfit("beanie", false, true);
    if (!instance.rig) throw new Error("비니의 자동 부착 정보가 없어요.");
    const crown = new Group(), hair = new Group();
    crown.userData.toonSpectrumAvatarForge = true;
    const ring = new Mesh(new CylinderGeometry(0.093, 0.093, 0.083, 64), material);
    ring.userData.toonstudioComponent = "hair";
    ring.scale.z = 0.107 / 0.093;
    ring.position.set(0, 0.0015, 0.005);
    hair.add(ring);
    crown.add(hair);
    const neutral = resolvePropAttachment(definition, { ...instance, rig: {
      ...instance.rig, deltaPosition: [0, 0, 0], deltaRotationDeg: [0, 0, 0], deltaScale: 1,
    } }, metrics);
    hair.position.set(...neutral.socketPosition);
    hair.rotation.copy(new Euler(...neutral.rotationDeg.map(MathUtils.degToRad)));
    hair.scale.setScalar(neutral.scale);
    const fit = createStudioVrmBeanieContact(bone, definition, instance, metrics);
    try {
      if (!fit) throw new Error("비니의 머리 맞춤 설정이 없어요.");
      const verify = check();
      expect(verify()).toBe(true);
      const plain = follower.clone(false);
      bone.add(crown);
      expect(verify()).toBe(false);
      fit(follower);
      expect(follower.quaternion.angleTo(plain.quaternion)).toBeCloseTo(MathUtils.degToRad(5), 5);
      expect(follower.scale.y).toBeLessThan(follower.scale.x);
      expect(verify()).toBe(true);
      const fitted = follower.clone(false);
      follower.position.x += 0.003;
      expect(verify()).toBe(false);
      follower.position.copy(fitted.position);
      follower.rotateX(0.01);
      expect(verify()).toBe(false);
      follower.quaternion.copy(fitted.quaternion);
      follower.scale.z *= 0.98;
      expect(verify()).toBe(false);
      follower.scale.copy(fitted.scale);
      expect(verify()).toBe(true);
      bone.remove(crown);
      expect(verify()).toBe(false);
      follower.copy(plain, false);
      expect(verify()).toBe(true);
    } finally {
      ring.geometry.dispose();
      release();
    }
  });

  it("오른쪽 별달 핀은 옆머리를 향한 8도 보정까지 확인하고 머리 회전도 따라간다", () => {
    const { check, instance, definition, metrics, bone, scene, object, follower, release } = outfit("lunarHairClip", false, true);
    try {
      if (!instance.rig) throw new Error("핀의 부착 정보가 없어요.");
      instance.rig.anchorId = HAIR_CLIP_ANCHORS.right;
      const attachment = resolvePropAttachment(definition, instance, metrics);
      const place = createStudioVrmSmartPropPose(scene, bone, object, definition, instance, metrics);
      const verify = check();
      place(follower, attachment);
      const base = bone.getWorldQuaternion(new Quaternion()).multiply(
        new Quaternion().setFromEuler(new Euler(...attachment.rotationDeg.map(MathUtils.degToRad))),
      );
      expect(base.angleTo(follower.quaternion)).toBeCloseTo(MathUtils.degToRad(8), 5);
      expect(verify()).toBe(true);
      bone.rotateY(0.3);
      expect(verify()).toBe(false);
      place(follower, attachment);
      expect(verify()).toBe(true);
      follower.rotateY(MathUtils.degToRad(8));
      expect(verify()).toBe(false);
    } finally {
      release();
    }
  });

  it("착용 메시가 숨겨지거나 분리되고, 색이 다르거나 틴트용 재질이 사라지면 승인하지 않는다", () => {
    const input = outfit("glasses");
    try {
      const verify = input.check();
      expect(verify()).toBe(true);
      input.mesh.visible = false;
      expect(verify()).toBe(false);
      input.mesh.visible = true;
      input.material.userData.toonspectrum_tintable = false;
      expect(input.check()()).toBe(false);
      input.material.userData.toonspectrum_tintable = true;
      input.material.color.set("#ff0000");
      expect(input.check()()).toBe(false);
      expect(verify()).toBe(false);
      input.mesh.removeFromParent();
      expect(input.check()()).toBe(false);
    } finally {
      input.release();
    }
  });

  it("본에 직접 붙인 수동 착용물은 원고의 로컬 위치·방향·배율과 실제 본이 일치해야 한다", () => {
    const input = outfit("cap", true);
    try {
      const verify = input.check();
      expect(verify()).toBe(true);
      input.object.position.z += 0.01;
      expect(verify()).toBe(false);
      input.object.position.z -= 0.01;
      expect(verify()).toBe(true);
      input.bone.removeFromParent();
      expect(verify()).toBe(false);
    } finally {
      input.release();
    }
  });
});
