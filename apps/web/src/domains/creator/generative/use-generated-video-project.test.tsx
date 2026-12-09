// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultGeneratedVideoEdit } from "./generated-video-edit";
import { GeneratedVideoProjectControls } from "./GeneratedVideoProjectControls";
import {
  GeneratedVideoProjectError, emptyGeneratedVideoProject, type GeneratedVideoProject, type GeneratedVideoProjectReceipt,
  type GeneratedVideoProjectScope, type LoadedGeneratedVideoProject,
} from "./generated-video-project";
import type { GeneratedVideoProjectRepository } from "./generated-video-project-storage";
import { useGeneratedVideoProject, type GeneratedVideoProjectControlsState } from "./use-generated-video-project";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
const scope: GeneratedVideoProjectScope = { ownerId: "account", projectId: "project" };
const receipt: GeneratedVideoProjectReceipt = { revision: "revision-one", savedAtIso: "2026-12-09T00:00:00.000Z" };
function project(caption = "처음 편집"): GeneratedVideoProject {
  return { ...emptyGeneratedVideoProject(), clips: [{ id: "clip", name: "source.webm", caption, blob: new Blob(["original"], { type: "video/webm" }), source: { durationSec: 4, width: 320, height: 180, mimeType: "video/webm" }, edit: defaultGeneratedVideoEdit(4) }] };
}
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function repository() {
  return { load: vi.fn<GeneratedVideoProjectRepository["load"]>().mockResolvedValue(null), save: vi.fn<GeneratedVideoProjectRepository["save"]>().mockResolvedValue(receipt) };
}
async function flush() { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); }
async function advance(ms = 800) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
const unloadGuards: EventListenerOrEventListenerObject[] = [];
beforeEach(() => {
  vi.useFakeTimers(); const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    if (type === "beforeunload") unloadGuards.push(listener);
    add(type, listener, options);
  });
});
afterEach(async () => {
  cleanup(); await Promise.resolve(); await Promise.resolve();
  // 실패 원고의 unload 경고는 제품에서는 재방문까지 남고, 각 테스트 문서 사이에는 해제한다.
  for (const listener of unloadGuards.splice(0)) window.removeEventListener("beforeunload", listener);
  vi.useRealTimers(); vi.restoreAllMocks();
});

