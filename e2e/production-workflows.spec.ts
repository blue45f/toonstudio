import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { expectReadableControl } from "./helpers/expect-readable-control";

test.beforeEach(async ({ page }) => {
  // 샘플 UI는 API 서버 없이 검사한다. 실제 인증·권한·저장은 별도 PostgreSQL HTTP 통합 검증이 담당한다.
  // 등록한 fixture 외 API는 프록시나 운영 서버로 전달하지 않는다. 뒤의 구체적 route가 먼저 처리된다.
  await page.route("**/api/**", (route) => route.fulfill({ status: 404,
    json: { message: "이 브라우저 fixture 범위에 없는 API입니다." } }));
  await page.route("**/api/auth/session", (route) => route.fulfill({ json: { authenticated: false, user: null } }));
  await page.route("**/api/health/capabilities", (route) => route.fulfill({ json: {
    status: "available", incidentId: null, retryAfterSeconds: null, checkedAt: new Date().toISOString(),
    capabilities: {
      publicCatalog: "available", authSession: "available", communityRead: "available", communityWrite: "available",
      marketplaceRead: "available", studioLocalEditing: "available", studioProjectRead: "available",
      studioCloudSave: "available", realtimeCollaboration: "available", publishing: "available", serverAi: "available",
    },
  } }));
});

test("비로그인 검수 링크는 모바일과 데스크톱에서 예시로 초점을 이동한다", async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.goto("about:blank");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/production#review-inbox", { waitUntil: "domcontentloaded" });
    const destination = page.locator("#review-inbox");
    await expect(destination).toBeFocused();
    await expect(destination).toBeInViewport();
    await expect(destination.getByRole("heading", { name: "내가 처리할 검수" })).toBeVisible();
    // 검수·질문·품질 도구는 '제작 도구' 이름표 하나에 모여 있고, 연 도구의 이름이 앞에 붙는다.
    const tools = page.getByRole("navigation", { name: "제작 도구", exact: true }).getByRole("button");
    await expect(tools).toHaveAccessibleName("검수, 제작 도구");
    await tools.click();
    await page.locator(".more-menu__item").filter({ hasText: /^검수$/u }).click();
    await expect(destination).toBeHidden();
    await expect(tools).toHaveAccessibleName("제작 도구");
  }
});

async function openHandoff(page: Page) {
  await page.goto("/production/projects/sample-project/handoff", { waitUntil: "domcontentloaded" });
  // 분업 작업함은 인계 화면의 "분업 작업" 줄을 누르면 판으로 열린다.
  await page.getByRole("button", { name: /^분업 작업/u }).click({ timeout: 120_000 });
  await expect(page.getByTestId("division-handoff-queue")).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('[aria-hidden="true"][data-phase]')).toBeHidden();
}

test("분업 인계 작업함의 실제 검색·차단·보드 연결", async ({ page }) => {
  await openHandoff(page);
  const unexpectedApi = await page.evaluate(async () => {
    const response = await fetch("/api/__production_fixture__/unexpected", { method: "POST" });
    return { status: response.status, body: await response.json() };
  });
  expect(unexpectedApi).toEqual({ status: 404, body: { message: "이 브라우저 fixture 범위에 없는 API입니다." } });
  const queue = page.getByTestId("division-handoff-queue");
  await expect(queue).toBeVisible({ timeout: 120_000 });
  await queue.getByRole("textbox", { name: "작업, 공정, 담당자 검색" }).fill("야간 배경");
  await expect(queue.getByRole("heading", { name: "12화 야간 배경 12컷 외주" })).toBeVisible();
  await expect(queue.getByRole("heading", { name: "12화 콘티와 세로 리듬" })).toHaveCount(0);
  await expect(queue.getByRole("button", { name: "작업 시작·재개" })).toBeDisabled();
  await expect(queue).toContainText("현재 제출본 없음");
  const detail = queue.getByRole("link", { name: "작업 상세·배정" });
  await expect(detail).toHaveAttribute("href", /openTask=task-episode-12-background/u);
  await detail.click();
  await expect(page.getByRole("dialog", { name: "12화 야간 배경 12컷 외주" })).toBeVisible();
});

