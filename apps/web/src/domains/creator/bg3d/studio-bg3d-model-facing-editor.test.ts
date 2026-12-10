import { afterEach, describe, expect, it, vi } from "vitest";
import { commitStudioBg3dModelFacing } from "./useStudioBg3dModelFacingEditor";
import type { StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import { createSceneGlbFixture, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

afterEach(disposeSceneGlbFixtures);
async function fixture() {
  const f = await createSceneGlbFixture();
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { ...f.runtime.current, revision: 1,
    primitives: [...f.runtime.current.primitives], customModels: [...f.runtime.current.customModels] } };
  const history: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(live.current));
  const replace = vi.fn<StudioBg3dMaterialEditorContext["replace"]>((mutation) => {
    live.current = { revision: live.current.revision + 1, primitives: [...(mutation.primitives ?? live.current.primitives)],
      customModels: [...(mutation.customModels ?? live.current.customModels)], document: normalizeStudioBg3dSceneDocument(mutation.document ?? live.current.document) };
    return live.current;
  });
  const commit = vi.fn<StudioBg3dMaterialEditorContext["commitHistory"]>((primitives, customModels, document, before, options) => {
    commitStudioBg3dHistoryTransition(history, { before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), ...options });
  });
  const context: StudioBg3dMaterialEditorContext = { live, cache: f.cache, attachments: f.attachments, materialBackend: "webgl", selectedIds: new Set(["scene-model"]),
    ready: true, cacheRevision: 0, sessionKey: "session", isBlocked: () => false, isCurrent: () => true, replace, commitHistory: commit, markPending: vi.fn(), selectEntity: vi.fn() };
  return { f, live, history, replace, commit, context };
}

describe("모델 방향의 정본·저장·undo 연결", () => {
  it("모드 변경은 이력 한 번으로 저장되고 재열기·undo·redo가 같은 방향을 복원한다", async () => {
    const f = await fixture(), before = serializeStudioBg3dSceneDocument(f.live.current.document);
    expect(commitStudioBg3dModelFacing(f.context, "upright")).toBe(1);
    const serialized = serializeStudioBg3dSceneDocument(f.live.current.document), parsed = serialized ? parseStudioBg3dSceneDocument(serialized) : null;
    if (!parsed) throw new Error("방향 저장 실패");
    expect(parsed.nodes.find((node) => node.id === "scene-model")?.billboard).toBe("upright");
    expect(f.commit).toHaveBeenCalledOnce(); expect(f.replace).toHaveBeenCalledOnce();
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: parsed, storageModelIdByAttachmentId: f.f.reverse });
    expect(restored.ok).toBe(true); expect(restored.customModels[0]?.billboard).toBe("upright");
    const undo = stepStudioBg3dCommandHistory(f.history, "undo"); if (!undo) throw new Error("undo 없음"); f.replace(undo.state);
    expect(serializeStudioBg3dSceneDocument(f.live.current.document)).toBe(before); expect(f.live.current.customModels[0]?.billboard).toBeUndefined();
    const redo = stepStudioBg3dCommandHistory(f.history, "redo"); if (!redo) throw new Error("redo 없음"); f.replace(redo.state);
    expect(f.live.current.customModels[0]?.billboard).toBe("upright");
    expect(commitStudioBg3dModelFacing(f.context, "upright")).toBe(0); expect(f.commit).toHaveBeenCalledOnce();
    commitStudioBg3dModelFacing(f.context, "fixed"); expect(f.live.current.customModels[0]).not.toHaveProperty("billboard");
  });
  it("오래된 정본 transform 대신 현재 런타임 값을 저장하고 잠금·세대·실패는 원자적으로 유지한다", async () => {
    const f = await fixture();
    f.live.current = { ...f.live.current, customModels: f.live.current.customModels.map((model) => ({ ...model, position: [9, 2, 3] })) };
    commitStudioBg3dModelFacing(f.context, "camera");
    expect(f.live.current.document.nodes.find((node) => node.id === "scene-model")?.transform.position).toEqual([9, 2, 3]);
    const original = f.live.current, count = f.commit.mock.calls.length;
    for (const context of [{ ...f.context, ready: false }, { ...f.context, isBlocked: () => true }, { ...f.context, isCurrent: () => false }, { ...f.context, attachments: new Map() }])
      expect(() => commitStudioBg3dModelFacing(context, "fixed")).toThrow();
    expect(f.live.current).toBe(original); expect(f.commit).toHaveBeenCalledTimes(count);
    f.live.current = { ...original, document: { ...original.document, nodes: original.document.nodes.map((node) => node.id === "scene-model" ? { ...node, locked: true } : node) } };
    expect(() => commitStudioBg3dModelFacing(f.context, "fixed")).toThrow(/잠기지/);
  });
  it("이전 문서에는 새 기본 키를 추가하지 않고 잘못된 enum은 엄격히 거부한다", async () => {
    const f = await fixture(), serialized = serializeStudioBg3dSceneDocument(f.live.current.document);
    expect(serialized).not.toContain("billboard"); expect(serializeStudioBg3dSceneDocument(normalizeStudioBg3dSceneDocument(f.live.current.document))).toBe(serialized);
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...f.live.current.document, nodes: f.live.current.document.nodes.map((node) => ({ ...node, billboard: "wrong" })) }))).toBeNull();
    const source = f.live.current.primitives[0];
    if (!source) throw new Error("검사할 기본 도형이 없어요.");
    const primitive = { ...source, locked: false };
    f.replace({ primitives: [primitive], document: normalizeStudioBg3dSceneDocument({
      ...f.live.current.document, nodes: f.live.current.document.nodes.map(node => node.id === primitive.id ? { ...node, locked: false } : node),
    }) });
    expect(commitStudioBg3dModelFacing({ ...f.context, selectedIds: new Set([primitive.id]) }, "camera")).toBe(1);
    expect(f.live.current.primitives[0]?.billboard).toBe("camera");
    const bytes = serializeStudioBg3dSceneDocument(f.live.current.document);
    if (bytes === null) throw new Error("도형의 표시 방향을 저장하지 못했어요.");
    const scene = parseStudioBg3dSceneDocument(bytes);
    expect(scene?.nodes.find(node => node.id === primitive.id)?.billboard).toBe("camera");
  });
});