describe("영상 프로젝트의 자동저장·복원 경합", () => {
  it("초기 복원과 부모 반영 전에는 빈 초기값을 저장하지 않는다", async () => {
    const repo = repository(); const gate = deferred<LoadedGeneratedVideoProject | null>(); repo.load.mockReturnValue(gate.promise);
    const onRestore = vi.fn(); const empty = emptyGeneratedVideoProject(); const stored = project("저장된 편집");
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore, repository: repo }), { initialProps: { value: empty } });
    await advance(2000); expect(repo.save).not.toHaveBeenCalled(); expect(hook.result.current.status).toBe("loading");
    await act(async () => { gate.resolve({ ...receipt, value: stored }); });
    expect(onRestore).toHaveBeenCalledOnce(); expect(hook.result.current.status).toBe("loading");
    await advance(2000); expect(repo.save).not.toHaveBeenCalled();
    hook.rerender({ value: stored }); await flush();
    expect(hook.result.current.status).toBe("saved"); expect(hook.result.current.hasUnsavedChanges).toBe(false);
    await advance(2000); expect(repo.save).not.toHaveBeenCalled();
  });

  it("초기 복원 중 입력이 바뀌면 늦은 저장본을 적용하거나 자동 덮어쓰지 않는다", async () => {
    const repo = repository(); const gate = deferred<LoadedGeneratedVideoProject | null>(); repo.load.mockReturnValue(gate.promise); const onRestore = vi.fn();
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore, repository: repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    const local = project("지금 만든 편집"); hook.rerender({ value: local });
    await act(async () => { gate.resolve({ ...receipt, value: project("다른 저장본") }); });
    expect(onRestore).not.toHaveBeenCalled(); expect(hook.result.current.status).toBe("restore-available");
    await advance(2000); expect(repo.save).not.toHaveBeenCalled();
    await act(async () => { expect(await hook.result.current.save()).toBe(true); });
    expect(repo.save).toHaveBeenCalledWith(scope, local, expect.objectContaining({ expectedRevision: receipt.revision }));
    expect(hook.result.current.status).toBe("saved");
  });

  it("저장 중 새 편집은 이전 영수증으로 저장 완료가 되지 않고 다음 저장에 포함된다", async () => {
    const repo = repository(); const firstSave = deferred<GeneratedVideoProjectReceipt>(); repo.save.mockReturnValueOnce(firstSave.promise);
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); const first = project(); hook.rerender({ value: first }); await advance();
    expect(hook.result.current.status).toBe("saving"); expect(repo.save).toHaveBeenCalledTimes(1);
    const second = { ...first, includeAudio: true }; hook.rerender({ value: second });
    await act(async () => { firstSave.resolve(receipt); });
    expect(hook.result.current.status).toBe("dirty"); expect(hook.result.current.hasUnsavedChanges).toBe(true);
    await advance(); expect(repo.save).toHaveBeenCalledTimes(2);
    expect(repo.save).toHaveBeenLastCalledWith(scope, second, expect.objectContaining({ expectedRevision: receipt.revision }));
    expect(hook.result.current.status).toBe("saved");
  });

  it("출력 비율만 바뀐 빈 프로젝트를 저장하고 저장 중 바뀐 해상도는 다음 revision에 반영한다", async () => {
    const repo = repository(); const gate = deferred<GeneratedVideoProjectReceipt>(); repo.save.mockReturnValueOnce(gate.promise);
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush();
    const portrait: GeneratedVideoProject = { ...emptyGeneratedVideoProject(), outputSettings: { mode: "preset", aspectRatio: "9:16", resolution: "720p" } };
    hook.rerender({ value: portrait }); await advance(); expect(repo.save).toHaveBeenCalledTimes(1);
    const changed: GeneratedVideoProject = { ...portrait, outputSettings: { mode: "preset", aspectRatio: "9:16", resolution: "1080p" } };
    hook.rerender({ value: changed }); await act(async () => { gate.resolve(receipt); });
    expect(hook.result.current.hasUnsavedChanges).toBe(true); expect(hook.result.current.status).toBe("dirty");
    await advance(); expect(repo.save).toHaveBeenCalledTimes(2);
    expect(repo.save).toHaveBeenLastCalledWith(scope, changed, expect.objectContaining({ expectedRevision: receipt.revision }));
    expect(hook.result.current.hasUnsavedChanges).toBe(false);
  });

  it("계정·프로젝트가 바뀌면 이전 읽기를 취소하고 늦은 결과를 새 편집에 적용하지 않는다", async () => {
    const repo = repository(); const old = deferred<LoadedGeneratedVideoProject | null>(); const next = deferred<LoadedGeneratedVideoProject | null>();
    repo.load.mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise); const onRestore = vi.fn();
    const hook = renderHook(({ selected, value }) => useGeneratedVideoProject({ scope: selected, value, onRestore, repository: repo }), { initialProps: { selected: scope, value: emptyGeneratedVideoProject() } });
    const oldSignal = repo.load.mock.calls[0]?.[1]; const newScope = { ownerId: "other-account", projectId: scope.projectId };
    hook.rerender({ selected: newScope, value: emptyGeneratedVideoProject() });
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => { old.resolve({ ...receipt, value: project("이전 계정") }); });
    expect(onRestore).not.toHaveBeenCalled(); expect(hook.result.current.status).toBe("loading");
    const restored = project("현재 계정"); await act(async () => { next.resolve({ ...receipt, value: restored }); });
    expect(onRestore).toHaveBeenCalledWith(restored); expect(onRestore).toHaveBeenCalledTimes(1);
    hook.rerender({ selected: newScope, value: restored }); await flush(); expect(hook.result.current.status).toBe("saved");
  });

  it("이전 프로젝트의 늦은 저장 영수증이 새 프로젝트를 저장 완료로 표시하지 않는다", async () => {
    const repo = repository(); const gate = deferred<GeneratedVideoProjectReceipt>(); repo.save.mockReturnValueOnce(gate.promise);
    const hook = renderHook(({ selected, value }) => useGeneratedVideoProject({ scope: selected, value, onRestore: vi.fn(), repository: repo }), { initialProps: { selected: scope, value: emptyGeneratedVideoProject() } });
    await flush(); hook.rerender({ selected: scope, value: project() }); await advance();
    const newScope = { ...scope, projectId: "next" }; hook.rerender({ selected: newScope, value: emptyGeneratedVideoProject() }); await flush();
    expect(repo.save.mock.calls[0]?.[2].signal?.aborted).toBe(false);
    await act(async () => { gate.resolve(receipt); });
    expect(hook.result.current.status).toBe("ready"); expect(hook.result.current.savedAtIso).toBeNull(); expect(hook.result.current.hasSavedProject).toBe(false);
  });

  it("손상된 저장본을 빈 상태로 덮지 않고 명시 재시도 후에만 저장을 허용한다", async () => {
    const repo = repository(); repo.load.mockRejectedValueOnce(new Error("손상된 저장본"));
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); expect(hook.result.current.status).toBe("error"); expect(hook.result.current.canSave).toBe(false);
    hook.rerender({ value: project() }); await advance(3000); expect(repo.save).not.toHaveBeenCalled();
    await act(async () => { expect(await hook.result.current.save()).toBe(false); expect(await hook.result.current.retry()).toBe(true); });
    await advance(); expect(repo.load).toHaveBeenCalledTimes(2); expect(repo.save).toHaveBeenCalledOnce(); expect(hook.result.current.status).toBe("saved");
  });

  it("저장 실패는 자동 반복하지 않고 명시 재시도 때 최신 입력을 저장한다", async () => {
    const repo = repository(); repo.save.mockRejectedValueOnce(new Error("저장 공간 부족"));
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); const first = project(); hook.rerender({ value: first }); await advance();
    expect(hook.result.current.status).toBe("error"); expect(hook.result.current.error).toBe("저장 공간 부족");
    const latest = { ...first, includeSourceAudio: true }; hook.rerender({ value: latest }); await advance(4000); expect(repo.save).toHaveBeenCalledOnce();
    await act(async () => { expect(await hook.result.current.retry()).toBe(true); });
    expect(repo.save).toHaveBeenLastCalledWith(scope, latest, expect.objectContaining({ expectedRevision: null })); expect(hook.result.current.status).toBe("saved");
  });

  it("다른 탭 충돌 뒤에는 권위를 다시 읽고 로컬 편집의 명시적 선택을 기다린다", async () => {
    const repo = repository(); repo.save.mockRejectedValueOnce(new GeneratedVideoProjectError("conflict", "다른 탭 변경")); const onRestore = vi.fn();
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore, repository: repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); hook.rerender({ value: project() }); await advance(); expect(hook.result.current.canSave).toBe(false);
    repo.load.mockResolvedValueOnce({ ...receipt, value: project("다른 탭") });
    await act(async () => { await hook.result.current.retry(); });
    expect(hook.result.current.status).toBe("restore-available"); expect(onRestore).not.toHaveBeenCalled();
    await advance(3000); expect(repo.save).toHaveBeenCalledOnce();
  });

  it("명시 복원 도중 바뀐 현재 편집도 보존하고 종료 후 늦은 응답은 적용하지 않는다", async () => {
    const repo = repository(); const onRestore = vi.fn(); const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore, repository: repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); const first = project(); hook.rerender({ value: first }); await advance();
    const gate = deferred<LoadedGeneratedVideoProject | null>(); repo.load.mockReturnValueOnce(gate.promise);
    let restoring: Promise<boolean> = Promise.resolve(false); act(() => { restoring = hook.result.current.restore(); });
    hook.rerender({ value: { ...first, includeAudio: true } });
    await act(async () => { gate.resolve({ ...receipt, value: project("저장본") }); await restoring; });
    expect(onRestore).not.toHaveBeenCalled(); expect(hook.result.current.status).toBe("restore-available");
    const later = deferred<LoadedGeneratedVideoProject | null>(); repo.load.mockReturnValueOnce(later.promise);
    act(() => { restoring = hook.result.current.restore(); }); hook.unmount();
    await act(async () => { later.resolve({ ...receipt, value: project("늦은 저장본") }); await restoring; }); expect(onRestore).not.toHaveBeenCalled();
  });

  it("미저장 때만 탭 종료를 경고하고 disabled 상태에서는 자동저장하지 않는다", async () => {
    const repo = repository(); const hook = renderHook(({ value, disabled }) => useGeneratedVideoProject({ scope, value, disabled, onRestore: vi.fn(), repository: repo }), { initialProps: { value: emptyGeneratedVideoProject(), disabled: false } });
    await flush(); const value = project(); hook.rerender({ value, disabled: true }); await advance(2000); expect(repo.save).not.toHaveBeenCalled();
    const dirty = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(dirty); expect(dirty.defaultPrevented).toBe(true);
    hook.rerender({ value, disabled: false }); await advance();
    const saved = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(saved); expect(saved.defaultPrevented).toBe(false);
  });
});

