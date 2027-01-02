import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type BrowserContext, type Frame, type Locator, type Page, type Request as BrowserRequest, type TestInfo } from "@playwright/test";

import { createMarketCartRecords, installMarketCartApi } from "./market-cart-api";
import { assessOpaqueTextContrastEvidence, assessSelectArrowContrastEvidence, collectOpaqueTextContrastEvidence } from "./market-cart-contrast-proof";

interface TrackedRequest {
  readonly startedAt: number;
  readonly page: Page | null;
  readonly frame: Frame | null;
  readonly isNavigationDocument: boolean;
}

interface ContextInFlightTracker {
  readonly allowedOrigin: string;
  readonly requests: Map<BrowserRequest, TrackedRequest>;
}

const TRACKED_RESOURCE_TYPES = new Set(["document", "script", "stylesheet", "font", "fetch", "xhr"]);
const inFlightByContext = new WeakMap<BrowserContext, ContextInFlightTracker>();
const MARKET_SETTLE_TIMEOUT_MS = 20_000;
// 요청 자체의 수명은 현재 settle 호출의 남은 예산과 독립적이다.
const MARKET_STALE_REQUEST_AGE_MS = 20_000;

function safeRequestFrame(request: BrowserRequest): Frame | null {
  try { return request.frame(); } catch { return null; }
}

function safeFramePage(frame: Frame | null): Page | null {
  if (!frame) return null;
  try { return frame.page(); } catch { return null; }
}

function shouldTrackMarketRequest(request: BrowserRequest, allowedOrigin: string): boolean {
  let parsed: URL;
  try { parsed = new URL(request.url()); } catch { return false; }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const isSameOrigin = parsed.origin === allowedOrigin;
  const isApi = parsed.pathname.startsWith("/api/");
  if (request.isNavigationRequest() && request.resourceType() === "document") return isSameOrigin;
  return isSameOrigin ? (isApi || TRACKED_RESOURCE_TYPES.has(request.resourceType())) : isApi;
}

function countActiveInFlight(tracker: ContextInFlightTracker, page: Page): number {
  const now = Date.now();
  let active = 0;
  for (const [request, meta] of tracker.requests) {
    const expired = now - meta.startedAt > MARKET_STALE_REQUEST_AGE_MS;
    if (request.failure() !== null || meta.frame?.isDetached() || meta.page?.isClosed() || expired) {
      tracker.requests.delete(request);
      continue;
    }
    if (meta.page === null || meta.page === page) active += 1;
  }
  return active;
}

function isTransientNavigationContextError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /Execution context was destroyed|Cannot find context|Frame was detached|Target page, context or browser has been closed/u.test(message);
}

export async function waitForMarketSettled(page: Page, timeout: number = MARKET_SETTLE_TIMEOUT_MS): Promise<void> {
  if (page.isClosed()) return;
  const deadline = Date.now() + timeout;
  const tracker = inFlightByContext.get(page.context());
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (page.isClosed()) return;
    try {
      if (tracker) {
        await expect.poll(() => countActiveInFlight(tracker, page), {
          timeout: Math.max(1, deadline - Date.now()),
        }).toBe(0);
      }
      await page.waitForLoadState("load", { timeout: Math.max(1, deadline - Date.now()) });
      await page.evaluate(async () => {
        await document.fonts?.ready;
        await new Promise<void>((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { done(); }); }); });
      });
      return;
    } catch (error) {
      if (page.isClosed()) return;
      if (!isTransientNavigationContextError(error) || attempt === 2 || Date.now() >= deadline) throw error;
      await page.waitForLoadState("domcontentloaded", { timeout: Math.max(1, deadline - Date.now()) }).catch(() => undefined);
    }
  }
}

type MarketApi = Awaited<ReturnType<typeof installMarketCartApi>>;
interface MarketFixture {
  readonly records: ReturnType<typeof createMarketCartRecords>;
  readonly api: MarketApi;
  signIn: (id: string) => Promise<void>;
  switchUser: (page: Page, id: string | null) => Promise<void>;
}

