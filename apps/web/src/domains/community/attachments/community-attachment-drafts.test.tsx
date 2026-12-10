// @vitest-environment jsdom
import { MemoryRouter } from "react-router-dom";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFanCafeComposerDraft } from "../components/use-fan-cafe-composer-draft";
import { fanCafeDraftStorageKey } from "../components/fan-cafe-composer-draft";
import { canApplyIncomingFanCafeDraft } from "../components/fan-cafe-incoming-draft-model";
import { CommunityAttachmentComposer } from "./CommunityAttachmentComposer";
import { videoDescription } from "./community-video-description";
import { useCommunityUploads } from "./use-community-uploads";

const mocks = vi.hoisted(() => ({ actor: "actor-a", policy: vi.fn(), intent: vi.fn(), upload: vi.fn(), cancel: vi.fn() }));
vi.mock("../components/community-draft-scope", () => ({ getCommunityActorKey: () => mocks.actor, useCommunityActorKey: () => mocks.actor }));
vi.mock("./community-attachment-api", () => ({ communityAttachmentPolicy: mocks.policy, createCommunityAttachmentIntent: mocks.intent,
  uploadCommunityAttachment: mocks.upload, cancelCommunityAttachment: mocks.cancel, communityFileMetadata: () => ({}) }));
const id = "43a6a920-0af3-4d84-bdc0-38b00d0060f3";
const ready = { id, fileName: "원고.txt", contentType: "text/plain" as const, byteLength: 5, expiresAt: "2099-12-10T00:00:00.000Z" };
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function useDraft(userId = "user-a", slug = "group-a") {
  const draft = useFanCafeComposerDraft(userId, "cafe", slug, "talk");
  const uploads = useCommunityUploads({ actorKey: mocks.actor, slug, enabled: true, headers: undefined,
    attachments: draft.attachments, onChange: draft.setAttachments });
  return { draft, uploads };
}
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); mocks.actor = "actor-a";
  mocks.policy.mockResolvedValue(true); mocks.intent.mockResolvedValue({ attachmentId: id, expiresAt: ready.expiresAt });
  mocks.upload.mockResolvedValue(ready); mocks.cancel.mockResolvedValue(undefined); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const clip = { ...ready, fileName: "수업.webm", contentType: "video/webm" as const };

function Editor({ userId }: { readonly userId: string }) {
  const { draft, uploads } = useDraft(userId);
  return <MemoryRouter>
    <button type="button" onClick={() => { draft.setText("첫 줄\n줄바꿈"); draft.setAttachments([clip]); }}>영상 선택</button>
    {draft.pendingDraft && <button type="button" onClick={draft.applyPendingDraft}>복원</button>}
    <textarea readOnly aria-label="게시글" value={draft.text} />
    <CommunityAttachmentComposer text={draft.text} onTextChange={draft.setText} disabled={false}
      files={draft.attachments} uploads={uploads} />
  </MemoryRouter>;
}

describe("그룹 영상 설명 원고", () => {
  it("자막 검토 중에는 제출과 추가 원고 적용을 막고 검토가 끝나면 다시 허용한다", async () => {
    const view = renderHook(() => useDraft());
    await waitFor(() => expect(view.result.current.uploads.available).toBe(true));
    act(() => view.result.current.uploads.setEditingCaption(true));
    expect(view.result.current.uploads.canSubmit()).toBe(false);
    expect(view.result.current.uploads.blocked).toBe(true);
    act(() => view.result.current.uploads.setEditingCaption(false));
    expect(view.result.current.uploads.canSubmit()).toBe(true);
    expect(view.result.current.uploads.blocked).toBe(false);
  });

  it("작성한 설명을 본문과 함께 복원하고 계정이 바뀌면 감춘다", async () => {
    const view = render(<Editor key="a" userId="user-a" />);
    await screen.findByText("영상에 자막 넣기");
    expect(screen.getByLabelText("영상·문서 선택").getAttribute("accept")?.split(",")).toContain(".vtt");
    fireEvent.click(screen.getByText("영상 선택"));
    fireEvent.click(screen.getByText("영상 설명 작성"));
    fireEvent.change(screen.getByLabelText("수업.webm 영상 설명"), { target: { value: "두 손을 흔든다" } });
    expect(screen.getByLabelText<HTMLTextAreaElement>("게시글").value).toBe("첫 줄\n줄바꿈\n[영상 설명] 수업.webm | 두 손을 흔든다");
    mocks.actor = "actor-b";
    view.rerender(<Editor key="b" userId="user-b" />);
    await screen.findByText("영상에 자막 넣기");
    expect(screen.queryByLabelText("수업.webm 영상 설명")).toBeNull();
    expect(screen.queryByText("복원")).toBeNull();
    mocks.actor = "actor-a";
    view.rerender(<Editor key="a" userId="user-a" />);
    fireEvent.click(await screen.findByText("복원"));
    expect(screen.getByDisplayValue("두 손을 흔든다")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("수업.webm 영상 설명"), { target: { value: "" } });
    expect(screen.getByLabelText<HTMLTextAreaElement>("게시글").value).toBe("첫 줄\n줄바꿈");
    await screen.findByText("영상에 자막 넣기");
  });

  it("중복 파일명은 연결하지 않고 원문과 길이 제한은 보존한다", () => {
    expect(videoDescription(clip.fileName, [clip, clip], "본문")).toBeNull();
    const long = "글".repeat(1199);
    expect(videoDescription(clip.fileName, [clip], long)?.withValue("설명")).toBe(long);
    const original = "  첫 줄\r\n둘째 줄\n";
    const full = videoDescription(clip.fileName, [clip], original, false)?.withValue("장면") ?? "";
    expect(full).toBe(original + "\n[Video description] 수업.webm | 장면");
    expect(videoDescription(clip.fileName, [clip], full)?.withValue("")).toBe(original);
    expect(videoDescription(clip.fileName, [clip], full)?.withValue("다른\n줄")).toBe(full);
  });
});

