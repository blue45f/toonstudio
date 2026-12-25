import { expect, test } from "@playwright/test";

import type { HydratePayload } from "../apps/web/src/shared/lib/store-types";
import type { Page } from "@playwright/test";

const ID = "11111111-1111-4111-8111-111111111111";
const post = { id: ID, author: { id: "artist", name: "테스트 작가" }, type: "commission", role: "ink",
  title: "선화 보조 작업자를 구합니다", payType: "paid", workMode: "remote", status: "open", version: 1,
  hidden: false, saved: false, expired: false, createdAt: "2026-09-13T00:00:00.000Z", updatedAt: "2026-09-13T00:00:00.000Z",
  details: { description: "매주 웹툰 선화 작업을 함께할 작가님을 찾습니다. 작업 범위와 일정은 함께 협의합니다.",
    deliverables: "매주 10컷 원본 납품", terms: "저작권과 크레딧 사전 협의", compensation: "납품 후 7일 이내 지급",
    budgetMin: 100000, budgetMax: 200000, budgetUnit: "episode", deadline: "", location: "", genre: "판타지", tools: ["Clip Studio"], portfolioUrl: "" } };
const promotion = { id: ID, author: post.author, kind: "trailer", stage: "debut", genre: "판타지",
  title: "첫 웹툰을 소개합니다", seriesTitle: "별빛의 여행", description: "첫 번째 작품의 이야기를 소개합니다. 새로운 세계의 모험을 함께해 주세요.",
  readingUrl: "https://example.com/story", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", cover: "", tags: ["첫연재"],
  contentWarning: "", rightsConfirmed: true, version: 1, hidden: false, archived: false, saved: false,
  createdAt: post.createdAt, updatedAt: post.updatedAt };
const pageData = (items: unknown[]) => ({ items, hasMore: false, nextCursor: null, canModerate: false });
// 로그인한 앱 셸은 서재 스냅샷(/api/me, /api/me/merge)을 받아 스토어에 그대로 교체 적용한다. 서버는 항상 이 형식을 지키므로,
// 필드가 빠진 응답({})을 주면 헤더 알림 동기화가 렌더 중 예외를 던져 화면 전체가 비어 버린다. 비어 있어도 계약은 지키는 합성 응답을 쓴다.
const emptyLibrary: HydratePayload = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
async function fixtures(page: Page, unavailable = false) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let data: unknown = {}; let status = 200;
    if (path.endsWith("/auth/session")) { data = { authenticated: false, user: null }; }
    else if (path.endsWith("/collaborations/hiring/positions")) data = { items: [], next: null };
    else if (path.endsWith("/collaborations/posts")) {
      status = unavailable ? 503 : 200;
      const role = url.searchParams.get("role");
      const matches = !role || role === "all" || role === post.role;
      data = unavailable ? { message: "구인·의뢰 저장소에 연결하지 못했어요." } : pageData(matches ? [post] : []);
    } else if (path.endsWith(`/collaborations/posts/${ID}`)) data = { post, application: null, canManage: false, canModerate: false };
    else if (path.endsWith("/promotions/posts")) data = pageData([promotion]);
    else if (path.endsWith(`/promotions/posts/${ID}`)) data = { post: promotion, comments: [], canManage: false, canModerate: false };
    else if (path.endsWith("/me")) { status = 401; data = { message: "로그인이 필요해요." }; }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
  });
  await page.route(/https:\/\/(?:www\.)?youtube-nocookie\.com\/.*|https:\/\/player\.vimeo\.com\/.*/u, (route) => route.abort());
}

