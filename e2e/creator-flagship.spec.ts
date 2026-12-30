import { GUEST_SESSION_KEY } from "../apps/web/src/domains/auth/public/session/guest-session";
import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../apps/web/src/domains/creator/project/project-library-store";
import {
  STUDIO_BETA_NOTICE_REVISION,
  STUDIO_BETA_NOTICE_STORAGE_KEY,
} from "../apps/web/src/domains/creator/workspace/beta-notice-storage";
import { STUDIO_START_GATEWAY_HREF } from "../apps/web/src/domains/creator/workspace/start-entry";
import { WORKSPACE_TOUR_STORAGE_KEY } from "../apps/web/src/domains/creator/workspace/studio-workspace-tour-state";
import { CREATOR_EXPERIENCE_STORAGE_KEY } from "../apps/web/src/shared/lib/creator-experience-mode";
import { assertStudioWorkspaceHome } from "../scripts/lib/studio-workspace-browser-contract.mjs";

import { expect, test } from "./fixtures/non-studio-test";
import { capturePageEvidence } from "./helpers/capture-page-evidence";

import type { Page } from "@playwright/test";

const THEME_STORAGE_KEY = "toonstudio-theme";
const CREATOR_INTENT_DESTINATIONS = [
  "/story-lab",
  "/create",
  "/studio/bg3d",
  "/studio/assets",
  "/production",
  "/studio/publish",
];

/**
 * 작업 홈(/home)은 로그인하지 않았고 게스트도 아니면 환영 게이트를 먼저 보여 준다.
 * 홈의 실제 내비게이션·상태 바를 검증하는 테스트는 의도적으로 고른 게스트 신원을 심고 시작한다.
 */
async function seedGuestSession(page: Page) {
  await page.addInitScript(({ key, tourKey }) => {
    localStorage.setItem(key, JSON.stringify({ id: "guest_e2e-creator-flagship", createdAt: Date.now() }));
    // 첫 방문 스포트라이트 투어는 활성인 동안 포커스를 카드로 옮기는 것이 설계다(전용 단위 테스트가 검증).
    // 이 테스트는 닫은 패널이 호출 버튼으로 포커스를 돌려주는 계약을 보므로 투어를 완료 상태로 둔다.
    localStorage.setItem(tourKey, "done");
  }, { key: GUEST_SESSION_KEY, tourKey: WORKSPACE_TOUR_STORAGE_KEY });
}

/** 사이트 공통 컨트롤 높이 바닥이 데스크톱 값(2.5rem)으로 바뀌는 폭(sitewide-visual-ux.css). 그 아래가 44px 터치 영역 계약의 대상이다. */
const DESKTOP_CONTROL_FLOOR_WIDTH = 768;

/**
 * 작업 우선 진입(/studio 첫 작품 블록 — 지운 로비를 대신한다)이 좁은 화면과 노트북 폭에서 잘리거나 쪼개져 읽기 어려운 곳을 실제 치수로 모은다.
 * 입력칸의 고유 폭이 히어로 열을 넓혀 오른쪽 조작이 카드 밖으로 잘렸던 결함과, 빠른 시작 카드의 글 열이 좁아
 * 제목이 글자 단위로 쪼개졌던 결함을 그대로 잡는다.
 * (가시성만 보는 toBeVisible 은 조상의 overflow 로 잘린 요소도 "보임"으로 판정하므로 경계를 직접 비교한다.)
 * 라이브러리가 늦게 채워져 밀도(full/compact)가 바뀌는 순간을 재지 않도록 호출부가 문제 목록이 빌 때까지 다시 잰다.
 */
