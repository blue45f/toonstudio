// @vitest-environment jsdom
/**
 * 데생 인형의 손 · 발을 화면에서 끌면 닿을 수 있는 자리까지 따라오고 나머지 몸은 그대로인지, 실제 장면에 포인터를 보내 확인한다.
 * 어깨 · 고관절의 각도를 축마다 한계에서 자르면 손 · 발이 목표에서 벗어나고, 자른 자세에서 다음 각도를 다시 구하면 끈 길에 따라 자세가 달라진다.
 */
import { MathUtils, Vector3, type Camera, type Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { computeStudioMannequinJointFrames } from "./studio-mannequin-forward-kinematics";
import { buildStudioMannequinSpec, getStudioMannequinJointLimit, type StudioMannequinChainId, type StudioMannequinJointId } from "./studio-mannequin-model";
import { createStudioMannequinRestPose, findStudioMannequinPosePreset, normalizeStudioMannequinPose, type StudioMannequinPose } from "./studio-mannequin-poses";
import { createStudioMannequinScene } from "./studio-mannequin-scene";

const view = vi.hoisted((): { camera: Camera | null } => ({ camera: null }));
// 그리기만 빼고, 화면에 쓴 카메라를 적어 둔다.
vi.mock("three", async (importOriginal) => ({
  ...await importOriginal<object>(),
  WebGLRenderer: class {
    readonly domElement = document.createElement("canvas");
    readonly shadowMap = {};
    readonly info = {};
    constructor() {
      for (const name of ["setPixelRatio", "setSize", "setClearColor", "dispose", "clear", "setViewport", "setScissor", "setScissorTest", "setRenderTarget"]) {
        Object.assign(this, { [name]: () => undefined });
      }
    }
    getPixelRatio() { return 1; }
    getContext() { return {}; }
    getRenderTarget() { return null; }
    render(_scene: Scene, camera: Camera) { view.camera = camera; }
  },
}));
vi.mock("./studio-mannequin-webgl-probe", async (importOriginal) => ({ ...await importOriginal<object>(), probeStudioMannequinWebgl2Support: () => true }));

const SIZE = 1_000;
const CHAINS = ["leftArm", "rightArm", "leftLeg", "rightLeg"] as const;
const spec = buildStudioMannequinSpec(undefined);
let scene: ReturnType<typeof createStudioMannequinScene>;
let canvas: HTMLCanvasElement;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  const container = document.createElement("div");
  Object.defineProperties(container, { clientWidth: { value: SIZE }, clientHeight: { value: SIZE } });
  document.body.append(container);
  scene = createStudioMannequinScene({ container, initialSpec: spec });
  canvas = container.querySelector("canvas")!;
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, SIZE, SIZE);
  Object.assign(canvas, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, hasPointerCapture: () => false });
});
afterEach(() => {
  scene.dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const pose = (id: string) => (id === "rest" ? createStudioMannequinRestPose() : normalizeStudioMannequinPose(findStudioMannequinPosePreset(id)!.pose));
const at = (shown: StudioMannequinPose, joint: StudioMannequinJointId) => new Vector3(...computeStudioMannequinJointFrames(spec, shown).get(joint)!.position);
const angles = (shown: StudioMannequinPose, joint: StudioMannequinJointId) => shown.joints[joint] ?? [0, 0, 0];

function wear(id: string, side: "front" | "side" = "front") {
  scene.setCameraPreset(side);
  scene.setPose(pose(id));
  // 자세를 다 담도록 카메라를 다시 맞춘 다음, 그 카메라를 읽는다.
  scene.setCameraPreset(side);
  scene.setQuadView?.(false);
  view.camera!.updateMatrixWorld(true);
  return scene.getPose();
}
/** 화면에서 오른쪽으로 `right`cm, 위로 `up`cm 떨어진 자리. */
function away(from: Vector3, right: number, up: number): Vector3 {
  const { matrixWorld } = view.camera!;
  return from.clone()
    .addScaledVector(new Vector3().setFromMatrixColumn(matrixWorld, 0), right / 100)
    .addScaledVector(new Vector3().setFromMatrixColumn(matrixWorld, 1), up / 100);
}
function point(type: "pointerdown" | "pointermove" | "pointerup", place: Vector3) {
  const { x, y } = place.clone().project(view.camera!);
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: (x + 1) * SIZE / 2, clientY: (1 - y) * SIZE / 2 });
  canvas.dispatchEvent(Object.assign(event, { pointerId: 1, pointerType: "mouse", isPrimary: true }));
}
/** 손 · 발을 `path`의 자리로 차례로 끌고 놓는다. */
function drag(chain: StudioMannequinChainId, ...path: readonly Vector3[]): StudioMannequinPose {
  let last = at(scene.getPose(), spec.chains[chain].effectorJointId);
  point("pointerdown", last);
  for (const place of path) {
    for (let step = 1; step <= 10; step += 1) point("pointermove", last.clone().lerp(place, step / 10));
    last = place;
  }
  point("pointerup", last);
  return scene.getPose();
}
const effector = (shown: StudioMannequinPose, chain: StudioMannequinChainId) => at(shown, spec.chains[chain].effectorJointId);

