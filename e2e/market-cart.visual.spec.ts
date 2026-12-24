import {
  MARKET_CART_SCOPE, MARKET_NAV_SELECTOR, captureMarket, cartRow, expect, expectCoveredSelectRefused, marketNavigation, openMarket,
  openMarketGet, openMarketSort, seedCarts, test, waitForMarketSettled,
} from "./fixtures/market-cart-browser";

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
  await captureMarket(page, info, "cart", [MARKET_CART_SCOPE]);

  const mobile = info.project.name.startsWith("mobile-");
  const menuName = { name: `장바구니 ${ids.length}, 마켓`, exact: true };
  const trigger = marketNavigation(page).getByRole("button", menuName);
  await expect(trigger).toHaveAttribute("aria-haspopup", mobile ? "dialog" : "menu");
  if (mobile) await trigger.tap();
  else await trigger.press("Enter");
  // 폰의 아래 시트는 제목("마켓")이 이름이고, 넓은 화면의 목록은 연 단추의 이름을 그대로 쓴다.
  const menu = mobile ? page.getByRole("dialog", { name: "마켓", exact: true }) : page.getByRole("menu", menuName);
  await expect(menu).toBeVisible();
  const browse = menu.getByRole(mobile ? "link" : "menuitem", { name: "찾아보기", exact: true });
  await expect(browse).toHaveAttribute("href", "/market/browse");
  await browse.click();
  await (await openMarketSort(page)).selectOption("helpfulCount");
  const cards = page.locator(".market-browse-results > li");
  await expect(cards.first()).toContainText("인기 색감 팔레트");
  await waitForMarketSettled(page);
  const counts = cards.locator("[data-market-helpful-count]");
  await expect(counts.first()).toBeVisible();
  expect(await counts.evaluateAll((marks) => marks.every((mark) => {
    const { top, bottom, left, right } = mark.getBoundingClientRect();
    const text = mark.querySelector("span[aria-hidden]") ?? [...mark.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    );
    if (!text) return false;
    const range = document.createRange();
    range.selectNodeContents(text);
    const label = range.getBoundingClientRect();
    const icon = mark.querySelector("svg")?.getBoundingClientRect();
    return label.width > 0 && icon && label.left >= icon.right && label.top >= top && label.bottom <= bottom
      && icon.left >= left && label.right <= right;
  })), "리뷰 반응 수와 아이콘이 한 줄 표식 안에 들어와야 합니다.").toBe(true);
  await captureMarket(page, info, "helpful-catalog", [
    'select[aria-label="정렬 기준"]',
    "[data-market-helpful-count]",
  ]);
  await expectCoveredSelectRefused(page, 'select[aria-label="정렬 기준"]');

  await cards.first().getByRole("link", { name: "인기 색감 팔레트 상세 보기", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "인기 색감 팔레트", exact: true }).first()).toBeVisible();
  await openMarketGet(page);
  // 장바구니 단추는 머리와 '받기·보관' 안에 하나씩 있다. 두 곳 모두 담긴 상태를 보여야 한다.
  const cartLinkName = { name: "인기 색감 팔레트 담김 · 장바구니 보기", exact: true } as const;
  await expect(page.getByTestId("market-detail-quick-actions").getByRole("link", cartLinkName)).toBeVisible();
  await expect(page.getByRole("article", { name: "인기 색감 팔레트", exact: true }).getByRole("link", cartLinkName)).toBeVisible();
  await waitForMarketSettled(page);
  await captureMarket(page, info, "resource-detail", [
    MARKET_NAV_SELECTOR,
    'a[aria-label$="담김 · 장바구니 보기"],button[aria-label$="장바구니 담기"]',
  ]);
});
