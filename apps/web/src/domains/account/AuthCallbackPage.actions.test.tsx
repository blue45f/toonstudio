// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthCallbackPage } from "./AuthCallbackPage";
import {
  buildOAuthCallbackReceiptCsv,
  sanitizeOAuthReturnPath,
} from "./oauth-callback-receipt";

import type { PropsWithChildren } from "react";

const apiRaw = vi.hoisted(() => vi.fn());
const completeOAuthLogin = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  completeOAuthLogin,
}));

vi.mock("@/shared/navigation/router-link", () => ({
  default: ({ children, href, className }: PropsWithChildren<{ href: string; className?: string }>) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

vi.mock("@/platform/api", () => ({
  api: { raw: apiRaw },
  apiPath: (path: string) => `/api${path}`,
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

function sessionJsonResponse(authenticated: boolean, status = 200): Response {
  return new Response(
    JSON.stringify(
      authenticated
        ? {
            authenticated: true,
            user: {
              id: "oauth-user-9",
              name: "Creator Nine",
            },
          }
        : { authenticated: false, error: "session-expired" },
    ),
    {
      status,
      headers: { "Content-Type": "application/json" },
    },
  );
}

describe("AuthCallbackPage actions and receipt hygiene", () => {
  beforeEach(() => {
    apiRaw.mockReset();
    completeOAuthLogin.mockReset();
    navigate.mockReset();
    globalThis.history.replaceState({}, "", "/auth/callback#session=1");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.history.replaceState({}, "", "/");
  });

  it("allows only safe internal return paths and blocks auth loops", () => {
    expect(sanitizeOAuthReturnPath("/studio")).toBe("/studio");
    expect(sanitizeOAuthReturnPath("/collaborate?view=mine")).toBe("/collaborate?view=mine");
    expect(sanitizeOAuthReturnPath("//untrusted.local/path")).toBeNull();
    expect(sanitizeOAuthReturnPath("/\\untrusted.local")).toBeNull();
    expect(sanitizeOAuthReturnPath("/auth/login")).toBeNull();
    expect(sanitizeOAuthReturnPath("/auth/callback")).toBeNull();
  });

  it("exports UTF-8 BOM CSV without raw exchange tokens and neutralizes formulas", () => {
    const csv = buildOAuthCallbackReceiptCsv({
      checkedAt: "2026-12-06T03:00:00.000Z",
      phase: "done",
      mode: "exchange",
      provider: "session",
      destination: "=CMD()",
    });
    expect(csv.startsWith("\uFEFFfield,value\r\n")).toBe(true);
    expect(csv).toContain("destination,'=CMD()");
    expect(csv).not.toContain("secret-token");
  });

  it("retries transient session failures and completes with sanitized next destination", async () => {
    globalThis.history.replaceState({}, "", "/auth/callback?next=%2Fstudio#session=1");
    apiRaw
      .mockResolvedValueOnce(sessionJsonResponse(false, 503))
      .mockResolvedValueOnce(sessionJsonResponse(true, 200));

    render(<AuthCallbackPage />);

    expect(await screen.findByText("auth.callback.error.failed")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "auth.callback.backToLogin" }).getAttribute("href"),
    ).toBe("/auth/login?next=%2Fstudio");

    const retryButton = screen.getByTestId("auth-callback-retry");
    expect(retryButton.className).toContain("min-h-11");
    await act(async () => {
      fireEvent.click(retryButton);
    });

    await waitFor(() =>
      expect(completeOAuthLogin).toHaveBeenCalledWith(
        expect.objectContaining({ id: "oauth-user-9" }),
      ),
    );
    expect(apiRaw).toHaveBeenCalledTimes(2);

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:callback-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(screen.getByTestId("auth-callback-export-csv"));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
