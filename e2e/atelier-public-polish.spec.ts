import { expect, test } from "./fixtures/non-studio-test";

import type { Page } from "@playwright/test";

// API failures remain explicit; this suite verifies client-side interaction, not live writes.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  });
  await page.route("**/api/**", async (route) => {
    const session = new URL(route.request().url()).pathname.endsWith("/auth/session");
    await route.fulfill({ status: session ? 200 : 503, json: session ? { authenticated: false, user: null } : { message: "Deliberate offline fixture" } });
  });
});

/** 그림 머리의 ⋯. 좁은 화면에서는 아래 시트, 넓은 화면에서는 단추 곁의 목록으로 열린다. */
async function openMore(page: Page, key: "Enter" | "Space" = "Enter") {
  const trigger = page.getByRole("main").getByRole("button", { name: "더보기", exact: true });
  await trigger.focus();
  await page.keyboard.press(key);
  const list = page.locator('.more-menu__popover[role="menu"], .more-menu__sheet[role="dialog"]');
  await expect(list).toBeVisible();
  return { trigger, list };
}

/** 보조 갈래는 기본 닫힘인 네이티브 접기 안에서 키보드로 열 수 있다. */
async function openBranches(page: Page, key: "Enter" | "Space" = "Enter") {
  const main = page.getByRole("main");
  const disclosure = main.getByTestId("community-auxiliary-disclosure");
  const summary = disclosure.locator(":scope > summary");
  const branches = disclosure.getByRole("group", { name: "커뮤니티 갈래", exact: true });
  await expect(disclosure).toHaveJSProperty("open", false);
  await expect(summary).toBeVisible();
  await expect(branches).toBeHidden();
  await summary.focus();
  await page.keyboard.press(key);
  await expect(disclosure).toHaveJSProperty("open", true);
  await expect(branches).toBeVisible();
  await expect(branches.getByRole("link")).toHaveCount(3);
  return { disclosure, summary, branches };
}

for (const width of [390, 1440]) {
  test(`${width}px community route keeps its current sections and real destinations usable`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/community");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "커뮤니티", exact: true })).toBeVisible();
    // 기본 피드는 먼저 보이고 보조 갈래 셋은 접기를 열면 모두 실제 화면으로 간다.
    const sections = main.getByRole("group", { name: "커뮤니티 구역 보기 전환", exact: true });
    await expect(sections.getByRole("button")).toHaveCount(4);
    for (const name of ["피드", "리그", "홍보", "전체"]) {
      const button = sections.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      const target = await button.boundingBox();
      expect(Math.min(target?.width ?? 0, target?.height ?? 0), name).toBeGreaterThanOrEqual(44);
    }
    const { summary, branches } = await openBranches(page);
    const summaryBox = await summary.boundingBox();
    expect(Math.min(summaryBox?.width ?? 0, summaryBox?.height ?? 0), "보조 갈래 접기").toBeGreaterThanOrEqual(44);
    for (const [name, href] of [["대화", "/community/cafes"], ["홍보", "/community/promote/new"], ["구인", "/collaborate"]] as const) {
      const branch = branches.getByRole("link", { name, exact: true });
      await expect(branch).toBeVisible();
      await expect(branch).toHaveAttribute("href", href);
      const box = await branch.boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0), name).toBeGreaterThanOrEqual(44);
    }
    // 본문 아래에 체험 데모·'창작 연결' 띠·'다음 작업' 줄을 덧붙이지 않는다.
    await expect(page.getByTestId("atelier-workbench")).toHaveCount(0);
    await expect(page.locator(".site-creation-compass, [data-site-shortcuts]")).toHaveCount(0);
    await expect(main.getByRole("navigation", { name: "다음 작업", exact: true })).toHaveCount(0);
    // 나머지 길은 ⋯ 안에 있다. Escape로 닫으면 초점이 단추로 돌아온다.
    const { trigger, list } = await openMore(page);
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(trigger).toBeFocused();
    await openMore(page);
    const gallery = list.locator("a").filter({ hasText: /^창작자 갤러리$/u });
    await expect(gallery).toBeVisible();
    await expect(gallery).toHaveAttribute("href", "/showcase");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
    await gallery.click();
    await expect(page).toHaveURL(/\/showcase$/u);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("community section and guide controls remain keyboard-operable with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/community");
  const sections = page.getByRole("main").getByRole("group", { name: "커뮤니티 구역 보기 전환", exact: true });
  await expect(sections.getByRole("button")).toHaveCount(4);
  const league = page.getByRole("region", { name: "오픈 연재 승격 리그 및 창작자 성장 트랙", exact: true });
  const feed = page.getByRole("region", { name: "통합 커뮤니티 피드", exact: true });
  const promotion = page.getByRole("region", { name: "작품 홍보 · 예고편", exact: true });
  const expectSelected = async (name: string) => {
    await expect(sections.getByRole("button", { pressed: true })).toHaveCount(1);
    await expect(sections.getByRole("button", { name, exact: true, pressed: true })).toBeVisible();
  };
  // 기본 목적은 피드이며 구역 전환은 더보기를 열지 않고 바로 조작한다.
  await expectSelected("피드");
  await expect(feed).toBeVisible();
  await expect(league).toBeHidden();
  await expect(promotion).toBeHidden();

  for (const [name, key, view, visible, hidden] of [
    ["리그", "Enter", "league", [league], [feed, promotion]],
    ["피드", "Space", null, [feed], [league, promotion]],
    ["홍보", "Enter", "promote", [promotion], [league, feed]],
    ["전체", "Space", "all", [feed, league, promotion], []],
  ] as const) {
    const choice = sections.getByRole("button", { name, exact: true });
    await choice.focus();
    await page.keyboard.press(key);
    for (const section of visible) await expect(section).toBeVisible();
    for (const section of hidden) await expect(section).toBeHidden();
    await expectSelected(name);
    await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe(view);
    await expect(choice).toBeFocused();
  }
  // 전체 보기에서도 피드를 먼저 보여 준다.
  const tops = await Promise.all([feed, league, promotion].map((section) => section.evaluate((element) => element.getBoundingClientRect().top)));
  expect(tops[0]).toBeLessThan(tops[1]);
  expect(tops[1]).toBeLessThan(tops[2]);
  await expect(page.locator("[data-site-shortcuts]")).toHaveCount(0);

  // 더보기는 이동 메뉴로 남아 있고 Space로 열고 Escape로 닫을 수 있다.
  const { trigger, list } = await openMore(page, "Space");
  await expect(list.getByRole("menuitemcheckbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(trigger).toBeFocused();

  // 갈래의 네이티브 접기는 Enter/Space를 지원하고 Escape 뒤 초점이 돌아온다.
  const { disclosure, summary, branches } = await openBranches(page);
  const chat = branches.getByRole("link", { name: "대화", exact: true });
  await chat.focus();
  await page.keyboard.press("Escape");
  await expect(disclosure).toHaveJSProperty("open", false);
  await expect(branches).toBeHidden();
  await expect(summary).toBeFocused();
  await openBranches(page, "Space");
  await chat.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/community\/cafes$/u);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 }).first()).toBeVisible();
});

