// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { workspaceTaskRoute } from "@/shared/components/workspace/workspace-task-route";

import { openPwaInstallShowcase } from "./pwa-install-showcase-schedule";
import { PwaOfflinePage } from "./PwaOfflinePage";

const locale = vi.hoisted(() => ({ language: "ko" }));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateBilingualValueForActiveLocale: (_scope: string, ko: unknown, en: unknown) => locale.language === "en" ? en : ko,
  useBilingualI18nRevision: () => undefined,
  useBilingual: () => (ko: string, en: string) => locale.language === "en" ? en : ko,
}));

vi.mock("./usePwaOfflineReadiness", () => ({
  usePwaOfflineReadiness: () => ({
    readiness: "partial" as const,
    cachedResources: 12,
    refresh: vi.fn(),
    prepare: vi.fn(),
  }),
}));

vi.mock("./pwa-install-showcase-schedule", () => ({
  openPwaInstallShowcase: vi.fn(),
}));

const openMore = () => {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  return screen.getByRole("menu");
};

beforeEach(() => {
  cleanup();
  locale.language = "ko";
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PwaOfflinePage", () => {
  it("페이지 고유 문서 제목을 설정한다", async () => {
    render(<PwaOfflinePage />);

    await waitFor(() => {
      expect(document.title).toBe("오프라인 안내 · 툰스튜디오");
    });
  });

  it("연결된 상태에서는 오프라인이라고 말하지 않고 그리기 계속 하나를 먼저 보여준다", () => {
    render(<PwaOfflinePage />);
    expect(screen.getByRole("heading", { name: "연결이 돌아왔어요" })).toBeTruthy();
    const drawLink = screen.getByRole("link", { name: "그리기 계속" });
    expect(drawLink.getAttribute("href")).toBe("/offline-draw/");
  });

  it("연결 이벤트에 따라 그림과 안내를 함께 바꾼다", () => {
    const { container } = render(<PwaOfflinePage />);
    const connectionArt = () => container.querySelector("[data-connection]");
    expect(connectionArt()?.getAttribute("data-connection")).toBe("online");
    const picture = () => container.querySelector("img")?.getAttribute("src");
    expect(picture()).toContain("/sunset");

    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    fireEvent(window, new Event("offline"));
    expect(connectionArt()?.getAttribute("data-connection")).toBe("offline");
    expect(picture()).toContain("/tent");
    expect(screen.getByRole("heading", { name: "오프라인이에요" })).toBeTruthy();

    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    fireEvent(window, new Event("online"));
    expect(connectionArt()?.getAttribute("data-connection")).toBe("online");
    expect(screen.getByRole("heading", { name: "연결이 돌아왔어요" })).toBeTruthy();
  });

  it("캐시된 리소스 수를 표시한다", () => {
    render(<PwaOfflinePage />);
    expect(screen.getByRole("status").textContent).toContain("12");
  });

  it("더보기에서 앱 설치 안내를 연다", async () => {
    render(<PwaOfflinePage />);
    fireEvent.click(within(openMore()).getByText("앱으로 설치"));
    await waitFor(() => { expect(openPwaInstallShowcase).toHaveBeenCalledTimes(1); });
  });

  it("오프라인 팩 준비는 이 화면에서 실패하는 버튼이 아니라 스튜디오로 안내한다", () => {
    render(<PwaOfflinePage />);
    const prepare = within(openMore()).getByText("오프라인 팩 준비").closest("a");
    expect(prepare?.getAttribute("href")).toBe("/studio");
  });

  it("오프라인 상태에서는 오프라인 안내와 비활성 준비 버튼을 보여준다", () => {
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    render(<PwaOfflinePage />);
    expect(screen.getByRole("heading", { name: "오프라인이에요" })).toBeTruthy();
    const prepare = within(openMore()).getByText("오프라인 팩 준비는 연결 후에").closest("[role=menuitem]");
    expect(prepare?.getAttribute("aria-disabled")).toBe("true");
    expect(prepare?.getAttribute("href")).toBeNull();
  });

  it("기기에 저장된 콘텐츠가 없으면 확인 중과 구분되는 빈 상태를 보여준다", async () => {
    render(<PwaOfflinePage />);
    expect(
      await screen.findByText(/아직 기기에 저장된 콘텐츠가 없어요/),
    ).toBeTruthy();
  });

  it("기존 주요 행동 뒤에 중복 없는 음악 설정 자리를 제공한다", () => {
    render(<PwaOfflinePage />);

    // 이 경로에 작업 헤더가 함께 생기면 전역 OST가 서로 다른 dock 사이에서 이동할 수 있다.
    expect(workspaceTaskRoute("/offline")).toBeNull();
    const music = screen.getByRole("region", { name: "음악 설정" });
    const dock = document.getElementById("workspace-audio-dock");
    expect(document.querySelectorAll("#workspace-audio-dock")).toHaveLength(1);
    expect(dock && music.contains(dock)).toBe(true);
    const draw = screen.getByRole("link", { name: "그리기 계속" });
    expect(draw.compareDocumentPosition(music) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(["ko", "en"])("%s에서 기기 보관과 재연결 확인을 무손실·자동 업로드 보장과 구분한다", (language) => {
    locale.language = language;
    const { container } = render(<PwaOfflinePage />);

    expect(screen.getByText(language === "ko"
      ? "브라우저에 저장한 작업을 다시 열 수 있어요. 중요한 작업은 파일로도 백업해 주세요."
      : "Reopen work saved in this browser. Keep a file backup of important work.")).toBeTruthy();
    expect(screen.getByText(language === "ko"
      ? "연결이 돌아오면 저장 상태와 필요한 동기화를 확인해 주세요."
      : "When the connection returns, check the save status and any required sync.")).toBeTruthy();
    expect(container.textContent).not.toMatch(/사라지지 않아요|자동으로 올라가요|never lost|uploads automatically/iu);
  });
});
