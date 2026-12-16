import AxeBuilder from "@axe-core/playwright";
import {
  COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
  COMMUNITY_PARTICIPATION_RETENTION_DAYS,
  CommunityParticipationPayloadSchema,
  type CommunityParticipationPayload,
} from "@toonstudio/contracts/community-participation";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";

import { expect, test } from "./fixtures/non-studio-test";

import type { Page, Request as PlaywrightRequest } from "@playwright/test";

const ACTOR = { id: "admin-collaboration-reviewer", name: "협업 의견 검증 관리자", email: null, image: null, role: "admin" };
const EMPTY_LIBRARY = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
const PRIVATE_FIXTURE = {
  email: "private-feedback@example.test",
  penName: "비공개 필명 검사",
  portfolio: "https://example.test/private-portfolio",
  workDescription: "비공개 작품 설명 검사",
  feedback: "개인 자유 의견 원문 검사",
};
const CONSENT = { storage: true, contact: false, version: COMMUNITY_PARTICIPATION_PRIVACY_VERSION };

interface StoredReply {
  readonly receiptId: string;
  readonly payload: CommunityParticipationPayload;
  readonly createdAt: string;
  readonly expiresAt: string;
}

interface BrowserErrorRecord {
  readonly path: string;
  readonly method: string | null;
  readonly status: number | null;
}

function receiptId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function reply(index: number, payload: unknown): StoredReply {
  const createdAt = Date.parse("2026-12-14T03:00:00.000Z") - index * 60_000;
  return {
    receiptId: receiptId(index),
    payload: CommunityParticipationPayloadSchema.parse(payload),
    createdAt: new Date(createdAt).toISOString(),
    expiresAt: new Date(createdAt + COMMUNITY_PARTICIPATION_RETENTION_DAYS * 86_400_000).toISOString(),
  };
}

function feedbackPages() {
  // 마지막 일반 응답이 cursor가 되어야 한다. 협업 응답 세 개만으로 페이지 경계를 정하지 않는다.
  const first: StoredReply[] = [
    reply(1, { role: "creator", ageGroup: "18-29", consent: { ...CONSENT, contact: true },
      contact: { email: PRIVATE_FIXTURE.email, penName: PRIVATE_FIXTURE.penName,
        portfolio: PRIVATE_FIXTURE.portfolio, workDescription: PRIVATE_FIXTURE.workDescription },
      answers: { teamSize: "2-3", collaborationTools: ["chat", "shared-drive"],
        collaborationPain: "version-confusion", handoffWait: "same-day", collaborationIntent: "yes",
        feedback: PRIVATE_FIXTURE.feedback } }),
    reply(2, { role: "creator", ageGroup: "undisclosed", consent: CONSENT,
      answers: { teamSize: "4-6", collaborationTools: ["project-tool"],
        collaborationPain: "approval-delay", handoffWait: "one-two-days", collaborationIntent: "maybe" } }),
    reply(3, { role: "creator", ageGroup: "undisclosed", consent: CONSENT,
      answers: { collaborationPain: "none" } }),
    reply(4, { role: "creator", ageGroup: "undisclosed", consent: CONSENT,
      answers: { collaborationTools: [] } }),
    reply(5, { role: "creator", ageGroup: "undisclosed", consent: CONSENT, answers: {} }),
    ...Array.from({ length: 95 }, (_, offset) => reply(offset + 6, {
      role: offset % 2 === 0 ? "creator" : "reader", ageGroup: "undisclosed", consent: CONSENT,
      answers: { need: "useful" },
    })),
  ];
  const second = [reply(101, { role: "creator", ageGroup: "undisclosed", consent: CONSENT,
    answers: { teamSize: "7-10", collaborationIntent: "no" } })];
  return { first, second };
}

/** 진단은 본문·연락처·쿼리를 남기지 않고 경로·메서드·상태만 기록한다. */
function diagnosticPath(value: string): string {
  try {
    const url = new URL(value);
    return ["http:", "https:", "ws:", "wss:"].includes(url.protocol) ? url.pathname : `[${url.protocol}]`;
  } catch {
    return "[unknown]";
  }
}

