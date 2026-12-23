// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FeedbackPage } from "../FeedbackPage";
import { withUnsentDraftNotice } from "./feedback-draft-notice";

import type { FeedbackEntry, FeedbackPageResult } from "@toonstudio/contracts/feedback";

import { apiErrorMessage, observeApiResponse } from "@/platform/api-error";
import { useI18n } from "@/shared/lib/i18n";

const mocks = vi.hoisted(() => ({
  state: { userId: "member" as string | null },
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state },
  ),
  useHydrated: () => true,
}));

vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: mocks.post },
  getApiErrorMessage: async (cause: unknown, fallback: string) => apiErrorMessage(cause, fallback),
}));

const KEPT_KO = "입력한 내용은 그대로 유지돼요.";
const KEPT_EN = "What you entered is still here.";
const HANGUL = /[가-힣]/u;

const entry: FeedbackEntry = {
  id: "post-1", category: "bug", title: "필터 적용 후 브러시가 멈춰요", text: "재현되는 문제입니다.",
  tags: [], status: "open", progress: "received", metadata: {}, answeredAt: null,
  createdAt: "2026-09-27T00:00:00.000Z", author: { id: "member", name: "창작자", avatar: "" },
  replyCount: 0, voteCount: 0, viewerVoted: false,
};

function page(): FeedbackPageResult {
  return { contractVersion: 2, items: [entry], hasMore: false, nextCursor: null, canManage: false };
}

/** 실제 플랫폼 오류 모듈이 만드는 읽기(GET) 실패. 읽기에는 입력 보존 문장이 없다. */
async function readFailure() {
  return observeApiResponse(new Response("{}", { status: 503 }), undefined, { method: "GET" });
}

let listFails = false;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  listFails = false;
  mocks.state.userId = "member";
  window.matchMedia = ((query: string) => ({
    matches: true, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  mocks.get.mockImplementation(async (path: string) => {
    if (path.endsWith("/replies")) return [];
    if (listFails) throw await readFailure();
    return page();
  });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

async function refreshFails() {
  listFails = true;
  // 이 시험의 화면은 폰 폭이라 더보기가 아래 시트로 열린다.
  fireEvent.click(screen.getByRole("button", { name: /^(더보기|More)$/u }));
  fireEvent.click(await screen.findByRole("button", { name: /제보 목록 새로고침|Reload the feedback list/u }));
  return screen.findByRole("alert");
}

describe("제보 화면 — 목록 읽기 실패와 '입력한 내용은 그대로 유지돼요'", () => {
  it("(a) 제목을 쓴 채로 목록 새로고침이 실패하면 입력 보존을 알린다", async () => {
    render(<FeedbackPage />);
    await screen.findByRole("button", { name: entry.title });
    fireEvent.change(screen.getByLabelText("제목", { exact: false }), { target: { value: "작성 중인 제보" } });
    const alert = await refreshFails();
    expect(alert.textContent).toContain(`일부 온라인 기능을 일시적으로 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요. 탐색과 로컬 편집은 계속할 수 있어요. ${KEPT_KO}`);
  });

  it("(b) 아무것도 쓰지 않았으면 읽기 실패에 입력 보존 문장이 없다", async () => {
    render(<FeedbackPage />);
    await screen.findByRole("button", { name: entry.title });
    // 공백만 있는 입력은 보내지 않은 글로 치지 않는다.
    fireEvent.change(screen.getByLabelText("제목", { exact: false }), { target: { value: "   " } });
    const alert = await refreshFails();
    expect(alert.textContent).toContain("일부 온라인 기능을 일시적으로 사용할 수 없어요.");
    expect(alert.textContent).not.toContain(KEPT_KO);
  });

  it("(c) 댓글을 쓰던 중이면 목록 새로고침 실패에 입력 보존을 알리고, 지우면 다시 빠진다", async () => {
    render(<FeedbackPage />);
    fireEvent.click(await screen.findByRole("button", { name: entry.title }));
    const comment = await screen.findByRole("textbox", { name: "공개 댓글" });
    fireEvent.change(comment, { target: { value: "저도 같은 증상이에요." } });
    const alert = await refreshFails();
    expect(alert.textContent).toContain(KEPT_KO);
    expect(alert.textContent?.split(KEPT_KO)).toHaveLength(2);

    fireEvent.change(comment, { target: { value: "" } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).not.toContain(KEPT_KO));
  });

  it("(d) 영어 화면에서는 영어 문장으로 알리고 알림에 한글이 없다", async () => {
    act(() => useI18n.setState({ lang: "en" }));
    render(<FeedbackPage />);
    await screen.findByRole("button", { name: entry.title });
    fireEvent.change(screen.getByLabelText("Title", { exact: false }), { target: { value: "Draft title" } });
    const alert = await refreshFails();
    expect(alert.textContent).toContain(`Some online features are temporarily unavailable. Please try again shortly — browsing and local editing still work. ${KEPT_EN}`);
    expect(alert.textContent).not.toMatch(HANGUL);
  });
});

describe("withUnsentDraftNotice", () => {
  it("(e) 이미 입력 보존 문장이 붙은 쓰기 실패 문구에는 두 번 붙이지 않는다", async () => {
    const write = await observeApiResponse(new Response("{}", { status: 503 }), undefined, { method: "POST" });
    const message = write?.message ?? "";
    expect(message).toContain(KEPT_KO);
    expect(withUnsentDraftNotice(message, true)).toBe(message);
    expect(withUnsentDraftNotice(message, true).split(KEPT_KO)).toHaveLength(2);
  });

  it("초안이 없거나 문구가 비어 있으면 그대로 둔다", () => {
    expect(withUnsentDraftNotice("목록을 불러오지 못했어요.", false)).toBe("목록을 불러오지 못했어요.");
    expect(withUnsentDraftNotice("", true)).toBe("");
  });
});
