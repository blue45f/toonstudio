// @vitest-environment jsdom
import { Blob as NodeBlob, Buffer } from "node:buffer";
import { webcrypto } from "node:crypto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSceneGlbFixture, deferredSceneGlb, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { readStudioBg3dMaterialEditorScene, type StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import { readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import { useStudioBg3dPersonalMaterials } from "./useStudioBg3dPersonalMaterials";
import * as repositories from "./studio-bg3d-material-library-repository";
import * as sourceStorage from "./studio-bg3d-material-library-source";
import type { StudioBg3dPersonalMaterial } from "./studio-bg3d-material-library-schema";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

const auth = vi.hoisted(() => ({ actor: "one", revision: 1, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => auth.actor,
  getAuthSessionRevision: () => auth.revision, listeners: auth.listeners }));
beforeEach(() => { auth.actor = "one"; auth.revision = 1; vi.stubGlobal("ArrayBuffer", Buffer.alloc(0).buffer.constructor); vi.stubGlobal("Blob", NodeBlob); vi.stubGlobal("crypto", webcrypto); });
afterEach(() => { cleanup(); disposeSceneGlbFixtures(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
type Input = Parameters<typeof useStudioBg3dPersonalMaterials>[0];
async function fixture() {
  const f = await createSceneGlbFixture(); if (!f.record) throw new Error("실제 GLB 원본 fixture 필요");
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { revision: 1, document: f.runtime.current.document,
    customModels: [...f.runtime.current.customModels], primitives: [...f.runtime.current.primitives] } };
  const context: StudioBg3dMaterialEditorContext = { live, cache: f.cache, attachments: f.attachments, selectedIds: new Set(["scene-model"]),
    materialBackend: "webgl", ready: true, cacheRevision: 0, sessionKey: "project-one", isCurrent: () => true, isBlocked: () => false,
    replace: vi.fn(() => live.current), commitHistory: vi.fn(), markPending: vi.fn(), selectEntity: vi.fn() };
  const selected = readStudioBg3dMaterialEditorScene(context).rows[0]; if (!selected) throw new Error("표면 fixture 필요");
  const attachment = [...f.attachments.values()][0]; if (!attachment) throw new Error("원본 첨부 fixture 필요");
  const entry: StudioBg3dPersonalMaterial = { id: "material-one", owner: "user:one", name: "개인 재질", createdAt: 1, updatedAt: 1,
    source: { modelId: f.record.id, attachment, restriction: readStudioBg3dEffectiveModelSourceRestriction(f.record) }, definition: selected.definition };
  const saved: StudioBg3dPersonalMaterial[] = [];
  const save = vi.fn<repositories.StudioBg3dMaterialLibraryRepository["save"]>(async (input, operation) => {
    operation?.assertCurrent?.(); const result = { ...entry, owner: input.owner, name: input.name, definition: input.definition }; saved.push(result); return result;
  });
  const repository: repositories.StudioBg3dMaterialLibraryRepository = {
    list: vi.fn(async owner => saved.filter(value => value.owner === owner)), save,
    rename: vi.fn(async () => undefined), remove: vi.fn(async () => undefined),
    async withSource() { throw new Error("이 suite는 UI 소유 경계만 검증한다. 실제 적용은 runtime 통합 suite가 검증한다."); },
  };
  vi.spyOn(repositories, "getStudioBg3dMaterialLibraryRepository").mockReturnValue(repository);
  const saveSource = vi.spyOn(sourceStorage, "saveStudioBg3dPersonalMaterialSource").mockImplementation(async (repo, input, _policy, operation) => { await repo.save(input, operation); });
  if (!f.host.deviceQuality) throw new Error("개인 재질 검증에는 기기 품질 설정이 필요해요.");
  const input: Input = { context, selected, disabled: false, isEditorBusy: () => false,
    runtime: { renderer: null, quality: f.host.deviceQuality, cache: f.cache, attachments: f.attachments, storageIds: f.reverse, notify: vi.fn() } };
  const view = renderHook(({ value }: { value: Input }) => useStudioBg3dPersonalMaterials(value), { initialProps: { value: input } });
  const library = () => { if (!view.result.current) throw new Error("연결된 개인 재질함 필요"); return view.result.current; };
  return { ...f, input, live, repository, save, saveSource, saved, entry, library, ...view };
}

describe("개인 재질함과 실제 편집 세션 연결", () => {
  it("사용자가 열기 전에는 저장소를 읽지 않고 실제 표면·계정·원본으로 저장한 뒤 새 목록을 표시한다", async () => {
    const f = await fixture(); expect(f.repository.list).not.toHaveBeenCalled();
    await act(async () => { expect(await f.library().refresh()).toBe(true); });
    expect(f.repository.list).toHaveBeenCalledWith("user:one");
    await act(async () => { expect(await f.library().save("  금속 표면  ")).toBe(true); });
    expect(f.save).toHaveBeenCalledWith(expect.objectContaining({ owner: "user:one", name: "금속 표면", definition: f.input.selected?.definition, record: f.record }), expect.any(Object));
    expect(f.library().entries[0]?.name).toBe("금속 표면"); expect(f.library().notice).toContain("원본 모델");
    expect(f.input.context.commitHistory).not.toHaveBeenCalled();
  });
  it.each(["selection-round-trip", "revision", "session", "account", "lock", "cancel", "unmount"])(
    "원본 저장 준비 중 %s 변경이 생기면 늦게 완료된 결과를 저장하지 않는다", async change => {
      const f = await fixture(), gate = deferredSceneGlb<void>();
      f.saveSource.mockImplementation(async (repository, input, _policy, operation) => { await gate.promise; operation?.assertCurrent?.(); await repository.save(input, operation); });
      let pending: Promise<boolean> | undefined;
      act(() => { pending = f.library().save("이전 재질"); });
      await waitFor(() => expect(f.saveSource).toHaveBeenCalledOnce());
      expect(f.library().busy).toBe(true); expect(f.library().canSave).toBe(false);
      if (change === "selection-round-trip") {
        f.rerender({ value: { ...f.input, context: { ...f.input.context, selectedIds: new Set(["other-model"]) } } });
        f.rerender({ value: f.input });
      }
      if (change === "revision") f.live.current = { ...f.live.current, revision: 2 };
      if (change === "session") f.rerender({ value: { ...f.input, context: { ...f.input.context, sessionKey: "project-two" } } });
      if (change === "account") act(() => { auth.actor = "two"; auth.revision += 1; auth.listeners.forEach(listener => listener()); });
      if (change === "lock") f.rerender({ value: { ...f.input, context: { ...f.input.context, isBlocked: () => true } } });
      if (change === "cancel") act(() => f.library().cancel());
      if (change === "unmount") f.unmount();
      const operation = pending; if (!operation) throw new Error("진행 중 작업 필요");
      await act(async () => { gate.resolve(); expect(await operation).toBe(false); });
      expect(f.save).not.toHaveBeenCalled(); expect(f.saved).toEqual([]); expect(f.input.context.commitHistory).not.toHaveBeenCalled();
    });
  it("계정 전환 즉시 이전 목록·안내·패널 scope를 바꾸고 새 계정 새로고침도 별도로 조회한다", async () => {
    const f = await fixture(); f.saved.push(f.entry);
    await act(async () => { await f.library().refresh(); });
    expect(f.library().entries).toHaveLength(1); const beforeScope = f.library().scopeKey;
    act(() => { auth.actor = "two"; auth.revision += 1; auth.listeners.forEach(listener => listener()); });
    expect(f.library().entries).toEqual([]); expect(f.library().notice).toBeNull(); expect(f.library().scopeKey).not.toBe(beforeScope);
    await act(async () => { await f.library().refresh(); }); expect(f.repository.list).toHaveBeenLastCalledWith("user:two");
  });
  it("저장은 완료됐지만 후속 목록 읽기가 실패한 경우 성공 안내와 새로고침 오류를 함께 남긴다", async () => {
    const f = await fixture(); vi.mocked(f.repository.list).mockRejectedValueOnce(Error("목록 읽기 실패"));
    await act(async () => { expect(await f.library().save("저장된 재질")).toBe(true); });
    expect(f.saved).toHaveLength(1); expect(f.library().notice).toContain("저장했어요");
    expect(f.library().error).toContain("작업은 완료했지만");
    await act(async () => { expect(await f.library().refresh()).toBe(true); });
    expect(f.library().entries[0]?.name).toBe("저장된 재질");
  });
});
