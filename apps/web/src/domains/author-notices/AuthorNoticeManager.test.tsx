// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AuthorNoticeManager } from "./AuthorNoticeManager";
import { AuthorNoticeSection } from "./AuthorNoticeSection";
import { useAuthorNoticeStore } from "./author-notice-store";

const copyText = vi.hoisted(() => vi.fn(async (_text: string) => true));
vi.mock("@/shared/lib/copy-text", () => ({ copyText }));

const AUTHOR = "김밤하늘";
const OWNER = "account-a";
const WORK = { id: "series-1", title: "달빛 기사" };

function seedDraft() {
  useAuthorNoticeStore.getState().createNotice(
    AUTHOR,
    { scope: { kind: "work", workId: WORK.id, workTitle: WORK.title }, kind: "hiatus", title: "2주 쉬어요", body: "1월 7일에 돌아올게요." },
    OWNER,
  );
}

function showManager() {
  return render(<AuthorNoticeManager authorName={AUTHOR} actorId={OWNER} works={[WORK]} />);
}

beforeEach(async () => {
  window.localStorage.clear();
  copyText.mockClear();
  copyText.mockResolvedValue(true);
  useI18n.setState({ lang: "ko" });
  await useAuthorNoticeStore.persist.rehydrate();
  useAuthorNoticeStore.getState().resetForTests();
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("작가 공지 화면", () => {
  it("독자에게 보이지 않는다고 먼저 알리고, 저장과 게시를 부풀리지 않는다", () => {
    // 공지는 이 브라우저의 저장소에만 있다. 독자 화면은 독자 자신의 저장소를 읽는다.
    showManager();
    expect(screen.getByText(/독자에게는 보이지 않아요/u)).toBeTruthy();

    fireEvent.change(screen.getByRole("textbox", { name: "제목" }), { target: { value: "2주 쉬어요" } });
    fireEvent.change(screen.getByRole("textbox", { name: "본문" }), { target: { value: "1월 7일에 돌아올게요." } });
    fireEvent.click(screen.getByRole("button", { name: "초안 저장" }));
    expect(screen.getByText("초안을 저장했어요. 이 브라우저에만 남아요.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "내 화면에 보이기" }));
    expect(screen.getByText("이 브라우저의 작품·작가 페이지에 보여요. 독자에게는 아직 보이지 않아요.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/게시했어요|게시 중|독자 페이지에 보여요/u);
  });

  it("독자에게 알릴 수 있게 제목과 본문을 통째로 복사한다", async () => {
    seedDraft();
    showManager();

    fireEvent.click(screen.getByRole("button", { name: "글 복사" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith("2주 쉬어요\n\n1월 7일에 돌아올게요."));
    expect(await screen.findByText("제목과 본문을 복사했어요. 연재처 공지나 SNS에 붙여 넣으세요.")).toBeTruthy();
  });

  it("복사하지 못하면 복사했다고 하지 않는다", async () => {
    copyText.mockResolvedValue(false);
    seedDraft();
    showManager();

    fireEvent.click(screen.getByRole("button", { name: "글 복사" }));
    expect((await screen.findByRole("alert")).textContent).toBe("복사하지 못했어요. «수정»을 눌러 글을 직접 골라 복사해 주세요.");
  });

  it("영어 화면에서도 독자가 보지 못한다고 알린다", () => {
    useI18n.setState({ lang: "en" });
    // 휴재 키트는 한국어 공지문을 만드는 칸이라 작품이 없을 때(칸이 없을 때)의 화면으로 본다.
    render(<AuthorNoticeManager authorName="Moon" actorId={OWNER} works={[]} />);
    expect(screen.getByText(/Readers can't see them/u)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
  });
});

describe("작품·작가 페이지의 공지 칸", () => {
  it("내 화면에 보이는 공지가 독자에게도 보이는 것처럼 보이지 않게 적는다", () => {
    seedDraft();
    const [notice] = useAuthorNoticeStore.getState().notices;
    useAuthorNoticeStore.getState().setNoticeStatus(notice!.id, "published", OWNER);
    render(<AuthorNoticeSection authorName={AUTHOR} workTitle={WORK.title} />);

    const section = screen.getByRole("region", { name: "작가 공지" });
    expect(within(section).getByText("2주 쉬어요")).toBeTruthy();
    expect(section.textContent).toContain("이 브라우저에만 보이는 공지예요.");
  });
});
