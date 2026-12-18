// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { workspaceTaskRoute } from "@/shared/components/workspace/workspace-task-route";

import { PwaOfflinePage } from "./PwaOfflinePage";

const locale = vi.hoisted(() => ({ language: "ko" }));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateBilingualValueForActiveLocale: (_scope: string, ko: unknown, en: unknown) => locale.language === "en" ? en : ko,
  useBilingualI18nRevision: () => undefined,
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

  it("연결된 상태에서는 오프라인이라고 말하지 않고 긴급 드로잉 보드 링크를 보여준다", () => {
    render(<PwaOfflinePage />);
    expect(screen.getByRole("heading", { name: "연결이 돌아왔어요" })).toBeTruthy();
    const drawLink = screen.getByRole("link", { name: "긴급 드로잉 보드 열기" });
    expect(drawLink.getAttribute("href")).toBe("/offline-draw/");
  });

  it("연결 이벤트에 따라 그림과 안내를 함께 바꾼다", () => {
    const { container } = render(<PwaOfflinePage />);
    const connectionArt = () => container.querySelector(".pwa-offline__hero-art");
    expect(connectionArt()?.getAttribute("data-connection")).toBe("online");
    expect(connectionArt()?.getAttribute("aria-hidden")).toBe("true");

    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    fireEvent(window, new Event("offline"));
    expect(connectionArt()?.getAttribute("data-connection")).toBe("offline");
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

  it("앱 설치 안내 링크를 보여준다", () => {
    render(<PwaOfflinePage />);
    expect(
      screen.getByRole("button", { name: /앱으로 설치하면 오프라인이 더 편해져요/ }),
    ).toBeTruthy();
  });

  it("오프라인 팩 준비는 이 화면에서 실패하는 버튼이 아니라 스튜디오로 안내한다", () => {
    render(<PwaOfflinePage />);
    const prepare = screen.getByRole("link", { name: /오프라인 팩 준비/ });
    expect(prepare.getAttribute("href")).toBe("/studio");
  });

  it("오프라인 상태에서는 오프라인 안내와 비활성 준비 버튼을 보여준다", () => {
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    render(<PwaOfflinePage />);
    expect(screen.getByRole("heading", { name: "오프라인이에요" })).toBeTruthy();
    expect((screen.getByRole("button", { name: /오프라인 팩 준비는 연결 후/ }) as HTMLButtonElement).disabled).toBe(true);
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
    const prepare = screen.getByRole("link", { name: /오프라인 팩 준비/ });
    expect(prepare.compareDocumentPosition(music) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

  it("오프라인 CSS는 원시 HEX와 보라(270~320°) 없이 draw·3d 안료 CTA와 라이트/다크 시맨틱 대비를 유지한다", () => {
    const css = readFileSync(resolve(__dirname, "./pwa-offline.css"), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/gu) ?? []).toEqual([]);
    const violetHues = Array.from(css.matchAll(/oklch\(\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)/gu))
      .map((match) => Number.parseFloat(match[1] ?? ""))
      .filter((hue) => Number.isFinite(hue) && hue >= 270 && hue <= 320);
    expect(violetHues).toEqual([]);
    expect(css).toContain("var(--spectrum-pigment-draw");
    expect(css).toContain("var(--spectrum-pigment-3d");
    expect(css).toContain("color: var(--color-bad);");
    expect(css).toContain("color: var(--color-good);");
    expect(css).toContain("min-height: 48px;");
  });
});
