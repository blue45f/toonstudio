import { expect, test, type Page } from "@playwright/test";

import { STUDIO_OFFLINE_AUTOMATION_EVENT } from "../apps/web/src/domains/creator/offline/studio-offline-automation";

import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";

import type { ServiceCapabilitiesReport } from "../apps/web/src/platform/service-capability-state";

test.beforeEach(async ({ page }) => {
  // 실제 원고 화면을 게스트로 열고, 각 검사의 연결 상태 응답은 뒤에서 구체적으로 등록한다.
  await installGuestOfflineEnvironment(page, { dismissStartDock: true });
});

async function expectSummaryInteractiveInHeader(header: ReturnType<Page["locator"]>, summary: ReturnType<Page["locator"]>) {
  await expect(summary).toBeVisible();
  const headerBounds = await header.boundingBox();
  const hit = await summary.boundingBox();
  if (!headerBounds || !hit) throw new Error("원고 상단바에서 저장 상태 버튼을 찾을 수 없습니다.");
  expect(hit.width).toBeGreaterThanOrEqual(44);
  expect(hit.height).toBeGreaterThanOrEqual(44);
  expect(hit.y).toBeGreaterThanOrEqual(0);
  expect(hit.y).toBeGreaterThanOrEqual(headerBounds.y);
  expect(hit.y + hit.height).toBeLessThanOrEqual(headerBounds.y + headerBounds.height);
  await summary.click({ trial: true });
}

async function openManuscriptHeader(page: Page, expectInitialSummaryVisible: boolean) {
  await page.goto("/studio/draft/compact-header-offline-status?language=ko", { waitUntil: "domcontentloaded" });
  const header = page.locator("[data-studio-drawing-clarity-header=true]");
  const canvas = page.locator("[data-studio-canvas-viewport]").first();
  const summary = header.getByRole("button", { name: /^저장 상태 열기/ });
  const notice = summary.locator("[data-studio-offline-important=true]");
  await page.locator("[data-studio-offline-panel][data-studio-offline-presentation=status-center]").waitFor({ state: "attached", timeout: 60_000 });
  await expect(canvas).toBeVisible();
  // 초기 복구 뒤 작화 도구가 선택되는 전환까지 끝내고 같은 편집 상태의 기준 좌표를 읽는다.
  await expect(canvas).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 60_000 });
  const mobilePen = page.locator('[data-studio-mobile-editing-dock="true"]').getByRole("button", { name: "펜", exact: true });
  const pen = page.locator('[data-studio-rail-tool-id="pen"]').or(mobilePen).filter({ visible: true }).first();
  await expect(pen).toBeEnabled({ timeout: 60_000 });
  await expect(pen).toHaveAttribute("aria-pressed", "true", { timeout: 60_000 });
  const titleTrigger = header.locator('button[data-studio-document-popover-trigger="true"]');
  // 데스크톱 상단바에서는 제목 오른쪽의 편집 기록(되돌리기·다시), 모바일 상단바에서는 인접 내보내기 버튼이 밀리지 않는지 확인한다.
  const history = header.getByRole("toolbar", { name: "편집 기록", exact: true })
    .or(header.locator('[data-studio-clarity-export-btn="true"]'))
    .first();
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    // 캔버스가 먼저 보여도 작화 초기화는 진행 중일 수 있다. '간단히' 밀도는 단계 버튼을 문서 팝오버 안으로 옮겼다.
    const inlineStage = header.locator('[data-studio-workflow-stage="draw"]');
    if (await inlineStage.count() > 0) {
      await expect(inlineStage).toBeEnabled();
      await expect(inlineStage).toHaveAttribute("aria-pressed", "true");
    } else {
      await titleTrigger.click();
      await expect(titleTrigger).toHaveAttribute("aria-expanded", "true");
      const panelId = await titleTrigger.getAttribute("aria-controls");
      if (!panelId) throw new Error("문서 버튼에 연결된 팝오버가 없습니다.");
      const popover = page.locator(`[data-studio-document-popover="true"][id=${JSON.stringify(panelId)}]`);
      await expect(popover).toBeVisible();
      const stage = popover.locator('[data-studio-workflow-stage="draw"]');
      await expect(stage).toBeEnabled();
      await expect(stage).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await expect(popover).toHaveCount(0);
      await expect(titleTrigger).toHaveAttribute("aria-expanded", "false");
      await expect(titleTrigger).toBeFocused();
    }
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(titleTrigger).toBeVisible();
  await expect(history).toBeVisible();
  if (expectInitialSummaryVisible) {
    await expectSummaryInteractiveInHeader(header, summary);
  } else {
    // 문제나 연결 알림이 없을 때는 제목 옆 저장 점만 두고 저장 상태 칩을 접어 둔다.
    await expect(summary).toBeHidden();
  }
  return { header, canvas, summary, notice, titleTrigger, history };
}

