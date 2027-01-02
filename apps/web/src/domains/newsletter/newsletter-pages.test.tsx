/**
 * 뉴스레터 페이지 테스트 — 게스트 로그인 유도, 구독 토글, 발송 흐름.
 */

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MyNewslettersPage } from "./MyNewslettersPage";
import { NewsletterUnsubscribePage } from "./NewsletterUnsubscribePage";
import { NewsletterComposePage } from "./NewsletterComposePage";
import { NewsletterSubscribeButton } from "./NewsletterSubscribeButton";
import { useNewsletterStore } from "./newsletter-store";

const authState = vi.hoisted(() => ({ actorId: null as string | null }));
const clientMocks = vi.hoisted(() => ({
  fetchMine: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  updateCadence: vi.fn(),
  subscriberCount: vi.fn(),
  unsubscribeByToken: vi.fn(),
}));

vi.mock("./newsletter-subscription-client", () => ({
  fetchMyNewsletterSubscriptions: clientMocks.fetchMine,
  subscribeToAuthorNewsletter: clientMocks.subscribe,
  unsubscribeFromAuthorNewsletter: clientMocks.unsubscribe,
  updateAuthorNewsletterCadence: clientMocks.updateCadence,
  fetchMyNewsletterSubscriberCount: clientMocks.subscriberCount,
  unsubscribeNewsletterByToken: clientMocks.unsubscribeByToken,
}));

vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({
  useAuthActorId: () => authState.actorId,
}));

const AUTHOR = "김밤하늘";
const READER = "reader-1";

beforeEach(() => {
  window.localStorage.clear();
  useNewsletterStore.getState().resetForTests();
  authState.actorId = null;
  for (const mock of Object.values(clientMocks)) mock.mockReset();
  clientMocks.fetchMine.mockResolvedValue([]);
  clientMocks.subscriberCount.mockResolvedValue(0);
});

afterEach(() => {
  cleanup();
});

describe("NewsletterSubscribeButton", () => {
  it("게스트가 누르면 구독이 생기지 않는다", () => {
    render(<NewsletterSubscribeButton authorName={AUTHOR} />);
    fireEvent.click(screen.getByRole("button", { name: /작가 소식 표시해 두기/ }));
    expect(useNewsletterStore.getState().subscriptions).toHaveLength(0);
  });

  it("로그인 독자는 구독과 해지를 토글할 수 있다", () => {
    authState.actorId = READER;
    render(<NewsletterSubscribeButton authorName={AUTHOR} />);
    fireEvent.click(screen.getByRole("button", { name: /작가 소식 표시해 두기/ }));
    expect(useNewsletterStore.getState().subscriptions).toHaveLength(1);
    expect(screen.getByRole("button", { name: /이 기기에 구독 표시됨/ }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: /이 기기에 구독 표시됨/ }));
    expect(useNewsletterStore.getState().subscriptions).toHaveLength(0);
  });
});

describe("MyNewslettersPage", () => {
  it("게스트에게는 로그인 유도를 보여준다", () => {
    render(
      <MemoryRouter>
        <MyNewslettersPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "로그인" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "구독 해지" })).toBeNull();
  });

  it("구독 목록에서 바로 해지할 수 있다", () => {
    authState.actorId = READER;
    useNewsletterStore.getState().subscribe(AUTHOR, READER);
    render(
      <MemoryRouter>
        <MyNewslettersPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(AUTHOR)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "구독 해지" }));
    expect(useNewsletterStore.getState().subscriptions).toHaveLength(0);
    expect(screen.getByText("아직 구독 중인 작가가 없어요")).toBeTruthy();
  });
});

