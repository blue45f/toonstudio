// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { HOME_MORE_LINKS, HOME_STORY_CUTS, HOME_TRY_ANCHOR } from "./home-bands/home-bands-content";

const DASHBOARD_TSX = "apps/web/src/domains/marketing/ReferenceCreatorDashboard.tsx";
const STORY_TSX = [
  "apps/web/src/domains/marketing/home-bands/HomeStartBand.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeTryBand.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeFinaleBand.tsx",
  "apps/web/src/domains/marketing/home-bands/home-bands-content.ts",
  "apps/web/src/domains/marketing/HomeNowCard.tsx",
  "apps/web/src/domains/marketing/home-scene-reel/HomeSceneReelHero.tsx",
  "apps/web/src/domains/marketing/home-identity-proof/HomeTenSecondProofStrip.tsx",
] as const;
const STORY_CSS = [
  "apps/web/src/domains/marketing/home-bands/home-bands.css",
  "apps/web/src/domains/marketing/home-scene-reel/home-cover.css",
  "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css",
] as const;

/** 홈을 다시 짜며 지운 파일. 되살리거나 다시 참조하지 않는다. 옮긴 기능의 새 길은 각 줄 주석에 적는다. */
const REMOVED_HOME_FILES = [
  "apps/web/src/domains/marketing/HomeVividHero.tsx",
  "apps/web/src/domains/marketing/HomeAtelierKeyVisualStage.tsx",
  "apps/web/src/domains/marketing/HomeVisualJourneyStrip.tsx",
  "apps/web/src/domains/marketing/wow-showcase/HomeInteractiveWowShowcase.tsx",
  "apps/web/src/domains/marketing/HomeLunaPanel.tsx",
  "apps/web/src/domains/marketing/HomeVividMore.tsx",
  "apps/web/src/domains/marketing/HomeCoreStudios.tsx",
  "apps/web/src/domains/marketing/HomeOptionalPlayground.tsx",
  "apps/web/src/domains/marketing/home-identity-proof/HomeHonestCompareAndDevicesBand.tsx",
  "apps/web/src/domains/creator-resources/HomeGlobalPlazaSpotlight.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeStartLeadClip.tsx",
  "apps/web/src/domains/marketing/home-bands/use-home-start-lead-clip.ts",
  // 편집기 화면 미리보기와 시연 창 → 마지막 컷 ⋯ '제품 투어'(/product-tour)
  "apps/web/src/domains/marketing/home-bands/HomeProofBand.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeTourDialog.tsx",
  "apps/web/src/domains/marketing/home-bands/home-tour-scenes.ts",
  // 예시 검토 흐름 → '함께' 컷(예시 프로젝트 개요)
  "apps/web/src/domains/marketing/home-bands/HomeSampleReviewFlow.tsx",
  "apps/web/src/domains/marketing/home-bands/use-home-band-reveal.ts",
] as const;

function extractOklchHues(source: string): number[] {
  const hues: number[] = [];
  for (const match of source.matchAll(/oklch\(\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)/gu)) {
    const hue = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(hue)) hues.push(hue);
  }
  return hues;
}