function collectBrowserErrors(page: Page) {
  const errors: { consoleErrors: BrowserErrorRecord[]; pageErrors: BrowserErrorRecord[];
    failedRequests: BrowserErrorRecord[]; httpErrors: BrowserErrorRecord[] } = {
    consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [],
  };
  const pendingApiRequests = new Map<PlaywrightRequest, BrowserErrorRecord>();
  page.context().on("request", (request) => {
    const path = diagnosticPath(request.url());
    if (path.startsWith("/api/")) pendingApiRequests.set(request, { path, method: request.method(), status: null });
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.consoleErrors.push({
      path: diagnosticPath(message.location().url || page.url()), method: null, status: null,
    });
  });
  page.on("pageerror", () => errors.pageErrors.push({ path: diagnosticPath(page.url()), method: null, status: null }));
  page.context().on("requestfailed", (request) => {
    pendingApiRequests.delete(request);
    errors.failedRequests.push({ path: diagnosticPath(request.url()), method: request.method(), status: null });
  });
  page.context().on("response", (response) => {
    if (response.status() >= 400) errors.httpErrors.push({
      path: diagnosticPath(response.url()), method: response.request().method(), status: response.status(),
    });
  });
  page.context().on("requestfinished", (request) => pendingApiRequests.delete(request));
  return { errors, pendingApiRequests };
}

function matchesQuery(url: URL, expected: Readonly<Record<string, string>>): boolean {
  return [...url.searchParams].length === Object.keys(expected).length
    && Object.entries(expected).every(([name, value]) => url.searchParams.get(name) === value);
}

async function installHttpFixture(page: Page) {
  const { first, second } = feedbackPages();
  const participationReads: { readonly limit: string; readonly before: string | null }[] = [];
  const apiRequests: string[] = [];
  const unexpectedRequests: string[] = [];
  const responses = new Map<string, unknown>([
    ["GET /api/auth/session", { authenticated: true, user: ACTOR }],
    ["GET /api/admin/me", { id: ACTOR.id, name: ACTOR.name, email: null, role: ACTOR.role }],
    ["GET /api/me", { ...EMPTY_LIBRARY, profile: { ...ACTOR, avatar: null, bio: null, regionSettings: null } }],
    ["POST /api/me/merge", { ...EMPTY_LIBRARY, collectionIdMap: {} }],
    ["GET /api/health/capabilities", {
      status: "available", incidentId: null, retryAfterSeconds: null, checkedAt: "2026-12-14T03:00:00.000Z",
      capabilities: { publicCatalog: "available", authSession: "available", communityRead: "available", communityWrite: "available",
        marketplaceRead: "available", studioLocalEditing: "available", studioProjectRead: "available",
        studioCloudSave: "available", realtimeCollaboration: "available", publishing: "available", serverAi: "available" },
    }],
  ]);
  // 실제 라우트가 조회하는 계약만 응답한다. 등록하지 않은 요청은 운영 API에 전달하지 않고 실패시킨다.
  await page.context().route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = `${request.method()} ${url.pathname}`;
    apiRequests.push(key);
    // 실제 intake는 202를 반환하며 관리자 경로는 집계 대상에서 제외한다.
    if ((key === "POST /api/analytics/traffic/page-view" || key === "POST /api/analytics/traffic/heartbeat")
      && matchesQuery(url, {})) {
      const body: unknown = request.postDataJSON();
      expect(request.headers()[TOONSPECTRUM_CSRF_HEADER]).toBe(TOONSPECTRUM_CSRF_HEADER_VALUE);
      expect(body).toEqual(expect.objectContaining({ path: "/admin/community",
        visitorId: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/u),
        sessionId: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/u) }));
      if (url.pathname.endsWith("/heartbeat")) expect(body).toEqual(expect.objectContaining({ engagedSeconds: expect.any(Number) }));
      return route.fulfill({ status: 202, json: { accepted: false, excluded: true } });
    }
    if (responses.has(key) && matchesQuery(url, {})) return route.fulfill({ json: responses.get(key) });
    if (key === "GET /api/admin/community/posts" && matchesQuery(url, { limit: "100" })) {
      return route.fulfill({ json: { items: [] } });
    }
    if (key === "GET /api/creator/assets/moderation" && matchesQuery(url, { status: "open", limit: "20" })) {
      return route.fulfill({ json: [] });
    }
    if (key === "GET /api/creator/marketplace/resources/moderation"
      && matchesQuery(url, { status: "open", limit: "10", offset: "0" })) {
      return route.fulfill({ json: { items: [], status: "open", limit: 10, offset: 0, hasMore: false, nextOffset: null } });
    }
    if (key === "GET /api/admin/community-participation") {
      if (matchesQuery(url, { limit: "100" })) {
        participationReads.push({ limit: "100", before: null });
        return route.fulfill({ json: { items: first } });
      }
      if (matchesQuery(url, { limit: "100", before: receiptId(100) })) {
        participationReads.push({ limit: "100", before: receiptId(100) });
        return route.fulfill({ json: { items: second } });
      }
    }
    unexpectedRequests.push(key);
    return route.fulfill({ status: 404, json: { message: "관리자 협업 의견 검증 fixture에 없는 요청입니다." } });
  });
  await page.addInitScript(() => {
    localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "inherit", theme: "light" }, version: 0 }));
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  return { participationReads, apiRequests, unexpectedRequests };
}

