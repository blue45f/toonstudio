import { ALICE, BOB, CART_KEY, cartRow, cartRows, expect, marketNavigation, openMarket, openMarketGet, openMarketSort, seedCarts, storedCart, test, waitForMarketSettled } from "./fixtures/market-cart-browser";

test("실제 상세 담기와 내비 수량·제거·새로고침이 연결된다", async ({ page, market }) => {
  const record = market.records.oldRelease;
  await openMarket(page, `/market/resource/${record.id}`);
  await openMarketGet(page);
  const detailHead = page.getByTestId("market-detail-quick-actions");
  const detailArticle = page.getByRole("article", { name: record.name, exact: true });
  await detailHead.getByRole("button", { name: `${record.name} 장바구니 담기`, exact: true }).click();
  const cartLink = marketNavigation(page).getByRole("link", { name: "장바구니 1", exact: true });
  await expect(cartLink).toBeVisible();
  await expect(cartLink).toHaveAttribute("href", "/market/cart");
  await expect(cartLink).toContainText("1");
  await expect(detailHead.getByRole("link", { name: `${record.name} 담김 · 장바구니 보기`, exact: true })).toBeVisible();
  await detailArticle.getByRole("link", { name: `${record.name} 담김 · 장바구니 보기`, exact: true }).click();
  await expect(page).toHaveURL(/\/market\/cart$/u);
  await expect(page.getByRole("button", { name: "로그인하고 진행", exact: true })).toHaveCount(1);
  expect(await storedCart(page, "guest")).toEqual([record.id]);
  await waitForMarketSettled(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(cartRow(page, record.name)).toBeVisible();
  await cartRow(page, record.name).getByRole("button", { name: /장바구니에서 제거$/u }).click();
  await expect(page.getByRole("heading", { name: "담아 둔 소재가 없어요" })).toBeVisible();
  await waitForMarketSettled(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "담아 둔 소재가 없어요" })).toBeVisible();
  expect(await storedCart(page, "guest")).toEqual([]);
});

test("게스트·두 계정의 장바구니가 전환 즉시 분리되고 자동 합쳐지지 않는다", async ({ context, page, market }) => {
  const [guest, alice, bob] = market.records.items;
  if (!guest || !alice || !bob) throw new Error("세 계정의 소재가 필요합니다.");
  await seedCarts(context, { guest: [guest.id], [`account:${ALICE}`]: [alice.id], [`account:${BOB}`]: [bob.id] });
  await openMarket(page, "/market/cart");
  await expect(page.getByRole("button", { name: "로그인하고 진행", exact: true })).toHaveCount(1);
  for (const [id, record] of [[ALICE, alice], [BOB, bob], [null, guest]] as const) {
    await market.switchUser(page, id);
    await expect(cartRows(page)).toHaveCount(1);
    await expect(cartRow(page, record.name)).toBeVisible();
    await waitForMarketSettled(page);
    expect(await storedCart(page, "guest")).toEqual([guest.id]);
    expect(await storedCart(page, `account:${ALICE}`)).toEqual([alice.id]);
    expect(await storedCart(page, `account:${BOB}`)).toEqual([bob.id]);
  }
});

test("이전 계정의 늦은 견적은 현재 계정의 행과 진행 버튼을 덮어쓰지 않는다", async ({ context, page, market }) => {
  const alice = market.records.items[1];
  const bob = market.records.items[2];
  if (!alice || !bob) throw new Error("두 계정의 소재가 필요합니다.");
  await seedCarts(context, { [`account:${ALICE}`]: [alice.id], [`account:${BOB}`]: [bob.id] });
  await market.signIn(ALICE);
  const pending = market.api.holdQuote(alice.id);
  const quotePath = `/api/commerce/market/${alice.id}/quote`;
  let complete: () => void = () => { throw new Error("견적 완료 관찰기가 준비되지 않았습니다."); };
  const settled = new Promise<void>((resolve) => { complete = resolve; });
  const observe = (request: import("@playwright/test").Request) => {
    if (new URL(request.url()).pathname === quotePath) complete();
  };
  context.on("requestfinished", observe);
  context.on("requestfailed", observe);
  try {
    await page.goto("/market/cart", { waitUntil: "domcontentloaded" });
    await pending.started;
    await market.switchUser(page, BOB);
    await expect(cartRow(page, bob.name).getByRole("link", { name: "이 소재 결제하기", exact: true })).toHaveAttribute("href", `/market/checkout/${bob.id}`);
    await pending.release();
    await settled;
    await waitForMarketSettled(page);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(cartRows(page)).toHaveCount(1);
    await expect(cartRow(page, alice.name)).toHaveCount(0);
    await expect(cartRow(page, bob.name)).toContainText("12,900");
    expect(await storedCart(page, `account:${ALICE}`)).toEqual([alice.id]);
    expect(await storedCart(page, `account:${BOB}`)).toEqual([bob.id]);
  } finally {
    await pending.release();
    context.off("requestfinished", observe);
    context.off("requestfailed", observe);
  }
});

