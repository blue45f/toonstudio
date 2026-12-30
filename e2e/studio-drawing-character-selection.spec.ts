import { expect, test } from "@playwright/test";

import { openStudioAllTools } from "../scripts/lib/studio-bg3d-ui-interactions";
import { enterStudioCharacterAdvancedEditing, openStudioLayerNavigator, runStudioClarityAction } from "../scripts/lib/studio-shell-interactions";

import { waitForStudioCanvasTools } from "./helpers/studio-canvas-entry";
import { revealStudioClarityMenuTrigger } from "./helpers/studio-clarity-menu";
import { runStudioEightCutParts, runStudioEightCutTask } from "./helpers/studio-eight-cut-character-task";

for (const width of [1440, 390]) {
  test(`${width}px 원고에서 다른 3D 캐릭터를 선택하고 취소·삽입·복원한다`, async ({ page }) => {
    test.setTimeout(360_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const draftPath = `/studio/draft/character-selection-${width}`;
    await page.goto(draftPath, { waitUntil: "domcontentloaded" });
    const header = page.locator("[data-studio-drawing-clarity-header]:visible");
    await waitForStudioCanvasTools(page, header, 120_000);
    const canvas = page.locator("[data-studio-canvas-viewport]").first();
    await expect(canvas).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
    await expect(page).toHaveURL((url) =>
      url.pathname === draftPath && url.searchParams.get("workspace") === "draw" && !url.searchParams.has("tool3d"));
    const manuscriptUrl = page.url();
    const historyPosition = () => page.evaluate(() =>
      (window as Window & { navigation: { currentEntry: { index: number } } }).navigation.currentEntry.index);
    const manuscriptPosition = await historyPosition();
    const dialog = page.locator('[data-studio-vrm-dialog="true"]');
    if (width === 390) {
      await runStudioClarityAction(page, "character3d");
    } else {
      const trigger = await revealStudioClarityMenuTrigger(page, "3d");
      await trigger.focus();
      await page.keyboard.press("Enter");
      const menu = page.getByRole("menu").filter({ visible: true }).last();
      await expect(menu.getByText("기본 데생 인형", { exact: true })).toBeVisible();
      await menu.getByText("3D 캐릭터 작업실", { exact: true }).click();
    }

    await enterStudioCharacterAdvancedEditing(page, 120_000);
    const search = dialog.getByPlaceholder("캐릭터 이름 검색...");
    await expect(search).toBeVisible({ timeout: 120_000 });
    await search.fill("해당하는캐릭터없음");
    await expect(dialog.getByText(/일치하는 캐릭터가 없어요/u)).toBeVisible();
    await search.fill("서연");
    const heroSelection = dialog.getByRole("button", { name: "서연 (로맨스 여성 주연) 선택", exact: true });
    await heroSelection.click();
    await expect(heroSelection).toHaveAttribute("aria-pressed", "true");
    await expect.poll(historyPosition).toBe(manuscriptPosition + 1);
    await dialog.locator("footer").getByRole("button", { name: "닫기", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    await expect(page).toHaveURL(manuscriptUrl);
    expect(await historyPosition()).toBe(manuscriptPosition);
    await page.goForward();
    await enterStudioCharacterAdvancedEditing(page, 90_000);
    await expect(search).toBeVisible({ timeout: 90_000 });
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(manuscriptUrl);
    await expect(header).toBeVisible();
    await openStudioLayerNavigator(page, 30_000);
    const rows = page.locator("[data-studio-layer-row]:visible");
    await expect(rows).toHaveCount(0);
    if (width === 390) {
      await page.getByRole("dialog", { name: "작업 패널" }).getByRole("button", { name: "설정 닫기", exact: true }).click();
    }

    const catalog = await openStudioAllTools(page);
    await catalog.locator('button[data-studio-catalog-tool-id="vrm3d"]').click();
    await enterStudioCharacterAdvancedEditing(page, 120_000);
    await expect(search).toBeVisible({ timeout: 120_000 });
    await search.fill("도윤");
    const model = dialog.getByRole("button", { name: "도윤 (오피스 로맨스 남주) 선택", exact: true });
    await model.click();
    await expect(model).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator("header").first()).toContainText("도윤 (오피스 로맨스 남주)", { timeout: 120_000 });
    const insert = dialog.getByRole("button", { name: "이 포즈로 추가", exact: true });
    await expect(insert).toBeEnabled({ timeout: 90_000 });
    await test.info().attach(`선택한 캐릭터 ${width}px`, { body: await dialog.screenshot(), contentType: "image/png" });
    await insert.click();
    await expect(dialog).toBeHidden({ timeout: 90_000 });
    await expect(page).toHaveURL((url) => url.pathname === draftPath && url.searchParams.get("workspace") === "draw");
    await openStudioLayerNavigator(page, 30_000);
    const actor = rows.filter({ hasText: "도윤 (오피스 로맨스 남주)" });
    await expect(actor).toHaveCount(1);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForStudioCanvasTools(page, header, 120_000);
    await expect(canvas).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
    await openStudioLayerNavigator(page, 30_000);
    await expect(actor).toBeVisible({ timeout: 30_000 });
    // 좁은 행은 왼쪽 끝이 순서 바꾸기 손잡이라서, 사람이 고르듯 레이어 이름을 누른다.
    await actor.locator("[data-studio-layer-name-cell]").click();
    await expect(actor).toHaveAttribute("aria-selected", "true");
    await test.info().attach(`복원한 원고 레이어 ${width}px`, { body: await page.screenshot(), contentType: "image/png" });
    expect(errors).toEqual([]);
  });
}

test("WebGL 준비 직후 작업실을 닫고 다시 열 때 이전 캔버스에 이벤트를 연결하지 않는다", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    const getContext: (contextId: string, options?: unknown) => RenderingContext | null = HTMLCanvasElement.prototype.getContext;
    // 한 번 연 작업실에서 렌더러가 같은 컨텍스트를 여러 번 조회해도 닫기는 한 번만 누른다.
    const closing = new WeakSet<Element>();
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true, writable: true,
      value(this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
        const context: RenderingContext | null = Reflect.apply(getContext, this, args);
        const dialog = this.closest('[data-character-shaper="true"]');
        if (context && dialog && (args[0] === "webgl" || args[0] === "webgl2")) {
          queueMicrotask(() => {
            const close = dialog.querySelector<HTMLButtonElement>('[data-character-shaper-summary] button[aria-label="닫기"]');
            if (!close?.isConnected || close.disabled || closing.has(dialog)) return;
            closing.add(dialog);
            document.documentElement.dataset.qaPoserClosedOnGpu = String(
              Number(document.documentElement.dataset.qaPoserClosedOnGpu ?? 0) + 1,
            );
            close.click();
          });
        }
        return context;
      },
    });
  });
  await page.goto("/studio/draft/poser-pending-frame?workspace=draw", { waitUntil: "commit" });
  const header = page.locator("[data-studio-drawing-clarity-header]:visible");
  await waitForStudioCanvasTools(page, header.first(), 90_000);
  const trigger = await revealStudioClarityMenuTrigger(page, "3d");
  await trigger.focus({ timeout: 90_000 });
  await trigger.press("Enter");
  await page.getByRole("menu").filter({ visible: true }).last().getByText("3D 캐릭터 작업실", { exact: true }).click();
  for (const count of [1, 2]) {
    if (count === 2) await page.goForward();
    await expect(page.locator("html")).toHaveAttribute("data-qa-poser-closed-on-gpu", String(count), { timeout: 60_000 });
    await expect(page.locator('[data-character-shaper="true"]')).toBeHidden();
    await expect(page).toHaveURL(url => url.searchParams.get("workspace") === "draw");
    await expect(header).toBeVisible();
    // 원고가 복구되기 전에 작업실이 다시 열려 닫기가 중복되지 않아야 한다.
    await expect(page.locator("html")).toHaveAttribute("data-qa-poser-closed-on-gpu", String(count));
  }
  expect(errors).toEqual([]);
});

test("같은 등장인물 여덟 컷의 외형과 한 컷 손 포즈를 원고에서 검증한다", async ({ page }, info) => {
  test.skip(process.env.STUDIO_EIGHT_CUT_TASK !== "1", "실제 GPU 컷 작업 시간은 전용 레인에서 측정한다.");
  test.setTimeout(34 * 60_000);
  try {
    await runStudioEightCutTask(page, info);
  } catch (error) {
    console.error("[studio-eight-cut-failure]", error,
      (await page.locator("body").innerText({ timeout: 3000 }).catch(() => "")).slice(-5500));
    await page.screenshot({ path: info.outputPath("eight-cut-failure.png"), timeout: 10000 }).catch(() => {});
    throw error;
  }
});

test("여덟 컷에서 머리와 의상·신발을 따로 갱신하고 실행 취소·다시 실행한다", async ({ page }, info) => {
  test.setTimeout(42 * 60_000);
  await runStudioEightCutParts(page, info);
});
