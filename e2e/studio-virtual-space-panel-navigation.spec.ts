import {
  STUDIO_VIRTUAL_SPACE_HUD_DETAILS,
  STUDIO_VIRTUAL_SPACE_HUD_TABS,
} from "../apps/web/src/domains/creator/virtual-space/studio-virtual-space-panel-scope";

import { expect, installBetaEventDismissal, installStudioBetaNoticeDismissal, test } from "./fixtures/non-studio-test";

import type { Page } from "@playwright/test";

const PROJECT_TAB_IDS = ["people", "chat", "today", "places", "build", "settings"] as const;
const PERSONAL_TAB_IDS = ["people", "chat", "places", "build", "settings"] as const;
const PROJECT_MORE_DETAILS = ["megaphone", "poll"] as const;
const DETAIL_LINKS = [
  { panel: "team", tab: "people", label: "팀, 그룹, 초대 관리", projectOnly: true },
  { panel: "board", tab: "chat", label: "공유 화이트보드 · 스티키", projectOnly: true },
  { panel: "annotation", tab: "chat", label: "라이브 화면 주석", projectOnly: true },
  { panel: "work", tab: "today", label: "검수·작업함", projectOnly: true },
  { panel: "sessions", tab: "today", label: "공동 작업 세션", projectOnly: true },
  { panel: "seats", tab: "places", label: "작업 자리 고르기", personalLabel: "내 작업 자리", projectOnly: false },
  { panel: "town", tab: "places", label: "제작 공간·프로그램", projectOnly: false },
  { panel: "booth", tab: "places", label: "녹음부스", projectOnly: false },
  { panel: "gallery", tab: "places", label: "전시관", projectOnly: false },
  { panel: "rtc", tab: "settings", label: "실시간 연결 상태", projectOnly: true },
] as const;

test("가상 작업실에 새 탭이나 상세가 생기면 브라우저 검증 목록에도 들어간다", () => {
  expect(PROJECT_TAB_IDS).toEqual(STUDIO_VIRTUAL_SPACE_HUD_TABS);
  expect([...DETAIL_LINKS.map((entry) => entry.panel), ...PROJECT_MORE_DETAILS].sort())
    .toEqual([...STUDIO_VIRTUAL_SPACE_HUD_DETAILS].sort());
});

async function openSpaceMore(page: Page) {
  await page.getByRole("navigation", { name: "공간 도구" })
    .getByRole("button", { name: "더보기", exact: true })
    .click();
}

async function revealWorkTools(page: Page) {
  const toggle = page.getByTestId("space-work-tools-toggle");
  if (!(await toggle.isVisible())) {
    await openSpaceMore(page);
    await page.getByText("화면 도구 모두 보기", { exact: true }).click();
  }
  await expect(toggle).toBeVisible();
  return toggle;
}

async function prepareLocalSpace(page: Page) {
  await installBetaEventDismissal(page);
  await installStudioBetaNoticeDismissal(page);
  const user = { id: "space-navigation-test", name: "가상 스튜디오 테스트 작가", email: null, image: null, role: "user" };
  await page.addInitScript((actor) => {
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user: actor }));
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  }, user);
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/session")) return route.fulfill({ json: { authenticated: true, user } });
    return route.fulfill({ status: 503, json: { message: "Isolated panel navigation fixture" } });
  });
}

test("기존 3D 링크는 2D 작업실로 열리고 닫힌 작업 도구에서 마감과 프로필을 찾을 수 있다", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepareLocalSpace(page);
  await page.goto("/studio/space?stage=3d", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("virtual-space-stage-root")).toBeVisible({ timeout: 75_000 });
  await expect(page).toHaveURL(/\/studio\/space$/u);
  await expect(page.locator("[data-office2d-stage]")).toBeVisible();
  await expect(page.locator('[data-three-stage="active"]')).toHaveCount(0);

  const deadline = page.getByTestId("space-deadline-countdown");
  await expect(page.getByTestId("virtual-space-stage-root")).toHaveAttribute("data-space-hud", "calm");
  const tools = await revealWorkTools(page);
  await expect(tools).toHaveAttribute("aria-expanded", "false");
  await expect(deadline).toHaveCount(0);
  await tools.click();
  await expect(tools).toHaveAttribute("aria-expanded", "true");
  await expect(deadline).toContainText(/D-(?:DAY|\d+)|D\+\d+/u);
  await expect(deadline).toContainText(/\d{2}:\d{2}:\d{2}/u);
  await expect(page.getByTestId("space-inline-profile-btn")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  await expect(deadline).toHaveCount(0);
});

