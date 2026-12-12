// @vitest-environment jsdom
import { VRM, VRMHumanoid } from "@pixiv/three-vrm";
import { cleanup, render } from "@testing-library/react";
import { Bone, BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CameraDirector } from "./StudioVrmCameraDirector";

interface Frame {
  camera: PerspectiveCamera;
  controls: OrbitControls;
  size: { width: number; height: number };
}

const fiber = vi.hoisted(() => ({
  state: {},
  step(_state: Frame): void { throw new Error("카메라 프레임이 등록되지 않았습니다."); },
}));
vi.mock("@react-three/fiber", () => ({
  useThree: (select: (state: unknown) => unknown) => select(fiber.state),
  useFrame: (step: typeof fiber.step) => { fiber.step = step; },
}));
afterEach(cleanup);

function viewport(presetId = "front", width = 848, height = 470) {
  const scene = new Group();
  const joint = (x: number, y: number) => {
    const node = new Bone();
    node.position.set(x, y, 0);
    scene.add(node);
    return { node };
  };
  const rightHand = joint(-0.3, 0.8);
  const humanoid = new VRMHumanoid({
    hips: joint(0, 0.8), spine: joint(0, 1), head: joint(0, 1.48),
    rightUpperArm: joint(-0.2, 1.3), rightLowerArm: joint(-0.3, 1.05), rightHand,
    leftUpperArm: joint(0.2, 1.3), leftLowerArm: joint(0.3, 1.05), leftHand: joint(0.3, 0.8),
    rightUpperLeg: joint(-0.1, 0.8), rightLowerLeg: joint(-0.1, 0.4), rightFoot: joint(-0.1, 0.05),
    leftUpperLeg: joint(0.1, 0.8), leftLowerLeg: joint(0.1, 0.4), leftFoot: joint(0.1, 0.05),
  });
  const vrm = new VRM({ scene, humanoid, meta: { metaVersion: "1", name: "루미", authors: [], licenseUrl: "" } });
  const body = new Mesh(new BoxGeometry(0.5, 1.6, 0.25));
  body.position.y = 0.8;
  scene.add(body);
  rightHand.node.add(new Mesh(new BoxGeometry(0.08, 0.2, 0.08)));
  const camera = new PerspectiveCamera(30, width / height, 0.1, 20);
  const controls = new OrbitControls(camera);
  const state = { camera, controls, size: { width, height }, invalidate: vi.fn() };
  fiber.state = state;
  const measure = vi.spyOn(scene, "traverseVisible");
  const view = (poseId: string, locked = false, resetNonce = 0) => (
    <CameraDirector vrm={vrm} presetId={presetId} poseId={poseId} interactionLocked={locked} resetNonce={resetNonce} />
  );
  const panel = render(view("xp_idle_relax"));
  const pose = (...args: Parameters<typeof view>) => panel.rerender(view(...args));
  const step = () => {
    fiber.step(state);
    camera.updateMatrixWorld();
  };
  const frame = () => [
    ...camera.position.toArray(), ...camera.quaternion.toArray(), ...camera.up.toArray(),
    ...controls.target.toArray(), camera.fov, camera.zoom,
  ];
  step();
  return { camera, controls, hand: rightHand.node, measure, pose, step, state, frame };
}

const greeting = "xp_wave_greeting";

describe("캐릭터 작업실의 포즈별 전신 구도", () => {
  it.each([
    ["front", 848, 470], ["front", 357, 240], ["threeQuarter", 848, 470], ["fullBody", 357, 640],
  ] as const)("%s %d×%d에서 손을 올린 뒤 손끝과 발에 여백을 남긴다", (preset, width, height) => {
    const { camera, hand, measure, pose, step, state } = viewport(preset, width, height);
    expect(measure).toHaveBeenCalledTimes(1);
    pose(greeting);
    // 포즈가 실제 본에 전달된 다음에만 재측정해야 한다.
    hand.position.y = 2;
    const tip = new Vector3(-0.3, 2.1, 0);
    expect(tip.clone().project(camera).y).toBeGreaterThan(0.88);
    step();
    for (const point of [tip, new Vector3(0, 0, 0)]) {
      expect(Math.abs(point.project(camera).y)).toBeLessThanOrEqual(0.880001);
    }
    state.size.width += 10;
    pose(greeting);
    step();
    pose("manual-pose");
    step();
    pose("manual-ik");
    step();
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it.each(["회전", "이동", "렌즈", "줌"])("직접 조절한 %s 구도는 초기화 전까지 유지한다", (edit) => {
    const { camera, controls, hand, measure, pose, step, frame } = viewport();
    if (edit === "회전") camera.position.x += 0.1;
    if (edit === "이동") controls.target.y += 0.1;
    if (edit === "렌즈") camera.fov = 36;
    if (edit === "줌") camera.zoom = 1.2;
    const original = frame();
    hand.position.y = 2;
    pose(greeting);
    step();
    pose("xp_hands_on_hips");
    step();
    expect(frame()).toEqual(original);
    expect(measure).toHaveBeenCalledTimes(1);
    pose(greeting, false, 1);
    step();
    expect(measure).toHaveBeenCalledTimes(2);
    expect(new Vector3(-0.3, 2.1, 0).project(camera).y).toBeLessThanOrEqual(0.880001);
    hand.position.y = 0.8;
    pose("xp_idle_relax", false, 1);
    step();
    expect(measure).toHaveBeenCalledTimes(3);
  });

  it.each(["custom", "bust", "closeup", "inspectRightHand", "hairFront", "overShoulder"])(
    "포즈 변경이 저장된 컷과 부분 구도(%s)를 바꾸지 않는다", (preset) => {
      const { hand, measure, pose, step, frame } = viewport(preset);
      const original = frame();
      hand.position.y = 2;
      pose(greeting);
      step();
      expect(frame()).toEqual(original);
      expect(measure).toHaveBeenCalledTimes(preset === "custom" ? 0 : 1);
    },
  );

  it("캡처 잠금 중에는 기다렸다가 해제 뒤 최종 포즈를 한 번만 맞춘다", () => {
    const { hand, measure, pose, step, frame, state } = viewport();
    const original = frame();
    pose("xp_hands_on_hips", true);
    step();
    pose(greeting, true);
    hand.position.y = 2;
    step();
    expect(frame()).toEqual(original);
    expect(measure).toHaveBeenCalledTimes(1);
    state.invalidate.mockClear();
    pose(greeting);
    expect(state.invalidate).toHaveBeenCalledOnce();
    step();
    step();
    expect(frame()).not.toEqual(original);
    expect(measure).toHaveBeenCalledTimes(2);
  });
});
