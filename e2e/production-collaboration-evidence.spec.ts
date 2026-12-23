import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request as PlaywrightRequest } from "@playwright/test";
import {
  COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
  COMMUNITY_PARTICIPATION_RETENTION_DAYS,
  CommunityParticipationSchema,
  type CommunityParticipationInput,
} from "@toonstudio/contracts/community-participation";
import { createProductionProjectAggregate } from "@toonstudio/contracts/production";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";

import { openDeskRow, openDeskTool } from "./fixtures/production-desk";

const PROJECT_ID = "collaboration-feedback-project";
const ACTOR = { id: "collaboration-feedback-owner", name: "협업 검증 사용자", email: null, image: null, role: "user" };
const ACCESS = { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" };
const EMPTY_LIBRARY = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };

interface BrowserErrorRecord {
  readonly path: string;
  readonly method: string | null;
  readonly status: number | null;
}

interface BrowserErrors {
  readonly pendingApiRequests: Map<PlaywrightRequest, BrowserErrorRecord>;
  readonly consoleErrors: BrowserErrorRecord[];
  readonly pageErrors: BrowserErrorRecord[];
  readonly failedRequests: BrowserErrorRecord[];
  readonly httpErrors: BrowserErrorRecord[];
  readonly lifecycleCleanups: BrowserErrorRecord[];
  readonly completedMergeReplacements: BrowserErrorRecord[];
}

/** 오류 진단에는 본문·쿼리·인증값 대신 경로와 상태만 남긴다. */
function diagnosticPath(value: string): string {
  try {
    const url = new URL(value);
    return ["http:", "https:", "ws:", "wss:"].includes(url.protocol) ? url.pathname : `[${url.protocol}]`;
  } catch {
    return "[unknown]";
  }
}

function collectBrowserErrors(page: Page): BrowserErrors {
  const errors: BrowserErrors = { pendingApiRequests: new Map(), consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [],
    lifecycleCleanups: [], completedMergeReplacements: [] };
  const mergeStarts = new WeakMap<PlaywrightRequest, { readonly ordinal: number; readonly startedAt: number }>();
  const mergeStatuses = new WeakMap<PlaywrightRequest, number>();
  const allowDevelopmentCleanup = process.env.TOONSTUDIO_E2E_PREVIEW !== "1";
  let mergeRequests = 0;
  page.context().on("request", (request) => {
    const path = diagnosticPath(request.url());
    if (path.startsWith("/api/")) errors.pendingApiRequests.set(request, { path, method: request.method(), status: null });
    if (request.method() !== "POST" || diagnosticPath(request.url()) !== "/api/me/merge") return;
    mergeRequests += 1;
    mergeStarts.set(request, { ordinal: mergeRequests, startedAt: performance.now() });
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.consoleErrors.push({ path: diagnosticPath(message.location().url || page.url()), method: null, status: null });
  });
  page.on("pageerror", () => errors.pageErrors.push({ path: diagnosticPath(page.url()), method: null, status: null }));
  page.context().on("requestfailed", (request) => {
    errors.pendingApiRequests.delete(request);
    const failure = { path: diagnosticPath(request.url()), method: request.method(), status: null };
    const start = mergeStarts.get(request);
    // 개발 StrictMode가 StoreSync의 첫 effect를 정리할 때만 구분한다. 15초 timeout은 포함하지 않는다.
    if (allowDevelopmentCleanup && start?.ordinal === 1 && performance.now() - start.startedAt < 1_000
      && request.failure()?.errorText === "net::ERR_ABORTED" && errors.lifecycleCleanups.length === 0) {
      errors.lifecycleCleanups.push(failure);
    } else {
      errors.failedRequests.push(failure);
    }
  });
  page.context().on("response", (response) => {
    const request = response.request();
    if (mergeStarts.has(request)) mergeStatuses.set(request, response.status());
    if (response.status() >= 400) errors.httpErrors.push({ path: diagnosticPath(response.url()), method: request.method(), status: response.status() });
  });
  page.context().on("requestfinished", (request) => {
    errors.pendingApiRequests.delete(request);
    // 바로 다음 요청의 완료가 필수다. 세 번째 성공으로 미완료·실패한 두 번째 요청을 대신하지 않는다.
    if (mergeStarts.get(request)?.ordinal === 2 && mergeStatuses.get(request) === 200) {
      errors.completedMergeReplacements.push({ path: diagnosticPath(request.url()), method: request.method(), status: 200 });
    }
  });
  return errors;
}

