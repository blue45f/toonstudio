import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request as PlaywrightRequest } from "@playwright/test";
import {
  COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
  COMMUNITY_PARTICIPATION_RETENTION_DAYS,
  CommunityParticipationSchema,
  type CommunityParticipationInput,
} from "@toonstudio/contracts/community-participation";
import { createProductionProjectAggregate } from "@toonstudio/core/production";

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
  const errors: BrowserErrors = { consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [],
    lifecycleCleanups: [], completedMergeReplacements: [] };
  const mergeStarts = new WeakMap<PlaywrightRequest, { readonly ordinal: number; readonly startedAt: number }>();
  const mergeStatuses = new WeakMap<PlaywrightRequest, number>();
  const allowDevelopmentCleanup = process.env.TOONSTUDIO_E2E_PREVIEW !== "1";
  let mergeRequests = 0;
  page.on("request", (request) => {
    if (request.method() !== "POST" || diagnosticPath(request.url()) !== "/api/me/merge") return;
    mergeRequests += 1;
    mergeStarts.set(request, { ordinal: mergeRequests, startedAt: performance.now() });
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.consoleErrors.push({ path: diagnosticPath(message.location().url || page.url()), method: null, status: null });
  });
  page.on("pageerror", () => errors.pageErrors.push({ path: diagnosticPath(page.url()), method: null, status: null }));
  page.on("requestfailed", (request) => {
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
  page.on("response", (response) => {
    const request = response.request();
    if (mergeStarts.has(request)) mergeStatuses.set(request, response.status());
    if (response.status() >= 400) errors.httpErrors.push({ path: diagnosticPath(response.url()), method: request.method(), status: response.status() });
  });
  page.on("requestfinished", (request) => {
    // 바로 다음 요청의 완료가 필수다. 세 번째 성공으로 미완료·실패한 두 번째 요청을 대신하지 않는다.
    if (mergeStarts.get(request)?.ordinal === 2 && mergeStatuses.get(request) === 200) {
      errors.completedMergeReplacements.push({ path: diagnosticPath(request.url()), method: request.method(), status: 200 });
    }
  });
  return errors;
}

function expectNoBrowserErrors(errors: BrowserErrors, unexpectedPaths: readonly string[]) {
  const { lifecycleCleanups, completedMergeReplacements, ...unexpectedErrors } = errors;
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
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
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
  await page.goto("/production/projects/sample-project/overview", { waitUntil: "domcontentloaded" });
  const evidence = page.getByTestId("production-collaboration-evidence");
  await expect(evidence).toBeVisible({ timeout: 120_000 });
  await dismissBetaNotice(page);
  await expect(evidence).toHaveAttribute("data-evidence-source", "sample");
  await expect(evidence).toContainText("예시 · 실제 사용 집계 제외");
  await expect(page.locator('#team-collaboration-feedback')).toHaveCount(0);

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
  await handoff.click();
  await expect(page).toHaveURL(/\/handoff\?episode=episode-12$/u);
  await expect(page.getByTestId("division-handoff-queue")).toBeVisible();
  await page.goto("/production/projects/sample-project/settings", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("production-team-invite-guide-disclosure")).toBeVisible();
  await expect(page.locator("#team-collaboration-feedback")).toHaveCount(0);
  expectNoBrowserErrors(browserErrors, unexpectedPaths);
});

test("실제 프로젝트 팀 설정에서 선택 답변을 동의 후 접수하고 미확인 응답을 재시도한다", async ({ page }, testInfo) => {
  const browserErrors = collectBrowserErrors(page);
  const { writes, unexpectedPaths } = await installHttpFixture(page, true);
  await page.goto(`/production/projects/${PROJECT_ID}/settings`, { waitUntil: "domcontentloaded" });
  const disclosure = page.locator("#team-collaboration-feedback");
  await expect(disclosure).toBeVisible({ timeout: 120_000 });
  await dismissBetaNotice(page);
  await expect(page.getByRole("heading", { name: "우리 팀의 협업 경험 알려주기", exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await disclosure.locator("summary").click();
  await expect(disclosure.getByText("서버 접수를 이용할 수 있어요", { exact: true })).toBeVisible();
  await disclosure.getByLabel("지금 함께 제작하는 인원은 몇 명인가요?", { exact: true }).selectOption("2-3");
  await disclosure.getByRole("checkbox", { name: "메신저·채팅", exact: true }).check();
  await disclosure.getByLabel("협업에서 가장 자주 막히는 부분은 어디인가요?", { exact: true }).selectOption("version-confusion");
  await page.setViewportSize({ width: 375, height: 812 });
  await disclosure.scrollIntoViewIfNeeded();
  const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.width);
  await page.screenshot({ path: testInfo.outputPath("team-feedback-mobile.png") });
  const result = await new AxeBuilder({ page }).include("#team-collaboration-feedback")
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
  expectNoBrowserErrors(browserErrors, unexpectedPaths);
});
