// @vitest-environment jsdom
import { VRM, VRMHumanoid } from "@pixiv/three-vrm";
import { cleanup, render } from "@testing-library/react";
import { Bone, BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findCameraPreset, studioVrmCaptureCameraIdentity } from "./studio-vrm-poser-helpers";
import { CameraDirector } from "./StudioVrmCameraDirector";
import { ViewportController } from "./StudioVrmViewportHelpers";

import type { StudioVrmCutCamera, ViewportApi } from "./StudioVrmPoserTypes";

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

function character(faceSign = 0) {
  const scene = new Group();
  const joint = (x: number, y: number) => {
    const node = new Bone();
    node.position.set(x, y, 0);
    scene.add(node);
    return { node };
  };
  const rightHand = joint(-0.3, 0.8);
  const leftHand = joint(0.3, 0.8);
  const rightLowerArm = joint(-0.3, 1.05);
  const finger = (wrist: Bone, y: number, z: number) => {
    const node = new Bone();
    node.position.set(0, y, z);
    wrist.add(node);
    return { node };
  };
  const head = joint(0, 1.48);
  const eye = (x: number) => {
    const node = new Bone();
    node.position.set(x * faceSign, 0.045, 0.065 * faceSign);
    head.node.add(node);
    return { node };
  };
  const humanoid = new VRMHumanoid({
    hips: joint(0, 0.8), spine: joint(0, 1), head,
    ...(faceSign ? { leftEye: eye(0.032), rightEye: eye(-0.032) } : {}),
    rightUpperArm: joint(-0.2, 1.3), rightLowerArm, rightHand,
    leftUpperArm: joint(0.2, 1.3), leftLowerArm: joint(0.3, 1.05), leftHand,
    rightIndexProximal: finger(rightHand.node, -0.075, 0.03), rightLittleProximal: finger(rightHand.node, -0.07, -0.03),
    rightIndexDistal: finger(rightHand.node, -0.15, 0.045), rightMiddleDistal: finger(rightHand.node, -0.15, -0.025),
    leftIndexProximal: finger(leftHand.node, -0.075, 0.03), leftLittleProximal: finger(leftHand.node, -0.07, -0.03),
    leftIndexDistal: finger(leftHand.node, -0.15, 0.045), leftMiddleDistal: finger(leftHand.node, -0.15, -0.025),
    rightUpperLeg: joint(-0.1, 0.8), rightLowerLeg: joint(-0.1, 0.4), rightFoot: joint(-0.1, 0.05),
    leftUpperLeg: joint(0.1, 0.8), leftLowerLeg: joint(0.1, 0.4), leftFoot: joint(0.1, 0.05),
  });
  const vrm = new VRM({ scene, humanoid, meta: { metaVersion: "1", name: "루미", authors: [], licenseUrl: "" } });
  const body = new Mesh(new BoxGeometry(0.5, 1.6, 0.25));
  body.position.y = 0.8;
  scene.add(body);
  for (const wrist of [rightHand, leftHand]) wrist.node.add(new Mesh(new BoxGeometry(0.08, 0.2, 0.08)));
  return { vrm, scene, elbow: rightLowerArm.node, hand: rightHand.node };
}

