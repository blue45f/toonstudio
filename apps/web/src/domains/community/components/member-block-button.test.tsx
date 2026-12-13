// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemberBlockButton } from "./member-block-button";
import { getMemberBlockVisibility, getMemberBlockVisibilityKey, runMemberBlockMutation } from "@/domains/community/public/member-block-visibility";
import { useCommunityAuthorHidden } from "../use-community-visibility";

const mocks = vi.hoisted(() => ({
  block: vi.fn(), revision: 0, listeners: new Set<() => void>(),
  viewer: { userId: "reader-a" as string | null, authGeneration: 0 },
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners,
  getAuthUserId: () => mocks.viewer.userId,
}));
vi.mock("@/shared/lib/store", () => ({ useApp: (select: (state: typeof mocks.viewer) => unknown) => select(mocks.viewer) }));
vi.mock("@/platform/messaging-client", () => ({ messagingClient: { blockUser: mocks.block } }));

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("미초기화 검증 Promise"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function Example() {
  const hidden = useCommunityAuthorHidden("writer-b");
  return hidden ? <p>글 숨김</p> : <article><p>보존할 원문</p><MemberBlockButton userId="writer-b" name="파도 작가" /></article>;
}
function begin() {
  fireEvent.click(screen.getByRole("button", { name: "작성자 차단" }));
  fireEvent.click(screen.getByRole("button", { name: "차단하기" }));
}
function changeAuth(id: string) {
  mocks.viewer = { userId: id, authGeneration: mocks.viewer.authGeneration + 1 };
  mocks.revision += 1;
  mocks.listeners.forEach((listener) => listener());
}
beforeEach(() => {
  mocks.block.mockReset();
  changeAuth("reader-a");
});
afterEach(cleanup);

describe("실제 작성자 차단 버튼", () => {
  it("자기 자신과 비로그인 상태에는 차단 동작을 제공하지 않는다", () => {
    const view = render(<MemberBlockButton userId="reader-a" name="나" />);
    expect(screen.queryByRole("button")).toBeNull();
    mocks.viewer.userId = null;
    view.rerender(<MemberBlockButton userId="writer-b" name="작가" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("영향 범위를 확인하고 취소하면 원문과 서버를 바꾸지 않는다", () => {
    render(<Example />);
    fireEvent.click(screen.getByRole("button", { name: "작성자 차단" }));
    expect(screen.getByText("파도 작가 님을 차단할까요?")).toBeTruthy();
    expect(screen.getByText(/메시지 설정에서 해제/)).toBeTruthy();
    const cancel = screen.getByRole("button", { name: "취소" });
    cancel.focus();
    fireEvent.click(cancel);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "작성자 차단" }));
    expect(screen.getByText("보존할 원문")).toBeTruthy();
    expect(mocks.block).not.toHaveBeenCalled();
  });

  it("여러 글에서 차단 확인을 열어도 Escape는 해당 글의 버튼으로 돌아간다", () => {
    render(<><Example /><Example /></>);
    const [first, second] = screen.getAllByRole("button", { name: "작성자 차단" });
    if (!first || !second) throw new Error("두 글의 차단 버튼이 필요합니다.");
    fireEvent.click(first);
    fireEvent.click(second);
    const [earlier, current] = screen.getAllByRole("region", { name: "작성자 차단 확인" });
    expect(earlier?.id).toBe(first.getAttribute("aria-controls"));
    expect(current?.id).toBe(second.getAttribute("aria-controls"));
    expect(earlier?.id).not.toBe(current?.id);
    const control = screen.getAllByRole("button", { name: "차단하기" })[1];
    if (!control) throw new Error("두 번째 글의 확인 버튼이 필요합니다.");
    control.focus();
    fireEvent.keyDown(control, { key: "Escape", isComposing: true });
    expect(second.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(control, { key: "Escape" });
    expect(document.activeElement).toBe(second);
    expect(second.hasAttribute("aria-controls")).toBe(false);
    expect(first.getAttribute("aria-expanded")).toBe("true");
    expect(mocks.block).not.toHaveBeenCalled();
  });

  it("저장 실패는 원문을 유지하고 성공한 재시도만 모든 작성자 카드에 반영한다", async () => {
    mocks.block.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ blocked: true, userId: "writer-b" });
    render(<><Example /><Example /></>);
    fireEvent.click(screen.getAllByRole("button", { name: "작성자 차단" })[0] ?? document.body);
    fireEvent.click(screen.getByRole("button", { name: "차단하기" }));
    await screen.findByRole("alert");
    expect(screen.getAllByText("보존할 원문")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "차단하기" }));
    await waitFor(() => expect(screen.getAllByText("글 숨김")).toHaveLength(2));
    expect(mocks.block).toHaveBeenCalledTimes(2);
  });

  it("저장 중 연속 확인으로 중복 요청하지 않는다", async () => {
    const pending = deferred<{ blocked: true; userId: string }>();
    mocks.block.mockReturnValue(pending.promise);
    render(<Example />);
    begin();
    fireEvent.click(screen.getByRole("button", { name: "차단 중…" }));
    await waitFor(() => expect(mocks.block).toHaveBeenCalledTimes(1));
    expect(screen.getByText("보존할 원문")).toBeTruthy();
    await act(async () => pending.resolve({ blocked: true, userId: "writer-b" }));
    expect(screen.getByText("글 숨김")).toBeTruthy();
  });

  for (const account of ["reader-c", "reader-a"]) {
    it(`${account} 로그인 세대로 바뀌면 이전 차단 응답을 새 목록에 적용하지 않는다`, async () => {
      const pending = deferred<{ blocked: true; userId: string }>();
      mocks.block.mockReturnValue(pending.promise);
      render(<Example />);
      begin();
      await waitFor(() => expect(mocks.block).toHaveBeenCalledTimes(1));
      act(() => changeAuth(account));
      await act(async () => pending.resolve({ blocked: true, userId: "writer-b" }));
      expect(screen.getByText("보존할 원문")).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(getMemberBlockVisibility().hiddenUserIds.size).toBe(0);
    });
  }

  it("다른 회원 ID를 돌려준 응답을 성공으로 숨기지 않는다", async () => {
    mocks.block.mockResolvedValue({ blocked: true, userId: "wrong-user" });
    render(<Example />);
    begin();
    await screen.findByRole("alert");
    expect(screen.getByText("보존할 원문")).toBeTruthy();
    expect(getMemberBlockVisibility().hiddenUserIds.size).toBe(0);
  });

  it("차단 해제는 개인화 키를 바꾸고 창 복귀는 초안을 유지하며 다시 읽게 한다", async () => {
    render(<Example />);
    const first = getMemberBlockVisibilityKey();
    await act(async () => { await runMemberBlockMutation("writer-b", true, async () => ({ blocked: true, userId: "writer-b" })); });
    expect(getMemberBlockVisibilityKey()).not.toBe(first);
    await act(async () => { await runMemberBlockMutation("writer-b", false, async () => ({ blocked: false, userId: "writer-b" })); });
    expect(screen.getByText("보존할 원문")).toBeTruthy();
    const beforeFocus = getMemberBlockVisibility().refreshRevision;
    const identity = getMemberBlockVisibilityKey();
    act(() => window.dispatchEvent(new Event("focus")));
    expect(getMemberBlockVisibility().refreshRevision).toBe(beforeFocus + 1);
    expect(getMemberBlockVisibilityKey()).not.toBe(identity);
  });
});