test("개인 작업실에서 화이트보드에 그린 뒤 포스트잇 검수 템플릿을 추가한다", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepareLocalSpace(page);
  await page.goto("/studio/space", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("virtual-space-stage-root")).toBeVisible({ timeout: 75_000 });
  const tools = await revealWorkTools(page);
  if ((await tools.getAttribute("aria-expanded")) !== "true") await tools.click();
  await page.getByTestId("space-quick-whiteboard-btn").click();
  const whiteboard = page.getByTestId("space-whiteboard-panel");
  const surface = whiteboard.getByRole("img");
  await expect(surface).toBeVisible();
  const bounds = await surface.boundingBox();
  if (!bounds) throw new Error("화이트보드 그리기 영역이 없어요.");
  await page.mouse.move(bounds.x + bounds.width * 0.25, bounds.y + bounds.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.38, bounds.y + bounds.height * 0.33);
  await page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.45);
  await page.mouse.up();
  await expect(surface.locator("polyline")).toHaveCount(1);

  await page.getByTestId("solo-board-tab-stickies").click();
  const notes = page.getByTestId("space-sticky-notes-panel");
  await notes.locator('[data-work-template="review"]').click();
  await expect(notes).toContainText("[검수 피드백]");
  await page.keyboard.press("Escape");
  await expect(notes).toHaveCount(0);
});

for (const width of [390, 1440]) {
  for (const personal of [true, false]) {
    test(`${width}px ${personal ? "개인" : "프로젝트"} 작업실에서 탭과 상세 화면을 열고 돌아간다`, async ({ page }) => {
      // One browser session walks up to 18 views; the initial stage has its own shorter budget.
      test.setTimeout(personal ? 180_000 : 240_000);
      await page.setViewportSize({ width, height: 900 });
      await prepareLocalSpace(page);
      await page.goto(personal ? "/studio/space" : "/studio/p/virtual-demo:panel-proof/space", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("virtual-space-stage-root")).toBeVisible({ timeout: 75_000 });

      await openSpaceMore(page);
      await page.locator('[data-menu-item="settings"]:visible').click();
      const panel = page.locator(".space-side-panel:visible");
      // Review/inbox has its own tab set nested inside the space HUD panel.
      const body = panel.locator(':scope > [role="tabpanel"]');
      const tabList = panel.locator(':scope > [role="tablist"]');
      const role = width >= 1024 ? "ASIDE" : "DIALOG";
      await expect(panel).toHaveJSProperty("tagName", role);
      const tabs = personal ? PERSONAL_TAB_IDS : PROJECT_TAB_IDS;
      await expect(tabList.getByRole("tab")).toHaveCount(tabs.length);
      for (const tab of tabs) {
        await tabList.locator(`[role="tab"][data-tab="${tab}"]`).click();
        await expect(body).toHaveAttribute("data-panel", tab);
      }

      for (const link of DETAIL_LINKS.filter((entry) => !personal || !entry.projectOnly)) {
        await test.step(link.panel, async () => {
          const parentTab = tabList.locator(`[role="tab"][data-tab="${link.tab}"]`);
          await parentTab.click();
          const label = personal && "personalLabel" in link ? link.personalLabel : link.label;
          await body.getByRole("button", { name: label, exact: true }).click();
          await expect(body).toHaveAttribute("data-panel", link.panel);
          await expect(parentTab).toHaveAttribute("aria-selected", "true");
          const back = panel.locator(".space-side-panel__header").getByRole("button", { name: /로 돌아가기$/u });
          await back.focus();
          await back.press("Enter");
          await expect(body).toHaveAttribute("data-panel", link.tab);
          await expect(parentTab).toBeFocused();
        });
      }

      await panel.getByRole("button", { name: "패널 닫기", exact: true }).click();
      await expect(panel).toHaveCount(0);
      if (!personal) {
        for (const detail of PROJECT_MORE_DETAILS) {
          await openSpaceMore(page);
          await page.locator(`[data-menu-item="${detail}"]:visible`).click();
          await expect(body).toHaveAttribute("data-panel", detail);
          await panel.getByRole("button", { name: "패널 닫기", exact: true }).click();
        }
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(2);
    });
  }
}
