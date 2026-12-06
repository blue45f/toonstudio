// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthCallbackPage } from "./AuthCallbackPage";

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
  default: ({ children, href }: PropsWithChildren<{ href: string }>) => (
    <a href={href}>{children}</a>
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

function sessionResponse(authenticated: boolean): Response {
  return new Response(
    JSON.stringify(
      authenticated
        ? {
            authenticated: true,
            user: {
              id: "google-user-1",
              name: "Google User",
              email: "artist@example.test",
              image: null,
              role: "user",
            },
          }
        : { authenticated: false, user: null },
    ),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

describe("AuthCallbackPage server-issued session completion", () => {
  beforeEach(() => {
    apiRaw.mockReset();
    completeOAuthLogin.mockReset();
    navigate.mockReset();
    globalThis.history.replaceState({}, "", "/auth/callback#session=1");
  });

  afterEach(() => {
    cleanup();
    globalThis.history.replaceState({}, "", "/");
  });

  it("loads the public user from the HttpOnly-cookie session marker", async () => {
    apiRaw.mockResolvedValueOnce(sessionResponse(true));

    render(<AuthCallbackPage />);

    expect(screen.getByText("auth.callback.message.working")).toBeTruthy();
    await waitFor(() => expect(completeOAuthLogin).toHaveBeenCalledWith(
      expect.objectContaining({ id: "google-user-1" }),
    ));
    expect(apiRaw).toHaveBeenCalledExactlyOnceWith("/api/auth/session", {
      method: "GET",
      cache: "no-store",
      throwHttpErrors: false,
    });
    expect(screen.getByText("auth.callback.message.done")).toBeTruthy();
    // 상태 메시지가 페이지의 유일한 제목(h1)으로도 읽혀야 한다.
    expect(screen.getByRole("heading", { name: "auth.callback.message.done" })).toBeTruthy();
    expect(screen.queryByText("auth.callback.error.failed")).toBeNull();
  });


  it("returns an explicit account link callback to security settings", async () => {
    globalThis.history.replaceState({}, "", "/auth/callback#linked=github");
    apiRaw.mockResolvedValueOnce(sessionResponse(true));

    render(<AuthCallbackPage />);

    await waitFor(() => expect(completeOAuthLogin).toHaveBeenCalledWith(
      expect.objectContaining({ id: "google-user-1" }),
    ));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(
      "/settings#account-security",
      { replace: true },
    ));
  });

  it("shows a way back to sign-in when completion takes too long", async () => {
    vi.useFakeTimers();
    try {
      apiRaw.mockReturnValue(new Promise(() => undefined));

      render(<AuthCallbackPage />);

      expect(screen.getByText("auth.callback.message.working")).toBeTruthy();
      expect(screen.queryByText("auth.callback.slowHelp")).toBeNull();

      await act(async () => {
        vi.advanceTimersByTime(6000);
      });

      expect(screen.getByText("auth.callback.slowHelp")).toBeTruthy();
      expect(
        screen.getByRole("link", { name: "auth.callback.backToLogin" }).getAttribute("href"),
      ).toBe("/auth/login");
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails closed when the marker has no authenticated cookie session", async () => {
    apiRaw.mockResolvedValueOnce(sessionResponse(false));

    render(<AuthCallbackPage />);

    expect(await screen.findByText("auth.callback.error.failed")).toBeTruthy();
    expect(completeOAuthLogin).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("restores a sanitized pending return path after OAuth session completion", async () => {
    window.sessionStorage.setItem("toonstudio:auth-return-next", "/studio/canvas");
    apiRaw.mockResolvedValueOnce(sessionResponse(true));

    render(<AuthCallbackPage />);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/studio/canvas", { replace: true }));
    expect(window.sessionStorage.getItem("toonstudio:auth-return-next")).toBeNull();
  });
});
