import { BufferGeometry, Euler, Float32BufferAttribute, Group, MathUtils, Mesh, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmBeanieContact } from "./studio-vrm-beanie-contact";
import { resolvePropAttachment, sanitizeVrmPropRigMetrics } from "./studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "./studio-vrm-props";

function fixture() {
  const raw = sanitizeVrmPropRigMetrics({});
  const metrics = { ...raw, head: 0.18, faceSocket: {
    ...raw.faceSocket, surfaceMeasured: true, surfaceCrownHeight: 0.22, beanieRimLift: 0.026,
  } };
  const item = createPropInstance("beanie", "winter"), def = propDefById("beanie");
  if (!def || !item?.rig) throw new Error("비니 자동 리그 누락");
  const head = new Group(), attachment = new Group(), hair = new Group();
  head.add(attachment);
  attachment.userData.toonSpectrumAvatarForge = true;
  attachment.add(hair);
  const neutral = resolvePropAttachment(def, item, metrics);
  hair.position.set(...neutral.socketPosition);
  hair.rotation.copy(new Euler(...neutral.rotationDeg.map(MathUtils.degToRad)));
  hair.scale.setScalar(neutral.scale);
  function pose() {
    const group = new Group();
    hair.getWorldPosition(group.position);
    hair.getWorldQuaternion(group.quaternion);
    group.scale.setScalar(neutral.scale);
    return group;
  }
  return { item, rig: item.rig, def, metrics, pose, head, attachment, hair };
}

function shapedHair(top: number) {
  const points = [0, top, 0];
  for (let i = 0; i < 64; i++) {
    const angle = i * Math.PI / 32;
    points.push(0.093 * Math.cos(angle), -0.04, 0.005 + 0.107 * Math.sin(angle));
  }
  const mesh = new Mesh(new BufferGeometry().setAttribute("position", new Float32BufferAttribute(points, 3)));
  mesh.userData.toonstudioComponent = "hair";
  return mesh;
}

describe("창작 헤어 위의 비니", () => {
  it("짧은 모발이 완성되면 한 번만 둘레를 재고 머리를 돌리거나 헤어를 바꿔도 보정이 쌓이지 않는다", () => {
    const { item, def, head, metrics, pose, attachment, hair } = fixture();
    const adjust = createStudioVrmBeanieContact(head, def, item, metrics);
    if (!adjust) throw new Error("안착점 누락");
    const first = pose();
    adjust(first);
    expect(first.scale).toEqual(pose().scale);
    const short = shapedHair(0.043), bun = shapedHair(0.12);
    const read = vi.spyOn(short.geometry, "getAttribute");
    try {
      hair.add(short);
      const fitted = pose();
      adjust(fitted);
      expect(fitted.scale.x).toBeGreaterThan(1.1);
      expect(fitted.scale.y).toBeCloseTo(0.74, 2);
      expect(fitted.scale.z).toBeCloseTo(1.24, 2);
      const offset = fitted.position.clone().sub(first.position).applyQuaternion(first.quaternion.clone().invert());
      expect(offset.y).toBeCloseTo(-0.024, 5);
      expect(offset.z).toBeCloseTo(0.005, 5);
      head.position.set(1, 3, 2);
      head.rotation.set(0.45, 1.12, 0.04);
      const turned = pose(), ref = pose();
      adjust(turned);
      expect(turned.scale).toEqual(fitted.scale);
      expect(turned.position.distanceTo(ref.localToWorld(offset))).toBeLessThan(1e-6);
      expect(read).toHaveBeenCalledTimes(1);
      attachment.remove(hair).add(new Group().add(bun));
      const replacement = attachment.children[0];
      replacement.position.copy(hair.position);
      replacement.quaternion.copy(hair.quaternion);
      replacement.scale.copy(hair.scale);
      const untouched = new Group();
      adjust(untouched);
      expect(untouched.scale).toEqual(new Vector3(1, 1, 1));
    } finally {
      read.mockRestore();
      for (const mesh of [short, bun]) {
        mesh.geometry.dispose();
        if (!Array.isArray(mesh.material)) mesh.material.dispose();
      }
    }
  });

  it("수동 배치와 실측되지 않은 기본 머리에는 추가 변환을 적용하지 않는다", () => {
    const { head, def, item, rig, metrics } = fixture();
    expect(createStudioVrmBeanieContact(head, def, { ...item, rig: { ...rig, mode: "custom" } }, metrics)).toBeNull();
    expect(createStudioVrmBeanieContact(head, def, { ...item, rig: { ...rig, autoScale: false } }, metrics)).toBeNull();
    expect(createStudioVrmBeanieContact(head, def, item, {
      ...metrics, faceSocket: { ...metrics.faceSocket, surfaceMeasured: false },
    })).toBeNull();
  });
});
