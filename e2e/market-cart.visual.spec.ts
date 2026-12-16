import { captureMarket, cartRow, expect, openMarket, seedCarts, test, waitForMarketSettled } from "./fixtures/market-cart-browser";

test("원본 마켓의 장바구니·정렬·상세 화면과 키보드 동작을 확인한다", async ({ context, page, market }, info) => {
  const first = market.records.oldRelease;
  const ids = market.records.items.slice(0, 3).map((record) => record.id);
  await seedCarts(context, { guest: ids });
  await openMarket(page, "/market/cart");
  await expect(page.getByRole("button", { name: "로그인하고 진행", exact: true })).toHaveCount(3);
  const row = cartRow(page, first.name);
  await row.getByRole("button", { name: /장바구니에서 제거$/u }).focus();
  await page.keyboard.press("Tab");
  await expect(row.getByRole("button", { name: "로그인하고 진행", exact: true })).toBeFocused();
  await captureMarket(page, info, "cart", ['[data-page-container]:has(> nav[aria-label="마켓 주요 내비게이션"])']);

  await page.getByRole("navigation", { name: "마켓 주요 내비게이션" }).getByRole("link", { name: "찾아보기", exact: true }).click();
  await page.getByRole("combobox", { name: "정렬 기준", exact: true }).selectOption("helpfulCount");
  const cards = page.locator(".market-browse-results > li");
  await expect(cards.first()).toContainText("인기 색감 팔레트");
  await waitForMarketSettled(page);
  await captureMarket(page, info, "helpful-catalog", [
    'select[aria-label="정렬 기준"]',
    "[data-market-helpful-count]",
  ]);

  await cards.first().getByRole("link", { name: "인기 색감 팔레트 상세 보기", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "인기 색감 팔레트", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "인기 색감 팔레트 담김 · 장바구니 보기", exact: true })).toBeVisible();
  await waitForMarketSettled(page);
  await captureMarket(page, info, "resource-detail", [
    'nav[aria-label="마켓 주요 내비게이션"]',
    'a[aria-label$="담김 · 장바구니 보기"],button[aria-label$="장바구니 담기"]',
  ]);
});