async function offlinePhase(page: Page, phase: "partial" | "ready") {
  await page.evaluate(({ event, phase }) => {
    window.dispatchEvent(new CustomEvent(event, { detail: { phase, message: phase } }));
  }, { event: STUDIO_OFFLINE_AUTOMATION_EVENT, phase });
}

test("1280 원고에서 일곱 빠른 메뉴와 오프라인 안내가 캔버스 원점을 유지한다", async ({ page }) => {
  // 실제 상태 패널에 단일 도구 준비 안내만 발생하도록 연결 확인 응답을 고정한다.
  await page.route("**/api/health/capabilities*", route => route.fulfill({
    json: {
      status: "available", checkedAt: new Date().toISOString(), incidentId: null, retryAfterSeconds: null,
      capabilities: {
        publicCatalog: "available", authSession: "available", communityRead: "available",
        communityWrite: "available", marketplaceRead: "available", studioLocalEditing: "available",
        studioProjectRead: "available", studioCloudSave: "available", realtimeCollaboration: "available",
        publishing: "available", serverAi: "available",
      },
    } satisfies ServiceCapabilitiesReport,
  }));
  await page.setViewportSize({ width: 1280, height: 900 });
  const { header, canvas, summary, notice } = await openManuscriptHeader(page, false);
  await offlinePhase(page, "ready");
  await expect(notice).toHaveCount(0);
  await expect(summary).toBeHidden();
  const before = await canvas.boundingBox();
  expect(before).not.toBeNull();
  await offlinePhase(page, "partial");
  const message = "일부 오프라인 도구 준비 필요";
  await expectSummaryInteractiveInHeader(header, summary);
  await expect(notice).toHaveText(message);
  await expect(summary).toHaveAccessibleDescription(message);
  expect(await canvas.boundingBox()).toEqual(before);
  const noticeRects = await notice.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return Array.from(range.getClientRects(), rect => ({ top: rect.top }));
  });
  expect(new Set(noticeRects.map(rect => Math.round(rect.top))).size).toBe(1);
  // 간단히 화면 구성은 일곱 메뉴를 행1의 `메뉴` 하나로 접는다. 열면 같은 메뉴 막대가 세로로 선다.
  await header.getByRole("button", { name: "메뉴", exact: true }).click();
  const menu = page.locator('[data-studio-clarity-menu-popover="true"]')
    .getByRole("menubar", { name: "표준 7대 메뉴", exact: true });
  await expect(menu.getByRole("menuitem")).toHaveCount(7);
  for (const name of ["파일", "편집", "캔버스/레이어", "웹툰/식자", "3D/모션", "협업/AI", "보기/도움말"]) {
    const button = menu.getByRole("menuitem", { name, exact: true });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.width, `${name} 메뉴 너비`).toBeGreaterThanOrEqual(44);
    expect(box?.height, `${name} 메뉴 높이`).toBeGreaterThanOrEqual(44);
    await button.focus();
    await expect(button).toBeFocused();
    await button.click({ trial: true });
  }
  await page.keyboard.press("Escape");
  await offlinePhase(page, "ready");
  await expect(notice).toHaveCount(0);
  await expect(summary).toBeHidden();
  expect(await canvas.boundingBox()).toEqual(before);
});

