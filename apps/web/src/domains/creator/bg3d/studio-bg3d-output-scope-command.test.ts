import { describe, expect, it, vi } from "vitest";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { parseStudioBg3dOutputObjectScope } from "../contracts/studio-bg3d-output-object-scope";
import { applyStudioBg3dShot, captureStudioBg3dShot, createDefaultStudioBg3dSceneDocument,
  parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { commitStudioBg3dOutputScope, type StudioBg3dOutputScopeHost } from "./studio-bg3d-output-scope-command";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";

function fixture() {
  const primitive: BgPrimitive = { id: "box", kind: "box", color: "#ffffff", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
  const document = adaptStudioBg3dRuntimeToDocument({ primitives: [primitive], customModels: [], attachmentByStorageModelId: new Map(),
    baseDocument: createDefaultStudioBg3dSceneDocument() }).document;
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { primitives: [primitive], customModels: [], document, revision: 0 } };
  const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
  resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(live.current));
  const commitHistory = vi.fn<StudioBg3dOutputScopeHost["commitHistory"]>((primitives, customModels, next, before, meta) => {
    commitStudioBg3dHistoryTransition(refs, { before: before ?? createStudioBg3dHistorySnapshot(live.current),
      after: createStudioBg3dHistorySnapshot({ primitives: [...primitives], customModels: [...customModels], document: next }), ...meta });
  });
  const replace = vi.fn<StudioBg3dOutputScopeHost["replace"]>((mutation) => {
    live.current = { ...live.current, ...mutation, revision: live.current.revision + 1,
      primitives: [...(mutation.primitives ?? live.current.primitives)], customModels: [...(mutation.customModels ?? live.current.customModels)] };
    return live.current;
  });
  const session: { current: object | null } = { current: {} }, selectedIds = new Set(["box"]), isAvailable = vi.fn(() => true);
  const host: StudioBg3dOutputScopeHost = { live, session, selectedIds, attachments: { current: new Map() }, commitHistory, replace, isAvailable };
  const change = (mode: "selected" | "excluded" | "all" = "selected") => commitStudioBg3dOutputScope(host, mode, live.current.revision, session.current);
  return { host, live, refs, selectedIds, isAvailable, session, commitHistory, replace, change };
}

