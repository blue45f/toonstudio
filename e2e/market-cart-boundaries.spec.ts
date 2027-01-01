import {
  ALICE, BOB, CART_KEY, cartRow, cartRows, expect, marketNavigation, openMarket, openMarketGet, seedCarts, storedCart, test, waitForMarketSettled,
} from "./fixtures/market-cart-browser";

import type { MarketCartFixtureRequest } from "./fixtures/market-cart-api";
import type { Request as BrowserRequest } from "@playwright/test";

function assertReadOnly(requests: readonly MarketCartFixtureRequest[]) {
  expect(requests.filter((request) => request.method !== "GET")).toEqual([]);
  expect(requests.filter((request) => /\/(?:orders|confirm|acquire)(?:\/|$)/u.test(request.pathname))).toEqual([]);
}

for (const scenario of [
  { title: "장바구니에서 견적 화면으로 이동할 때 변경된 유료 가격을 다시 조회한다",
    patch: { amount: 7_900, checkoutRequired: true }, paid: true },
  { title: "장바구니에서 견적 화면으로 이동할 때 무료 전환을 다시 조회한다",
    patch: { amount: 0, operationMode: "free", checkoutRequired: false }, paid: false },
  { title: "장바구니에서 견적 화면으로 이동할 때 계정의 기존 이용 권한을 다시 조회한다",
    patch: { amount: 4_900, alreadyEntitled: true, checkoutRequired: false }, paid: false },
] as const) {
  test(scenario.title, async ({ context, page, market }) => {
    const record = market.records.items[1];
    if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
    await seedCarts(context, { [`account:${ALICE}`]: [record.id] });
    await market.signIn(ALICE);
    await openMarket(page, "/market/cart");
    const row = cartRow(page, record.name);
    await expect(row).toContainText("4,900");
    const previousCount = market.api.requests.length;
    market.api.setQuote(record.id, scenario.patch);
    await row.getByRole("link", { name: "이 소재 결제하기", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/market/checkout/${record.id}$`, "u"));
    // 받기 화면의 제목은 소재 이름이다. 결제 화면임은 문서 제목이 알린다.
    await expect(page.getByRole("heading", { level: 1, name: record.name, exact: true })).toBeVisible();
    await expect(page).toHaveTitle(/^마켓 결제/u);
    if (scenario.paid) {
      await expect(page.getByRole("button", { name: /7,900 결제 준비$/u })).toBeDisabled();
      await expect(page.getByRole("checkbox")).not.toBeChecked();
      await expect(page.getByText("₩4,900", { exact: true })).toHaveCount(0);
    } else {
      await expect(page.getByRole("button", { name: "무료로 내 소재에 추가", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /결제 준비$/u })).toHaveCount(0);
      await expect(page.getByRole("checkbox")).toHaveCount(0);
    }
    expect(market.api.requests.slice(previousCount).some((request) =>
      request.pathname === `/api/commerce/market/${record.id}/quote` && request.userId === ALICE)).toBe(true);
    expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
    assertReadOnly(market.api.requests);
  });
}

test("같은 상품의 견적 화면에서 계정을 바꾸면 가격과 구매 동의를 즉시 초기화한다", async ({ context, page, market }) => {
  const record = market.records.items[1];
  if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
  await seedCarts(context, { [`account:${ALICE}`]: [record.id], [`account:${BOB}`]: [] });
  await market.signIn(ALICE);
  await openMarket(page, "/market/cart");
  await cartRow(page, record.name).getByRole("link", { name: "이 소재 결제하기", exact: true }).click();
  await expect(page.getByRole("button", { name: /4,900 결제 준비$/u })).toBeDisabled();
  await expect(page.getByText(/내 스튜디오 크레딧 120 C/u)).toBeVisible();
  await page.getByRole("checkbox").check();
  await waitForMarketSettled(page);
  market.api.setQuote(record.id, { amount: 8_900 });
  const pending = market.api.holdQuote(record.id);
  try {
    await market.switchUser(page, BOB);
    await expect.poll(() => market.api.requests.filter((request) => request.held
      && request.userId === BOB && request.pathname === `/api/commerce/market/${record.id}/quote`).length,
    { message: "새 계정의 견적 요청이 시작돼야 합니다.", timeout: 10_000 }).toBe(1);
    await expect(page.getByText("결제 정보를 확인하는 중…", { exact: true })).toBeVisible();
    await expect(page.getByText("₩4,900", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /결제 준비$/u })).toHaveCount(0);
    await pending.release();
    await expect(page.getByRole("button", { name: /8,900 결제 준비$/u })).toBeDisabled();
    await expect(page.getByText(/내 스튜디오 크레딧 240 C/u)).toBeVisible();
    await expect(page.getByText(/내 스튜디오 크레딧 120 C/u)).toHaveCount(0);
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    expect(market.api.requests.some((request) => request.pathname.endsWith(`/${record.id}/quote`) && request.userId === BOB)).toBe(true);
    expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
    expect(await storedCart(page, `account:${BOB}`)).toEqual([]);
    assertReadOnly(market.api.requests);
  } finally {
    await pending.release();
  }
});

test("같은 상품에서 이전 계정의 지연 견적은 새 계정의 견적을 덮어쓰지 않는다", async ({ context, page, market }) => {
  const record = market.records.items[1];
  if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
  await seedCarts(context, { [`account:${ALICE}`]: [record.id] });
  await market.signIn(ALICE);
  const prerequisitePaths = [
    `/api/creator/marketplace/resources/${record.id}`, "/api/creator/marketplace/library",
  ];
  const completedGets = new Set<BrowserRequest>();
  const observePrerequisite = (request: BrowserRequest) => {
    if (request.method() === "GET" && prerequisitePaths.includes(new URL(request.url()).pathname)) {
      completedGets.add(request);
    }
  };
  // 링크의 선행 조회가 클릭 전에 끝나도 실제 완료된 응답을 잃지 않는다.
  context.on("requestfinished", observePrerequisite);
  await openMarket(page, "/market/cart");
  market.api.setQuote(record.id, { amount: 1_900 });
  const pending = market.api.holdQuote(record.id);
  const quotePath = `/api/commerce/market/${record.id}/quote`;
  let heldRequest: BrowserRequest | null = null;
  let requestSettled = false;
  const observeRequest = (request: BrowserRequest) => {
    if (heldRequest === null && new URL(request.url()).pathname === quotePath) heldRequest = request;
  };
  const observeSettlement = (request: BrowserRequest) => {
    if (request === heldRequest) requestSettled = true;
  };
  context.on("request", observeRequest);
  context.on("requestfinished", observeSettlement);
  context.on("requestfailed", observeSettlement);
  try {
    // 견적만 보류한다. 계정 전환으로 함께 시작된 상품 상세·보유 목록 조회까지 취소하지 않는다.
    await Promise.all([
      expect.poll(async () => {
        const completedPaths = new Set<string>();
        for (const request of completedGets) {
          const response = await request.response();
          const path = new URL(request.url()).pathname;
          const fixtureId = response?.headers()["x-market-browser-fixture"];
          if (response?.status() === 200 && market.api.requests.some((entry) =>
            entry.requestId === fixtureId && entry.userId === ALICE && entry.pathname === path
            && entry.method === "GET" && entry.status === 200)) {
            completedPaths.add(path);
          }
        }
        return prerequisitePaths.every((path) => completedPaths.has(path));
      }, { message: "이전 계정의 상세·보유 목록 조회가 실제 완료돼야 합니다.", timeout: 10_000 }).toBe(true),
      cartRow(page, record.name).getByRole("link", { name: "이 소재 결제하기", exact: true }).click(),
    ]);
    await expect.poll(() => market.api.requests.filter((request) => request.held
      && request.userId === ALICE && request.pathname === quotePath).length,
    { message: "이전 계정의 지연 견적 요청이 시작돼야 합니다.", timeout: 10_000 }).toBe(1);
    expect(heldRequest).not.toBeNull();
    expect(requestSettled).toBe(false);
    // 짧은 남은 대기 예산은 이미 진행 중인 요청을 오래된 요청으로 만들지 않는다.
    const observedAt = Date.now();
    await expect.poll(() => Date.now() - observedAt).toBeGreaterThan(250);
    await expect(waitForMarketSettled(page, 100)).rejects.toThrow(/while waiting on the predicate/u);
    expect(requestSettled).toBe(false);
    market.api.setQuote(record.id, { amount: 8_900 });
    await market.switchUser(page, BOB);
    await expect(page.getByRole("button", { name: /8,900 결제 준비$/u })).toBeDisabled();
    await pending.release();
    await expect.poll(() => requestSettled,
      { message: "정확한 이전 계정의 요청이 완료되거나 취소돼야 합니다.", timeout: 10_000 }).toBe(true);
    await waitForMarketSettled(page);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.getByText("₩1,900", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /8,900 결제 준비$/u })).toBeDisabled();
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    expect(market.api.requests.some((request) => request.pathname.endsWith(`/${record.id}/quote`) && request.userId === BOB)).toBe(true);
    assertReadOnly(market.api.requests);
  } finally {
    context.off("requestfinished", observePrerequisite);
    context.off("request", observeRequest);
    context.off("requestfinished", observeSettlement);
    context.off("requestfailed", observeSettlement);
    await pending.release();
  }
});

test("모바일 결제 화면에서 다른 상품의 견적을 차단하고 키보드로 새 가격을 다시 조회한다", async ({ context, page, market }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const record = market.records.items[1];
  if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
  await seedCarts(context, { [`account:${ALICE}`]: [record.id] });
  await market.signIn(ALICE);
  await openMarket(page, "/market/cart");
  const row = cartRow(page, record.name);
  await expect(row).toContainText("4,900");
  market.api.setQuote(record.id, { productId: "another/package", amount: 0, checkoutRequired: false });
  await row.getByRole("link", { name: "이 소재 결제하기", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/market/checkout/${record.id}$`, "u"));
  const retry = page.getByRole("alert").getByRole("button", { name: "다시 시도", exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /결제 준비|내 소재에 추가/u })).toHaveCount(0);
  // 견적·증빙 CSV는 ⋯ 메뉴에 있다. 견적이 맞지 않는 동안에는 메뉴를 열어도 나오지 않아야 한다.
  const more = page.locator("main .more-menu__trigger");
  const menuItems = page.locator(".more-menu__item");
  const exportQuote = menuItems.filter({ hasText: /^견적·증빙 CSV$/u });
  await more.click();
  await expect(menuItems.filter({ hasText: /^장바구니$/u })).toBeVisible();
  await expect(exportQuote).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menuItems).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await retry.focus();
  await expect(retry).toBeFocused();
  const bounds = await retry.boundingBox();
  expect(bounds?.height).toBeGreaterThanOrEqual(44);
  expect(bounds?.width).toBeGreaterThanOrEqual(44);
  market.api.setQuote(record.id, { amount: 7_900 });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /7,900 결제 준비$/u })).toBeDisabled();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await more.click();
  await expect(exportQuote).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
  assertReadOnly(market.api.requests);
});

