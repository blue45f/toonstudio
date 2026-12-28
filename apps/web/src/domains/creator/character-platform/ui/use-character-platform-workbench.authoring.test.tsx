// @vitest-environment jsdom
import { useMemo, useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { projectCharacterFingerAuthoringEdits, projectCharacterHostFingerBones } from "../runtime/character-finger-authoring-projection";
import { createRestingHand, createStudioVrmHandPose } from "../../vrm/studio-vrm-hand-poses";
import type { FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { serializeCharacterDocumentV3 } from "../document/character-document-document";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
  }) }),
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

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("V3 authority와 실제 호스트 상태의 왕복", () => {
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
      await first.result.current.workbench.authoring.importJson(serializeCharacterDocumentV3({
        ...initial, look: { ...initial.look, colors: { ...initial.look.colors, skin: "#345678" } },
      }));
    });
    await waitFor(() => expect(first.result.current.customColors.body).toBe("#345678"));
    first.unmount();
    const reopened = renderHook(useFixture);
    await waitFor(() => expect(reopened.result.current.customColors.body).toBe("#345678"));
    expect(reopened.result.current.workbench.authoring.snapshot.document.look.colors.skin).toBe("#345678");
    expect(reopened.result.current.workbench.authoring.snapshot.canUndo).toBe(false);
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
