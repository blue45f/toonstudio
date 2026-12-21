// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PublishingPage } from "./PublishingPage";
import { PublishingPlatformVisualMatrix } from "./PublishingPlatformVisualMatrix";

const HAS_HANGUL_RE = /[\uAC00-\uD7A3]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("PublishingPlatformVisualMatrix", () => {
  it("6대 웹툰 플랫폼 준비 기준 카드·비율 막대·픽셀 칩과 공식 안내 우선 고지를 표시한다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    render(<PublishingPlatformVisualMatrix />);

    const cardsRoot = screen.getByTestId("publishing-platform-cards");
    const cards = cardsRoot.querySelectorAll("article[data-platform-id]");
    expect(cards).toHaveLength(6);

    for (const label of ["네이버 웹툰", "카카오웹툰·페이지", "WEBTOON Canvas", "레진코믹스", "타파스", "픽코마"]) {
      expect(within(cardsRoot).getByText(label)).toBeTruthy();
    }
    expect(within(cardsRoot).getByText("690px+")).toBeTruthy();
    expect(within(cardsRoot).getAllByText("720-1440px")).toHaveLength(2);
    expect(within(cardsRoot).getByText("800x1280px")).toBeTruthy();
    expect(within(cardsRoot).getAllByText(/sRGB/u).length).toBeGreaterThanOrEqual(6);

    const notice = screen.getByTestId("publishing-platform-official-notice");
    expect(notice.textContent).toContain("공식 접수 안내가 우선합니다");

    const commonChecks = screen.getByTestId("publishing-platform-common-checks") as HTMLDetailsElement;
    expect(commonChecks.open).toBe(false);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("권역 필터 버튼으로 국내·글로벌 플랫폼을 전환하고 전체 보기로 복원한다", () => {
    render(<PublishingPlatformVisualMatrix />);
    const cardsRoot = screen.getByTestId("publishing-platform-cards");

    fireEvent.click(screen.getByTestId("platform-matrix-filter-kr"));
    expect(screen.getByTestId("platform-matrix-filter-kr").getAttribute("aria-pressed")).toBe("true");
    expect(cardsRoot.querySelectorAll("article[data-platform-id]")).toHaveLength(3);

    fireEvent.click(screen.getByTestId("platform-matrix-filter-global"));
    expect(cardsRoot.querySelectorAll("article[data-platform-id]")).toHaveLength(3);

    fireEvent.click(screen.getByTestId("platform-matrix-filter-all"));
    expect(cardsRoot.querySelectorAll("article[data-platform-id]")).toHaveLength(6);
  });

  it("EN 모드에서는 매트릭스 전체에 한글이 0자이고 PublishingPage에 매트릭스와 접힌 compact 오디오 덱이 통합된다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<PublishingPlatformVisualMatrix />);
    expect(HAS_HANGUL_RE.test(container.textContent ?? "")).toBe(false);
    expect(screen.getByTestId("publishing-platform-official-notice").textContent).toContain("official submission notice takes precedence");

    cleanup();
    useI18n.setState({ lang: "ko" });
    render(<MemoryRouter initialEntries={["/research/checklist"]}><PublishingPage /></MemoryRouter>);

    expect(screen.getByTestId("publishing-platform-visual-matrix")).toBeTruthy();
    const disclosure = screen.getByTestId("publishing-audio-guides-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(within(disclosure).getByTestId("audio-guide-grid").querySelectorAll("article[data-guide-id]")).toHaveLength(4);
  });

  it("소스가 200줄 이하이며 원시 색상·transition-all·금지 과장어를 포함하지 않는다", () => {
    const candidates = [
      resolve(process.cwd(), "apps/web/src/domains/creator-resources/PublishingPlatformVisualMatrix.tsx"),
      resolve(process.cwd(), "src/domains/creator-resources/PublishingPlatformVisualMatrix.tsx"),
    ];
    const sourcePath = candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
    const source = readFileSync(sourcePath, "utf8");
    const lines = source.trimEnd().split("\n");
    expect(lines.length).toBeLessThanOrEqual(200);
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/u);
    expect(source).not.toMatch(/\btransition-all\b/u);
    expect(source).not.toMatch(/극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는\s+것을\s+가능하게|직관적인\s+경험을\s+제공/u);
    expect(source).toContain("min-h-11");
    expect(source).toContain("[word-break:keep-all]");
    expect(source).toContain("tabular-nums");
  });
});
