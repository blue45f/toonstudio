// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CommunityEventsPage } from "./CommunityEventsPage";
import * as clipboard from "@/shared/lib/copy-text";
import { useToastStore } from "@/shared/lib/toast-store";

vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: { userId: string | null }) => unknown) => select({ userId: null }),
}));
vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));
vi.mock("./components/community-events-board", () => ({
  CommunityEventsBoard: () => <div data-testid="event-board">행사 일정</div>,
}));
vi.mock("./components/fan-cafe-panel", () => ({
  FanCafePanel: () => <div data-testid="event-feed" />,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="events-location">{`${loc.pathname}${loc.search}`}</output>;
}

afterEach(() => { cleanup(); useToastStore.setState({ toasts: [] }); vi.restoreAllMocks(); });

describe("CommunityEventsPage 행사 유형 프리셋 및 안전 양식 복사", () => {
  it("행사 글 양식을 미리 보고 복사 실패 시 직접 고를 수 있는 안전 문구를 남긴다", async () => {
    vi.spyOn(clipboard, "copyText").mockResolvedValue(false);
    render(
      <MemoryRouter initialEntries={["/community/events?format=meetup&return=local#fan-cafe-composer"]}>
        <CommunityEventsPage />
      </MemoryRouter>,
    );
    const preview = screen.getByText("행사 글 양식").closest("details");
    expect(preview?.open).toBe(true);
    expect(preview?.querySelectorAll(".event-template li")).toHaveLength(4);
    expect(preview?.textContent).toContain("공식 신청 폼 링크");
    fireEvent.click(screen.getByTestId("community-events-copy-template-btn"));
    const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: /직접 복사하세요/u });
    expect(field.readOnly).toBe(true);
    expect(field.value).toContain("개인 연락처 비공개");
    expect(useToastStore.getState().toasts.map((item) => item.message)).not.toContain("양식 복사됨");
    fireEvent.click(screen.getByTestId("community-events-format-online-ama"));
    expect(screen.queryByRole("textbox", { name: /직접 복사하세요/u })).toBeNull();
    expect(screen.getByText(/사전 질문 마감/u)).toBeTruthy();
  });

  it("?format= URL 동기화와 필수 항목 안전 양식·링크 복사를 44px 터치 타깃으로 제공한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/community/events?format=exhibition"]}>
        <CommunityEventsPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const exBtn = screen.getByTestId("community-events-format-exhibition");
    expect(exBtn.className).toContain("min-h-11");
    expect(exBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("community-events-copy-template-btn"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("[전시·배포전]");
    await waitFor(() => expect(useToastStore.getState().toasts.map((item) => item.message)).toContain("양식 복사됨"));

    fireEvent.click(screen.getByTestId("community-events-format-online-ama"));
    expect(screen.getByTestId("events-location").textContent).toBe("/community/events?format=online-ama");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "게시판 링크 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[1]?.[0]).toContain("/community/events?format=online-ama");
  });
});
