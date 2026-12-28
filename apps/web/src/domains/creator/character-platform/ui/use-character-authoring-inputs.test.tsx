/** @vitest-environment jsdom */

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n-core";

import { CharacterFingerSpreadControl } from "../sculpt-workspace/CharacterFingerSpreadControl";
import { readStudioVrmFingerSpreadDegrees } from "../../vrm/studio-vrm-hand-poses";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { readStudioVrmFingerCurlDegrees } from "../../vrm/studio-vrm-finger-curl";
import { VrmBoneSmoother } from "../../vrm/studio-vrm-bone-smoother";
import { createStudioVrmWebcamHandPreview } from "../../vrm/studio-vrm-webcam-hand-preview";
import { applyFingerRotations } from "../../vrm/studio-vrm-poser-utils";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, type CharacterDocumentV3 } from "../document/character-document-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { useCharacterAuthoringAuthority } from "./use-character-authoring-authority";
import { useCharacterAuthoringInputs } from "./use-character-authoring-inputs";

import type { FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import type { StudioVrmPhotoPoseApplyPayload } from "../../vrm/StudioVrmPhotoPoseScanner";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

afterEach(cleanup);

function fixture(legacyFingers = false, originalCutFingers?: FingerRotationMap) {
  const vrm = createAuthoringPoseVrm();
  const nativeFingers = legacyFingers ? { leftIndexProximal: [0, 0, -0.2] as const } : {};
  applyFingerRotations(vrm, nativeFingers);
  const recipe = createEmptyCharacterRecipe();
  const initial = { ...migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:input-test", model: { assetId: "hero", assetVersion: "1", contentSha256: null,
      mode: "canonical", topologyFamily: "toon-standard", topologyRevision: "v1", rigRevision: "v1", morphRevision: "v1", rendererRevision: "v1" },
    compatibility: { grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "v1" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-09-27T00:00:00.000Z",
  })), pose: captureCharacterPoseRuntimeV3({ source: vrm, poseId: "before", generationId: 0, includeFingers: !legacyFingers }) };
  const rows = new Map<string, string>();
  const repository = new CharacterDocumentV3Repository({ storeFactory: async () => ({
    get: async (key) => rows.get(key) ?? null,
    set: async (key, value) => { rows.set(key, value); }, delete: async (key) => { rows.delete(key); },
  }) });
  const host = poserTestHost({ vrm, status: "ready", activeModelId: "hero", setJointHandleStatus: vi.fn(), setWebcamActive: vi.fn(), updateFingerCurl: vi.fn(), fingerEdits: nativeFingers });
  const initialProps: {
    h: StudioVrmPoserHost; document?: CharacterDocumentV3; advanced?: boolean; cut?: FingerRotationMap;
  } = { h: host, cut: originalCutFingers };
  const hook = renderHook(({ h, document = initial, advanced = false, cut }: typeof initialProps) => {
    const [fingerEdits, setFingerEdits] = useState<FingerRotationMap>(nativeFingers);
    const [lockedPoseBones, setLockedPoseBones] = useState<StudioVrmPoserHost["lockedPoseBones"]>([]);
    const native: StudioVrmPoserHost = legacyFingers ? { ...h, fingerEdits, setFingerEdits, lockedPoseBones, setLockedPoseBones } : h;
    const authoring = useCharacterAuthoringAuthority(document, "input-test", { repository, autosave: false, synchronizeProjection: false });
    return { authoring, native, input: useCharacterAuthoringInputs(native, authoring, !advanced, cut) };
  }, { initialProps });
  return { hook, host, vrm, rows, repository, initial };
}

const payload: StudioVrmPhotoPoseApplyPayload = {
  sourceName: "pose.png", bones: { leftUpperArm: [0.2, 0.3, 0.4] },
  fingerEdits: { leftIndexProximal: [0, 0.1, 0.5] }, detectedHandSides: ["left"], landmarks: [], worldLandmarks: [],
  confidence: { overall: 0.9, coverage: 0.9, quality: "high", lowConfidenceGroups: [],
    groups: { torso: 1, leftArm: 1, rightArm: 1, leftLeg: 1, rightLeg: 1 },
    joints: { leftShoulder: 1, rightShoulder: 1, leftElbow: 1, rightElbow: 1, leftWrist: 1, rightWrist: 1,
      leftHip: 1, rightHip: 1, leftKnee: 1, rightKnee: 1, leftAnkle: 1, rightAnkle: 1 } },
};