export const CART_KEY = "toonstudio:market:cart:";
export const ALICE = "6ca47000-0000-4000-9000-000000000001";
export const BOB = "6ca47000-0000-4000-9000-000000000002";

export async function seedCarts(context: BrowserContext, carts: Record<string, readonly string[]>) {
  await context.addInitScript(({ prefix, carts }) => {
    if (location.protocol !== "http:" || location.hostname !== "127.0.0.1") return;
    for (const [owner, ids] of Object.entries(carts)) {
      // reload는 초기 fixture로 덮어쓰지 않고 실제 브라우저에 남은 값을 읽어야 한다.
      if (localStorage.getItem(prefix + owner) === null) localStorage.setItem(prefix + owner, JSON.stringify(ids));
    }
  }, { prefix: CART_KEY, carts });
}

export async function storedCart(page: Page, owner: string): Promise<string[]> {
  return page.evaluate((key) => {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw new Error("장바구니에 ID 배열 이외의 값이 저장됐습니다.");
    return value;
  }, CART_KEY + owner);
}

export const test = base.extend<{ market: MarketFixture }>({
  market: async ({ context, baseURL, browser }, use, info) => {
    if (!baseURL) throw new Error("마켓 검증용 loopback baseURL이 필요합니다.");
    const records = createMarketCartRecords();
    const api = await installMarketCartApi(context, baseURL, records);
    const theme = String(info.project.metadata.theme);
    await context.addInitScript(({ preference, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference, studioPreference: preference }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      localStorage.setItem("toonstudio:site-experience:v1", "vivid");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    }, { preference: theme, origin: new URL(baseURL).origin });
    const consoleErrors: { message: string; url: string }[] = [];
    const pageErrors: string[] = [];
    const failedResponses: { url: string; status: number; method: string }[] = [];
    const unexpectedFailedRequests: { url: string; method: string; error: string | undefined }[] = [];
    const allowedOrigin = new URL(baseURL).origin;
    const inFlightRequests = new Map<BrowserRequest, TrackedRequest>();
    inFlightByContext.set(context, { allowedOrigin, requests: inFlightRequests });
    const watchPage = (target: Page) => {
      target.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push({ message: message.text(), url: message.location().url });
      });
      target.on("pageerror", (error) => pageErrors.push(error.message));
      target.on("framenavigated", (frame) => {
        const isMainFrame = frame === target.mainFrame();
        for (const [request, meta] of inFlightRequests) {
          if (request.failure() !== null || meta.frame?.isDetached()) {
            inFlightRequests.delete(request);
            continue;
          }
          if ((meta.frame === frame || (isMainFrame && meta.page === target)) && !meta.isNavigationDocument) {
            inFlightRequests.delete(request);
          }
        }
      });
      target.on("close", () => {
        for (const [request, meta] of inFlightRequests) {
          if (meta.page === target) inFlightRequests.delete(request);
        }
      });
    };
    context.pages().forEach(watchPage);
    context.on("page", watchPage);
    context.on("request", (request) => {
      if (!shouldTrackMarketRequest(request, allowedOrigin)) return;
      const frame = safeRequestFrame(request);
      inFlightRequests.set(request, {
        startedAt: Date.now(),
        frame,
        page: safeFramePage(frame),
        isNavigationDocument: request.isNavigationRequest() && request.resourceType() === "document",
      });
    });
    context.on("requestfinished", (request) => { inFlightRequests.delete(request); });
    context.on("response", (response) => {
      if (response.status() >= 400 && !api.isExpectedResponse(response)) failedResponses.push({
        url: response.url(), status: response.status(), method: response.request().method(),
      });
    });
    context.on("requestfailed", (request) => {
      inFlightRequests.delete(request);
      // 다음 계정 전환 전에 요청이 실패한 시점의 소유자로 판정한다.
      if (!api.isExpectedRequestFailure(request)) unexpectedFailedRequests.push({
        url: request.url(), method: request.method(), error: request.failure()?.errorText,
      });
    });
    try {
      await use({ records, api, async signIn(id) {
        api.setUser(id);
        await context.addInitScript(({ ownerId, origin }) => {
          if (location.origin !== origin) return;
          // 독서 라이브러리의 기존 서버 소유 상태만 준비한다. 장바구니는 원본 저장소가 읽는다.
          if (localStorage.getItem("toonstudio-store") === null) localStorage.setItem("toonstudio-store", JSON.stringify({
            state: { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [],
              collectionOutbox: [], libraryOwnerId: ownerId, libraryMergeOwnerId: null }, version: 1,
          }));
        }, { ownerId: id, origin: new URL(baseURL).origin });
      }, async switchUser(target, id) {
        api.setUser(id);
        // 검증 전용 응답과 실제 세션 store를 함께 전환한다. 운영 화면에 테스트 컨트롤을 추가하지 않는다.
        await target.evaluate(async ({ id, modulePath, storePath }) => {
          const [session, store] = await Promise.all([import(modulePath), import(storePath)]);
          store.useApp.getState().setSessionIdentity(id, null);
          if (id !== null) store.useApp.getState().hydrateFromServer({
            ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [],
          }, { ownerId: id });
          session.emitSession(id === null ? null : { user: { id, name: "브라우저 검증 계정", role: "user" }, token: null });
        }, { id, modulePath: "/src/domains/auth/public/session/auth-session-state.ts", storePath: "/src/shared/lib/store.ts" });
      } });
    } finally {
      // 검사가 시작한 reload/페이지 종료로 정상 자산 요청을 끊지 않는다.
      for (const target of context.pages()) {
        if (!target.isClosed()) await waitForMarketSettled(target, 20_000).catch((error: unknown) => {
          if (!target.isClosed()) pageErrors.push(error instanceof Error ? error.message : String(error));
        });
        if (info.status !== info.expectedStatus && !target.isClosed()) {
          try {
            await info.attach("failure-before-close", { contentType: "image/png", body: await target.screenshot({ fullPage: true }) });
            await info.attach("failure-visible-page", { contentType: "text/plain", body: `${target.url()}\n${await target.locator("body").innerText()}` });
          } catch (error) {
            pageErrors.push(`실패 화면 기록: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      // 외부 요청 차단은 모든 탭이 종료될 때까지 유지한다.
      await context.close();
      await api.dispose();
      const unexpectedConsole = consoleErrors.filter(({ message, url }) => !api.isExpectedConsole(message, url));
      await info.attach("market-browser-diagnostics", { contentType: "application/json", body: Buffer.from(JSON.stringify({
        mode: "actual-app-api-fixture", browserVersion: browser.version(), theme,
        requests: api.requests, expectedFailures: api.expectedFailures, unexpectedRequests: api.unexpectedRequests,
        unexpectedConsole, pageErrors, failedResponses, unexpectedFailedRequests,
      }, null, 2)) });
      expect.soft(api.unexpectedRequests, "미등록 API·외부 요청·거래 요청이 없어야 합니다.").toEqual([]);
      expect.soft(unexpectedConsole, "예상하지 않은 console error").toEqual([]);
      expect.soft(pageErrors, "실행 오류").toEqual([]);
      expect.soft(failedResponses, "예상하지 않은 HTTP 오류").toEqual([]);
      expect.soft(unexpectedFailedRequests, "예상하지 않은 요청 취소·실패").toEqual([]);
    }
  },
});

export { expect };

export function cartRows(page: Page): Locator {
  return page.getByRole("list", { name: "장바구니 소재 목록", exact: true }).locator(":scope > li");
}

export function cartRow(page: Page, name: string): Locator {
  return cartRows(page).filter({ has: page.getByRole("heading", { name, exact: true }) });
}

const MARKET_NAV_LABEL = "마켓";
export const MARKET_NAV_SELECTOR = `nav[aria-label="${MARKET_NAV_LABEL}"]`;
export const MARKET_CART_SCOPE = `[data-page-container]:has(${MARKET_NAV_SELECTOR})`;

export function marketNavigation(page: Page): Locator {
  return page.getByRole("navigation", { name: MARKET_NAV_LABEL, exact: true });
}

export async function openMarket(page: Page, route: string) {
  // A market document always mounts its footer, but DeferredFooter may wait
  // until scroll or the 6.5s fallback. Drain the outgoing document before a
  // test-driven hard navigation, not just the requests already in flight.
  if (/^\/market(?:\/|$)/u.test(new URL(page.url()).pathname)) {
    const deadline = Date.now() + MARKET_SETTLE_TIMEOUT_MS;
    await page.locator('footer[data-site-chrome="footer"]').waitFor({ state: "attached", timeout: MARKET_SETTLE_TIMEOUT_MS });
    await waitForMarketSettled(page, Math.max(1, deadline - Date.now()));
  }
  await page.goto(route, { waitUntil: "domcontentloaded" });
  const ready = new URL(page.url()).pathname === "/market/browse"
    ? page.locator(".market-browse-results > li").first()
    : marketNavigation(page);
  await ready.waitFor({ timeout: 120_000 });
  await waitForMarketSettled(page);
}

/** 소재 찾기의 정렬은 "필터"를 펼친 판에 있다. 닫혀 있으면 펴서 고르개를 돌려준다. */
export async function openMarketSort(page: Page): Promise<Locator> {
  const toggle = page.getByRole("button", { name: /^필터/u });
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  const sort = page.getByRole("region", { name: "소재 조건과 찾기 방법", exact: true })
    .getByRole("combobox", { name: "정렬 기준", exact: true });
  await expect(sort).toBeVisible();
  return sort;
}

/** 소재 상세의 담기·보관은 "받기·보관" 한 줄에 접혀 있다. 키보드와 같은 summary로 편다. */
export async function openMarketGet(page: Page) {
  const fold = page.locator("details#market-get");
  if (await fold.getAttribute("open") === null) await fold.locator(":scope > summary").click();
  await expect(fold).toHaveAttribute("open");
}

/** 원본 UI의 렌더링·폰트·실제 터치 영역과 axe 결과를 이미지와 함께 남긴다. */
export async function captureMarket(page: Page, info: TestInfo, label: string, selectors: string[]) {
  await page.evaluate(async () => { await document.fonts.ready; });
  // 카탈로그의 화면 아래 lazy 이미지는 실제 스크롤로 요청한다. src나 loading 속성은 바꾸지 않는다.
  for (let pass = 0; pass < 4; pass += 1) {
    let pending = 0;
    for (const image of await page.locator("img").all()) {
      const needsScroll = await image.evaluate((node: HTMLImageElement) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none"
          && node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          && !node.closest("[hidden]") && !node.complete;
      });
      if (!needsScroll) continue;
      pending += 1;
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete)).toBe(true);
    }
    await waitForMarketSettled(page);
    if (pending === 0) break;
  }
  // 키보드 focus가 남긴 중간 스크롤에서 sticky 헤더가 본문을 덮지 않도록 원점에서 측정한다.
  await page.evaluate(async () => {
    scrollTo({ left: 0, top: 0, behavior: "instant" });
    await new Promise<void>((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { done(); }); }); });
  });
  await page.waitForFunction(() => scrollX === 0 && scrollY === 0);
  await page.waitForFunction(() => [...document.images].filter((image) => {
    const box = image.getBoundingClientRect();
    const style = getComputedStyle(image);
    return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none"
      && image.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !image.closest("[hidden]");
  }).every((image) => image.complete));
  const facts = await page.evaluate(async (scopes) => {
    // 처음 기다린 뒤에 그려진 글자가 다른 글꼴 조각을 새로 부를 수 있어, 읽기 직전에 한 번 더 기다린다.
    await document.fonts.ready;
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none"
        && element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !element.closest("[hidden]");
    };
    const elements = [...new Set(scopes.flatMap((selector) => [...document.querySelectorAll(selector)]))];
    const controlSelector = "button,input,select,textarea,summary,a[href]";
    const controls = [...new Set(elements.flatMap((element) => [
      ...(element.matches(controlSelector) ? [element] : []), ...element.querySelectorAll(controlSelector),
    ]))];
    const measure = (node: Element) => {
      const label = node instanceof HTMLInputElement && node.matches("[type=checkbox],[type=radio],[type=file]")
        ? [...node.labels ?? []].find(visible) : null;
      const target = label ?? node;
      const box = target.getBoundingClientRect();
      return { name: node.getAttribute("aria-label") || target.textContent?.trim().slice(0, 80), width: box.width, height: box.height, visible: visible(target) };
    };
    const targets = controls.map(measure).filter((target) => target.visible);
    const koreanText = [...new Set(elements.flatMap((element) => [element,
      ...element.querySelectorAll("h1,h2,h3,p,button,select,summary,a[href],label,[data-market-helpful-count]"),
    ]))].filter((element) => visible(element) && /[가-힣]/u.test(element.textContent ?? "")).map((element) => ({
      text: element.textContent?.trim().slice(0, 90), wordBreak: getComputedStyle(element).wordBreak,
    }));
    const outsideScopeSmallTargets = [...document.querySelectorAll("main " + controlSelector.split(",").join(",main "))]
      .filter((node) => !controls.includes(node)).map(measure)
      .filter((target) => target.visible && (target.width < 43.5 || target.height < 43.5));
    return {
      theme: document.documentElement.dataset.designTheme,
      viewport: { width: innerWidth, height: innerHeight },
      scroll: { x: scrollX, y: scrollY },
      overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      brokenImages: [...document.images].filter(visible).filter((image) => image.naturalWidth === 0).map((image) => ({ src: image.currentSrc, alt: image.alt })),
      fontsReady: document.fonts.status === "loaded", fontFamily: getComputedStyle(document.body).fontFamily,
      scopes: scopes.map((selector) => ({ selector, count: document.querySelectorAll(selector).length })),
      wordBreak: elements.map((element) => getComputedStyle(element).wordBreak),
      koreanText, outsideScopeSmallTargets,
      targets, smallTargets: targets.filter((target) => target.width < 43.5 || target.height < 43.5),
    };
  }, selectors);
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]);
  for (const selector of selectors) builder = builder.include(selector);
  const accessibility = await builder.analyze();
  // 불투명 본문 뒤 SVG만 다르거나 선택 상자 여백에 화살표만 있는 경우를 따로 증명한다. 원본 axe 미판정은 그대로 보존한다.
  const assessors = new Map<unknown, typeof assessOpaqueTextContrastEvidence | typeof assessSelectArrowContrastEvidence>([
    ["elmPartiallyObscuring", assessOpaqueTextContrastEvidence], ["bgImage", assessSelectArrowContrastEvidence],
  ]);
  const candidates = accessibility.incomplete.filter((rule) => rule.id === "color-contrast").flatMap((rule) => rule.nodes).flatMap((node) => {
    const [selector] = node.target; const messageKey: unknown = node.any[0]?.data?.messageKey;
    const assess = assessors.get(messageKey);
    return assess && node.target.length === 1 && typeof selector === "string" && node.all.length === 0 && node.none.length === 0
      && node.any.every((check) => check.id === "color-contrast" && check.data?.messageKey === messageKey) ? [{ node, selector, messageKey, assess }] : [];
  });
  const contrastProofs: { messageKey: unknown; evidence: Awaited<ReturnType<typeof collectOpaqueTextContrastEvidence>>[number];
    assessment: ReturnType<typeof assessOpaqueTextContrastEvidence> | ReturnType<typeof assessSelectArrowContrastEvidence> }[] = [];
  const contrastProofErrors: string[] = [];
  try {
    const contrastEvidence = await page.evaluate(collectOpaqueTextContrastEvidence, [...new Set(candidates.map((candidate) => candidate.selector))]);
    for (const evidence of contrastEvidence) {
      for (const [messageKey, assess] of new Map(candidates.filter((candidate) => candidate.selector === evidence.selector)
        .map((candidate) => [candidate.messageKey, candidate.assess]))) contrastProofs.push({ messageKey, evidence, assessment: assess(evidence) });
    }
  } catch (error) {
    // 증명 도구 오류도 원본 axe·화면을 남긴 후 실패시킨다.
    contrastProofErrors.push(error instanceof Error ? error.message : String(error));
  }
  const resolvedNodes = new Set(candidates.filter((candidate) => contrastProofs.some((proof) => proof.messageKey === candidate.messageKey
    && proof.evidence.selector === candidate.selector && proof.assessment.passed)).map((candidate) => candidate.node));
  const unresolved = accessibility.incomplete.map((rule) => ({ ...rule, nodes: rule.nodes.filter((node) => !resolvedNodes.has(node)) }))
    .filter((rule) => rule.nodes.length > 0);
  const screenshot = info.outputPath(label + ".png");
  await page.screenshot({ path: screenshot, fullPage: true });
  await info.attach(label, { path: screenshot, contentType: "image/png" });
  await info.attach(label + "-facts", { contentType: "application/json", body: Buffer.from(JSON.stringify({ ...facts,
    violations: accessibility.violations, axeIncomplete: accessibility.incomplete, contrastProofs, contrastProofErrors, unresolved,
  }, null, 2)) });
  expect(facts.theme).toBe(info.project.metadata.theme);
  expect(facts.scroll).toEqual({ x: 0, y: 0 });
  expect(facts.overflow).toBe(0);
  expect(facts.brokenImages).toEqual([]);
  expect(facts.fontsReady).toBe(true);
  expect(facts.scopes.every((scope) => scope.count > 0)).toBe(true);
  expect(facts.targets.length).toBeGreaterThan(0);
  expect(facts.wordBreak.every((value) => value === "keep-all")).toBe(true);
  expect(facts.koreanText.length).toBeGreaterThan(0);
  expect(facts.koreanText.filter((entry) => entry.wordBreak !== "keep-all")).toEqual([]);
  expect(facts.smallTargets).toEqual([]);
  expect(contrastProofErrors, "독립 대비 증명 도구 오류").toEqual([]);
  expect(accessibility.violations).toEqual([]);
  expect(unresolved, "독립 대비 증명으로 해결하지 못한 axe 미판정").toEqual([]);
}

/** 증명이 실패할 수도 있는지 확인한다. 같은 상자의 글자만 가리면, 클릭을 통과시키는 장식이라도 거절해야 한다. */
export async function expectCoveredSelectRefused(page: Page, selector: string): Promise<void> {
  for (const pointerEvents of ["auto", "none"]) {
    const cover = await page.locator(selector).evaluateHandle((select, events) => {
      const box = select.getBoundingClientRect(); const node = document.createElement("i");
      node.style.cssText = `position:fixed;z-index:9999;left:${box.left + 8}px;top:${box.top + 8}px;width:24px;height:${box.height - 16}px;`
        + `background:black;pointer-events:${events}`;
      return document.body.appendChild(node);
    }, pointerEvents);
    const [evidence] = await page.evaluate(collectOpaqueTextContrastEvidence, [selector]);
    await cover.evaluate((node) => node.remove());
    expect(evidence?.select?.above, `글자를 덮은 요소(pointer-events: ${pointerEvents})`).toEqual(["i"]);
    expect(assessSelectArrowContrastEvidence(evidence).passed).toBe(false);
  }
}