async function collectStudioLobbyProblems(page: Page, width: number): Promise<string[]> {
  const lobby = page.locator('[data-studio-first-work="true"]');
  const frame = await lobby.boundingBox();
  if (!frame) return ["첫 작품 블록 경계를 측정하지 못했습니다."];
  const problems: string[] = [];
  if (frame.x < -1) problems.push("로비가 왼쪽으로 넘칩니다.");
  if (frame.x + frame.width > width + 1) problems.push("로비가 화면 오른쪽으로 넘칩니다.");

  // 로비 안의 모든 조작 요소(링크·버튼·입력)는 로비 경계 안에 있고, 휴대폰·태블릿 세로 폭에서는 44px 이상의 터치 영역을 가진다.
  const controls = await lobby.locator("a:visible, button:visible, input:visible").evaluateAll((nodes) => nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    const label = node.getAttribute("aria-label") ?? node.getAttribute("placeholder") ?? node.textContent ?? "";
    return { label: label.trim().slice(0, 30), left: rect.left, right: rect.right, height: rect.height };
  }));
  if (controls.length === 0) problems.push("조작 요소가 없습니다(첫 작품 블록이 다 그려지지 않았습니다).");
  for (const control of controls) {
    if (control.left < frame.x - 1) problems.push(`${control.label}: 왼쪽 경계 밖으로 잘렸습니다.`);
    if (control.right > frame.x + frame.width + 1) problems.push(`${control.label}: 오른쪽 경계 밖으로 잘렸습니다.`);
    if (width < DESKTOP_CONTROL_FLOOR_WIDTH && control.height < 43.5) {
      problems.push(`${control.label}: 터치 영역이 44px 미만입니다(${Math.round(control.height)}px).`);
    }
  }

  // 화면에 표시하는 제목만 줄바꿈을 잰다. 스크린 리더 전용 제목은 아래의 역할·이름 검사에서 확인한다.
  // 줄 수만으로는 "스튜디오"가 "스튜디/오"로 끊긴 두 줄짜리를 놓치므로 어절마다 글자 범위가 한 줄에 놓였는지도 잰다.
  const titles = await lobby.locator("#studio-library-first-work-title:not(.sr-only)").evaluateAll((nodes) => nodes.map((node) => {
    const lineHeight = Number.parseFloat(getComputedStyle(node).lineHeight);
    const brokenWords: string[] = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      for (const match of (text.textContent ?? "").matchAll(/\S+/gu)) {
        const start = match.index;
        if (start === undefined) continue;
        const range = document.createRange();
        range.setStart(text, start);
        range.setEnd(text, start + match[0].length);
        const rows = new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)));
        if (rows.size > 1) brokenWords.push(match[0]);
      }
    }
    return {
      title: node.textContent ?? "",
      lines: Math.round(node.getBoundingClientRect().height / (Number.isFinite(lineHeight) ? lineHeight : 18)),
      brokenWords,
    };
  }));
  for (const { title, lines, brokenWords } of titles) {
    if (lines > 2) problems.push(`${title}: 제목이 ${lines}줄로 쪼개졌습니다.`);
    if (brokenWords.length > 0) problems.push(`${title}: 어절이 줄 중간에서 끊겼습니다(${brokenWords.join(", ")}).`);
  }
  return problems;
}

function themeEnvelope() {
  return JSON.stringify({
    state: { preference: "light", studioPreference: "inherit", theme: "light" },
    version: 0,
  });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({
    language,
    themeKey,
    theme,
    creatorExperienceKey,
    betaNoticeKey,
    betaNoticeRevision,
  }) => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: language }, version: 0 }));
    localStorage.setItem(themeKey, theme);
    localStorage.setItem(creatorExperienceKey, JSON.stringify({ mode: "classic" }));
    localStorage.setItem(betaNoticeKey, betaNoticeRevision);
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, {
    language: "ko",
    themeKey: THEME_STORAGE_KEY,
    theme: themeEnvelope(),
    creatorExperienceKey: CREATOR_EXPERIENCE_STORAGE_KEY,
    betaNoticeKey: STUDIO_BETA_NOTICE_STORAGE_KEY,
    betaNoticeRevision: STUDIO_BETA_NOTICE_REVISION,
  });

  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (/\/auth\/session$/u.test(pathname)) {
      await route.fulfill({ status: 200, json: { authenticated: false, user: null } });
      return;
    }
    await route.fulfill({ status: 503, json: { message: "Deliberate offline fixture" } });
  });
});

