// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlazaPostsTab } from "./PlazaPostsTab";
import type { PlazaPostsTabProps } from "./PlazaPostsTab";
import { fakePost } from "./plaza-shell.test-fixtures";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";

const publishMock = vi.hoisted(() => vi.fn<(input: unknown) => Promise<string | null>>(() => Promise.resolve(null)));
vi.mock("./use-plaza-board-bridge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./use-plaza-board-bridge")>()),
  publishPlazaOpeningToBoard: publishMock,
}));
vi.mock("./PlazaProgress", () => ({ PlazaProgress: () => <div data-testid="plaza-progress" /> }));
vi.mock("./PlazaRolePicker", () => ({
  PlazaRolePicker: (props: { onChange: (code: string) => void }) => (
    <button type="button" onClick={() => props.onChange("001.003")}>pick-role</button>
  ),
}));

function renderTab(overrides: Partial<PlazaPostsTabProps> = {}) {
  const props: PlazaPostsTabProps = {
    posts: [fakePost(), fakePost({ postId: "post-other", mine: false, title: "남의 모집", studioName: "스튜디오 하늘" })],
    people: [],
    actor: { userId: "me-1", displayName: "나작가" },
    self: { visible: false, roleCode: null, availability: null, tools: [], cutRateKrw: undefined },
    liveness: "live",
    primaryId: "post-open",
    assignedToMe: [],
    onPost: vi.fn(() => Promise.resolve()),
    onRetry: vi.fn(() => Promise.resolve()),
    onDiscard: vi.fn(),
    onHide: vi.fn(),
    onTalkAboutPost: vi.fn(),
    onCurrentStepChange: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<PlazaPostsTab {...props} />) };
}

beforeEach(() => resetPlazaStore());
afterEach(() => cleanup());

