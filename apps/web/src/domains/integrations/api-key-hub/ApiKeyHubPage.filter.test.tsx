// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  browserStudioFalSessionStorage,
  saveStudioFalApiKey,
} from "@/domains/creator/public/studio-lora-fal-key";
import {
  browserNewsletterSessionStorage,
  saveNewsletterResendApiKey,
} from "@/domains/newsletter/public/newsletter-mail-key";

import { ApiKeyHubPage } from "./ApiKeyHubPage";

function renderHub() {
  return render(
    <MemoryRouter initialEntries={["/settings/api-keys"]}>
      <ApiKeyHubPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  globalThis.sessionStorage?.clear();
});

afterEach(cleanup);

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

function chooseMore(name: string) {
  openMore();
  fireEvent.click(screen.getByRole(/^(?:연결됨만|미연결만)$/u.test(name) ? "menuitemcheckbox" : "menuitem", { name }));
}

describe("ApiKeyHubPage 연결 상태 필터 및 세션 키 원클릭 비우기", () => {
  it("연결됨만·미연결만 필터 전환으로 칩 목록을 좁히고 44px(min-h-11) 터치 규격을 지킨다", () => {
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "fal-session-token-12345");
    renderHub();

    expect(screen.getByText("내 서비스 키(BYOK) 4개 중 1개 연결됨")).toBeTruthy();

    chooseMore("연결됨만");
    expect(screen.getByRole("link", { name: /fal\.ai 키\s*연결됨/u })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Unsplash 키/u })).toBeNull();
    // 걸러 둔 상태는 메뉴 밖에도 보이고, 그 자리에서 바로 푼다.
    const reset = screen.getByTestId("api-key-hub-filter-reset");
    expect(reset.textContent).toContain("연결됨만");
    expect(reset.className).toContain("min-h-11");

    chooseMore("미연결만");
    expect(screen.getByTestId("api-key-hub-filter-reset").textContent).toContain("미연결만");
    expect(screen.queryByRole("link", { name: /fal\.ai 키\s*연결됨/u })).toBeNull();
    expect(screen.getByRole("link", { name: /Unsplash 키\s*미연결/u })).toBeTruthy();

    fireEvent.click(screen.getByTestId("api-key-hub-filter-reset"));
    expect(screen.getByRole("link", { name: /fal\.ai 키\s*연결됨/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Unsplash 키\s*미연결/u })).toBeTruthy();
    expect(screen.queryByTestId("api-key-hub-filter-reset")).toBeNull();
  });

  it("현재 탭 세션 키 모두 비우기 버튼으로 저장된 세션 키를 한 번에 지우고 연결 상태를 0개로 갱신한다", () => {
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "fal-session-token-12345");
    saveNewsletterResendApiKey(browserNewsletterSessionStorage(), "re_session_token_67890");
    renderHub();

    expect(screen.getByText("내 서비스 키(BYOK) 4개 중 2개 연결됨")).toBeTruthy();
    chooseMore("현재 탭 키 모두 비우기");
    expect(screen.getByText("내 서비스 키(BYOK) 4개 중 0개 연결됨")).toBeTruthy();
    expect(screen.getByText("현재 탭에 저장된 세션 키를 모두 비웠어요.")).toBeTruthy();
    openMore();
    expect(screen.queryByRole("menuitem", { name: "현재 탭 키 모두 비우기" })).toBeNull();
  });
});

describe("ApiKeyHubPage 발급 그룹 필터 경계", () => {
  it("연결 상태 필터를 걸어도 발급 그룹 타일은 남는다", () => {
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "fal-session-token-12345");
    renderHub();
    chooseMore("연결됨만");
    expect(screen.queryByRole("link", { name: /Unsplash 키/u })).toBeNull();
    expect(screen.getByRole("link", { name: /개발자 API 키 \(베타\)/u })).toBeTruthy();
    chooseMore("미연결만");
    expect(screen.getByRole("link", { name: /개발자 API 키 \(베타\)/u })).toBeTruthy();
  });
});
