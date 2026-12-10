// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MessageRequestPage } from "./MessageRequestPage";
import { createMarketMessageRequestHref } from "./public/message-request-draft";
import { useI18n } from "@/shared/lib/i18n";

const mocks = vi.hoisted(() => ({
  owner: "buyer" as string | null,
  requestAuth: vi.fn(),
  createRequest: vi.fn(),
  getErrorMessage: vi.fn<(error: unknown, fallback: string) => Promise<string>>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ getAuthUserId: () => mocks.owner, useSession: () => ({ ready: true, status: mocks.owner ? "authenticated" : "unauthenticated", data: mocks.owner ? { user: { id: mocks.owner } } : null }) }));
vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({ requestAuthModalOpen: mocks.requestAuth }));
vi.mock("@/platform/messaging-client", () => ({ messagingClient: { createRequest: mocks.createRequest } }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: mocks.getErrorMessage }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

const resourceId = "123e4567-e89b-42d3-a456-426614174001";
const href = createMarketMessageRequestHref({ recipientId: "seller-account", recipientName: "판매 작가", resourceId, resourceName: "교실 소품" });
if (!href) throw new Error("문의 초안 fixture 없음");
function LocationProbe() { return <output data-testid="location">{useLocation().pathname}</output>; }
function RouteSwitcher({ target }: { readonly target?: string }) {
  const navigate = useNavigate();
  return target ? <button onClick={() => navigate(target)}>검증용 화면 전환</button> : null;
}
function page(path: string, nextPath?: string) {
  return <MemoryRouter initialEntries={[path]}><RouteSwitcher target={nextPath} /><Routes><Route path="/messages/new" element={<MessageRequestPage />} /><Route path="*" element={<LocationProbe />} /></Routes></MemoryRouter>;
}
function textarea() {
  const element = screen.getByRole("textbox", { name: /첫 메시지/ });
  if (!(element instanceof HTMLTextAreaElement)) throw new Error("메시지 입력란 없음");
  return element;
}
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("promise 준비 전 완료"); };
  let reject: (reason: unknown) => void = () => { throw new Error("promise 준비 전 거절"); };
  const promise = new Promise<T>((complete, fail) => { resolve = complete; reject = fail; });
  return { promise, resolve: (value: T) => resolve(value), reject: (reason: unknown) => reject(reason) };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.owner = "buyer";
  mocks.createRequest.mockReset().mockResolvedValue({ thread: { id: "thread-1" } });
  mocks.getErrorMessage.mockReset().mockImplementation(async (error, fallback) => error instanceof Error ? error.message : fallback);
  useI18n.setState({ lang: "ko" });
});
afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

