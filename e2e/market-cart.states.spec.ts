import {
  ALICE, captureMarket, cartRow, cartRows, expect, openMarket, seedCarts, storedCart, test,
} from "./fixtures/market-cart-browser";

test("장바구니 오류·재시도·결제 중지·빈 상태의 접근성을 확인한다", async ({ context, page, market }, info) => {
  const record = market.records.items[1];
  if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
  await seedCarts(context, { [`account:${ALICE}`]: [record.id] });
  await market.signIn(ALICE);
  market.api.setQuoteStatus(record.id, 503);
  await openMarket(page, "/market/cart");
  const row = cartRow(page, record.name);
  const retry = row.getByRole("button", { name: "다시 확인", exact: true });
  const scope = ['[data-page-container]:has(> nav[aria-label="마켓 주요 내비게이션"])'];
  await expect(row.getByRole("alert")).toContainText("현재 가격과 이용 가능 여부를 확인하지 못했어요");
  await expect(row.getByRole("link", { name: "이 소재 결제하기", exact: true })).toHaveCount(0);
  expect(await storedCart(page, `account:${ALICE}`)).toEqual([record.id]);
  await captureMarket(page, info, "cart-quote-error", scope);

  market.api.setQuoteStatus(record.id, 200);
  market.api.setQuote(record.id, { checkoutEnabled: false });
  const pending = market.api.holdQuote(record.id);
  try {
    await row.getByRole("button", { name: /장바구니에서 제거$/u }).focus();
    await page.keyboard.press("Tab");
    await expect(retry).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => market.api.requests.filter((request) => request.held
      && request.userId === ALICE && request.pathname === `/api/commerce/market/${record.id}/quote`).length,
    { message: "재시도한 견적 요청이 시작돼야 합니다.", timeout: 10_000 }).toBe(1);
    await expect(row.getByRole("status")).toContainText("현재 공개 버전과 가격을 확인하는 중");
    await expect(retry).toHaveCount(0);
    await expect(row.getByRole("link", { name: "이 소재 결제하기", exact: true })).toHaveCount(0);
    await pending.release();
    await expect(row.getByRole("status")).toContainText("현재 이 소재의 결제를 진행할 수 없어요");
    await expect(row.getByRole("link", { name: "이 소재 결제하기", exact: true })).toHaveCount(0);
    await captureMarket(page, info, "cart-checkout-disabled", scope);
  } finally {
    await pending.release();
  }

  await row.getByRole("button", { name: /장바구니에서 제거$/u }).click();
  await expect(cartRows(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "담아 둔 소재가 없어요", exact: true })).toBeVisible();
  expect(await storedCart(page, `account:${ALICE}`)).toEqual([]);
  await captureMarket(page, info, "cart-empty", scope);
  expect(market.api.requests.filter((request) => request.method !== "GET")).toEqual([]);
});