test("견적 HTTP 503 뒤 재시도하면 변경된 가격을 새로 읽고 거래를 시작하지 않는다", async ({ context, page, market }) => {
  const record = market.records.items[1];
  if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
  await seedCarts(context, { [`account:${ALICE}`]: [record.id] });
  await market.signIn(ALICE);
  await openMarket(page, "/market/cart");
  // 장바구니가 가격을 한 번 읽은 뒤에 장애를 넣는다. 먼저 넣으면 첫 조회가 실패해 결제 링크가 나오지 않는다.
  const checkout = cartRow(page, record.name).getByRole("link", { name: "이 소재 결제하기", exact: true });
  await expect(checkout).toBeVisible();
  market.api.setQuoteStatus(record.id, 503);
  await checkout.click();
  const retry = page.getByRole("alert").getByRole("button", { name: "다시 시도", exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /결제 준비$/u })).toHaveCount(0);
  expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
  market.api.setQuoteStatus(record.id, 200);
  market.api.setQuote(record.id, { amount: 9_900 });
  await retry.click();
  await expect(page.getByRole("button", { name: /9,900 결제 준비$/u })).toBeDisabled();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  expect(market.api.expectedFailures.some((request) => request.injectedFailure === "quote-status"
    && request.status === 503 && request.responseObserved)).toBe(true);
  expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
  assertReadOnly(market.api.requests);
});

