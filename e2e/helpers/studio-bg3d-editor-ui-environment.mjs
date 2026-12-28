const ACTOR = {
  id: "11111111-2222-4333-8444-555555555555", name: "배경 편집기 검증 작가",
  email: "bg3d-ui@example.test", image: null, role: "creator",
};
const EMPTY_LIBRARY = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
export const BG3D_UI_AUTH_MODE = process.env.STUDIO_BG3D_UI_AUTH ?? "guest";
if (!["guest", "fixture"].includes(BG3D_UI_AUTH_MODE)) throw new Error("화면 검증 인증 모드는 guest 또는 fixture여야 해요.");

/**
 * @typedef {import("@playwright/test").Page} Page
 * @typedef {{text: string, location: ReturnType<import("@playwright/test").ConsoleMessage["location"]>}} ConsoleEntry
 * @typedef {{
 *   pageErrors: string[],
 *   consoleErrors: ConsoleEntry[],
 *   consoleWarnings: ConsoleEntry[],
 *   failedRequests: {url: string, method: string, failure: string | undefined}[],
 *   httpErrors: {url: string, status: number}[],
 *   mockedApi: {method: string, path: string, status: number}[]
 * }} EditorDiagnostics
 */

/**
 * 실제 API에 쓰지 않는 로컬 화면 검사다. 알려지지 않은 API는 성공 응답으로 덮지 않는다.
 * @param {Page} page
 * @param {string} origin
 * @param {EditorDiagnostics} diagnostics
 * @param {{localDraftOnly?: boolean}} [options]
 */
export async function prepareBg3dEditorUiEnvironment(page, origin, diagnostics, { localDraftOnly = false } = {}) {
  const actor = BG3D_UI_AUTH_MODE === "fixture" ? ACTOR : null;
  const capabilitiesReport = {
    // 로컬 원고 전용 서버는 검사 중 클라우드 저장이 열리지 않는다. 재조회 시점을 명시해
    // 고해상도 캡처 중 같은 고정 응답을 받으려고 30초마다 타임아웃을 시작하지 않는다.
    status: localDraftOnly ? "degraded" : "available", incidentId: null,
    retryAfterSeconds: localDraftOnly ? 900 : null, checkedAt: new Date().toISOString(),
    capabilities: { publicCatalog: "available", authSession: "available", communityRead: "available",
      communityWrite: "available", marketplaceRead: "available", studioLocalEditing: "available",
      studioProjectRead: "available", studioCloudSave: localDraftOnly ? "unavailable" : "available",
      realtimeCollaboration: localDraftOnly ? "unavailable" : "available", publishing: "available", serverAi: "available" },
  };
  await page.addInitScript(({ expectedOrigin, localCapabilities }) => {
    if (location.origin !== expectedOrigin || window !== window.top) return;
    if (localCapabilities) {
      Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true });
      localStorage.setItem("toonspectrum:service-capabilities:v1", JSON.stringify(localCapabilities));
    }
    for (const key of ["toonstudio-auth-session", "toonstudio-auth-session-v1"]) {
      localStorage.removeItem(key); sessionStorage.removeItem(key);
    }
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    localStorage.setItem("toonstudio-studio-quick-start-dismissed", "1");
    localStorage.setItem("toonstudio-studio-mobile-hint-dismissed", "1");
    localStorage.setItem("toonstudio.canvas-start-dock.v1", "collapsed");
    localStorage.setItem("toonstudio-studio-beta-notice-acknowledged", "2026-09-24-data-and-policy-v1");
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, { expectedOrigin: origin, localCapabilities: localDraftOnly ? capabilitiesReport : null });
  await page.route("**/api/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    let body, status = 200;
    if (path === "/api/auth/session" && request.method() === "GET") body = { authenticated: actor !== null, user: actor };
    else if (path === "/api/auth/providers") body = { email: { available: true, reason: "configured" } };
    else if (path === "/api/me" && actor) body = { ...EMPTY_LIBRARY, profile: { ...actor, avatar: null, bio: null, regionSettings: null } };
    else if (path === "/api/me/merge" && actor) body = { ...EMPTY_LIBRARY, collectionIdMap: {} };
    // 기존 creator-adaptive-onboarding E2E와 같은 빈 읽기 계약이다. PUT 저장은 성공 처리하지 않는다.
    else if (request.method() === "GET" && ["/api/creator/role-workspaces/global", "/api/creator/role-workspaces/draft"].includes(path)) {
      body = { projectKey: path.endsWith("/global") ? "global" : "draft", revision: 0, document: {}, updatedAt: null };
    }
    else if (path === "/api/health/live") body = { status: "ok" };
    else if (path === "/api/health/capabilities") body = capabilitiesReport;
    else if (path === "/api/studio-project-library") body = { projects: [] };
    else if (path === "/api/studio-ai/status") body = { configured: false, requiresAuth: true };
    else { status = 503; body = { error: "BG3D_UI_LOCAL_API_NOT_PROVIDED" }; }
    diagnostics.mockedApi.push({ method: request.method(), path, status });
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }) });
  await page.addLocatorHandler(onboarding, async () => {
    await onboarding.getByRole("button", { name: "나중에 설정", exact: true }).click();
  });
  await page.addLocatorHandler(page.locator('[data-studio-first-publish-suggestion="true"]'), async suggestion => {
    await suggestion.getByRole("button", { name: "게시 준비 제안 닫기" }).click();
  });
}

/** @param {Page} page */
export function attachBg3dEditorUiDiagnostics(page) {
  /** @type {EditorDiagnostics} */
  const result = { pageErrors: [], consoleErrors: [], consoleWarnings: [], failedRequests: [], httpErrors: [], mockedApi: [] };
  page.on("pageerror", error => result.pageErrors.push(error.message));
  page.on("console", message => {
    const record = { text: message.text(), location: message.location() };
    if (message.type() === "error") result.consoleErrors.push(record);
    if (message.type() === "warning") result.consoleWarnings.push(record);
  });
  page.on("requestfailed", request => result.failedRequests.push({ url: request.url(), method: request.method(), failure: request.failure()?.errorText }));
  page.on("response", response => { if (response.status() >= 400) result.httpErrors.push({ url: response.url(), status: response.status() }); });
  return result;
}

/**
 * API fixture 오류도 원문을 남긴다. 실제 자산/모듈 오류와 로컬 서비스 한계를 분리할 뿐 지우지 않는다.
 * @param {EditorDiagnostics} diagnostics
 */
export function summarizeBg3dEditorUiDiagnostics(diagnostics) {
  const unavailable = new Set(diagnostics.mockedApi.filter(item => item.status >= 400).map(item => item.path));
  /** @param {string} url */
  const isMock = url => { try { return unavailable.has(new URL(url).pathname); } catch { return false; } };
  return {
    pageErrors: diagnostics.pageErrors.length,
    consoleErrorsTotal: diagnostics.consoleErrors.length,
    mockedUnavailableApi: [...unavailable],
    unexpectedHttpErrors: diagnostics.httpErrors.filter(item => !isMock(item.url)),
    expectedMockHttpErrors: diagnostics.httpErrors.filter(item => isMock(item.url)),
    failedRequests: diagnostics.failedRequests.slice(),
    unexpectedConsoleErrors: diagnostics.consoleErrors.filter(item => !(isMock(item.location.url) && item.text.includes("Failed to load resource"))),
  };
}
