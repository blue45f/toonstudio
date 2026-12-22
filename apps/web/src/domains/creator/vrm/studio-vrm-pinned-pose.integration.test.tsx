// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { differences, HAND_TARGET, openStudio, type Studio } from "./studio-vrm-pose-history.test-fixture";

import type { StudioPoseMaterial } from "../character-platform/pose-material";
import type { StudioVrmPhotoPoseApplyPayload } from "./StudioVrmPhotoPoseScanner";
import type { CustomPose } from "./StudioVrmPoserTypes";

// 웹캠을 켜도 인식 엔진과 카메라는 열지 않는다. 추적 값은 시험이 직접 넣는다.
vi.mock("./studio-vrm-webcam-tracking", async (importOriginal) => ({
  ...await importOriginal<object>(),
  initFaceLandmarker: () => new Promise(() => {}),
  initPoseLandmarker: () => new Promise(() => {}),
}));

const OUT_OF_REACH = "고정한 손·발이 닿지 않는 자세예요. 고정점을 풀거나 옮겨 주세요.";
const RELEASED = "고정한 손·발이 닿지 않는 자세라 고정점을 풀고 적용했어요.";

type Angles = Readonly<Record<string, readonly [number, number, number]>>;
/** 왼손이 고정점에서 멀리 떨어지는 두 팔. */
const ARMS_APART: Angles = { leftUpperArm: [0, 0, -0.3], leftLowerArm: [0, 0, -0.2], rightUpperArm: [0, 0, 0.3] };

const photo = (bones: Angles): StudioVrmPhotoPoseApplyPayload => ({
  sourceName: "pose.png", bones, landmarks: [], worldLandmarks: [], fingerEdits: {}, detectedHandSides: [],
  confidence: {
    overall: 1, coverage: 1, quality: "high", lowConfidenceGroups: [],
    groups: { torso: 1, leftArm: 1, rightArm: 1, leftLeg: 1, rightLeg: 1 },
    joints: { leftShoulder: 1, rightShoulder: 1, leftElbow: 1, rightElbow: 1, leftWrist: 1, rightWrist: 1,
      leftHip: 1, rightHip: 1, leftKnee: 1, rightKnee: 1, leftAnkle: 1, rightAnkle: 1 },
  },
});
const saved = (bones: Angles): CustomPose => ({
  id: "custom-arms-apart", label: "벌린 팔", yOffset: 0, expressionWeights: {},
  poseTranslations: { version: 1, root: [0, 0, 0], hips: [0, 0, 0], spine: [0, 0, 0] },
  bones: Object.fromEntries(Object.entries(bones).map(([name, [x, y, z]]) => [name, { rotation: [x, y, z] }])),
});
function freezeWebcam({ h }: Studio, bones: Angles) {
  act(() => { h().setWebcamActive(true); });
  h().trackingDataRef.current = { faceDetected: true, bones, expressions: {} };
  act(() => { h().handleCapturePose(); });
}
const pins = ({ h }: Studio) => h().ikConstraints.map(({ effector }) => effector);