describe("공개 홈 = 한 편의 짧은 웹툰", () => {
  it("대시보드는 첫 컷 → 장면 컷 → 해보기 → 노을, 네 칸만 차례로 마운트한다", () => {
    const dashboard = readFileSync(DASHBOARD_TSX, "utf8");
    const order = ["<HomeSceneReelHero", "<HomeStartBand", "<HomeTryBand", "<HomeFinaleBand"].map((tag) => dashboard.indexOf(tag));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(dashboard.match(/<Home[A-Za-z]+(?:Band|Hero)\b/gu)).toHaveLength(4);
    expect(dashboard).not.toMatch(/<details|HomeProofBand|HomeTourDialog|HomeSampleReviewFlow|Luna|Wow|Playground|Plaza/u);
    for (const file of REMOVED_HOME_FILES) expect(existsSync(file), `${file} 삭제 유지`).toBe(false);
    // 체험 패드는 화면에 가까워질 때 따로 받는다(홈 첫 화면 청크에 넣지 않는다).
    const lazyStripPath = "home-identity-proof/HomeTenSecondProofStrip";
    expect(readFileSync(STORY_TSX[1], "utf8")).toMatch(new RegExp(String.raw`import\(\s*"\.\./${lazyStripPath}"\s*\)`, "u"));
    expect(dashboard).not.toContain("HomeTenSecondProofStrip");
  });

  it("장면마다 다른 행동을 짧게 적고 갈 곳을 하나씩 연결한다", () => {
    expect(HOME_STORY_CUTS.map((cut) => cut.scene)).toEqual(["draw", "story", "chase"]);
    expect(HOME_STORY_CUTS.map((cut) => cut.href)).toEqual(["#home-try", "/create?intent=my-story", "/production/projects/sample-project/overview"]);
    expect(new Set(HOME_STORY_CUTS.map((cut) => cut.label.ko)).size).toBe(3);
    for (const cut of HOME_STORY_CUTS) {
      expect(cut.label.ko, cut.id).toMatch(/(?:보기|하기)$/u);
      expect([...cut.label.ko].length, cut.id).toBeLessThanOrEqual(10);
      expect(cut.label.en).not.toMatch(/[가-힣]/u);
      // 각 컷의 보이는 이름과 기능 설명은 링크의 자체 접근성 이름을 이룬다.
      expect(cut.detail.ko.trim(), cut.id).not.toBe("");
      expect(cut.detail.en.trim(), cut.id).not.toBe("");
      expect(cut.detail.en, cut.id).not.toMatch(/[가-힣]/u);
    }
    expect(HOME_STORY_CUTS[0]?.href).toBe(`#${HOME_TRY_ANCHOR}`);
    // 사선 거터는 이웃한 컷이 같은 기울기를 나눠 갖는다.
    const band = readFileSync(STORY_TSX[0], "utf8");
    expect(band).toContain('data-top={index === 0 ? "flat" : HOME_STORY_CUTS[index - 1]?.edge}');
    expect(band.match(/className="home-cut__link"/gu)).toHaveLength(2);
  });

  it("마지막 컷은 채운 단추 하나와 ⋯ 하나이고, ⋯가 옮겨 온 길(소개·투어·연재 관리·작품 찾기)을 연다", () => {
    const finale = readFileSync(STORY_TSX[2], "utf8");
    expect(finale.match(/data-tone="fill"/gu)).toHaveLength(1);
    expect(finale).toContain("<MoreMenu");
    expect(finale).toContain('serviceFlowNext("home")');
    expect(HOME_MORE_LINKS.map((link) => link.href)).toEqual(["/product-tour", "/production", "/discover"]);
  });

  it("홈 TSX는 800줄 이하·원시 색·transition-all·Sparkles·움직임 라이브러리 0건이다", () => {
    for (const file of [DASHBOARD_TSX, ...STORY_TSX]) {
      const source = readFileSync(file, "utf8");
      expect(source.split("\n").length, `${file} <= 800 lines`).toBeLessThanOrEqual(800);
      expect(source, `${file} no raw hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source, `${file} no rgb/hsl`).not.toMatch(/\brgba?\s*\(|\bhsla?\s*\(/u);
      expect(source, `${file} no transition-all`).not.toContain("transition-all");
      expect(source, `${file} no Sparkles`).not.toMatch(/\bSparkles\b/u);
      expect(source, `${file} no motion library on the home chunk`).not.toMatch(/from "(?:motion|framer-motion|gsap)/u);
    }
  });

  it("홈 CSS는 원시 색·transition: all·보라(270~320°)·무한 반복 0건이고 움직임 줄이기 가드를 둔다", () => {
    for (const file of STORY_CSS) {
      const css = readFileSync(file, "utf8");
      expect(css.split("\n").length, `${file} <= 800 lines`).toBeLessThanOrEqual(800);
      expect(css, `${file} no raw hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(css, `${file} no rgb/hsl`).not.toMatch(/\brgba?\s*\(|\bhsla?\s*\(/u);
      expect(css, `${file} no transition: all`).not.toMatch(/transition\s*:\s*all\b|transition-all/u);
      expect(css, `${file} no infinite loop`).not.toMatch(/animation\s*:[^;]*infinite/u);
      expect(css, `${file} no glow`).not.toMatch(/radial-gradient|backdrop-filter/u);
      // 움직이는 규칙이 있는 파일은 움직임 줄이기 가드를 함께 둔다.
      if (/\b(?:transition|animation)\s*:/u.test(css)) {
        expect(css, `${file} reduced motion`).toContain("@media (prefers-reduced-motion: reduce)");
      }
      expect(extractOklchHues(css).filter((hue) => hue >= 270 && hue <= 320), `${file} zero violet hues`).toEqual([]);
    }
    const bands = readFileSync(STORY_CSS[0], "utf8");
    // 스크롤에 붙은 시차는 지원 브라우저·움직임 허용일 때만 켠다.
    expect(bands).toMatch(/@supports \(animation-timeline: view\(\)\) \{\s*@media \(prefers-reduced-motion: no-preference\)/u);
    expect(bands).toContain("clip-path: polygon(");
    expect(bands).toContain("word-break: keep-all");
  });
});
