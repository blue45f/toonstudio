// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FanPostReplySection } from "./fan-cafe-reply-section";
import { ReviewReplies } from "./review-replies";
import { useCommunityItems, useCommunityVisibilityKey } from "../use-community-visibility";

import { runMemberBlockMutation } from "@/domains/community/public/member-block-visibility";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(), list: vi.fn(), actor: "member-a", revision: 0, listeners: new Set<() => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.actor, getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners,
}));
vi.mock("@/platform/api", () => ({ apiFetch: mocks.fetch }));
vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: { userId: string; sessionToken: null }) => unknown) => select({ userId: mocks.actor, sessionToken: null }),
}));
vi.mock("@/shared/lib/csrf", () => ({ withCsrfProtection: (init: RequestInit) => init }));
vi.mock("@/shared/hooks/use-celebrate", () => ({ useCelebrate: () => vi.fn() }));

const reply = { id: "reply-a", text: "등록된 댓글", createdAt: "2026-12-09T00:00:00.000Z",
  author: { id: "member-a", name: "나", avatar: "#556677" }, children: [], spoiler: false };
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("uninitialized test promise"); };
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve };
}
function changeActor(actor: string) {
  mocks.actor = actor; mocks.revision += 1; mocks.listeners.forEach((listener) => listener());
}
// 실제 차단 범위 목록은 재조회하는 동안 기존 대화를 제거했다가 응답을 받으면 다시 마운트한다.
function ThreadList({ mode }: { mode: "fan" | "review" }) {
  const visibility = useCommunityVisibilityKey();
  const [threads, setThreads] = useCommunityItems<string>();
  useEffect(() => { void mocks.list().then((ids: string[]) => setThreads(ids)); }, [visibility, setThreads]);
  return <>{threads.map((id) => mode === "fan" ? <FanPostReplySection key={id} postId={id} /> : <ReviewReplies key={id} reviewId={id} />)}</>;
}
beforeEach(() => {
  vi.clearAllMocks(); changeActor("member-a");
  mocks.fetch.mockImplementation(async () => Response.json([]));
  mocks.list.mockResolvedValue(["thread-a"]);
});
afterEach(cleanup);

for (const mode of ["fan", "review"] as const) {
  const label = mode === "fan" ? "댓글 작성" : "리뷰에 답글 남기기";
  const input = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: label });
  async function open() {
    const view = render(<ThreadList mode={mode} />);
    if (mode === "review") fireEvent.click(await screen.findByRole("button", { name: "답글 보기" }));
    await screen.findByRole("textbox", { name: label });
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    return view;
  }
  describe(`${mode} privacy 초안 수명`, () => {
    it("focus 재조회와 다른 작성자 차단에 따른 실제 목록 재마운트에도 원고를 복원한다", async () => {
      await open(); fireEvent.change(input(), { target: { value: "작성 중인 내 댓글" } });
      if (mode === "review") fireEvent.click(screen.getByRole("checkbox", { name: "스포일러 답글" }));
      fireEvent.focus(window);
      await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2));
      expect(input().value).toBe("작성 중인 내 댓글");
      const refresh = deferred<string[]>(); mocks.list.mockReturnValueOnce(refresh.promise);
      await act(async () => { await runMemberBlockMutation("other-writer", true, async () => ({ userId: "other-writer", blocked: true })); });
      expect(screen.queryByRole("textbox", { name: label })).toBeNull();
      await act(async () => { refresh.resolve(["thread-a"]); });
      expect((await screen.findByRole<HTMLTextAreaElement>("textbox", { name: label })).value).toBe("작성 중인 내 댓글");
      if (mode === "review") expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "스포일러 답글" }).checked).toBe(true);
    });

    it("동일 계정의 새로운 인증 세대와 다른 계정에는 이전 초안을 노출하지 않는다", async () => {
      await open(); fireEvent.change(input(), { target: { value: "재로그인 전 비공개 원고" } });
      await act(async () => { changeActor("member-a"); });
      if (mode === "review") fireEvent.click(await screen.findByRole("button", { name: "답글 보기" }));
      expect((await screen.findByRole<HTMLTextAreaElement>("textbox", { name: label })).value).toBe("");
      fireEvent.change(input(), { target: { value: "A의 다음 원고" } });
      await act(async () => { changeActor("member-b"); });
      if (mode === "review") fireEvent.click(await screen.findByRole("button", { name: "답글 보기" }));
      expect((await screen.findByRole<HTMLTextAreaElement>("textbox", { name: label })).value).toBe("");
    });

    it("다른 작성자를 차단해도 남은 부모 댓글의 열린 대댓글과 루트 초안을 함께 복원한다", async () => {
      mocks.fetch.mockImplementation(async () => Response.json([reply]));
      await open(); await screen.findByText(reply.text);
      fireEvent.change(input(), { target: { value: "루트에 쓰던 원고" } });
      fireEvent.click(screen.getByRole("button", { name: mode === "fan" ? "대댓글" : "답글 달기" }));
      const nestedLabel = mode === "fan" ? "나에게 대댓글 작성" : "답글 달기";
      fireEvent.change(screen.getByRole("textbox", { name: nestedLabel }), { target: { value: "부모에게 쓰던 원고" } });
      await act(async () => { await runMemberBlockMutation("unrelated-writer", true, async () => ({ userId: "unrelated-writer", blocked: true })); });
      expect((await screen.findByRole<HTMLTextAreaElement>("textbox", { name: nestedLabel })).value).toBe("부모에게 쓰던 원고");
      expect(input().value).toBe("루트에 쓰던 원고");
    });

    it("privacy 재마운트 중인 저장을 중복하지 않고 늦은 성공 뒤 새 편집을 유지한다", async () => {
      await open(); const pending = deferred<Response>();
      let saved = false;
      mocks.fetch.mockImplementation((_url: string, init?: RequestInit) => init?.method === "POST"
        ? pending.promise.then((response) => { saved = true; return response; }) : Promise.resolve(Response.json(saved ? [reply] : [])));
      fireEvent.change(input(), { target: { value: "전송하는 원고" } });
      fireEvent.click(screen.getByRole("button", { name: "등록" }));
      await act(async () => { await runMemberBlockMutation("other-writer", true, async () => ({ userId: "other-writer", blocked: true })); });
      await screen.findByRole("textbox", { name: label });
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "등록 중..." }).disabled).toBe(true);
      fireEvent.change(input(), { target: { value: "새로운 댓글 원고" } });
      await act(async () => { pending.resolve(Response.json(reply)); });
      expect(input().value).toBe("새로운 댓글 원고");
      await screen.findByText(reply.text);
      expect(mocks.fetch.mock.calls.filter((call) => call[1]?.method === "POST")).toHaveLength(1);
    });

    it("privacy 재마운트 중 성공한 원래 원고만 비우고 서버 내용을 다시 조회한다", async () => {
      await open(); const pending = deferred<Response>(); let saved = false;
      mocks.fetch.mockImplementation((_url: string, init?: RequestInit) => init?.method === "POST"
        ? pending.promise.then((response) => { saved = true; return response; }) : Promise.resolve(Response.json(saved ? [reply] : [])));
      fireEvent.change(input(), { target: { value: "보낸 원고" } }); fireEvent.click(screen.getByRole("button", { name: "등록" }));
      await act(async () => { await runMemberBlockMutation("other-writer", true, async () => ({ userId: "other-writer", blocked: true })); });
      await screen.findByRole("textbox", { name: label });
      await act(async () => { pending.resolve(Response.json(reply)); });
      await waitFor(() => expect(input().value).toBe(""));
      await screen.findByText(reply.text);
    });
  });
}
