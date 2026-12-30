import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dObjectClipboardController } from "./studio-bg3d-object-clipboard-controller";
import { prepareStudioBg3dClipboardAssets, verifyStudioBg3dClipboardSources } from "./studio-bg3d-object-clipboard-assets";
import { parseStudioBg3dObjectClipboard } from "./studio-bg3d-object-clipboard-codec";
import { createDefaultStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD, type StudioBg3dObjectClipboardHost } from "./studio-bg3d-object-clipboard-ports";
import type { StudioBg3dSmartPlacementRequest, StudioBg3dSmartPlacementTransform } from "./studio-bg3d-smart-placement-types";
import type { BgPrimitive } from "../studio-background-3d-primitives";

const cleanups: Array<() => void> = [];
afterEach(async () => { for (const dispose of cleanups.splice(0)) dispose(); await studioBg3dModalOperationCoordinator.waitForSceneMutationLane(); });
function deferred<T>() { let resolve: (value: T) => void = () => { throw new Error("uninitialized"); };
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }

function fixture(addChild = false) {
  const primitive: BgPrimitive = { id: "box", kind: "box", color: "#ffffff", position: [2, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  const child: BgPrimitive = { ...primitive, id: "cup", parentId: "box", position: [0.2, 1, -0.5] };
  const primitives = addChild ? [primitive, child, { ...primitive, id: "backdrop" }] : [primitive];
  const document = adaptStudioBg3dRuntimeToDocument({ primitives, customModels: [], attachmentByStorageModelId: new Map(), baseDocument: createDefaultStudioBg3dSceneDocument() }).document;
  const live: StudioBg3dObjectClipboardHost["live"] = { current: { primitives, customModels: [], document, revision: 0 } };
  const session: StudioBg3dObjectClipboardHost["session"] = { current: studioBg3dModalOperationCoordinator.beginSession() };
  const history: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(live.current));
  const commit = vi.fn<StudioBg3dObjectClipboardHost["commitHistory"]>((primitives, customModels, next, before, meta) => {
    commitStudioBg3dHistoryTransition(history, { before, after: createStudioBg3dHistorySnapshot({ primitives: [...primitives], customModels: [...customModels], document: next }), ...meta });
  });
  const replace = vi.fn<StudioBg3dObjectClipboardHost["replace"]>((value) => {
    live.current = { ...live.current, ...value, primitives: [...(value.primitives ?? live.current.primitives)],
      customModels: [...(value.customModels ?? live.current.customModels)], revision: live.current.revision + 1 }; return live.current;
  });
  let request: StudioBg3dSmartPlacementRequest | null = null, foreignPlacement = false, state = EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD, ordinal = 0;
  const begin = vi.fn((value: StudioBg3dSmartPlacementRequest) => {
    if (request || foreignPlacement) return false; request = value; return value.isCurrent();
  });
  const cancel = vi.fn(() => { const owner = request; request = null; owner?.cancel(); });
  const host: StudioBg3dObjectClipboardHost = { open: true, live, session, selectedIds: new Set(["box"]), attachments: { current: new Map() },
    storageIds: { current: new Map() }, cache: new Map(), pending: new Map(), renderer: null, materialBackend: "webgl",
    quality: resolveStudioBg3dDeviceQuality({ document, mode: "edit", signals: {} }), viewport: { current: null }, scope: { current: null },
    smartPlacement: { get active() { return Boolean(request); }, begin, cancel },
    isAvailable: (owned) => !request || request.placementId === owned,
    isSessionCurrent: (ticket) => studioBg3dModalOperationCoordinator.isCurrent(ticket), replace, commitHistory: commit, select: vi.fn(), notify: vi.fn() };
  const writeText = vi.fn(async (_text: string) => {}), readText = vi.fn(async () => "");
  const prepare = vi.fn(prepareStudioBg3dClipboardAssets), verify = vi.fn(verifyStudioBg3dClipboardSources);
  const actions = createStudioBg3dObjectClipboardController(() => host, (next) => { state = next; },
    { clipboard: () => ({ writeText, readText }), createId: () => `copy-${++ordinal}`, prepare, verify });
  cleanups.push(() => { actions.dispose(); if (session.current) studioBg3dModalOperationCoordinator.endSession(session.current); });
  const placement = (): StudioBg3dSmartPlacementTransform => {
    return { worldDelta: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, -4, 1],
      worldMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, -4, 1],
      placement: { worldPosition: [10, 0, -4], worldNormal: [0, 1, 0], targetKind: "floor", yawDegrees: 0, scaleFactor: 1, axisLock: "none" } };
  };
  async function place(repeat = false, signal = new AbortController().signal) {
    if (!request) throw new Error("배치 요청 없음"); const owner = request;
    const result = await owner.commit(placement(), { repeat, signal });
    if (result && !repeat && request === owner) request = null;
    return result;
  }
  return { host, live, session, history, commit, replace, writeText, readText, prepare, verify, actions, begin, cancel, place,
    get request() { return request; }, get state() { return state; }, setForeignPlacement() { foreignPlacement = true; } };
}