it("저장 UI는 실제 상태·오류·재시도와 44px 버튼을 제공한다", () => {
  const state: GeneratedVideoProjectControlsState = { status: "error", error: "원본 파일 누락", savedAtIso: receipt.savedAtIso, hasSavedProject: true, hasUnsavedChanges: true, canSave: false, canEdit: true, canRestore: true, cleanupPending: false,
    save: vi.fn(async () => false), flush: vi.fn(async () => false), restore: vi.fn(async () => true), retry: vi.fn(async () => true) };
  const view = render(<GeneratedVideoProjectControls project={state} />);
  expect(screen.getByRole("alert").textContent).toBe("원본 파일 누락"); expect(screen.getByRole("button", { name: "현재 편집 지금 저장" }).hasAttribute("disabled")).toBe(true);
  const retry = screen.getByRole("button", { name: "저장·복원 다시 시도" }); expect(retry.className).toContain("min-h-11"); fireEvent.click(retry); expect(state.retry).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "마지막 저장본으로 복원" })); expect(state.restore).toHaveBeenCalledOnce();
  view.rerender(<GeneratedVideoProjectControls project={{ ...state, status: "loading", error: null, canRestore: false }} />);
  expect(screen.queryByRole("alert")).toBeNull(); expect(screen.queryByRole("button", { name: "저장·복원 다시 시도" })).toBeNull();
});

