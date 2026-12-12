// @vitest-environment jsdom

import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { mergeStudioVrmFingerRotationsIntoBones } from "./studio-vrm-poser-helpers";
import {
  applyExpressionWeightsToVrm,
  applyPoserVisualState,
  planFullStateRestore,
  serializeFullVrmState,
} from "./studio-vrm-poser-utils";
import {
  createStudioVrmFullStateHistory,
  resetStudioVrmFullStateHistory,
  stepStudioVrmFullStateHistory,
} from "./studio-vrm-state-history";
import { StudioVrmPoseClipboard } from "./StudioVrmPoseClipboard";
import { useStudioVrmPoserPoseLibrary } from "./useStudioVrmPoserPoseLibrary";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";
import type { CustomPose } from "./StudioVrmPoserTypes";

// 실제 클립보드 명령, 검증, 저장 포즈 병합과 이력을 함께 사용하고 모델 출력만 관찰한다.
vi.mock("./studio-vrm-poser-utils", async original => ({
  ...await original<typeof import("./studio-vrm-poser-utils")>(),
  applyPoserVisualState: vi.fn(),
  applyExpressionWeightsToVrm: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const hands = { ...createStudioVrmHandPose("left", "fingerHeart"), ...createStudioVrmHandPose("right", "fist") };
const body = {
  head: { rotation: [0.1, 0.2, 0] },
  leftUpperArm: { direction: { sideX: 0.4, y: -0.8 } },
  leftHand: { rotation: [0, 0.3, 0] },
  rightHand: { rotation: [0, -0.4, 0] },
  rightFoot: { rotation: [0.2, 0, 0] },
} as const;
const saved: CustomPose = {
  id: "custom-portrait", label: "대화", bones: mergeStudioVrmFingerRotationsIntoBones(body, hands),
  expressionWeights: { happy: 0.6 }, yOffset: 0.25,
  poseTranslations: { version: 1, root: [0.2, 0, 0], hips: [0, 0.1, 0], spine: [0, 0, 0.2] },
};

function fixture({ preserve = false, locked = [], pinned = false }: {
  preserve?: boolean; locked?: readonly string[]; pinned?: boolean;
} = {}) {
  const before = serializeFullVrmState({
    modelId: "target", poseId: "wave", expressionId: "sad", expressionWeights: { sad: 1 },
    bones: { head: { rotation: [0.7, 0, 0] }, rightHand: { rotation: [0, 0, 0.2] } },
    fingerOverrides: { ...createStudioVrmHandPose("left", "peace"), ...createStudioVrmHandPose("right", "open") },
    bodyRotation: 0.7, yOffset: 0.1,
    ikConstraints: pinned ? [{ effector: "leftFoot", enabled: true, locked: true, target: [0, 0, 0], pole: null }] : [],
  });
  const clipboard = { value: "" };
  vi.stubGlobal("navigator", { clipboard: {
    writeText: async (value: string) => { clipboard.value = value; },
    readText: async () => clipboard.value,
  } });
  const vrm = { humanoid: { getNormalizedBoneNode: vi.fn((_name: string) => true) } };
  const history = { current: createStudioVrmFullStateHistory() };
  const h: StudioVrmPoserHost = {
    open: true, status: "ready", vrm, vrmRef: { current: vrm },
    activeModelId: before.modelId, captureFullState: () => before, lockedPoseBones: locked,
    customBones: body, fingerEdits: hands, expressionWeights: saved.expressionWeights,
    customYOffset: saved.yOffset, poseTranslations: saved.poseTranslations,
    preserveExpression: preserve, bodyScale: { height: 1, width: 1 }, vrmPropItems: [],
    fullStateHistoryRef: history, setCanUndo: vi.fn(), setCanRedo: vi.fn(),
    persistentIkCaptureIsReady: () => true, currentPersistentIkSignature: () => "next",
    persistentIkResolvedSignatureRef: { current: "before" }, pendingPersistentIkCommandRef: { current: null },
    jointIkTransactionRef: { current: null }, setPersistentIkReconciling: vi.fn(),
    setCustomBones: vi.fn(), setFingerEdits: vi.fn(), setPoseTranslations: vi.fn(), setCustomYOffset: vi.fn(),
    setActivePoseId: vi.fn(), setActiveExpressionId: vi.fn(), setExpressionWeights: vi.fn(), notify: vi.fn(),
  };
  const hook = renderHook(() => useStudioVrmPoserPoseLibrary(h));
  return { before, clipboard, h, history, hook, vrm };
}

describe("내 포즈와 포즈 클립보드", () => {
  it("이름을 붙여 저장한 자세에는 각 손의 관절과 몸, 표정이 포함된다", async () => {
    const { h, hook } = fixture();
    const persist = vi.fn(async () => undefined);
    const poses: { current: CustomPose[] } = { current: [] };
    const tail = { current: Promise.resolve() };
    Object.assign(h, {
      savedPosesRef: poses, savedPoses: [], setSavedPoses: vi.fn(),
      creativeRepository: { saveCustomPoses: persist },
      vrmCreativeMountedRef: { current: true }, vrmCreativeMutationGenerationRef: { current: 0 },
      vrmCreativeMutationTailRef: tail, vrmCreativeDirtyAuthoritiesRef: { current: new Set() },
      setVrmCreativePersistenceStatus: vi.fn(), setVrmCreativePersistenceMessage: vi.fn(),
    });
    hook.rerender();
    expect(h.handleSavePose("  ")).toBe(false);
    expect(h.handleSavePose("앉기".repeat(41))).toBe(false);
    expect(poses.current).toHaveLength(0);
    expect(h.handleSavePose("  쉬는   중  ")).toBe(true);
    await tail.current;
    expect(poses.current).toEqual([expect.objectContaining({
      label: "쉬는 중", bones: saved.bones, yOffset: saved.yOffset, expressionWeights: saved.expressionWeights,
    })]);
    expect(persist).toHaveBeenCalledWith(poses.current);
    expect(h.setVrmCreativePersistenceStatus).toHaveBeenLastCalledWith("sqlite");
    h.vrmRef.current = null;
    expect(h.handleSavePose("이전 모델")).toBe(false);
    expect(persist).toHaveBeenCalledOnce();
  });

  it("양손 30개 관절과 몸, 표정, 이동을 한 번에 붙여넣고 한 단계로 되돌리거나 다시 적용한다", async () => {
    const { before, h, history, clipboard, vrm } = fixture();
    await h.handleCopyPose();
    const copied = JSON.parse(clipboard.value);
    expect(copied.bones).toEqual(JSON.parse(JSON.stringify(saved.bones)));
    expect(copied.modelId).toBeUndefined();
    await h.handlePastePose();
    const copiedHands = JSON.parse(JSON.stringify(hands));
    expect(Object.keys(copiedHands)).toHaveLength(30);
    expect(h.setCustomBones).toHaveBeenCalledWith(body);
    expect(h.setFingerEdits).toHaveBeenCalledWith(copiedHands);
    expect(h.setExpressionWeights).toHaveBeenCalledWith(saved.expressionWeights);
    expect(applyExpressionWeightsToVrm).toHaveBeenCalledWith(vrm, saved.expressionWeights);
    expect(applyPoserVisualState).toHaveBeenCalledWith(vrm, expect.objectContaining({
      bones: body, yOffset: saved.yOffset, poseTranslations: saved.poseTranslations, fingerEdits: copiedHands,
    }));
    expect(history.current.entries).toHaveLength(2);
    const undo = stepStudioVrmFullStateHistory(history.current, -1, "target");
    expect(undo.snapshot).toEqual(before);
    const redo = stepStudioVrmFullStateHistory(undo.history, 1, "target");
    if (!redo.snapshot) throw new Error("다시 실행할 자세가 없습니다.");
    expect(planFullStateRestore(redo.snapshot)).toMatchObject({
      modelId: "target", bodyRotation: before.bodyRotation, strippedBones: body, fingerOverrides: copiedHands,
      expressionWeights: saved.expressionWeights, yOffset: saved.yOffset, poseTranslations: saved.poseTranslations,
    });
  });

  it.each(["left", "right"] as const)("%s 손을 선택하면 반대 손, 나머지 몸과 위치 및 표정을 유지한다", async side => {
    const { before, h, history } = fixture();
    await h.handleCopyPose();
    await h.handlePastePose(`${side}-hand`);
    const next = history.current.entries[1];
    const other = side === "left" ? "right" : "left";
    expect(next?.bones).toEqual({ ...before.bones, [`${side}Hand`]: body[`${side}Hand`] });
    expect(next?.fingerOverrides?.[`${side}IndexProximal`]).toEqual(hands[`${side}IndexProximal`]);
    expect(next?.fingerOverrides?.[`${other}IndexProximal`]).toEqual(before.fingerOverrides?.[`${other}IndexProximal`]);
    expect(next?.poseTranslations).toEqual(before.poseTranslations);
    expect(next?.yOffset).toBe(before.yOffset);
    expect(next?.expressionWeights).toEqual(before.expressionWeights);
    expect(h.setExpressionWeights).not.toHaveBeenCalled();
  });

  it("잠긴 관절과 모델에 없는 관절을 유지하고 표정 유지 옵션을 따른다", () => {
    const { h, history, before, vrm } = fixture({ preserve: true, locked: ["hips", "head", "leftIndexProximal"] });
    vrm.humanoid.getNormalizedBoneNode.mockImplementation(name => name !== "rightHand");
    expect(h.handleCustomPoseSelect(saved)).toBe(true);
    const next = history.current.entries[1];
    expect(next?.bones.head).toEqual(before.bones.head);
    expect(next?.bones.rightHand).toEqual(before.bones.rightHand);
    expect(next?.fingerOverrides?.leftIndexProximal).toEqual(before.fingerOverrides?.leftIndexProximal);
    expect(next?.fingerOverrides?.rightIndexProximal).toEqual(hands.rightIndexProximal);
    expect(next?.poseTranslations.root).toEqual(before.poseTranslations.root);
    expect(next?.poseTranslations.spine).toEqual(saved.poseTranslations.spine);
    expect(next?.yOffset).toBe(before.yOffset);
    expect(next?.expressionWeights).toEqual(before.expressionWeights);
    expect(next?.expressionId).toBe(before.expressionId);
  });

  it("손이 저장되지 않은 포즈는 현재 손을 유지하고 적용할 관절이 없으면 이력을 남기지 않는다", () => {
    const { before, h, history } = fixture();
    const torso = { ...saved, bones: { head: body.head } };
    expect(h.handleCustomPoseSelect(torso, "left-hand")).toBe(false);
    expect(history.current.entries).toHaveLength(0);
    expect(h.handleCustomPoseSelect(torso, "upper")).toBe(true);
    expect(h.setFingerEdits).toHaveBeenCalledWith(before.fingerOverrides);
  });

  it("보정 중인 고정점이 있으면 해결 전 상태를 이력에 넣지 않는다", () => {
    const { h, history, before } = fixture({ pinned: true });
    expect(h.handleCustomPoseSelect(saved)).toBe(true);
    expect(h.pendingPersistentIkCommandRef.current).toMatchObject({
      before, candidateAfter: { fingerOverrides: hands, bones: body, expressionWeights: saved.expressionWeights },
    });
    expect(history.current.entries).toHaveLength(0);
    expect(h.handleCustomPoseSelect(saved)).toBe(false);
  });

  it.each(["model", "generation", "lock", "close"])("클립보드 응답 전에 %s 상태가 바뀌면 이전 요청을 폐기한다", async change => {
    const { h, history, hook } = fixture();
    await h.handleCopyPose();
    const pending = h.handlePastePose();
    if (change === "model") h.activeModelId = "other";
    if (change === "generation") history.current = resetStudioVrmFullStateHistory(history.current);
    if (change === "lock") h.lockedPoseBones = ["rightHand"];
    if (change === "close") h.open = false;
    hook.rerender();
    await pending;
    expect(h.setCustomBones).not.toHaveBeenCalled();
    expect(history.current.entries).toHaveLength(0);
  });

  it("브라우저가 클립보드를 허용하지 않을 때도 탭 안에서 양손 포즈를 복사한다", async () => {
    const { h, history } = fixture();
    vi.stubGlobal("navigator", {});
    const storage = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { setItem: storage.set.bind(storage), getItem: storage.get.bind(storage) });
    await h.handleCopyPose();
    await h.handlePastePose();
    expect(history.current.entries[1]?.fingerOverrides).toEqual(JSON.parse(JSON.stringify(hands)));
  });

  it("잘못된 손가락 값이 섞인 클립보드는 유효한 몸도 부분 적용하지 않는다", async () => {
    const { h, clipboard, history } = fixture();
    clipboard.value = JSON.stringify({ ...saved, bones: { ...body, leftIndexDistal: { rotation: [0, null, 0] } } });
    await h.handlePastePose();
    expect(h.notify).toHaveBeenCalledWith(expect.any(String), "error");
    expect(h.setCustomBones).not.toHaveBeenCalled();
    expect(history.current.entries).toHaveLength(0);
  });

  it("선택한 부위를 붙여넣기 명령에 전달하고 인물이 바뀌면 전신으로 돌아간다", () => {
    const onCopy = vi.fn();
    const onPaste = vi.fn();
    const control = (id: string) => <StudioVrmPoseClipboard key={id} onCopy={onCopy} onPaste={onPaste} disabled={false} />;
    const view = render(control("one"));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "right-hand" } });
    fireEvent.click(screen.getByRole("button", { name: /붙여넣기|Paste/u }));
    expect(onPaste).toHaveBeenCalledWith("right-hand");
    view.rerender(control("two"));
    expect(screen.getByRole("combobox")).toHaveProperty("value", "full");
  });
});
