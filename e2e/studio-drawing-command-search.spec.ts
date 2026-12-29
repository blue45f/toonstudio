import { expect, test } from "@playwright/test";

import { waitForStudioMenuEntry } from "../scripts/lib/studio-shell-interactions";

test.describe("터치 휴대폰", () => {
  test.use({ isMobile: true, hasTouch: true });
  test("390px 원고에서 분류를 거치지 않고 브러시를 검색해 열고 닫는다", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio/draft/mobile-command-search", { waitUntil: "domcontentloaded" });
    const more = page.locator('[data-studio-clarity-more-trigger="true"]:visible');
    await waitForStudioMenuEntry(page, more, 90_000);
    await expect(more).toBeVisible({ timeout: 90_000 });
    await more.tap();
    const tools = page.getByRole("dialog", { name: "원고 도구", exact: true });
    // 자주 쓰는 도구가 먼저 보이고, 목적별 갈래는 접힌 줄을 펼치면 나온다.
    await tools.getByText("모든 원고 도구", { exact: true }).tap();
    const categories = tools.getByRole("navigation", { name: "원고 도구 목적 고르기" });
    await expect(categories.getByRole("button")).toHaveCount(4);
    await expect(categories.locator("[data-studio-tool-diagram] [data-studio-tool-art] > svg")).toHaveCount(4);
    await expect(categories.locator("img")).toHaveCount(0);
    const geometry = await categories.getByRole("button").evaluateAll(buttons => buttons.map(item => {
      const { x, width, height } = item.getBoundingClientRect();
      return { x, width, height };
    }));
    for (const row of geometry) {
      expect(row.height).toBeGreaterThanOrEqual(44);
      expect(row.x).toBe(geometry[0].x);
      expect(row.x + row.width).toBeLessThanOrEqual(390);
    }
    await testInfo.attach("원고-도구-390", { body: await page.screenshot(), contentType: "image/png" });
    const search = tools.getByRole("searchbox", { name: "원고 명령 검색" });
    await search.fill("없는도구이름");
    await expect(tools.getByText("일치하는 도구나 필터가 없어요.")).toBeVisible();
    await search.fill("모자이크");
    await expect(tools.getByRole("button", { name: /모자이크/u })).toBeVisible();
    await search.fill("브러시");
    await tools.getByRole("button", { name: "내 브러시 관리", exact: true }).tap();
    const library = page.getByRole("dialog", { name: "내 브러시 관리", exact: true });
    await expect(library.getByRole("searchbox", { name: "내 브러시 검색" })).toBeVisible({ timeout: 45_000 });
    await library.getByRole("button", { name: "브러시 관리 닫기" }).tap();
    await expect(library).toBeHidden();
    await expect(more).toBeVisible();
  });

  test("390px에서 전문 도구를 펼쳐 그림과 이름을 보고 같은 작품의 3D 배경을 연다", async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/studio/assets?project=art-navigation", { waitUntil: "domcontentloaded" });
    const suite = page.getByTestId("studio-specialist-suite-bar");
    const toggle = suite.getByRole("button", { name: "전문 도구 전체" });
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const entries = suite.getByRole("link");
    await expect(entries).toHaveCount(11);
    const rows = await entries.evaluateAll(links => links.map(link => {
      const { x, right, height } = link.getBoundingClientRect();
      return { x, right, height };
    }));
    for (const row of rows) {
      expect(row.x).toBeGreaterThanOrEqual(0);
      expect(row.right).toBeLessThanOrEqual(390);
      expect(row.height).toBeGreaterThanOrEqual(44);
    }
    await expect(suite.locator('.studio-tool-art > svg')).toHaveCount(11);
    await expect(suite.locator('.studio-tool-art img')).toHaveCount(0);
    await testInfo.attach("전문-도구-390", { body: await suite.screenshot(), contentType: "image/png" });
    const stage = suite.getByRole("link", { name: "배경 3D 스테이지" });
    await stage.tap();
    await expect(page).toHaveURL(/\/studio\/bg3d\?project=art-navigation/u);
    // 첫 화면은 장면 그림이 먼저다. 배경·인물·소품은 이름표 하나로 접혀 있다.
    const kinds = page.locator("[data-scene-goal-toggle]");
    await expect(kinds).toBeVisible({ timeout: 100_000 });
    const goals = page.locator("[data-scene-goal]");
    await expect(goals).toHaveCount(0);
    const badge = page.getByTestId("studio-bg3d-active-engine-badge");
    // WebGPU가 없는 기기는 다른 엔진으로 저절로 넘어가지 않는다. 막힌 자리의 단추로 사람이 WebGL2를 고른다.
    await expect(badge).toHaveAttribute("data-readiness", /^(ready|error)$/u, { timeout: 120_000 });
    if (await badge.getAttribute("data-readiness") === "error") {
      await page.getByTestId("studio-bg3d-recovery-webgl2").tap();
      await expect(badge).toHaveAttribute("data-active-engine", "webgl2", { timeout: 120_000 });
    }
    await expect(badge).toHaveAttribute("data-readiness", "ready", { timeout: 120_000 });
    // 아직 놓은 것이 없으면 갈 수 없는 단계 단추 대신 장면을 시작하는 단추 하나만 보인다.
    await expect(page.getByRole("navigation", { name: "장면 제작 단계" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^이 장면으로 시작/u })).toHaveCount(1);
    await testInfo.attach("배경-작업대-390", { body: await page.screenshot(), contentType: "image/png" });
    const handle = page.locator(".scene-assistant__sheet-handle");
    if (await handle.isVisible() && (await handle.getAttribute("aria-label"))?.includes("펼치기")) await handle.tap();
    await kinds.tap();
    await expect(goals).toHaveCount(3);
    await expect(goals.locator("img")).toHaveCount(3);
    await expect(goals.first()).toBeVisible();
    await testInfo.attach("배경-소재-390", { body: await page.screenshot(), contentType: "image/png" });
  });

});

test("태블릿과 PC에서 전문 도구의 순서와 프로젝트가 같고 키보드로 이동한다", async ({ page }, testInfo) => {
  await page.goto("/studio/assets?project=keyboard-art", { waitUntil: "domcontentloaded" });
  const suite = page.getByTestId("studio-specialist-suite-bar");
  const toggle = suite.getByRole("button", { name: "전문 도구 전체" });
  const orders: (string | null)[][] = [];
  for (const width of [820, 1440]) {
    await page.setViewportSize({ width, height: width === 820 ? 1180 : 960 });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    await expect(suite.getByRole("link", { name: "배경 3D 스테이지" })).toBeFocused();
    await page.keyboard.press("Tab");
    const character = suite.getByRole("link", { name: "3D 캐릭터 작업실" });
    await expect(character).toBeFocused();
    await expect(character).toHaveAttribute("href", "/studio/character?project=keyboard-art");
    await expect(character.locator('[data-studio-tool-art="performer"] > svg')).toBeVisible();
    orders.push(await suite.getByRole("link").evaluateAll(links => links.map(link => link.getAttribute("href"))));
    await testInfo.attach(`전문-도구-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    await toggle.press("Enter");
    await expect(suite.getByRole("link")).toHaveCount(0);
  }
  expect(orders[0]).toHaveLength(11);
  expect(orders[1]).toEqual(orders[0]);
});
