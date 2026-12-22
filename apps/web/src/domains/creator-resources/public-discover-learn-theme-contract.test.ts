// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (rel: string): string => readFileSync(resolve(ROOT, rel), "utf8");

describe("공개·탐색·학습·컷츠·리소스·생태계 테마 일관성 및 탈-슬롭 회귀 계약", () => {
  it("주요 레이아웃·스타일시트에 하드코딩 다크 hex·원시 rgb/rgba 오버라이드가 없다", () => {
    const cssFiles = [
      "apps/web/src/domains/creator-ecosystem/creator-ecosystem-illustrated.css",
      "apps/web/src/domains/marketing/components/org-scale-3d-ecosystem.css",
      "apps/web/src/domains/marketing/creator-launchpad.css",
      "apps/web/src/domains/marketing/studio-introduction.css",
      "apps/web/src/domains/marketing/promo-video-library.css",
      "apps/web/src/domains/cuts/cuts.css",
    ] as const;

    for (const file of cssFiles) {
      const source = read(file);
      expect(source, `${file} no raw hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    }

    expect(read("apps/web/src/domains/learn/LearningReferenceLayout.tsx")).not.toContain("bg-[#0d1020]");
    expect(read("apps/web/src/domains/learn/LearningReferenceLayout.tsx")).not.toContain("backdrop-blur");
    expect(read("apps/web/src/domains/creator-resources/RecipesPage.tsx")).not.toContain("text-scrim");
    expect(read("apps/web/src/domains/creator-resources/OpenDataLabPage.tsx")).not.toContain("oklch(0.08_0.02_265");
    expect(read("apps/web/src/domains/creator-resources/OpenDataSourceStage.tsx")).not.toContain("oklch(0.08_0.02_265");
    expect(read("apps/web/src/domains/creator-resources/ContentPacksPage.tsx")).not.toContain("oklch(0.08_0.02_265");
  });

  it("컷츠 피드 바깥 셸은 전역 의미 토큰(--color-canvas/panel/fg)을 따라 라이트·다크 테마 튐을 방지한다", () => {
    const cutsCss = read("apps/web/src/domains/cuts/cuts.css");
    expect(cutsCss).toMatch(/\.cuts-feed-shell\s*\{[\s\S]*background:\s*var\(--color-canvas\);[\s\S]*color:\s*var\(--color-fg\);/u);
    expect(cutsCss).toMatch(/\.cuts-feed__header\s*\{[\s\S]*background:\s*var\(--color-panel\);/u);
    expect(cutsCss).toMatch(/\.cuts-feed__toolbar-strip\s*\{[\s\S]*background:\s*var\(--color-canvas\);/u);
  });

  it("홈 대시보드 CSS는 contrast 디자인 테마와 data-contrast=more를 명시적으로 지원한다", () => {
    const dashboardCss = read("apps/web/src/domains/marketing/reference-creator-dashboard.css");
    expect(dashboardCss).toContain(':root[data-design-theme="contrast"] .reference-dashboard');
    expect(dashboardCss).toContain(':root[data-contrast="more"] .reference-dashboard');
  });

  it("소재 도감·컷츠 리워드·컷츠 스튜디오 UI에 경쟁사 상표·내부 REA 문구·원시 슬러그가 노출되지 않는다", () => {
    const materialAtlas = read("apps/web/src/domains/creator-resources/MaterialAtlasPage.tsx");
    expect(materialAtlas).not.toContain("Quixel Megascans");
    expect(materialAtlas).not.toContain("Clip Studio Material");
    expect(materialAtlas).not.toContain("REA PBR-툰");

    const cutsRewards = read("apps/web/src/domains/cuts/CutsRewardsPage.tsx");
    expect(cutsRewards).not.toContain("TikTok Creator Rewards");
    expect(cutsRewards).not.toContain("YouTube Shorts");
    expect(cutsRewards).not.toContain("Webtoon Super Like");
    expect(cutsRewards).not.toContain("REA 숏폼");

    const cutsStudio = read("apps/web/src/domains/cuts/CutsStudioPage.tsx");
    expect(cutsStudio).not.toContain("선택된 설정: ${studioEngine}");
  });

  it("공개 홈 라이트 모드(/), 놀이터(/play), 아트 밴드 비율 및 오프라인 랭킹 표지 폴백 계약을 유지한다", () => {
    const coverCss = read("apps/web/src/domains/marketing/home-scene-reel/home-cover.css");
    const bandsCss = read("apps/web/src/domains/marketing/home-bands/home-bands.css");
    const hipCss = read("apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css");
    // 첫 컷은 그림 위에 글자를 얹으므로 밝은 테마에서도 스크림 쌍을 쓴다.
    expect(coverCss).toContain("--home-cover-ink: var(--color-scrim,");
    expect(coverCss).toContain("--home-cover-paper: var(--color-on-scrim,");
    expect(bandsCss).toContain(".home-story");
    expect(bandsCss).toContain("background: var(--color-canvas);");
    expect(bandsCss).toContain("color: var(--color-fg);");
    expect(hipCss).toContain(".hip-pad-demo");
    expect(hipCss).toContain("--hip-paper: oklch(");
    expect(hipCss).toContain("background: var(--color-panel);");

    const playCss = read("apps/web/src/domains/play/play-lab.css");
    const playTsx = read("apps/web/src/domains/play/PlayPage.tsx");
    expect(playCss).toContain(".play-page .comic-bubble");
    expect(playCss).not.toContain("background-color: var(--color-scrim);");
    expect(playTsx).not.toContain("play-card-art bg-scrim");

    for (const page of ["OpenCreationPage", "ContentPacksPage", "RecipesPage"]) {
      const source = read(`apps/web/src/domains/creator-resources/${page}.tsx`);
      expect(source, page).toMatch(/<PictureTile[\s\S]*?scene=\{/u);
      expect(source, page).not.toMatch(/\/brand\/(?:illustrated-20260928|atelier-editorial)\//u);
    }

    const fallback = read("apps/web/src/domains/catalog/local-catalog-fallback.ts");
    expect(fallback).toContain("stripOfflineRemoteProxyCovers");
  });
});
