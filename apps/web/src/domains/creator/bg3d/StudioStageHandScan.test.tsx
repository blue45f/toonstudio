// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StudioStageHandControls } from "./StudioStageHandControls";
import { planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import * as drawingPalm from "./studio-stage-drawing-palm-contact";
import * as highFive from "./studio-stage-high-five-shoulder";
import { readStageHeldProps } from "./studio-stage-grip-occupancy";
import { stageScannedFingerPose } from "./studio-stage-hand-scan";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

// 장치와 인식기만 대체한다. 21개 좌표부터 배역별 관절 변환·이력·원고 반영은 실제 구현을 사용한다.
const vision = vi.hoisted(() => ({ create: vi.fn(), detect: vi.fn(), close: vi.fn() }));
vi.mock("../workspace/mediapipe-vision-assets", () => ({
  resolveStudioMediaPipeVisionWasmFileset: async () => ({ variant: "simd", fileset: {} }),
}));
vi.mock("../workspace/mediapipe-vision-init-arbiter", async original => ({
  ...(await original<typeof import("../workspace/mediapipe-vision-init-arbiter")>()),
  loadStudioMediaPipeVisionModule: async () => ({ HandLandmarker: { createFromOptions: vision.create } }),
}));

const point = (x: number, y: number, z = 0) => ({ x, y, z });
const points = [
  point(0, 0.08), point(-0.025, 0.065), point(-0.05, 0.05), point(-0.07, 0.035), point(-0.085, 0.015),
  point(-0.03, 0), point(-0.03, -0.04), point(-0.03, -0.06), point(-0.03, -0.08),
  ...[0, 0.02, 0.04].flatMap(x =>
    [point(x, 0), point(x, -0.01, 0.04), point(x, 0.015, 0.05), point(x, 0.025, 0.03)]),
];
const normalized = points.map(({ x, y, z }) => point(0.5 + 4 * x, 0.5 + 4 * y, z));
const detection = { landmarks: [normalized], worldLandmarks: [points], handedness: [[{ categoryName: "Right", score: 0.99 }]] };
const joints = ["Left", "Right"].flatMap(side => ["Thumb", "Index", "Middle", "Ring", "Pinky"].flatMap(digit =>
  [1, 2, 3].map(part => {
    const name = "mixamorig:" + side + "Hand" + digit + part;
    return { name, key: name };
  }))).concat([{ name: "LeftShoulder", key: "LeftShoulder" }]);

const camera = vi.fn();
const readModel = vi.fn();
const context = { drawImage: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
const originalCamera = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
function cameraStream() {
  const track = Object.assign(new EventTarget(), { stop: vi.fn() });
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}
beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: camera } });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => context });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(640);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(480);
  readModel.mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(2) });
  vi.stubGlobal("fetch", readModel);
  vision.create.mockResolvedValue(vision);
  vision.detect.mockReturnValue(detection);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalCamera) Object.defineProperty(navigator, "mediaDevices", originalCamera);
  else Reflect.deleteProperty(navigator, "mediaDevices");
  if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext);
  else Reflect.deleteProperty(HTMLCanvasElement.prototype, "getContext");
});

function mount(rightHeld = false, weight = 0.8) {
  let cutKey = "one";
  const actor: BgCustomModelInstance = {
    id: "lead", modelId: "actor", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    pose: { enabled: true, weight, joints: ["Spine", "LeftHand", "mixamorig:RightHandThumb1"].map(jointKey =>
      ({ jointKey, rotationOffset: [0.6, 0, 0, 0.8] })) },
  };
  const prop: BgCustomModelInstance = { ...actor, id: "cup", modelId: "cup", parentId: actor.id,
    handGrip: { side: "right", before: [] }, locked: true };
  const live = { current: { primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    customModels: rightHeld ? [actor, prop] : [actor] } };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(live.current));
  const selected = { current: new Set([actor.id]) };
  const update = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelPose"]>>((id, patch) => {
    const plan = planBgCustomModelPoseUpdate(live.current.customModels, id, patch);
    if (!plan?.command) return false;
    const before = createStudioBg3dHistorySnapshot(live.current);
    live.current = { ...live.current, customModels: plan.customModels };
    commitStudioBg3dHistoryTransition(history, { before, after: createStudioBg3dHistorySnapshot(live.current), ...plan.command });
    return true;
  });
  const draw = () => {
    const h: StudioUnifiedStageHostLike = {
      selectedIds: selected.current, selectedIdsRef: selected, selectedCustomModel: live.current.customModels[0],
      getSelectedCustomModel: () => live.current.customModels[0], physicsRuntimeSourceRef: live,
      genericModelClassifications: new Map([[actor.modelId, "character"]]), selectedModelJoints: joints,
      updateCustomModelPose: update, cutDocumentKey: cutKey,
    };
    return <StudioStageHandControls h={h} joints={joints} held={readStageHeldProps(h, actor.id)} busy={false} />;
  };
  const view = render(draw());
  return { live, actor, prop, selected, update, history, unmount: view.unmount,
    redraw: (cut = cutKey) => { cutKey = cut; view.rerender(draw()); } };
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const pause = async () => fireEvent.click(await screen.findByRole("button", { name: "일시 정지" }));

