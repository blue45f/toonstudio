import { expect, test } from "./fixtures/non-studio-test";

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

for (const width of [390, 1440]) {
  test(`${width}px community route keeps its current sections and real destinations usable`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/community");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "커뮤니티", exact: true })).toBeVisible();
    await expect(main.getByRole("group", { name: "커뮤니티 구역 보기 전환", exact: true })).toBeVisible();
    // 본문 아래에는 '다음 작업' 글자 링크 한 줄만 남고 체험 데모·'창작 연결' 띠는 없다.
    await expect(page.getByTestId("atelier-workbench")).toHaveCount(0);
    await expect(page.locator(".site-creation-compass")).toHaveCount(0);
    // 한 화면에 '다음 작업' 줄은 하나다. 본문 안 줄(data-site-shortcuts)은 아래 줄이 있으면 그 줄에 합쳐지고 따로 그리지 않는다.
    await expect(main.getByRole("navigation", { name: "다음 작업", exact: true })).toHaveCount(1);
    await expect(page.locator("[data-site-shortcuts]")).toHaveCount(0);
    const participation = main.getByText("커뮤니티 종류 · 참여하기", { exact: true });
    await participation.focus();
    await page.keyboard.press("Enter");
    await expect(participation).toBeFocused();
    const gallery = main.getByRole("link", { name: "창작자 갤러리", exact: true });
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
  const modes = page.getByRole("group", { name: "커뮤니티 구역 보기 전환", exact: true });
  const all = modes.getByRole("button", { name: "전체 보기", exact: true });
  const league = page.getByRole("region", { name: "오픈 연재 승격 리그 및 창작자 성장 트랙", exact: true });
  const feed = page.getByRole("region", { name: "통합 커뮤니티 피드", exact: true });
  const promotion = page.getByRole("heading", { name: "아마추어 작가의 첫 연재, 새로운 웹툰의 첫 독자", exact: true });
  await expect(modes.getByRole("button")).toHaveCount(4);
  await expect(modes.getByRole("button", { name: "대화방 · 통합 피드", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(all).toHaveAttribute("aria-pressed", "false");
  // 기본 목적은 피드이며 전체 보기는 사용자가 별도로 선택한다.
  await expect(league).toBeHidden();
  await expect(feed).toBeVisible();
  await expect(promotion).toBeHidden();

  for (const [name, key, visible, hidden] of [
    ["승격 리그 · 활동", "Enter", league, [feed, promotion]],
    ["대화방 · 통합 피드", "Space", feed, [league, promotion]],
    ["작품 홍보 · 예고편", "Enter", promotion, [league, feed]],
  ] as const) {
    const choice = modes.getByRole("button", { name, exact: true });
    await choice.focus();
    await page.keyboard.press(key);
    await expect(choice).toBeFocused();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(modes.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await expect(visible).toBeVisible();
    for (const section of hidden) await expect(section).toBeHidden();
  }
  await all.focus();
  await page.keyboard.press("Space");
  await expect(all).toHaveAttribute("aria-pressed", "true");
  // 전체 보기에서는 피드를 먼저 보여 주고 보조 구역은 기본 접힘으로 유지한다.
  await expect(league).toBeHidden();
  await expect(feed).toBeVisible();
  await expect(promotion).toBeHidden();
  for (const name of ["승격 리그 · 활동", "작품 홍보 · 예고편"]) {
    const disclosure = page.locator("details.community-layout-disclosure").filter({ has: page.locator("summary", { hasText: name }) });
    const toggle = disclosure.locator(":scope > summary");
    await expect(disclosure).toHaveJSProperty("open", false);
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(disclosure).toHaveJSProperty("open", true);
    await expect(toggle).toBeFocused();
  }
  await expect(league).toBeVisible();
  await expect(promotion).toBeVisible();
  await expect(page.locator("[data-site-shortcuts]")).toHaveCount(0);

  // 본문 아래 '다음 작업' 글자 링크는 접지 않고 바로 키보드로 이동할 수 있다.
  const next = page.getByRole("navigation", { name: "다음 작업", exact: true });
  await expect(next).toHaveCount(1);
  await expect(next.locator("img, button")).toHaveCount(0);
  const resources = next.getByRole("link", { name: "소재 고르기", exact: true });
  await expect(resources).toHaveAttribute("href", "/market/browse");
  await resources.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/market\/browse$/u);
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
  await expect(page.getByRole("heading", { level: 1, name: "창작 리서치 데스크", exact: true })).toBeVisible();
  const search = page.getByRole("region", { name: "리서치 통합 검색", exact: true });
  await expect(search).toBeVisible();
  // 본문 아래에는 그림 없는 '다음 작업' 글자 링크만 있어 그림 실패와 무관하게 쓸 수 있다.
  const next = page.getByRole("navigation", { name: "다음 작업", exact: true });
  await expect(next.getByRole("link", { name: "배우기", exact: true })).toHaveAttribute("href", "/learn");
  await expect(next.locator("img")).toHaveCount(0);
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
    const monday = page.getByRole("tab", { name: /^월/u });
    await monday.click();
    const panel = page.getByRole("tabpanel");
    const cards = panel.locator('a[href^="/title/"]');
    const cardHrefs = () => cards.evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    await expect(cards).toHaveCount(18);
    expect(await cardHrefs()).toEqual(mondayHrefs.slice(0, 18));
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
    const tuesday = page.getByRole("tab", { name: /^화/u });
    await expect(tuesday).toBeFocused();
    await expect(tuesday).toHaveAttribute("aria-selected", "true");
    await expect(cards).toHaveCount(18);
    expect(await cardHrefs()).toEqual(tuesdayItems.slice(0, 18).map(({ slug }) => `/title/${slug}`));
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: /내보내기/u }).click();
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