for (const theme of ["light", "dark", "contrast"]) {
  test(`진행률과 팀 삽화 위의 회차 번호·이름이 선명하게 보인다 (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme === "light" ? "light" : "dark" });
    await page.addInitScript((preference) => {
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference, studioPreference: "inherit" }, version: 0 }));
    }, theme);
    await page.goto("/production/projects/sample-project/settings", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-design-theme", theme);
    const current = page.locator('.production-road__stop[data-now="true"] > span');
    const names = page.locator('.desk-stop__face [data-avatar-kind="monogram"]');
    await expectReadableControl(current);
    await expect(names.first()).toBeVisible();
    for (const label of await names.all()) await expectReadableControl(label);
  });
}

test("분업 인계 작업함의 세 테마·모바일·접근성", async ({ page }, testInfo) => {
  await openHandoff(page);
  const queue = page.getByTestId("division-handoff-queue");
  await expect(queue).toBeVisible({ timeout: 120_000 });
  await queue.getByRole("textbox", { name: "작업, 공정, 담당자 검색" }).fill("콘티와 세로 리듬");
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark", "contrast"]) {
    await page.evaluate((value) => document.documentElement.setAttribute("data-design-theme", value), theme);
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: width < 600 ? 900 : 1000 });
      await queue.scrollIntoViewIfNeeded();
      const geometry = await queue.evaluate((element) => ({ width: element.clientWidth, scroll: element.scrollWidth }));
      expect(geometry.scroll, `${theme}/${width} 작업함 가로 넘침`).toBeLessThanOrEqual(geometry.width + 1);
      await page.screenshot({ path: testInfo.outputPath(`handoff-${theme}-${width}.png`) });
    }
    const result = await new AxeBuilder({ page }).include('[data-testid="division-handoff-queue"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(result.violations.map((entry) => ({ id: entry.id, nodes: entry.nodes.map((node) => node.target) }))).toEqual([]);
  }
});

test("분업 인계 작업함에서 정확한 현재 제출본 검수로 이동한다", async ({ page }) => {
  await openHandoff(page);
  const queue = page.getByTestId("division-handoff-queue");
  await expect(queue).toBeVisible({ timeout: 120_000 });
  await queue.getByRole("textbox", { name: "작업, 공정, 담당자 검색" }).fill("콘티와 세로 리듬");
  await queue.getByRole("link", { name: "제출본 검수 열기" }).click();
  const review = page.locator("[data-production-review-workspace]");
  await expect(review.getByText("선택한 작업 · 12화 콘티와 세로 리듬", { exact: true })).toBeVisible();
  await expect(review.getByRole("combobox", { name: "검수 회차" })).toHaveValue("episode-12");
  await expect(review.getByRole("combobox", { name: "검수 제출본" })).toHaveValue("submission-thumbnail-12-r2");
  await expect(page.getByText("C2PA 검증 완료", { exact: true })).toHaveCount(0);
});

async function openBoard(page: Page) {
  await page.goto("/production/projects/sample-project/production", { waitUntil: "domcontentloaded" });
  // 처음에는 한눈에 보기다. 이름표에서 팀 제작 보드로 바꾼다.
  await page.getByRole("button", { name: "한눈에, 제작 작업 공간 선택", exact: true }).click({ timeout: 90_000 });
  await page.locator(".more-menu__item").filter({ hasText: /^팀 제작 보드$/u }).click();
  await expect(page.getByTestId("production-work-board")).toBeVisible({ timeout: 90_000 });
}

async function chooseBoardMenu(page: Page, name: string) {
  await page.getByRole("button", { name: "보드 메뉴", exact: true }).click();
  await page.locator(".more-menu__item").filter({ hasText: new RegExp(`^${name}$`, "u") }).click();
}

test("작업 작성·블록 편집·상태 이동과 입력 조건 차단", async ({ page }) => {
  await openBoard(page);
  const board = page.getByTestId("production-work-board");
  await board.getByRole("button", { name: "작업 만들기", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "새 제작 작업" });
  await dialog.getByRole("textbox", { name: "작업 제목", exact: true }).fill("브라우저 검증용 콘티 작업");
  await dialog.getByRole("group", { name: "담당자", exact: true })
    .getByRole("checkbox", { name: "강민서", exact: true }).check();
  await dialog.getByRole("button", { name: "제목 추가", exact: true }).click();
  await dialog.getByRole("textbox", { name: "1번 제목", exact: true }).fill("연출 의도");
  await dialog.getByRole("button", { name: "체크 항목 추가", exact: true }).click();
  await dialog.getByRole("textbox", { name: "2번 체크 항목", exact: true }).fill("원고 비율 확인");
  await dialog.getByRole("button", { name: "2번 블록 위로", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "1번 체크 항목", exact: true })).toHaveValue(
    "원고 비율 확인",
  );
  await dialog.getByRole("button", { name: "작업 만들기", exact: true }).click();
  await expect(dialog).toBeHidden();
  await board.getByRole("searchbox", { name: "작업 검색", exact: true }).fill("브라우저 검증용");
  await expect(board.getByRole("button", { name: "브라우저 검증용 콘티 작업", exact: true })).toBeVisible();
  await board
    .getByRole("combobox", { name: "브라우저 검증용 콘티 작업 상태 이동", exact: true })
    .selectOption("ready");
  // 이동 안내는 도착 열 이름을 읽어 준다("1개 작업을 준비 상태로 이동했어요.").
  await expect(board.getByRole("status")).toContainText("준비 상태로 이동");
  await board
    .getByRole("combobox", { name: "브라우저 검증용 콘티 작업 상태 이동", exact: true })
    .selectOption("in-progress");
  await expect(board.getByRole("alert")).toContainText("입력 버전");
  await expect(
    board
      .getByRole("region", { name: "준비 열", exact: true })
      .getByRole("button", { name: "브라우저 검증용 콘티 작업", exact: true }),
  ).toBeVisible();
  await board.getByRole("button", { name: "브라우저 검증용 콘티 작업", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "브라우저 검증용 콘티 작업", exact: true });
  await expect(edit.getByRole("textbox", { name: "1번 체크 항목", exact: true })).toHaveValue(
    "원고 비율 확인",
  );
  await edit.getByRole("textbox", { name: "작업 제목", exact: true }).fill("아직 저장하지 않은 제목");
  await edit.getByRole("button", { name: "대화상자 닫기", exact: true }).click();
  await expect(edit.getByRole("button", { name: "편집 계속", exact: true })).toBeVisible();
  await edit.getByRole("button", { name: "저장하지 않고 닫기", exact: true }).click();
  await expect(edit).toBeHidden();
});

test("팀 프로세스 드래그 배치·저장과 회차 생성 미리보기", async ({ page }) => {
  await openBoard(page);
  await chooseBoardMenu(page, "공정 설정");
  const dialog = page.getByRole("dialog", { name: "우리 팀의 제작 프로세스", exact: true });
  await dialog.getByRole("button", { name: /스튜디오 제작.*8단계/u }).click();
  await dialog.getByRole("textbox", { name: "프로세스 이름", exact: true }).fill("우리 스튜디오 제작 흐름");
  await dialog
    .getByRole("button", { name: "선화 드래그 핸들", exact: true })
    .dragTo(dialog.getByRole("button", { name: "배경 드래그 핸들", exact: true }));
  await dialog.getByRole("button", { name: "프로세스 저장", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "우리 스튜디오 제작 흐름", exact: true })).toBeVisible();
  await chooseBoardMenu(page, "회차 공정 만들기");
  const preview = page.getByRole("dialog", { name: "회차 공정 작업 만들기", exact: true });
  await expect(preview.getByText(/추가 예정/u)).toBeVisible();
  await expect(preview.getByText(/초안으로 생성|이미 필요한 공정/u)).toBeVisible();
  await preview.getByRole("button", { name: "대화상자 닫기", exact: true }).click();
});

for (const theme of ["light", "dark", "contrast"]) {
  test(`${theme} 테마의 반응형·접근성 검증`, async ({ page }, testInfo) => {
    await openBoard(page);
    await page.evaluate((value) => document.documentElement.setAttribute("data-design-theme", value), theme);
    const board = page.getByTestId("production-work-board");
    for (const width of [1440, 820, 390, 320]) {
      await page.setViewportSize({ width, height: width < 600 ? 900 : 1000 });
      await board.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(`${theme}-${width}.png`) });
      const geometry = await page.evaluate(() => ({
        width: innerWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(geometry.scroll, `문서 전체의 가로 넘침 ${theme}/${width}`).toBeLessThanOrEqual(
        geometry.width + 1,
      );
      const small = await board
        .locator("button:visible, select:visible, input:not([type=checkbox]):visible")
        .evaluateAll((elements) =>
          elements
            .filter((element) => element.getBoundingClientRect().height < 43)
            .map((element) => element.getAttribute("aria-label") ?? element.textContent?.slice(0, 40)),
        );
      expect(small, `터치 영역 ${theme}/${width}`).toEqual([]);
    }
    const results = await new AxeBuilder({ page })
      .include('[data-testid="production-work-board"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        nodes: violation.nodes.map((node) => node.target),
      })),
    ).toEqual([]);
  });
}

test("320px 편집 대화상자의 가로 넘침·접근성·키보드 닫기", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBoard(page);
  await chooseBoardMenu(page, "공정 설정");
  const designer = page.getByRole("dialog", { name: "우리 팀의 제작 프로세스", exact: true });
  await expect(designer).toBeVisible();
  const geometry = await designer.evaluate((element) => ({
    width: element.clientWidth,
    scroll: element.scrollWidth,
  }));
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
  const small = await designer
    .locator("button:visible")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getBoundingClientRect().height < 43)
        .map((element) => element.textContent),
    );
  expect(small).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("workflow-dialog-320.png") });
  const result = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(result.violations.map((entry) => entry.id)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(designer).toBeHidden();
  await expect(page.getByRole("button", { name: "보드 메뉴", exact: true })).toBeFocused();
});

test("모바일 일괄 편집은 미리 보기 후 지정한 필드만 원자적으로 저장한다", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page);
  const board = page.getByTestId("production-work-board");
  const taskTitle = "13화 대본 2차 초안";
  await board.getByRole("checkbox", { name: `${taskTitle} 선택`, exact: true }).check();
  await board.getByRole("button", { name: "선택 작업 일괄 편집", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "선택 작업 일괄 편집", exact: true });
  await dialog.getByRole("combobox", { name: "우선순위", exact: true }).selectOption("urgent");
  await dialog.getByRole("combobox", { name: "마감 변경", exact: true }).selectOption("set");
  await dialog.getByLabel("새 마감 · 내 시간대", { exact: true }).fill("2026-10-15T18:00");
  await dialog.getByRole("button", { name: "변경 미리 보기", exact: true }).click();
  await expect(dialog.getByRole("region", { name: "일괄 변경 미리 보기", exact: true })).toContainText(taskTitle);
  const geometry = await dialog.evaluate((element) => ({ width: element.clientWidth, scroll: element.scrollWidth }));
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
  const result = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations.map((entry) => entry.id)).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("bulk-edit-preview-390.png") });
  await dialog.getByRole("button", { name: "1개 작업 변경", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(board.getByRole("status")).toContainText("1개 작업");
  const card = board.locator('article[data-testid^="production-card-"]').filter({ has: page.getByRole("button", { name: taskTitle, exact: true }) });
  await expect(card).toContainText("긴급");
  await expect(card).toContainText("작업 중");
});

test("전역 장애 배너가 제작 편집 대화상자의 내용과 저장 버튼을 가리지 않는다", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const report = {
    status: "degraded", incidentId: "qa-production-dialog-layer", retryAfterSeconds: 60,
    checkedAt: "2026-09-27T00:00:00.000Z",
    capabilities: {
      publicCatalog: "available", authSession: "available", communityRead: "unavailable", communityWrite: "unavailable",
      marketplaceRead: "available", studioLocalEditing: "available", studioProjectRead: "unavailable",
      studioCloudSave: "unavailable", realtimeCollaboration: "unavailable", publishing: "unavailable", serverAi: "unavailable",
    },
  };
  await page.addInitScript((value) => localStorage.setItem("toonspectrum:service-capabilities:v1", JSON.stringify(value)), report);
  await page.route(/\/health\/capabilities(?:\?.*)?$/u, (route) => route.fulfill({ json: report }));
  await openBoard(page);
  const banner = page.locator('[data-service-degraded-banner="degraded"]');
  await expect(banner).toBeVisible();
  await page.getByRole("button", { name: "작업 만들기", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "새 제작 작업", exact: true });
  const bannerLayer = await banner.evaluate((element) => Number.parseInt(getComputedStyle(element).zIndex, 10) || 0);
  const dialogLayer = await dialog.evaluate((element) => Number.parseInt(getComputedStyle(element).zIndex, 10) || 0);
  expect(dialogLayer).toBeGreaterThan(bannerLayer);
  await dialog.getByRole("textbox", { name: "작업 제목", exact: true }).fill("배너 겹침 검증 작업");
  const save = dialog.getByRole("button", { name: "작업 만들기", exact: true });
  await save.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("production-dialog-above-banner-390.png") });
  await save.click();
  await expect(dialog).toBeHidden();
});
