import { expect, test, type Locator, type Page } from "@playwright/test";

const overviewPath = "/admin/overview/";
const isApi = (url: URL) => url.pathname.startsWith("/api/");

const displays = [
  { name: "light", background: "light", media: { colorScheme: "light" } },
  { name: "dark", background: "dark", media: { colorScheme: "dark" } },
  { name: "more-contrast-light", background: "light", media: { colorScheme: "light", contrast: "more" } },
  { name: "more-contrast-dark", background: "dark", media: { colorScheme: "dark", contrast: "more" } },
  { name: "forced-colors", background: null, media: { forcedColors: "active" } },
] as const;

/** 화면에 실제로 칠해진 색을 읽어 바탕 밝기, 읽기 어려운 글, 보조 글·구분선의 대비를 돌려준다. */
const readPaintedColors = (page: Page) => page.evaluate(() => {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const paint = (color: string) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;
    return { rgb: [red, green, blue], alpha: alpha / 255 };
  };
  const luminance = (rgb: number[]) => {
    const [red = 0, green = 0, blue = 0] = rgb.map((value) => {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const backgroundOf = (element: Element) => {
    const layers: ReturnType<typeof paint>[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      const layer = paint(getComputedStyle(node).backgroundColor);
      if (layer.alpha > 0) layers.push(layer);
      if (layer.alpha === 1) break;
    }
    return layers.reverse().reduce(
      (below, layer) => below.map((value, index) => value * (1 - layer.alpha) + layer.rgb[index]! * layer.alpha),
      [255, 255, 255],
    );
  };
  const contrast = (first: number[], second: number[]) => {
    const [dark, light] = [luminance(first), luminance(second)].sort((a, b) => a - b) as [number, number];
    return (light + 0.05) / (dark + 0.05);
  };
  const shell = document.querySelector('[data-admin-shell="true"]')!;
  const texts = [...shell.querySelectorAll("*")].flatMap((element) => {
    const text = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent?.trim()).join("");
    if (!text || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
    return [{ text, ratio: contrast(paint(getComputedStyle(element).color).rgb, backgroundOf(element)) }];
  });
  const sample = shell.appendChild(document.createElement("i"));
  sample.style.cssText = "color: var(--admin-muted); border-left: 1px solid var(--admin-line)";
  const canvas = backgroundOf(document.body);
  const { color, borderLeftColor } = getComputedStyle(sample);
  const measured = {
    background: luminance(canvas) > 0.5 ? "light" : "dark",
    textCount: texts.length,
    hardToRead: texts.filter(({ ratio }) => ratio < 4.5).map(({ text, ratio }) => `${text.slice(0, 20)} ${ratio.toFixed(1)}`),
    mutedText: contrast(paint(color).rgb, canvas),
    line: contrast(paint(borderLeftColor).rgb, canvas),
  };
  sample.remove();
  return measured;
});

/** 운영체제가 정한 강조색으로 지금 있는 메뉴에 표시선을 긋는지 본다. */
const readForcedColorMark = (current: Locator) => current.evaluate((element) => {
  const sample = document.body.appendChild(document.createElement("i"));
  sample.style.color = "Highlight";
  const highlight = getComputedStyle(sample).color;
  sample.remove();
  const { borderLeftColor, borderLeftStyle, borderLeftWidth } = getComputedStyle(element);
  return { matchesHighlight: borderLeftColor === highlight, visible: borderLeftStyle !== "none" && parseFloat(borderLeftWidth) > 0 };
});

// UI·권한 안내 fixture다. 운영 관리자 로그인이나 데이터 변경 성공으로 집계하지 않는다.
// 관리자 앱은 기기의 밝기·고대비 설정을 그대로 따른다.
for (const { name, background, media } of displays) {
  test(`관리자 모바일 탐색과 명령 검색의 포커스·닫기·크기 전환: ${name}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia(media);
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    });
    const dashboardReply = Promise.withResolvers<void>();
    await page.route(isApi, async (route) => {
      const path = new URL(route.request().url()).pathname;
      const user = { id: "ux-admin-fixture", name: "검증용 관리자", email: "ux-admin@example.test", image: null, role: "admin" };
      const session = path === "/api/auth/session";
      const me = path === "/api/admin/me";
      if (path === "/api/admin/dashboard") await dashboardReply.promise;
      await route.fulfill({ status: session || me ? 200 : 503, json: session ? { authenticated: true, user } : me ? user : { error: "의도적인 조회 장애 fixture" } });
    });
    await page.goto(overviewPath, { waitUntil: "domcontentloaded" });
    const shell = page.locator('[data-admin-shell="true"]');
    const dashboard = shell.getByRole("region", { name: "대시보드", exact: true });
    // The shell mounts before the lazy route and its request settle. Exercise the
    // dashboard spinner deliberately, then assert the actual fixture error UI.
    // Sampling while the route skeleton is still mounted misses its painted text.
    try {
      await expect(shell).toBeVisible();
      await expect(dashboard.getByRole("status", { name: "불러오는 중", exact: true })).toBeVisible();
    } finally {
      dashboardReply.resolve();
    }
    const notice = dashboard.locator('[data-admin-notice="true"]');
    await expect(notice.getByRole("heading", { name: /지표를 불러오지 못했어요/ })).toBeVisible();
    await expect(notice.getByRole("button")).toBeEnabled();
    await expect(shell.locator("header [data-admin-environment]")).toBeVisible();
    await expect(shell.locator('header [data-admin-command-trigger]')).toContainText("검색");
    expect(await notice.evaluate((el) => el.getBoundingClientRect().bottom < window.innerHeight)).toBe(true);
    if (background) {
      const painted = await readPaintedColors(page);
      expect(painted.background).toBe(background);
      expect(painted.textCount).toBeGreaterThan(5);
      expect(painted.hardToRead).toEqual([]);
      if (name.startsWith("more-contrast")) {
        expect(painted.mutedText).toBeGreaterThanOrEqual(7);
        expect(painted.line).toBeGreaterThanOrEqual(3);
      }
    }
    const trigger = shell.getByRole("button", { name: "관리자 메뉴 열기", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "관리자 메뉴", exact: true });
    await expect(dialog).toBeVisible();
    if (name === "forced-colors") {
      const current = dialog.locator('[data-admin-route-entry][aria-current="page"]').first();
      expect(await readForcedColorMark(current)).toEqual({ matchesHighlight: true, visible: true });
    }
    const close = dialog.getByRole("button", { name: "관리자 메뉴 닫기", exact: true });
    await expect(close).toBeFocused();
    await close.press("Shift+Tab");
    await expect(dialog.getByRole("link", { name: "사이트", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    const ids = await page.locator("[id]").evaluateAll((elements) => elements.map((element) => element.id));
    expect(new Set(ids).size).toBe(ids.length);
    await page.screenshot({ path: info.outputPath(`admin-mobile-${name}.png`), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("body")).not.toHaveAttribute("data-scroll-locked");
    await page.setViewportSize({ width: 390, height: 844 });
    const exit = shell.getByRole("link", { name: "공개 사이트 열기", exact: true });
    await expect(exit).toBeInViewport();
    await expect(exit).toHaveAttribute("href", "/");
    const exitSize = await exit.boundingBox();
    expect(exitSize?.width).toBeGreaterThanOrEqual(44);
    expect(exitSize?.height).toBeGreaterThanOrEqual(44);
    const command = shell.locator('[data-admin-command-trigger="true"]');
    await expect(command).toHaveAccessibleName(/\S/u);
    const size = await command.boundingBox();
    expect(size?.width).toBeGreaterThanOrEqual(44);
    expect(size?.height).toBeGreaterThanOrEqual(44);
    await command.click();
    const palette = page.getByRole("dialog");
    const input = palette.getByRole("combobox");
    await expect(input).toBeFocused();
    await expect(input).toHaveAccessibleName(/\S/u);
    await expect(input).toHaveAttribute("placeholder", "메뉴나 작업 검색");
    const items = palette.getByRole("option");
    await expect(items.first()).toBeVisible();
    expect(await items.evaluateAll((options) => options.every((el) => el.getBoundingClientRect().height >= 44))).toBe(true);
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(palette.getByRole("button", { name: "명령 팔레트 닫기" })).toBeInViewport();
    await input.fill("로그");
    await expect(palette.getByRole("option", { name: "감사 로그" })).toBeVisible();
    await input.clear();
    await input.press("Shift+Tab");
    await expect(palette.getByRole("button", { name: "명령 팔레트 닫기" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(command).toBeFocused();
    await page.keyboard.press("Control+k");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
    await expect(command).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);
  });
}

test("비로그인 관리자 진입은 접근 안내이고 내부 기능 성공이 아니다", async ({ page }) => {
  await page.route(isApi, (route) => route.fulfill({ status: 200, json: { authenticated: false, user: null } }));
  await page.goto(overviewPath);
  await expect(page.locator('[data-admin-access-state="guest"]')).toBeVisible();
  await expect(page.locator('[data-admin-shell="true"]')).toHaveCount(0);
});

test("관리자 목록을 읽지 못하면 빈 목록 안내를 숨기고, 다시 읽은 뒤에만 결과를 표시한다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
  });
  const user = { id: "admin-list-fixture", name: "검증용 관리자", email: "list@example.test", image: null, role: "admin" };
  let loaded = false;
  const queries: (string | null)[] = [];
  await page.route(isApi, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/auth/session") return route.fulfill({ json: { authenticated: true, user } });
    if (path === "/api/admin/me") return route.fulfill({ json: user });
    if (path === "/api/admin/creator-support/applications") {
      queries.push(url.searchParams.get("status"));
      if (loaded) return route.fulfill({ json: { items: [], payout: { ready: false, disabledReason: null } } });
    }
    if (loaded && path === "/api/admin/audit-logs") return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 503, json: { error: "목록 조회 실패" } });
  });
  for (const [path, empty] of [
    ["/admin/engagement/announcements/", "등록된 공지사항이나 배너가 없어요."],
    ["/admin/growth/promotions/", "발급된 프로모션 쿠폰이 없어요."],
    ["/admin/security/access/", "현재 등록된 차단 IP가 없어요."],
    ["/admin/security/audit/", "기록된 감사 로그가 없어요."],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("alert").filter({ hasText: "목록 조회 실패" }).first()).toBeVisible();
    await expect(page.getByText(empty, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "다시 시도", exact: true }).first()).toBeVisible();
  }
  loaded = true;
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page.getByText("기록된 감사 로그가 없어요.")).toBeVisible();
  await expect(page.getByText("목록 조회 실패")).toHaveCount(0);

  loaded = false;
  await page.goto("/admin/monetization/creator-support/");
  await expect(page.getByRole("alert").filter({ hasText: "목록 조회 실패" })).toBeVisible();
  await expect(page.getByText("지급대행 비활성")).toHaveCount(0);
  await expect(page.getByRole("status", { name: "불러오는 중" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "접수", exact: true })).toHaveAttribute("aria-pressed", "true");
  loaded = true;
  const reviewing = page.getByRole("button", { name: "심사 중", exact: true });
  await reviewing.click();
  await expect(reviewing).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("조건에 맞는 지원 신청이 없어요.")).toBeVisible();
  expect(queries.at(-1)).toBe("reviewing");
  await expect(page.getByText("지급대행 비활성")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

// Temporary session infrastructure errors are recoverable without exposing cached admin UI.
for (const width of [1440, 390]) {
  test(`세션 조회 장애에서 관리자 대시보드 재진입: ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    });
    const user = { id: "recovery-fixture", name: "검증용 관리자", email: "fixture@example.test", role: "admin" };
    let sessionUnavailable = true;
    let adminReads = 0;
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route(isApi, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/auth/session") {
        return await route.fulfill(sessionUnavailable
          ? { status: 503, json: { message: "temporary fixture failure" } }
          : { status: 200, json: { authenticated: true, user } });
      }
      if (path.startsWith("/api/admin/")) adminReads++;
      if (path === "/api/admin/me") return await route.fulfill({ json: user });
      if (path === "/api/admin/dashboard") return await route.fulfill({ json: {
        updatedAt: "2027-01-01T00:00:00.000Z",
        users: { total: 7, activeLast7d: 3, activeLast30d: 4, admins: 1, creators: 2 },
        community: { fanPosts: 1, fanReplies: 2, reviewReplies: 3, reviews: 4, userActivity: 5 },
        monetization: { planCount: 2, activePlanCount: 1, campaignCount: 3, revenuePendingCents: 100, revenuePaidCents: 200, pendingEvents: 1, periodDays: 30 },
      } });
      if (path === "/api/admin/reports" || path === "/api/admin/announcements") return await route.fulfill({ json: { items: [] } });
      if (path === "/api/admin/system/health") return await route.fulfill({ json: { status: "ok" } });
      return await route.fulfill({ status: 503, json: { message: "fixture unavailable" } });
    });
    await page.goto(overviewPath, { waitUntil: "domcontentloaded" });
    const error = page.locator('[data-admin-access-state="error"]');
    await expect(error.getByText(/HTTP 503/)).toBeVisible();
    const shell = page.locator('[data-admin-shell="true"]');
    await expect(shell).toHaveCount(0);
    expect(adminReads).toBe(0);
    sessionUnavailable = false;
    await error.getByRole("button", { name: "다시 시도" }).click();
    await expect(shell).toBeVisible();
    await expect(shell.getByRole("region", { name: "대시보드", exact: true }).getByText("7", { exact: true })).toBeVisible();
    expect(adminReads).toBeGreaterThanOrEqual(5);
    expect(pageErrors).toEqual([]);
  });
}

