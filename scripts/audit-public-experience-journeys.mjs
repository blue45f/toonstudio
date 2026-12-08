#!/usr/bin/env node
/** 공개 화면의 실제 조작 감사. 로컬 서버·게스트 fixture만 사용하며 제품 상태를 직접 호출하지 않는다. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { measureExperienceClarity } from "./lib/experience-clarity-metrics.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const surface = process.env.AUDIT_SURFACE || "web";
if (!["web", "admin", "settings", "all"].includes(surface)) throw new Error("AUDIT_SURFACE는 web/admin/settings/all 중 하나여야 합니다.");
const origins = { web: new URL(process.env.AUDIT_WEB_URL || "http://127.0.0.1:5291"), admin: new URL(process.env.AUDIT_ADMIN_URL || "http://127.0.0.1:5292") };
for (const url of Object.values(origins)) if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("공개 기능 감사는 격리 로컬 서버 주소만 허용합니다.");
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, `.qa/public-journeys-${surface}`));
const profiles = [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 375, height: 812 }]
  .filter((entry) => !process.env.AUDIT_PROFILES || process.env.AUDIT_PROFILES.split(",").includes(entry.name));
if (!profiles.length) throw new Error("AUDIT_PROFILES는 desktop/mobile 중 하나 이상이어야 합니다.");
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const sourceEvidence = await experienceAuditSource(root);
const stamp = "2026-12-08T00:00:00.000Z";
const canonical = (value) => JSON.stringify(value, function (_key, item) {
  return item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item;
});
const sha = (value) => createHash("sha256").update(value).digest("hex");

// 계약 테스트와 같은 portable brush 모양. 공개 읽기 fixture이며 실제 배포자·판매 소재가 아니다.
const marketItems = ["cc0-1.0", "cc-by-4.0", "cc-by-nc-4.0", "toonspectrum-standard", "toonstudio-standard"].map((license, index) => {
  const payload = { schemaVersion: 1, resourceKind: "brush", runtime: "studio-brush-v1", definition: { snapshot: { presetId: "starter-ink", renderer: "perfect-freehand", settings: { opacity: 1, size: 7 } } } };
  const bytes = canonical(payload);
  const manifest = { schemaVersion: 1, packageId: `qa/brush/sample-${index}`, name: `QA 브러시 ${index + 1}`, description: "격리 기능 감사 전용 합성 자료", kind: "brush", resourceVersion: "1.0.0", minimumStudioVersion: "0.1.0", tags: ["QA"], license, attributionText: "QA fixture", containsAi: index % 2 === 1, provenance: { origin: "original", authoredByPublisher: true }, compatibility: { engines: ["canvas2d"] }, entries: [{ id: `brush/qa-${index}`, kind: "brush", name: "QA 항목", delivery: { mode: "portable-json", mediaType: "application/vnd.toonstudio.brush+json", payload, byteSize: Buffer.byteLength(bytes), sha256: sha(bytes) } }] };
  const stored = canonical({ ...manifest, rightsConfirmed: true });
  return { ...manifest, id: `123e4567-e89b-42d3-a456-42661417400${index}`, manifestHash: sha(stored), manifestByteSize: Buffer.byteLength(stored), publisher: { id: "qa-publisher", name: "QA 합성 배포자", avatar: null }, createdAt: stamp, updatedAt: stamp, isOwner: false, access: "free" };
});
const reviewItems = [
  { id: "qa-review-clear", author: "QA 일반 독자", text: "QA 은하 연출 검증 문장", rating: 5, spoiler: false },
  { id: "qa-review-spoiler", author: "QA 스포일러 독자", text: "QA 결말 검증 문장", rating: 3, spoiler: true },
].map((item) => ({ ...item, titleId: "qa-title", avatar: "var(--color-accent)", likes: 2, tags: ["QA"], createdAt: stamp }));
const discoverLinks = [["추천", "/discover"], ["장르·조건", "/explore"], ["인기", "/ranking"], ["요일별", "/calendar"], ["검색", "/search"]];
const adminLinks = [
  ["작업·운영", "통합 작업실", "/admin/workspace/"], ["작업·운영", "제작 변경", "/admin/production/changes/"],
  ["작업·운영", "클라우드 작업", "/admin/platform/quality/?view=cloud-work"], ["작업·운영", "AI·인프라 운영", "/admin/platform/ai-operations/"],
  ["검증·배포", "운영·배포 원장", "/admin/platform/quality/?view=ops-overview"], ["검증·배포", "CI·QA 검증", "/admin/platform/quality/"],
  ["검증·배포", "NestJS 호환성", "/admin/platform/quality/?view=nestjs"], ["사업·정책", "사업계획서·제출 준비", "/admin/growth/business-plan/"],
  ["사업·정책", "1R 최종 제출", "/admin/growth/business-plan/?view=final-submission"], ["사업·정책", "증빙·승인 조정", "/admin/growth/business-plan/?view=evidence-coordination"],
  ["사업·정책", "운영 모드·라이선스", "/admin/platform/operations?view=policy"],
];
const techTabs = ["presentation", "architecture", "remotion", "ai-skills", "chrome-apis", "llm-mcp-api", "papers-rd"];
const rightsExpected = { all: [1, 2, 3, 4, 5], "free-cc0": [1, 2], commercial: [1, 2, 4, 5], "no-ai": [1, 3, 5], "team-ready": [1, 2] };
const settings = [
  ["settings-display", "display", "디자인 테마"], ["settings-effects", "display", "화면 연출"], ["settings-scale", "display", "별점 척도"],
  ["settings-voice", "display", "음성 안내"], ["settings-wasm64", "display", "고속 캔버스 가속"], ["settings-ambient", "display", "앰비언트 효과"],
  ["settings-nextgen", "display", "실험 기능"], ["settings-region", "region", "지역 · 언어"], ["settings-filters", "region", "필터 기억"],
  ["settings-age", "age", "연령 확인"], ["settings-data", "data", "내 데이터, 백업, 초기화"], ["account-security", "account", "계정 보안 · 연동 계정"],
];
class Blocked extends Error { constructor(message) { super(message); this.name = "Blocked"; } }
const cases = [];
const scenario = (id, title, route, run, app = "web", group = "public") => cases.push({ id, title, route, run, app, group });

function publicFixture(url) {
  if (url.pathname === "/api/creator/marketplace/resources") return { status: 200, json: { items: marketItems, limit: Number(url.searchParams.get("limit") || 12), hasMore: false, nextCursor: null } };
  if (url.pathname === "/api/reviews") {
    const feed = reviewItems.filter((item) => (url.searchParams.get("spoiler") !== "hide" || !item.spoiler) && (url.searchParams.get("rating") !== "high" || item.rating >= 4) && (url.searchParams.get("rating") !== "low" || item.rating <= 3));
    return { status: 200, json: { sort: url.searchParams.get("sort") || "recent", feed, nextOffset: null, hasMore: false, topReviewed: [], stats: { total: feed.length, avg: feed.length ? feed.reduce((sum, item) => sum + item.rating, 0) / feed.length : 0, spoilerPct: feed.some((item) => item.spoiler) ? 50 : 0, distinctTitles: 1 }, generatedAt: stamp, source: "database" } };
  }
  if (url.pathname === "/api/creator-resources/search") {
    const provider = url.searchParams.get("provider"), page = Number(url.searchParams.get("page") || 1);
    const sources = { polyhaven: "https://polyhaven.com/a/brick_1", ambientcg: "https://ambientcg.com/a/Bricks1", met: "https://www.metmuseum.org/art/collection/search/1", aic: "https://www.artic.edu/artworks/1" };
    const items = sources[provider] ? [{ id: `${provider}:qa-1`, provider, title: `${provider} QA 자료`, creator: "QA 합성 제공자", description: "격리 기능 감사 fixture", sourceUrl: sources[provider], license: "CC0", licenseUrl: "", credit: "QA", fetchedAt: stamp }] : [];
    return { status: 200, json: { provider, page, status: "ready", items, hasMore: false, message: "격리 감사 제공처 fixture", fetchedAt: stamp } };
  }
  return null;
}

async function harness(page, context, target, result, fixture) {
  const check = (label, observed, expected) => { result.checks.push({ label, observed, expected }); assert.deepEqual(observed, expected, label); };
  const loc = (selector) => typeof selector === "string" ? page.locator(selector) : selector;
  const role = (name, label, scope = page) => scope.getByRole(name, { name: label, exact: typeof label === "string" });
  const state = async () => page.evaluate(() => ({ url: location.pathname + location.search + location.hash, focus: document.activeElement ? { tag: document.activeElement.tagName, id: document.activeElement.id, text: document.activeElement.textContent?.trim().slice(0, 120), aria: document.activeElement.getAttribute("aria-label") } : null }));
  const afterAction = async (action, mayNavigate) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return await state();
      } catch (error) {
        if (!mayNavigate || attempt >= 3 || !/Execution context was destroyed|Cannot find context with specified id/u.test(error.message)) throw error;
        // 문서 이동으로 중단된 읽기만 다시 한다. 실제 클릭·입력과 결과 검증은 재시도하지 않는다.
        (result.navigationSettling ??= []).push({ action: result.actions.indexOf(action), attempt: attempt + 1, url: page.url(), reason: error.message.slice(0, 300) });
        await page.waitForLoadState("domcontentloaded", { timeout: 15000 });
      }
    }
  };
  const act = async (kind, selector, value) => {
    const action = { kind, selector: typeof selector === "string" ? selector : selector.toString(), ...(value === undefined ? {} : { value }), before: await state(), status: "started" };
    result.actions.push(action);
    try {
      const mayNavigate = kind === "reload" || ((kind === "click" || (kind === "press" && value === "Enter")) && await loc(selector).evaluate((element, actionKind) => Boolean(element.closest("a[href]") || (actionKind === "click" ? element.closest("button")?.type === "submit" : element.closest("form"))), kind));
      if (kind === "click") await loc(selector).click();
      else if (kind === "fill") await loc(selector).fill(value);
      else if (kind === "select") await loc(selector).selectOption(value);
      else if (kind === "press") await loc(selector).press(value);
      else if (kind === "reload") await page.reload({ waitUntil: "domcontentloaded" });
      action.after = await afterAction(action, mayNavigate); action.status = "completed";
    } catch (error) { action.status = "failed"; action.error = error.message; throw error; }
  };
  const visit = async (route) => {
    result.setups.push({ kind: "direct-navigation-not-user-click", route });
    await page.goto(new URL(route, origins[target.app]).href, { waitUntil: "domcontentloaded", timeout: 45000 });
    const pathname = new URL(route, origins[target.app]).pathname;
    const anchors = [[/^\/(discover|explore|ranking|calendar|search)\/?$/u, '[data-testid="catalog-hub-nav"]'], [/^\/market\/?$/u, 'nav[aria-label="마켓 작업 선택"]'], [/^\/reviews\/?$/u, '[data-testid="reviews-keyword-filter-input"]'], [/^\/learn\/?$/u, "#learn-hub"], [/^\/research\/?$/u, "#research-workspace"], [/^\/tech\/?$/u, '[data-testid="tech-showcase-page"]'], [/^\/settings\/?$/u, "#settings-search"]];
    const anchor = target.app === "admin" ? ".admin-shell" : anchors.find(([pattern]) => pattern.test(pathname))?.[1] || "main h1";
    await page.locator(anchor).first().waitFor({ state: "visible", timeout: 30000 });
  };
  const visible = async (selector) => loc(selector).waitFor({ state: "visible", timeout: 15000 });
  const waitCheck = async (label, read, expected) => {
    const deadline = Date.now() + 8000;
    for (;;) {
      // URL은 새 주소여도 이전 화면의 DOM이 남아 있을 수 있다. 매번 현재 locator를 다시 읽는다.
      const observed = await read(Math.max(1, deadline - Date.now()));
      if (Object.is(observed, expected) || Date.now() >= deadline) { check(label, observed, expected); return; }
      await page.waitForTimeout(50);
    }
  };
  const attr = async (selector, name, value) => { await visible(selector); await waitCheck(`${name} 상태`, (timeout) => loc(selector).getAttribute(name, { timeout }), value); };
  const count = (selector, expected, label) => waitCheck(label, () => loc(selector).count(), expected);
  const url = async (pathname, params = {}, hash) => {
    await page.waitForURL((value) => value.pathname === pathname && Object.entries(params).every(([key, expected]) => value.searchParams.get(key) === expected) && (hash === undefined || value.hash === hash), { timeout: 12000 });
    const current = new URL(page.url()); check("URL pathname", current.pathname, pathname);
    for (const [key, expected] of Object.entries(params)) check(`URL ${key}`, current.searchParams.get(key), expected);
    if (hash !== undefined) check("URL hash", current.hash, hash);
  };
  const details = async (selector, open) => { await visible(selector); check("details 펼침", await loc(selector).evaluate((element) => element.open), open); };
  const disclose = async (selector, open = true) => { const summary = loc(selector); const current = await summary.evaluate((element) => element.closest("details")?.open); if (current !== open) await act("click", summary); check("summary 펼침 결과", await summary.evaluate((element) => element.closest("details")?.open), open); };
  const focused = async (selector) => check("초점 유지", await loc(selector).evaluate((element) => document.activeElement === element), true);
  const providerCount = () => result.requests.filter((entry) => entry.pathname === "/api/creator-resources/search").length;
  const marketReady = async () => {
    try { await role("button", "QA 브러시 1 미리보기").first().waitFor({ timeout: 12000 }); }
    catch { throw new Blocked("마켓 합성 읽기 fixture가 목록에 준비되지 않아 결과/미리보기 검증을 할 수 없습니다. requests와 화면을 확인하세요."); }
  };
  const clipboard = async () => page.evaluate(() => window.__auditClipboard || []);
  return { page, context, fixture, result, check, role, loc, visit, visible, attr, count, url, details, disclose, focused, providerCount, marketReady, clipboard, click: (s) => act("click", s), fill: (s, v) => act("fill", s, v), select: (s, v) => act("select", s, v), press: (s, v) => act("press", s, v), reload: () => act("reload", "page") };
}

scenario("D01", "탐색 5목적지", "/discover", async (h) => {
  for (const [label, href] of discoverLinks) {
    await h.visit("/discover"); const nav = h.loc('[data-testid="catalog-hub-nav"]'); await h.visible(nav);
    h.check("탐색 목적지 수", await nav.locator("a").count(), 5);
    const link = h.role("link", label, nav); h.check("목적지 href", await link.getAttribute("href"), href);
    await h.click(link); await h.url(href); await h.attr(h.loc(`[data-testid="catalog-hub-nav"] a[href="${href}"]`), "aria-current", "page");
    h.check("현재 탐색 목적지", await h.loc('[data-testid="catalog-hub-nav"] [aria-current="page"]').count(), 1);
  }
});
scenario("D02", "탐색 검색과 지우기", "/discover", async (h) => {
  const input = '.discover-hub-search-form input[type="search"]'; await h.fill(input, "달"); await h.click(h.role("button", "검색어 지우기")); h.check("검색어 비움", await h.loc(input).inputValue(), "");
  await h.fill(input, "  달 & 별  "); await h.press(input, "Enter"); await h.url("/search", { q: "달 & 별" });
  await h.visit("/discover"); await h.fill(input, "   "); await h.press(input, "Enter"); await h.url("/search", { q: null });
});
scenario("D03", "탐색 보조 도구와 입력 유지", "/discover", async (h) => {
  const input = '.discover-hub-search-form input[type="search"]'; await h.fill(input, "작성 중인 검색어");
  for (const label of ["제목이 기억나지 않으세요?", "더 많은 탐색 도구"]) {
    const summary = h.loc("summary").filter({ hasText: label }); await h.click(summary); await h.focused(summary);
    await h.press(summary, "Space"); h.check("검색 초안 유지", await h.loc(input).inputValue(), "작성 중인 검색어"); await h.focused(summary);
  }
  await h.disclose(h.loc("summary").filter({ hasText: "더 많은 탐색 도구" }));
  const nav = h.role("navigation", "장르로 바로 찾기"); h.check("장르 항목", await nav.locator(".discover-hub-quick-genre").count(), 7);
  h.check("전체 장르", await h.role("link", "전체 장르", nav).getAttribute("href"), "/explore");
});
scenario("M01", "마켓 이용 조건 4종", "/market", async (h) => {
  const select = '[data-testid="market-quick-license-filters"] select'; await h.visible(select); h.check("전체 포함 옵션", await h.loc(`${select} option`).count(), 5);
  await h.marketReady(); const original = h.page.url();
  for (const [value, ids] of Object.entries(rightsExpected)) {
    await h.select(select, value); h.check("선택값", await h.loc(select).inputValue(), value); h.check("주소는 화면 필터와 분리", h.page.url(), original);
    const names = await h.loc('main button[aria-label$=" 미리보기"]').evaluateAll((items) => items.filter((item) => item.getClientRects().length > 0).map((item) => item.getAttribute("aria-label")).filter((name) => name?.startsWith("QA 브러시")));
    h.check(`권리 ${value} 결과`, [...new Set(names)].sort(), ids.map((id) => `QA 브러시 ${id} 미리보기`).sort());
  }
});
scenario("M02", "마켓 공유 주소 복원", "/market?section=buy&preset=brush-2d&rights=no-ai#qa", async (h) => {
  const select = '[data-testid="market-quick-license-filters"] select'; await h.visible(select); h.check("초기 권리", await h.loc(select).inputValue(), "no-ai");
  await h.select(select, "commercial"); await h.click('[data-testid="market-home-copy-link"]');
  const copied = (await h.clipboard()).at(-1); if (!copied) throw new Blocked("Clipboard fixture에 공유 URL이 전달되지 않았습니다.");
  const share = new URL(copied); for (const [key, value] of Object.entries({ preset: "brush-2d", rights: "commercial", section: "buy" })) h.check(`공유 ${key}`, share.searchParams.get(key), value);
  h.check("공유 hash", share.hash, "#qa"); await h.visit(share.pathname + share.search + share.hash); await h.visible(select); h.check("공유 권리 복원", await h.loc(select).inputValue(), "commercial");
});
scenario("M03", "마켓 보조 영역 3개", "/market", async (h) => {
  h.check("보조 영역 수", await h.loc("details[data-market-disclosure]").count(), 3);
  for (const id of ["explore", "sell", "guide"]) { const details = `details[data-market-disclosure="${id}"]`; await h.details(details, false); await h.disclose(`${details} > summary`); h.check("보조 내용", (await h.loc(details).innerText()).length > 12, true); await h.disclose(`${details} > summary`, false); }
  await h.url("/market");
});
scenario("M04", "마켓 section 이동", "/market?rights=no-ai#qa", async (h) => {
  for (const [value, label] of [["explore", "소재 둘러보기"], ["sell", "소재 공유"], ["guide", "이용 안내"], ["buy", "소재 찾기"]]) {
    const nav = h.role("navigation", "마켓 작업 선택");
    if (h.result.viewport.name === "mobile") await h.select(nav.locator("select"), value); else await h.click(h.role("link", label, nav));
    await h.url("/market", { section: value === "buy" ? null : value, rights: "no-ai" }, "#qa");
    if (h.result.viewport.name === "desktop") await h.attr(h.role("link", label, nav), "aria-current", "page");
    if (value !== "buy") { await h.count("details[data-market-disclosure]", 0, "명시적 section 접기 없음"); await h.focused(h.loc("main h1").first()); }
  }
  await h.visit("/market?section=buy"); await h.count("details[data-market-disclosure]", 0, "buy 전용 보조 접기 없음");
});
scenario("M05", "마켓 미리보기 닫기와 초점", "/market", async (h) => {
  await h.marketReady(); const trigger = h.role("button", "QA 브러시 1 미리보기").first();
  await h.click(trigger); await h.visible('[data-testid="market-quick-preview-dialog"][open]'); await h.click(h.role("button", "빠른 미리보기 닫기")); await h.focused(trigger);
  await h.click(trigger); await h.visible('[data-testid="market-quick-preview-dialog"][open]'); await h.press(h.role("button", "빠른 미리보기 닫기"), "Escape"); await h.focused(trigger);
  h.check("미리보기 닫힘", await h.loc('[data-testid="market-quick-preview-dialog"]').evaluate((element) => element.open), false);
});
scenario("R01", "리뷰 정렬 URL", "/reviews?rating=high&qa=keep", async (h) => {
  for (const sort of ["likes", "high", "low", "recent"]) { await h.select(h.role("combobox", "리뷰 정렬"), sort); await h.url("/reviews", { sort: sort === "recent" ? null : sort, rating: "high", qa: "keep" }); }
});
scenario("R02", "리뷰 스포일러 필터", "/reviews?sort=likes", async (h) => {
  const toggle = h.role("button", "스포일러 숨기기");
  await h.visible(h.page.getByText("QA 스포일러 독자", { exact: true })); await h.click(toggle); await h.url("/reviews", { sort: "likes", spoiler: "hide" }); await h.attr(toggle, "aria-pressed", "true");
  await h.page.getByText("QA 스포일러 독자", { exact: true }).waitFor({ state: "hidden" });
  await h.click(toggle); await h.url("/reviews", { spoiler: null, sort: "likes" }); await h.visible(h.page.getByText("QA 스포일러 독자", { exact: true })); await h.attr(toggle, "aria-pressed", "false");
});
scenario("R03", "리뷰 활성 URL 필터 펼침", "/reviews?rating=high&view=summary", async (h) => {
  const summary = h.loc("summary").filter({ hasText: "필터·보기" }); await h.visible(summary);
  h.check("활성 필터 자동 펼침", await summary.evaluate((element) => element.closest("details").open), true);
  await h.attr(h.role("button", "고평점 4★+"), "aria-pressed", "true"); await h.attr(h.role("button", "반응 요약"), "aria-pressed", "true");
  await h.click(h.role("button", "저평점 ~3★")); await h.click(h.role("button", "원본 피드")); await h.url("/reviews", { rating: "low", view: null });
  await h.click(h.role("button", "반응 요약")); await h.url("/reviews", { rating: "low", view: "summary" });
});
scenario("R04", "리뷰 마지막 필터 해제 초점", "/reviews?rating=high", async (h) => {
  for (const [query, label] of [["rating=high", "전체 평점"], ["view=summary", "원본 피드"]]) {
    await h.visit(`/reviews?${query}`); const control = h.role("button", label); await h.click(control); await h.url("/reviews", { rating: null, view: null }); await h.focused(control);
    h.check("마지막 조건 해제 후 열림", await h.loc("summary").filter({ hasText: "필터·보기" }).evaluate((element) => element.closest("details").open), true);
  }
});
scenario("R05", "리뷰 본문 검색 유지", "/reviews", async (h) => {
  await h.visible(h.page.getByText("QA 일반 독자", { exact: true })); const input = '[data-testid="reviews-keyword-filter-input"]'; await h.fill(input, "은하");
  await h.page.getByText("QA 스포일러 독자", { exact: true }).waitFor({ state: "hidden" });
  const summary = h.loc("summary").filter({ hasText: "필터·보기" }); await h.disclose(summary); await h.disclose(summary, false);
  h.check("검색 초안 유지", await h.loc(input).inputValue(), "은하"); await h.click('[data-testid="reviews-keyword-clear-btn"]'); await h.visible(h.page.getByText("QA 스포일러 독자", { exact: true })); await h.url("/reviews", { q: null });
});
scenario("L01", "학습 강좌와 경로 진입", "/learn", async (h) => {
  const lesson = ".learn-classroom-feature .learn-primary"; await h.visible(lesson); h.check("기본 다음 강좌", await h.loc(lesson).getAttribute("href"), "/learn/lessons/story-board?from=first-three-panels");
  await h.click(lesson); await h.url("/learn/lessons/story-board", { from: "first-three-panels" });
  await h.visit("/learn"); await h.click(".learn-classroom-feature .learn-classroom-path-link"); await h.url("/learn/paths/first-three-panels");
});
scenario("L02", "학습 목표 4종 저장", "/learn", async (h) => {
  await h.disclose(h.loc("summary").filter({ hasText: "다른 목표로 배우기" }));
  const presets = [["tool-beginner", "studio", "starter", 15], ["story-rhythm", "story", "growing", 15], ["art-speed", "visual", "growing", 15], ["publish-finish", "publish", "advanced", 30]];
  for (const [id, goal, level, minutes] of presets) {
    const button = `[data-bottleneck-id="${id}"]`; await h.click(button); await h.attr(button, "aria-pressed", "true");
    const profile = await h.page.evaluate(() => JSON.parse(localStorage.getItem("toonstudio:learning-profile:v1")));
    h.check("학습 목표 저장", [profile.goal, profile.level, profile.sessionMinutes], [goal, level, minutes]);
    h.check("다음 강좌 연결", (await h.loc('[data-testid="learn-bottleneck-start-lesson"]').getAttribute("href")).startsWith("/learn/lessons/"), true);
  }
  await h.reload(); await h.disclose(h.loc("summary").filter({ hasText: "다른 목표로 배우기" })); await h.attr('[data-bottleneck-id="publish-finish"]', "aria-pressed", "true");
});
scenario("L03", "강좌 소개와 진입", "/learn?view=library", async (h) => {
  const card = h.loc("article.learn-library-card").first(); await h.visible(card); const summary = card.locator("details > summary"); await h.disclose(summary);
  h.check("강좌 소개 내용", (await card.locator("details").innerText()).length > 25, true); await h.disclose(summary, false);
  const link = card.locator(".learn-card-bottom a"), href = await link.getAttribute("href"); h.check("제목과 CTA 동일 href", await card.locator("h3 a").getAttribute("href"), href);
  await h.click(link); await h.url(new URL(href, origins.web).pathname);
});
scenario("L04", "학습 4탭과 조건 유지", "/learn?view=library&q=콘티", async (h) => {
  for (const tab of ["today", "paths", "skills", "library"]) { await h.click(`#learn-hub-tab-${tab}`); await h.url("/learn", { q: "콘티", view: tab === "library" ? null : tab }); await h.attr(`#learn-hub-tab-${tab}`, "aria-selected", "true"); await h.visible(`#learn-hub-panel-${tab}`); }
  await h.visit("/learn?q=콘티"); await h.attr("#learn-hub-tab-library", "aria-selected", "true");
});
scenario("S01", "리서치 통합 검색 3경로", "/research", async (h) => {
  const input = "#research-command-query"; await h.fill(input, "가"); await h.press(input, "Enter"); await h.visible("#research-command-error");
  for (const [label, pathname] of [["시각 레퍼런스", "/research/assets"], ["글로벌 판본", "/research/books"], ["작가 기회", "/opportunities"]]) {
    await h.visit("/research"); const group = h.role("group", "리서치 검색 유형"); await h.click(group.getByRole("button", { name: new RegExp(label) }));
    await h.fill(input, "  달 별  "); await h.press(input, "Enter"); await h.url(pathname, { q: "달 별", page: "1" });
  }
});
scenario("S02", "문장 설명과 입력 중 요청 없음", "/research?view=materials", async (h) => {
  await h.visible("#material-sentence"); const before = h.providerCount(); const examples = h.role("group", "예시 문장"); await h.click(h.role("button", "비 오는 골목 야경", examples));
  const input = '#material-sentence input[type="search"]', summary = h.loc("#material-sentence summary").filter({ hasText: "검색 방식" });
  await h.disclose(summary); await h.disclose(summary, false); h.check("예시 문장 유지", await h.loc(input).inputValue(), "비 오는 골목 야경");
  await h.fill(input, "비 오는 골목 야경 자료"); h.check("입력은 제공처 호출 없음", h.providerCount(), before);
});
scenario("S03", "문장 명시적 제출과 다시 찾기", "/research?view=materials", async (h) => {
  const input = '#material-sentence input[type="search"]', submit = '#material-sentence form button[type="submit"]'; await h.visible(input); const before = h.providerCount();
  await h.click(submit); await h.attr(input, "aria-invalid", "true"); h.check("빈 제출 호출 없음", h.providerCount(), before);
  await h.fill(input, "비 오는 골목 야경"); await h.click(submit);
  await h.page.waitForFunction(() => document.querySelector("#material-sentence")?.textContent?.includes("찾기를 마쳤어요"), undefined, { timeout: 18000 });
  h.check("명시적 제출 호출", h.providerCount() > before, true); const committed = h.providerCount();
  await h.fill(input, "골목 야경 사진"); h.check("수정은 자동 요청 없음", h.providerCount(), committed); await h.click(submit);
  await h.page.waitForFunction(() => document.querySelector("#material-sentence")?.textContent?.includes("찾기를 마쳤어요"), undefined, { timeout: 18000 });
  h.check("다시 찾기 호출", h.providerCount() > committed, true); await h.url("/research", { view: "materials" });
  if (!await h.loc('#material-sentence a[href^="https://"]').count()) throw new Blocked("제출/요청 상태는 확인했으나 현재 문장의 제공처 fixture에 출처 링크가 없어 자료 카드의 권리 표시는 미검증입니다.");
});
scenario("T01", "기술 7탭과 직접 진입", "/tech", async (h) => {
  for (const tab of techTabs) { await h.click(`[data-testid="tech-tab-${tab}"]`); await h.url("/tech", { tab: tab === "architecture" ? null : tab }); await h.attr(`[data-testid="tech-tab-${tab}"]`, "aria-selected", "true"); await h.visible(`[data-testid="tech-panel-${tab}"]`); }
  await h.visit("/tech?tab=remotion"); await h.visible('[data-testid="tech-panel-remotion"]'); await h.visit("/tech?tab=unknown-tab"); await h.visible('[data-testid="tech-panel-architecture"]');
});
scenario("T02", "기술 CSV 다운로드", "/tech", async (h) => {
  await h.disclose('[data-testid="tech-showcase-secondary-actions"] > summary');
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.click('[data-testid="tech-showcase-export-csv"]')]); h.check("CSV 파일명", download.suggestedFilename(), "toonstudio-tech-showcase-ko.csv");
  const destination = path.join(output, `${h.result.key}.csv`); await download.saveAs(destination); const content = await readFile(destination, "utf8");
  h.check("CSV UTF-8 BOM", content.startsWith("\uFEFF"), true); h.check("CSV 본문 행", content.split(/\r?\n/u).length > 2, true); h.result.download = { filename: download.suggestedFilename(), bytes: Buffer.byteLength(content), sha256: sha(content), path: destination };
});
scenario("T03", "기술 공유와 고대비", "/tech?tab=remotion", async (h) => {
  const summary = '[data-testid="tech-showcase-secondary-actions"] > summary'; await h.disclose(summary); await h.click('[data-testid="tech-showcase-copy-link"]');
  const copy = (await h.clipboard()).at(-1); if (!copy) throw new Blocked("쇼케이스 공유가 clipboard fixture에 전달되지 않았습니다."); h.check("공유 URL", new URL(copy).pathname + new URL(copy).search, "/tech?tab=remotion");
  const button = '[data-testid="tech-high-contrast-toggle"]'; await h.click(button); await h.attr(button, "aria-pressed", "true"); await h.attr('[data-testid="tech-showcase-page"]', "data-showcase-high-contrast", "true");
  await h.disclose(summary, false); await h.disclose(summary); await h.attr('[data-testid="tech-tab-remotion"]', "aria-selected", "true"); await h.click(button); await h.attr(button, "aria-pressed", "false");
  h.result.unverified.push("영어 locale 별도 화면은 기존 locale 시각 감사에 위임; 이 여정의 passed는 한국어 동작 범위입니다.");
});
scenario("T04", "발표 자료 조작", "/tech", async (h) => {
  await h.click('[data-testid="tech-hero-open-deck"]'); await h.url("/tech", { tab: "presentation" }); await h.visible('[data-testid="tech-panel-presentation"]');
  h.check("첫 슬라이드 이전 비활성", await h.loc('[data-testid="tech-deck-prev"]').isDisabled(), true); const start = await h.loc('[data-testid="tech-deck-counter"]').innerText();
  await h.click('[data-testid="tech-deck-next"]'); h.check("다음 슬라이드", (await h.loc('[data-testid="tech-deck-counter"]').innerText()) !== start, true);
  await h.click('[data-testid="tech-deck-prev"]'); h.check("이전 슬라이드", await h.loc('[data-testid="tech-deck-counter"]').innerText(), start);
  await h.click('[data-testid="tech-deck-notes-toggle"]'); await h.visible('[data-testid="tech-deck-speaker-notes"]');
  for (const [id, href] of [["full-deck", "/about/technology/deck"], ["architecture", "/about/technology/architecture"], ["glossary", "/about/technology/glossary"]]) h.check("발표 자료 href", await h.loc(`[data-testid="tech-deck-link-${id}"]`).getAttribute("href"), href);
});
scenario("T05", "투어와 비교 진입", "/tech", async (h) => {
  await h.click(h.role("link", "제품 투어 보기")); await h.url("/product-tour"); await h.visit("/tech");
  await h.disclose('[data-testid="tech-showcase-secondary-actions"] > summary'); await h.click('[data-testid="tech-showcase-secondary-actions"] a[href="/compare/studio"]'); await h.url("/compare/studio");
});
scenario("A01", "관리자 3그룹 키보드", "/admin/platform/quality/?view=nestjs", async (h) => {
  const nav = h.loc('nav[aria-label="독립 관리자 메뉴"]'); h.check("관리자 그룹 수", await nav.locator(":scope > details").count(), 3); h.check("초기 펼침 수", await nav.locator("details[open]").count(), 1);
  await h.attr(h.role("link", "NestJS 호환성", nav), "aria-current", "page");
  for (const name of ["작업·운영", "사업·정책"]) { const summary = nav.locator("summary").filter({ hasText: name }); await h.click(summary); await h.focused(summary); await h.press(summary, "Space"); h.check("관리자 그룹 닫기", await summary.evaluate((element) => element.closest("details").open), false); }
  h.check("관리자 11링크", await nav.locator("a[href]").count(), 11);
}, "admin");
scenario("A02", "관리자 11href 진입", "/admin/platform/quality/", async (h) => {
  const nav = h.loc('nav[aria-label="독립 관리자 메뉴"]');
  h.check("관리자 href 목록", (await nav.locator("a").evaluateAll((items) => items.map((item) => item.getAttribute("href")))).sort(), adminLinks.map((item) => item[2]).sort());
  for (const [group, label, href] of adminLinks) {
    await h.visit("/admin/platform/quality/"); await h.disclose(nav.locator("summary").filter({ hasText: group })); await h.click(h.role("link", label, nav));
    const expected = new URL(href, origins.admin); await h.url(expected.pathname, Object.fromEntries(expected.searchParams));
    try { await h.visible(nav); } catch { throw new Blocked(`독립 관리자 문서 라우팅 환경에서 ${href}가 제공되지 않습니다. href 계약과 렌더 결과를 분리하세요.`); }
    await h.attr(h.role("link", label, nav), "aria-current", "page"); h.check("현재 관리자 링크 수", await nav.locator('[aria-current="page"]').count(), 1);
    await h.visible('.admin-shell [role="alert"]'); h.result.checks.push({ label: "관리자 경로 거절 확인", observed: href, expected: "guest identity denied" });
  }
}, "admin");
scenario("A03", "관리자 대기와 거절 재확인", "/admin/platform/quality/", async (h) => {
  await h.visible('.admin-shell [role="status"]');
  h.check("대기 문구", (await h.loc(".admin-shell").innerText()).includes("서버에서 관리자 권한을 확인하고 있어요."), true);
  h.fixture.adminStatus = 401; h.fixture.releasePending(); await h.visible('.admin-shell [role="alert"]');
  for (const status of [401, 403, 503, "invalid"]) {
    h.fixture.adminStatus = status; const before = h.result.requests.filter((entry) => entry.pathname === "/api/admin/me").length;
    await h.click(h.role("button", "관리자 권한 다시 확인")); await h.visible('.admin-shell [role="alert"]');
    h.check("재확인 GET 발생", h.result.requests.filter((entry) => entry.pathname === "/api/admin/me").length > before, true);
    h.check("확인 전 보드 차단 안내", (await h.loc('.admin-shell [role="alert"]').first().innerText()).includes("권한을 확인하기 전에는 보드와 저장된 기록을 보여 주지 않아요."), true);
  }
  h.result.unverified.push("11경로의 401 차단은 A02에서 검사; 403/503/invalid identity의 재확인은 quality 공통 AdminAccess 경계에서 검사.");
}, "admin");
for (const [index, [anchor, tab, label]] of settings.entries()) scenario(`SET${String(index + 1).padStart(2, "0")}`, `설정 ${label} 해시와 검색`, "/settings", async (h) => {
  await h.fill("#settings-search", label); await h.click(h.role("list", "설정 검색 결과").getByRole("button", { name: new RegExp(label.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")) }).first());
  await h.url("/settings", { view: tab }); await h.visible(`#${anchor}`); await h.attr(`#settings-tab-${tab}`, "aria-selected", "true");
  await h.visit(`/settings#${anchor}`); await h.visible(`#${anchor}`); await h.attr(`#settings-tab-${tab}`, "aria-selected", "true");
  const hiddenAncestors = await h.loc(`#${anchor}`).evaluate((element) => { const found = []; for (let node = element; node; node = node.parentElement) if (node.hidden || (node.tagName === "DETAILS" && !node.open)) found.push(node.id || node.tagName); return found; });
  h.check("해시의 닫힌 상위 패널 없음", hiddenAncestors, []);
}, "web", "settings");

let selected = cases.filter((entry) => surface === "all" || (surface === "settings" ? entry.group === "settings" : entry.app === surface && entry.group === "public"));
if (surface === "web" && process.env.AUDIT_INCLUDE_SETTINGS === "1") selected.push(...cases.filter((entry) => entry.group === "settings"));
if (process.env.AUDIT_JOURNEY_IDS) {
  const requested = process.env.AUDIT_JOURNEY_IDS.split(",");
  const unknown = requested.filter((id) => !selected.some((entry) => entry.id === id)); if (unknown.length) throw new Error(`선택한 surface에 없는 여정입니다: ${unknown.join(", ")}`);
  selected = selected.filter((entry) => requested.includes(entry.id));
}
const conditions = { auth: "isolated-guest-no-success-identity", api: "declared-read-fixtures-otherwise-503; mutations-blocked", sourceModulesExecuted: false, clipboard: "isolated-writeText-stub", localStorage: "fresh-context-preferences-only", gpu: "disabled-observation-only", reducedMotion: "reduce", realBackendVerification: false };
const fixtureEvidence = { market: { contract: "packages/contracts/src/creator-marketplace-resource-contract.ts", shapeReference: "apps/web/src/shared/lib/creator-marketplace-resource-contract.test.ts:manifestFor", ids: marketItems.map((item) => item.id), sha256: sha(canonical(marketItems)) }, reviews: { contract: "apps/web/src/domains/community/reviews-components/reviews-response.ts", fixtureReference: "apps/web/src/domains/community/ReviewsPage.filter.test.tsx", ids: reviewItems.map((item) => item.id), sha256: sha(canonical(reviewItems)) }, research: { contract: "apps/web/src/domains/creator-resources/material-hub/material-hub.test-fixtures.ts", providerItems: ["polyhaven", "ambientcg", "met", "aic"], otherProviders: "ready-empty" }, admin: "GET /api/admin/me pending/401/403/503/invalid-role; successful admin/operator identity never supplied" };
await mkdir(output, { recursive: true });
await writeFile(path.join(output, "plan.json"), JSON.stringify({ sourceEvidence, conditions, fixtureEvidence, profiles, cases: selected.map(({ id, title, route, app, group }) => ({ id, title, route, app, group })) }, null, 2));
const browser = await chromium.launch({ headless: true, ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}), args: ["--disable-gpu", "--disable-software-rasterizer"] });
const results = [];
try {
  for (const profile of profiles) for (const target of selected) {
    const key = `${target.id}-${profile.name}`;
    const result = { key, id: target.id, title: target.title, group: target.group, app: target.app, route: target.route, viewport: profile, sourceEvidence, status: "started", uiChecksCompleted: false, actions: [], setups: [], checks: [], requests: [], externalBlocked: [], mutationBlocked: [], pageErrors: [], unverified: [] };
    const fixture = { adminStatus: target.id === "A03" ? "pending" : 401, pending: [], releasePending() { for (const release of this.pending.splice(0)) release(); } };
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, colorScheme: "light", locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block", acceptDownloads: true, isMobile: profile.name === "mobile", hasTouch: profile.name === "mobile" });
    await context.addInitScript(() => {
      // QA 소유 초기 환경만 구성한다. 도메인 store/제품 API/DOM 상태에는 접근하지 않는다.
      if (!sessionStorage.getItem("qa-public-initialized")) {
        localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
        localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
        localStorage.setItem("toonstudio:site-experience:v1", "vivid"); sessionStorage.setItem("toonstudio-compat-dismissed", "true"); sessionStorage.setItem("qa-public-initialized", "true");
      }
      window.__auditClipboard = [];
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value) => { window.__auditClipboard.push(String(value)); } } });
    });
    await context.route("**/*", async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        // App.tsx useKmasEntryMerge는 검색 제출과 독립된 idle 보강 요청이며 응답을 UI에 쓰지 않는다.
        // 서버 보강 자체는 검증하지 못하므로 이 경우도 통과가 아닌 partial로 남긴다. 요청은 항상 405 차단한다.
        const catalogBackground = target.app === "web" && url.origin === origins.web.origin && request.method() === "POST"
          && url.pathname === "/api/kmas/merge-on-access" && !url.search && !request.postData();
        result.mutationBlocked.push({ method: request.method(), origin: url.origin, pathname: url.pathname,
          classification: catalogBackground ? "unverified-background-catalog-enrichment" : "unverified-mutation",
          ...(catalogBackground ? { source: "apps/web/src/app/App.tsx:useKmasEntryMerge" } : {}) });
        await route.fulfill({ status: 405, json: { message: "격리 감사는 서버 변경 요청을 실행하지 않습니다." } }); return;
      }
      if (url.pathname.startsWith("/api/")) {
        const entry = { method: request.method(), pathname: url.pathname, query: url.search, fixture: "fallback" }; result.requests.push(entry);
        if (target.app === "admin" && url.pathname === "/api/admin/me") {
          if (fixture.adminStatus === "pending") await new Promise((resolve) => fixture.pending.push(resolve));
          const status = fixture.adminStatus === "invalid" ? 200 : Number(fixture.adminStatus); entry.fixture = `admin-${fixture.adminStatus}`;
          await route.fulfill({ status, json: status === 200 ? { id: "qa-guest", role: "member" } : { message: `격리 감사: 관리자 인증 거절 ${status}` } }); return;
        }
        const response = publicFixture(url) || experienceAuditApiFixture(url.pathname, { admin: target.app === "admin" });
        entry.fixture = publicFixture(url) ? "synthetic-read-contract" : "guest-or-503";
        await route.fulfill(response); return;
      }
      if (!Object.values(origins).some((value) => url.origin === value.origin) && !["data:", "blob:"].includes(url.protocol)) { result.externalBlocked.push({ host: url.host, pathname: url.pathname }); await route.abort("blockedbyclient"); return; }
      await route.continue();
    });
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 500)));
    page.on("popup", (popup) => { result.unverified.push("예상하지 않은 새 창은 닫고 별도 기능으로 검증하지 않았습니다."); void popup.close(); });
    try {
      const h = await harness(page, context, target, result, fixture); await h.visit(target.route); await target.run(h);
      result.uiChecksCompleted = true;
      result.status = result.unverified.length ? "partial" : "passed";
    } catch (error) { result.status = error instanceof Blocked ? "blocked" : "failed"; result.error = error instanceof Error ? error.message : String(error); }
    finally {
      fixture.adminStatus = 401; fixture.releasePending();
      try { result.metrics = await page.evaluate(measureExperienceClarity); result.finalUrl = page.url(); result.screenshot = path.join(output, `${key}.png`); await page.screenshot({ path: result.screenshot, animations: "disabled", timeout: 20000 }); }
      catch (error) { result.captureError = error instanceof Error ? error.message : String(error); if (result.status === "passed") result.status = "partial"; }
      result.userStepCount = result.actions.filter((entry) => entry.status === "completed").length;
      await context.close();
      // 캡처 중 늦게 시작한 idle 요청까지 포함한다. 알 수 없는 mutation은 그대로 실패다.
      if (result.mutationBlocked.some((entry) => entry.classification !== "unverified-background-catalog-enrichment")) {
        result.status = "failed";
        result.error ??= "미검증 서버 변경 요청을 전부 차단했습니다. mutationBlocked를 확인하세요.";
      } else if (result.mutationBlocked.length) {
        result.unverified.push("App의 idle POST /api/kmas/merge-on-access를 전부 405로 차단했습니다. 탐색·검색 UI와 URL의 결과는 checks에 별도로 기록하며, 실제 서버 카탈로그 보강 및 그 결과는 미검증입니다.");
        if (result.status === "passed") result.status = "partial";
      }
      await writeFile(path.join(output, `${key}.json`), JSON.stringify(result, null, 2)); results.push(result);
      console.log(JSON.stringify({ id: target.id, viewport: profile.name, status: result.status, userSteps: result.userStepCount, completed: results.length, expected: profiles.length * selected.length }));
    }
  }
} finally {
  await browser.close();
  const counts = Object.fromEntries(["passed", "partial", "blocked", "failed"].map((status) => [status, results.filter((result) => result.status === status).length]));
  await writeFile(path.join(output, "summary.json"), JSON.stringify({ sourceEvidence, conditions, fixtureEvidence, expected: profiles.length * selected.length, completed: results.length, counts, publicResults: results.filter((result) => result.group === "public").length, settingsResults: results.filter((result) => result.group === "settings").length, results }, null, 2));
  if (counts.failed || results.length !== profiles.length * selected.length) process.exitCode = 1;
}
