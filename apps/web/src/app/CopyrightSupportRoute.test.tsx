// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { RouteScrollRestoration } from "./RouteScrollRestoration";

import { CopyrightPage } from "@/domains/legal/CopyrightPage";
import { SupportPage } from "@/domains/legal/SupportPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ status: "unauthenticated" }) }));

it("권리 문의 안내에서 해당 절차와 로그인 전 비공개 문의 영역으로 초점을 옮긴다", async () => {
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  window.history.replaceState(null, "", "/copyright");
  try {
    render(
      <BrowserRouter>
        <RouteScrollRestoration />
        <Routes>
          <Route path="/copyright" element={<CopyrightPage />} />
          <Route path="/support" element={<SupportPage />} />
        </Routes>
      </BrowserRouter>,
    );

    const shortcut = screen.getByRole("link", { name: "삭제·정정 요청" });
    expect(shortcut.getAttribute("href")).toBe("#copyright-section-takedown");
    fireEvent.click(shortcut);
    const requestSection = document.getElementById("copyright-section-takedown");
    if (!requestSection) throw new Error("저작권 접수 절차 영역이 없습니다.");
    // 같은 화면 안의 바로가기는 브라우저가 주소를 바꾼 뒤에 초점이 따라온다.
    await waitFor(() => expect(document.activeElement).toBe(requestSection));
    expect(window.location.hash).toBe("#copyright-section-takedown");
    expect(requestSection.getAttribute("tabindex")).toBe("-1");

    const privateSupport = within(requestSection).getByRole("link", { name: "비공개 문의 열기" });
    expect(privateSupport.getAttribute("href")).toBe("/support#support-chat");
    fireEvent.click(privateSupport);
    const supportSection = screen.getByRole("region", { name: "1:1 상담" });
    await waitFor(() => expect(document.activeElement).toBe(supportSection));
    expect(supportSection.getAttribute("tabindex")).toBe("-1");
    expect(within(supportSection).getByRole("link", { name: "로그인하고 상담" }).getAttribute("href")).toBe("/auth/login");
  } finally {
    cleanup();
    window.history.replaceState(null, "", "/");
    if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScrollIntoView);
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});
