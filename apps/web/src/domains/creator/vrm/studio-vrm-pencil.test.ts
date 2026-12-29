// @vitest-environment jsdom

import { MToonMaterial, VRM, VRMHumanoid } from "@pixiv/three-vrm";
import { cleanup, renderHook } from "@testing-library/react";
import { Bone, BufferGeometry, Color, Group, Mesh, Raycaster, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_VRM_PROP_RIG_METRICS, resolvePropAttachment } from "./studio-vrm-prop-rig";
import { createPropInstance, inspectVrmPropsDocumentForProjection, parseVrmProps, propDefById, serializeVrmProps } from "./studio-vrm-props";
import { createStudioVrmSmartPropPose } from "./studio-vrm-smart-prop-pose";
import { StudioVrmPropAttachment } from "./StudioVrmWardrobePropsProjection";

vi.mock("@react-three/fiber", async (original) => ({
  ...await original<typeof import("@react-three/fiber")>(),
  useFrame: () => undefined,
  // 이 기하·툰 재질 fixture는 실제 WebGL Canvas를 열지 않는다.
  useThree: (selector: (state: { gl: undefined }) => unknown) => selector({ gl: undefined }),
}));
afterEach(cleanup);

function attachPencil(color: string) {
  const scene = new Group();
  const joint = () => {
    const node = new Bone();
    scene.add(node);
    return { node };
  };
  const humanoid = new VRMHumanoid({
    hips: joint(), spine: joint(), head: joint(),
    rightUpperArm: joint(), rightLowerArm: joint(), rightHand: joint(),
    leftUpperArm: joint(), leftLowerArm: joint(), leftHand: joint(),
    rightUpperLeg: joint(), rightLowerLeg: joint(), rightFoot: joint(),
    leftUpperLeg: joint(), leftLowerLeg: joint(), leftFoot: joint(),
  });
  const vrm = new VRM({ scene, humanoid, meta: { metaVersion: "1", name: "연필 검수", authors: [], licenseUrl: "" } });
  const instance = createPropInstance("pencil", "writing");
  if (!instance?.rig) throw new Error("연필 부착 정보 누락");
  instance.color = color;
  instance.rig.deltaPosition = [0.003, -0.004, 0.001];
  const mounted: Object3D[] = [];
  renderHook(() => StudioVrmPropAttachment({
    vrm, instance, metrics: DEFAULT_VRM_PROP_RIG_METRICS,
    onProjectionMount: (_, object) => { mounted.push(object); },
  }));
  expect(instance.rig.deltaPosition).toEqual([0.003, -0.004, 0.001]);
  const root = mounted[0];
  expect(root.name).toBe("prop:pencil");
  expect(root.children).toHaveLength(1);
  const mesh = root.children[0];
  if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof BufferGeometry)) throw new Error("연필 메시 누락");
  return mesh;
}

