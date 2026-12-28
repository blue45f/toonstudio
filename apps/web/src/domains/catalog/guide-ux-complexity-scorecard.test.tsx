// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PLATFORMS } from "@/shared/lib/platforms";
import { PLATFORM_REACH_WEIGHT, RANK_AXES } from "@/shared/lib/ranking";
import { GENRES } from "@/shared/lib/taxonomy";
import { useI18n } from "@/shared/lib/i18n";
import type { PlatformId } from "@/shared/lib/types";

import { GuidePage } from "./GuidePage";
import {
  AUDITED_UX_SURFACE_SPECS,
  buildOverallUxComplexityReport,
  computeCognitiveComplexityIndex,
} from "./guide-ux-complexity-scorecard";

const REPO_ROOT = resolve(import.meta.dirname, "../../../../..");
const readRepo = (relPath: string) => readFileSync(resolve(REPO_ROOT, relPath), "utf8");
const initialI18n = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState(initialI18n);
});

describe("가이드 UX 직관성·사용성·조작성·복잡도 진단 카드", () => {
  it("실제 카탈로그 레지스트리(장르·랭킹 축·플랫폼) 기반으로 복잡도 감소와 3대 UX 점수를 정량 계산한다", () => {
    const report = buildOverallUxComplexityReport();
    const expectedPlatforms = (Object.keys(PLATFORM_REACH_WEIGHT) as PlatformId[]).filter((id) =>
      Boolean(PLATFORMS[id]),
    ).length;

    expect(report.catalogBackingCounts).toEqual({
      genresCount: GENRES.length,
      rankAxesCount: RANK_AXES.length,
      reachPlatformsCount: expectedPlatforms,
    });
    expect(report.surfaces).toHaveLength(AUDITED_UX_SURFACE_SPECS.length);
    expect(report.totalAfterFirstScreenControls).toBeLessThan(report.totalBeforeFirstScreenControls);
    expect(report.avgAfterComplexityIndex).toBeLessThan(report.avgBeforeComplexityIndex);
    expect(report.overallComplexityReductionPct).toBeGreaterThanOrEqual(45);
    expect(report.overallTouchCompliancePct).toBe(100);
    expect(report.totalJargonExposureCount).toBe(0);
    expect(report.intuitivenessScore).toBe(100);
    expect(report.usabilityScore).toBe(100);
    expect(report.operabilityScore).toBe(100);
    expect(report.overallScore).toBe(100);

    for (const row of report.surfaces) {
      expect(row.afterComplexityIndex).toBeLessThan(row.beforeComplexityIndex);
      expect(row.complexityReductionPct).toBeGreaterThan(0);
      expect(row.disclosureFoldRatePct).toBeGreaterThan(0);
      expect(row.touchCompliancePct).toBe(100);
      expect(row.jargonExposureCount).toBe(0);
    }

    expect(computeCognitiveComplexityIndex(8, 2)).toBeLessThan(
      computeCognitiveComplexityIndex(24, 6),
    );
  });

  it("실제 소스 파일의 줄 수 상한(<=280L), 44px 터치, keep-all, transition-all 0건 및 WebKit 페어링 계약을 교차 검증한다", () => {
    const cardSrc = readRepo("apps/web/src/domains/catalog/GuideUxComplexityScorecardCard.tsx");
    const guideSrc = readRepo("apps/web/src/domains/catalog/GuidePage.tsx");
    const exploreSrc = readRepo("apps/web/src/domains/catalog/ExplorePage.tsx");
    const exploreCss = readRepo("apps/web/src/domains/catalog/explore-page-layout.css");
    const plazaLayerSrc = readRepo(
      "apps/web/src/domains/collaboration/hiring/plaza/avatar/PlazaVirtualWorldLayer.tsx",
    );

    // 1. 카드 컴포넌트 280줄 상한 및 원시 색상/금지 패턴 0건
    expect(cardSrc.split("\n").length).toBeLessThanOrEqual(280);
    expect(cardSrc).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/iu);
    expect(cardSrc).not.toMatch(/\b(?:transition-all|animate-pulse|Sparkles)\b/u);
    expect(cardSrc).toContain("min-h-11");
    expect(cardSrc).toContain("[word-break:keep-all]");
    expect(cardSrc).toContain("tabular-nums");
    expect(cardSrc).toContain("motion-reduce:transition-none");

    // 2. GuidePage 소스 내 <details>(계산법 전체 + PillarFigure + 8축 목록 + 검산기 + UX 진단 + 10초 미리보기) 및 기본 접힘 유지
    expect(guideSrc.match(/<details\b/gu)?.length).toBe(6);
    expect(guideSrc).toContain('data-testid="guide-ux-complexity-details"');
    expect(guideSrc).toContain('data-testid="guide-vids-walkthrough-fold"');
    expect(guideSrc).toContain("<GuideUxComplexityScorecardCard");

    // 3. ExplorePage: 중복 ExploreResultsControls 제거 + 320px wrap + motion-reduce
    expect(exploreSrc).not.toContain("ExploreResultsControls");
    expect(exploreCss).not.toContain("explore-results-controls");
    expect(exploreCss).toContain("flex-wrap: wrap");
    expect(exploreCss).toContain("min-block-size: 48px");
    expect(exploreSrc).toContain("motion-reduce:transition-none");

    // 4. transition-all 잔존 5개 CSS 파일 전수 0건 확인
    const transitionAllTargets = [
      "apps/web/src/app/styles/atelier-motion.css",
      "apps/web/src/app/styles/mobile-first-shell.css",
      "apps/web/src/domains/creator/role-ai-rescue-kit/role-ai-rescue-kit.css",
      "apps/web/src/shared/components/page-motion-explainer.css",
      "apps/web/src/shared/components/site-menu.css",
    ];
    for (const relPath of transitionAllTargets) {
      const css = readRepo(relPath);
      expect(css, `${relPath} transition-all`).not.toMatch(
        /\btransition-all\b|\btransition-\[all\]|\btransition(?:-property)?\s*:\s*all\b/giu,
      );
    }

    // 5. 공용 셸·오버레이 불투명 표면 전환(backdrop-blur 제거) 및 장식 pulse 축소
    const opaqueSurfaces = [
      "apps/web/src/shared/components/bookmark-button.tsx",
      "apps/web/src/shared/components/toast-host.tsx",
      "apps/web/src/app/errors/error-boundary.tsx",
      "apps/web/src/shared/components/compare-view-picker.tsx",
      "apps/web/src/shared/components/share-dialog.tsx",
      "apps/web/src/shared/components/adaptation-graph.tsx",
      "apps/web/src/shared/components/title-external.tsx",
      "apps/web/src/app/errors/browser-compat/browser-compat-modal-content.tsx",
      "apps/web/src/domains/collaboration/hiring/CreatorCareerGalleryPage.tsx",
    ];
    for (const path of opaqueSurfaces) {
      expect(readRepo(path), path).not.toMatch(/backdrop-(?:blur|filter)/u);
    }
    // 명령 검색은 불투명한 본문과 단색 배경막이다. 단축키로 여는 동안 뒤 화면을 다시 합성하지 않는다.
    const palette = readRepo("apps/web/src/shared/components/command-palette.tsx");
    const paletteMotion = readRepo("apps/web/src/shared/components/command-palette-motion.css");
    expect(palette).toContain("command-palette-scrim");
    expect(palette).toContain("bg-panel");
    expect(palette + paletteMotion).not.toMatch(/backdrop-(?:blur|filter)/u);
    expect(plazaLayerSrc).not.toMatch(/\banimate-pulse\b/u);
    expect(readRepo("apps/web/src/shared/components/infinite-scroll-footer.tsx")).not.toMatch(
      /\banimate-pulse\b/u,
    );

    // 6. 모든 감사 대상 소스 파일 실존 확인
    for (const spec of AUDITED_UX_SURFACE_SPECS) {
      for (const file of spec.sourceFiles) {
        expect(readRepo(file).length, `${file} non-empty`).toBeGreaterThan(0);
      }
    }
  });

  it("GuidePage에서 기본 접힘 상태로 장착되고 열면 화면 필터와 영문 전환이 한글 누수 없이 동작한다", () => {
    render(
      <MemoryRouter>
        <GuidePage />
      </MemoryRouter>,
    );

    const details = screen.getByTestId("guide-ux-complexity-details") as HTMLDetailsElement;
    expect(details.open).toBe(false);

    // 모든 <details>(문맥 안내 1 + 산식 4 + 8축 1 + 검산기 1 + UX 진단 1 + 10초 미리보기 1 = 9개)가 초기 닫힘 상태여서 첫 화면 인지 복잡도를 낮춘다
    const allDetails = document.querySelectorAll("details");
    expect(allDetails).toHaveLength(9);
    for (const item of allDetails) {
      expect(item.open).toBe(false);
    }

    const summary = details.querySelector("summary");
    if (!summary) throw new Error("summary element missing");
    fireEvent.click(summary);
    expect(details.open).toBe(true);

    const card = within(details).getByTestId("guide-ux-complexity-scorecard");
    expect(within(card).getByTestId("guide-ux-overall-score").textContent).toMatch(/^\d+ \/ 100$/u);
    expect(within(card).getByTestId("guide-ux-touch-rate").textContent).toBe("100%");
    expect(within(card).getByRole("img", { name: /인지 복잡도 감소/u }).tagName.toLowerCase()).toBe(
      "svg",
    );

    // 개별 화면 필터 동작
    fireEvent.click(within(card).getByRole("button", { name: "작품 조건 탐색" }));
    expect(within(card).getByTestId("guide-ux-row-explore")).toBeTruthy();
    expect(within(card).queryByTestId("guide-ux-row-guide")).toBeNull();

    fireEvent.click(within(card).getByRole("button", { name: "전체 5개 화면" }));
    expect(within(card).getByTestId("guide-ux-row-guide")).toBeTruthy();
    expect(within(card).getByTestId("guide-ux-row-hiring-plaza")).toBeTruthy();

    expect(screen.getByTestId("guide-vids-walkthrough-fold")).toBeTruthy();
    expect((screen.getByTestId("guide-vids-walkthrough-fold") as HTMLDetailsElement).open).toBe(false);
    expect(screen.getByTestId("google-vids-walkthrough-dock-vids-export-3choices")).toBeTruthy();

    // 영어 로케일 전환 시 한글 0건
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(details.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("guide-vids-walkthrough-fold").textContent).not.toMatch(/[가-힣]/u);
    expect(within(details).getByRole("button", { name: "Explore Catalog" })).toBeTruthy();
  });
});
