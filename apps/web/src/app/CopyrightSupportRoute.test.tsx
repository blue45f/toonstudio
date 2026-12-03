// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { RouteScrollRestoration } from "./RouteScrollRestoration";

import { CopyrightPage } from "@/domains/legal/CopyrightPage";
import { SupportPage } from "@/domains/legal/SupportPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ status: "unauthenticated" }) }));

it("권리 문의 안내에서 해당 절차와 로그인 전 비공개 문의 영역으로 초점을 옮긴다", () => {
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  try {
    render(
      <MemoryRouter initialEntries={["/copyright"]}>
        <RouteScrollRestoration />
        <Routes>
          <Route path="/copyright" element={<CopyrightPage />} />
          <Route path="/support" element={<SupportPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const procedure = screen.getByRole("navigation", { name: "권리 문의 안내" });
    const shortcut = within(procedure).getByRole("link", { name: "삭제·정정 요청 안내" });
    expect(shortcut.getAttribute("href")).toBe("/copyright#copyright-section-takedown");
    fireEvent.click(shortcut);
    const requestSection = document.getElementById("copyright-section-takedown");
    if (!requestSection) throw new Error("저작권 접수 절차 영역이 없습니다.");
    expect(document.activeElement).toBe(requestSection);
    expect(requestSection.getAttribute("tabindex")).toBe("-1");

    const privateSupport = within(requestSection).getByRole("link", { name: "비공개 문의 열기" });
    expect(privateSupport.getAttribute("href")).toBe("/support#support-chat");
    fireEvent.click(privateSupport);
    const supportSection = screen.getByRole("region", { name: "AI 고객센터 · 1:1 채팅 문의" });
    expect(document.activeElement).toBe(supportSection);
    expect(supportSection.getAttribute("tabindex")).toBe("-1");
    expect(within(supportSection).getByRole("link", { name: "로그인하고 상담 시작하기" }).getAttribute("href")).toBe("/auth/login");
  } finally {
    cleanup();
    if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView);
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});
