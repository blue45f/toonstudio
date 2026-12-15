// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDrawingStyleLibrary } from "../../ai/studio-drawing-style-library";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import { storyStyleAnalysisFingerprint, type StoryStyleAnalyzer } from "./story-style-analysis";
import type { StoryStyleAnalysisReceipt, StoryStyleDocumentChange } from "./story-style-recipe";
import { useStoryStyleRecipe } from "./use-story-style-recipe";
import { useStoryStyleAuth } from "./use-story-style-auth";

const owner = vi.hoisted(() => ({ actorId: "owner-a" as string | null, revision: 7, authRevision: 11 }));
vi.mock("@/domains/auth/public/session/auth-session-state", async (original) => ({ ...await original<typeof import("@/domains/auth/public/session/auth-session-state")>(), getAuthUserId: () => owner.actorId, getAuthSessionRevision: () => owner.authRevision }));
vi.mock("@/shared/ai/user-ai-store", async (original) => {
  const actual = await original<typeof import("@/shared/ai/user-ai-store")>();
  return { ...actual, getUserAiSnapshot: () => ({ ...actual.getUserAiSnapshot(), revision: owner.revision }) };
});
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const recipe: StoryStyleAnalysisReceipt["recipe"] = { name: "분석한 화풍", line: "얇은 잉크선", figure: "긴 비례", color: "청록 셀 채색", texture: "종이 입자", background: "깊은 실내",
  visualProfile: { lineWeight: 2, proportionStyle: "webtoon", coloringTone: "cel", textureGrain: 10, backgroundAtmosphere: "차분함" } };
const receipt = (request: Parameters<StoryStyleAnalyzer["analyze"]>[0]): StoryStyleAnalysisReceipt => ({ recipe, limitations: [], provider: "fixture.invalid", model: "mock-vision", analyzedAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: storyStyleAnalysisFingerprint(request) });
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("비동기 fixture가 준비되지 않았어요."); };
  const promise = new Promise<T>((accept) => { resolve = accept; }); return { promise, resolve };
}
function libraryFixture() {
  const stores = new Map<string | null, ReturnType<typeof createDrawingStyleLibrary>>();
  const rows = new Map<string | null, Map<string, string>>(); let failSave = false;
  const library = async (actorId: string | null) => {
    const existing = stores.get(actorId); if (existing) return existing;
    const data = new Map<string, string>(); rows.set(actorId, data);
    const result = createDrawingStyleLibrary({ get: async (key) => data.get(key) ?? null,
      set: async (key, value) => { if (failSave) throw new Error("disk full fixture"); data.set(key, value); }, delete: async (key) => { data.delete(key); },
    }, `style-hook-fixture-${crypto.randomUUID()}`);
    stores.set(actorId, result); return result;
  };
  return { library, rows, setFailure: (value: boolean) => { failSave = value; } };
}
function fixture(bank = libraryFixture()) {
  const base = createPlotrDocumentFromTemplate("first-project", "rofan");
  const original: PlotrDocumentState = { ...base, artStyle: { ...base.artStyle, referenceImages: [png] } }; let current = original;
  const analyze = vi.fn<StoryStyleAnalyzer["analyze"]>(async (request) => receipt(request)); const analyzer = { analyze };
  const onChange = vi.fn<StoryStyleDocumentChange>(async (next, guard) => { if (guard?.() === false) return false; current = next; return true; });
  let props = { document: original, actorId: owner.actorId, authRevision: owner.authRevision, revision: owner.revision, disabled: false };
  const hook = renderHook((input) => useStoryStyleRecipe({ ...input, onChange, analyzer, library: bank.library, readCurrent: () => current, language: "ko" }), { initialProps: props });
  const render = (patch: Partial<typeof props> = {}) => { props = { ...props, ...patch }; hook.rerender(props); };
  return { ...hook, original, bank, analyze, onChange, read: () => current, write: (document: PlotrDocumentState) => { current = document; }, render,
    sync: () => render({ document: current, actorId: owner.actorId, authRevision: owner.authRevision, revision: owner.revision }) };
}
afterEach(cleanup);
beforeEach(() => { owner.actorId = "owner-a"; owner.revision = 7; owner.authRevision = 11; });

