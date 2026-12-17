import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PRODUCT_IDENTITY } from "@/shared/lib/product-identity";

const EXPERIENCE_SOURCE = "apps/web/src/domains/marketing/CreatorHomeExperience.tsx";
const INTRODUCTION_SOURCE = "apps/web/src/domains/marketing/CreatorStudioIntroduction.tsx";
const NARRATIVE_SOURCE = "apps/web/src/domains/marketing/StudioIntroNarrative.tsx";
const WRAPPER_STYLES = "apps/web/src/domains/marketing/studio-introduction.css";
const TOUR_STYLES = "apps/web/src/domains/marketing/studio-tour.css";
const INTENT_STYLES = "apps/web/src/domains/marketing/intent-start.css";
const MOCK_SOURCE = "apps/web/src/domains/marketing/public/intro-studio-window.tsx";
const MOCK_STYLES = "apps/web/src/domains/marketing/public/intro-studio-window.css";
const PRODUCT_IDENTITY_SOURCE = "apps/web/src/shared/lib/product-identity.ts";
const THEME_ART_SOURCE = "apps/web/src/domains/marketing/creator-theme-art.ts";
const THEME_SCENES_SOURCE = "apps/web/src/shared/lib/theme-scene-assets.ts";
const ROOT_HOME_SOURCE = "apps/web/src/domains/creator-resources/CreatorHomePage.tsx";
const APP_SHELL_SOURCE = "apps/web/src/app/AppShell.tsx";
const APP_ENTRY_SOURCE = "apps/web/src/app/main.tsx";
const INDEX_SOURCE = "apps/web/index.html";
const MANIFEST_SOURCE = "apps/web/public/manifest.webmanifest";
const BRAND_MANIFEST_SOURCE = "apps/web/public/brand/jewel-atelier-v1/manifest.webmanifest";
const LLMS_SOURCE = "apps/web/public/llms.txt";
const BUSINESS_SOURCE = "packages/contracts/src/business.ts";
const FOOTER_KO_SOURCE = "apps/web/public/i18n/app/footer/ko.json";

