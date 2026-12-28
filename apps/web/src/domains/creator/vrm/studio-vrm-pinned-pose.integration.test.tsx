// @vitest-environment jsdom
import "./studio-vrm-webcam-pose.test-fixture";
import { act } from "@testing-library/react";
import { Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { evaluateStudioVrmaPresetToPose } from "./studio-vrm-motion-clips";
import { differences, openStudio, photoOf, type Angles, type Studio } from "./studio-vrm-pose-history.test-fixture";

import type { StudioPoseMaterial } from "../character-platform/pose-material";
import type { CustomPose } from "./StudioVrmPoserTypes";

const OUT_OF_REACH = "고정한 손·발이 닿지 않는 자세예요. 고정점을 풀거나 옮겨 주세요.";
const RELEASED = "고정한 손·발이 닿지 않는 자세라 고정점을 풀고 적용했어요.";

/** 팔 길이보다 먼 앞쪽. 팔이 끝까지 펴진 채 고정되므로 어깨가 조금만 물러나도 손이 닿지 않는다. */
const FAR_AHEAD = [0.11, 1.27, 0.6] as const;
/** 두 팔을 벌리고 몸을 뒤로 젖혀 어깨가 물러나는 자세. */
const ARMS_APART: Angles = { spine: [-0.3, 0, 0], leftUpperArm: [0, 0, -0.3], leftLowerArm: [0, 0, -0.2], rightUpperArm: [0, 0, 0.3] };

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
const handAt = ({ vrm }: Studio, name: "leftHand" | "rightHand") => (
  vrm.humanoid.getNormalizedBoneNode(name)!.getWorldPosition(new Vector3())
);

describe("손을 고정한 채 쓰는 포즈 명령", () => {
  it("고급 편집에서 수정 뒤 잠근 검지도 실제 실행 취소와 다시 실행을 따라 원고와 화면이 함께 돌아온다", async () => {
    const studio = await openStudio({ withDocument: true });
    const { h, settle } = studio;
    const name = "rightIndexProximal";
    const rotation = () => studio.authoring()?.snapshot.document.pose.bones[name];
    act(() => { h().handlePoseSelect("xp_double_v"); });
    await settle();
    const original = rotation();
    const start = h().fingerEdits[name];
    expect(original).toBeDefined();
    act(() => { h().handleBoneRotationChange(name, 2, 35); });
    await settle();
    const edited = rotation();
    expect(edited).not.toEqual(original);
    act(() => h().setLockedPoseBones([name]));
    await studio.undo();
    expect(h().lockedPoseBones).toContain(name);
    expect(h().fingerEdits[name]).toEqual(start);
    expect(rotation()).toEqual(original);
    await studio.redo();
    expect(h().lockedPoseBones).toContain(name);
    expect(h().fingerEdits[name]?.[2]).toBeCloseTo(35 * Math.PI / 180);
    expect(rotation()).toEqual(edited);
  }, 60_000);

  async function openPinned(target?: Parameters<Studio["moveLeftHand"]>[0], beforePin?: (studio: Studio) => Promise<void>) {
    const studio = await openStudio({ withDocument: true });
    // 기본 서기는 몸이 조금 앞으로 기울어 있어, 몸을 세우는 자세마다 어깨가 물러난다.
    act(() => { studio.h().handlePoseSelect("default"); });
    await studio.settle();
    await beforePin?.(studio);
    const start = studio.shown();
    studio.moveLeftHand(target);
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
      expect(studio.history(), name).toEqual({ entries: 4, index: 3, canUndo: true, canRedo: false });
      await studio.undo();
      expect(differences(pinned, studio.shown()), name).toEqual({});
      expect(studio.fromPin(), name).toBeLessThan(0.005);
      expect(studio.history(), name).toEqual({ entries: 4, index: 2, canUndo: true, canRedo: true });
    }
  }, 90_000);

  it("지금 자세를 다듬는 명령은 고정점에 닿지 못하면 누르기 전으로 돌아가고 실행 취소도 막히지 않는다", async () => {
    // 30cm 떠 있는 몸을 바닥으로 내리면 고정한 손이 어깨를 따라가지 못한다.
    const [x, y, z] = FAR_AHEAD;
    const { studio, start, pinned } = await openPinned([x, y + 0.3, z], async ({ h, settle }) => {
      act(() => { h().setCustomYOffset(0.3); });
      await settle();
    });
    const history = studio.history();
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
      expect(studio.history(), name).toEqual(history);
    }
    // 같은 높이에서 앞으로 숙여 고정한 손에 닿는 자세를 고르면 지난 거절 알림은 사라진다.
    act(() => { studio.h().handleCustomPoseSelect({ ...saved({ spine: [0.3, 0, 0] }), yOffset: 0.3 }); });
    await studio.settle();
    expect(studio.h().notice).toBeNull();
    await studio.undo();
    await studio.undo();
    expect(differences(start, studio.shown())).toEqual({});
  }, 90_000);

  it("새로 고른 자세가 고정점에 닿지 못하면 고정점을 풀고 그대로 입히고, 실행 취소 한 번에 고정점까지 돌아온다", async () => {
    let material: StudioPoseMaterial | null = null;
    const { studio, pinned } = await openPinned(FAR_AHEAD, async ({ h, settle, undo }) => {
      act(() => { h().handlePoseSelect("cheer"); });
      await settle();
      material = h().handleCapturePoseMaterial({ id: "raised-arms", name: "든 팔", scope: "full" });
      await undo();
    });
    const commands: [name: string, run: () => void][] = [
      ["프리셋", () => act(() => { studio.h().handlePoseSelect("cheer"); })],
      ["웹툰 프리셋", () => act(() => { studio.h().handleWebtoonPoseSelect("dramatic-shock-stepback"); })],
      ["모션 클립", () => act(() => {
        studio.h().handleMotionClipSelect(evaluateStudioVrmaPresetToPose({ clipId: "vrma-dramatic-turn", cutIndex: 3 }));
      })],
      ["내 포즈", () => act(() => { expect(studio.h().handleCustomPoseSelect(saved(ARMS_APART))).toBe(true); })],
      ["포즈 소재", () => act(() => {
        if (!material) throw new Error("포즈 소재를 만들지 못했습니다.");
        expect(studio.h().handleApplyPoseMaterial(material, "full")?.appliedBones).toContain("leftUpperArm");
      })],
      ["사진 포즈", () => act(() => { expect(studio.h().handlePhotoPoseApply(photoOf(ARMS_APART))).toBe(true); })],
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
      expect(studio.history(), name).toEqual({ entries: 4, index: 3, canUndo: true, canRedo: false });
      await studio.undo();
      expect(differences(pinned, studio.shown()), name).toEqual({});
      expect(pins(studio), name).toEqual(["leftHand"]);
      expect(studio.fromPin(), name).toBeLessThan(0.005);
      // 되돌아왔으니 풀었다는 안내도 치운다.
      expect(studio.h().notice, name).toBeNull();
      expect(studio.history(), name).toEqual({ entries: 4, index: 2, canUndo: true, canRedo: true });
    }
  }, 120_000);

  it("두 손을 고정했으면 새로 고른 자세가 닿지 못하는 손만 풀고 나머지는 지킨다", async () => {
    const { studio } = await openPinned();
    const rightTarget = [-FAR_AHEAD[0], FAR_AHEAD[1], FAR_AHEAD[2]] as const;
    act(() => { expect(studio.h().previewJointHandleIk("rightHand", rightTarget)).not.toBeNull(); });
    act(() => { studio.h().handleJointHandleIkCommit("rightHand", rightTarget); });
    const rightPin = handAt(studio, "rightHand");
    await studio.settle();
    const rightFromPin = () => handAt(studio, "rightHand").distanceTo(rightPin);
    const both = studio.shown();
    expect(pins(studio)).toEqual(["leftHand", "rightHand"]);
    expect(rightFromPin()).toBeLessThan(0.005);

    act(() => { studio.h().handlePoseSelect("cheer"); });
    const chosen = studio.shown();
    await studio.settle();
    expect(pins(studio)).toEqual(["leftHand"]);
    expect(studio.fromPin()).toBeLessThan(0.005);
    expect(differences(chosen, studio.shown(), (name) => name.startsWith("right"))).toEqual({});
    expect(rightFromPin()).toBeGreaterThan(0.1);
    expect(studio.h().notice?.message).toBe(RELEASED);
    expect(studio.history()).toEqual({ entries: 5, index: 4, canUndo: true, canRedo: false });
    const kept = studio.shown();

    await studio.undo();
    expect(differences(both, studio.shown())).toEqual({});
    expect(pins(studio)).toEqual(["leftHand", "rightHand"]);
    await studio.redo();
    expect(differences(kept, studio.shown())).toEqual({});
    expect(pins(studio)).toEqual(["leftHand"]);
  }, 90_000);

  it("팔 길이보다 멀리 끌면 손이 멈춘 자리에 고정해, 이어서 다른 손을 끌고 자세를 다듬을 수 있다", async () => {
    const { studio, pinned } = await openPinned(FAR_AHEAD);
    const { h } = studio;
    expect(handAt(studio, "leftHand").distanceTo(new Vector3(...h().ikConstraints[0]!.target))).toBeLessThan(0.0001);
    expect(handAt(studio, "leftHand").distanceTo(new Vector3(...FAR_AHEAD))).toBeGreaterThan(0.1);

    const target = handAt(studio, "rightHand").add(new Vector3(0, 0.1, 0.1));
    act(() => { expect(h().previewJointHandleIk("rightHand", target.toArray())).not.toBeNull(); });
    expect(handAt(studio, "rightHand").distanceTo(target)).toBeLessThan(0.001);
    expect(studio.fromPin()).toBeLessThan(0.002);
    act(() => { h().handleJointHandleIkRollback("rightHand"); });
    await studio.settle();

    act(() => { h().handleNaturalizePose(); });
    await studio.settle();
    expect(h().notice).toBeNull();
    expect(Object.keys(differences(pinned, studio.shown())).length).toBeGreaterThan(5);
    expect(studio.fromPin()).toBeLessThan(0.005);
  }, 60_000);

  it("한 손을 고정한 채 다른 손을 멀리 끌어도 시작 자세로 튀지 않고 닿는 데까지 간다", async () => {
    const { studio, pinned } = await openPinned();
    const reaches = [0.05, 0.3].map((beyond) => {
      const target = [-FAR_AHEAD[0], FAR_AHEAD[1], FAR_AHEAD[2] + beyond] as const;
      act(() => { expect(studio.h().previewJointHandleIk("rightHand", target)).not.toBeNull(); });
      expect(studio.fromPin()).toBeLessThan(0.002);
      return handAt(studio, "rightHand");
    });
    // 끝까지 편 손은 더 멀리 끌어도 거의 같은 자리에 있다.
    expect(reaches[0]!.z).toBeGreaterThan(0.38);
    expect(reaches[0]!.distanceTo(reaches[1]!)).toBeLessThan(0.02);
    act(() => { studio.h().handleJointHandleIkRollback("rightHand"); });
    await studio.settle();
    expect(differences(pinned, studio.shown())).toEqual({});
  }, 60_000);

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
    ["사진 포즈", ({ h }) => h().handlePhotoPoseApply(photoOf(ARMS_APART))],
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
    // 보정은 다음 프레임에 끝난다. 느린 기기에서도 그 전에 누른 것이 되도록 확인하는 동안 프레임을 붙잡아 둔다.
    const frames = new Map<number, FrameRequestCallback>();
    let next = 0;
    const held = [
      vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((run) => { frames.set(next += 1, run); return next; }),
      vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); }),
    ];
    act(() => { h().handlePoseSelect("point"); });
    expect(await reasons()).toEqual([
      "손·발 고정점을 현재 포즈에 맞추는 중이에요. 보정 완료 후 다시 추가해 주세요.",
      "손·발 고정점을 현재 포즈에 맞추는 중이에요. 완료 후 다시 공유해 주세요.",
    ]);
    held.forEach((spy) => { spy.mockRestore(); });
    act(() => { frames.forEach((run) => { run(performance.now()); }); });
    expect(h().jointHandleStatus).toBe("고정점 1개를 현재 포즈에 다시 맞췄어요.");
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