function waitForPageView(page: Page, expectedPath: string): Promise<void> {
  if (process.env.TOONSTUDIO_E2E_PREVIEW !== "1") return Promise.resolve();
  return page.context().waitForEvent("response", {
    predicate: (response) => {
      const request = response.request();
      if (request.method() !== "POST" || diagnosticPath(response.url()) !== "/api/analytics/traffic/page-view") return false;
      const payload: unknown = request.postDataJSON();
      return payload !== null && typeof payload === "object" && "path" in payload && payload.path === expectedPath;
    },
  }).then(async (response) => {
    expect(response.status()).toBe(202);
    expect(await response.finished()).toBeNull();
  });
}

async function flushBeforeHardNavigation(page: Page, errors: BrowserErrors) {
  // 실제 pagehide handler가 interval을 멈추고 visible time을 고정하므로 실제 종료 시 중복 전송하지 않는다.
  await page.evaluate(async () => {
    const originalFetch = window.fetch;
    const heartbeatCompletions: Promise<void>[] = [];
    // 원래 호출과 Promise는 보존하고, 이 pagehide에서 시작한 heartbeat의 완료만 관찰한다.
    window.fetch = function (this: unknown, ...args: Parameters<typeof window.fetch>) {
      const responsePromise = originalFetch.apply(this, args);
      if (typeof args[0] === "string"
        && /^(?:https?:\/\/[^/?#]+)?\/api\/analytics\/traffic\/heartbeat$/u.test(args[0])
        && args[1]?.method === "POST") {
        heartbeatCompletions.push(responsePromise.then(async (response) => {
          if (response.status !== 202) throw new Error(`Heartbeat returned HTTP ${response.status}`);
          await response.clone().arrayBuffer();
        }));
      }
      return responsePromise;
    };
    try {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
    } finally {
      window.fetch = originalFetch;
    }
    await Promise.all(heartbeatCompletions);
  });
  await page.waitForLoadState("load");
  await page.evaluate(async () => {
    await document.fonts?.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect.poll(() => [...errors.pendingApiRequests.values()]).toEqual([]);
  // 뒤늦게 불러오는 조각이 끝나기 전에 문서를 떠나면 요청 실패로 남는다.
  await page.waitForLoadState("networkidle");
}

async function expectNoBrowserErrors(page: Page, errors: BrowserErrors, unexpectedPaths: readonly string[]) {
  const { pendingApiRequests, lifecycleCleanups, completedMergeReplacements, ...unexpectedErrors } = errors;
  await flushBeforeHardNavigation(page, errors);
  // 같은 origin으로 init script의 저장소 접근을 보존한다.
  const terminalUrl = new URL("/__e2e__/collaboration-complete", page.url()).href;
  await page.route(terminalUrl, async (route) => {
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ status: 200, contentType: "text/html",
      body: '<!doctype html><html lang="ko"><head><title>검증 종료</title></head><body></body></html>' });
  });
  await page.goto(terminalUrl, { waitUntil: "load" });
  await expect.poll(() => [...pendingApiRequests.values()]).toEqual([]);
  expect({ ...unexpectedErrors, unexpectedPaths }).toEqual({
    consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [], unexpectedPaths: [],
  });
  if (process.env.TOONSTUDIO_E2E_PREVIEW === "1") expect(lifecycleCleanups).toEqual([]);
  if (lifecycleCleanups.length > 0) {
    expect(lifecycleCleanups).toEqual([{ path: "/api/me/merge", method: "POST", status: null }]);
    expect(completedMergeReplacements).toEqual([{ path: "/api/me/merge", method: "POST", status: 200 }]);
  }
}

async function installHttpFixture(page: Page, signedIn = false) {
  const writes: CommunityParticipationInput[] = [];
  const unexpectedPaths: string[] = [];
  const aggregate = createProductionProjectAggregate({ projectId: PROJECT_ID, workId: "collaboration-feedback-work",
    title: "협업 검증 작품", coverImageUrl: null, collaborationModel: "co-creator", ownerPartyId: "collaboration-owner-party",
    ownerUserId: ACTOR.id, ownerDisplayName: ACTOR.name, at: "2026-12-14T00:00:00.000Z" });
  // 테스트용 HTTP 경계만 제공하며 운영 API로 요청을 전달하지 않는다.
  await page.context().route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // production에서만 전송하는 실제 page-view·heartbeat intake 계약을 제공한다.
    if (request.method() === "POST" && (path === "/api/analytics/traffic/page-view" || path === "/api/analytics/traffic/heartbeat")) {
      expect(new URL(request.url()).search).toBe("");
      const body: unknown = request.postDataJSON();
      expect(request.headers()[TOONSPECTRUM_CSRF_HEADER]).toBe(TOONSPECTRUM_CSRF_HEADER_VALUE);
      expect(body).toEqual(expect.objectContaining({
        path: expect.stringMatching(/^\/production\/projects\/(?:sample-project\/(?:overview|handoff|settings)|collaboration-feedback-project\/settings)$/u),
        visitorId: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/u),
        sessionId: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/u),
      }));
      if (path.endsWith("/heartbeat")) expect(body).toEqual(expect.objectContaining({ engagedSeconds: expect.any(Number) }));
      return route.fulfill({ status: 202, json: { accepted: true } });
    }
    if (path === "/api/auth/session") return route.fulfill({ json: { authenticated: signedIn, user: signedIn ? ACTOR : null } });
    if (path === "/api/me") return route.fulfill({ json: { ...EMPTY_LIBRARY, profile: { ...ACTOR, avatar: null, bio: null, regionSettings: null } } });
    if (path === "/api/me/merge") return route.fulfill({ json: { ...EMPTY_LIBRARY, collectionIdMap: {} } });
    if (path === "/api/health/capabilities") return route.fulfill({ json: {
      status: "available", incidentId: null, retryAfterSeconds: null, checkedAt: new Date().toISOString(),
      capabilities: { publicCatalog: "available", authSession: "available", communityRead: "available", communityWrite: "available",
        marketplaceRead: "available", studioLocalEditing: "available", studioProjectRead: "available",
        studioCloudSave: "available", realtimeCollaboration: "available", publishing: "available", serverAi: "available" },
    } });
    if (path === `/api/production/projects/${PROJECT_ID}` && request.method() === "GET") return route.fulfill({ json: { aggregate, access: ACCESS } });
    if (/\/integrations\/capabilities$/u.test(path)) return route.fulfill({ json: {
      version: 1, zeroCostFirst: true, costPolicy: "zero-cost-only",
      budget: { resetsAt: "2026-12-15T00:00:00.000Z", limits: {}, used: {}, remaining: {} },
      calendar: { icsExport: true, googleTemplateLinks: true, googleApiConfigured: false, googleConnected: false },
      email: { mailtoDraft: true, gmailApiConfigured: false, googleConnected: false },
      drive: { googleApiConfigured: false, googleConnected: false, scope: "drive.file", artifacts: [] },
      notifications: { webPush: false, vapidPublicKey: null, genericWebhook: false, discord: false, ntfy: false },
      signatures: { documensoConfigured: false, selfHosted: false, hostedAllowed: false,
        manualSigningPackage: true, fallback: "download-pdf-and-sign-manually" },
      payments: { tossConfigured: false, mode: "disabled" },
      taxInvoice: { csvExport: true, googleSheetExport: false, automaticIssuance: false },
      provenance: { hashManifest: true, c2paDraft: true, trustedCertificateSigning: false },
    } });
    if (/\/integrations\/calendar$/u.test(path)) return route.fulfill({ json: { events: [] } });
    if (path === "/api/community/participation/status") return route.fulfill({ json: {
      available: true, privacyVersion: COMMUNITY_PARTICIPATION_PRIVACY_VERSION, retentionDays: COMMUNITY_PARTICIPATION_RETENTION_DAYS,
    } });
    if (path === "/api/community/participation" && request.method() === "POST") {
      const input = CommunityParticipationSchema.parse(request.postDataJSON());
      writes.push(input);
      // HTTP 성공만으로 접수 완료를 표시하지 않는지와 동일 요청 재시도를 확인한다.
      return route.fulfill({ json: { accepted: true, receiptId: writes.length === 1 ? "00000000-0000-4000-8000-000000000000" : input.submissionId } });
    }
    unexpectedPaths.push(path);
    return route.fulfill({ status: 404, json: { message: "협업 검증 fixture에 없는 API입니다." } });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  return { writes, unexpectedPaths };
}

