// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DASHBOARD_TSX = "apps/web/src/domains/marketing/ReferenceCreatorDashboard.tsx";
const BAND_TSX = [
  "apps/web/src/domains/marketing/home-bands/HomeStartBand.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeTryBand.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeProofBand.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeFinaleBand.tsx",
  "apps/web/src/domains/marketing/home-bands/HomeTourDialog.tsx",
  "apps/web/src/domains/marketing/home-scene-reel/ComicPlate.tsx",
  "apps/web/src/domains/marketing/home-bands/use-home-band-reveal.ts",
  "apps/web/src/domains/marketing/home-bands/home-bands-content.ts",
  "apps/web/src/domains/marketing/HomeNowCard.tsx",
  "apps/web/src/domains/marketing/home-scene-reel/HomeSceneReelHero.tsx",
  "apps/web/src/domains/marketing/home-scene-reel/HomeSceneStage.tsx",
  "apps/web/src/domains/marketing/home-scene-reel/home-scene-reel-content.ts",
] as const;
const HOME_CSS = [
  "apps/web/src/domains/marketing/home-vivid.css",
  "apps/web/src/domains/marketing/home-bands/home-bands.css",
  "apps/web/src/domains/marketing/home-bands/home-tour-dialog.css",
  "apps/web/src/domains/marketing/home-identity-proof/home-identity-proof.css",
  "apps/web/src/domains/marketing/home-scene-reel/home-scene-reel.css",
  "apps/web/src/domains/marketing/home-scene-reel/home-scene-stage.css",
] as const;
const DASHBOARD_CSS = "apps/web/src/domains/marketing/reference-creator-dashboard.css";

/** 홈을 다시 짜며 지운 파일. 되살리거나 다시 참조하지 않는다. */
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
  // 생성형 AI 영상을 쓰던 시작 카드 영상과 그 훅. 카드는 직접 그린 원고 SVG로 바뀌었다.
  "apps/web/src/domains/marketing/home-bands/HomeStartLeadClip.tsx",
  "apps/web/src/domains/marketing/home-bands/use-home-start-lead-clip.ts",
] as const;

function extractOklchHues(source: string): number[] {
  const hues: number[] = [];
  for (const match of source.matchAll(/oklch\(\s*[0-9.]+\s+[0-9.]+\s+([0-9.]+)/gu)) {
    const hue = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(hue)) hues.push(hue);
  }
  return hues;
}