describe("인물과 배경에서 함께 쓰는 연필", () => {
  it.each(["rightHand", "leftHand"] as const)("%s에 저장한 잡는 쪽과 수동 보정을 다시 열어도 유지한다", bone => {
    const item = createPropInstance("pencil", "writing");
    const def = propDefById("pencil");
    if (!item?.rig || !def) throw new Error("연필 부착 정보 누락");
    expect(item.rig.anchorId).toBe("writing-grip");
    const metrics = DEFAULT_VRM_PROP_RIG_METRICS;
    const hand = new Bone(), scene = new Group();
    scene.add(hand);
    const sign = bone === "rightHand" ? 1 : -1;
    const socket = new Vector3(...metrics.handSockets[bone].position).add(new Vector3(sign * 0.003, 0, 0));
    const origins: Vector3[] = [];
    for (const [anchorId, y] of [["primary", -0.060], ["writing-grip", 0.058]] as const) {
      const rig = {
        ...item.rig, anchorId, autoScale: false, autoFingerPose: false,
        deltaPosition: [0.003, 0, 0] as const, deltaRotationDeg: [0, 0, 5] as const,
      };
      const saved = serializeVrmProps([{ ...item, bone, rig }]);
      const [restored] = parseVrmProps(saved).items;
      expect(restored.rig).toEqual(rig);
      expect(inspectVrmPropsDocumentForProjection(saved)).toMatchObject({ status: "ready", document: { items: [restored] } });
      const group = new Group();
      const place = createStudioVrmSmartPropPose(scene, hand, null, def, restored, metrics);
      place(group, resolvePropAttachment(def, restored, metrics));
      expect(group.localToWorld(new Vector3(0, y, 0)).distanceTo(socket)).toBeLessThan(1e-8);
      expect(group.rotation.z).toBeCloseTo(-sign * 65 * Math.PI / 180, 8);
      origins.push(group.position);
    }
    // 접점 ID를 덮어쓰면 원래 지우개 쪽을 잡던 연필이 112.1mm 이동한다.
    expect(origins[0].distanceTo(origins[1])).toBeCloseTo(0.1121, 8);
  });

  it("접점이 누락된 원고는 지우개 쪽으로 복구하고 배경은 손상된 입력을 거부한다", () => {
    const item = createPropInstance("pencil", "stored");
    if (!item?.rig) throw new Error("연필 부착 정보 누락");
    const saved = { version: 2, items: [{ ...item, rig: { ...item.rig, anchorId: undefined } }] };
    expect(parseVrmProps(saved).items[0].rig?.anchorId).toBe("primary");
    expect(inspectVrmPropsDocumentForProjection(saved).status).toBe("rejected");
  });

  it("툰 재질을 입힌 뒤에도 하나의 메시와 재질에 도색, 금속, 지우개, 나무와 심 색이 남는다", () => {
    const mesh = attachPencil("#265bce");
    expect(mesh.children).toHaveLength(0);
    expect(mesh.geometry.groups).toHaveLength(0);
    expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
    expect(mesh.material).toBeInstanceOf(MToonMaterial);
    expect(mesh.material).toMatchObject({ vertexColors: true, ignoreVertexColor: false });
    const colors = mesh.geometry.getAttribute("color");
    const palette = new Set<string>();
    for (let i = 0; i < colors.count; i++) {
      palette.add(new Color(colors.getX(i), colors.getY(i), colors.getZ(i)).getHexString());
    }
    for (const hex of ["265bce", "d6e4f0", "ea827d", "f5cf9b", "42465a"]) expect(palette.has(hex), hex).toBe(true);
  });

  it("필기 접점에서 육각 단면이 손에 맞고 깎인 나무부터 흑연심까지 어긋나지 않는다", () => {
    const mesh = attachPencil("#fbbf24");
    const def = propDefById("pencil");
    expect(def?.anchors[0]).toMatchObject({ id: "writing-grip", position: [0, 0.058, 0], gripRadius: 0.005 });
    expect(def?.grip?.radius).toBe(0.005);
    const geometry = mesh.geometry;
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.y).toBeCloseTo(-0.070, 7);
    expect(geometry.boundingBox?.max.y).toBeCloseTo(0.101, 7);
    const radius = (y: number, angle: number) => {
      const outward = new Vector3(Math.cos(angle), 0, Math.sin(angle));
      const origin = outward.clone().multiplyScalar(0.02).setY(y);
      const hit = new Raycaster(origin, outward.negate()).intersectObject(mesh, false)[0];
      if (!hit) throw new Error(`연필 표면 누락 ${y}m`);
      return 0.02 - hit.distance;
    };
    for (let i = 0; i < 6; i++) {
      const corner = i * Math.PI / 3;
      expect(radius(0.058, corner + 0.0001)).toBeCloseTo(0.005, 6);
      expect(radius(0.058, corner + Math.PI / 6 + 0.0001)).toBeCloseTo(0.005 * Math.cos(Math.PI / 6), 6);
    }
    expect(radius(0.06999, 0.0001)).toBeCloseTo(0.005, 6);
    expect(radius(0.07001, 0.0001)).toBeLessThan(0.005);
    expect(radius(0.09399, 0.01)).toBeCloseTo(radius(0.09401, 0.01), 5);
    expect(radius(0.100, 0.01)).toBeLessThan(0.0002);
  });
});