describe("PlazaPostsTab", () => {
  it("목록 머리에 서버 순서 안내, 내 모집 거르기 아래 기기 한정 안내", () => {
    renderTab();
    expect(screen.getByText("서버에 올라온 순서예요")).toBeTruthy();
    expect(document.querySelectorAll("[data-plaza-post-room-thumb]").length).toBe(2);
    fireEvent.click(screen.getByRole("radio", { name: "내 모집" }));
    expect(screen.getByText(/이 기기에서 올린 모집만 보여요/)).toBeTruthy();
    expect(screen.queryByText("남의 모집")).toBeNull();
  });

  it("숨기기는 그 자리에 '서버에서 지운 건 아니에요'를 남긴다", () => {
    const { props, rerender } = renderTab();
    fireEvent.click(screen.getByRole("button", { name: "목록에서 숨기기" }));
    expect(props.onHide).toHaveBeenCalledWith("post-mine");
    rerender(<PlazaPostsTab {...props} posts={props.posts.filter((post) => post.postId !== "post-mine")} />);
    expect(screen.getByText(/서버에서 지운 건 아니에요/)).toBeTruthy();
  });

  it("남의 모집 상세엔 고르기 단추 0, 내 직군이 맞으면 말 걸기", () => {
    const { props } = renderTab({ self: { visible: true, roleCode: "001.003", availability: "now", tools: ["clip-studio-ex"], cutRateKrw: 15000 } });
    fireEvent.click(screen.getByText("남의 모집"));
    expect(screen.queryByRole("button", { name: "이 자리 고르기" })).toBeNull();
    expect(screen.getByText("스튜디오 하늘")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "말 걸기" }));
    expect(props.onTalkAboutPost).toHaveBeenCalledWith("post-other", "s1");
  });

  it("내 모집 상세에서 고르기는 aria-pressed 이고 사람 탭으로 옮긴다", () => {
    renderTab();
    fireEvent.click(screen.getByText("주간 액션물 선화 대타"));
    const pick = screen.getByRole("button", { name: "이 자리 고르기" });
    expect(pick.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pick);
    expect(usePlazaStore.getState()).toMatchObject({ paneTab: "people", selectedSlotId: "s1" });
  });

  it("폼: 제목 1자·금액 4,000원은 막고, 장르 '정하지 않음'은 빈 값으로 보낸다", async () => {
    const { props } = renderTab({ primaryId: "post-submit" });
    act(() => usePlazaStore.getState().openComposer(null));
    expect(screen.getByText("광장에 올라가요")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "가" } });
    fireEvent.change(screen.getByLabelText("컷당 금액"), { target: { value: "4000" } });
    fireEvent.click(screen.getByText("pick-role"));
    fireEvent.click(screen.getByRole("button", { name: "모집 올리기" }));
    expect(props.onPost).not.toHaveBeenCalled();
    expect(screen.getByText("제목을 두 글자 이상 써 주세요")).toBeTruthy();
    expect(screen.getByText("컷당 5,000원부터 올릴 수 있어요")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "로판 원고 꾸미기" } });
    fireEvent.change(screen.getByLabelText("컷당 금액"), { target: { value: "16000" } });
    expect(screen.getByRole("radio", { name: "정하지 않음" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "모집 올리기" }));
    await waitFor(() => expect(props.onPost).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(props.onPost).toHaveBeenCalledWith({ title: "로판 원고 꾸미기", roleCode: "001.003", genre: null, budgetPerCutKrw: 16000, urgent: false });
    expect(document.querySelectorAll('[data-plaza-primary="true"]').length).toBeLessThanOrEqual(1);
  });

  it("실패한 모집 줄은 다시 보내기·지우기, 늦은 줄은 다시 보내기 없이 기다림 문구", () => {
    renderTab({ posts: [fakePost({ postId: "f", sync: "failed", provenance: "local" }), fakePost({ postId: "s", sync: "slow", provenance: "local", title: "늦은 모집" })] });
    expect(screen.getByText("아직 서버에 올라가지 않았어요")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "다시 보내기" })).toHaveLength(1);
    expect(screen.getByText("응답을 기다리는 중이에요")).toBeTruthy();
  });

  it("손님 초안은 '초안 · 나만 보여요'와 로그인하고 올리기", () => {
    renderTab({ actor: { userId: null, displayName: null }, posts: [fakePost({ provenance: "local", sync: "pending" })] });
    expect(screen.getByText("초안 · 나만 보여요")).toBeTruthy();
    expect(screen.getByRole("button", { name: "로그인하고 올리기" })).toBeTruthy();
  });

  it("서버가 응답하지 않으면 빈 문구를 섞지 않되 6개 분야 빠른 작성 카드는 유지한다", () => {
    renderTab({ posts: [], liveness: "down" });
    expect(screen.queryByText("아직 올라온 모집이 없어요.")).toBeNull();
    expect(screen.getByTestId("plaza-posts-empty-atelier")).toBeTruthy();
    expect(screen.getByTestId("plaza-empty-compose-zone-story-directing")).toBeTruthy();
  });

  it("폼 맨 윗줄은 게시판 함께 올리기 선택에 따라 올라가는 곳을 말한다(한 화면에서 정반대 말 0)", () => {
    renderTab({ primaryId: "post-submit" });
    act(() => usePlazaStore.getState().openComposer(null));
    const where = () => document.querySelector("[data-plaza-compose-where]")?.textContent;
    expect(where()).toBe("광장에 올라가요");
    fireEvent.click(screen.getByTestId("plaza-sync-board-checkbox"));
    expect(where()).toBe("광장과 공고 게시판에 함께 올라가요");
    expect(document.body.textContent).not.toContain("공고 게시판과는 따로예요");
  });

  it("게시판에 올리지 못하면 광장에도 올리지 않고 그 자리에서 알린다(반만 올라간 채 조용히 넘어가지 않는다)", async () => {
    publishMock.mockResolvedValueOnce(null);
    const { props } = renderTab({ primaryId: "post-submit" });
    act(() => usePlazaStore.getState().openComposer(null));
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "로판 원고 꾸미기" } });
    fireEvent.click(screen.getByText("pick-role"));
    fireEvent.click(screen.getByTestId("plaza-sync-board-checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "모집 올리기" }));
    const alert = await screen.findByRole("alert", {}, { timeout: 5000 });
    expect(alert.textContent).toContain("공고 게시판에 올리지 못했어요");
    expect(publishMock).toHaveBeenCalledTimes(1);
    expect(props.onPost).not.toHaveBeenCalled();
    expect(document.querySelector("[data-plaza-composer]")).not.toBeNull();

    publishMock.mockResolvedValueOnce("board-1");
    fireEvent.click(screen.getByRole("button", { name: "모집 올리기" }));
    await waitFor(() => expect(props.onPost).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(props.onPost).toHaveBeenCalledWith(expect.objectContaining({ collaborationPostId: "board-1" }));
  });
});