describe("공개 홈 네 밴드 재구성 회귀 계약", () => {
  it("대시보드는 히어로와 네 밴드만 마운트하고 지운 쇼케이스·접힌 도움을 다시 들이지 않는다", () => {
    const dashboard = readFileSync(DASHBOARD_TSX, "utf8");
    for (const band of ["<HomeSceneReelHero", "<HomeStartBand", "<HomeTryBand", "<HomeProofBand", "<HomeFinaleBand"]) {
      expect(dashboard).toContain(band);
    }
    expect(dashboard).not.toMatch(/<details|Luna|Wow|Journey|Playground|Plaza/u);
    for (const file of REMOVED_HOME_FILES) expect(existsSync(file), `${file} 삭제 유지`).toBe(false);
    // 10초 체험 패드는 화면에 가까워질 때 따로 받는다(홈 첫 화면 청크에 넣지 않는다).
    // 경계 검사기가 이 시험 파일의 글자를 실제 import로 읽지 않도록 경로를 따로 적는다(실제 import는 같은 도메인 안이다).
    const lazyStripPath = "home-identity-proof/HomeTenSecondProofStrip";
    expect(readFileSync("apps/web/src/domains/marketing/home-bands/HomeTryBand.tsx", "utf8")).toMatch(
      new RegExp(String.raw`import\(\s*"\.\./${lazyStripPath}"\s*\)`, "u"),
    );
    expect(dashboard).not.toContain("HomeTenSecondProofStrip");
  });

  it("밴드 TSX는 800줄 이하·원시 색·transition-all·Sparkles·= {} 기본 props 0건이다", () => {
    for (const file of [DASHBOARD_TSX, ...BAND_TSX]) {
      const source = readFileSync(file, "utf8");
      expect(source.split("\n").length, `${file} <= 800 lines`).toBeLessThanOrEqual(800);
      expect(source, `${file} no raw hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source, `${file} no rgb/hsl`).not.toMatch(/\brgba?\s*\(|\bhsla?\s*\(/u);
      expect(source, `${file} no transition-all`).not.toContain("transition-all");
      expect(source, `${file} no Sparkles`).not.toMatch(/\bSparkles\b/u);
      expect(source, `${file} no = {} default props`).not.toMatch(/\)\s*:\s*[^=]*=\s*\{\s*\}/u);
      expect(source, `${file} no motion library on the home chunk`).not.toMatch(/from "(?:motion|framer-motion|gsap)/u);
    }
  });

  it("홈 CSS는 원시 색·transition: all·보라(270~320°) 0건이고 움직임 줄이기 가드를 둔다", () => {
    for (const file of HOME_CSS) {
      const css = readFileSync(file, "utf8");
      expect(css.split("\n").length, `${file} <= 800 lines`).toBeLessThanOrEqual(800);
      expect(css, `${file} no raw hex`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(css, `${file} no rgb/hsl`).not.toMatch(/\brgba?\s*\(|\bhsla?\s*\(/u);
      expect(css, `${file} no transition: all`).not.toMatch(/transition\s*:\s*all\b|transition-all/u);
      expect(css, `${file} reduced motion`).toContain("@media (prefers-reduced-motion: reduce)");
      expect(extractOklchHues(css).filter((hue) => hue >= 270 && hue <= 320), `${file} zero violet hues`).toEqual([]);
    }
    const bands = readFileSync(HOME_CSS[1], "utf8");
    // 리빌은 처음 들어올 때 한 번(240~420ms), 카드는 50ms 간격으로 차례로.
    expect(bands).toContain('.hb-band[data-reveal="pending"] .hb-line > span');
    expect(bands).toContain("calc(120ms + var(--hb-i, 0) * 50ms)");
    expect(bands).not.toMatch(/animation\s*:[^;]*infinite/u);
    // 누름 표시는 홈 카드·주 행동에만, 에디터 크롬이 아니므로 0.97~0.98 축소를 쓴다.
    expect(bands).toContain(".hb-start-card:active { scale: 0.98; }");
  });

  it("대시보드 CSS는 스펙트럼 안료 토큰을 유지하고 고정된 --rd-on-art 폴백 외 보라가 없다", () => {
    const dashboardCss = readFileSync(DASHBOARD_CSS, "utf8");
    expect(dashboardCss).toContain("--spectrum-pigment-3d");
    expect(dashboardCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(dashboardCss).not.toMatch(/\brgba?\s*\(|\bhsla?\s*\(/u);
    expect(dashboardCss).not.toMatch(/transition\s*:\s*all\b|transition-all/u);
    const withoutFrozenArtOn = dashboardCss.replace("--rd-on-art: var(--art-on, oklch(0.97 0.012 285));", "");
    expect(extractOklchHues(withoutFrozenArtOn).filter((hue) => hue >= 270 && hue <= 320)).toEqual([]);
  });
});

it("제품 미리보기는 편집기 실제 화면을 지연 표시하고 시연은 사용자가 선택한다", () => {
  const source = readFileSync(BAND_TSX[2], "utf8");
  const paths = [...source.matchAll(/image: "([^"]+\.webp)"/gu)].map((match) => match[1]);
  expect(paths).toEqual(["proof-draw.webp", "proof-review.webp", "proof-export.webp"]);
  for (const path of paths) expect(existsSync(`apps/web/public/brand/home/${path}`)).toBe(true);
  // 예제 원고에서 찍은 화면이라는 것을 화면에 밝힌다.
  expect(source).toContain("예제 원고를 편집하는 모습이에요.");
  expect(source).toContain('aria-describedby="home-proof-caption"');
  expect(source).toContain('aria-haspopup="dialog"');
  expect(source).toContain('width={width} height={height} loading="lazy" decoding="async"');
  // 장식 번호("01 / 02 / 03")는 쓰지 않는다. 순서는 <ol>이 맡는다.
  expect(source).not.toMatch(/padStart\(2/u);
  expect(source).not.toMatch(/<video|<canvas|<iframe|useEffect|IntersectionObserver/u);
});

it("마무리 밴드 아트워크는 404 SVG 대신 실존하는 WebP(finale-wide/finale-tall)를 연결한다", () => {
  const content = readFileSync("apps/web/src/domains/marketing/home-bands/home-bands-content.ts", "utf8");
  expect(content).toContain("/brand/home/finale-wide.webp");
  expect(content).toContain("/brand/home/finale-tall.webp");
  expect(content).not.toMatch(/finale-(?:wide|tall)\.svg/u);
  expect(existsSync("apps/web/public/brand/home/finale-wide.webp")).toBe(true);
  expect(existsSync("apps/web/public/brand/home/finale-tall.webp")).toBe(true);
  const bandsCss = readFileSync("apps/web/src/domains/marketing/home-bands/home-bands.css", "utf8");
  expect(bandsCss).not.toMatch(/radial-gradient|backdrop-filter/u);
});