test("artwork failures cannot block search in the current research workspace", async ({ page }) => {
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "image") {
      await route.abort();
      return;
    }
    await route.fallback();
  });
  await page.goto("/research");
  await expect(page.getByRole("heading", { level: 1, name: "리서치", exact: true })).toBeVisible();
  const search = page.getByRole("region", { name: "리서치 통합 검색", exact: true });
  await expect(search).toBeVisible();
  // 그림이 하나도 없어도 이름표와 ⋯ 안의 길은 그대로 쓸 수 있다.
  const { list, trigger } = await openMore(page);
  await expect(list.locator("a").filter({ hasText: /^제작 강좌$/u })).toHaveAttribute("href", "/learn");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  // 무엇을 찾을지는 검색창을 쓰기 시작하면 아래에 나오는 접힌 칸에서 고른다.
  const scope = search.locator("details > summary").filter({ hasText: "시각 레퍼런스" });
  await expect(scope).toBeHidden();
  await search.getByRole("searchbox", { name: "시각 레퍼런스 검색", exact: true }).focus();
  await expect(scope).toBeVisible();
  await scope.press("Enter");
  await expect(scope).toBeFocused();
  await search.getByRole("button", { name: /글로벌 판본/u }).click();
  await search.getByRole("searchbox", { name: "글로벌 판본 검색", exact: true }).fill("Alice in Wonderland");
  await search.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page).toHaveURL(/\/research\/books\?q=Alice\+in\+Wonderland&page=1$/u);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 }).first()).toBeVisible();
});

test("sensitive routes remain free of interactive promotional chapters", async ({ page }) => {
  for (const route of ["/settings", "/login", "/market/manage", "/terms", "/privacy"]) {
    await page.goto(route);
    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByTestId("atelier-workbench")).toHaveCount(0);
  }
});