it("스캔 중 Escape로 촬영을 끝내고 시작 버튼으로 돌아온다", async () => {
  const stream = cameraStream();
  camera.mockResolvedValue(stream);
  const f = mount(true);
  click("왼손 스캔");
  const pauseButton = await screen.findByRole("button", { name: "일시 정지" });
  expect(document.activeElement).toBe(pauseButton);
  fireEvent.keyDown(pauseButton, { key: "Escape" });
  expect(stream.track.stop).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "왼손 스캔" }));
  expect(f.update).not.toHaveBeenCalled();
});

it("한쪽 손을 정지하면 기기 카메라가 꺼지고 확인할 때만 선택한 15마디를 한 번에 기록한다", async () => {
  const stream = cameraStream();
  camera.mockResolvedValue(stream);
  const f = mount(true);
  expect(camera).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "오른손 스캔" })).toBeNull();
  click("왼손 스캔");
  await pause();
  expect(stream.track.stop).toHaveBeenCalledOnce();
  expect(camera).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  const apply = await screen.findByRole("button", { name: "왼손에 적용" });
  expect(context.drawImage).toHaveBeenCalledOnce();
  expect(context.lineTo).toHaveBeenCalledTimes(20);
  expect(vision.close).toHaveBeenCalledOnce();
  expect(f.update).not.toHaveBeenCalled();
  expect(readModel).toHaveBeenCalledOnce();
  expect(readModel.mock.calls[0][1]).not.toHaveProperty("body");
  fireEvent.click(apply);
  expect(f.update).toHaveBeenCalledOnce();
  const [result, prop] = f.live.current.customModels;
  expect(prop).toEqual(f.prop);
  expect(result.pose?.weight).toBe(0.8);
  expect(result.pose?.joints.slice(0, 3)).toEqual(f.actor.pose?.joints);
  const fingers = result.pose?.joints.slice(3) ?? [];
  expect(fingers.map(joint => joint.jointKey)).toEqual(joints.slice(0, 15).map(joint => joint.key));
  expect(Math.abs(fingers[4].rotationOffset[2])).toBeLessThan(0.05);
  expect(Math.abs(fingers[7].rotationOffset[2])).toBeGreaterThan(0.25);
  expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.customModels).toEqual([f.actor, f.prop]);
  expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state.customModels).toEqual(f.live.current.customModels);
});

it("카메라 권한을 늦게 허용해도 바꾼 손에서 카메라를 켜지 않는다", async () => {
  const stream = cameraStream();
  const grant = Promise.withResolvers<typeof stream>();
  camera.mockReturnValue(grant.promise);
  const f = mount();
  click("왼손");
  click("왼손 스캔");
  await waitFor(() => expect(camera).toHaveBeenCalledOnce());
  click("오른손");
  grant.resolve(stream);
  await waitFor(() => expect(stream.track.stop).toHaveBeenCalledOnce());
  expect(readModel).not.toHaveBeenCalled();
  expect(f.update).not.toHaveBeenCalled();
});

it.each(["취소", "닫기", "장면 전환", "컷 변경"] as const)("인식기 준비 중 %s 후 도착한 결과는 해제한다", async action => {
  camera.mockResolvedValue(cameraStream());
  const ready = Promise.withResolvers<typeof vision>();
  vision.create.mockReturnValue(ready.promise);
  const f = mount(true);
  click("왼손 스캔");
  await pause();
  await waitFor(() => expect(vision.create).toHaveBeenCalledOnce());
  if (action === "취소") click("취소");
  else if (action === "닫기") f.unmount();
  else if (action === "컷 변경") f.redraw("two");
  else { f.live.current = { ...f.live.current }; f.redraw(); }
  ready.resolve(vision);
  await waitFor(() => expect(vision.close).toHaveBeenCalledOnce());
  expect(vision.detect).not.toHaveBeenCalled();
  expect(f.update).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "왼손에 적용" })).toBeNull();
});

