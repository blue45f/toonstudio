// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtelierScreentoneSwatchStrip } from "./AtelierScreentoneSwatchStrip";

import { ATELIER_SCREENTONE_SWATCHES_8 } from "@/shared/audio/google-ultra-media-packs";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/lib/i18n-runtime-translation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/i18n-runtime-translation")>();
  return { ...actual, loadRuntimeTranslationBundle: vi.fn(async () => undefined) };
});

const HANGUL = /[가-힣]/u;
const BANNED_HYPE_KO =
  /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는\s+것을\s+가능하게|직관적인\s+경험을\s+제공/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: "ko" });
});

describe("AtelierScreentoneSwatchStrip", () => {
  it("초기 1x 모드에서 8개 스크린톤 WebP 스와치를 렌더링하고 외부 요청·스토리지 쓰기가 없다", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(<AtelierScreentoneSwatchStrip />);

    expect(
      screen.getByRole("heading", { level: 2, name: "심리스 웹툰 스크린톤·질감 스와치 8선" }),
    ).toBeTruthy();
    expect(screen.getByTestId("screentone-scale-1x").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("screentone-scale-2x").getAttribute("aria-pressed")).toBe("false");

    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(8);
    expect(screen.queryAllByRole("img")).toHaveLength(0);

    ATELIER_SCREENTONE_SWATCHES_8.forEach((swatch, index) => {
      const img = imgs[index]!;
      expect(img.getAttribute("src")).toBe(swatch.src);
      expect(img.getAttribute("width")).toBe("512");
      expect(img.getAttribute("height")).toBe("512");
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");

      const dl = screen.getByTestId(`screentone-download-${swatch.id}`);
      expect(dl.getAttribute("href")).toBe(swatch.src);
      expect(dl.getAttribute("download")).toBe(`${swatch.id}.webp`);
      expect(dl.className).toContain("min-h-11");
      expect(dl.className).toContain("min-w-0");
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("개별 카드 2x2 타일 토글과 상단 1x/2x 전체 토글이 CSS 반복 프리뷰와 aria-pressed를 전환한다", () => {
    const { container } = render(<AtelierScreentoneSwatchStrip />);

    const first = ATELIER_SCREENTONE_SWATCHES_8[0]!;
    const cardToggle = screen.getByTestId(`screentone-tile-toggle-${first.id}`);
    expect(cardToggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(cardToggle);
    expect(cardToggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId(`screentone-swatch-img-${first.id}`)).toBeNull();

    const tileBox = screen.getByTestId(`screentone-swatch-tile-${first.id}`);
    expect(tileBox.style.backgroundImage).toContain(first.src);
    expect(tileBox.style.backgroundRepeat).toBe("repeat");
    expect(tileBox.style.backgroundSize).toBe("50% 50%");
    expect(tileBox.className).toContain("outline-1");
    expect(tileBox.className).toContain("-outline-offset-1");
    expect(tileBox.className).toContain("outline-black/10");
    expect(tileBox.className).toContain("dark:outline-white/10");
    expect(container.querySelectorAll("img")).toHaveLength(7);

    fireEvent.click(screen.getByTestId("screentone-scale-2x"));
    expect(screen.getByTestId("screentone-scale-2x").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("screentone-scale-1x").getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelectorAll('[data-tile-mode="2x2"]')).toHaveLength(8);

    fireEvent.click(screen.getByTestId("screentone-scale-1x"));
    expect(screen.getByTestId("screentone-scale-1x").getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll("img")).toHaveLength(8);
    expect(container.querySelectorAll('[data-tile-mode="2x2"]')).toHaveLength(0);
  });

  it("카테고리 필터 필이 각 그룹 스와치만 정확히 표시한다", () => {
    render(<AtelierScreentoneSwatchStrip />);
    const group = screen.getByRole("group", { name: "스크린톤 카테고리 필터" });

    const cases = [
      { id: "screentone", count: 2 },
      { id: "line-fx", count: 2 },
      { id: "paper-ink", count: 3 },
      { id: "shader", count: 1 },
      { id: "all", count: 8 },
    ] as const;

    for (const entry of cases) {
      const pill = group.querySelector(`[data-swatch-category="${entry.id}"]`) as HTMLButtonElement;
      expect(pill).toBeTruthy();
      fireEvent.click(pill);
      expect(pill.getAttribute("aria-pressed")).toBe("true");
      expect(within(screen.getByTestId("atelier-screentone-grid")).getAllByRole("article")).toHaveLength(
        entry.count,
      );
    }
  });

  it("영문 로케일(en)에서 본문·라벨·aria-label·details에 한글이 0건이다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<AtelierScreentoneSwatchStrip />);

    const assertZeroHangul = () => {
      expect(HANGUL.test(container.textContent ?? "")).toBe(false);
      for (const el of container.querySelectorAll("[aria-label], [title]")) {
        expect(HANGUL.test(el.getAttribute("aria-label") ?? "")).toBe(false);
        expect(HANGUL.test(el.getAttribute("title") ?? "")).toBe(false);
      }
    };

    expect(
      screen.getByRole("heading", { level: 2, name: "8 Seamless Webtoon Screentone & Texture Swatches" }),
    ).toBeTruthy();
    assertZeroHangul();

    fireEvent.click(screen.getByTestId("screentone-scale-2x"));
    assertZeroHangul();

    const details = container.querySelector("details") as HTMLDetailsElement;
    details.open = true;
    assertZeroHangul();
  });

  it("디자인·접근성·라인 수·토큰 가드를 모두 만족한다", () => {
    const { container } = render(<AtelierScreentoneSwatchStrip />);

    for (const control of container.querySelectorAll("button, a")) {
      expect(control.className).toContain("min-h-11");
      expect(control.className).not.toContain("transition-all");
    }

    const articles = within(screen.getByTestId("atelier-screentone-grid")).getAllByRole("article");
    expect(articles).toHaveLength(8);
    for (const article of articles) {
      const actionRow = within(article).getByTestId(/screentone-tile-toggle-/).parentElement;
      expect(actionRow?.className).toContain("grid-cols-2");
      expect(actionRow?.className).toContain("gap-1.5");
    }

    const details = container.querySelector("details");
    expect(details).toBeTruthy();
    expect(details?.open).toBe(false);

    const source = readFileSync(resolve(__dirname, "AtelierScreentoneSwatchStrip.tsx"), "utf8");
    const lines = source.trimEnd().split("\n");
    expect(lines.length).toBeLessThanOrEqual(210);
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(source).not.toMatch(/\brgba?\(/u);
    expect(source).not.toContain("transition-all");
    expect(BANNED_HYPE_KO.test(source)).toBe(false);
  });
});