function viewport(presetId = "front", width = 848, height = 470, faceSign = 0) {
  const { vrm, scene, elbow, hand } = character(faceSign);
  const camera = new PerspectiveCamera(30, width / height, 0.1, 20);
  const controls = new OrbitControls(camera);
  const state = { camera, controls, size: { width, height }, invalidate: vi.fn() };
  fiber.state = state;
  const measure = vi.spyOn(scene, "traverseVisible");
  const api: { current: ViewportApi | null } = { current: null };
  const view = (poseId: string, locked = false, resetNonce = 0, active = presetId) => (
    <CameraDirector vrm={vrm} viewportApiRef={api} presetId={active} poseId={poseId} interactionLocked={locked} resetNonce={resetNonce} />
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
  return { vrm, api, camera, controls, scene, elbow, hand, measure, pose, step, state, frame };
}

const greeting = "xp_wave_greeting";

function editorSession() {
  const model = character();
  const api: { current: ViewportApi | null } = { current: null };
  const cutCameraRef: { current: StudioVrmCutCamera | null } = { current: null };
  const ready = (next: ViewportApi | null, previous?: ViewportApi) => {
    if (next || api.current === previous) api.current = next;
  };
  function mount(width: number, height: number, presetId = "front", resetNonce = 0, vrm = model.vrm, deferFrame = false) {
    const camera = new PerspectiveCamera(30, width / height, 0.1, 20);
    camera.position.set(0, 1.4, 3);
    const controls = new OrbitControls(camera);
    controls.minDistance = 1.3;
    controls.maxDistance = 5.2;
    const state = { camera, controls, size: { width, height }, invalidate: vi.fn() };
    const view = (nonce: number, poseId?: string, locked = false) => (
      <>
        <CameraDirector vrm={vrm} viewportApiRef={api} presetId={presetId} poseId={poseId} resetNonce={nonce} interactionLocked={locked} />
        <ViewportController vrm={vrm} onReady={ready} cutCameraRef={cutCameraRef} presetId={presetId} resetNonce={nonce} />
      </>
    );
    // 새 캔버스가 먼저 열리고 OrbitControls가 다음 커밋에서 연결되는 순서도 재현한다.
    fiber.state = { ...state, controls: null };
    const panel = render(view(resetNonce));
    const beforeOrbit = api.current?.readCamera();
    fiber.state = state;
    const step = (nonce = resetNonce, poseId?: string, locked = false) => {
      panel.rerender(view(nonce, poseId, locked));
      fiber.step(state);
      camera.updateMatrixWorld();
    };
    if (deferFrame) panel.rerender(view(resetNonce));
    else step();
    const attached = api.current;
    if (!attached?.detailView) throw new Error("편집 카메라가 연결되지 않았습니다.");
    return { camera, controls, attached, beforeOrbit, detail: attached.detailView, step, unmount: panel.unmount };
  }
  return { model, api, cutCameraRef, mount };
}

describe("기본·고급 편집 사이의 시점 전달", () => {
  it("첫 프레임 전에 삽입이 잠겨도 렌더 카메라와 원고에 같은 수동 구도를 쓴다", () => {
    const { mount, model } = editorSession();
    const basic = mount(375, 640, "front", 3);
    basic.attached.zoomBy(0.82);
    const original = basic.attached.readCamera();
    if (!original) throw new Error("원래 구도를 확인할 수 없습니다.");
    expect(basic.detail.inspect("inspectLeftHand", vi.fn(), "grip")).toBe(true);
    const advanced = mount(920, 470, "front", 3, model.vrm, true);
    expect(advanced.beforeOrbit).toBeNull();
    const resume = advanced.attached.pauseOrbit?.();
    const identity = studioVrmCaptureCameraIdentity(advanced.attached.readCamera());
    expect(identity).toBe(studioVrmCaptureCameraIdentity(original));
    expect(advanced.camera.position.toArray()).toEqual(original.position);
    expect(advanced.controls.target.toArray()).toEqual(original.target);
    basic.unmount();
    advanced.step(3, undefined, true);
    expect(advanced.attached.readCamera()).toEqual(original);
    resume?.();
    advanced.step();
    expect(advanced.attached.readCamera()).toEqual(original);
  });

  it("초기화 후 첫 맞춤 전에는 이전 구도나 캔버스 기본값으로 캡처를 시작하지 않는다", () => {
    const { mount, model } = editorSession();
    const basic = mount(375, 640);
    basic.attached.zoomBy(0.82);
    basic.unmount();
    const advanced = mount(920, 470, "front", 1, model.vrm, true);
    const resume = advanced.attached.pauseOrbit?.();
    expect(studioVrmCaptureCameraIdentity(advanced.attached.readCamera())).toBeNull();
    resume?.();
    expect(advanced.controls.enabled).toBe(true);
    advanced.step();
    expect(studioVrmCaptureCameraIdentity(advanced.attached.readCamera())).not.toBeNull();
  });

  it.each([true, false])("손끝을 보고 있어도 사용자가 잡은 구도만 왕복한다 (먼저 닫기 %s)", (detachFirst) => {
    const { mount, api, cutCameraRef } = editorSession();
    const basic = mount(375, 640);
    basic.controls.target.set(0.08, 0.72, 0.17);
    basic.camera.position.set(0.6, 1.16, 2.9);
    basic.camera.fov = 41;
    basic.camera.zoom = 1.24;
    basic.camera.updateProjectionMatrix();
    basic.controls.update();
    const original = basic.attached.readCamera();
    const rotation = basic.camera.quaternion.clone();
    const limits = [basic.controls.minDistance, basic.controls.maxDistance];
    const returned = vi.fn();
    expect(basic.detail.inspect("inspectRightHand", returned, "grip")).toBe(true);
    basic.attached.zoomBy(0.82);
    expect(basic.camera.zoom).toBe(1);
    if (detachFirst) basic.unmount();
    const advanced = mount(920, 470);
    if (!detachFirst) basic.unmount();
    expect(returned).toHaveBeenCalledOnce();
    expect(api.current).toBe(advanced.attached);
    expect(cutCameraRef.current).toBeNull();
    expect(advanced.detail.active).toBe(false);
    expect(advanced.attached.readCamera()).toEqual(original);
    expect(advanced.camera.quaternion.toArray()).toEqual(rotation.toArray());
    expect(advanced.camera.zoom).toBe(1.24);
    expect(advanced.camera.aspect).toBe(920 / 470);
    expect([advanced.controls.minDistance, advanced.controls.maxDistance]).toEqual(limits);
    advanced.attached.zoomBy(0.9);
    const edited = advanced.attached.readCamera();
    expect(edited).not.toEqual(original);
    advanced.unmount();
    const back = mount(375, 640);
    back.step(0, greeting);
    expect(back.attached.readCamera()).toEqual(edited);
    back.step(1, greeting);
    expect(back.camera.zoom).toBe(1);
    expect(back.camera.fov).toBe(findCameraPreset("front").fov);
    expect(api.current?.readCamera()).not.toEqual(edited);
  });

  it("자동 구도는 확대 중에도 새 화면의 가로세로 비율에 맞춰 다시 잰다", () => {
    const { mount, model } = editorSession();
    model.hand.position.x = -1.05;
    const measure = vi.spyOn(model.scene, "traverseVisible");
    const landscape = mount(920, 470);
    const original = landscape.attached.readCamera();
    expect(landscape.detail.inspect("inspectLeftHand", vi.fn(), "grip")).toBe(true);
    measure.mockClear();
    const portrait = mount(320, 700);
    landscape.unmount();
    expect(measure).toHaveBeenCalledOnce();
    expect(portrait.attached.readCamera()).not.toEqual(original);
    expect(Math.abs(model.hand.position.clone().project(portrait.camera).x)).toBeLessThan(0.9);
  });

  it.each(["모델", "프리셋", "초기화"])("%s 변경 시 이전 렌즈를 적용하지 않는다", (change) => {
    const { mount, model } = editorSession();
    const old = mount(390, 680);
    old.camera.fov = 47;
    old.camera.updateProjectionMatrix();
    old.unmount();
    const preset = change === "프리셋" ? "bust" : "front";
    const vrm = change === "모델" ? character().vrm : model.vrm;
    const current = mount(830, 470, preset, change === "초기화" ? 1 : 0, vrm);
    expect(current.camera.fov).toBe(findCameraPreset(preset).fov);
  });
});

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

  it("팔만 들었다가 같은 프리셋으로 돌아오면 바뀐 손끝에 맞춰 구도를 옮기지 않는다", () => {
    const { measure, frame, hand, pose, step } = viewport("front", 357, 250);
    const initial = frame();
    pose("manual:arm");
    hand.position.y = 1.55;
    step();
    // 손 모양만 달라져 외곽이 약 3mm 넓어진 채로 팔 동작을 되돌린다.
    hand.position.y = 0.8;
    hand.position.x -= 0.003;
    pose("xp_idle_relax");
    step();
    expect(frame()).toEqual(initial);
    expect(measure).toHaveBeenCalledTimes(1);

    pose(greeting);
    hand.position.y = 2;
    step();
    expect(frame()).not.toEqual(initial);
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

describe("손 확대 구도", () => {
  it.each([0, Math.PI / 2, Math.PI])("모델을 %s 라디안 돌려도 양쪽 손등을 밖에서 보고 브이의 두 손끝을 분리한다", (yaw) => {
    const { camera, controls, scene, pose, step, measure } = viewport("front", 357, 195);
    scene.rotation.y = yaw;
    for (const [preset, side] of [["inspectLeftHand", 1], ["inspectRightHand", -1]] as const) {
      pose("xp_idle_relax", false, 0, preset);
      step();
      const outside = new Vector3(side, 0, 0).applyQuaternion(scene.quaternion);
      const direction = camera.position.clone().sub(controls.target).normalize();
      expect(direction.dot(outside)).toBeGreaterThan(0.98);
      const project = (y: number, z: number) => new Vector3(side * 0.3, y, z).applyMatrix4(scene.matrixWorld).project(camera);
      const index = project(0.65, 0.045);
      const middle = project(0.65, -0.025);
      expect(Math.abs(index.x - middle.x) * 357 / 2).toBeGreaterThan(25);
      for (const point of [index, middle, project(0.8, 0)]) {
        expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(0.88);
      }
      expect(scene.rotation.y).toBe(yaw);
    }
    expect(measure).toHaveBeenCalledTimes(3);
  });

  it("인사하는 손은 잠금 해제 후 팔꿈치 반대쪽에서 잡고 이후의 직접 조절은 유지한다", () => {
    const { camera, controls, hand, elbow, measure, pose, step, frame } = viewport("front", 357, 195);
    const initial = frame();
    pose(greeting, true, 0, "inspectRightHand");
    hand.position.y = 1.43;
    hand.rotation.set(0, Math.PI / 2, Math.PI);
    elbow.position.set(-0.3, 1.36, 0.12);
    step();
    expect(frame()).toEqual(initial);
    pose(greeting, false, 0, "inspectRightHand");
    step();
    expect(camera.position.z).toBeLessThan(controls.target.z);
    expect(controls.target.y).toBeGreaterThan(hand.position.y);
    camera.position.x += 0.1;
    const manual = frame();
    hand.rotation.y = 0;
    pose("manual-pose", false, 0, "inspectRightHand");
    step();
    step();
    expect(frame()).toEqual(manual);
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it("손목과 손가락 뿌리가 일직선이면 기존 손 확대 방향을 유지한다", () => {
    const { camera, controls, hand, pose, step } = viewport();
    hand.scale.z = 0;
    pose("xp_idle_relax", false, 0, "inspectRightHand");
    step();
    const preset = findCameraPreset("inspectRightHand");
    const expected = new Vector3(...preset.position).sub(new Vector3(...preset.target)).normalize();
    expect(camera.position.clone().sub(controls.target).normalize().dot(expected)).toBeCloseTo(1);
  });
});

function connectDetail(id = "custom", faceSign = 0) {
  const view = viewport(id, 357, 195, faceSign);
  const { vrm, api, controls } = view;
  const cut: StudioVrmCutCamera = { vrm, settings: {
    projection: "perspective", position: [0.36, 1.24, 2.6], target: [0.1, 0.8, -0.15],
    up: [0, 1, 0], near: 0.08, far: 35, fovDegrees: 41,
  } };
  const cutCameraRef = { current: id === "custom" ? cut : null };
  const ready = (value: ViewportApi | null) => { api.current = value; };
  const runtime = render(<ViewportController onReady={ready} vrm={vrm} presetId={id} resetNonce={0} cutCameraRef={cutCameraRef} />);
  const attached = api.current;
  if (!attached?.detailView) throw new Error("부위 카메라가 연결되지 않았습니다.");
  // 이 도우미는 조작기를 연결하기 전에 이미 첫 자동 맞춤을 실행했다.
  attached.framing?.rememberFit(view.camera, 0);
  expect(attached.readCamera()).not.toBeNull();
  controls.enableDamping = true;
  return { ...view, runtime, cut, cutCameraRef, attached, detail: attached.detailView };
}

describe("원고 구도를 보존하는 캐릭터 부위 확인", () => {
  it.each([0, Math.PI / 2, Math.PI])("손목 회전 %s에서 손바닥이나 손등을 정면으로 담고 손가락을 구별한다", (rotation) => {
    const { camera, controls, detail, hand, attached, frame } = connectDetail("front");
    hand.rotation.y = rotation;
    camera.aspect = 390 / 138;
    camera.updateProjectionMatrix();
    const before = frame();
    const stored = attached.readCamera();
    expect(detail.inspect("inspectRightHand", vi.fn(), undefined, "if-wider")).toBe(true);
    camera.updateMatrixWorld();
    const normal = new Vector3(1, 0, 0).applyQuaternion(hand.quaternion);
    const view = camera.position.clone().sub(controls.target).normalize();
    expect(Math.abs(normal.dot(view))).toBeGreaterThan(0.98);
    const screen = (y: number, z: number) => hand.localToWorld(new Vector3(0, y, z)).project(camera);
    const wrist = screen(0, 0);
    const index = screen(-0.15, 0.045);
    const middle = screen(-0.15, -0.025);
    expect(Math.abs(index.x - middle.x) * 390 / 2).toBeGreaterThan(20);
    expect(Math.abs(index.y - wrist.y) * 138 / 2).toBeGreaterThan(48);
    for (const point of [wrist, index, middle]) expect(Math.abs(point.y)).toBeLessThan(0.9);
    expect(attached.readCamera()).toEqual(stored);
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(before);
  });

  it.each(["inspectLeftHand", "inspectRightHand"] as const)("%s 손끝을 엄지 쪽에서 보고 원래 원고 구도를 복원한다", (preset) => {
    const { camera, controls, detail, scene, frame, attached } = connectDetail("front");
    scene.rotation.y = 0.72;
    scene.updateMatrixWorld(true);
    const before = frame();
    const original = attached.readCamera();
    expect(detail.inspect(preset, vi.fn(), "grip")).toBe(true);
    camera.updateMatrixWorld();
    const towardThumb = new Vector3(0, 0, 1).applyQuaternion(scene.quaternion);
    const view = camera.position.clone().sub(controls.target).normalize();
    expect(view.dot(towardThumb)).toBeGreaterThan(0.75);
    for (const [y, z] of [[0, 0], [-0.15, 0.045], [-0.15, -0.025]]) {
      const point = scene.localToWorld(new Vector3(preset === "inspectLeftHand" ? 0.3 : -0.3, 0.8 + y, z)).project(camera);
      expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(0.98);
    }
    expect(attached.readCamera()).toEqual(original);
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(before);
  });

  it("핀치로 손을 가깝게 맞춘 상태에선 자동 확대하지 않는다", () => {
    const { camera, controls, detail, frame, hand } = connectDetail("front");
    controls.minDistance = 0.1;
    controls.target.copy(hand.position);
    camera.position.copy(controls.target).add(new Vector3(-0.32, 0, 0));
    controls.update();
    const manual = frame();
    expect(detail.inspect("inspectRightHand", vi.fn(), undefined, "if-wider")).toBe(false);
    expect(detail.active).toBe(false);
    expect(frame()).toEqual(manual);
  });

  it("헤어 자동 확대는 실제 시야가 넓을 때만 열고, 원고와 수동 확대를 그대로 보존한다", () => {
    const { controls, camera, detail, frame, attached, cut } = connectDetail();
    const original = frame();
    const output = attached.readCamera();
    const returned = vi.fn();
    expect(detail.inspect("hairFront", returned, undefined, "if-wider")).toBe(true);
    expect(frame()).not.toEqual(original);
    controls.rotateLeft(0.25);
    controls.update();
    expect(attached.readCamera()).toEqual(output);
    expect(cut.read?.()).toEqual(output);
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(original);
    expect(returned).toHaveBeenCalledOnce();
    camera.zoom = 6;
    camera.updateProjectionMatrix();
    const manual = frame();
    expect(detail.inspect("hairFront", returned, undefined, "if-wider")).toBe(false);
    expect(detail.active).toBe(false);
    expect(frame()).toEqual(manual);
    expect(detail.inspect("hairBack", returned)).toBe(true);
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(manual);
  });

  it.each([[357, 250], [862, 453]])("원고에서 연 헤어는 %i×%i에서 세 방향 모두 크게 담고 출력 카메라를 유지한다", (width, height) => {
    const { scene, camera, detail, attached, cut, frame } = connectDetail();
    const hair = new Mesh(new BoxGeometry(0.26, 0.3, 0.24));
    hair.userData.toonstudioComponent = "hair";
    hair.position.y = 1.51;
    scene.add(hair);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const original = frame();
    const output = attached.readCamera();
    const projected = () => {
      camera.updateMatrixWorld();
      const vertices = hair.geometry.getAttribute("position");
      return Array.from({ length: vertices.count }, (_, i) =>
        new Vector3().fromBufferAttribute(vertices, i).add(hair.position).project(camera));
    };
    const pixelHeight = (points: Vector3[]) => {
      const ys = points.map(point => point.y);
      return (Math.max(...ys) - Math.min(...ys)) * height / 2;
    };
    const before = pixelHeight(projected());
    const returned = vi.fn();
    for (const id of ["hairFront", "hairProfile", "hairBack"] as const) {
      expect(detail.inspect(id, returned)).toBe(true);
      const points = projected();
      expect(points.every(point => Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) < 1)).toBe(true);
      expect(pixelHeight(points)).toBeGreaterThan(2 * before);
      expect(attached.readCamera()).toEqual(output);
      expect(cut.read?.()).toEqual(output);
    }
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(original);
    expect(returned).toHaveBeenCalledOnce();
  });

  it.each([[1, 320, 480], [-1, 375, 197]])("전방축 %i, %i×%i에서 고개를 숙여도 양눈을 중심으로 같은 크기로 비교한다", (sign, width, height) => {
    const { vrm, scene, detail, attached, camera, controls, frame } = connectDetail("custom", sign);
    Object.assign(vrm.meta, { metaVersion: sign > 0 ? "1" : "0" });
    scene.add(vrm.humanoid.normalizedHumanBonesRoot);
    scene.rotation.y = 0.73 + (sign < 0 ? Math.PI : 0);
    const head = vrm.humanoid.getNormalizedBoneNode("head");
    const rawHead = vrm.humanoid.getRawBoneNode("head");
    const left = vrm.humanoid.getRawBoneNode("leftEye");
    const right = vrm.humanoid.getRawBoneNode("rightEye");
    if (!head || !rawHead || !left || !right) throw new Error("머리와 양쪽 눈이 필요합니다.");
    head.rotation.set(0.37 * sign, -0.51, 0.08, "YXZ");
    rawHead.quaternion.copy(head.quaternion);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const before = frame(), original = attached.readCamera(), returned = vi.fn();
    const distances: number[] = [];
    for (const [angle, degrees] of [["left", -35], ["front", 0], ["right", 35]] as const) {
      expect(detail.inspect("closeup", returned, angle)).toBe(true);
      const direction = new Vector3(0, 0, sign).applyAxisAngle(new Vector3(0, 1, 0), degrees * Math.PI / 180)
        .applyQuaternion(head.quaternion).applyQuaternion(scene.quaternion);
      const offset = camera.position.clone().sub(controls.target);
      distances.push(offset.length());
      expect(offset.normalize().dot(direction)).toBeCloseTo(1, 7);
      const eyes = [left, right].map(eye => eye.getWorldPosition(new Vector3()));
      expect(eyes[0].clone().lerp(eyes[1], 0.5).distanceTo(controls.target)).toBeLessThan(1e-6);
      for (const eye of eyes) {
        const projected = eye.project(camera);
        expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(0.88);
      }
      expect(attached.readCamera()).toEqual(original);
    }
    expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(1e-6);
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(before);
    expect(returned).toHaveBeenCalledOnce();
  });

  it("눈 본이 없는 모델에서도 머리 구도를 유지하며 일반 카메라에는 영향을 주지 않는다", () => {
    const { scene, camera, controls, detail, frame } = connectDetail();
    scene.rotation.y = -0.66;
    const original = frame();
    expect(detail.inspect("closeup", vi.fn(), "front")).toBe(true);
    const offset = camera.position.clone().sub(controls.target).normalize();
    expect(offset.dot(new Vector3(0, 0, 1).applyQuaternion(scene.quaternion))).toBeCloseTo(1);
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(original);
  });

  it("얼굴·손·의상을 연달아 보고 회전·확대해도 처음의 렌즈·회전·궤도 범위를 그대로 복구한다", () => {
    const { camera, controls, detail, cut, cutCameraRef, attached, frame } = connectDetail();
    camera.position.x += 0.4;
    controls.target.x -= 0.1;
    camera.zoom = 1.25;
    camera.updateProjectionMatrix();
    controls.update();
    const original = frame();
    const limits = [controls.minDistance, controls.maxDistance, camera.near, camera.far];
    const snapshot = attached.readCamera();
    const returned = vi.fn();
    for (const id of [
      "closeup", "hairFront", "hairProfile", "hairBack", "inspectLeftHand", "inspectRightHand",
      "inspectTorso", "inspectTorsoBack", "inspectLowerBody", "inspectFeet",
    ] as const) {
      const before = frame();
      expect(detail.inspect(id, returned)).toBe(true);
      expect(detail.active).toBe(true);
      expect(frame()).not.toEqual(before);
      expect(attached.readCamera()).toEqual(snapshot);
      expect(cut.read?.()).toEqual(snapshot);
      expect(cutCameraRef.current).toBe(cut);
    }
    attached.zoomBy(0.82);
    camera.position.x += 0.2;
    controls.update();
    expect(returned).not.toHaveBeenCalled();
    expect(detail.restore()).toBe(true);
    expect(frame()).toEqual(original);
    expect([controls.minDistance, controls.maxDistance, camera.near, camera.far]).toEqual(limits);
    expect(controls.enableDamping).toBe(true);
    expect(detail.restore()).toBe(false);
    expect(returned).toHaveBeenCalledOnce();
  });

  it("직접 옮긴 전신 시점에서 손을 보고 있을 때는 포즈 프레임이 개입하지 않는다", () => {
    const { camera, controls, frame, pose, step, measure, detail } = connectDetail("front");
    camera.position.x += 0.5;
    controls.update();
    const original = frame();
    expect(detail.inspect("inspectRightHand", vi.fn())).toBe(true);
    const right = frame();
    measure.mockClear();
    pose(greeting);
    step();
    expect(frame()).toEqual(right);
    expect(measure).not.toHaveBeenCalled();
    detail.restore();
    step();
    expect(frame()).toEqual(original);
  });

  it("외부 카메라 변경과 편집기 전환 시 임시 시점이 다음 화면으로 넘어가지 않는다", () => {
    const { detail, attached, cut, runtime, api } = connectDetail();
    const returned = vi.fn();
    expect(detail.inspect("hairBack", returned)).toBe(true);
    attached.restoreCamera({ ...cut.settings, fovDegrees: 28 });
    expect(returned).toHaveBeenCalledOnce();
    const changed = attached.readCamera();
    expect(changed?.fovDegrees).toBe(28);
    expect(detail.inspect("closeup", returned)).toBe(true);
    runtime.unmount();
    expect(returned).toHaveBeenCalledTimes(2);
    expect(cut.settings).toEqual(changed);
    expect(cut.read).toBeUndefined();
    expect(api.current).toBeNull();
    expect(detail.inspect("closeup", returned)).toBe(false);
  });

  it("조작 잠금 또는 부위 경계 계산 실패 시 기존 구도를 변경하지 않는다", () => {
    const { controls, scene, frame, detail } = connectDetail();
    const original = frame();
    controls.enabled = false;
    expect(detail.inspect("closeup", vi.fn())).toBe(false);
    controls.enabled = true;
    scene.visible = false;
    expect(detail.inspect("inspectLeftHand", vi.fn())).toBe(false);
    expect(detail.active).toBe(false);
    expect(frame()).toEqual(original);
  });
});