it("하이파이브를 한 손은 보호하고 반대 손은 스캔할 수 있다", () => {
  vi.spyOn(highFive, "highFiveShoulder").mockReturnValue({
    key: "LeftShoulder", opposite: { jointKey: "RightShoulder", rotationOffset: [0, 0, 0, 1] },
  });
  mount(false, 1);
  click("왼손");
  expect(screen.queryByRole("button", { name: "왼손 스캔" })).toBeNull();
  expect(screen.getByText(/손바닥이 맞닿은/)).toBeTruthy();
  click("오른손");
  expect(screen.getByRole("button", { name: "오른손 스캔" })).toBeTruthy();
  expect(camera).not.toHaveBeenCalled();
});

it.each(["잠금", "선택", "소품", "손바닥 접촉"] as const)("확인 직전에 %s 상태가 바뀌면 화면 갱신 전에도 쓰지 않는다", async change => {
  camera.mockResolvedValue(cameraStream());
  const f = mount(false, 1);
  click("오른손");
  click("오른손 스캔");
  await pause();
  const apply = await screen.findByRole("button", { name: "오른손에 적용" });
  if (change === "잠금") f.live.current.customModels[0] = { ...f.actor, locked: true };
  else if (change === "선택") f.selected.current = new Set(["other"]);
  else if (change === "손바닥 접촉") vi.spyOn(drawingPalm, "hasDrawingPalmContact").mockReturnValue(true);
  else f.live.current.customModels.push(f.prop);
  fireEvent.click(apply);
  expect(f.update).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("바뀌었어요");
});

it("권한 거절과 여러 손 감지는 원고에 영향을 주지 않으며 다시 찍을 수 있다", async () => {
  camera.mockRejectedValueOnce(new Error("denied")).mockResolvedValue(cameraStream());
  vision.detect.mockReturnValue({ ...detection, landmarks: [normalized, normalized] });
  const f = mount(true);
  click("왼손 스캔");
  expect((await screen.findByRole("alert")).textContent).toContain("권한");
  expect(readModel).not.toHaveBeenCalled();
  click("다시 찍기");
  await pause();
  expect((await screen.findByRole("alert")).textContent).toContain("한 손만");
  expect(f.update).not.toHaveBeenCalled();
  click("취소");
  expect(screen.getByRole("button", { name: "주먹" })).toBeTruthy();
});

it("낮은 신뢰도·손상된 좌표·불완전한 리그는 기본 포즈로 덮지 않는다", () => {
  const rig = stageHandRig(joints, "right");
  if (!rig) throw new Error("손 리그가 없습니다.");
  const hand = readStageHand(rig, []);
  expect(stageScannedFingerPose(detection, hand, joints)).toHaveLength(15);
  expect(stageScannedFingerPose({ ...detection, landmarks: [[...normalized.slice(0, 20), point(1.2, 0)]] }, hand, joints)).toBeNull();
  expect(stageScannedFingerPose({ ...detection, handedness: [[{ categoryName: "Right", score: 0.4 }]] }, hand, joints)).toBeNull();
  expect(stageScannedFingerPose({ ...detection, worldLandmarks: [points.slice(1)] }, hand, joints)).toBeNull();
  expect(stageScannedFingerPose({ ...detection, worldLandmarks: [[...points.slice(0, 20), point(NaN, 0)]] }, hand, joints)).toBeNull();
  expect(stageScannedFingerPose(detection, hand, joints.slice(0, 20))).toBeNull();
});

it("카메라 재생이 거부되면 열린 트랙과 영상 연결을 즉시 정리한다", async () => {
  const stream = cameraStream();
  camera.mockResolvedValue(stream);
  const played: HTMLMediaElement[] = [];
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementationOnce(function (this: HTMLMediaElement) {
    played.push(this);
    return Promise.reject(new Error("blocked"));
  });
  const f = mount(true);
  click("왼손 스캔");
  expect((await screen.findByRole("alert")).textContent).toContain("카메라를 열 수 없어요");
  expect(stream.track.stop).toHaveBeenCalledOnce();
  expect(played).toHaveLength(1);
  expect(played[0]?.srcObject).toBeNull();
  expect(readModel).not.toHaveBeenCalled();
  expect(f.update).not.toHaveBeenCalled();
});