describe("닿을 수 있는 자리로 끌면 그 자리까지 따라온다", () => {
  it.each([
    // 축마다 자르던 때 2~93cm 빗나간 자리들이다.
    ["walk", "front", "rightArm", 20, 0], ["sit-squat", "front", "leftArm", 10, 0], ["sit-squat", "front", "rightArm", -10, 0],
    ["sit-chair", "front", "leftArm", -20, 0], ["kneel", "front", "rightArm", -20, 0], ["punch", "front", "rightLeg", 20, 0],
    ["run", "front", "rightLeg", 0, 20], ["run", "side", "rightLeg", 14, 14], ["run", "side", "rightLeg", 10, 0],
    // 어깨 · 고관절이 한계에 걸리지 않는 자리다.
    ["rest", "front", "leftArm", 0, 10], ["think", "front", "leftArm", 0, 10], ["stand", "side", "leftLeg", 10, 10],
  ] as const)("%s %s %s 오른쪽 %icm · 위 %icm", (id, side, chain, right, up) => {
    const start = wear(id, side);
    const target = away(effector(start, chain), right, up);
    const dragged = drag(chain, target);
    expect(effector(dragged, chain).distanceTo(target) * 100).toBeLessThan(1);

    const { rootJointId, midJointId } = spec.chains[chain];
    for (const joint of [rootJointId, midJointId]) {
      const { x, y, z } = getStudioMannequinJointLimit(joint);
      [x, y, z].forEach(([low, high], axis) => {
        expect(angles(dragged, joint)[axis], `${joint} ${axis}`).toBeGreaterThanOrEqual(low - 1e-6);
        expect(angles(dragged, joint)[axis], `${joint} ${axis}`).toBeLessThanOrEqual(high + 1e-6);
      });
    }
    // 팔꿈치와 무릎은 접히는 축으로만 돈다.
    expect(angles(dragged, midJointId).slice(1)).toEqual(angles(start, midJointId).slice(1));
    for (const other of CHAINS) {
      if (other !== chain) expect(effector(dragged, other).distanceTo(effector(start, other)) * 100, `끌지 않은 ${other}`).toBeLessThan(0.1);
    }
  });
});

it.each(["stand", "walk", "sit-chair", "think", "hand-prayer"])("%s: 손 · 발을 잡았다가 제자리에 놓으면 자세가 그대로다", (id) => {
  for (const chain of CHAINS) {
    const start = wear(id);
    const place = effector(start, chain);
    const dragged = drag(chain, away(place, 8, 6), place);
    for (const joint of [spec.chains[chain].rootJointId, spec.chains[chain].midJointId]) {
      const [before, after] = [angles(start, joint), angles(dragged, joint)];
      before.forEach((angle, axis) => expect(MathUtils.radToDeg(Math.abs(after[axis]! - angle)), `${chain} ${joint} ${axis}`).toBeLessThan(0.5));
    }
  }
});

it("돌아서 끌어도 같은 자리에서는 같은 자세다", () => {
  for (const [id, chain, right, up] of [["stand", "leftArm", -20, 40], ["think", "rightArm", 15, -20], ["walk", "leftLeg", 10, 15]] as const) {
    const goal = away(effector(wear(id), chain), right, up);
    const straight = effectorAndElbow(drag(chain, goal), chain);
    const from = effector(wear(id), chain);
    const around = effectorAndElbow(drag(chain, away(from, right * 2, 0), away(from, -right, up * 1.5), goal), chain);
    straight.forEach((place, index) => expect(place.distanceTo(around[index]!) * 100, `${id} ${chain} ${index}`).toBeLessThan(0.5));
  }
});

it("닿지 않는 곳으로 끌면 팔을 곧게 펴고 그쪽을 가리킨다", () => {
  const start = wear("stand");
  const shoulder = at(start, spec.chains.leftArm.rootJointId);
  const target = away(shoulder, 150, 20);
  const dragged = drag("leftArm", target);
  const [hand, elbow] = effectorAndElbow(dragged, "leftArm");
  const root = at(dragged, spec.chains.leftArm.rootJointId);
  expect(MathUtils.radToDeg(elbow!.clone().sub(root).angleTo(hand!.clone().sub(elbow!)))).toBeLessThan(3);
  expect(MathUtils.radToDeg(hand!.clone().sub(root).angleTo(target.clone().sub(root)))).toBeLessThan(3);
});

function effectorAndElbow(shown: StudioMannequinPose, chain: StudioMannequinChainId): Vector3[] {
  return [effector(shown, chain), at(shown, spec.chains[chain].midJointId)];
}