test("저장소 읽기 거절 중에는 원본 ID를 지키고 권한 복구 후 다시 읽는다", async ({ context, page, market }) => {
  const first = market.records.oldRelease;
  const second = market.records.items[1];
  if (!second) throw new Error("두 번째 소재가 필요합니다.");
  await seedCarts(context, { guest: [first.id] });
  await openMarket(page, "/market/cart");
  await expect(cartRow(page, first.name)).toBeVisible();
  await page.evaluate((key) => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      if (this === localStorage && name === key) throw new DOMException("검증용 읽기 거절", "SecurityError");
      return Reflect.apply(original, this, [name]);
    };
    window.addEventListener("market-browser-restore-cart-read", () => {
      Storage.prototype.getItem = original;
      window.dispatchEvent(new StorageEvent("storage", { key }));
    }, { once: true });
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }, CART_KEY + "guest");
  await expect(page.getByRole("alert")).toContainText("장바구니를 저장하지 못했어요");
  await expect(cartRows(page)).toHaveCount(0);
  // SPA 링크 이동은 같은 Storage prototype을 유지한다. 실패한 담기가 원본을 덮어쓰면 안 된다.
  await page.getByRole("link", { name: "소재 찾기", exact: true }).click();
  await page.locator(".market-browse-results > li").filter({ hasText: second.name })
    .getByRole("link", { name: `${second.name} 상세 보기`, exact: true }).first().click();
  await openMarketGet(page);
  await page.getByRole("article", { name: second.name, exact: true })
    .getByRole("button", { name: `${second.name} 장바구니 담기`, exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "장바구니를 저장하지 못했어요" })).toHaveCount(1);
  await expect(page.getByRole("article", { name: second.name, exact: true }).getByText("장바구니를 저장하지 못했어요", { exact: false })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("market-browser-restore-cart-read")));
  expect(await storedCart(page, "guest")).toEqual([first.id]);
  await marketNavigation(page).getByRole("link", { name: "장바구니 1", exact: true }).click();
  await expect(cartRow(page, first.name)).toBeVisible();
  await expect(cartRows(page)).toHaveCount(1);
  await waitForMarketSettled(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(cartRow(page, first.name)).toBeVisible();
  expect(await storedCart(page, "guest")).toEqual([first.id]);
  assertReadOnly(market.api.requests);
});

