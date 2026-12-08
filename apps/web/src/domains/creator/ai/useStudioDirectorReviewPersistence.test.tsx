// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import { setStudioWorldRules } from "./studio-world-places";
import { useStudioDirectorReviewPersistence } from "./useStudioDirectorReviewPersistence";

const storage = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock("./studio-director-device-draft", () => ({ readDirectorDeviceDraft: storage.read, saveReviewedDirectorSession: storage.save }));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
function mount(initial: StudioAiComicDirectorSessionDocument) {
  return renderHook(() => {
    const [session, setSession] = useState(initial);
    const [open, setOpen] = useState(true);
    return { session, setSession, setOpen, ...useStudioDirectorReviewPersistence({ open, session, setSession }) };
  });
}
beforeEach(() => {
  storage.read.mockReset().mockResolvedValue({ raw: null, session: null });
  storage.save.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it("기존 장소를 복원하고 최초 열기에는 저장 원고를 덮지 않으며 이후 변경만 저장한다", async () => {
  const initial = createStudioAiComicDirectorSession({ id: "persist-load", storyText: "편집기의 최신 원고" });
  const saved = { ...initial, storyText: "이전 원고", visualBible: setStudioWorldRules(initial.visualBible, ["항상 겨울"]) };
  storage.read.mockResolvedValue({ raw: JSON.stringify(saved), session: saved });
  const { result } = mount(initial);
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current.session.storyText).toBe(initial.storyText);
  expect(result.current.session.visualBible.worldRules).toEqual(["항상 겨울"]);
  expect(storage.save).not.toHaveBeenCalled();
  act(() => result.current.setSession(value => ({ ...value, storyText: "명시적으로 수정한 원고" })));
  await waitFor(() => expect(storage.save).toHaveBeenCalledWith(saved, expect.objectContaining({ storyText: "명시적으로 수정한 원고", visualBible: saved.visualBible })));
});

it("장소 저장 중 생긴 원고 변경을 뒤에 저장하며 최신 장소를 되돌리지 않는다", async () => {
  const initial = createStudioAiComicDirectorSession({ id: "persist-queue" });
  const { result } = mount(initial);
  await waitFor(() => expect(result.current.ready).toBe(true));
  const pending = deferred();
  storage.save.mockImplementationOnce(() => pending.promise);
  const bible = setStudioWorldRules(initial.visualBible, ["두 개의 달"]);
  let saving!: Promise<void>;
  act(() => { saving = result.current.saveBible(bible, initial.visualBible.revision); });
  await waitFor(() => expect(storage.save).toHaveBeenCalledTimes(1));
  act(() => { result.current.setSession(value => ({ ...value, storyText: "저장 중 이어 쓴 원고" })); });
  expect(result.current.session.visualBible).toEqual(initial.visualBible);
  await act(async () => { pending.resolve(); await saving; });
  await waitFor(() => expect(storage.save).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ storyText: "저장 중 이어 쓴 원고", visualBible: bible })));
  expect(result.current.session.visualBible).toEqual(bible);
});

it("읽기 실패는 재시도할 수 있고 장소 쓰기 실패는 성공 상태로 반영하지 않는다", async () => {
  storage.read.mockRejectedValueOnce(new Error("device unavailable"));
  const initial = createStudioAiComicDirectorSession({ id: "persist-retry" });
  const { result } = mount(initial);
  await waitFor(() => expect(result.current.failed).toBe(true));
  expect(result.current.ready).toBe(false);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.ready).toBe(true));
  storage.save.mockRejectedValueOnce(new Error("same field changed elsewhere"));
  await act(async () => { await expect(result.current.saveBible(setStudioWorldRules(initial.visualBible, ["봄"]), initial.visualBible.revision)).rejects.toThrow("changed elsewhere"); });
  expect(result.current.session.visualBible).toEqual(initial.visualBible);
  expect(result.current.failed).toBe(true);
});

it("다른 작품으로 이동한 뒤 끝난 장소 저장은 새 작품에 적용하지 않는다", async () => {
  const initial = createStudioAiComicDirectorSession({ id: "old-work", workId: "a" });
  const next = createStudioAiComicDirectorSession({ id: "new-work", workId: "b" });
  const { result } = mount(initial);
  await waitFor(() => expect(result.current.ready).toBe(true));
  const pending = deferred();
  storage.save.mockImplementationOnce(() => pending.promise);
  let outcome!: Promise<unknown>;
  act(() => { outcome = result.current.saveBible(setStudioWorldRules(initial.visualBible, ["old-world"]), initial.visualBible.revision).catch(cause => cause); });
  await waitFor(() => expect(storage.save).toHaveBeenCalledTimes(1));
  act(() => { result.current.setSession(next); });
  await act(async () => { pending.resolve(); expect(await outcome).toBeUndefined(); });
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current.session.id).toBe("new-work");
  expect(result.current.session.visualBible.worldRules ?? []).toEqual([]);
  expect(storage.save).toHaveBeenCalledTimes(1);
});

it("느린 자동저장 중 추가 입력하고 닫아도 마지막 입력을 원래 작품에 저장한다", async () => {
  const initial = createStudioAiComicDirectorSession({ id: "close-flush", storyText: "처음" });
  const { result } = mount(initial);
  await waitFor(() => expect(result.current.ready).toBe(true));
  const pending = deferred();
  storage.save.mockImplementationOnce(() => pending.promise);
  act(() => result.current.setSession(value => ({ ...value, storyText: "첫 편집" })));
  await waitFor(() => expect(storage.save).toHaveBeenCalledTimes(1));
  act(() => result.current.setSession(value => ({ ...value, storyText: "닫기 직전 마지막 편집" })));
  act(() => result.current.setOpen(false));
  await act(async () => { pending.resolve(); });
  await waitFor(() => expect(storage.save).toHaveBeenLastCalledWith(expect.objectContaining({ storyText: "첫 편집" }), expect.objectContaining({ id: initial.id, storyText: "닫기 직전 마지막 편집" })));
});