async function dismissBetaNotice(page: Page) {
  const button = page.getByRole("button", { name: "확인했어요", exact: true });
  if (await button.isVisible()) await button.click();
}

test("샘플 협업 기록은 실제 집계와 분리되며 인계까지 연결된다", async ({ page }, testInfo) => {
  const browserErrors = collectBrowserErrors(page);
  const { unexpectedPaths } = await installHttpFixture(page);
  await Promise.all([
    waitForPageView(page, "/production/projects/sample-project/overview"),
    page.goto("/production/projects/sample-project/overview", { waitUntil: "domcontentloaded" }),
  ]);
  const evidence = page.getByTestId("production-collaboration-evidence");
  // 협업 기록은 개요 아래 "더 보기" 안의 접힌 줄이다.
  const more = page.locator("main summary").filter({ hasText: /^더 보기$/u });
  await expect(more).toBeVisible({ timeout: 120_000 });
  await dismissBetaNotice(page);
  await more.click();
  await page.locator("main summary").filter({ hasText: /^협업 기록$/u }).click();
  await expect(evidence).toBeVisible();
  await expect(evidence).toHaveAttribute("data-evidence-source", "sample");
  await expect(evidence).toContainText("예시 · 실제 사용 집계 제외");
  await expect(page.getByRole("heading", { name: "우리 팀의 협업 경험 알려주기", exact: true })).toHaveCount(0);

  for (const theme of ["light", "dark", "contrast"]) {
    await page.evaluate((value) => document.documentElement.setAttribute("data-design-theme", value), theme);
    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(viewport);
      await evidence.scrollIntoViewIfNeeded();
      const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      expect(geometry.scroll, `${theme}/${viewport.width} 문서 가로 넘침`).toBeLessThanOrEqual(geometry.width);
      const smallTargets = await evidence.locator("a:visible, button:visible, summary:visible").evaluateAll((elements) => elements
        .filter((element) => { const rect = element.getBoundingClientRect(); return rect.height < 44 || rect.width < 44; })
        .map((element) => element.textContent));
      expect(smallTargets).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`collaboration-${theme}-${viewport.width}.png`) });
    }
    const result = await new AxeBuilder({ page }).include('[data-testid="production-collaboration-evidence"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(result.violations.map((entry) => ({ id: entry.id, nodes: entry.nodes.map((node) => node.target) }))).toEqual([]);
  }
  const handoff = page.locator('a[href="/production/projects/sample-project/handoff?episode=episode-12"]').first();
  await expect(handoff).toHaveCount(1);
  await Promise.all([
    waitForPageView(page, "/production/projects/sample-project/handoff"),
    handoff.click(),
  ]);
  await expect(page).toHaveURL(/\/handoff\?episode=episode-12$/u);
  await openDeskRow(page, "분업 작업");
  await expect(page.getByTestId("division-handoff-queue")).toBeVisible();
  await flushBeforeHardNavigation(page, browserErrors);
  await Promise.all([
    waitForPageView(page, "/production/projects/sample-project/settings"),
    page.goto("/production/projects/sample-project/settings", { waitUntil: "domcontentloaded" }),
  ]);
  await openDeskTool(page, "초대·안내", "팀원 초대 마법사 · 협업 안내 킷");
  await expect(page.getByRole("heading", { name: "우리 팀의 협업 경험 알려주기", exact: true })).toHaveCount(0);
  await expectNoBrowserErrors(page, browserErrors, unexpectedPaths);
});