test("잘못된 저장 항목은 화면에서 격리하고 다음 담기에는 ID만 저장한다", async ({ context, page, market }) => {
  const first = market.records.oldRelease;
  const second = market.records.items[1];
  if (!second) throw new Error("두 번째 소재가 필요합니다.");
  await seedCarts(context, { guest: [first.id] });
  await openMarket(page, "/market/cart");
  const raw = JSON.stringify([first.id.toUpperCase(), first.id, "잘못된 ID", null, 7, { id: second.id, amount: 1, alreadyEntitled: true }]);
  await page.evaluate(({ key, raw }) => {
    localStorage.setItem(key, raw);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }, { key: CART_KEY + "guest", raw });
  await expect(cartRows(page)).toHaveCount(1);
  await expect(cartRow(page, first.name)).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), CART_KEY + "guest")).toBe(raw);
  await openMarket(page, `/market/resource/${second.id}`);
  await openMarketGet(page);
  await page.getByRole("article", { name: second.name, exact: true })
    .getByRole("button", { name: `${second.name} 장바구니 담기`, exact: true }).click();
  expect(await storedCart(page, "guest")).toEqual([first.id, second.id]);
  await openMarket(page, "/market/cart");
  await expect(cartRows(page)).toHaveCount(2);
  await expect(cartRow(page, second.name)).toContainText("4,900");
  expect(await storedCart(page, "guest")).toEqual([first.id, second.id]);
  assertReadOnly(market.api.requests);
});
