// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MessageRequestPage } from "./MessageRequestPage";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId: () => "me",
  useSession: () => ({
    data: { user: { id: "me", name: "나" } },
    ready: true,
    status: "authenticated",
    update: async () => null,
  }),
}));

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));

vi.mock("@/platform/messaging-client", () => ({
  messagingClient: {
    createRequest: vi.fn().mockResolvedValue({ thread: { id: "t-new" } }),
  },
}));

vi.mock("@/platform/api", () => ({
  getApiErrorMessage: async (_cause: unknown, fallback: string) => fallback,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

function LocationOut() {
  return <output data-testid="request-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MessageRequestPage starter templates, category URL sync & external URL guard", () => {
  it("hydrates and syncs category query, populates starter template, and strips external URLs", () => {
    render(
      <MemoryRouter initialEntries={["/messages/new?to=creator-7&name=별빛작가&contextType=work&contextLabel=은하수연대기"]}>
        <Routes>
          <Route path="/messages/new" element={<><MessageRequestPage /><LocationOut /></>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByLabelText("협업 제안"));
    expect(screen.getByTestId("request-url").textContent).toContain("category=collaboration");

    fireEvent.click(screen.getByTestId("message-request-template-0"));
    const textarea = screen.getByPlaceholderText(/간단한 소개와 연락 목적을 적어 주세요/) as HTMLTextAreaElement;
    expect(textarea.value).toContain("별빛작가");
    expect(textarea.value).toContain("은하수연대기");

    fireEvent.change(textarea, {
      target: { value: "포트폴리오 공유합니다 https://example.com/portfolio 확인 부탁드려요" },
    });
    expect(screen.getByTestId("message-request-link-warning")).toBeTruthy();

    fireEvent.click(screen.getByTestId("message-request-strip-links"));
    expect(textarea.value).not.toContain("https://");
    expect(screen.queryByTestId("message-request-link-warning")).toBeNull();
  });
});
