// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";

import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY } from "./account-data-portability";
import { AuthEntryPage } from "./AuthEntryPage";
import { buildGuestStorageAuditCsv, sanitizeAuthReturnPath } from "./auth-entry-audit";

const mocks = vi.hoisted(() => ({
  session: { data: null, ready: true, status: "unauthenticated", update: async () => null } as SessionContextValue,
}));

vi.mock("@/domains/auth/public/account-auth-form", () => ({
  AuthForm: ({ initialMode }: { readonly initialMode?: "login" | "signup" }) => (
    <div data-testid="auth-form">{initialMode}</div>
  ),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => mocks.session,
}));

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("AuthEntryPage 안전 복귀 경로 검증 및 로컬 작업 점검 CSV", () => {
  it("sanitizeAuthReturnPath가 외부 스킴·이중 슬래시·인증 루프를 차단하고 안전한 내부 경로만 허용한다", () => {
    expect(sanitizeAuthReturnPath("/market/library?newer=1")).toBe("/market/library?newer=1");
    expect(sanitizeAuthReturnPath("//evil.test/phish")).toBeNull();
    expect(sanitizeAuthReturnPath("https://evil.test")).toBeNull();
    expect(sanitizeAuthReturnPath("/auth/login")).toBeNull();
  });

  it("buildGuestStorageAuditCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildGuestStorageAuditCsv("2026-12-05T00:00:00.000Z", "login", "/market/library", [
      { id: "proj-1", title: "=CMD()", kind: "@webtoon", templateId: "+vertical", updatedAt: "2026-12-05" },
    ]);

    expect(csv.startsWith("\uFEFFsection,id,title,kind,templateId,updatedAt\r\n")).toBe(true);
    expect(csv).toContain("localProject,proj-1,'=CMD(),'@webtoon,'+vertical,2026-12-05");
  });

  it("?next= 경로 안내와 브라우저 작업 목록 CSV 다운로드 및 진입 주소 복사를 지원한다", () => {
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
        <AuthEntryPage mode="login" />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("auth-return-destination").textContent).toContain("/market/library");

    const csvBtn = screen.getByTestId("auth-export-local-audit-csv");
    const copyBtn = screen.getByTestId("auth-copy-entry-link");
    expect(csvBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(csvBtn);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(copyBtn.textContent).toContain("주소 복사됨");
  });
});