describe("출력 객체 범위의 정본·컷·실행 취소", () => {
  it("실제 명령은 한 번만 기록되며 저장/재열기와 undo/redo가 같은 범위를 복원한다", () => {
    const f = fixture(), before = f.live.current.document; f.change();
    expect(f.commitHistory).toHaveBeenCalledOnce(); expect(f.replace).toHaveBeenCalledOnce(); expect(f.live.current.revision).toBe(1);
    const scope = { mode: "selected", nodeIds: ["box"] };
    expect(f.live.current.document.output.objectScope).toEqual(scope);
    const bytes = serializeStudioBg3dSceneDocument(f.live.current.document);
    if (bytes === null) throw new Error("출력 범위를 포함한 정본을 직렬화하지 못했어요.");
    expect(parseStudioBg3dSceneDocument(bytes)?.output.objectScope).toEqual(scope);
    expect(stepStudioBg3dCommandHistory(f.refs, "undo")?.state.document).toEqual(before);
    expect(stepStudioBg3dCommandHistory(f.refs, "redo")?.state.document).toEqual(f.live.current.document);
    f.change(); expect(f.commitHistory).toHaveBeenCalledOnce();
    f.change("all"); expect(f.live.current.document.output.objectScope).toBeNull(); expect(f.commitHistory).toHaveBeenCalledTimes(2);
    expect(stepStudioBg3dCommandHistory(f.refs, "undo")?.state.document.output.objectScope).toEqual(scope);
    expect(stepStudioBg3dCommandHistory(f.refs, "redo")?.state.document.output.objectScope).toBeNull();
  });

  it("새 컷은 전체/선택 범위를 명시하며 이전 컷의 누락 필드는 현재 범위를 상속한다", () => {
    const f = fixture(), all = captureStudioBg3dShot(f.live.current.document, { id: "all", name: "전체" });
    expect(all?.shots?.[0]?.output?.objectScope).toBeNull(); f.change("excluded");
    const saved = captureStudioBg3dShot(f.live.current.document, { id: "saved", name: "선택 제외" });
    if (!saved || !all) throw new Error("컷 기록 실패");
    const mixed = { ...saved, shots: [...(saved.shots ?? []), ...(all.shots ?? []), { id: "legacy", name: "이전 컷" }] };
    expect(applyStudioBg3dShot(mixed, "all")?.output.objectScope).toBeNull();
    expect(applyStudioBg3dShot(mixed, "legacy")?.output.objectScope).toEqual({ mode: "excluded", nodeIds: ["box"] });
    const changed = { ...mixed, output: { ...mixed.output, objectScope: null } };
    expect(applyStudioBg3dShot(changed, "saved")?.output.objectScope).toEqual({ mode: "excluded", nodeIds: ["box"] });
  });

  it.each(["busy", "stale", "session", "empty", "missing", "changed-during-validation"] as const)("%s이면 history와 문서를 쓰지 않는다", (reason) => {
    const f = fixture(), session = f.session.current;
    if (reason === "busy") f.isAvailable.mockReturnValue(false);
    if (reason === "stale") f.live.current = { ...f.live.current, revision: 1 };
    if (reason === "session") f.session.current = {};
    if (reason === "empty") f.selectedIds.clear();
    if (reason === "missing") f.selectedIds.add("gone");
    if (reason === "changed-during-validation") f.isAvailable.mockImplementationOnce(() => true).mockImplementation(() => { f.session.current = {}; return true; });
    expect(() => commitStudioBg3dOutputScope(f.host, "selected", 0, session)).toThrow();
    expect(f.commitHistory).not.toHaveBeenCalled(); expect(f.replace).not.toHaveBeenCalled();
  });

  it("엄격 저장과 컷 읽기는 빈/중복/잘못된 ID·알 수 없는 필드를 거부한다", () => {
    const f = fixture();
    const values = [{ mode: "all", nodeIds: ["box"] }, { mode: "selected", nodeIds: [] }, { mode: "selected", nodeIds: ["box", "box"] },
      { mode: "excluded", nodeIds: ["../box"] }, { mode: "selected", nodeIds: ["box"], active: true }, { mode: "selected", nodeIds: Array.from({ length: 513 }, (_, index) => `node-${index}`) }];
    for (const objectScope of values) {
      expect(() => parseStudioBg3dOutputObjectScope(objectScope)).toThrow();
      expect(serializeStudioBg3dSceneDocument({ ...f.live.current.document, output: { ...f.live.current.document.output, objectScope } })).toBeNull();
      expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...f.live.current.document, shots: [{ id: "bad", name: "손상", output: { objectScope } }] }))).toBeNull();
    }
    const scope = parseStudioBg3dOutputObjectScope({ mode: "selected", nodeIds: ["z", "a"] });
    expect(scope?.nodeIds).toEqual(["a", "z"]); expect(Object.isFrozen(scope?.nodeIds)).toBe(true);
  });

  it("전체 범위는 기존 환경 digest를 보존하고 선택 ID/모드 변경은 다른 receipt를 요구한다", () => {
    const f = fixture(), base = f.live.current.document;
    const fingerprint = (objectScope: typeof base.output.objectScope) => createStudioBg3dCaptureDocumentEnvironmentFingerprint({ ...base, output: { ...base.output, objectScope } }, "desktop");
    expect(fingerprint(undefined)).toBe(fingerprint(null));
    expect(fingerprint({ mode: "selected", nodeIds: ["box"] })).not.toBe(fingerprint(null));
    expect(fingerprint({ mode: "selected", nodeIds: ["box"] })).not.toBe(fingerprint({ mode: "excluded", nodeIds: ["box"] }));
    expect(fingerprint({ mode: "selected", nodeIds: ["box"] })).not.toBe(fingerprint({ mode: "selected", nodeIds: ["other"] }));
  });
});
