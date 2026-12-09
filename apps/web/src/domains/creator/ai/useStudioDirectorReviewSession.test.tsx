// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";
import "../planning/__tests__/planning-device-database";
import { useStudioDirectorReviewSession } from "./useStudioDirectorReviewSession";
import { createStudioAiComicDirectorSession } from "./studio-ai-comic-director-session";
import { createStudioComicCoverSession } from "./studio-comic-derived-session";
import * as drafts from "./studio-director-device-draft";

const source = createStudioAiComicDirectorSession({ id: "body", title: "원고", worldSelection: { version: 1, ownerId: null, places: [], ruleIds: ["source-work-rule"] } });
const cover = createStudioComicCoverSession(source, { title: "표지", subtitle: "부제", brief: "문 앞", bibleEntryIds: [] }, "cover");
const references = { version: 1 as const, references: [] };
const input = {
  open: true, comicContext: { deviceSession: { id: cover.id, actorId: null, workId: null, remixSourceWorkId: null }, worldSelection: cover.worldSelection },
  baseDocumentRevision: null, storyText: cover.storyText, items: cover.scenes,
  stage: "direction" as const, busy: false, jobs: [], imageReferences: references,
};
beforeEach(() => { useApp.setState({ userId: null, authGeneration: 0, sessionToken: null }); history.replaceState({}, "", "/studio/canvas"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

it("서버 세션 ID 없이 기기 표지의 기준과 metadata를 복원하고 제목 수정을 같은 초안에 저장한다", async () => {
  await drafts.writeDirectorDeviceDraft(cover.id, null, JSON.stringify(cover), null);
  const hook = renderHook(props => useStudioDirectorReviewSession(props), { initialProps: input });
  await waitFor(() => expect(hook.result.current.reviewBlocked).toBe(false));
  expect(hook.result.current.session).toMatchObject({ id: cover.id, title: "표지", cover: cover.cover, visualBible: cover.visualBible, worldSelection: source.worldSelection });
  hook.rerender({ ...input, items: cover.scenes.map(scene => ({ ...scene, coverText: { title: "바꾼 제목", subtitle: "부제" } })) });
  await waitFor(async () => expect((await drafts.readDirectorDeviceDraft(cover.id)).session?.scenes[0]?.coverText?.title).toBe("바꾼 제목"));
  expect((await drafts.readDirectorDeviceDraft(cover.id)).session?.worldSelection).toEqual(source.worldSelection);
  expect(hook.result.current.reviewFailed).toBe(false);
});

it("같은 ID라도 다른 작품 URL에서는 복원과 적용을 막는다", async () => {
  await drafts.writeDirectorDeviceDraft(cover.id, null, JSON.stringify(cover), null);
  history.replaceState({}, "", "/studio/work/other/canvas");
  const { result } = renderHook(() => useStudioDirectorReviewSession(input));
  await waitFor(() => expect(result.current.reviewFailed).toBe(true));
  expect(result.current.reviewBlocked).toBe(true);
  expect(result.current.session.cover).toBeUndefined();
});

it("같은 계정 재로그인 중 끝난 복원은 이전 기준을 적용하거나 저장하지 않는다", async () => {
  let release = (_value: Awaited<ReturnType<typeof drafts.readDirectorDeviceDraft>>) => {};
  vi.spyOn(drafts, "readDirectorDeviceDraft").mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const save = vi.spyOn(drafts, "saveReviewedDirectorSession");
  const { result } = renderHook(() => useStudioDirectorReviewSession(input));
  await act(async () => { useApp.setState({ authGeneration: 2 }); release({ raw: JSON.stringify(cover), session: cover }); });
  expect(result.current.reviewBlocked).toBe(true);
  expect(result.current.session.cover).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
});

it("저장이 밀린 동안 추가 편집한 뒤 닫아도 마지막 변경을 원래 세션에 저장한다", async () => {
  await drafts.writeDirectorDeviceDraft(cover.id, null, JSON.stringify(cover), null);
  const hook = renderHook(props => useStudioDirectorReviewSession(props), { initialProps: input });
  await waitFor(async () => expect((await drafts.readDirectorDeviceDraft(cover.id)).session?.stage).toBe("direction"));
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const original = drafts.saveReviewedDirectorSession;
  const save = vi.spyOn(drafts, "saveReviewedDirectorSession").mockImplementationOnce(async (...args) => { await gate; await original(...args); });
  hook.rerender({ ...input, storyText: "첫 번째 변경" });
  await waitFor(() => expect(save).toHaveBeenCalled());
  hook.rerender({ ...input, storyText: "닫기 직전 마지막 변경" });
  hook.unmount(); release();
  await waitFor(async () => expect((await drafts.readDirectorDeviceDraft(cover.id)).session?.storyText).toBe("닫기 직전 마지막 변경"));
});