for (const width of [320, 390, 820, 1440]) {
  test(`studio-first home keeps real navigation and accessible controls at ${width}px`, async ({ page }, testInfo) => {
    await seedGuestSession(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/home", { waitUntil: "domcontentloaded" });
    await assertStudioWorkspaceHome(page);
    await capturePageEvidence(page, testInfo, `studio-workspace-${width}`);
  });
}

async function assertIntroductionActions(page: Page, width: number) {
  const home = page.locator('[data-home-view="introduction"]');
  const stage = home.locator("[data-stage-cut]");
  const slider = stage.getByRole("slider", { name: "제작 단계", exact: true });
  await slider.press("Home");
  await expect(stage.getByRole("link", { name: "기획 열기", exact: true })).toHaveAttribute("href", "/story-lab");
  await slider.press("End");
  const primaryAction = stage.getByRole("link", { name: "연재 열기", exact: true });
  await expect(primaryAction).toBeVisible();
  await expect(primaryAction).toHaveAttribute("href", "/production");

  const more = stage.getByRole("button", { name: "더보기", exact: true });
  await more.press("Enter");
  const overlay = width < 768 ? page.getByRole("dialog", { name: "더보기", exact: true }) : page.getByRole("menu");
  for (const [name, href] of [["새 작품", "/create"], ["내 작업", "/studio"], ["제품 투어", "/product-tour"]]) {
    const entry = overlay.getByRole(width < 768 ? "link" : "menuitem", { name, exact: true });
    await expect(entry).toBeVisible();
    await expect(entry).toHaveAttribute("href", href);
  }
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();
  await expect(more).toBeFocused();

  const practice = home.getByText("연습·도움", { exact: true });
  await expect(home.locator("#creator-tour")).toBeHidden();
  await practice.press("Enter");
  await expect(home.locator("#creator-tour")).toBeVisible();
  return primaryAction;
}

for (const width of [320, 390, 820, 1440]) {
  test(`studio introduction stays readable and unclipped at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/about/studio", { waitUntil: "domcontentloaded" });
    const home = page.locator('[data-creator-experience="all-in-one-studio-v3"]');

    await expect(home).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toContainText("첫 컷부터 연재까지.");
    const primaryAction = await assertIntroductionActions(page, width);
    // 소개는 탭 없이 한 번에 읽히는 서사다. 둘러보기 예시 편집기는 서사 아래에 바로 놓인다.
    await expect(page.getByRole("tablist")).toHaveCount(0);
    const tour = home.locator("#creator-tour");
    await tour.scrollIntoViewIfNeeded();
    await expect(tour.locator(".isw")).toBeVisible();
    await expect(tour.getByRole("group", { name: "작업실 영역 고르기" }).getByRole("button")).toHaveCount(5);

    // '바로 시작' 섹션: 시작 선택기가 모든 시작점으로 이어진다.
    const intentCards = home.locator("#creator-start .cf-intent-visual-nav a");
    await expect(intentCards).toHaveCount(CREATOR_INTENT_DESTINATIONS.length);
    expect(await intentCards.evaluateAll((links) => links.map((link) => link.getAttribute("href"))))
      .toEqual(CREATOR_INTENT_DESTINATIONS);
    await intentCards.first().focus();
    await expect(intentCards.first()).toBeFocused();

    // 소개 흐름의 이전·다음.
    await expect(home.locator('a[rel="prev"][href="/about"]')).toBeVisible();
    await expect(home.locator('a[rel="next"][href="/about/workflow"]')).toBeVisible();

    const hasNoHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(hasNoHorizontalOverflow).toBe(true);

    if (width <= 820) {
      const actionBox = await primaryAction.boundingBox();
      expect(actionBox).not.toBeNull();
      expect(actionBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    const header = page.locator('[data-site-chrome="header"]');
    // The bottom navigation owns the menu below the shared 1180px breakpoint.
    const menuTrigger = width < 1180
      ? page.getByRole("navigation", { name: "빠른 이동", exact: true }).getByRole("button", { name: "전체 메뉴", exact: true })
      : header.getByRole("button", { name: "전체 메뉴", exact: true });
    await menuTrigger.click();
    const menu = page.getByRole("dialog", { name: "전체 메뉴", exact: true });
    await expect(menu).toBeVisible();
    await menu.getByRole("searchbox", { name: "어떤 작업을 찾으세요?", exact: true }).fill("알림");
    const notifications = menu.locator(".site-menu-results").getByRole("link", { name: "알림 센터", exact: true });
    await expect(notifications).toBeVisible();
    await expect(notifications).toHaveAttribute("href", "/notifications");
    const notificationBox = await notifications.boundingBox();
    expect(notificationBox).not.toBeNull();
    expect(notificationBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(notificationBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await notifications.focus();
    await expect(notifications).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(menuTrigger).toBeFocused();
    await expect(page).toHaveURL(/\/about\/studio$/u);
    // 지연 로드된 알림·인증 컨트롤과 전체 메뉴가 작은 화면의 헤더 액션을 잘라서는 안 된다.
    const headerActions = header.locator(':scope > div').first().locator('button:visible, a:visible');
    for (const action of await headerActions.all()) {
      const box = await action.boundingBox();
      if (!box) continue;
      expect(box.x, "헤더 액션이 왼쪽으로 넘치면 안 됩니다.").toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width, "헤더 액션이 오른쪽으로 넘치면 안 됩니다.").toBeLessThanOrEqual(width + 1);
    }
    await capturePageEvidence(page, testInfo, `all-in-one-home-${width}`);
    expect(pageErrors).toEqual([]);
  });
}

test("task-first search opens the global command palette without losing the query", async ({ page }) => {
  await seedGuestSession(page);
  // 비로그인 /home에는 머리 검색이 없다. 공개 머리의 검색 단추로 연다.
  await page.goto("/about/studio");
  await page.locator("header").getByRole("button", { name: /^검색 ⌘K/u }).click();
  const palette = page.getByRole("dialog", { name: /^(통합 검색|Search)$/u });
  await expect(palette).toBeVisible();
  const search = palette.getByRole("combobox");
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  const query = "비 오는 교실 배경";
  await search.fill(query);
  await expect(search).toHaveValue(query);
  const titles = palette.getByRole("tab", { name: /^(작품|Titles)(?:\s*@)?$/u });
  await titles.click();
  await expect(titles).toHaveAttribute("aria-selected", "true");
  await expect(search).toHaveValue(query);
  await expect(search).toBeFocused();
});

test("the front door exposes planning, 2D, 3D, assets, collaboration and publishing", async ({ page }) => {
  await page.goto("/about/studio");
  const home = page.locator('[data-creator-experience="all-in-one-studio-v3"]');

  await assertIntroductionActions(page, page.viewportSize()?.width ?? 1280);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(home.locator("#creator-start .cf-intent-visual-nav a")).toHaveCount(CREATOR_INTENT_DESTINATIONS.length);
  for (const destination of CREATOR_INTENT_DESTINATIONS) {
    await expect(home.locator(`#creator-start .cf-intent-visual-nav a[href="${destination}"]`)).toBeVisible();
  }
  await expect(home.locator("#creator-support a[href]").first()).toBeVisible();
  await expect(home).not.toContainText("그림은 익숙한 도구에서");
  await expect(home).not.toContainText("기존 드로잉 도구 그대로");
});

