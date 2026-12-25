// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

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

beforeEach(() => {
  resetPlazaStore();
  useI18n.setState({ lang: "ko" });
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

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

  it("모집 줄의 바닥 위치 단추는 상세를 열지 않고 해당 모집으로 걷기 요청과 nonce만 갱신한다", () => {
    renderTab();
    const walkBtn = screen.getByTestId("plaza-post-walk-post-other");
    expect(usePlazaStore.getState().walkRequest).toBeNull();

    fireEvent.click(walkBtn);
    const first = usePlazaStore.getState().walkRequest;
    expect(first).toMatchObject({ kind: "post", id: "post-other" });
    expect(first?.nonce).toBeGreaterThan(0);
    expect(usePlazaStore.getState().postView).toBe("list");

    fireEvent.click(walkBtn);
    expect(usePlazaStore.getState().walkRequest?.nonce).toBeGreaterThan(first?.nonce ?? 0);
    expect(usePlazaStore.getState().postView).toBe("list");
  });

  it("서로 다른 2개 이상 분야의 모집이 있으면 분야별 거르기 칩을 보이고, 1개 분야뿐이면 숨긴다", () => {
    const singleZone = renderTab();
    expect(screen.queryByTestId("plaza-posts-zone-filter")).toBeNull();
    singleZone.unmount();

    const posts = [
      fakePost({
        postId: "post-ink",
        mine: true,
        title: "선화 모집",
        slots: [{ slotId: "s-ink", roleCode: "001.003", requiredCount: 3, filledIds: ["u1"], budgetPerCutKrw: 18000, urgent: false }],
      }),
      fakePost({
        postId: "post-bg3d",
        mine: false,
        title: "3D 배경 모집",
        slots: [{ slotId: "s-bg", roleCode: "001.008", requiredCount: 2, filledIds: [], budgetPerCutKrw: 22000, urgent: false }],
      }),
    ];
    const { container } = renderTab({ posts });

    expect(screen.getByTestId("plaza-posts-zone-filter")).toBeTruthy();
    expect(container.querySelectorAll("[data-plaza-post-pips]")).toHaveLength(2);
    const inkRowPips = container.querySelectorAll("[data-plaza-post-row='post-ink'] [data-plaza-post-pips] > span");
    expect(inkRowPips).toHaveLength(3);
    expect(inkRowPips[0]?.className).toContain("bg-good");
    expect(inkRowPips[1]?.className).toContain("border-dashed");

    // 3D·배경 칩 선택 시 해당 모집만 표시
    fireEvent.click(screen.getByTestId("plaza-posts-zone-bg3d-rigging"));
    expect(screen.getByTestId("plaza-posts-zone-bg3d-rigging").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("3D 배경 모집")).toBeTruthy();
    expect(screen.queryByText("선화 모집")).toBeNull();

    // 내 모집으로 바꾸면 선택 분야에 0건이 되므로 분야 필터를 자동 해제하고 내 모집을 보여 준다
    fireEvent.click(screen.getByRole("radio", { name: "내 모집" }));
    expect(screen.getByText("선화 모집")).toBeTruthy();
    expect(screen.queryByTestId("plaza-posts-zone-filter")).toBeNull();

    // 전체로 돌아오면 분야 필터가 풀려 두 모집이 모두 보인다
    fireEvent.click(screen.getByRole("radio", { name: "전체" }));
    expect(screen.getByText("선화 모집")).toBeTruthy();
    expect(screen.getByText("3D 배경 모집")).toBeTruthy();
    expect(screen.getByTestId("plaza-posts-zone-all").getAttribute("aria-pressed")).toBe("true");

    // 내 모집에 속한 분야(선화·인물)를 고른 뒤 내 모집 → 전체로 오가도 숨겨진 분야 필터가 남지 않는다
    fireEvent.click(screen.getByTestId("plaza-posts-zone-character-art"));
    expect(screen.queryByText("3D 배경 모집")).toBeNull();
    fireEvent.keyDown(screen.getByRole("radio", { name: "전체" }), { key: "ArrowRight" });
    expect(screen.queryByTestId("plaza-posts-zone-filter")).toBeNull();
    fireEvent.keyDown(screen.getByRole("radio", { name: "내 모집" }), { key: "ArrowLeft" });
    expect(screen.getByText("선화 모집")).toBeTruthy();
    expect(screen.getByText("3D 배경 모집")).toBeTruthy();
    expect(screen.getByTestId("plaza-posts-zone-all").getAttribute("aria-pressed")).toBe("true");
  });

  it("한 모집에 여러 분야가 있으면 각 분야에서 한 번씩 찾을 수 있다", () => {
    const post = fakePost({
      postId: "post-multi",
      title: "선화와 3D 함께 모집",
      slots: [
        { slotId: "ink-1", roleCode: "001.003", requiredCount: 1, filledIds: [], budgetPerCutKrw: 18000, urgent: false },
        { slotId: "ink-2", roleCode: "001.003", requiredCount: 2, filledIds: [], budgetPerCutKrw: 18000, urgent: false },
        { slotId: "bg3d", roleCode: "001.008", requiredCount: 1, filledIds: [], budgetPerCutKrw: 22000, urgent: false },
      ],
    });
    const { container } = renderTab({ posts: [post] });
    const ink = screen.getByTestId("plaza-posts-zone-character-art");
    const bg3d = screen.getByTestId("plaza-posts-zone-bg3d-rigging");
    expect(ink.textContent).toMatch(/1$/u);
    expect(bg3d.textContent).toMatch(/1$/u);
    for (const chip of [ink, bg3d]) {
      fireEvent.click(chip);
      expect(chip.getAttribute("aria-pressed")).toBe("true");
      expect(container.querySelectorAll('[data-plaza-post-row="post-multi"]')).toHaveLength(1);
      expect(container.querySelector('[data-plaza-post-room-thumb="character-art"]')).toBeTruthy();
    }
  });

  it("영어 모드에서 분야 거르기·자리 핍·바닥 위치 단추에 사용자 콘텐츠 밖 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    const posts = [
      fakePost({
        postId: "post-ink",
        title: "Line art opening",
        slots: [{ slotId: "s-ink", roleCode: "001.003", requiredCount: 2, filledIds: ["u1"], budgetPerCutKrw: 18000, urgent: false }],
      }),
      fakePost({
        postId: "post-bg3d",
        mine: false,
        title: "3D set opening",
        slots: [{ slotId: "s-bg", roleCode: "001.008", requiredCount: 1, filledIds: [], budgetPerCutKrw: 22000, urgent: false }],
      }),
    ];
    const { container } = renderTab({ posts });
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[data-user-content]").forEach((node) => node.remove());
    expect(clone.textContent ?? "").not.toMatch(/[가-힣]/u);
    for (const element of clone.querySelectorAll("[aria-label], [title], [placeholder]")) {
      const value = `${element.getAttribute("aria-label") ?? ""}${element.getAttribute("title") ?? ""}${element.getAttribute("placeholder") ?? ""}`;
      expect(value).not.toMatch(/[가-힣]/u);
    }
  });
});
