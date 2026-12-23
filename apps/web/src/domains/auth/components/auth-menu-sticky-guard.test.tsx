// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthMenu } from "./auth-menu";
import { AuthModal } from "./auth-modal";

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  signIn: vi.fn(),
  signOut: vi.fn(async () => undefined),
  useSession: () => ({
    status: "authenticated",
    data: {
      user: {
        id: "user-1",
        name: "웹툰작가",
        email: "artist@toonstudio.cloud",
        image: null,
        role: "USER",
      },
      expires: "2099-01-01T00:00:00.000Z",
    },
  }),
}));

vi.mock("@/domains/admin/public/admin-client", () => ({
  adminFetch: vi.fn(() => Promise.reject(new Error("not admin"))),
}));

vi.mock("@/shared/navigation/router-link", () => {
  const Link = ({ children, href, ...props }: { children: ReactNode; href: string } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>{children}</a>
  );
  return { default: Link, Link };
});

vi.mock("./google-identity-button", () => ({
  GoogleIdentityButton: () => null,
}));

vi.mock("@/shared/lib/i18n", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n")>();
  return {
    ...actual,
    useLocale: () => "ko" as const,
  };
});

describe("스크롤 상태 계정 메뉴 · 로그인 모달 상단 고정 보호", () => {
  beforeEach(() => {
    document.body.removeAttribute("data-scroll-locked");
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } })),
    );
  });

  afterEach(() => {
    cleanup();
    document.body.removeAttribute("data-scroll-locked");
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("로그인된 계정 메뉴를 열어도 Radix body scroll lock을 걸지 않아 sticky 헤더를 유지한다", async () => {
    render(<AuthMenu />);
    const trigger = screen.getByRole("button", { name: "계정 메뉴" });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByRole("menu")).toBeTruthy();
    });
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });

  it("로그인 모달 초기 포커스 이동은 preventScroll: true로 창 스크롤 점프를 막는다", async () => {
    const focusSpy = vi.spyOn(HTMLElement.prototype, "focus");
    render(<AuthModal onClose={vi.fn()} />);

    await waitFor(() => {
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    });
  });

  it("globals.css는 body 잠금 시 html overflow-x: clip을 풀어 sticky 상단 바가 밀리지 않게 유지한다", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../../../app/styles/globals.css"), "utf8");
    const guard = css.indexOf("html[data-body-scroll-locked] {\n  overflow-x: visible;");
    expect(guard).toBeGreaterThan(0);
    // 뒤에 실리는 시트의 `html { overflow-x: clip }`은 레이어 밖이다. 가드가 @layer 안에 있으면 진다.
    const before = css.slice(0, guard).replace(/\/\*[\s\S]*?\*\//gu, "");
    expect(before.split("{").length).toBe(before.split("}").length);
    expect(readFileSync(resolve(import.meta.dirname, "../../../app/main.tsx"), "utf8")).toContain("\nmirrorBodyScrollLock();\n");
    expect(css).toContain('html[style*="overflow: hidden"] > body');
  });
});
