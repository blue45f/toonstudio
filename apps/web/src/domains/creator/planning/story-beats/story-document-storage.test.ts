// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createEmptyPlotrDocument, createPlotrDocumentFromTemplate, clearPlotrMemoryStoreForTest, loadPlotrDocument, parsePlotrDocumentState, plotrStorageKey, savePlotrDocument, savePlotrDocumentIfUnchanged, storyDocumentDamagedRaw, storyDocumentIsUnsaved } from "./story-beat-device-store";
import { MAX_RETENTION_MS, isSnapshotExpired } from "./story-asset-snapshot-vault";
import { STORY_IMAGE_TRASH_RETENTION_MS } from "./story-image-trash";
import { readStoryDocumentBackup, saveStoryDocumentBackup } from "./story-document-history";
import { storyDocumentContentKey, validateStoryDocument } from "./story-document-validation";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import { reconcileStoryCuts } from "./story-cut-reconciliation";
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
  it("이전 복구 키의 원문을 유지하며 최신 형식의 백업을 우선 읽는다", async () => {
    const original = { ...createEmptyPlotrDocument("p"), title: "이전 작업본" };
    const legacyKey = "toonstudio:story-document-recovery:p";
    const legacy = JSON.stringify({ schemaVersion: 1, projectId: "p", document: original });
    storage.data.set(legacyKey, legacy);
    expect((await readStoryDocumentBackup(" p "))?.title).toBe(original.title);
    expect(storage.writes).toHaveLength(0);
    await saveStoryDocumentBackup({ ...original, title: "최신 작업본" });
    expect((await readStoryDocumentBackup("p"))?.title).toBe("최신 작업본");
    expect(storage.data.get(legacyKey)).toBe(legacy);
  });
  it("이전 복구 키에서 프로젝트가 다른 문서를 복원하지 않는다", async () => {
    const legacyKey = "toonstudio:story-document-recovery:p";
    const legacy = JSON.stringify({ schemaVersion: 1, projectId: "p", document: createEmptyPlotrDocument("other") });
    storage.data.set(legacyKey, legacy);
    await expect(readStoryDocumentBackup("p")).rejects.toThrow("백업 원본을 유지했어요");
    expect(storage.data.get(legacyKey)).toBe(legacy);
    expect(storage.writes).toHaveLength(0);
  });

  it("모든 시작 샘플을 깊이 검증하고 중첩 손상·다른 프로젝트를 거부한다", () => {
    for (const template of ["rofan", "regression-hunter", "campus-romance", "thriller"] as const) expect(validateStoryDocument(createPlotrDocumentFromTemplate("p", template)).templateId).toBe(template);
    const good = createPlotrDocumentFromTemplate("p", "rofan");
    expect(parsePlotrDocumentState(JSON.stringify({ ...good, cuts: [{ ...good.cuts[0], dialogues: "wrong" }] }), "p")).toBeNull();
    const badSource = { markerNumber: 1, actionSummary: "지문", dialogues: "wrong" };
    expect(parsePlotrDocumentState(JSON.stringify({ ...good, cuts: [{ ...good.cuts[0], scriptSource: badSource }] }), "p")).toBeNull();
    expect(parsePlotrDocumentState(JSON.stringify(good), "someone-else")).toBeNull();
    expect(() => validateStoryDocument({ ...good, cuts: [good.cuts[0], good.cuts[0]] })).toThrow();
    expect(() => validateStoryDocument({ ...good, spatialBoard: { ...good.spatialBoard, rootBoardId: "missing" } })).toThrow();
  });
  it.each([true, false])("객체형 원문을 기기에서 읽고 재분해해 다시 저장한다 (raw=%s)", async (hasRaw) => {
    const projectId = "legacy-script";
    const originalScript = "[컷 27] 오래된 지문\n민지: 파싱한 대사";
    const updatedScript = "[컷 27] 새 지문\n민지: 새 원문 대사";
    const parse = (script: string) => parseScriptToPlotrCuts({ script, format: "webtoon", inputMode: "script" });
    const [original] = parse(originalScript);
    const [next] = parse(updatedScript);
    if (!original || !next || typeof original.scriptSource !== "string") throw new Error("컷 fixture가 필요해요.");
    const source = { markerNumber: 27, actionSummary: original.actionSummary, dialogues: original.dialogues,
      ...(hasRaw ? { raw: original.scriptSource } : {}) };
    const manualDialogues = original.dialogues.map((line) => ({ ...line, text: "직접 고친 대사" }));
    const legacy = { ...createEmptyPlotrDocument(projectId), rawScript: originalScript,
      cuts: [{ ...original, id: "legacy-cut", scriptNumber: undefined, scriptSource: source, parsedCamera: undefined,
        dialogues: manualDialogues, cameraShot: "직접 정한 카메라" }] };
    const stored = JSON.stringify(legacy);
    storage.data.set(plotrStorageKey(projectId), stored);
    const opened = await loadPlotrDocument(projectId);
    expect(opened.cuts[0]?.scriptSource).toEqual(source);
    expect(storage.data.get(plotrStorageKey(projectId))).toBe(stored);
    expect(storage.writes).toHaveLength(0);

    const edited = { ...opened, rawScript: updatedScript, cuts: reconcileStoryCuts(opened.cuts, [next]) };
    expect((await savePlotrDocument(edited)).savedToDevice).toBe(true);
    clearPlotrMemoryStoreForTest();
    sessionStorage.clear();
    const reopened = await loadPlotrDocument(projectId);
    expect(reopened.rawScript).toBe(updatedScript);
    expect(reopened.cuts[0]).toMatchObject({ id: "legacy-cut", scriptNumber: 27,
      scriptSource: next.scriptSource, parsedCamera: next.parsedCamera, actionSummary: "새 지문",
      dialogues: manualDialogues, cameraShot: "직접 정한 카메라" });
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

function delayedReplacementCommit() {
  let resolve: (value: boolean) => void = () => { throw new Error("교체 commit Promise가 준비되지 않았어요."); };
  const promise = new Promise<boolean>((accept) => { resolve = accept; }); return { promise, resolve };
}

describe("원고 교체의 비동기 commit 연결", () => {
  it("내용이 같은 교체는 마지막 백업을 유지하고 실제 저장 경로로 복원한다", async () => {
    const original = { ...createEmptyPlotrDocument("p"), rawScript: "교체 전 원고" };
    await savePlotrDocument(original);
    const hook = renderHook(() => {
      const story = useStoryDocument("p");
      return { story, replacement: useStoryDocumentReplacement(story.read, story.commit, "p") };
    });
    await waitFor(() => expect(hook.result.current.story.saveState).toBe("saved"));
    await act(async () => {
      expect(await hook.result.current.replacement.replace((doc) => ({ ...doc, rawScript: "교체한 원고" }))).toBe(true);
    });
    await waitFor(() => expect(hook.result.current.story.saveState).toBe("saved"));
    const writes = storage.writes.length;
    await act(async () => {
      expect(await hook.result.current.replacement.replace((doc) => ({ ...doc, updatedAtIso: "2026-12-10T00:00:00Z" }))).toBe(false);
    });
    expect(storage.writes).toHaveLength(writes);
    expect((await readStoryDocumentBackup("p"))?.rawScript).toBe(original.rawScript);
    await act(async () => { await hook.result.current.replacement.restore(); });
    await waitFor(() => expect(hook.result.current.story.saveState).toBe("saved"));
    expect((await loadPlotrDocument("p")).rawScript).toBe(original.rawScript);
    expect((await readStoryDocumentBackup("p"))?.rawScript).toBe("교체한 원고");
    hook.unmount();
  });

  it("같은 화면에서 A→B→A로 이동하면 보류 중이던 첫 A의 교체를 저장하지 않는다", async () => {
    const original = { ...createEmptyPlotrDocument("a"), rawScript: "첫 A의 원고" };
    await savePlotrDocument(original);
    const hook = renderHook(({ projectId }) => {
      const story = useStoryDocument(projectId);
      return { story, replacement: useStoryDocumentReplacement(story.read, story.commit, projectId) };
    }, { initialProps: { projectId: "a" } });
    await waitFor(() => expect(hook.result.current.story.saveState).toBe("saved"));
    let release = () => {};
    storage.hold = new Promise<void>((resolve) => { release = resolve; });
    let pending = Promise.resolve(false);
    act(() => { pending = hook.result.current.replacement.replace((doc) => ({ ...doc, rawScript: "이전 A의 늦은 교체" })); });
    expect(hook.result.current.replacement.busy).toBe(true);
    hook.rerender({ projectId: "b" });
    await waitFor(() => expect(hook.result.current.story.document.projectId).toBe("b"));
    hook.rerender({ projectId: "a" });
    await waitFor(() => {
      expect(hook.result.current.story.document.projectId).toBe("a");
      expect(hook.result.current.story.saveState).toBe("saved");
    });
    await act(async () => { release(); expect(await pending).toBe(false); });
    expect((await loadPlotrDocument("a")).rawScript).toBe(original.rawScript);
    hook.unmount();
  });

  it("백업 뒤 commit Promise가 false이면 성공으로 끝내지 않고 대기 중 중복 교체도 막는다", async () => {
    const original = { ...createEmptyPlotrDocument("p"), title: "기존 원고" }; let current = original;
    const gate = delayedReplacementCommit();
    const commit = vi.fn<Parameters<typeof useStoryDocumentReplacement>[1]>(async (update, guard) => {
      const accepted = await gate.promise; if (!accepted || guard?.() === false) return false; current = update(current); return true;
    });
    const hook = renderHook(() => useStoryDocumentReplacement(() => current, commit));
    let pending = Promise.resolve(false); act(() => { pending = hook.result.current.replace((doc) => ({ ...doc, title: "교체 원고" })); });
    await waitFor(() => expect(commit).toHaveBeenCalledOnce()); expect(hook.result.current.busy).toBe(true); expect(current).toBe(original);
    await act(async () => { expect(await hook.result.current.replace((doc) => ({ ...doc, title: "중복 요청" }))).toBe(false); });
    expect(commit).toHaveBeenCalledOnce();
    await act(async () => { gate.resolve(false); expect(await pending).toBe(false); });
    expect(current).toBe(original); expect(hook.result.current.busy).toBe(false);
    const backup = await readStoryDocumentBackup("p"); expect(backup && storyDocumentContentKey(backup)).toBe(storyDocumentContentKey(original));
    hook.unmount();
  });

  it.each(["edit", "project", "unmount"])("백업 후 async commit 대기 중 %s가 발생하면 전달한 guard가 교체를 막는다", async (change) => {
    const original = createEmptyPlotrDocument("p"); let current = original; const gate = delayedReplacementCommit(); const decisions: boolean[] = [];
    const commit = vi.fn<Parameters<typeof useStoryDocumentReplacement>[1]>(async (update, guard) => {
      await gate.promise; const allowed = guard?.() !== false; decisions.push(allowed); if (!allowed) return false; current = update(current); return true;
    });
    const hook = renderHook(() => useStoryDocumentReplacement(() => current, commit));
    let pending = Promise.resolve(false); act(() => { pending = hook.result.current.replace((doc) => ({ ...doc, title: "이전 요청의 교체" })); });
    await waitFor(() => expect(commit).toHaveBeenCalledOnce());
    const guard = commit.mock.calls[0]?.[1]; expect(guard).toBeTypeOf("function"); expect(guard?.()).toBe(true);
    if (change === "edit") current = { ...current, rawScript: "백업 이후의 최신 대본" };
    else if (change === "project") current = { ...current, projectId: "another-project" };
    else hook.unmount();
    const afterChange = current; expect(guard?.()).toBe(false);
    await act(async () => { gate.resolve(true); expect(await pending).toBe(false); });
    expect(decisions).toEqual([false]); expect(current).toBe(afterChange);
    if (change !== "unmount") { expect(hook.result.current.busy).toBe(false); hook.unmount(); }
  });
});


describe("원고 인계의 저장 시점 원본·권한 검사", () => {
  it("재읽기 뒤 다른 탭이 저장한 원고를 저장 잠금 안에서 확인해 덮지 않는다", async () => {
    const original = createEmptyPlotrDocument("conditional");
    await savePlotrDocument(original);
    const latest = { ...original, title: "다른 탭의 최신 원고" };
    storage.data.set(plotrStorageKey(original.projectId), JSON.stringify(latest));
    const writes = storage.writes.length;
    await expect(savePlotrDocumentIfUnchanged({ ...original, title: "오래된 인계" }, storyDocumentContentKey(original), () => true)).rejects.toThrow("변경");
    expect(storage.writes).toHaveLength(writes);
    expect((await loadPlotrDocument(original.projectId)).title).toBe(latest.title);
  });
  it("이전 쓰기를 기다리는 동안 권한이 바뀌면 인계 쓰기·캐시 갱신을 시작하지 않는다", async () => {
    const original = createEmptyPlotrDocument("conditional");
    let release: () => void = () => { throw new Error("대기 저장이 준비되지 않았어요."); };
    storage.hold = new Promise<void>((resolve) => { release = resolve; });
    const earlier = savePlotrDocument(original);
    let allowed = true;
    const pending = savePlotrDocumentIfUnchanged({ ...original, title: "취소된 인계" }, storyDocumentContentKey(original), () => allowed);
    const rejected = expect(pending).rejects.toThrow("변경");
    allowed = false; release(); await earlier; await rejected;
    expect(storage.writes).toHaveLength(1);
    expect((await loadPlotrDocument(original.projectId)).title).toBe(original.title);
  });
  it("저장 도중 새 로컬 편집이 들어오면 이전 인계 완료로 메모리·최신 저장을 바꾸지 않는다", async () => {
    const original = createEmptyPlotrDocument("conditional"); await savePlotrDocument(original);
    let release: () => void = () => { throw new Error("대기 저장이 준비되지 않았어요."); };
    storage.hold = new Promise<void>((resolve) => { release = resolve; });
    let entered = false;
    const pending = savePlotrDocumentIfUnchanged({ ...original, title: "이전 인계" }, storyDocumentContentKey(original), () => { entered = true; return true; });
    const rejected = expect(pending).rejects.toThrow("변경");
    await waitFor(() => expect(entered).toBe(true));
    const latest = savePlotrDocument({ ...original, title: "더 최신 편집" });
    release(); await rejected; await latest;
    expect((await loadPlotrDocument(original.projectId)).title).toBe("더 최신 편집");
    expect(storyDocumentIsUnsaved(original.projectId)).toBe(false);
  });
  it("저장 확인 뒤에만 실제 인계 원고와 갱신 이벤트를 공개한다", async () => {
    const original = createEmptyPlotrDocument("conditional"); await savePlotrDocument(original);
    const next = { ...original, title: "인계한 새 원고" };
    const result = await savePlotrDocumentIfUnchanged(next, storyDocumentContentKey(original), () => true);
    expect(result.savedToDevice).toBe(true);
    expect((await loadPlotrDocument(original.projectId)).title).toBe(next.title);
    expect(storyDocumentIsUnsaved(original.projectId)).toBe(false);
  });
});

describe("표시 이름을 바꾼 뒤의 기존 원고와 소재 복구", () => {
  it("기존 키의 제목·컷 ID·대사·이미지·소재 연결을 수정·저장·재시작 후에도 유지한다", async () => {
    const key = "toonstudio:plotr-atelier:v1:episode%2F1";
    const project = "episode/1";
    const base = createPlotrDocumentFromTemplate(project, "rofan");
    const first = base.cuts[0];
    const asset = base.assets[0];
    if (!first || !asset) throw new Error("검증용 컷과 소재가 필요합니다.");
    const title = "작가가 붙인 제목 · 플로터";
    const image = {
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      width: 1, height: 1, model: "fixture", prompt: "보존할 이미지", inputFingerprint: "original",
      createdAtIso: "2026-09-24T11:00:00.000Z",
    };
    const cut = { ...first, generatedImage: image, referencedAssetIds: [asset.id],
      dialogues: [{ id: "dlg-1", speaker: "유진", text: "다녀올게.", kind: "speech" }] };
    storage.data.set(key, JSON.stringify({ ...base, title, cuts: [cut, ...base.cuts.slice(1)] }));
    expect(plotrStorageKey(project)).toBe(key);
    const original = await loadPlotrDocument(project);
    expect(original.title).toBe(title);
    expect(storage.writes).toHaveLength(0);
    const edited = original.cuts.map((entry) => entry.id === first.id ? { ...entry, cameraShot: "창가에서 본 장면" } : entry);
    expect((await savePlotrDocument({ ...original, cuts: edited })).savedToDevice).toBe(true);
    sessionStorage.clear();
    clearPlotrMemoryStoreForTest();
    const reopened = await loadPlotrDocument(project);
    expect(reopened.title).toBe(title);
    expect(reopened.cuts.map(({ id }) => id)).toEqual(base.cuts.map(({ id }) => id));
    expect(reopened.cuts[0]).toMatchObject({ id: first.id, cameraShot: "창가에서 본 장면",
      dialogues: cut.dialogues, generatedImage: image, referencedAssetIds: [asset.id] });
    expect(reopened.assets[0]?.id).toBe(asset.id);
    expect((await loadPlotrDocument("episode/2")).cuts).toHaveLength(0);
  });

  it("보관함의 복구 기간은 이미지 휴지통과 같고 만료 경계 전후를 구분한다", () => {
    expect(MAX_RETENTION_MS).toBe(STORY_IMAGE_TRASH_RETENTION_MS);
    const saved = "2026-10-01T00:00:00Z";
    const boundary = Date.parse(saved) + MAX_RETENTION_MS;
    expect(isSnapshotExpired(saved, boundary - 1)).toBe(false);
    expect(isSnapshotExpired(saved, boundary + 1)).toBe(true);
  });
});
