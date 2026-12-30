// @vitest-environment jsdom
/**
 * 눈 하이라이트(G10) 확정 = 실행 취소 한 단계. 기존 바인딩(호스트 이력)과 V3 문서 바인딩 모두에서 한 번의 확정이 기록 한
 * 단계이고, 실행 취소 · 다시 실행이 값을 되돌리며, 저작 문서의 추가형 필드(`look.eyeHighlight`)로 저장되는지 본다.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCharacterAuthoringDatabase } from "../runtime/__fixtures__/character-authoring-database";
import { getCharacterDocumentV3Repository } from "../document/character-document-repository";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { HEAD_A, createSyntheticInkHead } from "../surface-ink/character-ink-head.test-fixture";
import { useCharacterPlatformWorkbench } from "../ui/use-character-platform-workbench";
import {
  DEFAULT_CHARACTER_EYE_HIGHLIGHT,
  editCharacterEyeHighlight,
} from "../../contracts/character-document/character-eye-highlight";
import { collectCharacterEyeHighlightOverlays } from "../runtime/character-eye-highlight-runtime";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";

import { useCharacterShaperBinding } from "./useCharacterSculptBinding";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => createCharacterAuthoringDatabase(database.rows),
}));

const MODEL_ID = "eye-head";
const head = createSyntheticInkHead(HEAD_A);
const ON = DEFAULT_CHARACTER_EYE_HIGHLIGHT;
const LIGHT = editCharacterEyeHighlight(ON, { look: { mode: "light" }, spot: { shape: "heart-glint", size: 1.5 } });

function useHost(status = "ready") {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
  const [activeExpressionId, setActiveExpressionId] = useState("");
  const captureRef = useMemo(() => ({ current: { scene: head.scene } }), []);
  return vrmPoserHostFixture({
    activeModelId: MODEL_ID, status, vrm: head.vrm, captureRef, customColors, setCustomColors, avatarForgeState, handleAvatarForgeChange,
    wardrobeMetrics: {}, wardrobeState: {}, setWardrobeState: () => undefined, setExpressionWeights, expressionWeights,
    activeExpressionId, setActiveExpressionId,
  });
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("눈 하이라이트 — 기존 바인딩(호스트 이력)", () => {
  it("확정 한 번이 기록 한 단계이고, 실행 취소 · 다시 실행 한 번에 값이 돌아간다", () => {
    const hook = renderHook(() => useCharacterShaperBinding(useHost()));
    let result: { ok: boolean; reason: string | null } | undefined;
    act(() => { result = hook.result.current.commitEyeHighlight?.(ON, "눈 하이라이트: 켜기"); });
    expect(result).toEqual({ ok: true, reason: null });
    expect(hook.result.current.history.length).toBe(1);
    expect(hook.result.current.history.recentLabels[0]).toBe("눈 하이라이트: 켜기");
    expect(hook.result.current.snapshot.eyeHighlight).toEqual(ON);
    act(() => { hook.result.current.commitEyeHighlight?.(LIGHT, "눈 하이라이트: 위치 기준"); });
    expect(hook.result.current.history.length).toBe(2);
    act(() => hook.result.current.undo());
    expect(hook.result.current.snapshot.eyeHighlight).toEqual(ON);
    act(() => hook.result.current.undo());
    expect(hook.result.current.snapshot.eyeHighlight).toBeUndefined();
    expect(hook.result.current.history.length).toBe(0);
    act(() => hook.result.current.redo());
    expect(hook.result.current.snapshot.eyeHighlight).toEqual(ON);
    // 같은 값을 다시 확정하면 기록을 남기지 않는다.
    act(() => { hook.result.current.commitEyeHighlight?.(ON, "눈 하이라이트: 켜기"); });
    expect(hook.result.current.history.length).toBe(1);
  });

  it("호스트가 바쁘면 거절하고 이유를 돌려준다", () => {
    const hook = renderHook(() => useCharacterShaperBinding(useHost("loading")));
    let result: { ok: boolean; reason: string | null } | undefined;
    act(() => { result = hook.result.current.commitEyeHighlight?.(ON, "눈 하이라이트: 켜기"); });
    expect(result?.ok).toBe(false);
    expect(result?.reason).toContain("불러오는 중");
    expect(hook.result.current.snapshot.eyeHighlight).toBeUndefined();
  });

  it("워크벤치(호스트 이력 모드)는 확정한 값을 저작 문서 projection 으로 옮기고, 실행 취소하면 문서에서도 지운다", async () => {
    const hook = renderHook(() => {
      const h = useHost();
      const binding = useCharacterShaperBinding(h);
      return { binding, workbench: useCharacterPlatformWorkbench(h, binding) };
    });
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    const documentLook = () => hook.result.current.workbench.authoring.authority.getSnapshot().document.look.eyeHighlight;
    act(() => { hook.result.current.binding.commitEyeHighlight?.(LIGHT, "눈 하이라이트: 위치 기준"); });
    await waitFor(() => expect(documentLook()).toEqual(LIGHT));
    // 오버레이가 저작 문서를 읽어 눈 표면에 붙는다(합성 머리 HEAD_A 는 홍채 없이 흰자 메시 하나).
    await waitFor(() => expect(collectCharacterEyeHighlightOverlays(head.scene)).toHaveLength(1));
    act(() => hook.result.current.binding.undo());
    await waitFor(() => expect(documentLook()).toBeUndefined());
    await waitFor(() => expect(collectCharacterEyeHighlightOverlays(head.scene)).toHaveLength(0));
  });
});

describe("눈 하이라이트 — V3 문서 바인딩", () => {
  async function ready() {
    const hook = renderHook(() => {
      const h = useHost();
      const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
      return { runtime, workbench: useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true }) };
    });
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    return hook;
  }

  it("저작 문서에 명령 한 단계로 쓰고, 실행 취소 · 다시 실행이 그 단계를 오간다", async () => {
    const hook = await ready();
    const before = hook.result.current.workbench.authoring.snapshot.historyLength;
    let result: { ok: boolean; reason: string | null } | undefined;
    act(() => { result = hook.result.current.workbench.binding.commitEyeHighlight?.(LIGHT, "눈 하이라이트: 위치 기준"); });
    expect(result).toEqual({ ok: true, reason: null });
    const authoring = () => hook.result.current.workbench.authoring;
    expect(authoring().snapshot.historyLength).toBe(before + 1);
    expect(authoring().snapshot.recentLabels[0]).toBe("눈 하이라이트: 위치 기준");
    expect(authoring().snapshot.document.look.eyeHighlight).toEqual(LIGHT);
    expect(hook.result.current.workbench.binding.snapshot.eyeHighlight).toEqual(LIGHT);
    await waitFor(() => expect(hook.result.current.workbench.eyeHighlight?.overlayCount).toBe(1));
    // 다른 문서 편집(얼굴형 정밀 조절)이 끼어들어도 값이 남는다.
    act(() => hook.result.current.workbench.binding.commitFaceParams({ headWidth: 1.1 }, "얼굴형: 너비"));
    expect(authoring().snapshot.document.look.eyeHighlight).toEqual(LIGHT);
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    act(() => hook.result.current.workbench.binding.undo());
    act(() => hook.result.current.workbench.binding.undo());
    expect(authoring().snapshot.document.look.eyeHighlight).toBeUndefined();
    await waitFor(() => expect(hook.result.current.workbench.eyeHighlight?.overlayCount).toBe(0));
    act(() => hook.result.current.workbench.binding.redo());
    expect(authoring().snapshot.document.look.eyeHighlight).toEqual(LIGHT);
  });

  it("저장소에 저장된 문서에 값이 남아 다시 열면 그대로 읽힌다", async () => {
    const hook = await ready();
    act(() => { hook.result.current.workbench.binding.commitEyeHighlight?.(LIGHT, "눈 하이라이트: 위치 기준"); });
    await act(async () => { expect(await hook.result.current.workbench.authoring.saveNow()).toBe(true); });
    const id = hook.result.current.workbench.authoring.snapshot.document.documentId;
    hook.unmount();
    const stored = await getCharacterDocumentV3Repository().load(id);
    expect(stored?.look.eyeHighlight).toEqual(LIGHT);
    const reopened = await ready();
    expect(reopened.result.current.workbench.binding.snapshot.eyeHighlight).toEqual(LIGHT);
  });
});
