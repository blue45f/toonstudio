// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createEmptyPlotrDocument, createPlotrDocumentFromTemplate, clearPlotrMemoryStoreForTest, loadPlotrDocument, parsePlotrDocumentState, plotrStorageKey, savePlotrDocument, storyDocumentDamagedRaw, storyDocumentIsUnsaved } from "./plotr-device-store";
import { readStoryDocumentBackup, saveStoryDocumentBackup } from "./story-document-history";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";
import { useStoryDocument } from "./use-story-document";
import { useStoryDocumentReplacement } from "./use-story-document-replacement";

const storage = vi.hoisted(() => ({ data: new Map<string, string>(), fail: false, writes: [] as string[], hold: null as Promise<void> | null }));
vi.mock("../studio-planning-document-store", () => ({
  withPlanningDocument: async (_namespace: string, key: string, update: (store: { get: (name: string) => Promise<string | null>; set: (name: string, raw: string) => Promise<void> }, raw: string | null) => Promise<unknown>) => {
    if (storage.fail) throw new Error("disk unavailable");
    return update({ get: async (name) => storage.data.get(name) ?? null, set: async (name, raw) => {
      if (storage.hold) await storage.hold;
      if (storage.fail) throw new Error("disk full");
      storage.data.set(name, raw); storage.writes.push(raw);
    } }, storage.data.get(key) ?? null);
  },
}));

beforeEach(() => { storage.data.clear(); storage.writes.length = 0; storage.fail = false; storage.hold = null; sessionStorage.clear(); clearPlotrMemoryStoreForTest(); });

describe("콘티 원본 보존과 순차 저장", () => {
  it("모든 시작 샘플을 깊이 검증하고 중첩 손상·다른 프로젝트를 거부한다", () => {
    for (const template of ["rofan", "regression-hunter", "campus-romance", "thriller"] as const) expect(validateStoryDocument(createPlotrDocumentFromTemplate("p", template)).templateId).toBe(template);
    const good = createPlotrDocumentFromTemplate("p", "rofan");
    expect(parsePlotrDocumentState(JSON.stringify({ ...good, cuts: [{ ...good.cuts[0], dialogues: "wrong" }] }), "p")).toBeNull();
    expect(parsePlotrDocumentState(JSON.stringify(good), "someone-else")).toBeNull();
    expect(() => validateStoryDocument({ ...good, cuts: [good.cuts[0], good.cuts[0]] })).toThrow();
    expect(() => validateStoryDocument({ ...good, spatialBoard: { ...good.spatialBoard, rootBoardId: "missing" } })).toThrow();
  });
  it("손상된 저장 원문은 유지하고 빈 문서로 저장할 수 없다", async () => {
    const broken = '{"schemaVersion":1,"projectId":"p","cuts":null}';
    storage.data.set(plotrStorageKey("p"), broken);
    await expect(loadPlotrDocument("p")).rejects.toMatchObject({ reason: "corrupt" });
    expect(storyDocumentDamagedRaw("p")).toBe(broken);
    await expect(savePlotrDocument(createEmptyPlotrDocument("p"))).rejects.toMatchObject({ reason: "corrupt" });
    expect(storage.data.get(plotrStorageKey("p"))).toBe(broken);
  });
  it("느린 첫 저장 뒤의 최신 편집을 오래된 로드로 덮지 않고 쓰기 순서를 유지한다", async () => {
    let release = () => {};
    storage.hold = new Promise<void>((resolve) => { release = resolve; });
    const doc = createEmptyPlotrDocument("p");
    const first = savePlotrDocument({ ...doc, title: "first" });
    const second = savePlotrDocument({ ...doc, title: "latest" });
    expect((await loadPlotrDocument("p")).title).toBe("latest");
    expect(storyDocumentIsUnsaved("p")).toBe(true);
    release();
    await Promise.all([first, second]);
    expect(storage.writes.map((raw) => JSON.parse(raw).title)).toEqual(["first", "latest"]);
    expect(storyDocumentIsUnsaved("p")).toBe(false);
  });
  it("쓰기 실패 후 재마운트도 미저장으로 표시하며 저장 재시도로 복구한다", async () => {
    const doc = createEmptyPlotrDocument("p");
    storage.fail = true;
    expect((await savePlotrDocument({ ...doc, rawScript: "잃으면 안 되는 원고" })).savedToDevice).toBe(false);
    const hook = renderHook(() => useStoryDocument("p"));
    await waitFor(() => expect(hook.result.current.saveState).toBe("unsaved"));
    expect(hook.result.current.document.rawScript).toBe("잃으면 안 되는 원고");
    storage.fail = false;
    act(() => hook.result.current.retrySave());
    await waitFor(() => expect(hook.result.current.saveState).toBe("saved"));
    expect(parsePlotrDocumentState(storage.data.get(plotrStorageKey("p")) ?? null, "p")?.rawScript).toBe("잃으면 안 되는 원고");
    hook.unmount();
  });
  it("캐시가 없는 읽기 실패는 편집을 잠그고 복구 후 연다", async () => {
    storage.fail = true;
    const hook = renderHook(() => useStoryDocument("p"));
    await waitFor(() => expect(hook.result.current.saveState).toBe("load-error"));
    expect(hook.result.current.commit((doc) => ({ ...doc, title: "invalid overwrite" }))).toBe(false);
    storage.fail = false;
    act(() => hook.result.current.reload());
    await waitFor(() => expect(hook.result.current.readOnly).toBe(false));
    expect(hook.result.current.document.title).not.toBe("invalid overwrite");
    hook.unmount();
  });
  it("백업 읽기 검증과 키 순서에 독립적인 내용 비교를 적용한다", async () => {
    const doc = createPlotrDocumentFromTemplate("p", "rofan");
    await saveStoryDocumentBackup(doc);
    const backup = await readStoryDocumentBackup("p");
    expect(backup && storyDocumentContentKey(backup)).toBe(storyDocumentContentKey(doc));
    const reordered = Object.fromEntries(Object.entries(doc).reverse());
    expect(storyDocumentContentKey(validateStoryDocument(reordered))).toBe(storyDocumentContentKey(doc));
  });
  it("백업 실패와 백업 대기 중 추가 편집은 교체를 중단한다", async () => {
    let current = createEmptyPlotrDocument("p");
    const commit = vi.fn((update) => { current = update(current); return true; });
    const hook = renderHook(() => useStoryDocumentReplacement(() => current, commit));
    storage.fail = true;
    await act(async () => { expect(await hook.result.current.replace((doc) => ({ ...doc, title: "replacement" }))).toBe(false); });
    expect(commit).not.toHaveBeenCalled();
    storage.fail = false;
    let release = () => {};
    storage.hold = new Promise<void>((resolve) => { release = resolve; });
    let replacement: Promise<boolean>;
    act(() => { replacement = hook.result.current.replace((doc) => ({ ...doc, title: "replacement" })); });
    current = { ...current, rawScript: "newer edit" };
    await act(async () => { release(); await replacement; });
    expect(commit).not.toHaveBeenCalled();
    expect(current.rawScript).toBe("newer edit");
    hook.unmount();
  });
});
