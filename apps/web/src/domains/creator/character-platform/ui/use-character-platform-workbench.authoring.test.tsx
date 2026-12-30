// @vitest-environment jsdom
import { useMemo, useRef, useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Group, Quaternion } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import { createCharacterAuthoringDatabase } from "../runtime/__fixtures__/character-authoring-database";

import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { projectCharacterFingerAuthoringEdits, projectCharacterHostFingerBones } from "../runtime/character-finger-authoring-projection";
import { createRestingHand, createStudioVrmHandPose } from "../../vrm/studio-vrm-hand-poses";
import { serializeFullVrmState, type FingerRotationMap, type PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import { createStudioVrmFullStateHistory } from "../../vrm/studio-vrm-state-history";
import type { StudioVrmPoseHandPolicy } from "../../vrm/studio-vrm-pose-apply";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { useStudioVrmPoserPoseEdit } from "../../vrm/useStudioVrmPoserPoseEdit";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { useCharacterAuthoringInputs } from "./use-character-authoring-inputs";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "../document/character-document-document";
import { CHARACTER_DOCUMENT_V3_SQLITE_NAMESPACE } from "../document/character-document-repository";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => createCharacterAuthoringDatabase(database.rows),
}));

function useFixture() {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const vrm = useMemo(() => ({ scene: new Group() }), []);
  const h = vrmPoserHostFixture({ activeModelId: "runtime-authoring-test", status: "ready", vrm,
    customColors, setCustomColors, transparentBackground, setTransparentBackground, avatarForgeState, handleAvatarForgeChange });
  const binding = useCharacterShaperBinding(h);
  return { workbench: useCharacterPlatformWorkbench(h, binding), customColors, transparentBackground, avatarForgeState, binding };
}