test("관리자 협업 의견은 현재 페이지 응답을 구분하고 연락처 없이 필터·페이지 이동을 제공한다", async ({ page }, testInfo) => {
  const { errors, pendingApiRequests } = collectBrowserErrors(page);
  const { participationReads, apiRequests, unexpectedRequests } = await installHttpFixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/community", { waitUntil: "domcontentloaded" });
  const panel = page.getByTestId("admin-team-collaboration-feedback");
  await expect(page.locator('[data-admin-shell="true"][data-admin-route="community"]')).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "제작팀 협업 의견", exact: true })).toBeVisible();
  await expect(panel.locator("details")).not.toHaveAttribute("open");
  expect(participationReads).toEqual([]);
  expect(apiRequests).toContain("GET /api/admin/me");

  await panel.locator("summary").focus();
  await panel.locator("summary").press("Enter");
  await expect(panel.getByRole("status")).toHaveText("현재 페이지 응답 100건 중 협업 문항 응답 3건 · 조건에 맞는 응답 3건");
  await expect(panel.getByRole("article")).toHaveCount(3);
  await expect(panel).toContainText("페이지당 최대 100건 · 필터는 현재 페이지에만 적용해요.");
  await expect(panel).toContainText("실제 계정 수·검수 시간 측정과 별도로 봐 주세요.");
  await expect(panel).toContainText("서로 다른 팀의 수나 전체 응답 수를 뜻하지 않아요.");
  const firstReply = panel.getByRole("article", { name: "응답 1", exact: true });
  for (const answer of ["2–3명", "메신저·채팅 · 공유 폴더·드라이브", "최신본·승인본 찾기",
    "1시간 이상, 24시간 미만", "실제 회차에 사용해 보고 싶음"]) {
    await expect(firstReply).toContainText(answer);
  }
  const rendered = await panel.innerHTML();
  for (const privateValue of Object.values(PRIVATE_FIXTURE)) expect(rendered).not.toContain(privateValue);
  expect(rendered).not.toContain(receiptId(1));
  await expect(panel.locator('a[href^="mailto:"], pre, textarea')).toHaveCount(0);

  for (const theme of ["light", "dark", "contrast"]) {
    await page.evaluate((value) => document.documentElement.setAttribute("data-design-theme", value), theme);
    await expect(page.locator("html")).toHaveAttribute("data-design-theme", theme);
    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(viewport);
      await panel.locator("summary").scrollIntoViewIfNeeded();
      const geometry = await panel.evaluate((element) => ({
        viewport: innerWidth, document: document.documentElement.scrollWidth,
        panelClient: element.clientWidth, panelScroll: element.scrollWidth,
      }));
      expect(geometry.document, `${theme}/${viewport.width} 문서 가로 넘침`).toBeLessThanOrEqual(geometry.viewport);
      expect(geometry.panelScroll, `${theme}/${viewport.width} 패널 가로 넘침`).toBeLessThanOrEqual(geometry.panelClient);
      const smallTargets = await panel.locator("a:visible, button:visible, summary:visible, select:visible").evaluateAll((elements) => elements
        .filter((element) => { const rect = element.getBoundingClientRect(); return rect.height < 44 || rect.width < 44; })
        .map((element) => ({ tag: element.tagName, text: element.textContent })));
      expect(smallTargets, `${theme}/${viewport.width} 44px 미만 조작 대상`).toEqual([]);
      const result = await new AxeBuilder({ page }).include('[data-testid="admin-team-collaboration-feedback"]')
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(result.violations.map((entry) => ({ id: entry.id, nodes: entry.nodes.map((node) => node.target) })),
        `${theme}/${viewport.width} 접근성`).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`admin-team-feedback-${theme}-${viewport.width}.png`), fullPage: true });
    }
  }

  const sizeFilter = panel.getByRole("combobox", { name: "제작 인원 필터", exact: true });
  const intentFilter = panel.getByRole("combobox", { name: "2주 내 사용 의사 필터", exact: true });
  await sizeFilter.selectOption("2-3");
  await expect(panel.getByRole("status")).toHaveText("현재 페이지 응답 100건 중 협업 문항 응답 3건 · 조건에 맞는 응답 1건");
  await intentFilter.selectOption("maybe");
  await expect(panel.getByRole("article")).toHaveCount(0);
  await expect(panel).toContainText("이 페이지에는 선택한 조건에 맞는 응답이 없어요.");
  await sizeFilter.selectOption("all");
  await expect(panel.getByRole("article")).toHaveCount(1);
  await expect(panel.getByRole("article")).toContainText("4–6명");
  await intentFilter.selectOption("unanswered");
  await sizeFilter.selectOption("unanswered");
  await expect(panel.getByRole("article")).toHaveCount(1);
  await expect(panel.getByRole("article")).toContainText("현재 큰 어려움 없음");
  await sizeFilter.selectOption("all");
  await intentFilter.selectOption("all");
  await expect(panel.getByRole("article")).toHaveCount(3);
  expect(participationReads).toEqual([{ limit: "100", before: null }]);

  await expect(panel.getByRole("button", { name: "앞 페이지", exact: true })).toBeDisabled();
  await panel.getByRole("button", { name: "이전 응답 더 보기", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("현재 페이지 응답 1건 중 협업 문항 응답 1건 · 조건에 맞는 응답 1건");
  await expect(panel).toContainText("최신 참여 응답부터 2번째 페이지");
  await expect(panel.getByRole("article")).toContainText("7–10명");
  await expect(panel.getByRole("button", { name: "이전 응답 더 보기", exact: true })).toBeDisabled();
  expect(participationReads).toEqual([{ limit: "100", before: null }, { limit: "100", before: receiptId(100) }]);
  await panel.getByRole("button", { name: "앞 페이지", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("현재 페이지 응답 100건 중 협업 문항 응답 3건 · 조건에 맞는 응답 3건");
  expect(participationReads).toEqual([
    { limit: "100", before: null }, { limit: "100", before: receiptId(100) }, { limit: "100", before: null },
  ]);

  // 실제 pagehide handler로 참여 시간을 고정해 문서를 닫을 때 같은 heartbeat를 다시 보내지 않는다.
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
  // 종료 경계에서 자산·keepalive 요청까지 기다린다. 같은 origin으로 init script의 저장소 접근을 보존한다.
  await page.waitForLoadState("load");
  await page.evaluate(async () => {
    await document.fonts?.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect.poll(() => [...pendingApiRequests.values()]).toEqual([]);
  const terminalUrl = new URL("/__e2e__/collaboration-complete", page.url()).href;
  await page.route(terminalUrl, async (route) => {
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ status: 200, contentType: "text/html",
      body: '<!doctype html><html lang="ko"><head><title>검증 종료</title></head><body></body></html>' });
  });
  await page.goto(terminalUrl, { waitUntil: "load" });
  await expect.poll(() => [...pendingApiRequests.values()]).toEqual([]);
  expect(apiRequests).toEqual(expect.arrayContaining([
    "GET /api/admin/me", "GET /api/admin/community/posts", "GET /api/creator/assets/moderation",
    "GET /api/creator/marketplace/resources/moderation", "GET /api/admin/community-participation",
  ]));
  // 운영 preview에서는 초기 취소를 포함한 요청 실패를 정상으로 제외하지 않는다.
  expect({ ...errors, unexpectedRequests }).toEqual({
    consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [], unexpectedRequests: [],
  });
});