describe("creator home experience contracts", () => {
  it("renders a separate public root without mounting the private workspace", () => {
    const source = readFileSync(ROOT_HOME_SOURCE, "utf8");
    expect(source).toContain("<CreatorHomeExperience />");
    expect(source).not.toContain("<StudioWorkspacePage");
    const routes = readFileSync("apps/web/src/app/routes/groups/marketing.routes.tsx", "utf8");
    // lazy 선언은 route-group 줄 수 상한 때문에 marketing-route-pages.ts 가 소유한다.
    const pages = readFileSync("apps/web/src/app/routes/groups/marketing-route-pages.ts", "utf8");
    expect(routes).toContain('path: "/about/studio"');
    expect(routes).toContain('path: "/about/studio", element: <StudioIntroductionPage />');
    expect(pages).toContain('default: module.CreatorHomeExperience');
    expect(source).not.toContain("CreatorHubEntry");
    expect(source).toContain('pathname: "/about/studio"');
  });

  it("keeps / as the reference dashboard and makes /about/studio a narrative with the studio tour as one section", () => {
    const source = readFileSync(EXPERIENCE_SOURCE, "utf8");
    const introduction = readFileSync(INTRODUCTION_SOURCE, "utf8");
    const narrative = readFileSync(NARRATIVE_SOURCE, "utf8");
    const identity = readFileSync(PRODUCT_IDENTITY_SOURCE, "utf8");
    // 같은 컴포넌트가 두 화면을 그린다: 경로가 /about/studio일 때만 소개 서사.
    expect(source).toContain('const introduction = pathname === "/about/studio"');
    expect(source).toContain("{!introduction && <ReferenceCreatorDashboard />}");
    expect(source).toContain('data-creator-home="production-first"');
    expect(source).toContain('data-creator-experience="all-in-one-studio-v3"');
    expect(source).toContain('data-product-direction="planning-to-publishing"');
    expect(source).toContain("data-theme-art={resolvedTheme}");
    expect(source).toContain("useTheme((state) => state.resolvedTheme)");
    // 소개 서사는 요소 규칙을 거는 옛 래퍼 클래스 없이 그린다(홈만 .creator-experience·.creator-flagship).
    expect(source).toContain('cx("creator-home", !introduction && "creator-experience creator-flagship")');
    // 탭이 아니라 한 번에 읽히는 서사: 히어로 아트 → 바로 시작 → 제작 흐름 → 기능 브리지 → 화면 구성 둘러보기 → 재료·협업·도움 → 마감.
    expect(source).not.toContain("<IntroTabs");
    // 첫 컷은 다섯 공정 컷을 직접 넘겨 보는 무대 하나다(예전 장식 히어로 대신).
    expect(introduction).toContain("<StageCutBuilder");
    expect(introduction).toContain("<StudioIntroFlow />");
    expect(introduction).toContain("<StudioIntroBridge />");
    expect(introduction).toContain("<StudioIntroClosing />");
    expect(introduction).toContain('id="creator-tour"');
    expect(introduction).toContain('id="creator-start"');
    expect(introduction).toContain('<ProductIntentStart headingId="creator-toolkit-title" />');
    expect(introduction).toContain("<StudioAnnotatedTour />");
    expect(introduction).toContain("<StudioSupportLinks />");
    expect(introduction).toContain('<AboutJourneyPager current="/about/studio" />');
    expect(source).toContain('import { useCreatorHomeSectionNavigation } from "./use-creator-home-section-navigation"');
    expect(source).toContain("useCreatorHomeSectionNavigation();");
    // 첫 화면: 한 문장 + 무대의 열기 단추 하나. 새 작품·내 작업은 같은 무대의 ⋯에 있다.
    expect(introduction).toContain('{ label: bi("새 작품", "New work"), to: "/create", icon: Plus }');
    expect(introduction).toContain('{ label: bi("내 작업", "My work"), to: "/studio", icon: FolderKanban }');
    // 서사 본문(StudioIntroNarrative): 흐름·브리지 섹션 앵커와 마감 제목. 생성형 그림·영상은 쓰지 않는다.
    expect(narrative).toContain('id="creator-flow"');
    expect(narrative).toContain('id="creator-bridge"');
    expect(narrative).toContain('id="creator-closing-title"');
    expect(narrative).not.toMatch(/\.webp|\.mp4|<video|<img/u);
    expect(identity).toContain('href: "/story-lab"');
    expect(identity).toContain('href: "/studio/bg3d"');
    expect(identity).toContain('href: "/studio/assets"');
    expect(identity).toContain('href: "/studio/publish"');
    expect(identity).toContain('href: "/production"');
    expect(identity).toContain("웹툰 제작과 연재 관리");
    expect(introduction).toContain("PRODUCT_IDENTITY.ko.headline");
    expect(identity).not.toContain("올인원");
    expect(`${source}\n${identity}`).not.toContain("그림은 익숙한 도구에서");
    expect(`${source}\n${identity}`).not.toContain("기존 드로잉 도구 그대로");
    expect(`${source}\n${identity}`).not.toContain("Keep your drawing tools");
  });

  it("keeps the first load lightweight: no player, no heavy launchpad, and only one eager artwork", () => {
    const source = readFileSync(EXPERIENCE_SOURCE, "utf8");
    for (const heavyweight of [
      "AtelierWorkbenchDemo",
      "CreatorBrandFilm",
      "CreatorLaunchpad",
      "CreatorReferenceSearch",
      "CreatorWorkspaceReadiness",
      "CreatorHomeCinematic",
    ]) {
      expect(source).not.toContain(heavyweight);
    }
    expect(source).not.toMatch(/from ["'](?:remotion|@remotion|.*StudioPage)/u);
    expect(source).not.toContain("<img");
    // 예시 편집기: 캔버스 한 장만 즉시, 나머지 썸네일은 지연 로드. 장식이라 보조기술에서는 숨긴다.
    const mock = readFileSync(MOCK_SOURCE, "utf8");
    expect(mock.match(/fetchPriority="high"/gu)).toHaveLength(1);
    expect(mock).toContain('loading="lazy"');
    expect(mock).toContain('<div className="isw-window" aria-hidden="true">');
    expect(existsSync("apps/web/public/brand/illustrated-20260928/canvas-noir-640.webp")).toBe(true);
  });

  it("keeps anti-clipping, touch, focus, reduced-motion and forced-color contracts in the styles", () => {
    const wrapper = readFileSync(WRAPPER_STYLES, "utf8");
    const tour = readFileSync(TOUR_STYLES, "utf8");
    const intent = readFileSync(INTENT_STYLES, "utf8");
    const mock = readFileSync(MOCK_STYLES, "utf8");
    // 홈 래퍼: 가로 넘침 방지·초점·감속.
    expect(wrapper).toContain('data-creator-experience="all-in-one-studio-v3"');
    expect(wrapper).toContain("overflow-x: clip");
    expect(wrapper).toContain("max-inline-size: 100%");
    expect(wrapper).toContain(":focus-visible");
    expect(wrapper).toContain("@media (prefers-reduced-motion: reduce)");
    // 둘러보기 층: 토큰·가로 넘침·패널 초점.
    expect(tour).toContain('.creator-home[data-home-view="introduction"]');
    expect(tour).toContain("overflow-x: clip");
    expect(tour).toContain(":focus-visible");
    expect(tour).toContain("env(safe-area-inset-bottom)");
    // 시작 선택기: 좁은 화면·감속.
    expect(intent).toContain("@media (max-width: 720px)");
    expect(intent).toContain("@media (prefers-reduced-motion: reduce)");
    // 예시 편집기: 컨테이너 반응·감속(완성된 장면으로 멈춤)·강제 색상.
    expect(mock).toContain("@container (max-width: 30rem)");
    expect(mock).toContain("@media (prefers-reduced-motion: reduce)");
    expect(mock).toContain("animation: none !important");
    expect(mock).toContain("@media (forced-colors: active)");
  });

  it("keeps public metadata, install surfaces and the legal service description aligned", () => {
    const index = readFileSync(INDEX_SOURCE, "utf8");
    const manifest = JSON.parse(readFileSync(MANIFEST_SOURCE, "utf8")) as { description: string };
    const ribbonManifest = JSON.parse(readFileSync(BRAND_MANIFEST_SOURCE, "utf8")) as { description: string };
    const llms = readFileSync(LLMS_SOURCE, "utf8");
    const business = readFileSync(BUSINESS_SOURCE, "utf8");
    const footer = JSON.parse(readFileSync(FOOTER_KO_SOURCE, "utf8")) as Record<string, string>;
    expect(index).toContain(`<title>${PRODUCT_IDENTITY.ko.seoTitle}</title>`);
    expect(index).toContain(PRODUCT_IDENTITY.ko.seoDescription);
    const slogan = PRODUCT_IDENTITY.ko.headline.join(" ");
    expect(manifest.description).toContain(slogan);
    expect(manifest.description).toContain("다음 화 마감");
    expect(llms).toContain(slogan);
    expect(llms).toContain("[연재 관리](https://www.toonstudio.cloud/production)");
    expect(llms).toContain("[검수·내보내기](https://www.toonstudio.cloud/studio/publish)");
    expect(ribbonManifest.description).toBe(manifest.description);
    expect(llms).toContain("브라우저 웹툰 작업실");
    // 문서 제목·공유 카드·설치 정보·푸터는 과장어("올인원", "모든 것을 한곳에서") 없이 같은 약속을 한다.
    for (const surface of [index, manifest.description, llms, footer["footer.tagline"]]) {
      expect(surface).not.toMatch(/올인원|모든 것을 한곳에서/u);
    }
    expect(business).toContain("웹툰 기획·제작·협업·연재");
    expect(footer["footer.tagline"]).toBe(slogan);
    for (const lang of ["ko", "en"] as const) {
      const copy = PRODUCT_IDENTITY[lang];
      const bundle = JSON.parse(readFileSync(`apps/web/public/i18n/app/footer/${lang}.json`, "utf8"));
      expect(bundle["footer.tagline"]).toBe(copy.headline.join(" "));
      expect(bundle["footer.description.primary"]).toBe(copy.description);
      expect(bundle["footer.description.secondary"]).toBe(copy.promise);
    }
  });

  it("assigns every design theme a distinct local scene instead of recolouring one hero", () => {
    const source = readFileSync(THEME_ART_SOURCE, "utf8");
    const scenes = readFileSync(THEME_SCENES_SOURCE, "utf8");
    for (const theme of ["aurora", "blossom", "starlight", "dark", "light", "graphite", "midnight", "sepia", "contrast"]) {
      expect(source).toContain(`${theme}: direction("${theme}"`);
    }
    const scenePaths = [...scenes.matchAll(/src: "(\/brand\/theme-scenes\/[^"]+\.svg)"/gu)].map((match) => match[1]);
    expect(scenePaths).toHaveLength(9);
    expect(new Set(scenePaths).size).toBe(9);
    for (const path of scenePaths) expect(existsSync(`apps/web/public${path}`)).toBe(true);
    expect(source).toContain("/brand/atelier-world.webp");
    expect(source).toContain("/brand/atelier-process.webp");
    expect(source).toContain("/brand/atelier-materials.webp");
    expect(`${source}\n${scenes}`).not.toMatch(/https?:\/\//u);
  });

  it("tracks allow-listed destinations, captures installability before render and opens install help only on request", () => {
    const shell = readFileSync(APP_SHELL_SOURCE, "utf8");
    const entry = readFileSync(APP_ENTRY_SOURCE, "utf8");
    expect(shell).toContain("<CreatorContinuityTracker />");
    expect(shell).toContain("recordCreatorDestination(pathname, search)");
    // 설치 안내는 저절로 뜨지 않는다: 셸에는 안내 배너가 없고, '앱 설치'를 눌러 보낸 이벤트로만 연다.
    expect(shell).not.toContain("<PwaInstallNudge");
    expect(shell).toContain("<PwaInstallShowcaseHost />");
    const showcase = readFileSync("apps/web/src/shared/pwa/PwaInstallShowcaseHost.tsx", "utf8");
    expect(showcase).toContain("window.addEventListener(PWA_INSTALL_SHOWCASE_OPEN_EVENT, onManualOpen)");
    expect(entry).toContain("initializePwaInstallCapture();");
    expect(entry).toContain("initializeCreatorContinuity();");
    expect(entry.indexOf("initializePwaInstallCapture();")).toBeLessThan(entry.indexOf("createRoot("));
  });
});