function durableRepository() {
  const repo = repository(); const records = new Map<string, LoadedGeneratedVideoProject>(); let revision = 0;
  const key = (selected: GeneratedVideoProjectScope) => JSON.stringify([selected.ownerId, selected.projectId]);
  repo.load.mockImplementation(async (selected) => records.get(key(selected)) ?? null);
  const commit: GeneratedVideoProjectRepository["save"] = async (selected, value, options) => {
    if ((records.get(key(selected))?.revision ?? null) !== options.expectedRevision) throw new GeneratedVideoProjectError("conflict", "다른 탭 저장");
    const saved = { revision: `verified-${++revision}`, savedAtIso: `2026-12-09T00:00:${String(revision).padStart(2, "0")}.000Z`, value };
    records.set(key(selected), saved); return saved;
  };
  repo.save.mockImplementation(commit); return { repo, records, key, commit };
}

describe("SPA 이동 뒤의 마지막 편집 flush", () => {
  it.each(["DOMException", "다른 realm의 Error"])("%s의 저장 실패 원인을 그대로 표시한다", async (kind) => {
    const h = durableRepository(); const detail = "OPFS quota 원문 원인";
    const cause: unknown = kind === "DOMException" ? new DOMException(detail, "QuotaExceededError") : runInNewContext('new Error("OPFS quota 원문 원인")');
    if (kind !== "DOMException") expect(cause instanceof Error).toBe(false);
    h.repo.save.mockRejectedValueOnce(cause);
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); hook.rerender({ value: project() }); await advance();
    expect(hook.result.current.status).toBe("error"); expect(hook.result.current.error).toBe(detail); expect(h.records.size).toBe(0);
  });

  it("debounce 전 unmount도 실제 영수증까지 이어가고 같은 scope의 재진입 읽기는 이를 기다린다", async () => {
    const h = durableRepository(); const gate = deferred<void>();
    h.repo.save.mockImplementationOnce(async (...args) => { await gate.promise; return h.commit(...args); });
    const first = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); const latest = project("페이지를 떠나기 직전 편집"); first.rerender({ value: latest }); first.unmount();
    const onRestore = vi.fn(); const next = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore, repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); expect(h.repo.save).toHaveBeenCalledOnce(); expect(h.repo.load).toHaveBeenCalledOnce(); expect(next.result.current.canEdit).toBe(false);
    const pending = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(pending); expect(pending.defaultPrevented).toBe(true);
    await act(async () => { gate.resolve(); });
    expect(h.repo.load).toHaveBeenCalledTimes(2); expect(onRestore).toHaveBeenCalledWith(latest);
    next.rerender({ value: latest }); await flush(); expect(next.result.current.status).toBe("saved");
    expect(h.records.get(h.key(scope))?.value).toEqual(latest);
    const verified = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(verified); expect(verified.defaultPrevented).toBe(false);
  });

  it("명시 flush는 진행 중인 이전 저장과 그 뒤의 최신 편집 저장까지 모두 기다린다", async () => {
    const h = durableRepository(); const firstGate = deferred<void>(); const lastGate = deferred<void>();
    h.repo.save.mockImplementationOnce(async (...args) => { await firstGate.promise; return h.commit(...args); });
    h.repo.save.mockImplementationOnce(async (...args) => { await lastGate.promise; return h.commit(...args); });
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); const first = project(); hook.rerender({ value: first }); await advance();
    const latest = { ...first, includeSourceAudio: true, sourceAudioVolumes: { clip: 0 } }; hook.rerender({ value: latest });
    let complete = false; let flushing = Promise.resolve(false);
    act(() => { flushing = hook.result.current.flush().then((result) => { complete = true; return result; }); });
    expect(hook.result.current.canEdit).toBe(false);
    await act(async () => { firstGate.resolve(); });
    expect(h.repo.save).toHaveBeenCalledTimes(2); expect(complete).toBe(false); expect(hook.result.current.status).toBe("saving");
    await act(async () => { lastGate.resolve(); expect(await flushing).toBe(true); });
    expect(h.records.get(h.key(scope))?.value).toEqual(latest); expect(hook.result.current.status).toBe("saved"); expect(hook.result.current.canEdit).toBe(true);
  });

  it("저장 중 추가 편집 뒤 unmount하면 늦은 이전 영수증에 멈추지 않고 마지막 값까지 저장한다", async () => {
    const h = durableRepository(); const gate = deferred<void>(); h.repo.save.mockImplementationOnce(async (...args) => { await gate.promise; return h.commit(...args); });
    const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: vi.fn(), repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); const first = project(); hook.rerender({ value: first }); await advance();
    const latest = { ...first, captions: [{ id: "end", text: "마지막 자막", startSec: 2, endSec: 3 }] }; hook.rerender({ value: latest }); hook.unmount();
    await act(async () => { gate.resolve(); });
    expect(h.repo.save).toHaveBeenCalledTimes(2); expect(h.records.get(h.key(scope))?.value).toEqual(latest);
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); expect(event.defaultPrevented).toBe(false);
  });

  it("A에서 B로 이동한 뒤 늦은 flush는 A에만 쓰고 B 원고와 저장 표시를 바꾸지 않는다", async () => {
    const h = durableRepository(); const gate = deferred<void>(); const secondScope = { ...scope, projectId: "B" };
    h.repo.save.mockImplementationOnce(async (...args) => { await gate.promise; return h.commit(...args); });
    const hook = renderHook(({ selected, value }) => useGeneratedVideoProject({ scope: selected, value, onRestore: vi.fn(), repository: h.repo }), { initialProps: { selected: scope, value: emptyGeneratedVideoProject() } });
    await flush(); const a = project("A 마지막 편집"); hook.rerender({ selected: scope, value: a }); hook.rerender({ selected: secondScope, value: emptyGeneratedVideoProject() }); await flush();
    const b = project("B 새 편집"); hook.rerender({ selected: secondScope, value: b }); await advance();
    const bReceipt = hook.result.current.savedAtIso; expect(h.records.get(h.key(secondScope))?.value).toEqual(b);
    await act(async () => { gate.resolve(); });
    expect(h.records.get(h.key(scope))?.value).toEqual(a); expect(h.records.get(h.key(secondScope))?.value).toEqual(b);
    expect(hook.result.current.savedAtIso).toBe(bReceipt); expect(hook.result.current.status).toBe("saved");
    expect(h.repo.save.mock.calls.map(([selected, value]) => [selected.projectId, value.clips[0]?.caption])).toEqual([[scope.projectId, "A 마지막 편집"], ["B", "B 새 편집"]]);
  });

  it("이동 후 저장 실패는 디스크를 보존하고 재방문 시 미저장 원고·원인·명시 재시도를 제공한다", async () => {
    const h = durableRepository(); const stored = project("이전 디스크 원고"); h.records.set(h.key(scope), { ...receipt, value: stored });
    const firstRestore = vi.fn(); const hook = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: firstRestore, repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); hook.rerender({ value: stored }); await flush();
    h.repo.save.mockRejectedValueOnce(new DOMException("OPFS quota full", "QuotaExceededError"));
    const latest = { ...stored, includeAudio: true }; hook.rerender({ value: latest }); hook.unmount(); await flush();
    expect(h.records.get(h.key(scope))?.value).toEqual(stored);
    const onRestore = vi.fn(); const next = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore, repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); expect(onRestore).toHaveBeenCalledWith(latest); next.rerender({ value: latest }); await flush();
    expect(next.result.current.status).toBe("error"); expect(next.result.current.error).toContain("OPFS quota full"); expect(next.result.current.error).toContain("아직 기기에 저장되지");
    expect(next.result.current.hasUnsavedChanges).toBe(true); expect(next.result.current.canEdit).toBe(true); await advance(3000); expect(h.repo.save).toHaveBeenCalledOnce();
    await act(async () => { expect(await next.result.current.retry()).toBe(true); });
    expect(h.records.get(h.key(scope))?.value).toEqual(latest); expect(next.result.current.status).toBe("saved"); expect(next.result.current.hasUnsavedChanges).toBe(false);
  });

  it("복구 보관함 한도에서는 실패 원고를 버리지 않고 새 scope 입력만 막는다", async () => {
    const h = durableRepository(); h.repo.save.mockRejectedValue(new Error("저장 공간 부족"));
    const a = project("보존 A"); const b = project("보존 B"); const secondScope = { ...scope, projectId: "B" };
    for (const [selected, value] of [[scope, a], [secondScope, b]] as const) {
      const hook = renderHook(({ value: current }) => useGeneratedVideoProject({ scope: selected, value: current, onRestore: vi.fn(), repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
      await flush(); hook.rerender({ value }); hook.unmount(); await flush();
    }
    const onRestore = vi.fn(); const thirdScope = { ...scope, projectId: "C" }; const existing = project("C 현재 원고");
    const third = renderHook(() => useGeneratedVideoProject({ scope: thirdScope, value: existing, onRestore, repository: h.repo })); await flush();
    expect(third.result.current.status).toBe("error"); expect(third.result.current.canEdit).toBe(false); expect(third.result.current.canSave).toBe(false); expect(onRestore).not.toHaveBeenCalled();
    expect(h.repo.save).toHaveBeenCalledTimes(2); third.unmount();
    const recover = vi.fn(); const restored = renderHook(({ value }) => useGeneratedVideoProject({ scope, value, onRestore: recover, repository: h.repo }), { initialProps: { value: emptyGeneratedVideoProject() } });
    await flush(); expect(recover).toHaveBeenCalledWith(a); restored.rerender({ value: a }); await flush();
    h.repo.save.mockImplementation(h.commit); await act(async () => { expect(await restored.result.current.retry()).toBe(true); }); restored.unmount();
    const allowed = renderHook(() => useGeneratedVideoProject({ scope: thirdScope, value: emptyGeneratedVideoProject(), onRestore: vi.fn(), repository: h.repo })); await flush();
    expect(allowed.result.current.status).toBe("ready"); expect(allowed.result.current.canEdit).toBe(true); allowed.unmount();
    const secondRestore = vi.fn(); renderHook(() => useGeneratedVideoProject({ scope: secondScope, value: emptyGeneratedVideoProject(), onRestore: secondRestore, repository: h.repo })); await flush();
    expect(secondRestore).toHaveBeenCalledWith(b);
  });

  it("저장된 빈 프로젝트도 부모 반영을 확인하고 loading에 갇히지 않는다", async () => {
    const h = durableRepository(); const value = emptyGeneratedVideoProject(); h.records.set(h.key(scope), { ...receipt, value });
    const onRestore = vi.fn(); const hook = renderHook(() => useGeneratedVideoProject({ scope, value, onRestore, repository: h.repo })); await flush();
    expect(onRestore).toHaveBeenCalledWith(value); expect(hook.result.current.status).toBe("saved"); expect(h.repo.save).not.toHaveBeenCalled();
  });
});
