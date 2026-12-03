// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shouldAutoFocusAuthPage } from "./auth-autofocus";
import { AuthForm } from "./auth-form";

vi.mock("./google-identity-button", () => ({ GoogleIdentityButton: () => null }));

function stubPointer(fine: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query === "(pointer: fine)" ? fine : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function renderPage(variant: "page" | "dialog" = "page") {
  render(
    <MemoryRouter>
      <AuthForm variant={variant} />
    </MemoryRouter>,
  );
  const email = document.querySelector<HTMLInputElement>('input[name="email"]');
  if (!email) throw new Error("이메일 입력이 없다");
  return email;
}

describe("AuthForm 페이지형 첫 포커스", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("마우스(정밀 포인터)에서는 이메일 입력에 먼저 포커스를 둔다", () => {
    stubPointer(true);
    const email = renderPage();
    expect(document.activeElement).toBe(email);
  });

  it("터치 기기에서는 자동 포커스를 하지 않아 키보드가 로그인 버튼을 가리지 않는다", () => {
    stubPointer(false);
    const email = renderPage();
    expect(document.activeElement).not.toBe(email);
  });

  it("다이얼로그형은 포인터와 상관없이 폼이 직접 포커스하지 않는다(셸 책임)", () => {
    stubPointer(true);
    const email = renderPage("dialog");
    expect(document.activeElement).not.toBe(email);
  });

  it("matchMedia가 없는 환경에서는 자동 포커스를 하지 않는다", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(shouldAutoFocusAuthPage()).toBe(false);
  });
});