test("recruitment filters, detail and creator link", async ({ page }) => {
  await fixtures(page); await page.goto("/collaborate");
  await expect(page.getByRole("heading", { name: "선화 보조 작업자를 구합니다" })).toBeVisible();
  const search = page.getByRole("region", { name: "공고 검색과 필터" });
  // Phone layout puts the filters in the Browse menu; wider layouts retain the direct button.
  const narrow = await page.evaluate(() => matchMedia("(max-width: 47.99rem)").matches);
  const directToggle = search.getByRole("button", { name: /^필터/u, expanded: false });
  const toggle = narrow ? search.getByRole("button", { name: /공고 보기/u }) : directToggle;
  if (narrow) {
    await expect(search.getByTestId("collab-filter-toggle")).toHaveCount(0);
    await toggle.click();
    await page.getByRole("dialog", { name: "공고 보기" }).getByRole("button", { name: "필터", exact: true }).click();
  } else await toggle.click();
  const sheet = search.getByTestId("collab-filter-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet).toBeFocused();
  const roles = sheet.getByRole("group", { name: "작업 분야로 거르기" });
  const background = roles.getByRole("button", { name: "3D·배경", exact: true });
  await background.click();
  await expect(background).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL((url) => url.searchParams.get("role") === "background");
  await expect(page.getByText("조건에 맞는 공고가 아직 없어요.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: post.title, exact: true })).toHaveCount(0);
  const ink = roles.getByRole("button", { name: "선화·펜선", exact: true });
  await ink.press("Enter");
  await expect(ink).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL((url) => url.searchParams.get("role") === "ink");
  await ink.press("Escape");
  await expect(sheet).toBeHidden();
  // The desktop locator is re-resolved once the direct toggle is collapsed again.
  await expect(toggle).toBeFocused();
  await expect(page.getByRole("heading", { name: post.title, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "조건 비교", exact: true }).click();
  const terms = page.getByRole("table", { name: "불러온 공고의 작업 조건" });
  await expect(terms).toBeVisible();
  await expect(terms.getByRole("rowheader")).toContainText(post.author.name);
  await expect(terms).toContainText("Clip Studio");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await terms.getByRole("link", { name: post.title, exact: true }).click();
  // 공고 상세의 보수·저작권·도구는 "작업 조건" 접기에 있다.
  const conditions = page.locator("main details").filter({ has: page.locator("summary").filter({ hasText: /^작업 조건/u }) });
  await conditions.locator(":scope > summary").click();
  await expect(conditions.getByText("보수·지급 조건", { exact: true })).toBeVisible();
  await expect(conditions).toContainText("Clip Studio");
  await expect(page.getByRole("link", { name: "테스트 작가", exact: true })).toHaveAttribute("href", "/u/artist");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
test("an invalid optional hiring response preserves the original post and author", async ({ page }) => {
  await fixtures(page);
  await page.route("**/api/collaborations/hiring/positions*", (route) => route.fulfill({ json: {} }));
  await page.goto(`/collaborate/${ID}`);
  await expect(page.getByRole("heading", { name: post.title, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "테스트 작가", exact: true })).toHaveAttribute("href", "/u/artist");
  await page.locator("summary").filter({ hasText: "분야별 모집" }).click();
  await expect(page.getByRole("region", { name: "공개 모집 조건" }).getByRole("alert")).toBeVisible();
  await expect(page.getByText("이 조건에 맞는 공개 모집 자리가 없어요.")).toHaveCount(0);
});
test("new forms require authentication and never pretend to publish", async ({ page }) => {
  await fixtures(page); await page.goto("/collaborate/new");
  await expect(page.getByRole("main").getByRole("link", { name: "로그인", exact: true })).toHaveAttribute("href", "/me");
  await expect(page.getByRole("button", { name: "공고 공개 등록" })).toHaveCount(0);
  await page.goto("/community/promote/new");
  await expect(page.getByRole("heading", { level: 1, name: "작품 소개", exact: true })).toBeVisible();
  // 로그인 전에는 로그인 단추만 있고, 적거나 올리는 칸은 없다.
  await expect(page.getByRole("main").getByRole("button", { name: "로그인", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /공개 등록|소개 올리기|등록하기/u })).toHaveCount(0);
});
test("promotion discovery and consent-gated trailer", async ({ page }) => {
  await fixtures(page); await page.goto("/community/promote");
  await expect(page.getByRole("heading", { name: "첫 웹툰을 소개합니다" })).toBeVisible();
  await page.getByRole("link", { name: "첫 웹툰을 소개합니다", exact: true }).click();
  await expect(page.getByRole("heading", { name: "첫 웹툰을 소개합니다" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: /홍보 영상 보기/u }).click();
  await expect(page.locator("iframe")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
test("storage failure stays an error rather than a fake empty list", async ({ page }) => {
  await fixtures(page, true); await page.goto("/collaborate");
  // 저장소 오류(503)는 서버 본문을 그대로 노출하지 않고 플랫폼 표준 안내(api-error.ts)로 바뀌어 보인다.
  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading", { name: "공고 목록을 지금 불러올 수 없어요" })).toBeVisible();
  // 목록 읽기(GET) 실패라 입력 보존 문장은 붙지 않는다(쓰기 실패에만 붙는다).
  await expect(alert).toContainText("일부 온라인 기능을 일시적으로 사용할 수 없어요.");
  await expect(alert).not.toContainText("입력한 내용은 그대로 유지돼요.");
  await expect(page.getByRole("button", { name: "다시 불러오기", exact: true })).toBeVisible();
  await expect(page.getByText("조건에 맞는 공고가 아직 없어요.")).toHaveCount(0);
});

test("owner candidate discovery pages and recovers without automatic offers", async ({ page }) => {
  await fixtures(page);
  const owner = { id: "artist", name: "테스트 작가", email: "artist@example.com", image: null, role: "creator" };
  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }) });
  await page.addLocatorHandler(onboarding, async () => {
    await onboarding.locator('button[aria-label="나중에 설정"]').click();
    await expect(onboarding).toBeHidden();
  });
  // Explicit UI fixtures, not real authentication or production candidate data.
  await page.addInitScript((user) => sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user })), owner);
  await page.route("**/api/auth/session", (route) => route.fulfill({ json: { authenticated: true, user: owner } }));
  await page.route(/\/api\/me(?:\?.*)?$/u, (route) => route.fulfill({ json: { ...emptyLibrary, profile: { ...owner, avatar: null, bio: null, regionSettings: null } } }));
  await page.route("**/api/me/merge", (route) => route.fulfill({ json: { ...emptyLibrary, collectionIdMap: {} } }));
  await page.route("**/api/production/inbox", (route) => route.fulfill({ json: { items: [], counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 } } }));
  await page.route("**/api/studio-project-library", (route) => route.fulfill({ json: { projects: [] } }));
  await page.route(`**/api/collaborations/posts/${ID}`, (route) => route.fulfill({ json: { post, application: null, canManage: true, canModerate: false } }));
  await page.route(`**/api/collaborations/posts/${ID}/applications*`, (route) => route.fulfill({ json: [] }));
  const times = { startsAt: new Date().toISOString(), dueAt: new Date(Date.now()+3600000).toISOString() };
  const terms = { model: "freelance-task", role: "lineart", publicScope: "선화 10컷", quantity: 10, quantityUnit: "cut", ...times, timeZone: "Asia/Seoul", compensation: "paid", currency: "KRW", minRate: 1000, maxRate: 2000, rateUnit: "cut", tools: ["ToonStudio"], formats: ["PNG"], revisionRounds: 1, acceptanceCriteria: "선화 검수", ndaRequired: false, creditPolicy: "필명 표시", portfolioPolicy: "approval-required", aiPolicy: "prohibited" };
  const slotId = "22222222-2222-4222-8222-222222222222";
  const requests: (string | null)[] = []; let offerCount = 0, failNext = true;
  await page.route(`**/api/collaborations/hiring/posts/${ID}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/slots")) return route.fulfill({ json: [{ id: slotId, postId: ID, revision: 1, state: "open", terms, createdAt: times.startsAt }] });
    if (url.pathname.endsWith("/automation")) return route.fulfill({ json: { enabled: false, supported: true, job: null } });
    if (url.pathname.endsWith("/campaign")) return route.fulfill({ json: { slotId, round: 0, state: "active", nextDispatchAt: null, invitedCount: 0, automaticDispatchEnabled: false } });
    if (url.pathname.endsWith("/offers")) { offerCount++; return route.fulfill({ json: { id: "synthetic-offer" } }); }
    if (!url.pathname.endsWith("/candidates")) return route.fulfill({ status: 404, json: { message: "Unexpected test route" } });
    requests.push(url.searchParams.get("after"));
    expect(url.searchParams.get("expectedRevision")).toBe("1");
    const second = url.searchParams.has("after");
    if (second && failNext) { failNext = false; return route.fulfill({ status: 503, json: { message: "후보 조회 연결 실패" } }); }
    const userId = second ? "candidate-b" : "candidate-a";
    return route.fulfill({ json: { items: [{ userId, displayName: second ? "다음 후보" : "첫 후보", roles: ["lineart"], tools: ["ToonStudio"], formats: ["PNG"], startsAt: times.startsAt, endsAt: times.dueAt, confirmedAt: times.startsAt, expiresAt: times.dueAt, capacity: 1, minRate: 1000, rateUnit: "cut", reasons: ["선화 역할", "동시 작업 여력1건"] }], limit: 30, ordering: "account-id", next: second ? null : "next-cursor", termsRevision: 1, observedAt: new Date().toISOString() } });
  });
  await page.goto(`/collaborate/${ID}`);
  const area = page.getByRole("region", { name: "지금 작업 가능한 후보", exact: true });
  await page.locator("summary").filter({ hasText: "분야별 모집" }).click();
  await expect(area.getByRole("button", { name: "조건에 맞는 후보 찾기" })).toBeVisible();
  expect(requests).toEqual([]);
  await area.getByRole("button", { name: "조건에 맞는 후보 찾기" }).click();
  await expect(area.getByRole("heading", { name: "첫 후보", exact: true })).toBeVisible();
  await area.getByRole("button", { name: "다음 후보", exact: true }).click();
  await expect(area.getByRole("alert")).toBeVisible();
  await area.getByRole("button", { name: "현재 페이지 다시 조회" }).click();
  await expect(area.getByRole("heading", { name: "다음 후보", exact: true })).toBeVisible();
  await expect(area.getByText("2페이지 · 이 페이지 1명 · 조건 버전 1")).toBeVisible();
  await area.getByRole("button", { name: "이전 후보" }).click();
  await expect(area.getByRole("heading", { name: "첫 후보", exact: true })).toBeVisible();
  expect(requests).toEqual([null, "next-cursor", "next-cursor", null]);
  expect(offerCount).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