function usePoseEditor({ advanced, locked = false, holdFinger = false, cut }: {
  advanced: boolean; locked?: boolean; holdFinger?: boolean; cut?: FingerRotationMap;
}) {
  const vrm = useMemo(() => createAuthoringPoseVrm(), []);
  const [fingerEdits, setFingerEdits] = useState<FingerRotationMap>(() => cut ?? ({
    ...createRestingHand("left"), ...createRestingHand("right"),
  }));
  const [customBones, setCustomBones] = useState<PoseBoneMap>({});
  const [customYOffset, setCustomYOffset] = useState(0);
  const [activePoseId, setActivePoseId] = useState("default");
  const [bodyRotation, setBodyRotation] = useState(0);
  const [poseTranslations, setPoseTranslations] = useState(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
  const documentLockedBonesRef = useRef<readonly string[]>([]);
  const poseHandPolicyRef = useRef<StudioVrmPoseHandPolicy | null>(null);
  const history = useRef(createStudioVrmFullStateHistory());
  const activeModelId = "runtime-gesture";
  const h = vrmPoserHostFixture({
    vrm, vrmRef: { current: vrm }, activeModelId, status: "ready", fingerEdits, setFingerEdits, poseHandPolicyRef,
    activePoseId, setActivePoseId, customBones, setCustomBones, customYOffset, setCustomYOffset,
    bodyRotation, setBodyRotation, poseTranslations, setPoseTranslations,
    documentLockedBonesRef, fullStateHistoryRef: history, vrmPropItems: [],
    lockedPoseBones: holdFinger ? ["rightIndexIntermediate"] : locked ? ["leftHand"] : [],
    costumeState: { hidden: [], recolor: {} }, costumeMeshes: [], texturePaintRuntimeRef: { current: null },
    preserveExpression: true, setJointHandleStatus: vi.fn(), setCanUndo: vi.fn(), setCanRedo: vi.fn(),
    recentPreferencesRuntime: { rememberPose: vi.fn() }, handleLoadFullLocal: () => false,
    captureFullState: () => serializeFullVrmState({ modelId: activeModelId, poseId: activePoseId,
      bones: customBones, fingerOverrides: fingerEdits, yOffset: customYOffset, bodyRotation, poseTranslations }),
  });
  useStudioVrmPoserPoseEdit(h);
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true, legacyEditing: advanced });
  const input = useCharacterAuthoringInputs(h, workbench.authoring, !advanced, cut);
  return { h, input, ...workbench };
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("V3 authority와 실제 호스트 상태의 왕복", () => {
  it("연결 컷에서 마디를 비우고 기본 편집으로 돌아가거나 저장 후 다시 열어도 컷의 굽힘이 되살아나지 않는다", async () => {
    const cut = { ...createStudioVrmHandPose("left", "fist"), ...createStudioVrmHandPose("right", "fist") };
    const hook = renderHook(usePoseEditor, { initialProps: { advanced: true, cut } });
    const current = () => hook.result.current;
    const pose = () => current().authoring.snapshot.document.pose;
    await waitFor(() => expect(current().authoring.hydrated && current().poseRuntime.ready).toBe(true));
    const curled = structuredClone(pose());
    const name = "leftIndexIntermediate";
    expect(curled.bones[name]).toBeDefined();
    expect(cut[name]![2]).not.toBeCloseTo(0);
    act(() => current().h.resetEditableFingers(name));
    const displayed = () => current().input.fingerEdits[name]?.[2] ?? 0;
    hook.rerender({ advanced: false, cut });
    expect(displayed()).toBeCloseTo(0);
    expect(pose().bones[name]).toEqual([0, 0, 0, 1]);
    expect(pose().bones.rightIndexIntermediate).toEqual(curled.bones.rightIndexIntermediate);
    act(() => { current().binding.undo(); });
    await waitFor(() => expect(displayed()).toBeCloseTo(cut[name]![2]));
    act(() => { current().binding.redo(); });
    await waitFor(() => expect(displayed()).toBeCloseTo(0));
    hook.rerender({ advanced: true, cut });
    act(() => current().h.resetEditableFingers());
    hook.rerender({ advanced: false, cut });
    const neutral = structuredClone(pose());
    for (const bone of ["leftIndexIntermediate", "rightIndexIntermediate", "leftMiddleProximal"]) {
      expect(neutral.bones[bone], bone).toEqual([0, 0, 0, 1]);
    }
    expect(neutral.bones.rightThumbProximal).toBeUndefined();
    await act(async () => { expect(await current().authoring.saveNow()).toBe(true); });
    hook.unmount();
    const reopened = renderHook(usePoseEditor, { initialProps: { advanced: false } });
    await waitFor(() => expect(reopened.result.current.authoring.hydrated).toBe(true));
    expect(reopened.result.current.authoring.snapshot.document.pose.bones).toEqual(neutral.bones);
    expect(reopened.result.current.input.fingerEdits[name]?.[2]).toBeCloseTo(0);
  });

  it("고급 편집에서 양손을 초기화해도 잠근 마디와 고정점은 남고 굽힘·벌림은 한 번에 왕복한다", async () => {
    const hook = renderHook(usePoseEditor, { initialProps: { advanced: true, holdFinger: false } });
    const current = () => hook.result.current;
    const snapshot = () => current().authoring.snapshot;
    const pose = () => snapshot().document.pose;
    await waitFor(() => expect(current().authoring.hydrated && current().poseRuntime.ready).toBe(true));
    act(() => current().h.handlePoseSelect("xp_double_v"));
    await waitFor(() => expect(pose().bones.leftIndexProximal).toBeDefined());
    act(() => current().h.handleBoneRotationChange("rightIndexIntermediate", 2, 32));
    await waitFor(() => expect(pose().bones.rightIndexIntermediate).toBeDefined());
    hook.rerender({ advanced: true, holdFinger: true });
    const pinned = [{ id: "pin:index", bone: "leftIndexProximal", lockPosition: false, lockRotation: true }];
    const first = snapshot().document;
    act(() => {
      expect(current().authoring.dispatch({
        commandId: "finger/hold", label: "검지 고정", source: "user",
        expectedDocumentId: first.documentId, expectedRevision: first.revision,
        operations: [{ kind: "set-pose", pose: { ...first.pose, fixedControllers: pinned } }],
      }).status).toBe("applied");
    });
    await waitFor(() => expect(current().h.documentLockedBonesRef.current).toEqual(["leftIndexProximal"]));
    const count = snapshot().historyLength;
    const original = structuredClone(current().h.fingerEdits);
    act(() => current().h.handleBoneRotationChange("leftIndexProximal", 2, 88));
    expect(current().h.fingerEdits).toEqual(original);
    expect(snapshot().historyLength).toBe(count);
    act(() => current().h.handleBoneRotationChange("rightIndexProximal", 1, 9));
    act(() => current().h.updateFingerCurl("right", 40, "index"));
    expect(current().h.fingerEdits.rightIndexProximal?.[1]).toBeCloseTo(Math.PI / 20);
    expect(current().h.fingerEdits.rightIndexIntermediate).toEqual(original.rightIndexIntermediate);
    const before = structuredClone(pose());
    const expectHeld = () => {
      const { h, input } = current();
      const shown = projectCharacterHostFingerBones(h.vrm, input.fingerEdits, { manualHands: ["left", "right"] });
      for (const name of ["leftIndexProximal", "rightIndexIntermediate"]) {
        expect(before.bones[name], name).toBeDefined();
        expect(shown[name], name).toBeDefined();
        expect(new Quaternion(...shown[name]).angleTo(new Quaternion(...before.bones[name])), name).toBeLessThan(1e-6);
      }
    };
    expectHeld();
    const edited = snapshot().historyLength;
    act(() => current().h.resetEditableFingers());
    await waitFor(() => expect(snapshot().historyLength).toBe(edited + 1));
    const reset = structuredClone(pose());
    expect(reset.fixedControllers).toEqual(pinned);
    expect(reset.bones.leftIndexProximal).toEqual(before.bones.leftIndexProximal);
    expect(reset.bones.rightIndexIntermediate).toEqual(before.bones.rightIndexIntermediate);
    expect(reset.bones.rightIndexProximal).toEqual([0, 0, 0, 1]);
    expect(reset.bones.leftIndexIntermediate).toEqual([0, 0, 0, 1]);
    expectHeld();
    act(() => current().h.resetEditableFingers());
    expect(snapshot().historyLength).toBe(edited + 1);
    act(() => { current().binding.undo(); });
    await waitFor(() => expect(pose()).toEqual(before));
    act(() => { current().binding.redo(); });
    await waitFor(() => expect(pose()).toEqual(reset));
    expectHeld();
    hook.rerender({ advanced: false, holdFinger: true });
    await waitFor(expectHeld);
    hook.rerender({ advanced: true, holdFinger: true });
    await waitFor(expectHeld);
    expect(pose()).toEqual(reset);
  });

  it("고급 편집의 양손 브이를 기본 편집의 손하트로 바꾸고 손과 자세를 함께 되돌린다", async () => {
    const hook = renderHook(usePoseEditor, { initialProps: { advanced: true } });
    const current = () => hook.result.current;
    const pose = () => current().authoring.snapshot.document.pose;
    await waitFor(() => expect(current().authoring.hydrated && current().poseRuntime.ready).toBe(true));
    act(() => current().h.handlePoseSelect("xp_double_v"));
    await waitFor(() => expect(pose().presetHands).toEqual(["left", "right"]));
    hook.rerender({ advanced: false });
    await waitFor(() => expect(current().poseRuntime.ready).toBe(true));
    expect(current().binding.poseHands?.choices).toEqual([]);
    const victory = pose();
    const heart = findCharacterSlotEntry("pose:xp_finger_heart");
    if (!heart) throw new Error("손하트 카드가 필요해요.");
    act(() => { expect(current().binding.commit(heart).ok).toBe(true); });
    await waitFor(() => expect(current().poseRuntime.ready).toBe(true));
    const applied = pose();
    expect(applied.presetHands).toEqual(["left", "right"]);
    expect(applied.bones.leftIndexIntermediate).not.toEqual(victory.bones.leftIndexIntermediate);
    expect(applied.bones.rightIndexIntermediate).not.toEqual(victory.bones.rightIndexIntermediate);
    act(() => { current().binding.undo(); });
    expect(pose()).toEqual(victory);
    act(() => { current().binding.redo(); });
    expect(pose()).toEqual(applied);
  });

  it("고급 편집에서 잠금과 수동 조정을 한 손씩 지키고 호스트 이력의 출처를 복원한다", async () => {
    const hook = renderHook(usePoseEditor, { initialProps: { advanced: true, locked: true } });
    const current = () => hook.result.current;
    const pose = () => current().authoring.snapshot.document.pose;
    await waitFor(() => expect(current().authoring.hydrated && current().poseRuntime.ready).toBe(true));
    const rest = current().h.fingerEdits.leftIndexIntermediate;
    act(() => current().h.handlePoseSelect("xp_double_v"));
    await waitFor(() => expect(pose().presetHands).toEqual(["right"]));
    expect(current().h.fingerEdits.leftIndexIntermediate).toEqual(rest);
    hook.rerender({ advanced: true, locked: false });
    act(() => current().h.handlePoseSelect("xp_finger_heart"));
    await waitFor(() => expect(pose().presetHands).toEqual(["left", "right"]));
    const before = current().h.fullStateHistoryRef.current.entries.at(-1)?.fingerOverrides;
    if (!before) throw new Error("전신 포즈에 손가락 이력이 필요해요.");
    act(() => current().h.applyHandPosePreset("left", "relaxed", "card"));
    await waitFor(() => expect(pose().presetHands).toEqual(["right"]));
    const manual = current().h.fingerEdits.leftIndexIntermediate;
    expect(manual).toEqual(rest);
    expect(pose().bones.leftIndexIntermediate).toBeDefined();
    act(() => current().h.handlePoseSelect("xp_double_v"));
    expect(current().h.fingerEdits.leftIndexIntermediate).toEqual(manual);
    expect(current().h.fingerEdits.rightIndexIntermediate).not.toEqual(before.rightIndexIntermediate);
    expect(pose().presetHands).toEqual(["right"]);
    const after = structuredClone(current().h.fingerEdits);
    current().h.poseHandPolicyRef.current?.recordSnapshot(after);
    act(() => current().h.updateFingerCurl("right", 45, "index"));
    await waitFor(() => expect(pose().presetHands).toEqual([]));
    expect(current().binding.poseHands?.choices.map(item => item.side)).toEqual(["left", "right"]);
    act(() => current().h.handleBoneRotationChange("rightIndexIntermediate", 2, 38));
    expect(pose().bones.leftIndexIntermediate).toBeDefined();
    act(() => current().h.setFingerEdits(before));
    await waitFor(() => expect(pose().presetHands).toEqual(["left", "right"]));
    act(() => current().h.setFingerEdits(after));
    await waitFor(() => expect(pose().presetHands).toEqual(["right"]));
    hook.rerender({ advanced: false, locked: false });
    expect(current().binding.poseHands?.choices.map(item => item.side)).toEqual(["left"]);
  });

  it("고급 편집에서 수정한 손만 원고에 적용하고 한 번에 되돌린다", async () => {
    const vrm = createAuthoringPoseVrm();
    const rest = { ...createRestingHand("left"), ...createRestingHand("right") };
    const joint = vrm.humanoid.getNormalizedBoneNode("leftIndexProximal")!;
    const hook = renderHook((fingerEdits: FingerRotationMap) => {
      const h = vrmPoserHostFixture({ activeModelId: "runtime-fingers", status: "ready", vrm, fingerEdits });
      const binding = useCharacterShaperBinding(h, { runtimeOnly: true });
      return useCharacterPlatformWorkbench(h, binding, { documentAuthority: true, legacyEditing: true }).authoring;
    }, { initialProps: rest });
    await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
    const initial = hook.result.current.snapshot.document;
    expect(initial.pose.bones.leftIndexProximal).toBeUndefined();
    const fist = { ...rest, ...createStudioVrmHandPose("left", "fist") };
    const before = joint.quaternion.clone();
    const projection = projectCharacterHostFingerBones(vrm, fist);
    expect(joint.quaternion.angleTo(before)).toBeLessThan(1e-6);
    hook.rerender(fist);
    await waitFor(() => expect(hook.result.current.snapshot.document.pose.bones.leftIndexProximal).toBeDefined());
    const after = hook.result.current.snapshot.document;
    expect(after.pose.bones.rightIndexProximal).toBeUndefined();
    expect(projectCharacterFingerAuthoringEdits(vrm, after.pose, {}).leftIndexProximal?.[2])
      .toBeCloseTo(fist.leftIndexProximal![2], 5);
    expect(after.pose.bones.leftIndexProximal).toEqual(projection.leftIndexProximal);
    expect(joint.quaternion.toArray()).toEqual(after.pose.bones.leftIndexProximal);
    expect(hook.result.current.snapshot.historyLength).toBe(1);
    act(() => { hook.result.current.undo(); });
    expect(hook.result.current.snapshot.document.pose).toEqual(initial.pose);
    act(() => { hook.result.current.redo(); });
    expect(hook.result.current.snapshot.document.pose).toEqual(after.pose);
  });

  it("고급 편집 중 캡처 잠금은 원고를 바꾸지 않고 실제 변경은 잠금이 풀린 뒤 기록한다", async () => {
    const hook = renderHook(({ capturing, color }: { capturing: boolean; color: string }) => {
      const vrm = useMemo(() => ({ scene: new Group() }), []);
      const h = vrmPoserHostFixture({ activeModelId: "capture", status: "ready", vrm,
        texturePaintModelReady: true, isCapturing: capturing, texturePaintDisabledReason: capturing ? "캡처 중" : "",
        customColors: color ? { body: color } : {} });
      const binding = useCharacterShaperBinding(h, { runtimeOnly: true });
      return useCharacterPlatformWorkbench(h, binding, { documentAuthority: true, legacyEditing: true }).authoring;
    }, { initialProps: { capturing: false, color: "" } });
    await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
    const initial = hook.result.current.snapshot.document;
    hook.rerender({ capturing: true, color: "" });
    expect(hook.result.current.snapshot.document).toBe(initial);
    hook.rerender({ capturing: false, color: "" });
    expect(hook.result.current.snapshot.document).toBe(initial);
    expect(hook.result.current.snapshot.historyLength).toBe(0);
    hook.rerender({ capturing: false, color: "#473211" });
    expect(hook.result.current.snapshot.document.look.colors.skin).toBe("#473211");
    expect(hook.result.current.snapshot.historyLength).toBe(1);
  });

  it("색상 명령·undo·redo·백업 import를 실제 캐릭터 색에 적용하고 echo로 history를 늘리지 않는다", async () => {
    const hook = renderHook(useFixture);
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    const initial = hook.result.current.workbench.authoring.snapshot.document;
    act(() => {
      expect(hook.result.current.workbench.authoring.dispatch({
        commandId: "authoring/skin", label: "피부색", source: "user",
        expectedDocumentId: initial.documentId, expectedRevision: initial.revision,
        operations: [{ kind: "set-color", target: "skin", color: "#123456" }],
      }).status).toBe("applied");
    });
    await waitFor(() => expect(hook.result.current.customColors.body).toBe("#123456"));
    expect(hook.result.current.workbench.authoring.snapshot.historyLength).toBe(1);
    act(() => { hook.result.current.workbench.authoring.undo(); });
    await waitFor(() => expect(hook.result.current.customColors.body).toBeUndefined());
    expect(hook.result.current.workbench.authoring.snapshot.historyLength).toBe(0);
    act(() => { hook.result.current.workbench.authoring.redo(); });
    await waitFor(() => expect(hook.result.current.customColors.body).toBe("#123456"));
    const imported = { ...initial, look: { ...initial.look, colors: { ...initial.look.colors, skin: "#abcdef" } } };
    await act(async () => { expect(await hook.result.current.workbench.authoring.importJson(serializeCharacterDocumentV3(imported))).toBe(true); });
    await waitFor(() => expect(hook.result.current.customColors.body).toBe("#abcdef"));
    expect(hook.result.current.workbench.authoring.snapshot.historyLength).toBe(2);
    expect(hook.result.current.workbench.hostRuntime.error).toBeNull();
    act(() => { hook.result.current.workbench.authoring.undo(); });
    await waitFor(() => expect(hook.result.current.customColors.body).toBe("#123456"));
  });

  it("저장 후 다시 연 문서를 빈 호스트보다 우선하여 복원한다", async () => {
    const first = renderHook(useFixture);
    await waitFor(() => expect(first.result.current.workbench.authoring.hydrated).toBe(true));
    const initial = first.result.current.workbench.authoring.snapshot.document;
    await act(async () => {
      expect(await first.result.current.workbench.authoring.importJson(serializeCharacterDocumentV3({
        ...initial, look: { ...initial.look, colors: { ...initial.look.colors, skin: "#345678" } },
      }))).toBe(true);
    });
    await waitFor(() => expect(first.result.current.customColors.body).toBe("#345678"));
    first.unmount();
    const reopened = renderHook(useFixture);
    await waitFor(() => expect(reopened.result.current.customColors.body).toBe("#345678"));
    expect(reopened.result.current.workbench.authoring.snapshot.document.look.colors.skin).toBe("#345678");
    expect(reopened.result.current.workbench.authoring.snapshot.canUndo).toBe(false);
  });

  it("다른 작업실이 같은 수정 번호로 바꾼 원본을 지우거나 덮지 않고 이 화면의 편집도 보존한다", async () => {
    const editor = renderHook(useFixture);
    const owner = () => editor.result.current.workbench.authoring;
    await waitFor(() => expect(owner().hydrated).toBe(true));
    await act(async () => { expect(await owner().saveNow()).toBe(true); });

    const namespace = `${CHARACTER_DOCUMENT_V3_SQLITE_NAMESPACE}/${JSON.stringify(useApp.getState().userId)}`;
    const id = owner().snapshot.document.documentId;
    const other = createCharacterAuthoringDatabase(database.rows);
    const store = other.asAsyncKeyValueStore(namespace);
    const saved = await store.get(id);
    if (saved === null) throw new Error("현재 계정에 저장된 캐릭터 원본이 없습니다.");
    const initial = parseCharacterDocumentV3(JSON.parse(saved));
    const repaint = (skin: string) => serializeCharacterDocumentV3({
      ...initial, look: { ...initial.look, colors: { ...initial.look.colors, skin } },
    });
    const peer = repaint("#abcdef");
    expect(await other.kvCompareAndSet(namespace, id, saved, peer)).toBe(true);
    expect(await other.kvCompareAndSet(namespace, id, saved, null)).toBe(false);
    await act(async () => { expect(await owner().importJson(repaint("#345678"))).toBe(false); });
    expect(owner().persistenceStatus).toBe("error");
    expect(owner().snapshot.document.look.colors.skin).toBe("#345678");
    expect(await store.get(id)).toBe(peer);
  });

  it("V3 출력 변경은 기존 렌더 배경 상태와 undo를 함께 갱신한다", async () => {
    const hook = renderHook(useFixture);
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    act(() => {
      const document = hook.result.current.workbench.authoring.snapshot.document;
      hook.result.current.workbench.authoring.dispatch({
        commandId: "authoring/output", label: "불투명 배경", source: "user",
        expectedDocumentId: document.documentId, expectedRevision: document.revision,
        operations: [{ kind: "set-output", output: { ...document.output, transparent: false } }],
      });
    });
    await waitFor(() => expect(hook.result.current.transparentBackground).toBe(false));
    act(() => { hook.result.current.workbench.authoring.undo(); });
    await waitFor(() => expect(hook.result.current.transparentBackground).toBe(true));
  });

  it("정밀 얼굴 제어는 카드와 충돌하지 않고 레이어 삭제 시 기본값으로 복원한다", async () => {
    const hook = renderHook(useFixture);
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    act(() => {
      const document = hook.result.current.workbench.authoring.snapshot.document;
      hook.result.current.workbench.authoring.dispatch({
        commandId: "authoring/face", label: "얼굴 너비", source: "user",
        expectedDocumentId: document.documentId, expectedRevision: document.revision,
        operations: [{ kind: "upsert-deformation-layer", layer: {
          layerId: "deform:face-controls", kind: "control-cage", name: "얼굴", enabled: true,
          symmetric: true, falloff: 0.5, controlPoints: { headWidth: [1.12, 0, 0] },
        } }],
      });
    });
    await waitFor(() => expect(hook.result.current.avatarForgeState.face.headWidth).toBe(1.12));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    expect(hook.result.current.workbench.hostRuntime.error).toBeNull();
    act(() => {
      const document = hook.result.current.workbench.authoring.snapshot.document;
      hook.result.current.workbench.authoring.dispatch({
        commandId: "authoring/face-remove", label: "얼굴 제어 삭제", source: "user",
        expectedDocumentId: document.documentId, expectedRevision: document.revision,
        operations: [{ kind: "remove-deformation-layer", layerId: "deform:face-controls" }],
      });
    });
    await waitFor(() => expect(hook.result.current.avatarForgeState.face.headWidth).toBe(createAvatarForgeState().face.headWidth));
    expect(hook.result.current.workbench.authoring.snapshot.historyLength).toBe(2);
  });
});