// Read-only operators need the same accounting information, not denied write affordances.
for (const { role, width, empty } of [
  { role: "operator", width: 1440, empty: false },
  { role: "operator", width: 390, empty: true },
  { role: "admin", width: 390, empty: false },
]) {
  test(`플랜·멤버십 변경 권한 안내: ${role} ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    });
    const user = { id: "fixture-staff", name: "검증 계정", email: "fixture@example.test", role };
    const mutations: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route(isApi, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== "GET") {
        mutations.push(path);
        return await route.fulfill({ status: 403, json: { message: "no real mutations in this fixture" } });
      }
      if (path === "/api/auth/session") return await route.fulfill({ json: { authenticated: true, user } });
      if (path === "/api/admin/me") return await route.fulfill({ json: user });
      if (path === "/api/admin/plans") return await route.fulfill({ json: { items: empty ? [] : [
        { id: "fixture-plan", code: "FIXTURE", name: "검증용 요금제", description: "", intervalDays: 30, priceCents: 0, currency: "KRW", perks: [], isActive: true },
      ] } });
      if (path === "/api/admin/membership/policy") return await route.fulfill({ json: {
        economy: { mode: "free", paymentsEnabled: false, studioCreditsEnabled: false, membershipCreditsEnabled: false, creditPurchasesEnabled: false },
        plans: [], activityRewards: [], overrides: [{ key: "fixture-override", value: 1, active: true }],
      } });
      if (path === "/api/admin/membership/paid-operations") return await route.fulfill({ json: { paidOperationsEnabled: false } });
      if (path === "/api/admin/membership/users/fixture-reader") return await route.fulfill({ json: {
        membership: { planId: "free", grants: [] },
        wallet: { points: { available: 123, lifetimeGranted: 123, lifetimeSpent: 0 }, studioCredits: { available: 0, lifetimeGranted: 0, lifetimeSpent: 0 } },
        levels: { creatorLevel: "new", sellerLevel: "none", trustLevel: "new", trustScore: 0 },
      } });
      return await route.fulfill({ json: { items: [] } });
    });
    await page.goto("/admin/monetization/plans", { waitUntil: "domcontentloaded" });
    const shell = page.locator('[data-admin-shell="true"]');
    await expect(shell).toBeVisible();
    if (!empty) await expect(shell.getByText("검증용 요금제")).toBeVisible();
    const toggle = shell.getByRole("switch", { name: "유료 운영 켜기" });
    await expect(toggle).toBeVisible();
    await expect(shell.getByText("fixture-override")).toBeVisible();
    await shell.getByPlaceholder("사용자 ID", { exact: true }).fill("fixture-reader");
    await shell.getByRole("button", { name: "조회", exact: true }).click();
    await expect(shell.getByText("123 P")).toBeVisible();
    const mutationsLabels = ["새 플랜", "수정", "반영", "부여", "등급 저장", "정책 저장"];
    if (role === "operator") {
      for (const label of mutationsLabels) {
        await expect.soft(shell.getByRole("button", { name: label, exact: true })).toHaveCount(0, { timeout: 500 });
      }
      await expect.soft(toggle).toBeDisabled({ timeout: 500 });
      await expect.soft(shell.getByText(/읽기 전용/).first()).toBeVisible({ timeout: 500 });
    } else {
      for (const label of mutationsLabels) {
        await expect(shell.getByRole("button", { name: label, exact: true })).toBeEnabled();
      }
      await expect(toggle).toBeEnabled();
      await shell.getByRole("button", { name: "새 플랜", exact: true }).click();
      await expect(shell.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
    }
    expect(mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

for (const role of ["operator", "admin"] as const) {
  test(`서비스 설정·보안 변경 권한: ${role}`, async ({ page }) => {
    await page.setViewportSize({ width: role === "operator" ? 390 : 1440, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    });
    const user = { id: "fixture-staff", name: "검증 계정", email: "fixture@example.test", role };
    const restrictedRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route(isApi, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== "GET" || path === "/api/admin/benchmark") {
        restrictedRequests.push(path);
        return await route.fulfill({ status: 403, json: { message: "fixture forbids every protected request" } });
      }
      if (path === "/api/auth/session") return await route.fulfill({ json: { authenticated: true, user } });
      if (path === "/api/admin/me") return await route.fulfill({ json: user });
      if (path === "/api/admin/config") return await route.fulfill({ json: {
        monetizationEnabled: false, showCovers: true, showPricing: true,
        showAvailability: true, showSynopsis: true, showRelatedInfo: true,
      } });
      if (path === "/api/admin/membership/paid-operations") return await route.fulfill({ json: { paidOperationsEnabled: false } });
      if (path === "/api/admin/security/ip-rules") return await route.fulfill({ json: { items: [
        { id: "fixture-ip", ipAddress: "198.51.100.9", reason: "synthetic", action: "BLOCK", createdAt: "2027-01-01T00:00:00Z" },
      ] } });
      return await route.fulfill({ status: 503, json: { message: "unrelated fixture unavailable" } });
    });
    await page.goto("/admin/platform/operations", { waitUntil: "domcontentloaded" });
    const shell = page.locator('[data-admin-shell="true"]');
    await expect(shell).toBeVisible();
    const switches = ["광고형 수익화 토글", "표지 이미지", "가격 비교(추정)", "플랫폼 유통 '어디서 봐'", "시놉시스 원문", "관련 정보 링크"];
    for (const name of switches) {
      const control = shell.getByRole("switch", { name, exact: true });
      if (role === "operator") await expect.soft(control).toBeDisabled({ timeout: 1000 });
      else await expect(control).toBeEnabled();
    }
    const benchmark = shell.getByRole("button", { name: "벤치마크 실행", exact: true });
    if (role === "operator") {
      await expect.soft(benchmark).toBeDisabled({ timeout: 1000 });
      await expect.soft(shell.getByText(/읽기 전용: 서비스 설정/)).toBeVisible({ timeout: 1000 });
    } else await expect(benchmark).toBeEnabled();

    await page.goto("/admin/security/access", { waitUntil: "domcontentloaded" });
    await expect(shell.getByText("198.51.100.9")).toBeVisible();
    const securityActions = ["전체 세션 즉시 강제 만료", "차단 IP 등록", "이 IP 차단 규칙을 해제할까요?"];
    for (const name of securityActions) {
      const control = shell.getByRole("button", { name, exact: true });
      if (role === "operator") await expect.soft(control).toHaveCount(0, { timeout: 1000 });
      else await expect(control).toBeEnabled();
    }
    if (role === "operator") {
      await expect.soft(shell.getByText(/읽기 전용: 접근 제어/)).toBeVisible({ timeout: 1000 });
    } else {
      await shell.getByRole("button", { name: "차단 IP 등록", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    expect(restrictedRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

for (const role of ["operator", "admin"] as const) {
  test(`프로모션·공지·펀딩 변경 권한 안내: ${role}`, async ({ page }) => {
    await page.setViewportSize({ width: role === "operator" ? 390 : 1440, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    });
    const user = { id: "fixture-publishing", name: "검증 계정", email: "fixture@example.test", role };
    const mutations: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route(isApi, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== "GET") {
        mutations.push(path);
        return await route.fulfill({ status: 403, json: { message: "fixture denies all writes" } });
      }
      if (path === "/api/auth/session") return await route.fulfill({ json: { authenticated: true, user } });
      if (path === "/api/admin/me") return await route.fulfill({ json: user });
      if (path === "/api/admin/promos") return await route.fulfill({ json: { items: [{ id: "promo", code: "FIXTURE20", discountType: "percent", discountValue: 20, maxUses: 10, usedCount: 1, isActive: true, expiresAt: null, createdAt: "2027-01-01T00:00:00Z" }] } });
      if (path === "/api/admin/announcements") return await route.fulfill({ json: { items: [{ id: "notice", title: "검증용 공지", content: "읽을 수 있는 공지", level: "info", placement: "top_banner", targetRole: "all", isActive: true, startsAt: null, endsAt: null, createdAt: "2027-01-01T00:00:00Z" }] } });
      if (path === "/api/admin/campaigns") return await route.fulfill({ json: { items: [{ id: "fund", creatorId: "fixture", titleId: null, planId: null, title: "검증용 펀딩", description: "펀딩 설명", targetAmountCents: 100000, raisedAmountCents: 25000, isActive: true, startsAt: null, endsAt: null, creatorName: "검증", creatorEmail: null, planName: null, planCode: null }] } });
      return await route.fulfill({ json: { items: [] } });
    });
    for (const fixture of [
      { path: "/admin/growth/promotions", content: "FIXTURE20", actions: ["새 프로모션 코드 발급", "쿠폰 비활성화", "이 프로모션 쿠폰을 삭제할까요?" ] },
      { path: "/admin/engagement/announcements", content: "검증용 공지", actions: ["새 공지 만들기", "수정", "복제", "활성화", "삭제"] },
      { path: "/admin/monetization/funding", content: "검증용 펀딩", actions: ["새 캠페인", "수정", "이 캠페인을 삭제할까요?"] },
    ]) {
      await page.goto(fixture.path, { waitUntil: "domcontentloaded" });
      const shell = page.locator('[data-admin-shell="true"]');
      await expect(shell.getByText(fixture.content, { exact: true })).toBeVisible();
      if (role === "operator") await expect(shell.getByText(/읽기 전용:/)).toBeVisible();
      else await expect(shell.getByText(/읽기 전용:/)).toHaveCount(0);
      for (const name of fixture.actions) {
        const control = shell.getByRole("button", { name, exact: true });
        if (role === "operator") await expect.soft(control).toHaveCount(0, { timeout: 1000 });
        else await expect.soft(control).toBeEnabled({ timeout: 1000 });
      }
    }
    expect(mutations).toEqual([]);
    expect(errors).toEqual([]);
  });
}

for (const role of ["operator", "admin"] as const) {
  test(`수익·판매자 정산 변경 권한 안내: ${role}`, async ({ page }) => {
    await page.setViewportSize({ width: role === "operator" ? 390 : 1440, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    });
    const user = { id: "fixture-ledger", name: "검증 계정", email: "fixture@example.test", role };
    const mutations: string[] = [];
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const settlements = ["requested", "approved", "on_hold"].map((status) => ({
      id: status, sellerId: "s-" + status, period: "2026-12", status, statusLabel: status, inProgress: true,
      orderCount: 1, grossAmountKrw: 1000, platformFeeKrw: 100, netAmountKrw: 900, feeRateNumerator: 10, feeRateDenominator: 100,
      currency: "KRW", requestedAt: null, approvedAt: null, paidAt: null, heldAt: null, holdReason: "", payoutReference: "", adminNote: "", reviewedBy: null,
      createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z",
    }));
    await page.route(isApi, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== "GET") {
        mutations.push(path);
        return await route.fulfill({ status: 403, json: { message: "fixture denies all writes" } });
      }
      if (path === "/api/auth/session") return await route.fulfill({ json: { authenticated: true, user } });
      if (path === "/api/admin/me") return await route.fulfill({ json: user });
      if (path === "/api/admin/marketplace/settlements") return await route.fulfill({ json: { items: settlements } });
      if (path === "/api/admin/marketplace/settlements/requested") return await route.fulfill({ json: { settlement: settlements[0], refundDetected: false, items: [] } });
      if (path === "/api/admin/revenue") return await route.fulfill({ json: {
        summary: { pendingAmountCents: 100, approvedAmountCents: 100, paidAmountCents: 100, rejectedAmountCents: 0, revokedAmountCents: 0, pendingEvents: 1, approvedEvents: 1, paidEvents: 1, rejectedEvents: 0, revokedEvents: 0, totalEvents: 3 },
        plans: [], generatedAt: "2027-01-01T00:00:00Z",
        events: ["pending", "approved", "paid"].map((status) => ({ id: status, status, kind: "plan", amountCents: 100, currency: "KRW", planId: null, campaignId: null, payerId: "p-" + status, recipientId: "seller", reviewNote: null, settledAt: null, createdAt: "2027-01-01T00:00:00Z" })),
      } });
      return await route.fulfill({ status: 503, json: { message: "fixture unavailable" } });
    });
    await page.goto("/admin/monetization/revenue", { waitUntil: "domcontentloaded" });
    const shell = page.locator('[data-admin-shell="true"]');
    await expect(shell.getByText("s-requested", { exact: true })).toBeVisible();
    await expect(shell.getByText("p-pending → seller", { exact: true })).toBeVisible();
    if (role === "operator") {
      await expect.soft(shell.getByText(/읽기 전용: 수익 장부/)).toBeVisible({ timeout: 1000 });
      await expect.soft(shell.getByText(/읽기 전용: 판매자 정산/)).toBeVisible({ timeout: 1000 });
    }
    const generate = shell.getByRole("button", { name: "월 정산 생성" });
    if (role === "operator") await expect.soft(generate).toHaveCount(0, { timeout: 1000 });
    else await expect.soft(generate).toBeEnabled();
    for (const [rowText, names] of [
      ["s-requested", ["승인", "반려", "보류"]],
      ["s-approved", ["지급 완료", "반려", "보류"]],
      ["s-on_hold", ["보류 해제"]],
      ["p-pending → seller", ["승인", "반려"]],
      ["p-approved → seller", ["지급 완료 처리", "취소"]],
      ["p-paid → seller", ["정산완료"]],
    ] as const) {
      const row = shell.getByRole("row").filter({ hasText: rowText });
      for (const name of names) {
        const action = row.getByRole("button", { name, exact: true });
        if (role === "operator") await expect.soft(action).toHaveCount(0, { timeout: 1000 });
        else await expect.soft(action).toBeEnabled({ timeout: 1000 });
      }
    }
    await shell.getByRole("row").filter({ hasText: "s-requested" }).getByRole("button", { name: "상세 보기" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    expect(mutations).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

for (const scenario of ["operator", "admin", "settings-unavailable", "orders-unavailable"] as const) {
  test(`결제 설정·가격·환불 권한 및 독립 조회: ${scenario}`, async ({ page }) => {
    const role = scenario === "admin" ? "admin" : "operator";
    await page.setViewportSize({ width: role === "operator" ? 390 : 1440, height: 844 });
    await page.addInitScript(() => localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 })));
    const user = { id: "fixture-commerce", name: "검증 계정", email: "fixture@example.test", role };
    const writes: string[] = [];
    let settingsReads = 0, ordersReads = 0;
    const pageErrors: string[] = [];
    let settingsUnavailable = scenario === "settings-unavailable";
    let ordersUnavailable = scenario === "orders-unavailable";
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route(isApi, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== "GET") {
        writes.push(path);
        return await route.fulfill({ status: 403, json: { message: "fixture denies all writes" } });
      }
      if (path === "/api/auth/session") return await route.fulfill({ json: { authenticated: true, user } });
      if (path === "/api/admin/me") return await route.fulfill({ json: user });
      if (path === "/api/admin/commerce/settings") {
        settingsReads++;
        return await route.fulfill(settingsUnavailable
        ? { status: 503, json: { message: "fixture settings unavailable" } }
        : { json: { operationMode: "free", provider: "mock", defaultMarketPriceKrw: 1200, paymentMethods: ["card"], freePolicyNotice: "fixture free policy", paidPolicyNotice: "fixture paid policy", termsVersion: "fixture-v1", providerMode: null, checkoutEnabled: false, disabledReason: null } });
      }
      if (path === "/api/admin/commerce/orders") {
        ordersReads++;
        return await route.fulfill(ordersUnavailable
        ? { status: 503, json: { message: "fixture ledger unavailable" } }
        : { json: { items: [{ orderId: "order-fixture", productType: "market-resource", productId: "seller/fixture", resourceId: "res-fixture", productName: "검증용 소재", amount: 1500, balanceAmount: 1500, currency: "KRW", provider: "studio_credit", providerMode: "live", status: "DONE", method: "studio_credit", receiptUrl: "", approvedAt: "2027-01-01T00:00:00Z", canceledAt: null, creditAmount: 150, refundedCredits: 0 }] } });
      }
      return await route.fulfill({ status: 503, json: { message: "other fixture unavailable" } });
    });
    await page.goto("/admin/monetization/revenue", { waitUntil: "domcontentloaded" });
    const shell = page.locator('[data-admin-shell="true"]');
    if (settingsUnavailable) {
      await expect.soft(shell.getByText("fixture settings unavailable", { exact: true })).toBeVisible({ timeout: 2000 });
      await expect.soft(shell.getByText("검증용 소재", { exact: true })).toBeVisible({ timeout: 2000 });
      settingsUnavailable = false;
      await shell.getByRole("button", { name: "다시 시도", exact: true }).first().click();
    }
    if (ordersUnavailable) {
      await expect.soft(shell.getByText(/결제 내역을 불러오지 못했어요/)).toBeVisible({ timeout: 2000 });
      await expect.soft(shell.getByLabel("정책 버전", { exact: true })).toHaveValue("fixture-v1", { timeout: 2000 });
      ordersUnavailable = false;
      await shell.getByRole("button", { name: "다시 시도", exact: true }).first().click();
    }
    await expect(shell.getByText("검증용 소재", { exact: true })).toBeVisible();
    await expect(shell.getByLabel("정책 버전", { exact: true })).toHaveValue("fixture-v1");
    const controls = [
      shell.getByRole("button", { name: "운영 설정 저장", exact: true }),
      shell.getByRole("button", { name: "무료 운영", exact: true }),
      shell.getByRole("button", { name: "유료 운영", exact: true }),
      shell.getByLabel("정책 버전", { exact: true }),
      shell.getByRole("combobox", { name: "결제 제공사", exact: true }),
      shell.getByLabel("마켓 기본 가격 (KRW)", { exact: true }),
      shell.getByLabel("리소스 릴리스 ID", { exact: true }),
    ];
    if (role === "operator") {
      await expect.soft(shell.getByText(/읽기 전용: 결제/)).toBeVisible({ timeout: 1000 });
      for (const control of controls) await expect.soft(control).toBeDisabled({ timeout: 1000 });
      await expect.soft(shell.getByRole("button", { name: "전액 환불", exact: true })).toHaveCount(0, { timeout: 1000 });
    } else {
      for (const control of controls) await expect.soft(control).toBeEnabled({ timeout: 1000 });
      await shell.getByLabel("리소스 릴리스 ID", { exact: true }).fill("res-fixture");
      await expect(shell.getByRole("button", { name: "가격 저장", exact: true })).toBeEnabled();
      await shell.getByRole("button", { name: "전액 환불", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
    }
    expect(settingsReads).toBe(scenario === "settings-unavailable" ? 2 : 1);
    expect(ordersReads).toBe(scenario === "orders-unavailable" ? 2 : 1);
    expect(writes).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}