async function ready(f: ReturnType<typeof fixture>) {
  await waitFor(() => expect(f.hook.result.current.authoring.hydrated).toBe(true));
}

describe("손가락·사진·웹캠 UI 입력의 V3 연결", () => {
  it("영어에서는 손가락 편집 이력에 등록된 영어 문구를 사용한다", async () => {
    const previous = useI18n.getState().lang;
    act(() => { useI18n.setState({ lang: "en" }); });
    try {
      const f = fixture(); await ready(f);
      act(() => { f.hook.result.current.input.updateFingerCurl("left", 35, "index"); });
      expect(f.hook.result.current.authoring.snapshot.recentLabels[0]).toBe("Finger curl");
    } finally {
      act(() => { useI18n.setState({ lang: previous }); });
    }
  });
  it("연결 컷의 손가락은 처음 그려진 임시 포즈 대신 저장한 원고에서 읽는다", async () => {
    const saved: FingerRotationMap = { leftIndexProximal: [0, .12, .42] };
    const f = fixture(true, saved); await ready(f);
    await waitFor(() => expect(f.hook.result.current.native.fingerEdits).toEqual(saved));
    expect(f.hook.result.current.input.fingerEdits.leftIndexProximal).toEqual(saved.leftIndexProximal);
    expect(f.hook.result.current.input.fingerEdits.rightIndexProximal).toBeUndefined();
  });
  it("손가락 원본이 생략된 이전 문서도 undo·redo에서 호환 저장값까지 복원한다", async () => {
    const f = fixture(true); await ready(f);
    const baseline = f.hook.result.current.native.fingerEdits;
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 35, "index"); });
    expect(readStudioVrmFingerCurlDegrees(f.hook.result.current.native.fingerEdits, "left", "index")).toBe(35);
    act(() => { f.hook.result.current.authoring.undo(); });
    expect(f.hook.result.current.native.fingerEdits).toEqual(baseline);
    act(() => { f.hook.result.current.authoring.redo(); });
    expect(readStudioVrmFingerCurlDegrees(f.hook.result.current.native.fingerEdits, "left", "index")).toBe(35);
  });
  it("같은 모델에서 문서가 바뀔 때만 세션 잠금을 풀고 새 문서의 손과 고정 관절을 유지한다", async () => {
    const f = fixture(true); await ready(f);
    const current = () => f.hook.result.current;
    const start = current().native.fingerEdits;
    act(() => { current().input.updateFingerCurl("left", 48, "index"); });
    act(() => { current().native.setLockedPoseBones(["leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal"]); });
    f.hook.rerender({ h: f.host, advanced: true });
    f.hook.rerender({ h: f.host });
    act(() => { current().authoring.undo(); });
    expect(current().native.fingerEdits).toEqual(start);
    act(() => { current().authoring.redo(); });
    expect(readStudioVrmFingerCurlDegrees(current().native.fingerEdits, "left", "index")).toBe(48);
    expect(current().native.lockedPoseBones).toHaveLength(3);
    const fixedControllers = ["rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal"].map((bone) =>
      ({ id: `fixed:${bone}`, bone, lockPosition: false, lockRotation: true }));
    const document = { ...f.initial, documentId: "character:other", pose: { ...f.initial.pose, fixedControllers } };
    f.hook.rerender({ h: f.host, document });
    await ready(f);
    expect(current().native.fingerEdits).toEqual(start);
    expect(current().native.lockedPoseBones).toEqual([]);
    expect(current().authoring.snapshot.document.pose.fixedControllers).toEqual(fixedControllers);
    act(() => { current().input.updateFingerCurl("right", 30, "index"); });
    expect(current().authoring.snapshot.historyLength).toBe(0);
    act(() => { current().input.updateFingerCurl("left", 35, "index"); });
    expect(readStudioVrmFingerCurlDegrees(current().native.fingerEdits, "left", "index")).toBe(35);
    act(() => { current().authoring.undo(); });
    expect(current().native.fingerEdits).toEqual(start);
  });
  it("문서를 오갈 때 기록한 손가락과 컷의 손을 우선하고 직전 인물의 값을 섞지 않는다", async () => {
    const f = fixture(true); await ready(f);
    const current = () => f.hook.result.current;
    act(() => { current().input.updateFingerCurl("left", 41, "index"); });
    await act(async () => { expect(await current().authoring.saveNow()).toBe(true); });
    const cut: FingerRotationMap = { rightIndexProximal: [0, 0, 0.25] };
    const other = { ...f.initial, documentId: "character:cut" };
    f.hook.rerender({ h: f.host, document: other, cut });
    await ready(f);
    expect(current().native.fingerEdits).toEqual(cut);
    act(() => { current().input.updateFingerCurl("right", 55, "index"); });
    act(() => { current().authoring.undo(); });
    expect(current().native.fingerEdits).toEqual(cut);
    f.hook.rerender({ h: f.host });
    await ready(f);
    expect(readStudioVrmFingerCurlDegrees(current().native.fingerEdits, "left", "index")).toBe(41);
    expect(current().native.fingerEdits.rightIndexProximal).toBeUndefined();
  });
  it("새로 불러온 모델은 그 모델의 시작 손 모양을 쓴다", async () => {
    const f = fixture(); await ready(f);
    const vrm = createAuthoringPoseVrm();
    const fingerEdits: FingerRotationMap = { rightIndexProximal: [0, 0, 0.17] };
    const pose = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "start", generationId: 0 });
    f.hook.rerender({ h: { ...f.host, vrm, fingerEdits }, document: { ...f.initial, documentId: "character:new", pose } });
    await ready(f);
    expect(f.hook.result.current.input.fingerEdits).toEqual(fingerEdits);
  });
  it("손가락 슬라이더가 이력 한 건을 만들고 undo·redo·저장 복원에서 표시값도 돌아온다", async () => {
    const f = fixture(); await ready(f);
    const before = f.hook.result.current.authoring.snapshot.document;
    const curl = () => readStudioVrmFingerCurlDegrees(f.hook.result.current.input.fingerEdits, "left", "index");
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 35, "index"); });
    const edited = f.hook.result.current.authoring.snapshot.document.pose;
    expect(f.host.updateFingerCurl).not.toHaveBeenCalled();
    expect(f.vrm.humanoid.getNormalizedBoneNode("leftIndexProximal")?.quaternion.toArray()).toEqual(before.pose.bones.leftIndexProximal);
    expect(edited.bones.leftMiddleProximal).toEqual(before.pose.bones.leftMiddleProximal);
    expect(edited.bones.rightIndexProximal).toEqual(before.pose.bones.rightIndexProximal);
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(1);
    expect(f.hook.result.current.authoring.snapshot.canUndo).toBe(true);
    expect(curl()).toBe(35);
    act(() => { f.hook.result.current.authoring.undo(); });
    expect(f.hook.result.current.authoring.snapshot.document.pose).toEqual(before.pose);
    expect(curl()).toBe(0);
    act(() => { f.hook.result.current.authoring.redo(); });
    expect(f.hook.result.current.authoring.snapshot.document.pose).toEqual(edited);
    expect(curl()).toBe(35);
    await act(async () => { expect(await f.hook.result.current.authoring.saveNow()).toBe(true); });
    f.hook.unmount();
    const restored = renderHook(() => {
      const authoring = useCharacterAuthoringAuthority(f.initial, "input-test", {
        repository: f.repository, autosave: false, synchronizeProjection: false,
      });
      return { authoring, input: useCharacterAuthoringInputs(f.host, authoring, true) };
    });
    await waitFor(() => expect(restored.result.current.authoring.hydrated).toBe(true));
    // JSON 저장은 -0을 0으로 정규화하므로 저장 형식 전체를 비교한다.
    expect(JSON.stringify(restored.result.current.authoring.snapshot.document.pose)).toBe(JSON.stringify(edited));
    expect(readStudioVrmFingerCurlDegrees(restored.result.current.input.fingerEdits, "left", "index")).toBe(35);
  });
  it("벌림 슬라이더를 연속 드래그하고 놓으면 한 번만 반영하고 취소와 다시 실행으로 같은 각도로 돌아온다", async () => {
    const f = fixture(); await ready(f);
    const current = () => f.hook.result.current;
    act(() => { current().input.updateFingerCurl("left", 31, "index"); });
    const before = current().authoring.snapshot;
    const updateSpread = current().input.updateFingerSpread;
    if (!updateSpread) throw new Error("손가락 벌림 동작 누락");
    const update = vi.fn(updateSpread);
    const view = () => <CharacterFingerSpreadControl h={{ ...current().input, updateFingerSpread: update }}
      sides={["left", "right"]} disabled={false} />;
    const panel = render(view());
    fireEvent.click(screen.getByText("손가락 벌림"));
    const slider = screen.getByRole("slider", { name: "왼손 검지 벌림" });
    fireEvent.change(slider, { target: { value: "4" } });
    fireEvent.change(slider, { target: { value: "9" } });
    expect(update).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider);
    fireEvent.blur(slider);
    expect(update).toHaveBeenCalledExactlyOnceWith("left", 9, "index");
    const after = current().authoring.snapshot;
    expect(after.historyLength).toBe(before.historyLength + 1);
    expect(after.document.pose.bones.rightIndexProximal).toEqual(before.document.pose.bones.rightIndexProximal);
    expect(after.document.pose.bones.leftIndexIntermediate).toEqual(before.document.pose.bones.leftIndexIntermediate);
    expect(readStudioVrmFingerCurlDegrees(current().input.fingerEdits, "left", "index")).toBe(31);
    expect(readStudioVrmFingerSpreadDegrees(current().input.fingerEdits, "left", "index")).toBe(9);
    act(() => { current().authoring.undo(); });
    expect(current().authoring.snapshot.document.pose).toEqual(before.document.pose);
    act(() => { current().authoring.redo(); });
    expect(current().authoring.snapshot.document.pose).toEqual(after.document.pose);
    panel.rerender(view());
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyUp(slider, { key: "ArrowRight" });
    expect(update).toHaveBeenLastCalledWith("left", 10, "index");
    expect(readStudioVrmFingerSpreadDegrees(current().input.fingerEdits, "left", "index")).toBe(10);
    panel.rerender(view());
    fireEvent.change(slider, { target: { value: "6" } });
    fireEvent.pointerCancel(slider);
    fireEvent.blur(slider);
    expect(update).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByRole("combobox", { name: "벌림을 조절할 손가락" }), { target: { value: "little" } });
    expect(screen.getByRole("slider", { name: "왼손 새끼 벌림" })).toHaveProperty("disabled", true);
  });

  it("한 프레임에 벌림과 굽힘을 바꿔도 최신 값을 유지하고 잠금·고정 마디에는 쓰지 않는다", async () => {
    const f = fixture(); await ready(f);
    const current = () => f.hook.result.current;
    act(() => {
      current().input.updateFingerSpread?.("left", 12, "index");
      current().input.updateFingerCurl("left", 42, "index");
    });
    expect(readStudioVrmFingerCurlDegrees(current().input.fingerEdits, "left", "index")).toBe(42);
    expect(readStudioVrmFingerSpreadDegrees(current().input.fingerEdits, "left", "index")).toBe(12);
    expect(current().authoring.snapshot.historyLength).toBe(2);
    const before = current().authoring.snapshot.document;
    f.hook.rerender({ h: { ...f.host, lockedPoseBones: ["leftIndexProximal"] } });
    expect(current().input.canUpdateFingerSpread?.("left", "index")).toBe(false);
    act(() => {
      current().input.updateFingerSpread?.("left", 0, "index");
      current().input.updateFingerSpread?.("right", NaN, "index");
    });
    expect(current().authoring.snapshot.document).toBe(before);
    act(() => { current().input.updateFingerCurl("left", 55, "index"); });
    const partial = current().authoring.snapshot.document;
    expect(partial.pose.bones.leftIndexProximal).toEqual(before.pose.bones.leftIndexProximal);
    expect(partial.pose.bones.leftIndexIntermediate).not.toEqual(before.pose.bones.leftIndexIntermediate);
    act(() => { current().input.updateFingerCurl("left", 55, "index"); });
    expect(current().authoring.snapshot.document).toBe(partial);
    const fixedControllers = [{ id: "pin:index", bone: "leftIndexProximal", lockPosition: false, lockRotation: true }];
    f.hook.rerender({ h: f.host, document: { ...f.initial, documentId: "character:pin", pose: { ...f.initial.pose, fixedControllers } } });
    await ready(f);
    expect(current().input.canUpdateFingerSpread?.("left", "index")).toBe(false);
    act(() => { current().input.updateFingerSpread?.("left", 11, "index"); });
    expect(current().authoring.snapshot.historyLength).toBe(0);
  });

  it("같은 값과 잠긴 손가락은 이력을 만들지 않고 새 편집은 redo를 지운다", async () => {
    const f = fixture(); await ready(f);
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 0, "index"); });
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(0);
    for (const value of [20, 40, 15]) act(() => { f.hook.result.current.input.updateFingerCurl("left", value, "index"); });
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(3);
    act(() => { f.hook.result.current.authoring.undo(); });
    expect(readStudioVrmFingerCurlDegrees(f.hook.result.current.input.fingerEdits, "left", "index")).toBe(40);
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 10, "index"); });
    expect(f.hook.result.current.authoring.snapshot.canRedo).toBe(false);
    f.hook.rerender({ h: { ...f.host, lockedPoseBones: ["leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal"] } });
    const before = f.hook.result.current.authoring.snapshot.document;
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 60, "index"); });
    expect(f.hook.result.current.authoring.snapshot.document).toBe(before);
  });
  it("웹캠 미리보기의 손가락을 저장된 원본으로 덮어쓰지 않는다", async () => {
    const f = fixture(); await ready(f);
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 35, "index"); });
    const before = f.hook.result.current.authoring.snapshot.document;
    const tracked = { leftIndexProximal: [0, 0, -0.9] as const };
    const setter = vi.fn();
    f.hook.rerender({ h: { ...f.host, webcamActive: true, fingerEdits: tracked, setFingerEdits: setter } });
    expect(f.hook.result.current.input.fingerEdits).toBe(tracked);
    expect(setter).not.toHaveBeenCalled();
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 60, "index"); });
    expect(f.hook.result.current.authoring.snapshot.document).toBe(before);
  });
  it("사진 입력이 문서에 먼저 반영되고 한 번의 undo·redo와 저장·복원으로 유지된다", async () => {
    const f = fixture(); await ready(f);
    const before = f.hook.result.current.authoring.snapshot.document;
    act(() => { expect(f.hook.result.current.input.handlePhotoPoseApply(payload)).toBe(true); });
    const pose = f.hook.result.current.authoring.snapshot.document.pose;
    expect(pose.source).toBe("photo");
    expect(pose.bones.leftIndexProximal).not.toEqual(before.pose.bones.leftIndexProximal);
    expect(f.vrm.humanoid.getNormalizedBoneNode("leftUpperArm")?.quaternion.toArray()).toEqual(before.pose.bones.leftUpperArm);
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(1);
    act(() => { f.hook.result.current.authoring.undo(); });
    expect(f.hook.result.current.authoring.snapshot.document.pose).toEqual(before.pose);
    act(() => { f.hook.result.current.authoring.redo(); });
    expect(f.hook.result.current.authoring.snapshot.document.pose).toEqual(pose);
    await act(async () => { expect(await f.hook.result.current.authoring.saveNow()).toBe(true); });
    f.hook.unmount();
    const restored = renderHook(() => useCharacterAuthoringAuthority(f.initial, "input-test", {
      repository: f.repository, autosave: false, synchronizeProjection: false,
    }));
    await waitFor(() => expect(restored.result.current.hydrated).toBe(true));
    expect(restored.result.current.snapshot.document.pose).toEqual(pose);
  });
  it("웹캠의 실제 뼈대와 표정을 함께 확정하고 중지한다", async () => {
    const f = fixture(); await ready(f);
    f.vrm.humanoid.getNormalizedBoneNode("rightUpperArm")?.rotation.set(0.1, 0.2, 0.3);
    f.hook.rerender({ h: poserTestHost({ ...f.host, webcamActive: true, trackingDataRef: { current: { faceDetected: true, expressions: { happy: 0.8 } } } }) });
    act(() => { expect(f.hook.result.current.input.handleCapturePose()).toBe(true); });
    expect(f.hook.result.current.authoring.snapshot.document.pose.source).toBe("webcam");
    expect(f.hook.result.current.authoring.snapshot.document.expression.weights.happy).toBe(0.8);
    expect(f.host.setWebcamActive).toHaveBeenCalledWith(false);
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(1);
    act(() => { f.hook.result.current.authoring.undo(); });
    expect(f.hook.result.current.authoring.snapshot.document.expression.weights.happy).toBeUndefined();
  });
  it("잠근 관절은 웹캠에서 움직이던 각도가 아니라 웹캠을 켜기 전 자세로 고정한다", async () => {
    const f = fixture(); await ready(f);
    const before = f.hook.result.current.authoring.snapshot.document.pose.bones;
    for (const bone of ["leftUpperArm", "rightUpperArm"] as const) f.vrm.humanoid.getNormalizedBoneNode(bone)?.rotation.set(0.1, 0.2, 0.3);
    f.hook.rerender({ h: poserTestHost({ ...f.host, lockedPoseBones: ["leftUpperArm"], webcamActive: true,
      trackingDataRef: { current: { faceDetected: true, bones: {}, expressions: {} } } }) });
    act(() => { expect(f.hook.result.current.input.handleCapturePose()).toBe(true); });
    const { bones } = f.hook.result.current.authoring.snapshot.document.pose;
    expect(bones.leftUpperArm).toEqual(before.leftUpperArm);
    expect(bones.rightUpperArm).not.toEqual(before.rightUpperArm);
  });
  it("원고가 회전을 고정한 관절을 웹캠에 알리고, 고정이 없는 원고로 바꾸면 거둔다", async () => {
    const f = fixture(); await ready(f);
    const documentLockedBonesRef = { current: [] };
    const setDocumentArmLocks = vi.fn();
    const h = poserTestHost({ ...f.host, documentLockedBonesRef, setDocumentArmLocks });
    const fixedControllers = [
      { id: "pin:arm", bone: "leftUpperArm", lockPosition: false, lockRotation: true },
      { id: "pin:foot", bone: "leftFoot", lockPosition: true, lockRotation: false },
    ];
    f.hook.rerender({ h, document: { ...f.initial, documentId: "character:pinned", pose: { ...f.initial.pose, fixedControllers } } });
    await ready(f);
    expect(documentLockedBonesRef.current).toEqual(["leftUpperArm"]);
    expect(setDocumentArmLocks).toHaveBeenLastCalledWith("leftHand");
    f.hook.rerender({ h, document: f.initial });
    await ready(f);
    expect(documentLockedBonesRef.current).toEqual([]);
    expect(setDocumentArmLocks).toHaveBeenLastCalledWith(null);
  });
  it("손목 위치·손끝 접점·핀을 움직일 팔만 보호하고 직접 회전 잠금은 늘리지 않는다", async () => {
    const f = fixture(); await ready(f);
    const setDocumentArmLocks = vi.fn();
    const documentLockedBonesRef = { current: [] };
    const h = poserTestHost({ ...f.host, setDocumentArmLocks, documentLockedBonesRef });
    const target = [0.1, 1.5, 0] as const;
    const position = (bone: string) => ({ id: "anchor", bone, lockRotation: false, lockPosition: true });
    f.hook.rerender({ h, advanced: true, document: { ...f.initial, documentId: "character:wrist", pose: {
      ...f.initial.pose, fixedControllers: [position("rightHand")],
    } } });
    await ready(f);
    expect(setDocumentArmLocks).toHaveBeenLastCalledWith("rightHand");
    expect(documentLockedBonesRef.current).toEqual([]);
    f.hook.rerender({ h, document: { ...f.initial, documentId: "character:pins", pose: {
      ...f.initial.pose,
      contacts: [{ id: "finger", kind: "prop", bone: "leftIndexDistal", mode: "hard-pin", target, weight: 1, tolerance: 0.01 }],
      effectors: [{ id: "wrist", bone: "rightHand", target, weight: 1, pinned: true }],
    } } });
    await ready(f);
    expect(setDocumentArmLocks).toHaveBeenLastCalledWith("both");
    expect(documentLockedBonesRef.current).toEqual([]);
    f.hook.rerender({ h, document: { ...f.initial, documentId: "character:free", pose: {
      ...f.initial.pose, fixedControllers: [position("leftUpperArm")],
      contacts: [{ id: "finger", kind: "prop", bone: "leftIndexDistal", mode: "support", target, weight: 1, tolerance: 0.01 }],
      effectors: [{ id: "wrist", bone: "rightHand", target, weight: 1, pinned: false }],
    } } });
    await ready(f);
    expect(setDocumentArmLocks).toHaveBeenLastCalledWith(null);
  });
  it("멀리 서서 얼굴이 인식되지 않아도 몸이 보이면 자세를 고정하고 표정은 그대로 둔다", async () => {
    const f = fixture(); await ready(f);
    const before = f.hook.result.current.authoring.snapshot.document;
    f.vrm.humanoid.getNormalizedBoneNode("rightUpperLeg")?.rotation.set(-1, 0, 0);
    f.hook.rerender({ h: poserTestHost({ ...f.host, webcamActive: true,
      trackingDataRef: { current: { faceDetected: false, bodyDetected: true, bones: {}, expressions: { happy: 0.8 } } } }) });
    act(() => { expect(f.hook.result.current.input.handleCapturePose()).toBe(true); });
    const saved = f.hook.result.current.authoring.snapshot;
    expect(saved.document.pose.source).toBe("webcam");
    expect(new Quaternion(...saved.document.pose.bones.rightUpperLeg!).angleTo(new Quaternion(...before.pose.bones.rightUpperLeg!))).toBeCloseTo(1, 5);
    expect(saved.document.expression).toEqual(before.expression);
    expect(saved.historyLength).toBe(1);
    expect(f.host.setWebcamActive).toHaveBeenCalledWith(false);
  });
  it("얼굴 없이 보이는 손만 한 번 고정하고 되돌리기·다시 실행·다시 열기로 복원한다", async () => {
    const f = fixture(); await ready(f);
    const before = f.hook.result.current.authoring.snapshot.document;
    const preview = createStudioVrmWebcamHandPreview(f.vrm);
    const smoother = new VrmBoneSmoother();
    preview({ leftIndexProximal: [0, 0, 0] }, smoother, 1 / 30);
    const fingers = { leftIndexProximal: [0, 0.12, -0.7] as const };
    const frame = { faceDetected: false, bones: { head: [0.5, 0, 0] }, expressions: { happy: 1 },
      fingers, displayedFingers: preview(fingers, smoother, 1 / 30) };
    expect(frame.displayedFingers.leftIndexProximal).not.toEqual(fingers.leftIndexProximal);
    const visible = f.vrm.humanoid.getNormalizedBoneNode("leftIndexProximal")?.quaternion.clone();
    if (!visible) throw new Error("검지 본이 없습니다.");
    f.vrm.humanoid.getNormalizedBoneNode("rightIndexProximal")?.rotation.set(0.5, 0.4, 0.3);
    f.hook.rerender({ h: poserTestHost({ ...f.host, webcamActive: true, trackingDataRef: { current: frame } }) });
    act(() => { expect(f.hook.result.current.input.handleCapturePose()).toBe(true); });
    const saved = f.hook.result.current.authoring.snapshot.document;
    const frozen = saved.pose.bones.leftIndexProximal;
    if (!frozen) throw new Error("검지 본을 고정하지 못했습니다.");
    expect(visible.angleTo(new Quaternion(...frozen))).toBeLessThan(1e-6);
    expect(frozen).not.toEqual(before.pose.bones.leftIndexProximal);
    expect(saved.pose.bones.rightIndexProximal).toEqual(before.pose.bones.rightIndexProximal);
    expect(saved.pose.bones.head).toEqual(before.pose.bones.head);
    expect(saved.pose.root).toEqual(before.pose.root);
    expect(saved.expression).toEqual(before.expression);
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(1);
    act(() => { f.hook.result.current.authoring.undo(); });
    expect(f.hook.result.current.authoring.snapshot.document.pose).toEqual(before.pose);
    act(() => { f.hook.result.current.authoring.redo(); });
    expect(f.hook.result.current.authoring.snapshot.document.pose).toEqual(saved.pose);
    await act(async () => { expect(await f.hook.result.current.authoring.saveNow()).toBe(true); });
    f.hook.unmount();
    const reopened = renderHook(() => useCharacterAuthoringAuthority(f.initial, "input-test", {
      repository: f.repository, autosave: false, synchronizeProjection: false,
    }));
    await waitFor(() => expect(reopened.result.current.hydrated).toBe(true));
    expect(JSON.stringify(reopened.result.current.snapshot.document.pose)).toBe(JSON.stringify(saved.pose));
  });
  it("얼굴과 양손을 고정하고, 다음 프레임에서 해제된 손은 오래된 버튼으로도 고정하지 않는다", async () => {
    const f = fixture(); await ready(f);
    const before = f.hook.result.current.authoring.snapshot.document;
    const ref = { current: { faceDetected: true, bones: {}, expressions: { happy: 0.7 },
      fingers: { leftIndexProximal: [0, 0, -0.5], rightIndexProximal: [0, 0, 0.5] } } };
    f.hook.rerender({ h: poserTestHost({ ...f.host, webcamActive: true, trackingDataRef: ref }) });
    const freeze = f.hook.result.current.input.handleCapturePose;
    act(() => { expect(freeze()).toBe(true); });
    const saved = f.hook.result.current.authoring.snapshot.document;
    expect(saved.expression.weights.happy).toBe(0.7);
    expect(saved.pose.bones.leftIndexProximal).not.toEqual(before.pose.bones.leftIndexProximal);
    expect(saved.pose.bones.rightIndexProximal).not.toEqual(before.pose.bones.rightIndexProximal);
    Object.assign(ref.current, { faceDetected: false, fingers: {} });
    act(() => { expect(freeze()).toBe(false); });
    expect(f.hook.result.current.authoring.snapshot.document).toBe(saved);
    expect(f.host.setWebcamActive).toHaveBeenCalledTimes(1);
  });
  it.each([{ isCapturing: true }, { isSharingPose: true }, { persistentIkReconciling: true }, { activeModelId: "other" }])("사용할 수 없는 상태 %j에서는 문서를 변경하지 않는다", async (patch) => {
    const f = fixture(); await ready(f);
    f.hook.rerender({ h: { ...f.host, ...patch } });
    const before = f.hook.result.current.authoring.snapshot.document;
    act(() => { expect(f.hook.result.current.input.handlePhotoPoseApply(payload)).toBe(false); });
    act(() => { f.hook.result.current.input.updateFingerCurl("left", 35, "index"); });
    expect(f.hook.result.current.authoring.snapshot.document).toBe(before);
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(0);
    expect(f.host.setJointHandleStatus).toHaveBeenCalled();
  });
  it("이전 VRM 인스턴스의 늦은 결과를 새 모델에 적용하지 않는다", async () => {
    const f = fixture(); await ready(f);
    const staleApply = f.hook.result.current.input.handlePhotoPoseApply;
    f.hook.rerender({ h: { ...f.host, vrm: createAuthoringPoseVrm() } });
    act(() => { expect(staleApply(payload)).toBe(false); });
    expect(f.hook.result.current.authoring.snapshot.historyLength).toBe(0);
    expect(f.host.setJointHandleStatus).toHaveBeenLastCalledWith(expect.stringContaining("이전 캐릭터"));
  });
});