describe("화풍 분석의 명시적 적용·저장 경계", () => {
  it("인증 구독은 같은 계정 재로그인과 한 렌더 사이 A→B→A도 새 세대로 알린다", () => {
    const auth = renderHook(() => useStoryStyleAuth()); expect(auth.result.current).toEqual({ actorId: "owner-a", authRevision: 11 });
    act(() => { owner.authRevision++; for (const listener of authListeners) listener(null); });
    expect(auth.result.current).toEqual({ actorId: "owner-a", authRevision: 12 });
    act(() => { owner.actorId = "owner-b"; owner.authRevision++; for (const listener of authListeners) listener(null); owner.actorId = "owner-a"; owner.authRevision++; for (const listener of authListeners) listener(null); });
    expect(auth.result.current).toEqual({ actorId: "owner-a", authRevision: 14 });
  });

  it("분석 완료는 미리보기만 만들고 명시 적용에서 최신 제목·컷·원본을 보존한다", async () => {
    const f = fixture(); await act(() => f.result.current.analyze("route-fixture", true));
    expect(f.result.current.preview?.recipe).toEqual(recipe); expect(f.onChange).not.toHaveBeenCalled(); expect(f.read()).toBe(f.original);
    const first = f.read().cuts[0]; if (!first) throw new Error("컷 fixture가 필요해요.");
    const image = { dataUrl: png, width: 1, height: 1, model: "original", prompt: "original", inputFingerprint: "original", createdAtIso: "2026-12-09T00:00:00.000Z" };
    f.write({ ...f.read(), title: "props보다 최신 제목", cuts: [{ ...first, actionSummary: "새 컷 지시", generatedImage: image }] });
    await act(() => f.result.current.apply()); act(() => f.sync());
    expect(f.onChange).toHaveBeenCalledOnce(); expect(f.read().artStyle.traitRecipe).toEqual(recipe);
    expect(f.read().title).toBe("props보다 최신 제목"); expect(f.read().cuts[0]?.actionSummary).toBe("새 컷 지시"); expect(f.read().cuts[0]?.generatedImage).toBe(image);
    expect(f.read().artStyle.referenceImages).toEqual([png]); expect(f.result.current.message?.error).toBe(false);
  });

  it("비동기 적용이 false이면 원고를 유지하고 분석 미리보기로 다시 시도할 수 있다", async () => {
    const f = fixture(); await act(() => f.result.current.analyze("route-fixture", true)); const gate = deferred<boolean>();
    f.onChange.mockImplementationOnce(() => gate.promise); let running = Promise.resolve(); act(() => { running = f.result.current.apply(); });
    await waitFor(() => expect(f.onChange).toHaveBeenCalledOnce()); expect(f.result.current.busy).toBe("apply"); expect(f.read()).toBe(f.original);
    await act(async () => { gate.resolve(false); await running; });
    expect(f.read()).toBe(f.original); expect(f.result.current.preview?.recipe).toEqual(recipe); expect(f.result.current.message?.error).toBe(true); expect(f.result.current.busy).toBeNull();
    await act(() => f.result.current.apply()); act(() => f.sync()); expect(f.read().artStyle.traitRecipe).toEqual(recipe); expect(f.analyze).toHaveBeenCalledOnce();
  });

  it.each(["cancel", "project", "actor", "revision", "same-account-relogin", "account-roundtrip", "read-only", "unmount"])("적용 await 중 %s 변경이면 guard가 늦은 원고 변경을 거절한다", async (change) => {
    const f = fixture(); await act(() => f.result.current.analyze("route-fixture", true)); const gate = deferred<void>(); const accepted: boolean[] = [];
    f.onChange.mockImplementationOnce(async (next, guard) => { await gate.promise; const allowed = guard?.() !== false; accepted.push(allowed); if (!allowed) return false; f.write(next); return true; });
    let running = Promise.resolve(); act(() => { running = f.result.current.apply(); }); await waitFor(() => expect(f.onChange).toHaveBeenCalledOnce());
    act(() => {
      if (change === "cancel") f.result.current.cancel();
      else if (change === "project") { f.write({ ...f.read(), projectId: "other-project" }); f.sync(); }
      else if (change === "actor") { owner.actorId = "owner-b"; f.sync(); }
      else if (change === "revision") { owner.revision++; f.sync(); }
      else if (change === "same-account-relogin") { owner.authRevision++; f.sync(); }
      else if (change === "account-roundtrip") { owner.actorId = "owner-b"; owner.authRevision++; owner.actorId = "owner-a"; owner.authRevision++; f.sync(); }
      else if (change === "read-only") f.render({ disabled: true });
      else f.unmount();
    });
    const protectedDocument = f.read(); await act(async () => { gate.resolve(undefined); await running; });
    expect(accepted).toEqual([false]); expect(f.read()).toBe(protectedDocument); expect(f.read().artStyle.traitRecipe).toBeUndefined();
    if (change !== "unmount") expect(f.result.current.busy).toBeNull();
  });

  it("적용 대기 중 다른 컷을 수정해도 이전 전체 문서가 최신 편집을 덮지 않는다", async () => {
    const f = fixture(); await act(() => f.result.current.analyze("route-fixture", true)); const gate = deferred<void>();
    f.onChange.mockImplementationOnce(async (next, guard) => { await gate.promise; if (guard?.() === false) return false; f.write(next); return true; });
    let running = Promise.resolve(); act(() => { running = f.result.current.apply(); }); await waitFor(() => expect(f.onChange).toHaveBeenCalledOnce());
    f.write({ ...f.read(), title: "보관 중 작성한 제목" }); const latest = f.read();
    await act(async () => { gate.resolve(undefined); await running; });
    expect(f.read()).toBe(latest); expect(f.read().artStyle.traitRecipe).toBeUndefined(); expect(f.result.current.preview?.recipe).toEqual(recipe); expect(f.result.current.message?.error).toBe(true);
  });

  it("빠른 이중 분석 클릭은 한 번만 요청하며 취소 뒤 늦은 완료는 미리보기로 채택하지 않는다", async () => {
    const f = fixture(); const gate = deferred<StoryStyleAnalysisReceipt>(); f.analyze.mockImplementationOnce(() => gate.promise);
    let running = Promise.resolve(); act(() => { running = f.result.current.analyze("route-fixture", true); void f.result.current.analyze("route-fixture", true); });
    await waitFor(() => expect(f.analyze).toHaveBeenCalledOnce()); const request = f.analyze.mock.calls[0]?.[0]; if (!request) throw new Error("분석 요청 fixture가 필요해요.");
    act(() => f.result.current.cancel()); await act(async () => { gate.resolve(receipt(request)); await running; });
    expect(f.result.current.preview).toBeNull(); expect(f.onChange).not.toHaveBeenCalled(); expect(f.result.current.busy).toBeNull();
    await act(() => f.result.current.analyze("route-fixture", true)); expect(f.result.current.preview?.recipe).toEqual(recipe);
  });

  it("원본 참조가 바뀌거나 receipt의 입력이 다르면 이전 분석 결과를 적용하지 않는다", async () => {
    const f = fixture(); const gate = deferred<StoryStyleAnalysisReceipt>(); f.analyze.mockImplementationOnce(() => gate.promise);
    let running = Promise.resolve(); act(() => { running = f.result.current.analyze("route-fixture", true); });
    const request = f.analyze.mock.calls[0]?.[0]; if (!request) throw new Error("분석 요청 fixture가 필요해요.");
    f.write({ ...f.read(), artStyle: { ...f.read().artStyle, referenceImages: [] } }); act(() => f.sync());
    await act(async () => { gate.resolve(receipt(request)); await running; }); expect(f.result.current.preview).toBeNull(); expect(f.onChange).not.toHaveBeenCalled();
    f.analyze.mockImplementationOnce(async (input) => ({ ...receipt(input), inputFingerprint: "other-input" }));
    await act(() => f.result.current.analyze("route-fixture", true)); expect(f.result.current.preview).toBeNull(); expect(f.result.current.message?.error).toBe(true);
  });

  it("보관 실패 뒤 분석을 유지하며 재시도한 trait-only recipe를 다른 프로젝트에서 명시적으로 가져온다", async () => {
    const f = fixture(); await act(() => f.result.current.analyze("route-fixture", true)); f.bank.setFailure(true);
    await act(() => f.result.current.save()); expect(f.result.current.preview?.recipe).toEqual(recipe); expect(f.result.current.message?.error).toBe(true); expect(f.onChange).not.toHaveBeenCalled();
    f.bank.setFailure(false); await act(() => f.result.current.save()); expect(f.result.current.library.entries).toHaveLength(1); expect(f.analyze).toHaveBeenCalledOnce();
    expect(f.bank.rows.get("owner-a")?.get("library")).not.toContain(png);
    const secondProject = { ...f.read(), projectId: "second-project", artStyle: { ...f.original.artStyle, referenceImages: [] } }; f.write(secondProject); act(() => f.sync());
    await waitFor(() => expect(f.result.current.library.phase).toBe("ready")); const entry = f.result.current.library.entries[0]; if (!entry) throw new Error("저장한 화풍이 필요해요.");
    act(() => f.result.current.selectSaved(entry)); expect(f.result.current.preview?.origin).toBe("library"); expect(f.result.current.preview?.receipt).toBeUndefined();
    expect(f.read()).toBe(secondProject); expect(f.onChange).not.toHaveBeenCalled();
    await act(() => f.result.current.apply()); act(() => f.sync()); expect(f.read().artStyle.referenceImages).toEqual([]); expect(f.read().artStyle.traitRecipe).toEqual(recipe);
    act(() => { owner.actorId = "owner-b"; f.sync(); }); await waitFor(() => expect(f.result.current.library.phase).toBe("ready"));
    expect(f.result.current.preview).toBeNull(); expect(f.result.current.library.entries).toEqual([]);
  });

  it.each(["relogin", "roundtrip"])("보관함 준비 대기 중 %s면 같은 계정이라도 이전 recipe를 저장하지 않는다", async (change) => {
    const bank = libraryFixture(); const acquire = vi.fn(bank.library); const f = fixture({ ...bank, library: acquire });
    await waitFor(() => expect(f.result.current.library.phase).toBe("ready")); await act(() => f.result.current.analyze("route-fixture", true));
    const store = await bank.library(owner.actorId); const gate = deferred<typeof store>(); acquire.mockImplementationOnce(() => gate.promise);
    let saving = Promise.resolve(); act(() => { saving = f.result.current.save(); }); await waitFor(() => expect(f.result.current.busy).toBe("save"));
    act(() => { if (change === "roundtrip") { owner.actorId = "owner-b"; owner.authRevision++; owner.actorId = "owner-a"; } owner.authRevision++; f.sync(); });
    await act(async () => { gate.resolve(store); await saving; });
    expect(await store.list()).toEqual([]); expect(f.result.current.preview).toBeNull(); expect(f.result.current.busy).toBeNull(); expect(f.onChange).not.toHaveBeenCalled();
  });

  it("React가 새 props를 받기 전 A→B→A가 지나가도 늦은 보관함 읽기를 채택하지 않는다", async () => {
    const bank = libraryFixture(); const oldStore = await bank.library("owner-a"); await oldStore.save(recipe);
    const gate = deferred<typeof oldStore>(); const acquire = vi.fn(bank.library); acquire.mockImplementationOnce(() => gate.promise);
    const f = fixture({ ...bank, library: acquire }); await waitFor(() => expect(acquire).toHaveBeenCalledOnce());
    owner.actorId = "owner-b"; owner.authRevision++; owner.actorId = "owner-a"; owner.authRevision++;
    await act(async () => { gate.resolve(oldStore); await Promise.resolve(); });
    expect(f.result.current.library.entries).toEqual([]); expect(f.result.current.library.phase).toBe("loading");
    act(() => f.sync()); await waitFor(() => expect(f.result.current.library.phase).toBe("ready")); expect(f.result.current.library.entries).toHaveLength(1);
  });

  it("완료한 미리보기도 같은 계정 재로그인 뒤 다시 검토하지 않고 적용할 수 없다", async () => {
    const f = fixture(); await act(() => f.result.current.analyze("route-fixture", true)); expect(f.result.current.preview).not.toBeNull();
    act(() => { owner.authRevision++; f.sync(); }); expect(f.result.current.preview).toBeNull();
    await act(() => f.result.current.apply()); await act(() => f.result.current.save()); expect(f.onChange).not.toHaveBeenCalled(); expect(f.bank.rows.get("owner-a")?.size).toBe(0);
  });

});