for (const preference of ["light", "dark", "contrast"] as const) {
  test(preference + ": 1440·1280·820·640·390·375·320 원고에서 연결 복구와 오프라인 도구 준비를 함께 읽어도 캔버스 원점을 유지한다", async ({ page }, testInfo) => {
    await page.addInitScript((theme) => localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: theme, studioPreference: "inherit" }, version: 0 })), preference);
    await page.route("**/api/health/capabilities*", route => route.fulfill({ status: 503, json: { status: "unavailable" } }));
    const retryMessage = "연결 복구 후 재시도";
    const message = "일부 오프라인 도구 준비 필요";
    for (const size of [{ width: 1440, height: 1100 }, { width: 1280, height: 900 }, { width: 820, height: 1180 }, { width: 640, height: 900 }, { width: 390, height: 844 }, { width: 375, height: 812 }, { width: 320, height: 844 }]) {
      await test.step(`${size.width}px에서 두 안내를 추가하고 해제한다`, async () => {
        await page.setViewportSize(size);
        const { header, canvas, summary, notice, titleTrigger, history } = await openManuscriptHeader(page, true);
        await expect(page.locator("html")).toHaveAttribute("data-design-theme", preference);
        const title = header.locator(".studio-drawing-clarity-title");
        const retry = summary.locator("[data-studio-draft-save-attention]");
        await expect(retry).toHaveText(retryMessage);
        await offlinePhase(page, "ready");
        await expect(summary).toHaveAccessibleDescription(retryMessage);
        const origin = await canvas.boundingBox();
        const titleContainerBox = await title.boundingBox();
        const titleBox = await titleTrigger.boundingBox();
        const historyBox = await history.boundingBox();
        expect(origin).not.toBeNull();
        expect(titleContainerBox).not.toBeNull();
        expect(titleBox).not.toBeNull();
        expect(historyBox).not.toBeNull();
        const isTablet = size.width >= 768 && size.width < 1024 && size.height >= 600;
        const isPhone = size.width < 1024 && !isTablet;
        // 태블릿은 데스크톱 상단바의 메뉴를 쓰고, 폰만 하단 더보기를 쓴다.
        const tabletMenu = header.locator('[data-studio-clarity-menu-trigger="true"]');
        let tabletMenuBefore: Awaited<ReturnType<typeof tabletMenu.boundingBox>> = null;
        if (isTablet) {
          await expect(tabletMenu).toBeVisible();
          await expect(tabletMenu).toBeEnabled();
          tabletMenuBefore = await tabletMenu.boundingBox();
          if (!tabletMenuBefore) throw new Error("태블릿 메뉴 단추 좌표를 읽을 수 없습니다.");
          expect(tabletMenuBefore.width).toBeGreaterThanOrEqual(44);
          expect(tabletMenuBefore.height).toBeGreaterThanOrEqual(44);
          expect(tabletMenuBefore.x).toBeGreaterThanOrEqual(0);
          expect(tabletMenuBefore.x + tabletMenuBefore.width).toBeLessThanOrEqual(size.width);
          await tabletMenu.click();
          const menu = page.locator('[data-studio-clarity-menu-popover="true"]')
            .getByRole("menubar", { name: "표준 7대 메뉴", exact: true });
          await expect(menu.getByRole("menuitem")).toHaveCount(7);
          await page.keyboard.press("Escape");
          await expect(menu).toBeHidden();
        }
        const mobileExport = header.locator('[data-studio-clarity-export-btn="true"]');
        const mobileMore = page.locator('[data-studio-clarity-more-trigger="true"]').filter({ visible: true }).first();
        let mobileExportBefore: Awaited<ReturnType<typeof mobileExport.boundingBox>> = null;
        let mobileMoreBefore: Awaited<ReturnType<typeof mobileMore.boundingBox>> = null;
        if (isPhone) {
          expect(titleBox?.width).toBeGreaterThanOrEqual(44);
          expect(titleBox?.height).toBeGreaterThanOrEqual(44);
          await expect(mobileExport).toBeVisible();
          await expect(mobileMore).toBeVisible();
          mobileExportBefore = await mobileExport.boundingBox();
          mobileMoreBefore = await mobileMore.boundingBox();
          if (!mobileExportBefore || !mobileMoreBefore || !titleBox) throw new Error("모바일 상단바 핵심 단추 좌표를 읽을 수 없습니다.");
          expect(mobileExportBefore.width).toBeGreaterThan(0);
          expect(mobileExportBefore.x).toBeGreaterThanOrEqual(0);
          expect(mobileExportBefore.x + mobileExportBefore.width).toBeLessThanOrEqual(size.width);
          expect(mobileMoreBefore.width).toBeGreaterThan(0);
          expect(mobileMoreBefore.x).toBeGreaterThanOrEqual(0);
          expect(mobileMoreBefore.x + mobileMoreBefore.width).toBeLessThanOrEqual(size.width);
          expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(mobileExportBefore.x + 0.5);
          if (Math.abs(mobileMoreBefore.y - mobileExportBefore.y) < 44) {
            expect(mobileExportBefore.x + mobileExportBefore.width).toBeLessThanOrEqual(mobileMoreBefore.x + 0.5);
          }
        }

        await offlinePhase(page, "partial");
        await expect(summary).toHaveAccessibleDescription(`${retryMessage} ${message}`);
        const hit = await summary.boundingBox();
        if (!hit) throw new Error("저장 상태 버튼의 터치 영역이 없습니다.");
        expect(hit.width).toBeGreaterThanOrEqual(44);
        expect(hit.height).toBeGreaterThanOrEqual(44);
        if (isPhone && titleContainerBox) {
          expect(hit.x).toBeGreaterThanOrEqual(titleContainerBox.x - 1);
          expect(hit.x + hit.width).toBeLessThanOrEqual(titleContainerBox.x + titleContainerBox.width + 1);
        }
        await summary.click({ trial: true });
        for (const [label, expected] of [[retry, retryMessage], [notice, message]] as const) {
          await expect(label).toHaveText(expected);
          await expect(label).toBeVisible();
          const lines = await label.evaluate(node => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return Array.from(range.getClientRects(), rect => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }));
          });
          expect(new Set(lines.map(rect => Math.round(rect.top))).size).toBe(1);
          expect(Math.min(...lines.map(rect => rect.left))).toBeGreaterThanOrEqual(hit.x - 1);
          expect(Math.max(...lines.map(rect => rect.right))).toBeLessThanOrEqual(hit.x + hit.width + 1);
          expect(Math.min(...lines.map(rect => rect.top))).toBeGreaterThanOrEqual(hit.y - 1);
          expect(Math.max(...lines.map(rect => rect.bottom))).toBeLessThanOrEqual(hit.y + hit.height + 1);
          expect(await label.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
        }
        if (isPhone && mobileExportBefore && mobileMoreBefore) {
          const titleAfter = await titleTrigger.boundingBox();
          const exportAfter = await mobileExport.boundingBox();
          const moreAfter = await mobileMore.boundingBox();
          if (!titleAfter || !exportAfter || !moreAfter) throw new Error("모바일 알림 상태 단추 좌표를 읽을 수 없습니다.");
          expect(exportAfter.width).toBeGreaterThan(0);
          expect(exportAfter.x).toBeGreaterThanOrEqual(0);
          expect(exportAfter.x + exportAfter.width).toBeLessThanOrEqual(size.width);
          expect(moreAfter.width).toBeGreaterThan(0);
          expect(moreAfter.x).toBeGreaterThanOrEqual(0);
          expect(moreAfter.x + moreAfter.width).toBeLessThanOrEqual(size.width);
          expect(titleAfter.x + titleAfter.width).toBeLessThanOrEqual(exportAfter.x + 0.5);
          if (Math.abs(moreAfter.y - exportAfter.y) < 44) {
            expect(exportAfter.x + exportAfter.width).toBeLessThanOrEqual(moreAfter.x + 0.5);
          }
          expect(Math.abs(exportAfter.x - mobileExportBefore.x)).toBeLessThanOrEqual(0.5);
          expect(Math.abs(moreAfter.x - mobileMoreBefore.x)).toBeLessThanOrEqual(0.5);
        }
        if (isTablet) expect(await tabletMenu.boundingBox()).toEqual(tabletMenuBefore);
        expect(await title.boundingBox()).toEqual(titleContainerBox);
        expect(await titleTrigger.boundingBox()).toEqual(titleBox);
        expect(await history.boundingBox()).toEqual(historyBox);
        expect(await canvas.boundingBox()).toEqual(origin);
        if (size.width === 375 || size.width === 820) {
          const screenshot = testInfo.outputPath("mobile-status-" + preference + "-" + size.width + ".png");
          await page.screenshot({ path: screenshot });
          await testInfo.attach("mobile-status-" + preference + "-" + size.width, { path: screenshot, contentType: "image/png" });
        }
        await offlinePhase(page, "ready");
        await expect(notice).toHaveCount(0);
        await expect(summary).toHaveAccessibleDescription(retryMessage);
        if (isTablet) expect(await tabletMenu.boundingBox()).toEqual(tabletMenuBefore);
        expect(await title.boundingBox()).toEqual(titleContainerBox);
        expect(await titleTrigger.boundingBox()).toEqual(titleBox);
        expect(await history.boundingBox()).toEqual(historyBox);
        expect(await canvas.boundingBox()).toEqual(origin);
      });
    }
  });
}
