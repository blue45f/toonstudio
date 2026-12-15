// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { createEmptyPlotrDocument, createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import type { StoryImageTrashEntry, StoryImageTrashListing, StoryImageTrashRecovered } from "./story-image-trash";
import type { StoryImageTrashRepository } from "./story-image-trash-storage";
import { useStoryImageTrash } from "./use-story-image-trash";
import { StoryImageTrashControls } from "./StoryImageTrashControls";

const scope = { ownerId: "owner", projectId: "project" };
const image: StoryCutImage = { dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9kAAAAASUVORK5CYII=", width: 1, height: 1, model: "actual-model", provider: "actual-provider", prompt: "원래 프롬프트", inputFingerprint: "original-input", createdAtIso: "2026-12-09T00:00:00.000Z" };
function document(): PlotrDocumentState { const value = createPlotrDocumentFromTemplate(scope.projectId, "rofan"); const cut = value.cuts[0]; if (!cut) throw new Error("컷 누락"); return { ...value, cuts: [{ ...cut, generatedImage: image }] }; }
function entry(before = document()): StoryImageTrashEntry {
  const target = before.cuts[0]; if (!target) throw new Error("컷 누락");
  return { id: "a".repeat(64), kind: "cut", targetId: target.id, slot: "generated", reason: "removed", label: "원본 컷", model: image.model, imageHash: `sha256:${"b".repeat(64)}`, snapshotHash: `sha256:${"c".repeat(64)}`, archivedAtIso: "2026-12-09T00:00:00.000Z", expiresAtIso: "2027-01-08T00:00:00.000Z" };
}
function listing(entries: readonly StoryImageTrashEntry[] = []): StoryImageTrashListing { return { entries, expiredCount: 0, cleanupPending: false }; }
function repository() {
  return { list: vi.fn<StoryImageTrashRepository["list"]>().mockResolvedValue(listing()), archiveBeforeChange: vi.fn<StoryImageTrashRepository["archiveBeforeChange"]>().mockResolvedValue(listing([entry()])), recover: vi.fn<StoryImageTrashRepository["recover"]>().mockResolvedValue({ entry: entry(), document: document(), image, raster: { dataUrl: image.dataUrl, width: 1, height: 1 } }) };
}
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
async function ready(hook: { result: { current: { loading: boolean } } }) { await waitFor(() => expect(hook.result.current.loading).toBe(false)); }
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("원고 변경 전 보관 authority", () => {
  it("이미지가 바뀌지 않는 편집은 저장소와 원고 commit을 호출하지 않는다", async () => {
    const repo = repository(); const current = document(); const commit = vi.fn(() => true);
    const hook = renderHook(() => useStoryImageTrash({ scope, readCurrent: () => current, commit, repository: repo })); await ready(hook);
    await act(async () => { expect(await hook.result.current.archiveBeforeChange(current, { ...current, title: "글 편집" })).toBe(true); });
    expect(repo.archiveBeforeChange).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  });

  it("실제 보관 완료 전에는 변경 허가가 나오지 않고 완료 뒤에도 부모가 원고를 적용한다", async () => {
    const repo = repository(); const gate = deferred<StoryImageTrashListing>(); repo.archiveBeforeChange.mockReturnValue(gate.promise);
    const current = document(); const commit = vi.fn(() => true);
    const hook = renderHook(() => useStoryImageTrash({ scope, readCurrent: () => current, commit, repository: repo })); await ready(hook);
    let work: Promise<boolean> = Promise.resolve(false); act(() => { work = hook.result.current.archiveBeforeChange(current, createEmptyPlotrDocument(scope.projectId)); });
    expect(hook.result.current.busy).toBe(true); expect(commit).not.toHaveBeenCalled();
    await act(async () => { gate.resolve(listing([entry()])); expect(await work).toBe(true); });
    expect(commit).not.toHaveBeenCalled(); expect(hook.result.current.busy).toBe(false); expect(hook.result.current.entries).toHaveLength(1);
  });

  it("보관 중 다른 편집이 들어오면 현재 원고를 우선하고 이전 변경을 적용하지 않는다", async () => {
    const repo = repository(); const gate = deferred<StoryImageTrashListing>(); repo.archiveBeforeChange.mockReturnValue(gate.promise);
    let current = document(); const before = current; const commit = vi.fn(() => true);
    const hook = renderHook(() => useStoryImageTrash({ scope, readCurrent: () => current, commit, repository: repo })); await ready(hook);
    let work: Promise<boolean> = Promise.resolve(false); act(() => { work = hook.result.current.archiveBeforeChange(before, createEmptyPlotrDocument(scope.projectId)); });
    current = { ...current, title: "보관 중 새 편집" };
    await act(async () => { gate.resolve(listing([entry()])); expect(await work).toBe(false); });
    expect(current.title).toBe("보관 중 새 편집"); expect(commit).not.toHaveBeenCalled(); expect(hook.result.current.error).toMatch(/원고가 바뀌어/u);
  });

  it("계정·프로젝트 전환은 이전 작업을 취소하고 늦은 원본·목록·성공 알림을 새 화면에 주지 않는다", async () => {
    const repo = repository(); const gate = deferred<StoryImageTrashListing>(); repo.archiveBeforeChange.mockReturnValue(gate.promise);
    let current = document(); const before = current; const commit = vi.fn(() => true);
    const hook = renderHook(({ selected }) => useStoryImageTrash({ scope: selected, readCurrent: () => current, commit, repository: repo }), { initialProps: { selected: scope } }); await ready(hook);
    let work: Promise<boolean> = Promise.resolve(false); act(() => { work = hook.result.current.archiveBeforeChange(before, createEmptyPlotrDocument(scope.projectId)); });
    const signal = repo.archiveBeforeChange.mock.calls[0]?.[3]; current = createEmptyPlotrDocument("other-project");
    hook.rerender({ selected: { ownerId: "other-owner", projectId: "other-project" } }); await ready(hook);
    expect(signal?.aborted).toBe(true);
    await act(async () => { gate.resolve(listing([entry()])); expect(await work).toBe(false); });
    expect(hook.result.current.entries).toEqual([]); expect(hook.result.current.notice).toBeNull(); expect(commit).not.toHaveBeenCalled();
  });

  it("quota 원문을 표시하고 원고를 유지하며 같은 삭제를 명시 재시도할 수 있다", async () => {
    const repo = repository(); repo.archiveBeforeChange.mockRejectedValueOnce(new DOMException("OPFS quota full original", "QuotaExceededError"));
    const current = document(); const commit = vi.fn(() => true); const after = createEmptyPlotrDocument(scope.projectId);
    const hook = renderHook(() => useStoryImageTrash({ scope, readCurrent: () => current, commit, repository: repo })); await ready(hook);
    await act(async () => { expect(await hook.result.current.archiveBeforeChange(current, after)).toBe(false); });
    expect(hook.result.current.error).toBe("OPFS quota full original"); expect(current.cuts[0]?.generatedImage).toEqual(image); expect(commit).not.toHaveBeenCalled();
    await act(async () => { expect(await hook.result.current.archiveBeforeChange(current, after)).toBe(true); });
    expect(hook.result.current.error).toBeNull(); expect(repo.archiveBeforeChange).toHaveBeenCalledTimes(2);
  });

  it("권한 guard가 바뀌거나 unmount되면 늦은 보관 성공도 변경을 허가하지 않는다", async () => {
    const repo = repository(); const gate = deferred<StoryImageTrashListing>(); repo.archiveBeforeChange.mockReturnValue(gate.promise);
    const current = document(); let authorized = true;
    const hook = renderHook(() => useStoryImageTrash({ scope, readCurrent: () => current, commit: () => true, repository: repo })); await ready(hook);
    let work: Promise<boolean> = Promise.resolve(false); act(() => { work = hook.result.current.archiveBeforeChange(current, createEmptyPlotrDocument(scope.projectId), () => authorized); });
    authorized = false; hook.unmount();
    expect(repo.archiveBeforeChange.mock.calls[0]?.[3]?.aborted).toBe(true);
    gate.resolve(listing([entry()])); expect(await work).toBe(false);
  });

  it("복원 조회 중 입력이 바뀌면 새 컷을 추가하지 않으며 명시 재시도는 새 항목만 추가한다", async () => {
    const repo = repository(); const gate = deferred<StoryImageTrashRecovered>(); repo.recover.mockReturnValueOnce(gate.promise);
    let current = document(); const initial = current; const commit = vi.fn((update: (value: PlotrDocumentState) => PlotrDocumentState) => { current = update(current); return true; });
    const hook = renderHook(() => useStoryImageTrash({ scope, readCurrent: () => current, commit, repository: repo })); await ready(hook);
    let work: Promise<boolean> = Promise.resolve(false); act(() => { work = hook.result.current.restore(entry().id); });
    current = { ...current, title: "더 최신 문서" };
    await act(async () => { gate.resolve({ entry: entry(initial), document: initial, image, raster: { dataUrl: image.dataUrl, width: 1, height: 1 } }); expect(await work).toBe(false); });
    expect(commit).not.toHaveBeenCalled(); const before = current;
    await act(async () => { expect(await hook.result.current.restore(entry().id)).toBe(true); });
    expect(current.title).toBe("더 최신 문서"); expect(current.cuts[0]).toEqual(before.cuts[0]); expect(current.cuts).toHaveLength(before.cuts.length + 1);
    expect(hook.result.current.notice).toMatch(/새 항목/u);
  });

  it("부모 authority가 commit을 거부하면 복원 성공을 표시하지 않는다", async () => {
    const repo = repository(); const current = document(); const commit = vi.fn(() => false);
    const hook = renderHook(() => useStoryImageTrash({ scope, readCurrent: () => current, commit, repository: repo })); await ready(hook);
    await act(async () => { expect(await hook.result.current.restore(entry().id)).toBe(false); });
    expect(hook.result.current.notice).toBeNull(); expect(hook.result.current.error).toMatch(/복원하지 않았/u);
  });

  it("손상 목록은 오류와 다시 읽기를 제공하며 미리보기·복원을 허위 완료로 표시하지 않는다", async () => {
    const repo = repository(); repo.list.mockRejectedValueOnce(new Error("corrupt original record")); const current = document();
    function Panel() { const trash = useStoryImageTrash({ scope, readCurrent: () => current, commit: () => true, repository: repo }); return <StoryImageTrashControls trash={trash} />; }
    render(<Panel />); await waitFor(() => expect(screen.getByRole("alert", { hidden: true }).textContent).toContain("corrupt original record"));
    const reload = screen.getByRole("button", { name: "보관함 다시 읽기", hidden: true }); expect(reload.hasAttribute("disabled")).toBe(false);
    fireEvent.click(reload); await waitFor(() => expect(repo.list).toHaveBeenCalledTimes(2));
    expect(repo.recover).not.toHaveBeenCalled(); expect(repo.archiveBeforeChange).not.toHaveBeenCalled();
  });
  it("직접 첨부 원본 미리보기에는 생성 모델·프롬프트를 표시하지 않는다", async () => {
    const repo = repository(); const original = document(); const asset = original.assets[0]; if (!asset) throw new Error("소재 누락");
    const raw = { ...entry(), kind: "asset" as const, targetId: asset.id, slot: "reference" as const, model: undefined };
    repo.list.mockResolvedValue(listing([raw])); repo.recover.mockResolvedValue({ entry: raw, document: original, image: null, raster: { dataUrl: image.dataUrl, width: 1, height: 1 } });
    function Panel() { const trash = useStoryImageTrash({ scope, readCurrent: () => original, commit: () => true, repository: repo }); return <StoryImageTrashControls trash={trash} />; }
    render(<Panel />); const preview = await screen.findByRole("button", { name: "원본·생성 정보 보기", hidden: true });
    await waitFor(() => expect(preview.hasAttribute("disabled")).toBe(false)); fireEvent.click(preview);
    await waitFor(() => expect(screen.getByText("직접 첨부한 원본이므로 생성 모델·프롬프트 정보는 없습니다.")).toBeTruthy());
    expect(screen.queryByText(image.prompt)).toBeNull(); expect(screen.queryByText(image.model)).toBeNull();
    expect(screen.getByRole("img", { hidden: true }).getAttribute("src")).toBe(image.dataUrl);
  });

});
