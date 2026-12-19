import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`${width}px 자유 공간 카드 배치와 연결을 다시 열 수 있다`, async ({ page }, info) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: 900 });
    const url = "/studio/p/spatial-proof/story?view=references&uiMode=focus";
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const open = page.getByRole("button", { name: "자유 공간 보드로 보기", exact: true });
    const map = page.getByRole("region", { name: "자유 공간 스토리보드" });
    const history = page.getByRole("group", { name: "보드 변경 기록" });
    const saved = history.getByText("이 기기에 저장됨", { exact: true });
    await open.click();
    const add = async (title: string) => {
      await map.getByRole("textbox", { name: "공간 카드 제목" }).fill(title);
      await map.getByRole("button", { name: "카드 놓기" }).click();
      await expect(saved).toBeVisible();
    };
    await add("옥상 대치");
    await map.getByRole("button", { name: "오른쪽 이동" }).press("Enter");
    await expect(map.getByText("(68, 44)", { exact: true })).toBeVisible();
    const firstCard = map.locator("[data-mindmap-interactive]").filter({
      has: page.getByRole("heading", { name: "옥상 대치", exact: true }),
    });
    const handle = firstCard.locator("[data-spatial-drag-handle]");
    await handle.scrollIntoViewIfNeeded();
    const bounds = await handle.boundingBox();
    if (!bounds) throw new Error("첫 장면 카드의 이동 손잡이가 화면에 없어요.");
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    if (width === 390 && page.context().browser()?.browserType().name() === "chromium") {
      const input = await page.context().newCDPSession(page);
      await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let step = 1; step <= 12; step++) {
        await input.send("Input.dispatchTouchEvent", {
          type: "touchMove", touchPoints: [{ x: x + 45 * step / 12, y: y + 28 * step / 12 }],
        });
      }
      await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await input.detach();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 45, y + 28, { steps: 12 });
      await page.mouse.up();
    }
    await expect(firstCard).not.toHaveCSS("left", "68px");
    await expect(saved).toBeVisible();
    await history.getByRole("button", { name: "실행 취소" }).click();
    await expect(firstCard).toHaveCSS("left", "68px");
    await expect(saved).toBeVisible();
    await add("옥상 탈출");
    await map.getByRole("button", { name: "화살표로 카드 잇기" }).press("Space");
    await map.getByRole("button", { name: /옥상 대치/ }).click();
    await expect(map.getByText(/화살표 1개/)).toBeVisible();
    await expect(saved).toBeVisible();
    await history.getByRole("button", { name: "실행 취소" }).press("Enter");
    await expect(map.getByText(/화살표 0개/)).toBeVisible();
    await history.getByRole("button", { name: "다시 실행" }).press("Enter");
    await expect(saved).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await open.click();
    await expect(map.getByText(/화살표 1개/)).toBeVisible();
    await expect(map.getByRole("heading", { name: "옥상 대치" })).toBeVisible();
    await expect(map.getByText("(68, 44)", { exact: true })).toBeVisible();
    await info.attach(`공간-보드-재열기-${width}.png`, { body: await page.screenshot(), contentType: "image/png" });
  });
}
