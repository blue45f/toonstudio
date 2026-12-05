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

describe("ApiKeyHubPage 연결 상태 필터 및 세션 키 원클릭 비우기", () => {
  it("연결됨만·미연결만 필터 전환으로 칩 목록을 좁히고 44px(min-h-11) 터치 규격을 지킨다", () => {
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "fal-session-token-12345");
    renderHub();

    expect(screen.getByText("4개 중 1개 연결됨")).toBeTruthy();

    const filterAll = screen.getByTestId("api-key-hub-filter-all");
    const filterConnected = screen.getByTestId("api-key-hub-filter-connected");
    const filterUnconnected = screen.getByTestId("api-key-hub-filter-unconnected");
    expect(filterAll.className).toContain("min-h-11");
    expect(filterConnected.className).toContain("min-h-11");
    expect(filterUnconnected.className).toContain("min-h-11");

    fireEvent.click(filterConnected);
    expect(filterConnected.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: /fal\.ai 키\s*연결됨/u })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Unsplash 키/u })).toBeNull();

    fireEvent.click(filterUnconnected);
    expect(filterUnconnected.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("link", { name: /fal\.ai 키\s*연결됨/u })).toBeNull();
    expect(screen.getByRole("link", { name: /Unsplash 키\s*미연결/u })).toBeTruthy();
  });

  it("현재 탭 세션 키 모두 비우기 버튼으로 저장된 세션 키를 한 번에 지우고 연결 상태를 0개로 갱신한다", () => {
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "fal-session-token-12345");
    saveNewsletterResendApiKey(browserNewsletterSessionStorage(), "re_session_token_67890");
    renderHub();

    expect(screen.getByText("4개 중 2개 연결됨")).toBeTruthy();
    const clearBtn = screen.getByTestId("api-key-hub-clear-session-keys");
    expect(clearBtn.className).toContain("min-h-11");

    fireEvent.click(clearBtn);
    expect(screen.getByText("4개 중 0개 연결됨")).toBeTruthy();
    expect(screen.getByText("현재 탭에 저장된 세션 키를 모두 비웠어요.")).toBeTruthy();
    expect(screen.queryByTestId("api-key-hub-clear-session-keys")).toBeNull();
  });
});
