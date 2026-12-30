// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveHandGripQuickPreset } from "../scene-3d/studio-3d-tactile-pose-controls";
import * as storage from "../scene-3d/studio-mannequin-bg3d-preset-sqlite-repository";
import { STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "../scene-3d/studio-mannequin-model";
import {
  canonicalizeStudioMannequinHands,
  normalizeStudioMannequinPose,
  serializeStudioMannequinState,
  type StudioMannequinPersistentState,
} from "../scene-3d/studio-mannequin-poses";
import { isCanonicalMannequinInput } from "../scene-3d/studio-mannequin-sqlite-state-validation";
import { applyUserPosePreset } from "../scene-3d/use-studio-mannequin-page-actions";
import type { ExtractedPoseMetadata } from "./reverse-cut-pose-extractor";
import {
  persistExtractedMannequinPoseState,
  usePoserExtractedPoseHandoff,
  type UsePoserExtractedPoseHandoffOptions,
} from "./use-poser-extracted-pose-handoff";
import type { UserPosePresetRecord } from "./user-pose-preset-store";
import * as presets from "./user-pose-preset-store";
import { persistSession } from "@/platform/auth-session-bridge";
import { useApp } from "@/shared/lib/store";
import { useToastStore } from "@/shared/lib/toast-store";

const originalGeneration = useApp.getState().authGeneration;
const initial: StudioMannequinPersistentState = {
  params: STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS,
  pose: normalizeStudioMannequinPose({
    joints: {
      leftUpperArm: [0.2, 0, 0.3], rightUpperArm: [0.2, 0, -0.35],
      leftHand: [0.12, 0, 0], rightHand: [-0.13, 0, 0],
    },
    pelvisOffset: [0.1, 0, 0],
  }),
  hands: canonicalizeStudioMannequinHands({
    fingerPose: { left: { index: [21, 32, 48] }, right: { index: [64, 72, 83] } },
    leftSplayDeg: { index: 12 }, rightSplayDeg: { index: -15 },
  }),
  rig: { expression: "angry", projection: "orthographic" },
};

const extracted: ExtractedPoseMetadata = {
  status: "extracted", quality: "high", overallConfidence: 0.88, lowConfidenceGroups: [],
  mannequinJoints: { leftUpperArm: [0, 0, 0], leftHand: [0, 0, 0], rightHand: [0, 0, 0] },
  pelvisOffset: [0, 0, 0], appliedJointCount: 3,
  expressionDetected: false, expressionId: "calm", handGrips: {}, handGripId: "open-hand",
};

function mockRepository() {
  const load = vi.fn<storage.StudioMannequinStateSqliteRepository["load"]>(async () => initial);
  const save = vi.fn<storage.StudioMannequinStateSqliteRepository["save"]>(async value => value);
  vi.spyOn(storage, "getProductStudioMannequinStateSqliteRepository").mockReturnValue({ authority: "sqlite", load, save });
  return { load, save };
}

function mountHandoff() {
  const options: UsePoserExtractedPoseHandoffOptions<string, string> = {
    refPoseParam: null, validLensIds: [], validSolverIds: [],
    cameraLens: "lens", activeLensFovDeg: 42, selectedShotId: "bust", jointSolver: "solver",
    activePosePresetId: null, activeBodyPreset: "neutral", activeExpression: "angry",
    lightingMoodId: "morning-sun", handGripId: "fist",
    applyBodyRef: { current: null }, quickActionRef: { current: null },
    setCameraLens: vi.fn(), setJointSolver: vi.fn(), setSelectedShotId: vi.fn(), setCameraRequest: vi.fn(),
    setActivePosePresetId: vi.fn(), setActiveBodyPreset: vi.fn(), setActiveExpression: vi.fn(),
    setLightingMoodRequest: vi.fn(), setHandGripRequest: vi.fn(), onReloadPanel: vi.fn(), pickLang: ko => ko,
  };
  const preset: UserPosePresetRecord = {
    id: "one-hand", name: "왼손 인사", note: "", createdAt: 1,
    cameraLensId: "lens", cameraFovDeg: 33, shotId: "full", jointSolverId: "solver",
    posePresetId: null, bodyPresetId: "neutral", lightingMoodId: "morning-sun",
    expressionId: "calm", handGripId: "open-hand",
    extractedPose: { ...extracted, handGrips: { left: "open-hand" } },
  };
  const verify = vi.spyOn(presets, "isStoredUserPosePresetCurrent").mockResolvedValue(true);
  const hook = renderHook(() => usePoserExtractedPoseHandoff(options));
  return { ...hook, options, verify, preset, apply: () => hook.result.current.handleApplyUserPreset(preset) };
}

afterEach(() => {
  cleanup();
  persistSession(null);
  vi.restoreAllMocks();
  useApp.setState({ authGeneration: originalGeneration });
  for (const item of useToastStore.getState().toasts) useToastStore.getState().dismiss(item.id);
});

describe("원고 자세를 포저로 전달", () => {
  it("다른 창에서 삭제한 포즈는 현재 인형에 적용하지 않고 목록을 다시 읽는다", async () => {
    const { load, save } = mockRepository();
    const { verify, apply, result, options, preset } = mountHandoff();
    const list = vi.spyOn(presets, "listUserPosePresets").mockResolvedValueOnce([preset]).mockResolvedValue([]);
    await act(async () => { await result.current.loadUserPresets(); });
    expect(result.current.userPresets).toEqual([preset]);
    verify.mockResolvedValue(false);
    await act(async () => { await apply(); });
    expect(list).toHaveBeenCalledTimes(2);
    expect(result.current.userPresets).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(options.setCameraRequest).not.toHaveBeenCalled();
  });

  it("계정 전환 뒤에는 옛 목록과 입력, 늦게 끝난 복원, 이전 화면의 저장을 차단한다", async () => {
    persistSession({ user: { id: "one" } });
    const { load } = mockRepository();
    const { verify, apply, result, rerender, preset } = mountHandoff();
    vi.spyOn(presets, "listUserPosePresets").mockResolvedValue([preset]);
    const save = vi.spyOn(presets, "saveUserPosePreset").mockResolvedValue(preset);
    await act(async () => {
      result.current.setPresetNameInput("새 인사");
      await result.current.loadUserPresets();
    });
    expect(result.current.userPresets).toEqual([preset]);
    const previous = result.current;
    let finish = () => {};
    verify.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(true); }));
    const pending = apply();
    act(() => persistSession({ user: { id: "two" } }));
    rerender();
    finish();
    await pending;
    await previous.handleSaveUserPreset();
    expect(result.current.presetNameInput).toBe("");
    expect(result.current.userPresets).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("나중에 연 목록이 먼저 도착하면 이전 조회 결과로 덮어쓰지 않는다", async () => {
    const { result, preset } = mountHandoff();
    let finish = () => {};
    vi.spyOn(presets, "listUserPosePresets")
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve([preset]); }))
      .mockResolvedValueOnce([]);
    const pending = result.current.loadUserPresets();
    await act(async () => {
      await result.current.loadUserPresets();
      finish();
      await pending;
    });
    expect(result.current.userPresets).toEqual([]);
  });

  it("관절을 편 동작도 반영하되 가려진 손·팔과 얼굴, 위치와 투영은 유지한다", async () => {
    const { save } = mockRepository();
    expect(await persistExtractedMannequinPoseState(extracted)).toBe(true);
    const next = save.mock.calls[0]?.[0];
    expect(next?.pose.joints.leftUpperArm).toBeUndefined();
    expect(next?.pose.joints.rightUpperArm).toEqual(initial.pose.joints.rightUpperArm);
    expect(next?.pose.joints.leftHand).toEqual(initial.pose.joints.leftHand);
    expect(next?.pose.joints.rightHand).toEqual(initial.pose.joints.rightHand);
    expect(next?.pose.pelvisOffset).toEqual(initial.pose.pelvisOffset);
    expect(next?.hands).toEqual(initial.hands);
    expect(next?.rig).toEqual(initial.rig);
  });

  it.each(["left", "right"] as const)("%s 쪽만 보이면 반대쪽의 손목과 손가락은 바꾸지 않는다", async side => {
    const { save } = mockRepository();
    const other = side === "left" ? "right" : "left";
    const grip = resolveHandGripQuickPreset("fist", side);
    expect(await persistExtractedMannequinPoseState({ ...extracted, handGrips: { [side]: "fist" } })).toBe(true);
    const next = save.mock.calls[0]?.[0];
    expect(next?.hands?.fingerPose[side]).toEqual(grip.fingerPose[side]);
    expect(next?.hands?.[side === "left" ? "leftSplayDeg" : "rightSplayDeg"]).toEqual(grip.splayDeg);
    expect(next?.pose.joints[side === "left" ? "leftHand" : "rightHand"]).toBeUndefined();
    expect(next?.hands?.fingerPose[other]).toEqual(initial.hands?.fingerPose[other]);
    const otherSplay = other === "left" ? "leftSplayDeg" : "rightSplayDeg";
    const otherWrist = other === "left" ? "leftHand" : "rightHand";
    expect(next?.hands?.[otherSplay]).toEqual(initial.hands?.[otherSplay]);
    expect(next?.pose.joints[otherWrist]).toEqual(initial.pose.joints[otherWrist]);
  });

  it("무표정을 실제로 읽은 경우에만 표정을 풀고 서로 다른 양손을 저장한다", async () => {
    const { save } = mockRepository();
    expect(await persistExtractedMannequinPoseState({
      ...extracted, expressionDetected: true, handGrips: { left: "fist", right: "open-hand" },
    })).toBe(true);
    const saved = save.mock.calls[0]?.[0];
    if (!saved) throw new Error("인형 상태가 저장소에 전달되지 않았어요.");
    const next = storage.parseCanonicalStudioMannequinSqliteState(serializeStudioMannequinState(saved));
    expect(isCanonicalMannequinInput(saved, next)).toBe(true);
    expect(next?.rig).toEqual({ projection: "orthographic" });
    expect(next?.hands?.fingerPose.left).toEqual(resolveHandGripQuickPreset("fist", "left").fingerPose.left);
    expect(next?.hands?.fingerPose.right).toEqual(resolveHandGripQuickPreset("open-hand", "right").fingerPose.right);
  });

  it("적용할 몸 관절이 없으면 현재 상태를 다시 쓰지 않는다", async () => {
    const { save } = mockRepository();
    expect(await persistExtractedMannequinPoseState({ ...extracted, status: "overlay-only" })).toBe(false);
    expect(await persistExtractedMannequinPoseState({ ...extracted, mannequinJoints: {} })).toBe(false);
    expect(await persistExtractedMannequinPoseState({ ...extracted, mannequinJoints: { leftHand: [0, 0, 0] } })).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it.each(["읽기", "쓰기"])("%s 실패 때 적용·완료를 보류하고 다시 시도한 한 번만 반영한다", async failure => {
    const { load, save } = mockRepository();
    if (failure === "읽기") load.mockRejectedValueOnce(new Error("read failed"));
    else save.mockRejectedValueOnce(new Error("write failed"));
    const { options, apply } = mountHandoff();
    await act(async () => { await apply(); });
    expect(save).toHaveBeenCalledTimes(failure === "읽기" ? 0 : 1);
    expect(options.onReloadPanel).not.toHaveBeenCalled();
    expect(options.setCameraRequest).not.toHaveBeenCalled();
    const notices = useToastStore.getState().toasts;
    expect(notices.map(item => item.tone)).toEqual(["error"]);
    const retry = notices[0]?.action;
    expect(retry?.label).toBe("다시 시도");
    act(() => { retry?.onAction(); retry?.onAction(); });
    await waitFor(() => expect(options.onReloadPanel).toHaveBeenCalledTimes(1));
    expect(load).toHaveBeenCalledTimes(2);
    expect(options.setCameraRequest).toHaveBeenCalledTimes(1);
    expect(options.setActiveExpression).not.toHaveBeenCalled();
    expect(options.setHandGripRequest).not.toHaveBeenCalled();
    const successes = useToastStore.getState().toasts.filter(item => item.tone === "success");
    expect(successes).toHaveLength(1);
    expect(successes[0]?.message).toContain("표정·오른손 유지");
  });

  it.each(["계정 전환", "참고 닫기", "화면 이탈"])("%s 뒤 늦은 읽기 결과는 저장하지 않는다", async reason => {
    const { load, save } = mockRepository();
    const { options, apply, result, unmount } = mountHandoff();
    let finish = () => {};
    load.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(initial); }));
    const pending = apply();
    await waitFor(() => expect(load).toHaveBeenCalledOnce());
    if (reason === "계정 전환") act(() => useApp.setState({ authGeneration: originalGeneration + 1 }));
    else if (reason === "참고 닫기") act(() => result.current.setRefPoseOverlay(null));
    else unmount();
    finish();
    await pending;
    expect(save).not.toHaveBeenCalled();
    expect(options.onReloadPanel).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("저장 중 계정이 바뀌면 새 화면을 갱신하거나 성공을 표시하지 않는다", async () => {
    const { save } = mockRepository();
    save.mockImplementationOnce(async value => {
      useApp.setState({ authGeneration: originalGeneration + 1 });
      return value;
    });
    const { options, apply } = mountHandoff();
    await act(async () => { await apply(); });
    expect(save).toHaveBeenCalledOnce();
    expect(options.onReloadPanel).not.toHaveBeenCalled();
    expect(options.setCameraRequest).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("내 포즈를 복원할 때 양손의 세부 포즈를 몸과 같은 편집 기록으로 적용한다", async () => {
    const commitPoseWithHistory = vi.fn<NonNullable<Parameters<typeof applyUserPosePreset>[0]["presetEdit"]>["commitPoseWithHistory"]>(
      pose => pose,
    );
    const figure = {
      morphBaseParamsRef: { current: initial.params }, setLastPosePresetId: vi.fn(),
      presetEdit: { jointLocksRef: { current: {} }, commitParams: vi.fn(), commitPoseWithHistory },
    };
    expect(await applyUserPosePreset(figure, initial.params, initial.pose, vi.fn(), async () => true, initial.hands))
      .toBe("applied");
    expect(commitPoseWithHistory).toHaveBeenCalledExactlyOnceWith(initial.pose, { hands: initial.hands }, { preservePlacement: true });
  });
});
