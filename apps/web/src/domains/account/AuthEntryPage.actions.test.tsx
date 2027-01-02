// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";

import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY } from "./account-data-portability";
import { AUTH_RETURN_NEXT_STORAGE_KEY, AuthEntryPage } from "./AuthEntryPage";
import { buildGuestStorageAuditCsv, sanitizeAuthReturnPath } from "./auth-entry-audit";

const mocks = vi.hoisted(() => ({
  session: { data: null, ready: true, status: "unauthenticated", update: async () => null } as SessionContextValue,
}));

vi.mock("@/domains/auth/public/account-auth-form", () => ({
  AuthForm: ({
    initialMode,
    onSignedIn,
  }: {
    readonly initialMode?: "login" | "signup";
    readonly onSignedIn?: () => void;
  }) => (
    <div data-testid="auth-form">
      <span>{initialMode}</span>
      <button type="button" data-testid="mock-complete-signin" onClick={onSignedIn}>
        complete
      </button>
    </div>
  ),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => mocks.session,
}));

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="auth-location">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
  mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("AuthEntryPage 안전 복귀 경로 검증 및 로컬 작업 점검 CSV", () => {
  it("sanitizeAuthReturnPath가 외부 스킴·이중 슬래시·인증 루프를 차단하고 안전한 내부 경로만 허용한다", () => {
    expect(sanitizeAuthReturnPath("/market/library?newer=1#top")).toBe("/market/library?newer=1#top");
    expect(sanitizeAuthReturnPath("/a/../market/library")).toBe("/market/library");
    expect(sanitizeAuthReturnPath("//evil.test/phish")).toBeNull();
    expect(sanitizeAuthReturnPath("/\\evil.test")).toBeNull();
    expect(sanitizeAuthReturnPath("/market\r\n/evil")).toBeNull();
    expect(sanitizeAuthReturnPath("/market\t/evil")).toBeNull();
    expect(sanitizeAuthReturnPath("/market\0/evil")).toBeNull();
    expect(sanitizeAuthReturnPath("https://evil.test")).toBeNull();
    expect(sanitizeAuthReturnPath("/auth/login")).toBeNull();
    expect(sanitizeAuthReturnPath("/x/../auth/login")).toBeNull();
    expect(sanitizeAuthReturnPath("/a/..//evil.test")).toBeNull();
    expect(sanitizeAuthReturnPath("/.//evil.test")).toBeNull();
  });

  it("buildGuestStorageAuditCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildGuestStorageAuditCsv("2026-12-05T00:00:00.000Z", "login", "/market/library", [
      { id: "proj-1", title: "=CMD()", kind: "@webtoon", templateId: "+vertical", updatedAt: "2026-12-05" },
    ]);

    expect(csv.startsWith("\uFEFFsection,id,title,kind,templateId,updatedAt\r\n")).toBe(true);
    expect(csv).toContain("localProject,proj-1,'=CMD(),'@webtoon,'+vertical,2026-12-05");
  });

  it("?next= 경로 안내와 브라우저 작업 목록 CSV 다운로드 및 진입 주소 복사를 지원한다", async () => {
    window.localStorage.setItem(
      STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY,
      JSON.stringify({ projects: [{ id: "p-1", title: "1화 콘티", kind: "webtoon" }] }),
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:auth-audit-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/auth/login?next=%2Fmarket%2Flibrary"]}>
        <Routes>
          <Route path="/auth/login" element={<><AuthEntryPage mode="login" /><LocationProbe /></>} />
          <Route path="/market/library" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("auth-return-destination").textContent).toContain("/market/library");
    expect(window.sessionStorage.getItem(AUTH_RETURN_NEXT_STORAGE_KEY)).toBe("/market/library");

    // CSV·주소 복사는 닫힌 단일 깊이 <details> 안에 있다.
    const disclosure = screen.getByTestId("auth-guest-options-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    disclosure.open = true;

    fireEvent.click(screen.getByRole("button", { name: "작업 목록 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "주소 복사" }));
    expect(writeText).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "복사됨" })).toBeTruthy();
    });

    // 로그인 완료 시 안전한 next 경로로 자동 이동하고 sessionStorage 키를 비운다
    fireEvent.click(screen.getByTestId("mock-complete-signin"));
    await waitFor(() => expect(screen.getByTestId("auth-location").textContent).toBe("/market/library"));
    expect(window.sessionStorage.getItem(AUTH_RETURN_NEXT_STORAGE_KEY)).toBeNull();
  });
});