test("legacy section links open the matching section without tabs", async ({ page }) => {
  // 탭은 의도적으로 없앴다(소개 서사로 재구성). 예전 섹션 주소(#creator-*)는 막다른 길 없이
  // 해당 섹션 제목으로 이동하고 포커스를 줘야 한다.
  const cases = [
    { hash: "#creator-support", heading: "#creator-support-title" },
    { hash: "#creator-flow", heading: "#creator-process-title" },
    { hash: "#creator-faq-title", heading: "#creator-support-title" },
  ];
  // CI 에서만 간헐적으로 제목이 보이는데도 15초 동안 포커스를 못 받는 실패가 있었다(실패 트레이스에는 "inactive" 만 남는다).
  // 로컬 Chrome·headless shell 에서 CPU 20배·청크·API 지연을 걸어 반복해도 재현되지 않아, 다시 실패하면 원인을 가를 수 있게
  // 포커스 이동과 제목 노드 교체를 기록해 실패 메시지에 붙인다. 판정 기준(제목이 포커스를 받아야 함)은 그대로다.
  await page.addInitScript(() => {
    const log: Array<[number, string, string | number]> = [];
    (window as unknown as { __creatorFocusLog: typeof log }).__creatorFocusLog = log;
    const describe = (target: EventTarget | null) => {
      const element = target as HTMLElement | null;
      return element?.tagName ? `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}` : String(target);
    };
    for (const type of ["focusin", "focusout"] as const) {
      document.addEventListener(type, (event) => log.push([Math.round(performance.now()), type, describe(event.target)]), true);
    }
    // 같은 id 의 제목 노드가 새로 만들어지면(지연 경로 재마운트) 세대 번호가 올라가 기록에 남는다.
    const seen = new Map<string, { node: Element; generation: number }>();
    new MutationObserver(() => {
      for (const heading of document.querySelectorAll("h2[id^='creator-']")) {
        const known = seen.get(heading.id);
        if (known?.node === heading) continue;
        const generation = (known?.generation ?? 0) + 1;
        seen.set(heading.id, { node: heading, generation });
        log.push([Math.round(performance.now()), "heading-node", `${heading.id}#${generation}`]);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  for (const { hash, heading } of cases) {
    await page.goto(`/about/studio${hash}`, { waitUntil: "domcontentloaded" });
    const title = page.locator(heading);
    await expect(title).toBeVisible();
    try {
      await expect(title).toBeFocused();
    } catch (error) {
      const diagnostics = await page.evaluate(() => ({
        active: document.activeElement?.tagName.toLowerCase() + (document.activeElement?.id ? `#${document.activeElement.id}` : ""),
        documentHasFocus: document.hasFocus(),
        hash: location.hash,
        dialogs: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
        log: (window as unknown as { __creatorFocusLog: unknown[] }).__creatorFocusLog,
      })).catch((evaluateError: unknown) => ({ evaluateError: String(evaluateError) }));
      throw new Error(`${hash} 이동 뒤 ${heading} 이 포커스를 받지 못했다: ${JSON.stringify(diagnostics)}`, { cause: error });
    }
  }
  await expect(page.getByRole("tablist")).toHaveCount(0);
});

// 320/390 은 휴대폰, 912 는 세로 태블릿(3열 구간), 1024/1280 은 노트북 폭(4열 구간)이다. 7열 그대로면 글 열이 좁아 제목이 쪼개졌다.
for (const width of [320, 390, 912, 1024, 1280]) {
  test(`Studio task-first entry stays readable and unclipped at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/studio", { waitUntil: "domcontentloaded" });

    const library = page.getByRole("region", { name: "작품 관리", exact: true });
    await expect(library).toBeVisible();
    const title = library.getByRole("heading", { name: "내 작업", exact: true });
    await expect(title).toBeVisible();
    const titleBounds = await title.boundingBox();
    expect(titleBounds).not.toBeNull();
    expect(titleBounds!.x).toBeGreaterThanOrEqual(0);
    expect(titleBounds!.x + titleBounds!.width).toBeLessThanOrEqual(width);
    const header = page.locator(".workspace-library-shell .workspace-topbar");
    const signIn = header.getByRole("button", { name: "로그인", exact: true });
    await expect(signIn).toBeVisible();
    // 문서 폭은 그대로여도 브랜드의 최소 폭 때문에 마지막 버튼이 잘릴 수 있다.
    const buttons = header.locator(".workspace-utilities button:visible, .workspace-utilities a:visible");
    for (const action of await buttons.all()) {
      const bounds = await action.evaluate((element) => {
        const { x, right, width, height } = element.getBoundingClientRect();
        return { x, right, width, height, label: element.getAttribute("aria-label") };
      });
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.right, bounds.label ?? "보관함 상단 조작").toBeLessThanOrEqual(width);
      if (width <= 390) {
        expect(bounds.width).toBeGreaterThanOrEqual(44);
        expect(bounds.height).toBeGreaterThanOrEqual(44);
      }
    }
    if (width === 320) {
      await signIn.click();
      const auth = page.locator('[data-auth-modal="true"]');
      await expect(auth).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(auth).toBeHidden();
    }
    // 첫 방문은 본문에서 시작하고, 나머지 시작 방법은 실제 모바일·데스크톱 메뉴로 찾는다.
    const firstWork = library.getByRole("region", { name: "첫 원고", exact: true });
    await expect(firstWork.getByRole("heading", { name: "첫 원고", exact: true, level: 2 })).toHaveCount(1);
    const quickDraw = firstWork.getByRole("link", { name: "그리기", exact: true });
    await expect(quickDraw).toBeVisible();
    await expect(quickDraw).toHaveAttribute("href", "/create");
    await quickDraw.focus();
    await expect(quickDraw).toBeFocused();
    const startTrigger = firstWork.getByRole("button", { name: "다른 시작", exact: true });
    await startTrigger.press("Enter");
    const startOptions = width < 768 ? page.getByRole("dialog", { name: "다른 시작", exact: true }) : page.getByRole("menu");
    for (const [name, href] of [
      ["파일 열기", "/studio/import"],
      ["시작 방법 모두 보기", STUDIO_START_GATEWAY_HREF],
      ["샘플 제작 흐름 보기", "/production/projects/sample-project/overview"],
      ["실습 과정으로 배우기", "/learn/studio"],
    ]) {
      const option = startOptions.getByRole(width < 768 ? "link" : "menuitem", { name, exact: true });
      await expect(option).toBeVisible();
      await expect(option).toHaveAttribute("href", href);
    }
    await page.keyboard.press("Escape");
    await expect(startOptions).toBeHidden();
    await expect(startTrigger).toBeFocused();
    await expect(library.locator('[data-studio-library-secondary-drawer="true"]')).toHaveCount(0);
    await expect(page.getByText("클라우드와 동기화됨", { exact: true })).toHaveCount(0);

    const hasNoHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(hasNoHorizontalOverflow).toBe(true);

    // 닫힌 메뉴 상태에서 로비 경계와 터치 영역을 직접 잰다.
    await expect.poll(async () => (await collectStudioLobbyProblems(page, width)).join("\n"), {
      message: "작업 우선 진입(첫 작품 블록)이 좁은 화면에서 잘리거나 쪼개졌습니다.",
      timeout: 15_000,
    }).toBe("");

    await capturePageEvidence(page, testInfo, `studio-task-first-${width}`);
    expect(pageErrors).toEqual([]);
  });
}

for (const width of [320, 390, 1440]) {
  test(`saved Studio work keeps management keyboard controls reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.addInitScript((key) => {
      const updatedAt = "2026-09-17T09:00:00.000Z";
      localStorage.setItem(key, JSON.stringify({
        schemaVersion: 1, updatedAt,
        projects: Array.from({ length: 6 }, (_, index) => ({
          id: `management-project-${index}`, title: `관리할 작품 ${index + 1}`,
          kind: "webtoon", status: index === 5 ? "archived" : "active", statusBeforeTrash: null,
          templateId: null, description: "Library management browser fixture", primaryLocale: "ko-KR",
          createdAt: updatedAt, updatedAt, lastOpenedAt: updatedAt,
          lastOpenedDocumentId: null, thumbnailUrl: null,
        })),
      }));
    }, STUDIO_PROJECT_LIBRARY_STORAGE_KEY);
    await page.goto("/studio", { waitUntil: "domcontentloaded" });
    const library = page.getByRole("region", { name: "작품 관리", exact: true });
    await expect(library).toBeVisible();
    // 목록 보기와 저장·관리는 각각 접혀 있으며, 두 패널 모두 키보드로 열 수 있다.
    const viewOptions = library.locator("details.studio-library-list-options");
    const viewSummary = viewOptions.locator(":scope > summary");
    const management = library.locator('details[data-studio-library-secondary-drawer="true"]');
    const managementSummary = management.locator(":scope > summary");
    const views = viewOptions.getByRole("navigation", { name: "내 작업 보기", exact: true, includeHidden: true });
    const storage = management.getByRole("navigation", { name: "저장과 배포", exact: true, includeHidden: true });
    await expect(viewSummary.getByText("보기", { exact: true })).toBeVisible();
    await expect(managementSummary.getByText("저장·관리", { exact: true })).toBeVisible();
    await expect(managementSummary).toBeVisible();
    await expect(viewOptions).toHaveJSProperty("open", false);
    await expect(management).toHaveJSProperty("open", false);
    await expect(views).toBeHidden();
    await expect(storage).toBeHidden();
    await viewSummary.focus();
    await viewSummary.press("Enter");
    await expect(viewOptions).toHaveJSProperty("open", true);
    await expect(viewSummary).toBeFocused();
    await expect(views).toBeVisible();
    await expect(storage).toBeHidden();
    await managementSummary.scrollIntoViewIfNeeded();
    await managementSummary.focus();
    await managementSummary.press("Enter");
    await expect(management).toHaveJSProperty("open", true);
    await expect(managementSummary).toBeFocused();
    await expect(views).toBeVisible();
    await expect(storage).toBeVisible();
    const viewLinks = views.getByRole("link");
    const storageLinks = storage.getByRole("link");
    await expect(viewLinks).toHaveCount(3);
    expect(await viewLinks.evaluateAll((links) => links.map((link) => link.getAttribute("href"))))
      .toEqual(["/studio", "/studio?view=archived", "/studio?view=trash"]);
    await expect(views.locator('a[aria-current="page"]')).toHaveAttribute("href", "/studio");
    await expect(storageLinks).toHaveCount(6);
    expect(await storageLinks.evaluateAll((links) => links.map((link) => link.getAttribute("href"))))
      .toEqual(["/studio/recovery", "/studio/import", "/studio?view=storage", "/studio?view=exports", "/studio?view=publications", "/production"]);
    const saveSteps = management.getByRole("list", { name: "저장 흐름 3단계", exact: true });
    await expect(saveSteps.getByRole("listitem")).toHaveCount(3);
    for (const label of ["임시 저장", "내 원고", "안전 백업"]) {
      await expect(saveSteps.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(management.getByText("저장 설정이 있는 프로젝트예요. 실제 저장 위치와 완료 시각은 원고에서 확인하세요.", { exact: true })).toBeVisible();
    await expect(management.getByText("임시 자동저장, 정식 저장, 백업, 내보내기와 게시를 분리해 관리해요. 휴지통의 완전 삭제만 되돌릴 수 없어요.", { exact: true })).toBeVisible();
    await expect(page.getByText("클라우드와 동기화됨", { exact: true })).toHaveCount(0);
    for (const link of [...await viewLinks.all(), ...await storageLinks.all()]) {
      await link.scrollIntoViewIfNeeded(); await expect(link).toBeVisible();
      await link.click({ trial: true });
    }
    const upload = storage.getByRole("button", { name: "대용량 파일 올리기", exact: true });
    await upload.press("Enter");
    const uploadDialog = page.getByRole("dialog", { name: "대용량 파일 올리기", exact: true });
    await expect(uploadDialog).toBeVisible();
    await expect(uploadDialog.getByLabel("파일 선택", { exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(uploadDialog).toBeHidden();
    await expect(upload).toBeFocused();
    await managementSummary.press("Enter");
    await expect(management).toHaveJSProperty("open", false);
    await expect(views).toBeVisible();
    await expect(storage).toBeHidden();
    await expect(managementSummary).toBeFocused();
    await viewSummary.press("Enter");
    await expect(viewOptions).toHaveJSProperty("open", false);
    await expect(views).toBeHidden();
    await expect(viewSummary).toBeFocused();
    await expect(library.getByLabel("프로젝트 검색", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await viewSummary.press("Enter");
    await expect(viewOptions).toHaveJSProperty("open", true);
    await views.locator('a[href="/studio?view=archived"]').click();
    await expect(page).toHaveURL(/\/studio\?view=archived$/u);
    // 보관함 진입은 목록 도구를 새로 마운트하므로 새 화면의 접힌 보기를 다시 연다.
    await expect(library.getByText("관리할 작품 6", { exact: true })).toBeVisible();
    const archiveOptions = library.locator("details.studio-library-list-options");
    const archiveSummary = archiveOptions.locator(":scope > summary");
    await expect(archiveOptions).toHaveJSProperty("open", false);
    await archiveSummary.focus();
    await archiveSummary.press("Enter");
    await expect(archiveOptions).toHaveJSProperty("open", true);
    await expect(archiveSummary).toBeFocused();
    const archiveViews = archiveOptions.getByRole("navigation", { name: "내 작업 보기", exact: true });
    await expect(archiveViews.locator('a[aria-current="page"]')).toHaveAttribute("href", "/studio?view=archived");
  });
}

test("new project flow explains a disabled start action and preserves the chosen setup", async ({ page }, testInfo) => {
  await seedGuestSession(page);
  await page.setViewportSize({ width: 320, height: 1000 });
  await page.goto("/studio/new?kind=webtoon&template=webtoon-vertical", { waitUntil: "domcontentloaded" });

  await expect(page.locator('[data-workspace-surface="focused"]')).toBeVisible();
  await expect(page.locator(".workspace-sidebar, .campus-toolbar")).toHaveCount(0);
  await expect(page.getByTestId("site-background-music-player")).toHaveCount(0);
  // 템플릿 딥링크는 이름·크기 단계로 들어온다. 형식과 시작 확인은 실제 단계 버튼으로 연다.
  const steps = page.getByRole("navigation", { name: "새 작품 만들기 단계", exact: true });
  await expect(steps.getByRole("button")).toHaveCount(3);
  await expect(steps.locator('[data-studio-create-step-link="2"]')).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("heading", { level: 1, name: "이름과 기본 크기", exact: true })).toBeVisible();
  const formatStep = steps.locator('[data-studio-create-step-link="1"]');
  await formatStep.focus(); await formatStep.press("Enter");
  await expect(formatStep).toHaveAttribute("aria-current", "step");
  // 형식 제목은 중복 설명을 줄이기 위해 시각적으로만 접는다. 의미·진입 초점과 실제 선택 UI를 따로 확인한다.
  const formatHeading = page.getByRole("heading", { name: "만들 작품 형식을 골라 주세요", exact: true });
  await expect(formatHeading).toHaveCount(1);
  await expect(formatHeading).toBeFocused();
  const selectedFormat = page.locator('[data-studio-create-format="vertical-webtoon"]');
  await expect(selectedFormat).toBeVisible();
  await expect(selectedFormat).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-studio-auxiliary-workspaces="true"]')).not.toHaveAttribute("open", "");
  const formatNext = page.getByRole("button", { name: "다음: 작품 이름", exact: true });
  await expect(formatNext).toBeVisible();
  await formatNext.click();
  await expect(steps.locator('[data-studio-create-step-link="2"]')).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("combobox", { name: "시작 템플릿", exact: true })).toHaveValue("webtoon-vertical");
  const projectName = page.getByLabel("프로젝트 이름");
  await projectName.fill("");
  await expect(page.getByRole("button", { name: "다음: 시작 확인", exact: true })).toBeDisabled();
  // 시작 확인으로 직접 이동해도 잘못된 입력의 실제 시작 동작은 잠겨 있어야 한다.
  const reviewStep = steps.locator('[data-studio-create-step-link="3"]');
  await reviewStep.focus(); await reviewStep.press("Enter");
  await expect(steps.locator('[data-studio-create-step-link="3"]')).toHaveAttribute("aria-current", "step");
  const preview = page.locator('[data-studio-create-preview="true"]');
  await expect(preview).toHaveJSProperty("open", false);
  await preview.locator("summary").click();
  await expect(preview).toHaveJSProperty("open", true);
  await expect(page.locator('[data-studio-format-preview="vertical-webtoon"]')).toBeVisible();
  await expect(page.locator('[data-studio-mode-preview="webtoon"]')).toBeVisible();
  const startButton = page.locator('button[aria-describedby*="studio-create-disabled-reason"]');
  await expect(startButton).toBeDisabled();
  const reason = page.locator("#studio-create-disabled-reason");
  await expect(reason).toBeVisible();
  await expect(reason).toContainText("프로젝트 이름을 입력해 주세요.");
  await reason.getByRole("button", { name: "이름 입력하기", exact: true }).click();
  await expect(projectName).toBeFocused();

  await projectName.fill("별빛 식당 1화");
  await expect(page.getByRole("combobox", { name: "시작 템플릿", exact: true })).toHaveValue("webtoon-vertical");
  await expect(projectName).toHaveValue("별빛 식당 1화");
  await page.getByRole("button", { name: "다음: 시작 확인", exact: true }).click();
  await expect(steps.locator('[data-studio-create-step-link="3"]')).toHaveAttribute("aria-current", "step");
  await expect(startButton).toHaveCount(0);
  await expect(page.getByRole("button", { name: /시작$/u }).last()).toBeEnabled();
  await expect(page.getByText("이 기기에 저장됨", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/작업은 이 기기에 자동 저장돼요/u)).toBeVisible();

  const hasNoHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
  expect(hasNoHorizontalOverflow).toBe(true);
  const firstWorkspace = page.locator("[data-studio-start-disclosure]");
  await expect(firstWorkspace).toHaveJSProperty("open", false);
  const picker = firstWorkspace.locator("summary");
  await expect(picker).toContainText("편집기에서 바로 시작");
  await picker.focus();
  await picker.press("Enter");
  const selected = firstWorkspace.locator('[data-studio-start-point][aria-pressed="true"]');
  await expect(selected).toHaveAttribute("data-studio-start-point", "editor");
  await firstWorkspace.locator('[data-studio-start-point="script"]').click();
  await expect(page.locator("[data-studio-create-next-step]")).toContainText("대본 작성");
  await firstWorkspace.locator('[data-studio-start-point="editor"]').click();
  await expect(selected).toHaveAttribute("data-studio-start-point", "editor");
  await expect(page.locator("[data-studio-create-next-step]")).toContainText("편집기");
  await picker.click();
  await expect(firstWorkspace).toHaveJSProperty("open", false);
  await capturePageEvidence(page, testInfo, "studio-new-guided-320");
  await page.locator("#studio-create-primary-action").click();
  await expect(page).toHaveURL(/\/studio\/p\/[^/]+\/d\/[^?]+\?.*format=vertical-webtoon/u);
  await expect(page.locator('[data-studio-editor="true"]')).toBeVisible();
  await expect(page).toHaveURL((url) => Boolean(url.searchParams.get("room")));
  const documentUrl = page.url();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(documentUrl);
  await expect(page.locator('[data-studio-editor="true"]')).toBeVisible();
});