for (const mode of ["automatic scrolling", "keyboard fallback"] as const) {
  test(`calendar ${mode} preserves day order, keyboard navigation and full export`, async ({ page }, info) => {
    const { readFile } = await import("node:fs/promises");
    const calendar: { days: { day: string; items: { id: string; slug: string }[] }[] } =
      JSON.parse(await readFile("apps/web/public/data/calendar.json", "utf8"));
    const mondayItems = calendar.days.find(({ day }) => day === "월")!.items;
    const tuesdayItems = calendar.days.find(({ day }) => day === "화")!.items;
    const mondayHrefs = mondayItems.map(({ slug }) => `/title/${slug}`);
    expect(mondayItems.length).toBeGreaterThan(36);
    expect(new Set(mondayHrefs).size).toBe(mondayItems.length);
    if (mode === "keyboard fallback") {
      // IO 미지원 시 앱 bootstrap의 no-op polyfill과 수동 더 보기 폴백을 검증한다.
      await page.addInitScript(() => {
        Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: undefined });
      });
    }
    await page.route("**/api/calendar**", (route) => route.fulfill({ status: 200, json: calendar }));
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/calendar");
    if (mode === "automatic scrolling") {
      expect(await page.evaluate(() => typeof IntersectionObserver)).toBe("function");
    }
    const monday = page.getByRole("tab", { name: /^(?:오늘 )?월/u });
    await monday.click();
    const panel = page.getByRole("tabpanel");
    const cards = panel.locator('a[href^="/title/"]');
    const cardHrefs = () => cards.evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    await expect(monday).toHaveAttribute("aria-selected", "true");
    // 요일마다 첫 묶음이 똑같이 18편이라 개수만으로는 오늘 목록에서 월요일로 넘어갔는지 알 수 없다. 순서 전체가 맞을 때까지 본다.
    await expect.poll(cardHrefs).toEqual(mondayHrefs.slice(0, 18));
    if (mode === "keyboard fallback") {
      const more = panel.getByRole("button", { name: /월요일 .*더 보기/u });
      await more.focus();
      await more.press("Enter");
      await expect(cards).toHaveCount(36);
      expect(await cardHrefs()).toEqual(mondayHrefs.slice(0, 36));
      await expect(more).toBeFocused();
    } else {
      // 스크롤 고정으로 여러 배치가 연속 추가돼도, 각 접두 목록과 최종 fixture 전체는 정확해야 한다.
      const footer = panel.locator('[data-infinite-scroll-sentinel="active"], [data-infinite-scroll-end="true"]');
      for (let batch = 1; batch < Math.ceil(mondayItems.length / 18); batch += 1) {
        const before = await cards.count();
        if (before === mondayItems.length) break;
        await footer.scrollIntoViewIfNeeded();
        await expect.poll(() => cards.count()).toBeGreaterThan(before);
        const hrefs = await cardHrefs();
        expect(hrefs).toEqual(mondayHrefs.slice(0, hrefs.length));
        expect(new Set(hrefs).size).toBe(hrefs.length);
      }
      await expect(cards).toHaveCount(mondayItems.length);
      expect(await cardHrefs()).toEqual(mondayHrefs);
      await expect(panel.locator('[data-infinite-scroll-end="true"]')).toContainText("모든 항목을 확인했어요");
      await expect(panel.getByRole("button", { name: /월요일 .*더 보기/u })).toHaveCount(0);
    }
    await monday.focus();
    await page.keyboard.press("ArrowRight");
    const tuesday = page.getByRole("tab", { name: /^(?:오늘 )?화/u });
    await expect(tuesday).toBeFocused();
    await expect(tuesday).toHaveAttribute("aria-selected", "true");
    await expect.poll(cardHrefs).toEqual(tuesdayItems.slice(0, 18).map(({ slug }) => `/title/${slug}`));
    const downloading = page.waitForEvent("download");
    await page.locator("main .scene-head__more").click();
    await page.locator(".more-menu__item").filter({ hasText: /^내보내기 \(\.ics\)/u }).click();
    const download = await downloading;
    await download.saveAs(info.outputPath("full-week-calendar.ics"));
    const content = await readFile(info.outputPath("full-week-calendar.ics"), "utf8");
    expect(content).toContain("BEGIN:VCALENDAR");
    const expectedUids = new Map<string, string>();
    for (const { items } of calendar.days) {
      for (const { id, slug } of items) if (!expectedUids.has(id)) expectedUids.set(id, `${slug}@toonstudio`);
    }
    expect(content.match(/BEGIN:VEVENT/gu)).toHaveLength(expectedUids.size);
    const uids = content.replace(/\r\n[ \t]/gu, "").split(/\r?\n/u)
      .filter((line) => line.startsWith("UID:")).map((line) => line.slice(4));
    expect(uids.sort()).toEqual([...expectedUids.values()].sort());
  });
}