describe("오브젝트 클립보드의 실제 명령·history·비동기 소유권", () => {
  it("OS 쓰기가 실패하면 잘라내기의 장면·undo를 건드리지 않는다", async () => {
    const f = fixture(); f.writeText.mockRejectedValueOnce(new Error("clipboard denied")); await f.actions.copy(true);
    expect(f.state.error).toContain("denied"); expect(f.live.current.primitives).toHaveLength(1); expect(f.commit).not.toHaveBeenCalled();
  });
  it("OS 쓰기를 기다리다 취소하면 늦게 성공한 잘라내기가 원본을 지우지 않는다", async () => {
    const f = fixture(), pending = deferred<void>(); f.writeText.mockReturnValueOnce(pending.promise);
    const result = f.actions.copy(true); f.actions.cancel(); pending.resolve(); await result;
    expect(f.commit).not.toHaveBeenCalled(); expect(f.state.busy).toBe(false); expect(f.live.current.primitives).toHaveLength(1);
  });
  it("잘라내기는 유효한 교환 문서를 쓴 뒤 한 번 기록되고 undo/redo로 복원된다", async () => {
    const f = fixture(), before = f.live.current.document; await f.actions.copy(true);
    const payload = f.writeText.mock.calls[0]?.[0]; expect(payload && parseStudioBg3dObjectClipboard(payload)?.nodes).toHaveLength(1);
    expect(f.commit).toHaveBeenCalledOnce(); expect(f.live.current.document.nodes).toHaveLength(0);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.document).toEqual(before);
    expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state.document.nodes).toHaveLength(0);
  });
  it("OS 권한 없이 복제 미리보기를 만들고 준비된 실제 배치를 단일 undo로 커밋한다", async () => {
    const f = fixture(), before = f.live.current.document; await f.actions.duplicate();
    expect(f.writeText).not.toHaveBeenCalled(); expect(f.readText).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled();
    expect(f.state.preview?.primitives).toHaveLength(1); expect(await f.place()).toBe(false);
    f.state.preview?.ready(true); expect(await f.place()).toBe(true);
    expect(f.commit).toHaveBeenCalledOnce(); expect(f.live.current.primitives[1]?.position).toEqual([12, 0, -4]);
    expect(f.live.current.document.nodes).toHaveLength(2); expect(f.state.preview).toBeNull();
    const encoded = serializeStudioBg3dSceneDocument(f.live.current.document); expect(encoded && parseStudioBg3dSceneDocument(encoded)?.nodes).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.document).toEqual(before);
    expect(stepStudioBg3dCommandHistory(f.history, "redo")?.state.document).toEqual(f.live.current.document);
  });
  it("선택한 부모와 자식만 다른 컷에 한꺼번에 배치하고 한 번에 되돌린다", async () => {
    const source = fixture(true), selection = source.actions.captureSelection();
    expect(selection.document.nodes.map(node => node.id)).toEqual(["box", "cup"]);
    await expect(selection.prepare(new AbortController().signal)).resolves.toEqual(new Map());
    expect(source.writeText).not.toHaveBeenCalled();
    expect(source.commit).not.toHaveBeenCalled();
    const f = fixture(), before = f.live.current.document;
    const verify = vi.fn();
    expect(await f.actions.placeSelection({ document: selection.document, label: "소품 조합 추가", isCurrent: () => true, verify })).toBe(true);
    expect(f.readText).not.toHaveBeenCalled();
    expect(f.state.preview?.primitives).toHaveLength(2);
    expect(f.live.current.document).toEqual(before);
    f.state.preview?.ready(true);
    expect(await f.place()).toBe(true);
    expect(verify).toHaveBeenCalledTimes(2);
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.live.current.document.camera).toEqual(before.camera);
    expect(f.live.current.document.nodes[0]).toEqual(before.nodes[0]);
    expect(f.live.current.primitives[1]?.position).toEqual([12, 0, -4]);
    expect(f.live.current.primitives[2]?.position).toEqual([0.2, 1, -0.5]);
    expect(f.live.current.primitives[2]?.parentId).toBe(f.live.current.primitives[1]?.id);
    expect(new Set(f.live.current.document.nodes.map(node => node.id)).size).toBe(3);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.document).toEqual(before);
  });
  it("조합을 확인하는 동안 선택이나 장면이 바뀌면 이전 원본을 저장용으로 넘기지 않는다", async () => {
    const f = fixture(), selection = f.actions.captureSelection();
    f.live.current = { ...f.live.current, revision: 1 };
    expect(selection.isCurrent()).toBe(false);
    await expect(selection.prepare(new AbortController().signal)).rejects.toThrow();
    expect(f.verify).not.toHaveBeenCalled();
  });
  it("조합 배치를 취소하거나 확정 직전에 원본 사용 권리가 바뀌면 장면과 이력을 보존한다", async () => {
    const f = fixture(), before = f.live.current.document;
    const verify = vi.fn();
    const placement = { document: f.actions.captureSelection().document, label: "소품 조합 추가", isCurrent: () => true, verify };
    expect(await f.actions.placeSelection(placement)).toBe(true);
    f.actions.cancel();
    expect(f.state.preview).toBeNull();
    expect(await f.actions.placeSelection(placement)).toBe(true);
    f.state.preview?.ready(true);
    verify.mockImplementationOnce(() => { throw new Error("권리 변경"); });
    expect(await f.place()).toBe(false);
    expect(f.state.preview).toBeNull();
    expect(f.live.current.document).toEqual(before);
    expect(f.commit).not.toHaveBeenCalled();
    expect(f.replace).not.toHaveBeenCalled();
  });
  it("반복 배치는 매번 새로운 식별자·미리보기 준비 상태·한 번의 undo를 갖는다", async () => {
    const f = fixture(); await f.actions.duplicate(); const firstPreview = f.state.preview;
    firstPreview?.ready(true); expect(await f.place(true)).toBe(true);
    expect(f.state.preview?.id).not.toBe(firstPreview?.id); expect(await f.place(true)).toBe(false);
    firstPreview?.ready(true); expect(await f.place(true)).toBe(false);
    f.state.preview?.ready(true); expect(await f.place()).toBe(true);
    expect(f.commit).toHaveBeenCalledTimes(2); expect(new Set(f.live.current.document.nodes.map((node) => node.id)).size).toBe(3);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.document.nodes).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(f.history, "undo")?.state.document.nodes).toHaveLength(1);
  });
  it("취소한 반복 원본 조회가 늦게 끝나도 새 붙여넣기의 미리보기와 취소 권한을 유지한다", async () => {
    const f = fixture(), pending = deferred<void>(); await f.actions.duplicate(); f.state.preview?.ready(true);
    f.prepare.mockImplementationOnce(async (input) => {
      const prepared = await prepareStudioBg3dClipboardAssets(input); await pending.promise; return prepared;
    });
    const previous = f.place(true); await vi.waitFor(() => expect(f.prepare).toHaveBeenCalledTimes(2));
    f.actions.cancel(); await f.actions.duplicate(); const current = f.state.preview, owner = f.request, cancels = f.cancel.mock.calls.length;
    expect(current).not.toBeNull(); pending.resolve(); expect(await previous).toBe(true);
    expect(f.state.preview).toBe(current); expect(f.request).toBe(owner); expect(f.cancel).toHaveBeenCalledTimes(cancels);
    expect(f.state.busy).toBe(false); expect(f.state.error).toBeNull(); expect(owner?.isCurrent()).toBe(true);
    current?.ready(true); expect(await f.place()).toBe(true); expect(f.live.current.document.nodes).toHaveLength(3);
  });
  it.each(["cancel", "session", "revision"] as const)("원본 재검증 중 %s가 발생하면 장면을 변경하지 않는다", async (change) => {
    const f = fixture(), pending = deferred<Awaited<ReturnType<typeof verifyStudioBg3dClipboardSources>>>();
    await f.actions.duplicate(); f.state.preview?.ready(true); f.verify.mockReturnValueOnce(pending.promise);
    const result = f.place(); await vi.waitFor(() => expect(f.verify).toHaveBeenCalledOnce());
    if (change === "cancel") f.actions.cancel();
    if (change === "session") f.session.current = studioBg3dModalOperationCoordinator.beginSession();
    if (change === "revision") f.live.current = { ...f.live.current, revision: 2 };
    pending.resolve(new Map()); expect(await result).toBe(false);
    expect(f.commit).not.toHaveBeenCalled(); expect(f.replace).not.toHaveBeenCalled(); expect(f.state.busy).toBe(false);
    expect(f.state.preview).toBeNull();
  });
  it("다른 도구가 배치 시작을 거부해도 그 도구의 취소 권한을 가져오지 않는다", async () => {
    const f = fixture(); f.setForeignPlacement(); await f.actions.duplicate();
    expect(f.begin).toHaveBeenCalledOnce(); expect(f.cancel).not.toHaveBeenCalled(); expect(f.state.preview).toBeNull();
    expect(f.state.error).toContain("시작할 수 없"); expect(f.commit).not.toHaveBeenCalled();
  });
  it("실패한 모델/재질 미리보기는 오류를 표시하고 확정할 수 없다", async () => {
    const f = fixture(); await f.actions.duplicate(); f.state.preview?.ready(false, "재질 이미지 누락");
    expect(f.state.error).toBe("재질 이미지 누락"); expect(await f.place()).toBe(false); expect(f.commit).not.toHaveBeenCalled();
  });
  it("동기 history 기록 실패는 미리보기를 취소하고 장면 캐시와 정본을 보존한다", async () => {
    const f = fixture(); await f.actions.duplicate(); f.state.preview?.ready(true); f.commit.mockImplementationOnce(() => { throw new Error("history unavailable"); });
    expect(await f.place()).toBe(false); expect(f.replace).not.toHaveBeenCalled(); expect(f.live.current.document.nodes).toHaveLength(1);
    expect(f.host.cache.size).toBe(0); expect(f.state.preview).toBeNull(); expect(f.state.error).toContain("history unavailable");
  });
  it("정본은 있는데 runtime 복원이 비어 있으면 기존 장면을 빈 문서로 덮지 않는다", async () => {
    const f = fixture(); f.live.current = { ...f.live.current, primitives: [] }; await f.actions.duplicate();
    expect(f.state.error).toContain("복원"); expect(f.commit).not.toHaveBeenCalled(); expect(f.live.current.document.nodes).toHaveLength(1);
  });
});