test("실제 프로젝트 팀 설정에서 선택 답변을 동의 후 접수하고 미확인 응답을 재시도한다", async ({ page }, testInfo) => {
  const browserErrors = collectBrowserErrors(page);
  const { writes, unexpectedPaths } = await installHttpFixture(page, true);
  await Promise.all([
    waitForPageView(page, `/production/projects/${PROJECT_ID}/settings`),
    page.goto(`/production/projects/${PROJECT_ID}/settings`, { waitUntil: "domcontentloaded" }),
  ]);
  const disclosure = page.getByRole("dialog", { name: "우리 팀 협업 경험 나누기", exact: true });
  await expect(page.locator("[data-production-desk]")).toBeVisible({ timeout: 120_000 });
  await dismissBetaNotice(page);
  await expect(page.getByRole("heading", { name: "우리 팀의 협업 경험 알려주기", exact: true })).toHaveCount(0);
  await openDeskTool(page, "협업 경험 나누기", "우리 팀 협업 경험 나누기");
  await expect(disclosure.getByRole("heading", { name: "우리 팀의 협업 경험 알려주기", exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
  await expect(disclosure.getByText("서버 접수를 이용할 수 있어요", { exact: true })).toBeVisible();
  await disclosure.getByLabel("지금 함께 제작하는 인원은 몇 명인가요?", { exact: true }).selectOption("2-3");
  await disclosure.getByRole("checkbox", { name: "메신저·채팅", exact: true }).check();
  await disclosure.getByLabel("협업에서 가장 자주 막히는 부분은 어디인가요?", { exact: true }).selectOption("version-confusion");
  await page.setViewportSize({ width: 375, height: 812 });
  await disclosure.scrollIntoViewIfNeeded();
  const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.width);
  await page.screenshot({ path: testInfo.outputPath("team-feedback-mobile.png") });
  const result = await new AxeBuilder({ page }).include(".production-desk-sheet")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations.map((entry) => entry.id)).toEqual([]);
  await disclosure.getByRole("button", { name: "답변 확인", exact: true }).click();
  expect(writes).toHaveLength(0);
  await disclosure.getByRole("button", { name: "동의하고 보내기", exact: true }).click();
  await expect(disclosure.getByRole("alert")).toContainText("수집·보관 동의");
  expect(writes).toHaveLength(0);
  await disclosure.getByRole("checkbox", { name: "위 항목의 수집·보관에 동의하고 참여 내용을 보냅니다 (제출 필수)", exact: true }).check();
  await disclosure.getByRole("button", { name: "동의하고 보내기", exact: true }).click();
  await expect(disclosure.getByRole("alert")).toContainText("접수 확인을 받지 못했어요");
  await expect(disclosure.getByRole("heading", { name: "팀 협업 의견이 접수됐어요", exact: true })).toHaveCount(0);
  await disclosure.getByRole("button", { name: "같은 내용으로 재시도", exact: true }).click();
  await expect(disclosure.getByRole("heading", { name: "팀 협업 의견이 접수됐어요", exact: true })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[0]).toMatchObject({ role: "creator", ageGroup: "undisclosed", consent: { storage: true, contact: false },
    answers: { teamSize: "2-3", collaborationTools: ["chat"], collaborationPain: "version-confusion" } });
  expect(writes[0]).not.toHaveProperty("contact");
  expect(writes[0]?.answers).not.toHaveProperty("handoffWait");
  expect(writes[0]).not.toHaveProperty("projectId");
  await expectNoBrowserErrors(page, browserErrors, unexpectedPaths);
});