describe("손을 고정한 채 쓰는 포즈 명령", () => {
  async function openPinned(beforePin?: (studio: Studio) => Promise<void>) {
    const studio = await openStudio({ withDocument: true });
    await beforePin?.(studio);
    const start = studio.shown();
    studio.moveLeftHand();
    await studio.settle();
    return { studio, start, pinned: studio.shown() };
  }

  it("고정점에 닿는 자세는 손을 맞춘 뒤 한 번만 기록해 실행 취소 한 번에 돌아온다", async () => {
    const { studio, pinned } = await openPinned();
    const commands: [name: string, run: () => void, pin: string][] = [
      ["프리셋", () => act(() => { studio.h().handlePoseSelect("point"); }), "leftHand"],
      ["웹캠 멈춤", () => freezeWebcam(studio, {
        chest: [0, 0, 0.08], rightUpperArm: [0, 0, 0.6], rightLowerArm: [0, 0, 0.2], leftUpperLeg: [0.2, 0, 0], rightUpperLeg: [-0.2, 0, 0],
      }), "leftHand"],
      ["자연스럽게", () => act(() => { studio.h().handleNaturalizePose(); }), "leftHand"],
      // 반전하면 고정점도 오른손으로 옮겨 간다.
      ["좌우 반전", () => act(() => { studio.h().handleMirrorPose("all"); }), "rightHand"],
    ];
    for (const [name, run, pin] of commands) {
      run();
      await studio.settle();
      expect(Object.keys(differences(pinned, studio.shown())).length, name).toBeGreaterThan(5);
      expect(pins(studio), name).toEqual([pin]);
      if (pin === "leftHand") expect(studio.fromPin(), name).toBeLessThan(0.005);
      expect(studio.h().notice, name).toBeNull();
      expect(studio.history(), name).toEqual({ entries: 3, index: 2, canUndo: true, canRedo: false });
      await studio.undo();
      expect(differences(pinned, studio.shown()), name).toEqual({});
      expect(studio.fromPin(), name).toBeLessThan(0.005);
      expect(studio.history(), name).toEqual({ entries: 3, index: 1, canUndo: true, canRedo: true });
    }
  }, 90_000);

  it("지금 자세를 다듬는 명령은 고정점에 닿지 못하면 누르기 전으로 돌아가고 실행 취소도 막히지 않는다", async () => {
    const { studio, start, pinned } = await openPinned();
    const commands: [name: string, run: (studio: Studio) => void][] = [
      ["상체 펴기", ({ h }) => h().handleStraightenUpperBody()],
      ["접지·균형", ({ h }) => h().handleGroundAndBalancePose()],
    ];
    for (const [name, run] of commands) {
      act(() => { run(studio); });
      await studio.settle();
      // 관절 핸들 카드가 화면 밖이어도 보이도록 창 위쪽 알림 띠에도 적는다.
      expect(studio.h().notice?.message, name).toBe(`변경 전 상태로 되돌렸어요. ${OUT_OF_REACH}`);
      expect(studio.h().jointHandleStatus, name).toBe(studio.h().notice?.message);
      expect(differences(pinned, studio.shown()), name).toEqual({});
      expect(studio.fromPin(), name).toBeLessThan(0.005);
      expect(studio.history(), name).toEqual({ entries: 2, index: 1, canUndo: true, canRedo: false });
    }
    // 닿는 자세를 고르면 지난 거절 알림은 사라진다.
    act(() => { studio.h().handlePoseSelect("point"); });
    await studio.settle();
    expect(studio.h().notice).toBeNull();
    await studio.undo();
    await studio.undo();
    expect(differences(start, studio.shown())).toEqual({});
  }, 90_000);

  it("새로 고른 자세가 고정점에 닿지 못하면 고정점을 풀고 그대로 입히고, 실행 취소 한 번에 고정점까지 돌아온다", async () => {
    let material: StudioPoseMaterial | null = null;
    const { studio, pinned } = await openPinned(async ({ h, settle, undo }) => {
      act(() => { h().handlePoseSelect("cheer"); });
      await settle();
      material = h().handleCapturePoseMaterial({ id: "raised-arms", name: "든 팔", scope: "full" });
      await undo();
    });
    const commands: [name: string, run: () => void][] = [
      ["프리셋", () => act(() => { studio.h().handlePoseSelect("cheer"); })],
      ["웹툰 프리셋", () => act(() => { studio.h().handleWebtoonPoseSelect("action-hero-landing"); })],
      ["내 포즈", () => act(() => { expect(studio.h().handleCustomPoseSelect(saved(ARMS_APART))).toBe(true); })],
      ["포즈 소재", () => act(() => {
        if (!material) throw new Error("포즈 소재를 만들지 못했습니다.");
        expect(studio.h().handleApplyPoseMaterial(material, "full")?.appliedBones).toContain("leftUpperArm");
      })],
      ["사진 포즈", () => act(() => { expect(studio.h().handlePhotoPoseApply(photo(ARMS_APART))).toBe(true); })],
      ["웹캠 멈춤", () => freezeWebcam(studio, ARMS_APART)],
    ];
    for (const [name, run] of commands) {
      run();
      const chosen = studio.shown();
      expect(differences(pinned, chosen).leftUpperArm, name).toBeGreaterThan(10);
      await studio.settle();
      expect(differences(chosen, studio.shown()), name).toEqual({});
      expect(studio.h().notice?.message, name).toBe(RELEASED);
      expect(studio.h().jointHandleStatus, name).toBe(RELEASED);
      expect(pins(studio), name).toEqual([]);
      expect(studio.history(), name).toEqual({ entries: 3, index: 2, canUndo: true, canRedo: false });
      await studio.undo();
      expect(differences(pinned, studio.shown()), name).toEqual({});
      expect(pins(studio), name).toEqual(["leftHand"]);
      expect(studio.fromPin(), name).toBeLessThan(0.005);
      // 되돌아왔으니 풀었다는 안내도 치운다.
      expect(studio.h().notice, name).toBeNull();
      expect(studio.history(), name).toEqual({ entries: 3, index: 1, canUndo: true, canRedo: true });
    }
  }, 120_000);

  it("두 손을 고정했으면 새로 고른 자세가 닿지 못하는 손만 풀고 나머지는 지킨다", async () => {
    const { studio } = await openPinned();
    const rightTarget = [-HAND_TARGET[0], HAND_TARGET[1], HAND_TARGET[2]] as const;
    act(() => { expect(studio.h().previewJointHandleIk("rightHand", rightTarget)).not.toBeNull(); });
    act(() => { studio.h().handleJointHandleIkCommit("rightHand", rightTarget); });
    await studio.settle();
    const rightFromPin = () => studio.vrm.humanoid.getNormalizedBoneNode("rightHand")
      ?.getWorldPosition(new Vector3()).distanceTo(new Vector3(...rightTarget));
    const both = studio.shown();
    expect(pins(studio)).toEqual(["leftHand", "rightHand"]);
    expect(rightFromPin()).toBeLessThan(0.005);

    act(() => { studio.h().handlePoseSelect("point"); });
    const chosen = studio.shown();
    await studio.settle();
    expect(pins(studio)).toEqual(["leftHand"]);
    expect(studio.fromPin()).toBeLessThan(0.005);
    expect(differences(chosen, studio.shown(), (name) => name.startsWith("right"))).toEqual({});
    expect(rightFromPin()).toBeGreaterThan(0.1);
    expect(studio.h().notice?.message).toBe(RELEASED);
    expect(studio.history()).toEqual({ entries: 4, index: 3, canUndo: true, canRedo: false });
    const kept = studio.shown();

    await studio.undo();
    expect(differences(both, studio.shown())).toEqual({});
    expect(pins(studio)).toEqual(["leftHand", "rightHand"]);
    await studio.redo();
    expect(differences(kept, studio.shown())).toEqual({});
    expect(pins(studio)).toEqual(["leftHand"]);
  }, 90_000);

  it("슬라이더로 고정점을 벗어나도 실행 취소 한 번이면 벗어나기 전으로 돌아간다", async () => {
    const { studio, pinned } = await openPinned();
    act(() => { studio.h().handleBoneRotationChange("chest", 1, 40); });
    await studio.settle();
    expect(studio.fromPin()).toBeGreaterThan(0.02);
    // 되돌리지 않았으므로 되돌렸다고 말하지 않는다.
    expect(studio.h().jointHandleStatus).toBe(OUT_OF_REACH);
    await studio.undo();
    expect(differences(pinned, studio.shown())).toEqual({});
    expect(studio.fromPin()).toBeLessThan(0.005);
    expect(studio.h().canUndo).toBe(true);
  }, 60_000);

  it.each<[string, (studio: Studio) => boolean]>([
    ["사진 포즈", ({ h }) => h().handlePhotoPoseApply(photo(ARMS_APART))],
    ["내 포즈", ({ h }) => h().handleCustomPoseSelect(saved(ARMS_APART))],
  ])("슬라이더로 고정점을 벗어난 뒤에도 %s를 고를 수 있고 한 번에 되돌아간다", async (_name, run) => {
    const { studio, pinned } = await openPinned();
    act(() => { studio.h().handleBoneRotationChange("chest", 1, 40); });
    await studio.settle();
    const slid = studio.shown();
    act(() => { expect(run(studio)).toBe(true); });
    const chosen = studio.shown();
    await studio.settle();
    expect(differences(chosen, studio.shown())).toEqual({});
    expect(pins(studio)).toEqual([]);
    await studio.undo();
    expect(differences(slid, studio.shown())).toEqual({});
    await studio.undo();
    expect(differences(pinned, studio.shown())).toEqual({});
    expect(pins(studio)).toEqual(["leftHand"]);
  }, 60_000);

  it("원고에 추가하거나 공유할 수 없을 때 기다리면 되는지, 고정점을 풀어야 하는지 구분해 알린다", async () => {
    const { studio } = await openPinned();
    const { h } = studio;
    const reasons = async () => {
      // 보이는 화면이 있어야 고정점까지 살핀다. 확인한 뒤에는 다른 캡처가 쓰지 않도록 되돌린다.
      h().captureRef.current.gl = {} as never;
      await act(async () => { await Promise.all([h().handleInsert(), h().handleSharePoseToServer()]); });
      h().captureRef.current.gl = null;
      return [h().error, h().jointHandleStatus];
    };
    act(() => { h().handlePoseSelect("point"); });
    expect(await reasons()).toEqual([
      "손·발 고정점을 현재 포즈에 맞추는 중이에요. 보정 완료 후 다시 추가해 주세요.",
      "손·발 고정점을 현재 포즈에 맞추는 중이에요. 완료 후 다시 공유해 주세요.",
    ]);
    await studio.settle();
    act(() => { h().handleBoneRotationChange("chest", 1, 40); });
    await studio.settle();
    act(() => { h().setJointHandleStatus(""); });
    expect(await reasons()).toEqual([OUT_OF_REACH, OUT_OF_REACH]);
  }, 60_000);

  it("문서가 같은 자세를 다른 숫자로 다시 적어도 고정점을 다시 맞추지 않는다", async () => {
    const { studio, pinned } = await openPinned();
    const before = studio.history();
    const [x, y, z] = studio.h().customBones.leftUpperArm?.rotation ?? [0, 0, 0];
    act(() => { studio.h().adoptDisplayedPose?.({ ...studio.h().customBones, leftUpperArm: { rotation: [x + 2 * Math.PI, y, z] } }); });
    expect(studio.h().persistentIkCaptureIsReady()).toBe(true);
    await studio.settle();
    expect(differences(pinned, studio.shown())).toEqual({});
    expect(studio.history()).toEqual(before);
  }, 60_000);
});