describe("첨부 작성기의 원문·계정·그룹 보존", () => {
  it("준비 완료 파일만 초안에 넣고 바이트나 blob URL을 기기에 저장하지 않는다", async () => {
    const view = renderHook(() => useDraft()); await waitFor(() => expect(view.result.current.uploads.available).toBe(true));
    act(() => { view.result.current.draft.setText("작성 중인 원문"); view.result.current.uploads.select([new File(["hello"], "원고.txt")]); });
    await waitFor(() => expect(view.result.current.draft.attachments).toEqual([ready]));
    expect(view.result.current.uploads.canSubmit()).toBe(true); expect(canApplyIncomingFanCafeDraft(view.result.current.draft)).toBe(false);
    view.unmount(); const raw = localStorage.getItem(fanCafeDraftStorageKey("user-a", "cafe", "group-a"));
    expect(raw).toContain("작성 중인 원문"); expect(raw).toContain(id); expect(raw).not.toContain("blob:"); expect(raw).not.toContain("hello");
    const restored = renderHook(() => useDraft()); act(() => restored.result.current.draft.applyPendingDraft());
    expect(restored.result.current.draft.attachments).toEqual([ready]); expect(restored.result.current.draft.text).toBe("작성 중인 원문");
  });
  it("실패한 업로드는 원고·선택 File을 유지하고 사용자가 다시 올릴 수 있다", async () => {
    mocks.upload.mockRejectedValueOnce(new Error("연결 오류")); const file = new File(["hello"], "원고.txt");
    const view = renderHook(() => useDraft()); await waitFor(() => expect(view.result.current.uploads.available).toBe(true));
    act(() => { view.result.current.draft.setText("실패해도 남길 본문"); view.result.current.uploads.select([file]); });
    await waitFor(() => expect(view.result.current.uploads.jobs[0]?.state).toBe("failed"));
    expect(view.result.current.draft.attachments).toEqual([]); expect(view.result.current.uploads.jobs[0]?.file).toBe(file);
    expect(view.result.current.draft.text).toBe("실패해도 남길 본문"); expect(view.result.current.uploads.canSubmit()).toBe(false);
    act(() => view.result.current.uploads.retry(view.result.current.uploads.jobs[0]!.key));
    await waitFor(() => expect(view.result.current.draft.attachments).toEqual([ready]));
    expect(mocks.upload).toHaveBeenCalledTimes(2);
  });
  it("취소 중 늦게 완료한 업로드를 초안에 넣지 않는다", async () => {
    const pending = deferred<typeof ready>(); mocks.upload.mockReturnValue(pending.promise);
    const view = renderHook(() => useDraft()); await waitFor(() => expect(view.result.current.uploads.available).toBe(true));
    act(() => view.result.current.uploads.select([new File(["hello"], "원고.txt")]));
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    await act(async () => view.result.current.uploads.cancelJob(view.result.current.uploads.jobs[0]!.key));
    await act(async () => pending.resolve(ready)); expect(view.result.current.draft.attachments).toEqual([]);
    expect(view.result.current.uploads.jobs).toEqual([]); expect(mocks.cancel).toHaveBeenCalled();
  });
  it.each(["account", "group"])("%s 전환 시 업로드를 중단하고 늦은 파일을 새 작성기로 옮기지 않는다", async (mode) => {
    const pending = deferred<typeof ready>(); mocks.upload.mockReturnValue(pending.promise);
    const original = renderHook(() => useDraft()); await waitFor(() => expect(original.result.current.uploads.available).toBe(true));
    act(() => { original.result.current.draft.setText("원래 그룹의 원고"); original.result.current.uploads.select([new File(["hello"], "원고.txt")]); });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    const signal = mocks.upload.mock.calls[0]![4] as AbortSignal; original.unmount();
    if (mode === "account") mocks.actor = "actor-b";
    const next = renderHook(() => useDraft(mode === "account" ? "user-b" : "user-a", "group-b"));
    await act(async () => pending.resolve(ready)); expect(signal.aborted).toBe(true);
    expect(next.result.current.draft.attachments).toEqual([]); expect(next.result.current.draft.text).toBe("");
    expect(localStorage.getItem(fanCafeDraftStorageKey("user-a", "cafe", "group-a"))).toContain("원래 그룹의 원고");
  });
  it("제거 실패는 원문과 파일 참조를 유지하고 게시 중 수정한 원고는 보존한다", async () => {
    const view = renderHook(() => useDraft());
    act(() => { view.result.current.draft.setTitle("보낸 제목"); view.result.current.draft.setText("보낸 본문"); view.result.current.draft.setAttachments([ready]); });
    mocks.cancel.mockRejectedValueOnce(new Error("offline"));
    await act(async () => view.result.current.uploads.remove(id)); expect(view.result.current.draft.attachments).toEqual([ready]);
    const submitted = view.result.current.draft;
    act(() => { view.result.current.draft.setText("게시 대기 중 추가한 원문"); view.result.current.draft.clearSubmittedDraft(submitted); });
    expect(view.result.current.draft.text).toBe("게시 대기 중 추가한 원문"); expect(view.result.current.draft.attachments).toEqual([]);
  });
  it("복원한 만료 첨부는 원고와 함께 남기되 새 글 게시를 막는다", () => {
    const view = renderHook(() => useDraft());
    act(() => { view.result.current.draft.setText("보존할 원문"); view.result.current.draft.setAttachments([{ ...ready, expiresAt: "2000-01-01T00:00:00.000Z" }]); });
    expect(view.result.current.uploads.canSubmit()).toBe(false); expect(view.result.current.draft.text).toBe("보존할 원문");
  });
  it("입력 없이 보관 만료 시각이 지나도 게시 버튼 상태와 실제 게시 검사를 함께 막는다", async () => {
    vi.useFakeTimers(); const now = Date.parse("2026-12-10T10:00:00.000Z"); vi.setSystemTime(now);
    const view = renderHook(() => useDraft());
    act(() => { view.result.current.draft.setText("만료 뒤에도 남길 원문");
      view.result.current.draft.setAttachments([{ ...ready, expiresAt: new Date(now + 1250).toISOString() }]); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(view.result.current.uploads.blocked).toBe(false); expect(view.result.current.uploads.canSubmit()).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(1249); });
    expect(view.result.current.uploads.blocked).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(view.result.current.uploads.expiry.expiredIds).toEqual([id]); expect(view.result.current.uploads.blocked).toBe(true);
    expect(view.result.current.uploads.canSubmit()).toBe(false); expect(view.result.current.draft.text).toBe("만료 뒤에도 남길 원문");
    expect(view.result.current.draft.attachments).toHaveLength(1);
  });
  it("대기 중 시스템 시간이 달라지면 창 복귀에서 만료를 다시 확인한다", async () => {
    vi.useFakeTimers(); const now = Date.parse("2026-12-10T10:00:00.000Z"); vi.setSystemTime(now);
    const view = renderHook(() => useDraft());
    act(() => view.result.current.draft.setAttachments([{ ...ready, expiresAt: new Date(now + 120_000).toISOString() }]));
    // 초안 저장(800ms)과 jsdom 저장소 알림까지 먼저 마쳐 만료 시계와 별도로 확인한다.
    // 저장 전 unmount하면 초안 보호를 위해 cleanup에서 localStorage를 즉시 쓰게 된다.
    await act(async () => { await vi.advanceTimersByTimeAsync(801); });
    expect(localStorage.getItem(fanCafeDraftStorageKey("user-a", "cafe", "group-a"))).toContain(id);
    expect(view.result.current.uploads.available).toBe(true); expect(view.result.current.uploads.blocked).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    vi.setSystemTime(now + 121_000);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(view.result.current.uploads.blocked).toBe(true); expect(view.result.current.uploads.canSubmit()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    // abort/finally와 React의 정상적인 종료 작업까지 마친 뒤에도 예약이 없어야 한다.
    await act(async () => { view.unmount(); });
    expect(vi.getTimerCount()).toBe(0);
  });
});