describe("마켓에서 연 실제 메시지 요청 초안", () => {
  it("상품 내부 링크를 채우고 명시적 제출 전에는 요청을 만들지 않는다", async () => {
    render(page(href));
    expect(textarea().value).toContain(`/market/resource/${resourceId}`);
    expect(textarea().value.length).toBeLessThanOrEqual(300);
    expect(screen.getByRole("link", { name: "교실 소품" }).getAttribute("href")).toBe(`/market/resource/${resourceId}`);
    expect(mocks.createRequest).not.toHaveBeenCalled();
    fireEvent.change(textarea(), { target: { value: `${textarea().value}상업 작품에도 사용할 수 있나요?` } });
    fireEvent.click(screen.getByRole("button", { name: "요청 보내기" }));
    expect(mocks.createRequest).toHaveBeenCalledTimes(1);
    expect(mocks.createRequest).toHaveBeenCalledWith(expect.objectContaining({ recipientId: "seller-account", contextType: "general", text: expect.stringContaining(`/market/resource/${resourceId}`) }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/messages/thread-1"));
  });

  it("카테고리·언어 변경으로 사용자가 작성한 본문을 덮지 않는다", () => {
    render(page(href));
    fireEvent.change(textarea(), { target: { value: "제가 직접 수정한 문의 내용" } });
    fireEvent.click(screen.getByLabelText("비즈니스 문의"));
    expect(textarea().value).toBe("제가 직접 수정한 문의 내용");
    act(() => useI18n.setState({ lang: "en" }));
    const input = screen.getByRole("textbox");
    expect(input instanceof HTMLTextAreaElement && input.value).toBe("제가 직접 수정한 문의 내용");
    expect(mocks.createRequest).not.toHaveBeenCalled();
  });

  it("게스트 로그인과 계정 전환은 초안을 표시할 뿐 자동 전송하지 않는다", () => {
    mocks.owner = null;
    const view = render(page(href));
    fireEvent.click(screen.getByRole("button", { name: "로그인하기" }));
    expect(mocks.requestAuth).toHaveBeenCalledTimes(1);
    expect(mocks.createRequest).not.toHaveBeenCalled();
    mocks.owner = "buyer";
    view.rerender(page(href));
    fireEvent.change(textarea(), { target: { value: "이전 계정에서 작성한 내용" } });
    mocks.owner = "another-buyer";
    view.rerender(page(href));
    expect(textarea().value).not.toContain("이전 계정");
    expect(textarea().value).toContain(`/market/resource/${resourceId}`);
    expect(mocks.createRequest).not.toHaveBeenCalled();
  });

  it.each(["차단 관계에서는 메시지를 주고받을 수 없어요.", "상대방이 새 메시지 요청을 받지 않고 있어요."])("기존 서버의 거절을 표시하고 작성문을 유지한다: %s", async (message) => {
    mocks.createRequest.mockRejectedValueOnce(new Error(message));
    render(page(href));
    const original = textarea().value;
    fireEvent.click(screen.getByRole("button", { name: "요청 보내기" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(textarea().value).toBe(original);
    expect(screen.queryByTestId("location")).toBeNull();
  });

  it("임의 draft query는 적용하지 않고 자기 자신에게는 작성 폼을 열지 않는다", () => {
    const view = render(page("/messages/new?to=seller-account&draft=untrusted&source=market&contextType=work&marketResourceId=invalid"));
    expect(textarea().value).toBe("");
    view.unmount();
    mocks.owner = "seller-account";
    render(page(href));
    expect(screen.getByRole("alert").textContent).toContain("자신에게");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(mocks.createRequest).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("계정 변경 직후 렌더 전의 늦은 %s는 이동·오류·busy를 갱신하지 않는다", async (outcome) => {
    const pending = deferred<{ thread: { id: string } }>();
    mocks.createRequest.mockReturnValueOnce(pending.promise);
    render(page(href));
    const original = textarea().value;
    fireEvent.click(screen.getByRole("button", { name: "요청 보내기" }));
    mocks.owner = "another-buyer";
    await act(async () => {
      if (outcome === "resolve") pending.resolve({ thread: { id: "old-thread" } });
      else pending.reject(new Error("이전 계정의 요청 오류"));
    });
    expect(textarea().value).toBe(original);
    expect(screen.getByRole("button", { name: "요청 보내기" })).toHaveProperty("disabled", true);
    expect(screen.queryByTestId("location")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.getErrorMessage).not.toHaveBeenCalled();
  });

  describe.each(["resolve", "reject"] as const)("이전 요청의 늦은 %s", (outcome) => {
    it.each(["account", "recipient", "resource", "unmount"] as const)("%s 전환 후 현재 화면과 새 요청 상태를 유지한다", async (change) => {
      const previous = deferred<{ thread: { id: string } }>();
      const current = deferred<{ thread: { id: string } }>();
      mocks.createRequest.mockReturnValueOnce(previous.promise).mockReturnValueOnce(current.promise);
      const nextHref = createMarketMessageRequestHref({
        recipientId: change === "recipient" ? "another-seller" : "seller-account",
        recipientName: "다음 판매 작가",
        resourceId: change === "resource" ? "123e4567-e89b-42d3-a456-426614174002" : resourceId,
        resourceName: "다음 문의 소재",
      });
      if (!nextHref) throw new Error("다음 문의 초안 fixture 없음");
      const destination = change === "unmount" ? "/another-screen" : nextHref;
      const view = render(page(href, destination));
      fireEvent.click(screen.getByRole("button", { name: "요청 보내기" }));
      expect(mocks.createRequest).toHaveBeenCalledTimes(1);
      if (change === "account") {
        mocks.owner = "another-buyer";
        view.rerender(page(href, destination));
      } else {
        fireEvent.click(screen.getByRole("button", { name: "검증용 화면 전환" }));
      }
      if (change !== "unmount") {
        fireEvent.change(textarea(), { target: { value: "다음 초안에서 작성하고 보낸 문의" } });
        fireEvent.click(screen.getByRole("button", { name: "요청 보내기" }));
        expect(mocks.createRequest).toHaveBeenCalledTimes(2);
      }
      await act(async () => {
        if (outcome === "resolve") previous.resolve({ thread: { id: "old-thread" } });
        else previous.reject(new Error("이전 문의의 요청 오류"));
      });
      expect(screen.queryByRole("alert")).toBeNull();
      expect(mocks.getErrorMessage).not.toHaveBeenCalled();
      if (change === "unmount") {
        expect(screen.getByTestId("location").textContent).toBe("/another-screen");
        return;
      }
      expect(screen.queryByTestId("location")).toBeNull();
      expect(textarea().value).toBe("다음 초안에서 작성하고 보낸 문의");
      expect(screen.getByRole("button", { name: "요청 보내기" })).toHaveProperty("disabled", true);
      await act(async () => current.resolve({ thread: { id: "current-thread" } }));
      expect(screen.getByTestId("location").textContent).toBe("/messages/current-thread");
    });
  });

  it("오류 설명을 기다리는 중 계정이 바뀌어도 새 초안에 이전 오류를 넣지 않는다", async () => {
    const message = deferred<string>();
    mocks.createRequest.mockRejectedValueOnce(new Error("이전 요청 오류"));
    mocks.getErrorMessage.mockReturnValueOnce(message.promise);
    const view = render(page(href));
    fireEvent.click(screen.getByRole("button", { name: "요청 보내기" }));
    await waitFor(() => expect(mocks.getErrorMessage).toHaveBeenCalledTimes(1));
    mocks.owner = "another-buyer";
    view.rerender(page(href));
    fireEvent.change(textarea(), { target: { value: "새 계정의 작성문" } });
    await act(async () => message.resolve("이전 요청에 대한 서버 오류"));
    expect(textarea().value).toBe("새 계정의 작성문");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "요청 보내기" })).toHaveProperty("disabled", false);
  });
});
