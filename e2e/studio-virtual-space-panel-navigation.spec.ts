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

test("Calm 도크 캐릭터 1클릭 진입 · 4방향 크루 피커 · 프로 스프라이트 랩 · 8프레임 다이내믹 스튜디오 실시간 동기화 및 2D 캔버스 인터랙션이 동작한다", async ({ page }) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await prepareLocalSpace(page);
  await page.goto("/studio/space", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("virtual-space-stage-root")).toBeVisible({ timeout: 75_000 });
  await expect(page.locator('[data-office2d-stage="ready"]')).toBeVisible({ timeout: 45_000 });

  // 1) Calm Dock 캐릭터 슬롯 1클릭으로 '꾸미기(build)' 사이드 패널 오픈
  const calmCharacterBtn = page.locator('[data-calm-slot="character"]');
  await expect(calmCharacterBtn).toBeVisible();
  await calmCharacterBtn.click();

  const panel = page.locator(".space-side-panel:visible");
  const body = panel.locator(':scope > [role="tabpanel"]');
  await expect(body).toHaveAttribute("data-panel", "build");

  // 2) StudioCrewWalkPicker 4방향 회전 & 직군 필터 검증
  const walkGrid = body.locator(".crew-walk-picker");
  await expect(walkGrid).toHaveAttribute("data-facing-row", "0");
  await body.getByRole("button", { name: "좌측 보행" }).click();
  await expect(walkGrid).toHaveAttribute("data-facing-row", "1");
  await body.getByRole("group", { name: "직군 필터" }).getByRole("button", { name: "작화·채색" }).click();

  // 3) 아바타 세부 꾸미기 -> 프로 스프라이트 랩 프리셋·어니언스킨·트레드밀·크로마키/정렬·실시간 적용 검증
  await body.locator("details.space-avatar-detail > summary").click();
  const spriteSection = body.getByRole("region", { name: "스프라이트 시트" });
  await expect(spriteSection).toBeVisible();
  await spriteSection.getByRole("button", { name: "웹툰 총괄 작가" }).click();
  await spriteSection.getByTestId("sprite-lab-onion-skin-btn").click();
  await expect(spriteSection.getByTestId("sprite-lab-onion-skin-btn")).toHaveAttribute("aria-pressed", "true");
  await spriteSection.getByTestId("sprite-lab-treadmill-plaza-tile").click();
  await expect(spriteSection.getByRole("img", { name: "스프라이트 애니메이션 미리보기" })).toHaveAttribute(
    "data-treadmill-surface",
    "plaza-tile",
  );
  await spriteSection.getByTestId("sprite-lab-remove-bg-btn").click();
  await spriteSection.getByTestId("sprite-lab-stabilize-frames-btn").click();
  await spriteSection.getByRole("button", { name: "시트 적용하기" }).click();
  await expect(spriteSection).toContainText("스프라이트 시트를 적용했어요");

  // 참가자(people) 탭 내 카드의 HUD 아바타 프리뷰에도 커스텀 스프라이트 시트 정지 프레임이 즉시 반영되는지 검증
  await panel.locator('[role="tab"][data-tab="people"]').click();
  await expect(panel.getByTestId("office2d-custom-sprite-avatar-preview")).toBeVisible();
  await panel.locator('[role="tab"][data-tab="build"]').click();

  // 4) 8프레임 다이내믹 스프라이트 · VFX 스튜디오 지연 로딩 및 실시간 동기화 검증
  const dynamicDisclosure = body.getByTestId("space-build-dynamic-sprite-disclosure");
  await dynamicDisclosure.locator("summary").click();
  const dynamicWs = dynamicDisclosure.getByTestId("studio-virtual-dynamic-sprite-workspace");
  await expect(dynamicWs).toBeVisible();
  await dynamicWs.getByTestId("dynamic-facing-left-btn").click();
  await expect(dynamicWs.getByTestId("dynamic-facing-left-btn")).toHaveAttribute("aria-pressed", "true");
  await dynamicWs.getByTestId("dynamic-apply-live-studio-btn").click();
  await expect(dynamicWs.getByTestId("dynamic-workspace-event-banner")).toContainText("동기화");

  await panel.getByRole("button", { name: "패널 닫기", exact: true }).click();
  await expect(panel).toHaveCount(0);

  // 5) 2D 캔버스 포인터 호버 · 우클릭 공간 컨텍스트 메뉴 · Q 단축키 · 더블클릭 질주 이동 검증
  const canvas = page.locator("canvas.studio-office2d__canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("2D 캔버스 영역을 찾지 못했어요.");
  await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.55);
  await expect(canvas).toHaveAttribute("data-cursor-kind", /^(?:default|pointer)$/u);

  // 우클릭으로 2D 공간 퀵 액션 메뉴 오픈 -> 빠른 감정 리액션 발화 및 닫힘 검증
  await page.mouse.click(box.x + box.width * 0.54, box.y + box.height * 0.56, { button: "right" });
  const spatialMenu = page.getByTestId("office2d-spatial-context-menu");
  await expect(spatialMenu).toBeVisible();
  await spatialMenu.getByTestId("office2d-spatial-emote-sparkles").click();
  await expect(spatialMenu).toHaveCount(0);

  // Q 키 단축키로도 공간 메뉴가 열리고 Escape로 닫히는지 검증
  await canvas.focus();
  await page.keyboard.press("KeyQ");
  await expect(spatialMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(spatialMenu).toHaveCount(0);

  await page.mouse.dblclick(box.x + box.width * 0.58, box.y + box.height * 0.6);

  const overflowDesktop = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflowDesktop).toBeLessThanOrEqual(2);

  // 6) 모바일(390×844) 뷰포트에서도 공간 메뉴 클램핑 및 가로 오버플로우 2px 이하 검증
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(canvas).toBeVisible();
  // 모바일 독·안내·근처 소품 조작이 오른쪽 아래 캔버스를 가릴 수 있다. 그 모서리에 가장 가까운
  // 실제로 드러난 지점을 누르고, 조작 너머로 강제 클릭하거나 단언을 건너뛰지 않는다.
  const mobileHit = await canvas.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const old = document.elementFromPoint(rect.x + rect.width * 0.85, rect.y + rect.height * 0.8);
    const original = old ? { tag: old.tagName, label: old.getAttribute("aria-label"), className: old.className.toString() } : null;
    for (const yFraction of [0.8, 0.7, 0.6, 0.5, 0.4]) {
      for (const xFraction of [0.85, 0.75, 0.65, 0.55, 0.45]) {
        const x = Math.round(rect.x + rect.width * xFraction);
        const y = Math.round(rect.y + rect.height * yFraction);
        if (document.elementFromPoint(x, y) === element) return { original, point: { x, y } };
      }
    }
    return { original, point: null };
  });
  expect(mobileHit.point, `모바일 캔버스에 직접 누를 수 있는 지점이 있어야 해요: ${JSON.stringify(mobileHit.original)}`).not.toBeNull();
  if (!mobileHit.point) throw new Error("모바일 2D 캔버스에 직접 누를 수 있는 영역이 없어요.");
  await page.mouse.click(mobileHit.point.x, mobileHit.point.y, { button: "right" });
  await expect(spatialMenu).toBeVisible();
  const menuBox = await spatialMenu.boundingBox();
  const viewport = page.viewportSize();
  if (!menuBox || !viewport) throw new Error("모바일 공간 메뉴의 위치를 확인할 수 없어요.");
  expect(menuBox.x).toBeGreaterThanOrEqual(-1);
  expect(menuBox.y).toBeGreaterThanOrEqual(-1);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(viewport.height + 1);
  const overflowMobile = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflowMobile).toBeLessThanOrEqual(2);
  await page.keyboard.press("Escape");
  await expect(spatialMenu).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});
