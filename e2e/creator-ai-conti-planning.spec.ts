import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test as base, type Page } from "@playwright/test";

const test = base.extend({
  page: async ({ page, browserName, playwright, baseURL }, use) => {
    if (browserName !== "webkit") return use(page);
    // Playwright WebKit의 비영속 컨텍스트는 OPFS를 열지 못할 수 있다.
    // 일반 브라우저 프로필의 실제 SQLite 저장 경로를 임시 프로필에서 검증한다.
    const profileDir = await mkdtemp(join(tmpdir(), "toon-conti-webkit-"));
    try {
      const context = await playwright.webkit.launchPersistentContext(profileDir, { baseURL });
      try {
        await use(context.pages()[0] ?? await context.newPage());
      } finally {
        await context.close();
      }
    } finally {
      await rm(profileDir, { recursive: true, force: true });
    }
  },
});

async function mockGuestApi(page: Page) {
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/auth/session")) {
      await route.fulfill({ json: { authenticated: false, user: null } });
      return;
    }
    if (pathname.endsWith("/me")) {
      await route.fulfill({ status: 401, json: { message: "로그인이 필요해요." } });
      return;
    }
    await route.fulfill({ status: 503, json: { message: "오프라인 테스트 모드" } });
  });
}

test.describe("AI 기획·아이디어·콘티 고도화 워크플로우 (Desktop & Mobile)", () => {
  for (const viewport of [
    { label: "desktop-1440x900", width: 1440, height: 900 },
    { label: "mobile-375x812", width: 375, height: 812 },
  ]) {
    test(`${viewport.label}: 빠른 콘티 설계 → 스튜디오 프로젝트 영속성 → 스토리 랩 → 루나 로컬 코치`, async ({
      page,
    }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await mockGuestApi(page);

      // 1) /create#ai-composer: 비트 템플릿 전환, 시각 콘티 바, 스튜디오 즉시 핸드오프 및 새로고침 영속성
      await page.goto("/create#ai-composer");
      const composer = page.getByTestId("ai-quick-blueprint-composer");
      await expect(composer).toBeVisible();
      await composer.getByRole("button", { name: "비 오는 헌책방의 미래 일기" }).click();

      const visualBar = page.getByTestId("ai-blueprint-visual-conti-bar");
      await expect(visualBar).toBeVisible();
      await expect(visualBar).toContainText("일기장");
      await visualBar.getByRole("button", { name: "첫 컷 훅·절단신공" }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

      await page.getByTestId("ai-blueprint-open-studio-btn").click();
      await expect(page).toHaveURL(/\/studio\/p\/[^/]+\/story/u);
      const createdPath = new URL(page.url()).pathname;
      const isReadyStoryRoute = (url: URL) => url.pathname === createdPath
        && url.searchParams.get("view") === "script" && url.searchParams.has("uiMode");
      const script = page.getByRole("textbox", { name: "대본", exact: true });
      await expect(page).toHaveURL(isReadyStoryRoute);
      await expect(script).toHaveValue(/일기장/u);
      const savedScript = await script.inputValue();

      await page.reload({ waitUntil: "domcontentloaded" });
      // 대본 진입 옵션이 복원되기 전에 다른 화면으로 이동하면 WebKit에서 뒤늦은 URL 갱신과 경합한다.
      await expect(page).toHaveURL(isReadyStoryRoute);
      await expect(script).toHaveValue(savedScript);

      // 원본 PNG의 경계를 직접 조절해도 민감도 변경이나 재감지 취소로 잃지 않는다.
      const episodePlanning = new URL(page.url());
      episodePlanning.searchParams.set("view", "episodes");
      // WebKit에서는 이전 대본 탭의 늦은 URL 복원과 새 화면 이동을 분리한다.
      // 기기 저장소는 한 탭만 쓸 수 있다. 대본 탭을 비워 소유권을 넘긴 뒤 회차 화면을 연다.
      await page.goto("about:blank");
      const planningPage = await page.context().newPage();
      planningPage.on("pageerror", (err) => pageErrors.push(err.message));
      await planningPage.setViewportSize({ width: viewport.width, height: viewport.height });
      await mockGuestApi(planningPage);
      await planningPage.goto(episodePlanning.href);
      await expect(planningPage.getByRole("heading", { level: 2, name: "이야기 짜기" })).toBeVisible();
      await expect(planningPage.getByRole("heading", { level: 1 })).toHaveCount(1);
      await planningPage.getByRole("button", { name: "대본·컷 아틀리에 열기" }).click({ timeout: 15_000 });
      await planningPage.getByTestId("story-open-hand-drawn-conti-btn").click({ timeout: 15_000 });
      const drawer = planningPage.getByTestId("story-hand-drawn-conti-drawer");
      await expect(drawer).toBeVisible();
      const png = await planningPage.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 520;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("콘티 시험용 캔버스를 만들지 못했어요.");
        context.fillStyle = "white";
        context.fillRect(0, 0, 320, 520);
        context.fillStyle = "#505050";
        context.fillRect(16, 30, 288, 160);
        context.fillRect(16, 285, 288, 160);
        return canvas.toDataURL("image/png").split(",")[1];
      });
      await drawer.getByTestId("conti-drawer-page-file-input").setInputFiles({
        name: "conti-original.png",
        mimeType: "image/png",
        buffer: Buffer.from(png ?? "", "base64"),
      });
      const preview = drawer.getByTestId("conti-drawer-visual-stage");
      await expect(preview.getByRole("img", { name: "원본 콘티: conti-original.png" })).toBeVisible();
      const originalBoundary = preview.getByTestId("conti-preview-boundary").first();
      await originalBoundary.click();
      const startHeight = await originalBoundary.evaluate((element) => element.style.height);
      await drawer.getByRole("button", { name: "세로 줄이기" }).click();
      const adjustedHeight = await originalBoundary.evaluate((element) => element.style.height);
      expect(Number.parseFloat(adjustedHeight)).toBeLessThan(Number.parseFloat(startHeight));
      await drawer.getByRole("button", { name: "이 페이지 다시 감지" }).click();
      await drawer.getByRole("button", { name: "편집 유지" }).click();
      expect(await originalBoundary.evaluate((element) => element.style.height)).toBe(adjustedHeight);
      await originalBoundary.press("Escape");
      await expect(drawer).toBeHidden();
      await planningPage.close();

      // 2) /story-lab: 서사 긴장도 진단 및 6컷 콘티 프로젝트 전환 카드
      await page.goto(`/story-lab?idea=${encodeURIComponent("심야 던전 카페")}`);
      await expect(page.getByRole("form", { name: "기획 워크시트" })).toBeVisible();
      if (viewport.width < 1024) {
        await page.locator("summary", { hasText: "입력 내용 미리보기" }).click();
      }
      await page.locator("summary", { hasText: "더 다듬기" }).click();
      await expect(page.getByTestId("story-lab-plot-coach-card")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

      // 3) /studio/ai-lab: 오프라인 게스트 환경 ₩0 로컬 스마트 코치 즉시 브리프 생성
      await page.goto("/studio/ai-lab");
      await page.getByRole("button", { name: "아이디어 받기", exact: true }).click();
      await expect(page.getByRole("heading", { name: "무엇을 함께 만들까요?" })).toBeVisible();
      const localCoachBtn = page.getByTestId("luna-local-smart-coach-btn");
      await expect(localCoachBtn).toBeVisible();
      await localCoachBtn.click();
      await expect(page.getByTestId("luna-local-coach-result")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

      expect(pageErrors).toEqual([]);
    });
  }
});