describe("NewsletterComposePage", () => {
  it("게스트에게는 로그인 유도를 보여준다", () => {
    render(
      <MemoryRouter>
        <NewsletterComposePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "로그인" })).toBeTruthy();
    expect(screen.queryByLabelText("제목")).toBeNull();
    expect(screen.queryByRole("button", { name: "발송하기" })).toBeNull();
  });

  it("필명을 저장하고 글을 쓰면 미리보기와 발송 이력이 생긴다", async () => {
    authState.actorId = "author-1";
    // 같은 작가 이름으로 구독한 독자가 있어야 발송 가드를 통과한다.
    useNewsletterStore.getState().subscribe(AUTHOR, READER);

    render(
      <MemoryRouter>
        <NewsletterComposePage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("예: 김밤하늘"), { target: { value: AUTHOR } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(useNewsletterStore.getState().penNames["author-1"]).toBe(AUTHOR);
    expect(useNewsletterStore.getState().penName).toBeNull();

    fireEvent.change(screen.getByPlaceholderText("예: 「하늘 고래」 24화 소식"), {
      target: { value: "24화 소식" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("구독자에게 전할 소식을 적어 주세요. 빈 줄로 단락을 나눌 수 있어요."),
      { target: { value: "새 화가 나왔어요.\n\n많이 봐 주세요." } },
    );
    // 미리보기에 제목과 단락이 반영된다.
    expect(screen.getByText("24화 소식")).toBeTruthy();
    expect(screen.getByText("새 화가 나왔어요.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "발송하기" }));
    await waitFor(() => {
      expect(useNewsletterStore.getState().sendHistory).toHaveLength(1);
    });
    const state = useNewsletterStore.getState();
    // 릴레이가 닫힌 동안 로컬 기록은 실발송(sent)이 아니다.
    expect(state.issues[0].status).toBe("recorded-local");
    expect(state.sendHistory[0]).toMatchObject({ issueTitle: "24화 소식", recipientCount: 1 });
    expect(screen.getByText(/발송을 기록했어요/)).toBeTruthy();
  });

  it("발송 어댑터가 예외로 실패하면 무반응 대신 오류 공지를 보여준다", async () => {
    authState.actorId = "author-1";
    useNewsletterStore.getState().subscribe(AUTHOR, READER);
    useNewsletterStore.setState({
      sendIssue: async () => {
        throw new Error("adapter unavailable");
      },
    });

    render(
      <MemoryRouter>
        <NewsletterComposePage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("예: 김밤하늘"), { target: { value: AUTHOR } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    fireEvent.change(screen.getByPlaceholderText("예: 「하늘 고래」 24화 소식"), {
      target: { value: "24화 소식" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("구독자에게 전할 소식을 적어 주세요. 빈 줄로 단락을 나눌 수 있어요."),
      { target: { value: "새 화가 나왔어요." } },
    );

    fireEvent.click(screen.getByRole("button", { name: "발송하기" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/발송 중 문제가 생겼어요/)).toBeTruthy();
    expect(useNewsletterStore.getState().sendHistory).toHaveLength(0);
  });

  it("초안 삭제가 실패하면 무반응 대신 오류 공지를 보여준다", async () => {
    authState.actorId = "author-1";
    useNewsletterStore.getState().subscribe(AUTHOR, READER);
    const draft = useNewsletterStore.getState().createIssue(AUTHOR, {
      title: "지울 초안",
      body: "본문",
    });
    expect(draft).toBeTruthy();
    useNewsletterStore.setState({ deleteIssue: () => false });

    render(
      <MemoryRouter>
        <NewsletterComposePage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByPlaceholderText("예: 김밤하늘"), { target: { value: AUTHOR } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    fireEvent.change(screen.getByRole("combobox", { name: "뉴스레터 작업 선택" }), {
      target: { value: "history" },
    });
    fireEvent.click(screen.getByRole("button", { name: /지울 초안/ }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "초안 삭제" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText(/삭제하지 못했어요/)).toBeTruthy();
    expect(useNewsletterStore.getState().issues).toContainEqual(expect.objectContaining({
      id: draft?.id, title: "지울 초안", body: "본문", status: "draft", ownerId: "author-1",
    }));
    expect(screen.getByLabelText("제목")).toHaveProperty("value", "지울 초안");
  });
});

describe("NewsletterSubscribeButton authorId 서버 구독", () => {
  it("authorId가 있으면 서버 토글 뒤에만 로컬 미러를 바꾼다", async () => {
    authState.actorId = READER;
    clientMocks.subscribe.mockResolvedValue({
      id: "sub-1",
      authorId: "author-9",
      authorDisplayName: AUTHOR,
      cadence: "weekly",
      createdAt: "2027-01-02T00:00:00.000Z",
    });
    clientMocks.unsubscribe.mockResolvedValue(true);
    render(<NewsletterSubscribeButton authorName={AUTHOR} authorId="author-9" />);
    fireEvent.click(screen.getByRole("button", { name: /뉴스레터 구독하기/ }));
    await waitFor(() => {
      expect(useNewsletterStore.getState().subscriptions).toHaveLength(1);
    });
    expect(clientMocks.subscribe).toHaveBeenCalledWith("author-9");
    expect(useNewsletterStore.getState().subscriptions[0]).toMatchObject({
      authorId: "author-9",
      authorName: AUTHOR,
    });
    fireEvent.click(screen.getByRole("button", { name: /뉴스레터 구독 중/ }));
    await waitFor(() => {
      expect(useNewsletterStore.getState().subscriptions).toHaveLength(0);
    });
    expect(clientMocks.unsubscribe).toHaveBeenCalledWith("author-9");
  });

  it("서버 실패 시 로컬 상태를 전환하지 않는다", async () => {
    authState.actorId = READER;
    clientMocks.subscribe.mockRejectedValue(new Error("offline"));
    render(<NewsletterSubscribeButton authorName={AUTHOR} authorId="author-9" />);
    fireEvent.click(screen.getByRole("button", { name: /뉴스레터 구독하기/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(useNewsletterStore.getState().subscriptions).toHaveLength(0);
    expect(
      screen.getByRole("button", { name: /뉴스레터 구독하기/ }).getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("authorId가 없으면 서버를 호출하지 않고 로컬만 토글한다", () => {
    authState.actorId = READER;
    render(<NewsletterSubscribeButton authorName={AUTHOR} />);
    fireEvent.click(screen.getByRole("button", { name: /작가 소식 표시해 두기/ }));
    expect(useNewsletterStore.getState().subscriptions).toHaveLength(1);
    expect(useNewsletterStore.getState().subscriptions[0].authorId).toBeNull();
    expect(clientMocks.subscribe).not.toHaveBeenCalled();
    expect(clientMocks.fetchMine).not.toHaveBeenCalled();
  });
});

describe("MyNewslettersPage 서버·로컬 병합", () => {
  it("서버 구독과 로컬 필명 구독을 출처와 함께 보여주고 서버 해지는 DELETE를 거친다", async () => {
    authState.actorId = READER;
    useNewsletterStore.getState().subscribe("외부작가", READER);
    clientMocks.fetchMine.mockResolvedValue([
      {
        id: "sub-1",
        authorId: "author-9",
        authorDisplayName: "서버작가",
        cadence: "instant",
        createdAt: "2027-01-02T00:00:00.000Z",
      },
    ]);
    clientMocks.unsubscribe.mockResolvedValue(true);
    render(
      <MemoryRouter>
        <MyNewslettersPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("서버작가")).toBeTruthy();
    expect(screen.getByText("외부작가")).toBeTruthy();
    expect(screen.getByTestId("newsletter-item-서버작가").getAttribute("data-source")).toBe("server");
    expect(screen.getByTestId("newsletter-item-외부작가").getAttribute("data-source")).toBe("local");
    const serverItem = screen.getByTestId("newsletter-item-서버작가");
    fireEvent.click(serverItem.querySelector("button") as HTMLButtonElement);
    await waitFor(() => {
      expect(clientMocks.unsubscribe).toHaveBeenCalledWith("author-9");
    });
    await waitFor(() => {
      expect(screen.queryByText("서버작가")).toBeNull();
    });
    expect(screen.getByText("외부작가")).toBeTruthy();
  });
});

describe("NewsletterUnsubscribePage", () => {
  it("페이지를 여는 것만으로는 해지하지 않고 확인 버튼 뒤에만 확정한다", async () => {
    clientMocks.unsubscribeByToken.mockResolvedValue(true);
    render(
      <MemoryRouter initialEntries={["/newsletter/unsubscribe?token=token-value-123456"]}>
        <NewsletterUnsubscribePage />
      </MemoryRouter>,
    );
    expect(clientMocks.unsubscribeByToken).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "구독 해지 확정" }));
    await waitFor(() => {
      expect(clientMocks.unsubscribeByToken).toHaveBeenCalledWith("token-value-123456");
    });
    expect(await screen.findByText("구독을 해지했어요.")).toBeTruthy();
  });

  it("토큰이 없으면 확정 버튼을 열지 않는다", () => {
    render(
      <MemoryRouter initialEntries={["/newsletter/unsubscribe"]}>
        <NewsletterUnsubscribePage />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: "구독 해지 확정" })).toBeNull();
    expect(clientMocks.unsubscribeByToken).not.toHaveBeenCalled();
  });
});
