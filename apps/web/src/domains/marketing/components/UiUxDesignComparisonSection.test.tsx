// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import {
  UI_UX_SEVEN_CAPABILITIES,
  UI_UX_SIX_AXIS_ROWS,
} from "./ui-ux-design-comparison-data";
import { UiUxDesignComparisonSection } from "./UiUxDesignComparisonSection";

import { UiUxDesignComparisonSection as PublicExportSection } from "@/domains/marketing/public/ui-ux-design-comparison";

const HANGUL_RE = /[ㄱ-ㆎ가-힣]/u;
const REPO_ROOT = path.resolve(process.cwd());

afterEach(() => {
  cleanup();
});

describe("UiUxDesignComparisonSection — 데이터 무결성 및 코드 위생", () => {
  it("6대 축과 7대 구현의 모든 검증 경로가 실제 저장소 파일로 존재한다", () => {
    expect(UI_UX_SIX_AXIS_ROWS).toHaveLength(6);
    expect(UI_UX_SEVEN_CAPABILITIES).toHaveLength(7);

    for (const row of UI_UX_SIX_AXIS_ROWS) {
      expect(row.verifiedEvidencePaths.length).toBeGreaterThan(0);
      for (const relPath of row.verifiedEvidencePaths) {
        expect(existsSync(path.join(REPO_ROOT, relPath)), `${row.id}: ${relPath}`).toBe(true);
      }
      expect(HANGUL_RE.test(row.axisLabel.en), row.id).toBe(false);
      expect(HANGUL_RE.test(row.peerTools.en), row.id).toBe(false);
      expect(HANGUL_RE.test(row.toonstudioHeadline.en), row.id).toBe(false);
      expect(HANGUL_RE.test(row.toonstudioDetail.en), row.id).toBe(false);
      expect(HANGUL_RE.test(row.peerPatternHeadline.en), row.id).toBe(false);
      expect(HANGUL_RE.test(row.peerPatternDetail.en), row.id).toBe(false);
      expect(HANGUL_RE.test(row.candidPeerStrength.en), row.id).toBe(false);
      expect(HANGUL_RE.test(row.boundaryNote.en), row.id).toBe(false);
    }

    for (const card of UI_UX_SEVEN_CAPABILITIES) {
      expect(card.verifiedEvidencePaths.length).toBeGreaterThan(0);
      for (const relPath of card.verifiedEvidencePaths) {
        expect(existsSync(path.join(REPO_ROOT, relPath)), `${card.id}: ${relPath}`).toBe(true);
      }
      expect(HANGUL_RE.test(card.categoryBadge.en), card.id).toBe(false);
      expect(HANGUL_RE.test(card.title.en), card.id).toBe(false);
      expect(HANGUL_RE.test(card.summary.en), card.id).toBe(false);
      expect(HANGUL_RE.test(card.currentScope.en), card.id).toBe(false);
      expect(HANGUL_RE.test(card.targetScope.en), card.id).toBe(false);
      expect(HANGUL_RE.test(card.ctaLabel.en), card.id).toBe(false);
    }
  });

  it("소스 파일은 750줄 이하이고 금지 슬롭·any·원시 색상·빈 객체 기본 매개변수를 쓰지 않는다", () => {
    const files = [
      "apps/web/src/domains/marketing/components/ui-ux-design-comparison-data.ts",
      "apps/web/src/domains/marketing/components/UiUxDesignComparisonSection.tsx",
      "apps/web/src/domains/marketing/public/ui-ux-design-comparison.ts",
    ];
    for (const file of files) {
      const source = readFileSync(path.join(REPO_ROOT, file), "utf8");
      expect(source.split("\n").length, file).toBeLessThanOrEqual(750);
      expect(source, file).not.toMatch(/:\s*any\b|\bas\s+any\b/u);
      expect(source, file).not.toMatch(/=\s*\{\s*\}/u);
      expect(source, file).not.toMatch(
        /from-purple|via-violet|blur-3xl|backdrop-blur|transition-all|Sparkles/u,
      );
      expect(source, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|rgba\(|hsl\(/iu);
    }
  });

  it("public 배럴에서 동일 컴포넌트를 재노출한다", () => {
    expect(PublicExportSection).toBe(UiUxDesignComparisonSection);
  });
});

describe("UiUxDesignComparisonSection — 렌더링 · 탭 전환 · 라우트 · 영문 무결성", () => {
  it("탭 1에서 6대 축 데스크톱 표와 모바일 카드를 렌더링하고 주요 경쟁 도구를 포함한다", () => {
    render(
      <MemoryRouter initialEntries={["/about/compare"]}>
        <UiUxDesignComparisonSection locale="ko" />
      </MemoryRouter>,
    );

    const section = screen.getByTestId("uiux-design-comparison-section");
    expect(screen.getByTestId("uiux-compare-tab-six-axis").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("uiux-compare-panel-six-axis")).toBeTruthy();

    const table = screen.getByTestId("uiux-six-axis-table");
    const mobileCards = screen.getByTestId("uiux-six-axis-mobile-cards");

    expect(within(table).getAllByRole("row")).toHaveLength(7);
    expect(mobileCards.querySelectorAll("article")).toHaveLength(6);

    for (const row of UI_UX_SIX_AXIS_ROWS) {
      expect(screen.getByTestId(`uiux-axis-row-${row.id}`)).toBeTruthy();
      expect(screen.getByTestId(`uiux-axis-mobile-card-${row.id}`)).toBeTruthy();
    }

    const expectedPeers = [
      "Clip Studio Paint · Blender",
      "Procreate · ibisPaint",
      "Canva · 미리캔버스 · 망고보드",
      "Figma · Miro · FigJam",
      "Frame.io · SyncSketch",
      "ShotGrid · ZEP · 크몽",
    ];
    for (const peer of expectedPeers) {
      expect(section.textContent).toContain(peer);
    }

    for (const btn of section.querySelectorAll("button")) {
      expect(btn.className).toContain("min-h-11");
    }
  });

  it("탭 2로 전환해 7대 구현 카드와 유효한 라우트 링크·모듈 참조를 검증한다", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks"]}>
        <UiUxDesignComparisonSection locale="ko" />
      </MemoryRouter>,
    );

    const sixTab = screen.getByTestId("uiux-compare-tab-six-axis");
    const sevenTab = screen.getByTestId("uiux-compare-tab-seven-capabilities");

    // 키보드 방향키 이동 검증
    sixTab.focus();
    fireEvent.keyDown(sixTab, { key: "ArrowRight" });
    expect(sevenTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(sevenTab);

    fireEvent.keyDown(sevenTab, { key: "Home" });
    expect(sixTab.getAttribute("aria-selected")).toBe("true");

    // 클릭으로 탭 2 전환
    fireEvent.click(sevenTab);
    expect(screen.getByTestId("uiux-compare-panel-seven-capabilities")).toBeTruthy();
    expect(screen.getByTestId("uiux-seven-capabilities-grid").querySelectorAll("article")).toHaveLength(7);

    const expectedRoutes: readonly { readonly id: string; readonly href: string }[] = [
      { id: "pixel-sobel-dual-diff", href: "/studio/toolchain?tab=visual-qa-lighting-rhythm" },
      { id: "four-axis-qa-trial-receipt", href: "/about/technology/benchmarks" },
      { id: "reader-rhythm-heartbeat", href: "/studio" },
      { id: "lighting-dna-lookbook", href: "/studio/toolchain?tab=visual-qa-lighting-rhythm" },
      { id: "context-strip-jewel-wheel", href: "/studio" },
      { id: "three-d-ink-reprojection", href: "/studio/bg3d" },
      { id: "subway-radar-plaza-warp", href: "/collaborate?view=plaza" },
    ];

    for (const item of expectedRoutes) {
      const card = screen.getByTestId(`uiux-capability-card-${item.id}`);
      const link = screen.getByTestId(`uiux-capability-link-${item.id}`);
      expect(card).toBeTruthy();
      expect(link.getAttribute("href")).toBe(item.href);
      expect(link.className).toContain("min-h-11");
    }

    expect(screen.getByTestId("uiux-capability-card-pixel-sobel-dual-diff").textContent).toContain(
      "studio-visual-qa-diff-engine.ts",
    );
  });

  it("locale='en'일 때 탭 1과 탭 2 전체 렌더링 텍스트 및 접근성 속성에 한글이 0자다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/compare/studio"]}>
        <UiUxDesignComparisonSection locale="en" />
      </MemoryRouter>,
    );

    const assertNoHangulAnywhere = () => {
      expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
      for (const el of container.querySelectorAll("[aria-label], [title]")) {
        expect(HANGUL_RE.test(el.getAttribute("aria-label") ?? "")).toBe(false);
        expect(HANGUL_RE.test(el.getAttribute("title") ?? "")).toBe(false);
      }
    };

    assertNoHangulAnywhere();
    expect(container.textContent).toContain("Canva · MiriCanvas · MangoBoard");
    expect(container.textContent).toContain("ShotGrid · ZEP · Kmong");

    fireEvent.click(screen.getByTestId("uiux-compare-tab-seven-capabilities"));
    assertNoHangulAnywhere();
    expect(screen.getByTestId("uiux-seven-capabilities-grid").querySelectorAll("article")).toHaveLength(7);
  });
});