test("담은 릴리스의 현재 공개 head와 최신 견적만 개별 결제로 연결한다", async ({ context, page, market }) => {
  const { oldRelease, currentHead } = market.records;
  await seedCarts(context, { [`account:${ALICE}`]: [oldRelease.id] });
  await market.signIn(ALICE);
  market.api.setHead(oldRelease.id, currentHead.id);
  market.api.setQuote(currentHead.id, { amount: 7_900, checkoutRequired: true });
  await openMarket(page, "/market/cart");
  const row = cartRow(page, oldRelease.name);
  await expect(row).toContainText("현재 공개 버전 v2.0.0");
  await expect(row).toContainText("7,900");
  await expect(row.getByRole("link", { name: "이 소재 결제하기", exact: true })).toHaveAttribute("href", `/market/checkout/${currentHead.id}`);
  expect(await storedCart(page, `account:${ALICE}`)).toEqual([oldRelease.id]);
  const quotePaths = market.api.requests.filter((request) => request.pathname.endsWith("/quote")).map((request) => request.pathname);
  expect(quotePaths).toContain(`/api/commerce/market/${currentHead.id}/quote`);
  expect(quotePaths).not.toContain(`/api/commerce/market/${oldRelease.id}/quote`);
});

for (const [name, patch] of [
  ["음수 금액", { amount: -1 }],
  ["다른 통화", { currency: "USD" }],
  ["다른 상품", { productId: "unrelated/product" }],
  ["다른 릴리스", { resourceId: "6ca47000-0000-4000-8000-000000000025" }],
  ["잘못된 결제 필요 여부", { checkoutRequired: false }],
] as const) {
  test(`손상된 견적(${name})을 차단하고 항목을 보존한 채 재시도한다`, async ({ context, page, market }) => {
    const record = market.records.items[1];
    if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
    await seedCarts(context, { [`account:${ALICE}`]: [record.id] });
    await market.signIn(ALICE);
    market.api.setQuote(record.id, patch);
    await openMarket(page, "/market/cart");
    const row = cartRow(page, record.name);
    await expect(row.getByRole("alert")).toContainText("현재 가격과 이용 가능 여부를 확인하지 못했어요");
    await expect(row.getByRole("link", { name: "이 소재 결제하기", exact: true })).toHaveCount(0);
    await expect(row.getByRole("button", { name: /Studio 열기/u })).toHaveCount(0);
    expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
    market.api.setQuote(record.id, {});
    await row.getByRole("button", { name: "다시 확인", exact: true }).click();
    await expect(row.getByRole("link", { name: "이 소재 결제하기", exact: true })).toHaveAttribute("href", `/market/checkout/${record.id}`);
    expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
  });
}

for (const status of [404, 503]) {
  test(`상세 HTTP ${status}에서도 담은 ID를 보존하고 복구 후 진행한다`, async ({ context, page, market }) => {
    const record = market.records.oldRelease;
    await seedCarts(context, { guest: [record.id] });
    market.api.setDetailStatus(record.id, status);
    await openMarket(page, "/market/cart");
    await expect(cartRows(page).getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: "로그인하고 진행", exact: true })).toHaveCount(0);
    expect(await storedCart(page, "guest")).toEqual([record.id]);
    market.api.setDetailStatus(record.id, 200);
    await page.getByRole("button", { name: "다시 확인", exact: true }).click();
    await expect(page.getByRole("button", { name: "로그인하고 진행", exact: true })).toHaveCount(1);
    expect(await storedCart(page, "guest")).toEqual([record.id]);
  });
}

test("장바구니는 12개씩 조회하고 계정 복귀 시 조회 범위를 초기화한다", async ({ context, page, market }) => {
  const ids = market.records.items.map((record) => record.id);
  await seedCarts(context, { [`account:${ALICE}`]: ids, [`account:${BOB}`]: [] });
  await market.signIn(ALICE);
  await openMarket(page, "/market/cart");
  const quoted = () => new Set(market.api.requests.filter((request) => request.pathname.endsWith("/quote")).map((request) => request.pathname)).size;
  await expect(cartRows(page)).toHaveCount(12);
  await expect.poll(quoted).toBe(12);
  await page.getByRole("button", { name: "더 보기 (12/25)", exact: true }).click();
  await expect(cartRows(page)).toHaveCount(24);
  await expect.poll(quoted).toBe(24);
  await page.getByRole("button", { name: "더 보기 (24/25)", exact: true }).click();
  await expect(cartRows(page)).toHaveCount(25);
  await expect.poll(quoted).toBe(25);
  await waitForMarketSettled(page);
  await market.switchUser(page, BOB);
  await expect(page.getByRole("heading", { name: "담아 둔 소재가 없어요" })).toBeVisible();
  await market.switchUser(page, ALICE);
  await expect(cartRows(page)).toHaveCount(12);
  await expect(page.getByRole("button", { name: "더 보기 (12/25)", exact: true })).toBeVisible();
  await expect(cartRows(page).getByRole("status").filter({ hasText: "현재 공개 버전과 가격을 확인하는 중" })).toHaveCount(0);
  expect(await storedCart(page, `account:${ALICE}`)).toEqual(ids);
});

