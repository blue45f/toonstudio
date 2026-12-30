import assert from "node:assert/strict";
import { expect } from "@playwright/test";

const MOBILE_WORKSPACE_LINKS = [
  { name: /^(홈|Home)$/u, href: "/", destination: '[data-reference-dashboard="true"]' },
  { name: /^(만들기|Create)$/u, href: "/create", destination: ".create-start-page h1" },
  { name: /^(내 작업|My work)$/u, href: "/studio", destination: "main h1:not([data-route-semantic-heading])" },
  { name: /^(연재 관리|Series)$/u, href: "/production", destination: ".manuscript-wall" },
];
const MENU_TEXT = /^(메뉴|Menu)$/u;
const MENU_NAME = /^(전체 메뉴|All menu)$/u;
const MOBILE_ROUTE_WAIT = { timeout: 15_000 };

async function assertMobileWorkspaceNavigation(page, home, navigation) {
  const homeUrl = new URL(page.url());
  // 메뉴 청크가 준비된 뒤의 다섯 칸을 검사한다. 준비 전에는 메뉴 칸에 링크 폴백이 보인다.
  await expect(navigation).toHaveAttribute("data-site-mobile-utilities", "available", MOBILE_ROUTE_WAIT);
  const tabs = navigation.locator(":scope > :is(a, button)");
  await expect(tabs).toHaveText([...MOBILE_WORKSPACE_LINKS.map(({ name }) => name), MENU_TEXT]);
  await expect(navigation.getByRole("link")).toHaveCount(MOBILE_WORKSPACE_LINKS.length);
  for (const tab of await tabs.all()) {
    await expect(tab).toBeVisible();
    await expect.poll(async () => {
      const box = await tab.boundingBox();
      return box ? Math.min(box.width, box.height) : 0;
    }).toBeGreaterThanOrEqual(44);
  }

  // 메뉴가 열리면 배경이 inert가 되므로 같은 DOM 버튼을 계속 추적한다.
  const menuTrigger = navigation.locator('button[data-navigation-entry="all-menu"][data-workspace-menu-trigger="true"]');
  const menuPanel = page.getByRole("dialog", { name: MENU_NAME });
  await expect(menuTrigger).toHaveAccessibleName(MENU_NAME);
  await expect(navigation.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(menuTrigger).toHaveAttribute("aria-current", "page");
  await expect(menuTrigger).toHaveAttribute("aria-haspopup", "dialog");
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
  await menuTrigger.press("Enter");
  await expect(menuPanel).toBeVisible();
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "true");
  const menuId = await menuPanel.getAttribute("id");
  assert(menuId, "전체 메뉴에 dialog ID가 있어야 합니다.");
  await expect(menuTrigger).toHaveAttribute("aria-controls", menuId);
  await expect.poll(() => menuPanel.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menuPanel).toBeHidden();
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(menuTrigger).toBeFocused();
  // 안내의 위치를 다시 계산해도 방금 닫은 메뉴의 초점을 뺏지 않는다.
  await page.evaluate(() => new Promise((resolve) => {
    window.dispatchEvent(new Event("resize"));
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  await expect(menuTrigger).toBeFocused();
  await expect(page).toHaveURL(homeUrl.href);

  const followAndReturn = async (link, href, destination) => {
    await expect(link).toHaveAttribute("href", href);
    await link.click();
    await expect(page).toHaveURL(new URL(href, homeUrl).href);
    // 주소가 먼저 바뀌어도 목적지 렌더링과 메뉴 닫힘까지 기다린 후 돌아간다.
    await expect(page.locator(destination)).toBeVisible(MOBILE_ROUTE_WAIT);
    if (href === "/studio") {
      // 라우트의 임시 제목과 실제 제목이 한 프레임 겹칠 수 있다. 전환이 끝나면 실제 제목 하나만 남아야 한다.
      await expect(page.locator("main h1")).toHaveCount(1, MOBILE_ROUTE_WAIT);
      await expect(page.locator(destination)).toHaveText(/^(내 작업|My work)$/u, MOBILE_ROUTE_WAIT);
    }
    if (href === "/production") {
      // The old hero preview was replaced by the actual interactive manuscript wall.
      const wall = page.locator(destination);
      await expect(wall).toHaveAccessibleName(/^(이번 주 원고 벽|This week's manuscript wall)$/u);
      await expect(wall.getByRole("link").first()).toBeVisible(MOBILE_ROUTE_WAIT);
    }
    await expect(home).toBeHidden();
    await expect(menuPanel).toBeHidden();
    await page.waitForLoadState("load");
    await page.goBack({ waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL((url) => url.origin === homeUrl.origin && url.pathname === homeUrl.pathname);
    await expect(navigation).toHaveAttribute("data-site-mobile-utilities", "available", MOBILE_ROUTE_WAIT);
  };
  for (const { name, href, destination } of MOBILE_WORKSPACE_LINKS) {
    await followAndReturn(navigation.getByRole("link", { name }), href, destination);
  }

  // 작품 찾기는 메뉴 안에서 묶음 타일을 눌러 열 수 있다.
  await menuTrigger.click();
  const discoveryGroup = menuPanel.locator('[data-menu-group="discover"]');
  await menuPanel.locator('[data-menu-opener="discover"]').getByRole("button").click();
  const discover = discoveryGroup.getByRole("link", { name: /^(작품 찾기|Discover)$/u });
  await followAndReturn(discover, "/discover", "#discover-title");

  // 브라우저 뒤로 가기는 메뉴의 묶음과 마지막 목적지 초점을 복원한다.
  // 이미 열린 대화상자 뒤의 inert 메뉴 단추를 다시 누르지 않는다.
  await expect(menuPanel).toBeVisible(MOBILE_ROUTE_WAIT);
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(discoveryGroup).toBeVisible(MOBILE_ROUTE_WAIT);
  await expect(discover).toBeFocused(MOBILE_ROUTE_WAIT);
  await discoveryGroup.getByRole("button", { name: /^(뒤로|Back)$/u }).click();
  await expect(discoveryGroup).toBeHidden();
  await expect(menuPanel.locator('[data-menu-opener="discover"]').getByRole("button")).toBeFocused();

  const directory = menuPanel.getByRole("link", { name: /^(전체 기능|All tools)$/u });
  await followAndReturn(directory, "/sitemap/all", "#sitemap-directory");
  await expect(menuPanel).toBeHidden();
  await expect(menuTrigger).toHaveAttribute("aria-expanded", "false");
}

/** Public UI contract: no dev-only imports, fake document storage, or production writes. */
export async function assertStudioWorkspaceHome(page) {
  const home = page.locator('[data-workspace-surface="home"]');
  await expect(home).toBeVisible({ timeout: 30000 });
  await expect(page.locator("main h1")).toHaveCount(1);
  await expect(home.locator("#workspace-title")).toBeVisible();
  const mainNavigation = home.locator(".workspace-nav");
  const navigation = mainNavigation.locator("a");
  const mobile = await page.evaluate(() => matchMedia("(max-width: 767px)").matches);
  await expect(home.locator("dialog[open]")).toHaveCount(0);
  if (mobile) {
    await assertMobileWorkspaceNavigation(page, home, mainNavigation);
  } else {
    await expect(navigation).toHaveCount(5);
    assert.deepEqual(await navigation.evaluateAll((links) => links.map((link) => new URL(link.href).pathname)),
      ["/home", "/studio", "/production", "/discover", "/community"]);
    await expect(mainNavigation.locator("button")).toHaveCount(0);
    const supportNavigation = home.locator(".workspace-support-nav");
    const allTools = supportNavigation.getByRole("button", { name: /^(전체|All)$/u });
    await expect(allTools).toBeVisible();
    await expect(allTools).toHaveAttribute("aria-haspopup", "dialog");
    await expect(supportNavigation.getByRole("link")).toHaveAttribute("href", "/settings");
  }
  await expect(home.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator(".vs2-bottom, .public-site-journey, video")).toHaveCount(0);
  const primary = home.locator(".workspace-statusbar .workspace-primary, .workspace-live-status .workspace-live-actions > a");
  await expect(primary).toBeVisible();
  await expect.poll(async () => (await primary.boundingBox())?.height ?? 0,
    { message: "The settled primary action must retain a 44px target" }).toBeGreaterThanOrEqual(44);
  const selection = home.locator(".workspace-project-select select");
  await expect(selection).toBeEnabled();
  const selectedProject = await selection.inputValue();
  await expect(home.locator(".workspace-list-view")).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(home.locator(".workspace-list-view")).toBeVisible();
  await expect(selection).toHaveValue(selectedProject);
  const workTrigger = home.locator(".workspace-work-shortcut");
  const trigger = await workTrigger.isVisible()
    ? workTrigger
    : home.getByRole("button", { name: /^(도구와 공간 메뉴|Tools and space menu)$/u });
  await trigger.click();
  const panel = home.locator("dialog[open]");
  await expect(panel).toBeVisible();
  assert(await panel.evaluate((element) => element.contains(document.activeElement)), "Panel must receive focus");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(home.locator(".workspace-statusbar")).toBeVisible();

  // 가상 스튜디오를 키보드로 펼친 뒤 캐릭터 선택 여부에 맞는 입장 경로를 확인한다.
  const disclosure = home.locator('[data-workspace-virtual-studio-disclosure="true"]');
  const summary = disclosure.locator(":scope > summary");
  const personalStudio = disclosure.locator(".workspace-personal-studio-card");
  await expect(summary).toBeVisible();
  await expect(disclosure).toHaveJSProperty("open", false);
  await expect(personalStudio).toBeHidden();
  await expect.poll(async () => (await summary.boundingBox())?.height ?? 0,
    { message: "가상 스튜디오 펼치기 영역의 높이가 44px 이상이어야 합니다." }).toBeGreaterThanOrEqual(44);
  await summary.press("Enter");
  await expect(disclosure).toHaveJSProperty("open", true);
  await expect(personalStudio).toBeVisible();
  const characterReady = await personalStudio.getAttribute("data-character-ready");
  assert(["true", "false"].includes(characterReady), "캐릭터 선택 상태를 확인할 수 없습니다.");
  const enter = personalStudio.getByRole("link", {
    name: characterReady === "true" ? /^(내 스튜디오 입장|Enter my studio)$/u : /^(캐릭터 선택|Choose character)$/u,
  });
  await expect(enter).toBeVisible();
  await expect.poll(async () => (await enter.boundingBox())?.height ?? 0,
    { message: "The explicit spatial entry action must retain a 44px target" }).toBeGreaterThanOrEqual(44);
  assert.equal(
    await enter.getAttribute("href"),
    characterReady === "true" ? "/studio/space" : "/onboarding/character?next=%2Fstudio%2Fspace",
    "Virtual-space entry must preserve the explicit character boundary",
  );
  await summary.press("Space");
  await expect(disclosure).toHaveJSProperty("open", false);
  await expect(personalStudio).toBeHidden();
  await expect(home.locator('[data-studio-engine-status="ready"]')).toHaveCount(0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Workspace must not overflow horizontally");
}
