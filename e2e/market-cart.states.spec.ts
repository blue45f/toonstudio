import {
  ALICE, MARKET_CART_SCOPE, captureMarket, cartRow, cartRows, expect, openMarket, seedCarts, storedCart, test,
} from "./fixtures/market-cart-browser";
import { openPageExtras } from "./helpers/page-extras";

import type { Page, TestInfo } from "@playwright/test";

async function captureReadableEmptyState(page: Page, info: TestInfo) {
  const expected = [
    { kind: "heading", selector: "h2", text: "담아 둔 소재가 없어요" },
    { kind: "action", selector: "a", text: "소재 찾기" },
  ];
  // 빈 상태는 그림과 한 줄, 다음 행동은 머리의 채운 단추다.
  const section = page.locator(MARKET_CART_SCOPE);
  await expect(section).toHaveCount(1);
  const action = section.getByRole("link", { name: "소재 찾기", exact: true });
  await expect(action).toHaveCount(1);
  // 원점의 전체 axe 검사를 보존하고, 실제 스크롤 뒤 하단 내비에 가리지 않는 읽기·진행 상태를 별도로 확인한다.
  await action.evaluate(async (node) => {
    await document.fonts.ready;
    node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
  const facts = await section.evaluate((container, semantics) => {
    const visible = (node: Element) => node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      && !node.closest("[hidden]");
    const rect = (box: DOMRect) => ({ x: box.x, y: box.y, width: box.width, height: box.height,
      insideViewport: box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0
        && box.right <= innerWidth && box.bottom <= innerHeight });
    const inspect = (node: Element, box: DOMRect) => ({
      rect: rect(box),
      samples: [0.1, 0.5, 0.9].flatMap((fy) => [0.1, 0.5, 0.9].map((fx) => {
        const x = box.x + box.width * fx;
        const y = box.y + box.height * fy;
        const stack = document.elementsFromPoint(x, y);
        const top = stack[0];
        return { x, y, unobscured: top !== undefined && (top === node || node.contains(top)),
          stack: stack.map((element) => ({ tag: element.tagName.toLowerCase(), id: element.id,
            class: element.getAttribute("class"), role: element.getAttribute("role") })) };
      })),
    });
    const matches = semantics.map((entry) => ({ ...entry, 
      elements: [...container.querySelectorAll(entry.selector)].filter((node) => node.textContent?.trim() === entry.text) }));
    return {
      theme: document.documentElement.dataset.designTheme,
      viewport: { width: innerWidth, height: innerHeight },
      scroll: { x: scrollX, y: scrollY },
      fontsReady: document.fonts.status === "loaded",
      semanticCounts: matches.map((entry) => ({ kind: entry.kind, count: entry.elements.length })),
      nodes: matches.flatMap((entry) => entry.elements.map((node) => {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const textRects = [];
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          if (!text.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          for (const box of range.getClientRects()) {
            if (box.width > 0 && box.height > 0) textRects.push({ ...inspect(node, box),
              visible: text.parentElement !== null && visible(text.parentElement) });
          }
        }
        return { kind: entry.kind, expectedText: entry.text, text: node.textContent?.trim(), href: node.getAttribute("href"),
          visible: visible(node), box: rect(node.getBoundingClientRect()), textRects,
          actionTarget: entry.kind === "action" ? inspect(node, node.getBoundingClientRect()) : null };
      })),
    };
  }, expected);
  const screenshot = info.outputPath("cart-empty-readable.png");
  await page.screenshot({ path: screenshot, fullPage: false });
  await info.attach("cart-empty-readable", { path: screenshot, contentType: "image/png" });
  await info.attach("cart-empty-readable-facts", { contentType: "application/json", body: Buffer.from(JSON.stringify(facts, null, 2)) });
  expect(facts.theme).toBe(info.project.metadata.theme);
  expect(facts.viewport).toEqual(page.viewportSize());
  expect(facts.fontsReady).toBe(true);
  expect(facts.semanticCounts).toEqual(expected.map((entry) => ({ kind: entry.kind, count: 1 })));
  expect(facts.nodes).toHaveLength(2);
  for (const node of facts.nodes) {
    expect(node.text).toBe(node.expectedText);
    expect(node.visible).toBe(true);
    expect(node.box.insideViewport).toBe(true);
    expect(node.textRects.length).toBeGreaterThan(0);
    for (const line of node.textRects) {
      expect(line.visible).toBe(true);
      expect(line.rect.insideViewport).toBe(true);
      expect(line.samples).toHaveLength(9);
      expect(line.samples.every((sample) => sample.unobscured)).toBe(true);
    }
    if (node.kind === "action") {
      expect(node.href).toBe("/market/browse");
      expect(node.box.width).toBeGreaterThanOrEqual(44);
      expect(node.box.height).toBeGreaterThanOrEqual(44);
      expect(node.actionTarget?.samples).toHaveLength(9);
      expect(node.actionTarget?.samples.every((sample) => sample.unobscured)).toBe(true);
    }
  }
}

test("장바구니 오류·재시도·결제 중지·빈 상태의 접근성을 확인한다", async ({ context, page, market }, info) => {
  const record = market.records.items[1];
  if (!record) throw new Error("유료 소재 fixture가 필요합니다.");
  await seedCarts(context, { [`account:${ALICE}`]: [record.id] });
  await market.signIn(ALICE);
  market.api.setQuoteStatus(record.id, 503);
  await openMarket(page, "/market/cart");
  const row = cartRow(page, record.name);
  const retry = row.getByRole("button", { name: "다시 확인", exact: true });
  const scope = [MARKET_CART_SCOPE];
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
  await captureReadableEmptyState(page, info);
  // 담기의 뜻(구매도 소장도 아님)은 더보기의 소개에서 읽을 수 있다.
  await openPageExtras(page);
  await expect(page.getByText(/담기만으로 구매되거나 내 소재에 추가되지 않습니다/u)).toBeVisible();
  expect(market.api.requests.filter((request) => request.method !== "GET")).toEqual([]);
});