test("두 실제 탭의 storage 이벤트로 담기와 제거가 동기화된다", async ({ context, page, market }) => {
  const first = market.records.oldRelease;
  const second = market.records.items[1];
  if (!second) throw new Error("두 번째 소재가 필요합니다.");
  await seedCarts(context, { guest: [first.id] });
  await openMarket(page, "/market/cart");
  await expect(page.getByRole("button", { name: "로그인하고 진행", exact: true })).toHaveCount(1);
  const other = await context.newPage();
  await openMarket(other, `/market/resource/${second.id}`);
  await openMarketGet(other);
  const detailArticle = other.getByRole("article", { name: second.name, exact: true });
  const detailHead = other.getByTestId("market-detail-quick-actions");
  await detailArticle.getByRole("button", { name: `${second.name} 장바구니 담기`, exact: true }).click();
  await expect(cartRows(page)).toHaveCount(2);
  await expect(detailArticle.getByRole("link", { name: `${second.name} 담김 · 장바구니 보기`, exact: true })).toBeVisible();
  await detailHead.getByRole("link", { name: `${second.name} 담김 · 장바구니 보기`, exact: true }).click();
  await expect(other.getByRole("button", { name: "로그인하고 진행", exact: true })).toHaveCount(2);
  await cartRow(page, first.name).getByRole("button", { name: /장바구니에서 제거$/u }).click();
  await expect(cartRows(other)).toHaveCount(1);
  await expect(cartRow(other, second.name)).toBeVisible();
  expect(await storedCart(other, "guest")).toEqual([second.id]);
  await waitForMarketSettled(other);
});

test("브라우저 저장 실패를 성공으로 표시하지 않고 기존 항목을 보존한다", async ({ context, page, market }) => {
  const record = market.records.oldRelease;
  await seedCarts(context, { guest: [record.id] });
  await openMarket(page, "/market/cart");
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("검증용 저장 공간 부족", "QuotaExceededError");
      return Reflect.apply(original, this, [name, value]);
    };
  }, CART_KEY + "guest");
  await cartRow(page, record.name).getByRole("button", { name: /장바구니에서 제거$/u }).click();
  await expect(page.getByRole("alert")).toContainText("장바구니를 저장하지 못했어요");
  await expect(cartRows(page)).toHaveCount(1);
  expect(await storedCart(page, "guest")).toEqual([record.id]);
  await waitForMarketSettled(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await cartRow(page, record.name).getByRole("button", { name: /장바구니에서 제거$/u }).click();
  await expect(page.getByRole("heading", { name: "담아 둔 소재가 없어요" })).toBeVisible();
  expect(await storedCart(page, "guest")).toEqual([]);
});

test("도움 반응 정렬은 URL·API·카드 순서에 반영되고 이전 커서를 버린다", async ({ page, market }) => {
  await openMarket(page, "/market/browse?kind=palette&displaySort=nameAsc");
  const cards = page.locator(".market-browse-results > li");
  await expect(cards).toHaveCount(12);
  await page.locator('[data-infinite-scroll-sentinel="active"]').scrollIntoViewIfNeeded();
  await expect.poll(() => market.api.requests.some((request) => request.pathname === "/api/creator/marketplace/resources" && new URL(request.url).searchParams.has("cursor"))).toBe(true);
  await (await openMarketSort(page)).selectOption("helpfulCount");
  await expect.poll(() => new URL(page.url()).searchParams.get("sort")).toBe("helpfulCount");
  expect(new URL(page.url()).searchParams.has("displaySort")).toBe(false);
  const sortedRequests = () => market.api.requests.filter((request) => request.pathname === "/api/creator/marketplace/resources"
    && new URL(request.url).searchParams.get("sort") === "helpfulCount");
  await expect.poll(() => sortedRequests().length).toBeGreaterThan(0);
  const firstSorted = sortedRequests()[0];
  if (!firstSorted) throw new Error("도움 반응 정렬 요청이 없습니다.");
  expect(new URL(firstSorted.url).searchParams.has("cursor")).toBe(false);
  await expect(cards.first()).toContainText("인기 색감 팔레트");
  await expect(cards.nth(1)).toContainText("도움 반응 팔레트");
  await expect(cards.first().locator("[data-market-helpful-count]")).toHaveAttribute("data-market-helpful-count", "345");
});
