import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveShellChrome, usesFloatingServiceNotice } from "./shell-chrome-policy";

const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
const compatibilityBridge = readFileSync(new URL("./BrowserCompatibilityBridge.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("./AppShell.tsx", import.meta.url), "utf8");
// 몰입 예외 목록의 단일 기준은 shell-chrome-policy — AppShell은 위임만 한다.
const shellPolicy = readFileSync(new URL("./shell-chrome-policy.ts", import.meta.url), "utf8");
const effects = readFileSync(new URL("./RouteScrollRestoration.tsx", import.meta.url), "utf8");

describe("public shell integration", () => {
  it("isolates the retained optional chunk without conditionally remounting its owner", () => {
    expect(app).toMatch(/<ErrorBoundary resetKey=\{pathname\}>\s*<Suspense fallback=\{null\}>\s*<StudioBg3dRetainedOwnerHost\s*\/>\s*<\/Suspense>\s*<\/ErrorBoundary>/u);
    expect(app).not.toMatch(/<StudioBg3dRetainedOwnerHost[^>]*\bkey=/u);
  });

  it("keeps the soundtrack controller mounted while hiding and suspending it on isolated routes", () => {
    expect(app).toContain("const SiteBackgroundMusicPlayer = lazy(");
    expect(app).not.toContain('import { SiteBackgroundMusicPlayer }');
    expect(app).toContain("<SiteBackgroundMusicPlayer suspended={isolatedChrome} />");
    // Virtual home suppresses chromeOverlay: the soundtrack must not live inside it.
    expect(app.indexOf("<SiteBackgroundMusicPlayer suspended={isolatedChrome} />")).toBeLessThan(app.indexOf("<AppShell"));
    expect(app.match(/<SiteBackgroundMusicPlayer suspended=/gu)).toHaveLength(1);
    expect(app.indexOf("<SiteBackgroundMusicPlayer suspended={isolatedChrome} />")).toBeLessThan(app.indexOf("{!isolatedChrome ? ("));
  });

  it("does not make footer links wait for a user scroll", () => {
    const footer = app.split("function DeferredFooter(")[1].split("\nfunction ")[0];
    // 떠 있는 '맨 위로' 단추는 없다: 아래 탭을 다시 누르면 맨 위로 올라간다.
    expect(app).not.toContain("BackToTop");
    expect(footer).toContain("<SiteFooter />");
    expect(footer).toContain("if (!ready && !immediate) return null;");
    expect(app).toContain("<DeferredFooter immediate={publicExperience} />");
  });

  it("오프라인 작업실 홈에서는 상태 안내를 흐름에 배치해 작업 버튼을 가리지 않는다", () => {
    expect(shell).toContain("<ServiceDegradedBanner immersive={usesFloatingServiceNotice(normalizedPath, shellChrome, {");
    expect(shell).toContain('focusedTask: taskRoute?.chrome === "focused"');
    const home = resolveShellChrome({ pathname: "/home", normalizedPath: "/home", hasTaskRoute: false, protectedCampus: false });
    const offline = resolveShellChrome({ pathname: "/offline", normalizedPath: "/offline", hasTaskRoute: false, protectedCampus: true });
    expect(usesFloatingServiceNotice("/home", home)).toBe(false);
    expect(usesFloatingServiceNotice("/offline", offline)).toBe(false);
  });

  it("죽은 SiteCreationCompass를 마운트하지 않고 연결 안내는 공개 셸에 유지한다", () => {
    expect(shell).not.toContain("SiteCreationCompass");
    expect(shell).toContain("{enhancedSite ? <SiteConnectionNotice /> : null}");
  });

  it("PwaConnectionPulse·SiteConnectionNotice·비인증 StoreSync·미보유 프로젝트 브리지를 첫 페인트 뒤로 미룬다", () => {
    expect(shell).toMatch(/const PwaConnectionPulse = lazy\(\(\) => afterPublicFirstPaint\(/u);
    expect(shell).toMatch(/const SiteConnectionNotice = lazy\(\(\) => afterPublicFirstPaint\(/u);
    const shellBody = shell.split("export function AppShell(")[1] ?? "";
    expect(shellBody).toContain("<DeferredStoreSync />");
    expect(shellBody).not.toContain("<StoreSync />");
    expect(shell).toContain("if (!authenticated && !paintReady) return null;");
    expect(shellBody).toContain("<DeferredActiveProjectContextBridge pathname={pathname} search={search} />");
    expect(shellBody).not.toContain("<ActiveProjectContextBridge />");
    expect(shell).toContain("const STUDIO_PROJECT_LIBRARY_STORAGE_KEY = \"toonspectrum:studio-project-library:v1\";");
    expect(shell).toContain("window.localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)");
  });

  it("retains a single lifecycle-preserving owner for history and late fragments", () => {
    expect(shell.match(/<RouteScrollRestoration\s*\/>/gu)).toHaveLength(1);
    expect(shell).not.toContain("<PublicSiteNavigationEffects");
    expect(shell).not.toContain("<ScrollToTop");
    expect(effects).toContain("shouldPreserveStudioRouteLifecycle(previous, current)");
    expect(effects.indexOf("if (isStudioRoutePathname(pathname))")).toBeLessThan(effects.indexOf("new MutationObserver"));
    expect(effects).toContain('navigation === "POP"');
    expect(effects).toContain('anchor.focus({ preventScroll: true })');
    expect(effects).toContain('mutation?.disconnect()');
  });

  it("keeps optional browser diagnostics and guarded storage out of the initial app bundle", () => {
    expect(app).toContain("const BrowserCompatibilityBridge = lazy(");
    expect(app).not.toContain('import { checkBrowserCompatibility');
    expect(compatibilityBridge).toContain("hasDismissedBrowserCompatibility()");
    expect(compatibilityBridge).toContain("dismissBrowserCompatibility()");
    expect(app).not.toContain("sessionStorage.getItem");
    expect(app).not.toContain("sessionStorage.setItem");
    expect(compatibilityBridge).not.toContain("sessionStorage.getItem");
    expect(compatibilityBridge).not.toContain("sessionStorage.setItem");
  });

  it("loads global tooltip guidance as an immediate non-blocking chunk", () => {
    expect(shell).toContain("const AccessibleTooltipLayer = lazy(");
    expect(shell).not.toContain('import { AccessibleTooltipLayer }');
    expect(shell).toContain("<Suspense fallback={null}><AccessibleTooltipLayer /></Suspense>");
  });

  it("본문 끝에 '다음으로' 목록을 쌓지 않는다: 다른 길은 머리·레일·아래 탭이 맡는다", () => {
    expect(shell).not.toContain("SiteNextSteps");
    expect(shell).not.toContain('from "@/shared/components/site-experience/site-experience-model"');
    // 첫 방문 안내 띠는 본문 맨 위 자리(한 곳)로 밀려 들어온다.
    expect(shell.match(/ref=\{registerShellNoticeSlot\}/gu)).toHaveLength(1);
  });

  it("PWA 설치 안내는 스스로 뜨지 않고 '앱 설치'로만 열며, 셸과 호스트 이중 게이트로 발표·영상 화면에서 제외한다", () => {
    expect(shell).toContain("const pwaInstallPromptAllowed = supportsPwaInstallPrompts(pathname);");
    expect(shell).toContain("pwaInstallPromptAllowed ? (");
    // 떠 있는 설치 알약(자동)은 셸에 두지 않는다.
    expect(shell).not.toContain("<PwaInstallNudge");
    const showcaseHost = readFileSync(new URL("../shared/pwa/PwaInstallShowcaseHost.tsx", import.meta.url), "utf8");
    expect(showcaseHost).toContain("supportsPwaInstallPrompts(pathname)");
    expect(showcaseHost).toContain("window.addEventListener(PWA_INSTALL_SHOWCASE_OPEN_EVENT, onManualOpen)");
    expect(showcaseHost).not.toMatch(/setTimeout\([^)]*setOpen\(true\)/u);
    const menuUtilities = readFileSync(new URL("../shared/components/SiteMenuUtilities.tsx", import.meta.url), "utf8");
    expect(menuUtilities).toContain("openPwaInstallShowcase");
  });

  it("공개 쪽 끝에 그림 목록(다음으로)을 붙이지 않고, 몰입 화면은 머리·바닥·덮개를 정책 한곳에서 뺀다", () => {
    expect(shell).not.toContain("PublicSiteNextSteps");
    expect(shell).not.toContain("supportsPublicSiteOnwardJourney");
    expect(shell).not.toContain('public-site-wayfinder');
    expect(shell).not.toContain('<PublicSiteWayfinder');
    expect(shell).toContain('{immersiveVirtualExperience ? null : header}');
    expect(shell).toContain('{immersiveVirtualExperience ? null : footer}');
    expect(shell.match(/<SpatialCampusFrame binding=/gu)).toHaveLength(1);
    const campus = readFileSync(new URL("./spatial-campus/SpatialCampusFrame.tsx", import.meta.url), "utf8");
    expect(campus.match(/<WorkspaceTaskFrame route=/gu)).toHaveLength(1);
    expect(shell).toContain('immersiveVirtualExperience ? null : chromeOverlay');
    // 몰입 예외 목록은 정책 모듈 한곳에만 존재하고 AppShell은 그 판정을 위임받는다.
    expect(shell).toContain("resolveShellChrome({");
    expect(shell).not.toContain("IMMERSIVE_VIRTUAL_HOME_PATHS");
    const normalizedPolicy = shellPolicy.replace(/\s+/gu, " ");
    const immersiveHomeRoutes = shellPolicy.match(
      /IMMERSIVE_VIRTUAL_HOME_PATHS[^=]*=\s*(\[[\s\S]*?\])/u,
    )?.[1];
    expect(immersiveHomeRoutes).toBeDefined();
    expect([...((immersiveHomeRoutes ?? "").matchAll(/"([^"]+)"/gu))].map((match) => match[1]))
      .toEqual(["/home", "/hub", "/studio", "/studio/space", "/onboarding/character"]);
    expect(normalizedPolicy).toContain('normalizedPath === "/team" || normalizedPath.startsWith("/team/")');
    expect(normalizedPolicy).toContain('const immersiveVirtualExperience = immersiveVirtualHome || immersiveVirtualProject || immersiveReader || immersiveWatch || input.hasTaskRoute || input.protectedCampus;');
    // 본문 화면은 셸의 라우터 한곳에서만 그린다(덧붙는 꼬리 목록 없음).
    expect(shell.match(/<AppRouter \/>/gu)).toHaveLength(1);
  });
});


it("웹툰 리더는 자체 메뉴를 유지하고 캠퍼스 작업 내비를 중복하지 않는다", () => {
  expect(shell).toContain("immersiveReader || immersiveWatch ? null : campus");
  expect(shell).toContain("immersiveReader || immersiveWatch ? null : taskRoute");
  expect(shell).toContain("immersiveVirtualHome || immersiveReader || immersiveWatch || taskRoute !== null");
  expect(shell).toContain("resolveShellChrome({");
});
