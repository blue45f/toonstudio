import { afterEach, describe, expect, it, vi } from "vitest";
import { commitStudioBg3dMaterialEdit, readStudioBg3dMaterialEditorScene, type StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import { createSceneGlbFixture, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { normalizeStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import { createStudioBg3dDollyZoomFixture } from "./studio-bg3d-dolly-zoom.test-fixture";
import { commitStudioBg3dModelFacing } from "./useStudioBg3dModelFacingEditor";

afterEach(() => { disposeSceneGlbFixtures(); vi.restoreAllMocks(); });
async function fixture() {
  const f = await createSceneGlbFixture();
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { ...f.runtime.current, revision: 1,
    primitives: [...f.runtime.current.primitives], customModels: [...f.runtime.current.customModels] } };
  const history: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(live.current));
  const replace = vi.fn<StudioBg3dMaterialEditorContext["replace"]>((mutation) => {
    live.current = { revision: live.current.revision + 1, primitives: [...(mutation.primitives ?? live.current.primitives)],
      customModels: [...(mutation.customModels ?? live.current.customModels)],
      document: normalizeStudioBg3dSceneDocument(mutation.document ?? live.current.document) };
    return live.current;
  });
  const commit = vi.fn<StudioBg3dMaterialEditorContext["commitHistory"]>((primitives, customModels, document, before, options) => {
    commitStudioBg3dHistoryTransition(history, { before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
      commandId: options.commandId, label: options.label, source: options.source });
  });
  const context: StudioBg3dMaterialEditorContext = { live, cache: f.cache, attachments: f.attachments, materialBackend: "webgl", selectedIds: new Set(["scene-model"]),
    ready: true, cacheRevision: 0, sessionKey: "session-1", isBlocked: () => false, isCurrent: () => true,
    replace, commitHistory: commit, markPending: vi.fn(), selectEntity: vi.fn() };
  const target = readStudioBg3dMaterialEditorScene(context).rows[0];
  if (!target) throw new Error("검증된 GLB의 재질 슬롯 필요");
  return { ...f, live, history, replace, commit, context, target };
}

describe("재질 편집 명령과 실제 검증 GLB 캐시", () => {
  it("실제 돌리 컨트롤러의 동기 소유권으로 재질과 Facing 명령을 차단하고 취소 후 다시 허용한다", async () => {
    const f = await fixture(), dolly = createStudioBg3dDollyZoomFixture(), original = f.live.current;
    const context = { ...f.context, isBlocked: () => dolly.controller.isActive() };
    dolly.controller.arm(); dolly.controller.begin([0, 1, 0], 0, 400); dolly.controller.move(-100);
    expect(() => commitStudioBg3dMaterialEdit(context, { type: "unique", target: f.target }, 1, "session-1")).toThrow();
    expect(() => commitStudioBg3dModelFacing(context, "camera")).toThrow();
    expect(f.live.current).toBe(original); expect(f.commit).not.toHaveBeenCalled(); expect(f.replace).not.toHaveBeenCalled();
    dolly.controller.cancel(); expect(commitStudioBg3dModelFacing(context, "camera")).toBe(1); expect(f.commit).toHaveBeenCalledOnce();
  });
  it("검증된 GLTF parser 재질 인덱스로 식별하고 고유화를 한 번 커밋하여 undo/redo로 복원한다", async () => {
    const f = await fixture(), before = serializeStudioBg3dSceneDocument(f.live.current.document);
    expect(f.target.slot.materialKey).toMatch(/^gltf:/);
    commitStudioBg3dMaterialEdit(f.context, { type: "unique", target: f.target }, 1, "session-1");
    const after = serializeStudioBg3dSceneDocument(f.live.current.document);
    expect(f.commit).toHaveBeenCalledOnce(); expect(f.replace).toHaveBeenCalledOnce();
    expect(f.context.markPending).toHaveBeenCalledWith(["scene-model"]);
    expect(f.history.historyRef.current).toHaveLength(2);
    const undo = stepStudioBg3dCommandHistory(f.history, "undo");
    if (!undo) throw new Error("실행 취소 없음"); f.replace(undo.state);
    expect(serializeStudioBg3dSceneDocument(f.live.current.document)).toBe(before);
    expect(f.live.current.customModels[0]?.materialSlots).toBeUndefined();
    const redo = stepStudioBg3dCommandHistory(f.history, "redo");
    if (!redo) throw new Error("다시 실행 없음"); f.replace(redo.state);
    expect(serializeStudioBg3dSceneDocument(f.live.current.document)).toBe(after);
    expect(f.live.current.customModels[0]?.materialSlots?.[0]?.materialId).toBe("local:1");
  });
  it("정본 base의 오래된 nodes 대신 현재 런타임 배치를 동기화한 뒤 함께 저장한다", async () => {
    const f = await fixture();
    f.live.current = { ...f.live.current, customModels: f.live.current.customModels.map((model) => ({ ...model, position: [8, 2, 3] })) };
    commitStudioBg3dMaterialEdit(f.context, { type: "unique", target: f.target }, 1, "session-1");
    expect(f.live.current.document.nodes.find((node) => node.id === "scene-model")?.transform.position).toEqual([8, 2, 3]);
    expect(f.live.current.customModels[0]?.position).toEqual([8, 2, 3]);
  });
  it("revision·세션·렌더 backend·작업 잠금이 바뀌면 히스토리와 정본을 모두 유지한다", async () => {
    const f = await fixture(), original = f.live.current;
    for (const context of [f.context, { ...f.context, sessionKey: "session-2" }, { ...f.context, isBlocked: () => true },
      { ...f.context, isCurrent: () => false }, { ...f.context, ready: false }, { ...f.context, materialBackend: "webgpu" } satisfies StudioBg3dMaterialEditorContext]) {
      expect(() => commitStudioBg3dMaterialEdit(context, { type: "unique", target: f.target }, context === f.context ? 0 : 1, "session-1")).toThrow();
    }
    expect(f.commit).not.toHaveBeenCalled(); expect(f.replace).not.toHaveBeenCalled(); expect(f.live.current).toBe(original);
    expect(f.history.historyRef.current).toHaveLength(1);
  });
  it("동일한 저장소 id라도 원본 해시가 바뀐 캐시를 사용하지 않는다", async () => {
    const f = await fixture(), pair = [...f.cache][0];
    if (!pair) throw new Error("캐시 없음");
    const [key, entry] = pair;
    f.cache.set(key, { ...entry, record: { ...entry.record, contentHash: `sha256:${"b".repeat(64)}` } });
    expect(readStudioBg3dMaterialEditorScene(f.context).missingSources).toBe(true);
    expect(() => commitStudioBg3dMaterialEdit(f.context, { type: "unique", target: f.target }, 1, "session-1")).toThrow(/원본/);
    expect(f.commit).not.toHaveBeenCalled(); expect(f.replace).not.toHaveBeenCalled();
  });
});
