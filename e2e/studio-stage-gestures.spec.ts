import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";

import { openStageFilters,
  changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample,
  PREPARE, renderedStageSample, waitForStageAssistant,
} from "./helpers/studio-stage-journey";

test.use({
  viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
});

test("휴대폰에서 고정을 풀고 같은 3D 화면을 연속으로 돌리고 두 손가락으로 확대한다",
  async ({ page, baseURL, context }, info) => {
    test.setTimeout(300_000);
    const { prepare, openTool, activate, assertClean, diagnostics } = createStudioStageJourney(baseURL, true);
    const session = await context.newCDPSession(page);
    try {
      await prepare(page, "/studio/draft/gestures-" + randomUUID() + "?workspace=draw");
      await openTool(page, "bg3d");
      const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
      const editor = await waitForStageAssistant(dialog, activate);
      const library = editor.getByTestId("webtoon-stage-library");
      await openStageFilters(library, activate);
      await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
      await activate(library.getByTestId("webtoon-stage-add-window-call"));
      await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
      await activate(editor.locator(".scene-assistant__primary"));
      await expect(editor).toHaveAttribute("data-step", "frame");
      const viewport = editor.getByTestId("studio-bg3d-viewport");
      const canvas = viewport.locator("canvas:visible").first();
      const history = dialog.getByRole("group", { name: "카메라 시점 기록" });
      const back = history.getByRole("button", { name: "이전 시점" });
      const forward = history.getByRole("button", { name: "다음 시점" });
      const selection = "data-studio-bg3d-viewport-selected-ids";
      await expect(viewport).toHaveAttribute(selection, /.+/u, { timeout: PREPARE });
      const selected = await viewport.getAttribute(selection) ?? "";
      if (!selected) throw new Error("창가 장면에서 선택한 물체가 없습니다.");
      const checkCameraButtons = async () => {
        // 시점 기록과 장면 편집 기록은 얼굴이나 손이 표시되는 영역을 가리지 않는다.
        await expect.poll(async () => {
          const [image, actions, views] = await Promise.all([
            canvas.boundingBox(), editor.getByRole("group", { name: "장면 편집 기록" }).boundingBox(), history.boundingBox(),
          ]);
          return image && actions && views && image.height >= 144
            && views.y + views.height <= actions.y && actions.y + actions.height <= image.y;
        }).toBe(true);
        await expect.poll(() => history.evaluate(group => {
          const buttons = Array.from(group.querySelectorAll("button"));
          return buttons.length === 2 && buttons.every(button => {
            const { left, top, width, height, right } = button.getBoundingClientRect();
            return width >= 44 && height >= 44 && left >= 0 && right <= innerWidth
              && button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight
              && button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
          });
        })).toBe(true);
      };
      await checkCameraButtons();
      const lock = editor.getByRole("button", { name: "구도 고정", exact: true });
      await activate(lock);
      await expect(lock).toHaveAttribute("aria-pressed", "true");
      await activate(lock);
      await expect(lock).toHaveAttribute("aria-pressed", "false");
      await expect(viewport).toHaveCSS("touch-action", "none");
      await checkStageAssistantLayout(page, info, "controls");
      const area = await canvas.boundingBox();
      if (!area) throw new Error("카메라를 조작할 화면이 없습니다.");
      await viewport.evaluate(node => {
        node.addEventListener("pointercancel", () => node.setAttribute("data-cancelled", "true"));
      });
      const point = (x: number, y: number, id = 1) => ({
        id, x: area.x + area.width * x, y: area.y + area.height * y,
      });
      async function gesture(name: string, path: (t: number) => ReturnType<typeof point>[]) {
        const before = await frameSample(canvas);
        for (let frame = 0; frame <= 8; frame++) {
          await session.send("Input.dispatchTouchEvent", {
            type: frame === 0 ? "touchStart" : "touchMove",
            touchPoints: path(frame / 8),
          });
          await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
        }
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect(viewport).not.toHaveAttribute("data-cancelled", "true");
        await expect(viewport).toHaveCSS("touch-action", "none");
        await expect.poll(async () => changedArea(before, await frameSample(canvas)), { timeout: 25_000 })
          .toBeGreaterThan(0.08);
        await page.screenshot({ path: info.outputPath(name + ".png") });
      }
      const initial = await renderedStageSample(canvas);
      await page.screenshot({ path: info.outputPath("before.png") });
      await gesture("orbit-up", t => [point(0.28, 0.61 - t * 0.16)]);
      const turned = await renderedStageSample(canvas);
      await expect(back).toBeEnabled({ timeout: PREPARE });
      await activate(lock);
      await expect(back).toBeDisabled();
      await activate(lock);
      const panel = editor.locator(".scene-assistant__panel-scroll");
      const scrollTop = await panel.evaluate(node => { node.scrollTop = 80; return node.scrollTop; });
      expect(scrollTop).toBeGreaterThan(0);
      async function verifyCamera(expected: number[]) {
        await expect(history).toHaveAttribute("aria-busy", "false", { timeout: PREPARE });
        await expect.poll(async () => changedArea(expected, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.045);
        await expect(viewport).toHaveAttribute(selection, selected);
        expect(await panel.evaluate(node => node.scrollTop)).toBe(scrollTop);
        expect(await canvas.boundingBox()).toEqual(area);
      }
      await activate(back);
      await expect(forward).toBeEnabled({ timeout: PREPARE });
      await verifyCamera(initial);
      await activate(forward);
      await expect(back).toBeEnabled({ timeout: PREPARE });
      await verifyCamera(turned);
      await gesture("orbit-back", t => [point(0.28, 0.45 + t * 0.16)]);
      const beforeZoom = await renderedStageSample(canvas);
      await gesture("pinch", t => [point(0.36 - t * 0.1, 0.48), point(0.64 + t * 0.1, 0.48, 2)]);
      await expect(editor).toHaveAttribute("data-step", "frame");
      await checkStageAssistantLayout(page, info, "zoom");
      const zoomed = await renderedStageSample(canvas);
      await activate(back);
      await expect(forward).toBeEnabled({ timeout: PREPARE });
      await verifyCamera(beforeZoom);
      await activate(forward);
      await expect(back).toBeEnabled({ timeout: PREPARE });
      await verifyCamera(zoomed);

      // 간편·정밀 왕복 후에도 같은 캔버스와 선택을 유지하고 정밀 전용 카메라 조작만 끝낸다.
      const original = await canvas.evaluateHandle(node => node);
      await openStudioBg3dProfessionalMode(dialog, PREPARE);
      await expect(history).toHaveCount(0);
      const pin = dialog.locator("[data-mobile-pin-control]");
      if (await pin.isVisible() && await pin.getAttribute("aria-pressed") === "true") await activate(pin);
      await activate(dialog.getByTestId("bg3d-mobile-viewport-more-btn"));
      await activate(dialog.getByRole("button", { name: "4분할 뷰", exact: true }));
      const split = dialog.locator("[data-bg3d-quad-view]");
      await expect(split).toBeVisible();
      const play = dialog.getByRole("button", { name: "턴테이블 회전", exact: true });
      await activate(play);
      await expect(dialog.getByRole("button", { name: "턴테이블 정지", exact: true })).toHaveAttribute("aria-pressed", "true");
      const assistant = dialog.getByRole("button", { name: "간편", exact: true });
      await activate(assistant);
      await waitForStageAssistant(dialog, activate);
      await expect(split).toHaveCount(0);
      await expect(viewport).toHaveAttribute(selection, selected);
      expect(await canvas.evaluate((node, before) => node === before, original)).toBe(true);
      await original.dispose();
      // 자동 회전 도중 벽 뒤로 돌아갔더라도 도우미에서는 회전 전 인물 구도로 돌아온다.
      await expect.poll(async () => changedArea(zoomed, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.045);
      const stopped = await renderedStageSample(canvas);
      await page.screenshot({ path: info.outputPath("single-view.png") });
      await openStudioBg3dProfessionalMode(dialog, PREPARE);
      await expect(play).toHaveAttribute("aria-pressed", "false");
      await expect(split).toHaveCount(0);
      await activate(assistant);
      await waitForStageAssistant(dialog, activate);
      await expect.poll(async () => changedArea(stopped, await frameSample(canvas)), { timeout: PREPARE }).toBeLessThan(0.045);
      await page.setViewportSize({ width: 320, height: 568 });
      await checkCameraButtons();
      await checkStageAssistantLayout(page, info, "compact-history");
      await page.screenshot({ path: info.outputPath("camera-history-320.png") });
      assertClean();
    } finally {
      await session.detach();
      await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
    }
  },
);
