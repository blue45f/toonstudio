// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canUseStudioBg3dClipboardPointerTools } from "./studio-bg3d-object-clipboard-availability";
import { createStudioBg3dPlacementSession, transitionStudioBg3dPlacementSession,
  type StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { createStudioBg3dMeasurementDocument } from "./studio-bg3d-measurement";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { useStudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";
import { useStudioBg3dInferenceHost } from "./useStudioBg3dInferenceHost";
import { useStudioBg3dSmartPlacement } from "./useStudioBg3dSmartPlacement";
import { useStudioBg3dObjectClipboard } from "./useStudioBg3dObjectClipboard";
import type { Object3D } from "three";
import type { StudioBg3dObjectClipboardHost } from "./studio-bg3d-object-clipboard-ports";
import type { BgPrimitive } from "../studio-background-3d-primitives";

const cleanups: Array<() => void> = [];
afterEach(async () => {
  cleanup();
  for (const dispose of cleanups.splice(0)) dispose();
  await studioBg3dModalOperationCoordinator.waitForSceneMutationLane();
});

async function fixture() {
  const primitive: BgPrimitive = { id: "box", kind: "box", color: "#ffffff", position: [0, 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  const document = adaptStudioBg3dRuntimeToDocument({ primitives: [primitive], customModels: [],
    attachmentByStorageModelId: new Map(), baseDocument: createDefaultStudioBg3dSceneDocument() }).document;
  const session: StudioBg3dObjectClipboardHost["session"] = { current: studioBg3dModalOperationCoordinator.beginSession() };
  cleanups.push(() => { if (session.current) studioBg3dModalOperationCoordinator.endSession(session.current); });
  const placementRef: { current: StudioBg3dPlacementSessionState } = { current: createStudioBg3dPlacementSession() };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const recordHistory = vi.fn<StudioBg3dObjectClipboardHost["commitHistory"]>((primitives, customModels, next, before, meta) => {
    commitStudioBg3dHistoryTransition(history, { before,
      after: createStudioBg3dHistorySnapshot({ primitives: [...primitives], customModels: [...customModels], document: next }), ...meta });
  });
  const attachments: StudioBg3dObjectClipboardHost["attachments"] = { current: new Map() };
  const storageIds: StudioBg3dObjectClipboardHost["storageIds"] = { current: new Map() };
  const cache: StudioBg3dObjectClipboardHost["cache"] = new Map();
  const pending: StudioBg3dObjectClipboardHost["pending"] = new Map();
  const viewport = { current: null }, scope = { current: null }, objects = { current: new Map<string, Object3D>() };
  const quality = resolveStudioBg3dDeviceQuality({ document, mode: "edit", signals: {} });
  const measurementDocument = createStudioBg3dMeasurementDocument("m");
  const reportError = vi.fn(), notify = vi.fn();
  const hook = renderHook(({ measurementActive, sessionKey }) => {
    const canonical = useStudioBg3dCanonicalDocumentState({ initialDocument: document });
    const [placement, setPlacement] = useState(placementRef.current);
    const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set(["box"]));
    const publishSession = (next: StudioBg3dPlacementSessionState) => { placementRef.current = next; setPlacement(next); };
    const smart = useStudioBg3dSmartPlacement({
      open: true, sessionKey, blockedReason: null, selectedIds, sessionRef: placementRef,
      sourceRef: canonical.liveSceneRef, viewportRef: viewport, scopeRef: scope, objectsRef: objects,
      canonicalRevision: canonical.canonicalRevision, readDocument: () => canonical.liveSceneRef.current.document,
      publishSession, beforeBegin: () => {}, setError: reportError,
      commit: () => { throw new Error("이 회귀는 선택 이동 대신 실제 클립보드 명령을 사용해요."); },
    });
    const inference = useStudioBg3dInferenceHost({
      open: true, primitives: canonical.primitives, customModels: canonical.customModels,
      primitiveObjectsRef: objects, modelRootCacheRef: { current: cache }, viewportHostRef: viewport,
      measurementActive, measurementStartWorld: null, measurementDocument, effectiveIsQuadView: false,
      immersiveSceneActive: false, placementActive: placement.phase === "preview", selectedIds,
      firstSelectedId: [...selectedIds][0], transformSpace: "world", pickMeasurementPoint: () => {}, cancelMeasurementStep: () => {},
    });
    const pointerHost = { measurementActive, inferencePointerToolActive: inference.pointerToolActive, placementSessionRef: placementRef };
    const clipboard = useStudioBg3dObjectClipboard({
      open: true, session, live: canonical.liveSceneRef, selectedIds, attachments, storageIds, cache, pending,
      renderer: null, materialBackend: "webgl", quality, viewport, scope, smartPlacement: smart.controller,
      isAvailable: ownedPlacementId => canUseStudioBg3dClipboardPointerTools(pointerHost, ownedPlacementId),
      isSessionCurrent: ticket => studioBg3dModalOperationCoordinator.isCurrent(ticket),
      replace: canonical.replaceCanonicalDocumentState, commitHistory: recordHistory, select: setSelectedIds, notify,
    });
    return { canonical, smart, inference, clipboard, publishSession, pointerHost };
  }, { initialProps: { measurementActive: false, sessionKey: "first" } });
  act(() => hook.result.current.canonical.replaceCanonicalDocumentState({ primitives: [primitive] }));
  const before = hook.result.current.canonical.liveSceneRef.current;
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(before));
  await waitFor(() => expect(hook.result.current.clipboard.ready).toBe(true));
  const duplicate = async () => {
    act(() => hook.result.current.clipboard.duplicate());
    await waitFor(() => {
      expect(hook.result.current.clipboard.error).toBeNull();
      expect(hook.result.current.clipboard.preview).not.toBeNull();
    });
    expect(hook.result.current.smart.controller.active).toBe(true);
    expect(hook.result.current.inference.pointerToolActive).toBe(true);
    expect(hook.result.current.inference.service.getSnapshot().session.tool).toBe("generic");
  };
  return { ...hook, before, session, placementRef, history, recordHistory, reportError, duplicate };
}

describe("클립보드·배치·추론 훅의 실제 포인터 소유권", () => {
  it("자기 추론이 켜진 뒤 바닥·표면 이동을 유지하고 확정 한 번만 정본과 undo에 기록한다", async () => {
    const f = await fixture(); await f.duplicate();
    const initial = f.placementRef.current;
    if (initial.phase !== "preview") throw new Error("붙여넣기 세션 누락");
    expect(initial.identity.sourceKind).toBe("clipboard");
    expect(canUseStudioBg3dClipboardPointerTools(f.result.current.pointerHost, initial.identity.assetId)).toBe(true);
    expect(canUseStudioBg3dClipboardPointerTools(f.result.current.pointerHost)).toBe(false);
    expect(canUseStudioBg3dClipboardPointerTools(f.result.current.pointerHost, "")).toBe(false);
    expect(f.result.current.clipboard.disabled).toBe(true);
    act(() => { expect(f.result.current.smart.controller.move({ floorPoint: [4, 2] }, false)).toBe(true); });
    expect(f.placementRef.current).toMatchObject({ phase: "preview", placement: { targetKind: "floor", worldPosition: [4, 0, 2] } });
    act(() => { expect(f.result.current.smart.controller.move({ surfaceHit: { point: [0, 1, 0], normal: [0, 1, 0] } }, false)).toBe(true); });
    expect(f.placementRef.current).toMatchObject({ phase: "preview", placement: { targetKind: "surface", worldPosition: [0, 1, 0] } });
    expect(f.result.current.clipboard.preview).not.toBeNull();
    expect(f.result.current.canonical.liveSceneRef.current).toBe(f.before);
    expect(f.recordHistory).not.toHaveBeenCalled(); expect(f.history.historyRef.current).toHaveLength(1);
    await act(async () => { expect(await f.result.current.smart.controller.commit()).toBe(false); });
    const completedPreview = f.result.current.clipboard.preview;
    act(() => completedPreview?.ready(true));
    await act(async () => { expect(await f.result.current.smart.controller.commit()).toBe(true); });
    expect(f.result.current.clipboard.preview).toBeNull(); expect(f.result.current.clipboard.error).toBeNull();
    expect(f.result.current.smart.controller.active).toBe(false); expect(f.placementRef.current.phase).toBe("committed");
    expect(f.recordHistory).toHaveBeenCalledOnce(); expect(f.history.historyRef.current).toHaveLength(2);
    expect(f.result.current.canonical.primitives).toHaveLength(2); expect(f.result.current.canonical.sceneBaseDocument.nodes).toHaveLength(2);
    expect(f.reportError).not.toHaveBeenCalled();
    act(() => completedPreview?.ready(false, "이미 끝난 미리보기의 늦은 오류"));
    expect(f.result.current.clipboard.error).toBeNull(); expect(f.result.current.clipboard.preview).toBeNull();
    const undo = stepStudioBg3dCommandHistory(f.history, "undo");
    if (!undo) throw new Error("붙여넣기 실행 취소 문서 누락");
    act(() => f.result.current.canonical.replaceCanonicalDocumentState(undo.state));
    expect(f.result.current.canonical.primitives).toEqual(f.before.primitives);
    expect(f.result.current.canonical.sceneBaseDocument).toEqual(f.before.document);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.status).toBe("empty");
  });

  it("반복 배치는 새 미리보기 준비를 요구하고 마지막 확정도 취소 상태로 남지 않는다", async () => {
    const f = await fixture(); await f.duplicate(); const first = f.result.current.clipboard.preview;
    act(() => first?.ready(true));
    await act(async () => { expect(await f.result.current.smart.controller.commit(undefined, false, true)).toBe(true); });
    const next = f.result.current.clipboard.preview;
    expect(next).not.toBeNull(); expect(next?.id).not.toBe(first?.id);
    expect(f.result.current.inference.pointerToolActive).toBe(true);
    act(() => { first?.ready(true); expect(f.result.current.smart.controller.move({ floorPoint: [6, 2] }, false)).toBe(true); });
    await act(async () => { expect(await f.result.current.smart.controller.commit()).toBe(false); });
    act(() => f.result.current.clipboard.preview?.ready(true));
    await act(async () => { expect(await f.result.current.smart.controller.commit()).toBe(true); });
    expect(f.placementRef.current.phase).toBe("committed"); expect(f.recordHistory).toHaveBeenCalledTimes(2);
    expect(new Set(f.result.current.canonical.sceneBaseDocument.nodes.map(node => node.id)).size).toBe(3);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.primitives).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.primitives).toHaveLength(1);
  });

  it("줄자가 켜지면 자기 preview라도 다음 입력에서 취소하며 정본을 쓰지 않는다", async () => {
    const f = await fixture(); await f.duplicate();
    f.rerender({ measurementActive: true, sessionKey: "first" });
    expect(f.result.current.inference.service.getSnapshot().session.tool).toBe("measure");
    act(() => { expect(f.result.current.smart.controller.move({ floorPoint: [4, 2] }, false)).toBe(false); });
    expect(f.result.current.clipboard.preview).toBeNull(); expect(f.placementRef.current.phase).toBe("cancelled");
    expect(f.result.current.canonical.liveSceneRef.current).toBe(f.before); expect(f.recordHistory).not.toHaveBeenCalled();
    expect(f.reportError).toHaveBeenCalledWith(expect.stringContaining("장면이 바뀌어"));
  });

  it.each(["revision", "session"] as const)("외부 %s 교체는 이전 preview를 취소하고 외부 정본을 보존한다", async change => {
    const f = await fixture(); await f.duplicate(); const oldPreview = f.result.current.clipboard.preview;
    if (change === "revision") {
      act(() => f.result.current.canonical.replaceCanonicalDocumentState({ document: { ...f.before.document, meta: { name: "외부 장면" } } }));
    } else {
      f.session.current = studioBg3dModalOperationCoordinator.beginSession();
      f.rerender({ measurementActive: false, sessionKey: "second" });
    }
    const current = f.result.current.canonical.liveSceneRef.current;
    expect(f.result.current.clipboard.preview).toBeNull(); expect(f.result.current.smart.controller.active).toBe(false);
    act(() => oldPreview?.ready(true));
    await act(async () => { expect(await f.result.current.smart.controller.commit()).toBe(false); });
    expect(f.result.current.canonical.liveSceneRef.current).toBe(current); expect(f.recordHistory).not.toHaveBeenCalled();
    if (change === "revision") expect(current.document.meta?.name).toBe("외부 장면");
  });

  it.each(["scene", "clipboard"] as const)("다른 %s preview의 소유권을 가져오거나 취소하지 않는다", async sourceKind => {
    const f = await fixture(); await f.duplicate(); const own = f.placementRef.current;
    if (own.phase !== "preview") throw new Error("자기 배치 세션 누락");
    const foreign = transitionStudioBg3dPlacementSession(createStudioBg3dPlacementSession(), {
      type: "begin", assetId: sourceKind === "scene" ? own.identity.assetId : "another-clipboard",
      storageId: "foreign", placementToken: "foreign-token", sourceKind, floorPoint: [1, 2],
    });
    if (!foreign.ok) throw new Error("외부 배치 세션 생성 실패");
    act(() => f.result.current.publishSession(foreign.state));
    expect(canUseStudioBg3dClipboardPointerTools(f.result.current.pointerHost, own.identity.assetId)).toBe(false);
    act(() => { expect(f.result.current.smart.controller.move({ floorPoint: [4, 2] }, false)).toBe(false); });
    expect(f.placementRef.current).toBe(foreign.state); expect(f.result.current.clipboard.preview).toBeNull();
    expect(f.result.current.canonical.liveSceneRef.current).toBe(f.before); expect(f.recordHistory).not.toHaveBeenCalled();
  });

  it("취소 후 새 요청은 이전 preview의 ready로 확정되지 않고 새 추론 입력을 유지한다", async () => {
    const f = await fixture(); await f.duplicate(); const oldPreview = f.result.current.clipboard.preview;
    const oldSession = f.placementRef.current;
    act(() => f.result.current.clipboard.cancel()); await f.duplicate();
    expect(f.placementRef.current).not.toEqual(oldSession);
    act(() => { oldPreview?.ready(true); expect(f.result.current.smart.controller.move({ floorPoint: [7, 1] }, false)).toBe(true); });
    await act(async () => { expect(await f.result.current.smart.controller.commit()).toBe(false); });
    expect(f.result.current.canonical.liveSceneRef.current).toBe(f.before);
    act(() => f.result.current.clipboard.preview?.ready(true));
    await act(async () => { expect(await f.result.current.smart.controller.commit()).toBe(true); });
    expect(f.recordHistory).toHaveBeenCalledOnce(); expect(f.placementRef.current.phase).toBe("committed");
  });

  it("preview 밖의 독립 추론은 계속 막고 실제 에디터도 같은 소유권 경계를 소비한다", () => {
    const host = { measurementActive: false, inferencePointerToolActive: false,
      placementSessionRef: { current: createStudioBg3dPlacementSession() } };
    expect(canUseStudioBg3dClipboardPointerTools(host)).toBe(true);
    expect(canUseStudioBg3dClipboardPointerTools({ ...host, inferencePointerToolActive: true }, "pending-request")).toBe(false);
    expect(canUseStudioBg3dClipboardPointerTools({ ...host, measurementActive: true })).toBe(false);
    const source = readFileSync(resolve("apps/web/src/domains/creator/bg3d/useStudioBg3dEditor.ts"), "utf8");
    const available = /isAvailable: \(ownedPlacementId\) =>[\s\S]*?isSessionCurrent:/.exec(source)?.[0];
    const pointerToolArgs = /canUseStudioBg3dClipboardPointerTools\(\s*\{([^}]+)\},\s*ownedPlacementId\s*\)/u
      .exec(available ?? "")?.[1];
    expect(pointerToolArgs).toContain("measurementActive: h.measurementActive");
    expect(pointerToolArgs).toContain("inferencePointerToolActive: h.inferencePointerToolActive");
    expect(pointerToolArgs).toContain("placementSessionRef: h.placementSessionRef");
    expect(available).not.toContain("!h.inferencePointerToolActive");
  });
});
