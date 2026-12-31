import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { decodePng } from "image-js";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";

import {
  changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, openStageFilters, openStageGoals,
  PREPARE, renderedStageSample, waitForStageAssistant,
} from "./helpers/studio-stage-journey";

test.use({
  viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
});

async function openGestureFrame(page: Page, { prepare, openTool, activate }: ReturnType<typeof createStudioStageJourney>,
  scene: "창가" | "우체통" = "창가") {
  await prepare(page, "/studio/draft/gestures-" + randomUUID() + "?workspace=draw");
  await openTool(page, "bg3d");
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  const editor = await waitForStageAssistant(dialog, activate);
  const library = editor.getByTestId("webtoon-stage-library");
  if (scene === "우체통") {
    await openStageGoals(editor, activate);
    await activate(editor.locator('[data-scene-goal="props"]'));
  }
  await openStageFilters(library, activate);
  if (scene === "우체통") {
    const search = library.getByRole("searchbox", { name: "건물과 소품 검색" });
    await search.fill("거리 우체통");
    await search.blur();
    await activate(library.getByTestId("webtoon-stage-add-refined-v8-mailbox"));
  } else {
    await library.getByRole("searchbox", { name: "장면 검색" }).fill("아침 창가");
    await activate(library.getByTestId("webtoon-stage-add-window-call"));
  }
  await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
  if (scene === "우체통") {
    if (await editor.getAttribute("data-sheet-state") === "peek") {
      await activate(editor.getByRole("button", { name: "도구 패널 펼치기", exact: true }));
    }
    const picker = editor.getByRole("combobox", { name: "장면에서 편집할 물체" });
    const item = picker.locator("option:enabled");
    await expect(item).toHaveText([/거리 우체통/u], { timeout: PREPARE });
    const value = await item.getAttribute("value");
    if (!value) throw new Error("우체통의 장면 식별자가 없습니다.");
    await picker.selectOption(value);
  }
  await activate(editor.locator(".scene-assistant__primary"));
  await expect(editor).toHaveAttribute("data-step", "frame");
  return { dialog, editor };
}

async function expectActionTarget(button: Locator) {
  await expect(button).toBeEnabled({ timeout: PREPARE });
  await expect.poll(() => button.evaluate(node => {
    const { left, top, width, height } = node.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return { fingerSize: width >= 44 && height >= 44, hit: node.contains(hit) ? true : hit?.tagName ?? null };
  })).toEqual({ fingerSize: true, hit: true });
}

test("장면 고정 상태에서 뷰포트 추가 도구의 선택 맞춤을 탭한다", async ({ page, baseURL }, info) => {
  test.setTimeout(300_000);
  const journey = createStudioStageJourney(baseURL, true);
  try {
    const { dialog } = await openGestureFrame(page, journey);
    await openStudioBg3dProfessionalMode(dialog, PREPARE);
    const pin = dialog.getByRole("button", { name: "장면 고정", exact: true });
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    const viewport = dialog.getByTestId("studio-bg3d-viewport");
    const canvas = viewport.locator("canvas:visible").first();
    const selection = "data-studio-bg3d-viewport-selected-ids";
    await expect(viewport).toHaveAttribute(selection, /.+/u, { timeout: PREPARE });
    const before = await renderedStageSample(canvas, undefined, PREPARE);
    const selected = await viewport.getAttribute(selection);
    if (!selected) throw new Error("선택 맞춤에 사용할 물체가 없습니다.");

    async function tapButton(button: Locator) {
      await expectActionTarget(button);
      await button.tap();
    }
    const more = dialog.getByRole("button", { name: "뷰포트 추가 도구", exact: true });
    const tools = page.getByRole("group", { name: "모바일 3D 뷰포트 추가 도구", exact: true });
    await tapButton(more);
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(tools).toBeVisible();
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: info.outputPath("pinned-tools.png") });
    await tapButton(tools.getByRole("button", { name: "선택 맞춤", exact: true }));
    await expect(tools).toBeHidden();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(more).toBeFocused();
    await renderedStageSample(canvas, before, PREPARE);
    await expect(pin).toHaveAttribute("aria-pressed", "true");
    await expect(viewport).toHaveAttribute(selection, selected);
    await page.screenshot({ path: info.outputPath("pinned-selection.png") });
    journey.assertClean();
  } finally {
    await info.attach("stage-diagnostics", { body: JSON.stringify(journey.diagnostics, null, 2), contentType: "application/json" });
  }
});

test("휴대폰에서 고정을 풀고 같은 3D 화면을 연속으로 돌리고 두 손가락으로 확대한다",
  async ({ page, baseURL, context }, info) => {
    test.setTimeout(300_000);
    const journey = createStudioStageJourney(baseURL, true);
    const { activate, assertClean, diagnostics } = journey;
    const session = await context.newCDPSession(page);
    try {
      const { dialog, editor } = await openGestureFrame(page, journey);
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

// 정밀형 우체통의 붉은 몸체는 나무 기둥 위에 있다. 가장자리 도구와 바닥의 변형 축은 세지 않는다.
function mailboxProjection(png: Buffer) {
  const image = decodePng(png).convertColor("RGBA");
  const { width, height } = image;
  const { data } = image.getRawImage();
  let pixels = 0, span = 0, rows = 0, columns = 0;
  for (let y = Math.floor(height * 0.04); y < height / 2; y++) {
    let red = 0, rowX = 0;
    for (let x = Math.floor(width * 0.2); x < width * 0.8; x++) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > 70 && r > g * 1.38 && r > b * 1.38 && r - g > 32) {
        red++;
        rowX += x;
      }
    }
    if (red < 3) continue;
    pixels += red;
    span = Math.max(span, red);
    rows += y * red;
    columns += rowX;
  }
  const count = Math.max(1, pixels);
  return { pixels, span, centerX: columns / count / width, centerY: rows / count / height };
}

type Mailbox = ReturnType<typeof mailboxProjection>;

function sameMailbox(a: Mailbox, b: Mailbox) {
  return Math.abs(a.pixels - b.pixels) <= a.pixels * 0.1 && Math.abs(a.span - b.span) <= Math.max(2, a.span * 0.1)
    && Math.abs(a.centerX - b.centerX) < 0.015 && Math.abs(a.centerY - b.centerY) < 0.015;
}

async function visibleMailbox(canvas: Locator, matches: (frame: Mailbox) => boolean = () => true) {
  let current: Mailbox = { pixels: 0, span: 0, centerX: 0, centerY: 0 };
  await expect.poll(async () => {
    const prior = current;
    current = mailboxProjection(await canvas.screenshot({ scale: "css" }));
    return current.pixels >= 24 && sameMailbox(prior, current) && matches(current) ? "ready" : current;
  }, { timeout: 30_000, message: "우체통의 붉은 몸체가 목표 구도에서 안정적으로 보이는지 확인합니다." }).toBe("ready");
  return current;
}

for (const [width, height] of [[375, 812], [1440, 900]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 정밀 편집", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });

    test("선택 확대에서 소품을 살펴보고 카메라와 실행 취소 기록을 유지한다", async ({ page, baseURL }, info) => {
      test.setTimeout(300_000);
      const journey = createStudioStageJourney(baseURL, mobile);
      const { activate } = journey;
      try {
        const { dialog, editor } = await openGestureFrame(page, journey, "우체통");
        const viewport = dialog.getByTestId("studio-bg3d-viewport");
        const canvas = viewport.locator("canvas:visible").first();
        const selection = "data-studio-bg3d-viewport-selected-ids";
        await expect(viewport).toHaveAttribute(selection, /.+/u, { timeout: PREPARE });
        const selected = await viewport.getAttribute(selection);
        if (!selected) throw new Error("확대할 우체통이 선택되지 않았습니다.");

        // 실제 카메라 조정을 마지막 편집으로 남긴다. 두 번 물러나 선택물이 화면의 65%보다 작게 보이게 한다.
        const farther = editor.getByRole("button", { name: "더 멀리", exact: true });
        const initial = await visibleMailbox(canvas);
        await activate(farther);
        const near = await visibleMailbox(canvas, frame => frame.pixels < initial.pixels * 0.9);
        await activate(farther);
        const far = await visibleMailbox(canvas, frame => frame.pixels < near.pixels * 0.9);

        await openStudioBg3dProfessionalMode(dialog, PREPARE);
        const preview = dialog.getByTestId("stage-selection-preview").filter({ visible: true });
        await expect(preview).toHaveAccessibleName("선택 확대");
        await expect(preview).toHaveAttribute("aria-pressed", "false");
        await expectActionTarget(preview);
        await expect(preview).toBeInViewport({ ratio: 0.99 });
        await expect(viewport).toHaveAttribute(selection, selected);
        await expect(canvas).toBeInViewport({ ratio: 0.95 });
        const before = await visibleMailbox(canvas);
        const bounds = await canvas.boundingBox();
        if (!bounds || bounds.width < 240 || bounds.height < 144) throw new Error("확대할 뷰포트가 너무 작습니다.");
        await page.screenshot({ path: info.outputPath("selection-before.png") });

        await activate(preview);
        await expect(preview).toHaveAttribute("aria-pressed", "true");
        await expect(viewport).toHaveAttribute("data-stage-selection-preview", "true");
        await expect(viewport).toHaveJSProperty("inert", true);
        await expect(viewport).toHaveAttribute(selection, selected);
        await expectActionTarget(preview);
        const enlarged = await visibleMailbox(canvas, frame => frame.pixels > before.pixels * 1.3 && frame.span > before.span * 1.1);
        await expect(canvas).toBeInViewport({ ratio: 0.95 });
        expect(await canvas.boundingBox()).toMatchObject({ width: bounds.width, height: bounds.height });
        await page.screenshot({ path: info.outputPath("selection-enlarged.png") });
        if (mobile) await activate(preview);
        else await page.keyboard.press("Escape");
        await expect(preview).toHaveAttribute("aria-pressed", "false");
        await expect(viewport).not.toHaveAttribute("data-stage-selection-preview", "true");
        await expect(viewport).toHaveJSProperty("inert", false);
        await expect(viewport).toHaveAttribute(selection, selected);
        const restored = await visibleMailbox(canvas, frame => sameMailbox(before, frame));
        await info.attach("selection-projections", { body: JSON.stringify({ before, enlarged, restored }), contentType: "application/json" });

        await activate(dialog.getByRole("button", { name: mobile ? "간편" : "장면 도우미", exact: true }));
        const assistant = await waitForStageAssistant(dialog, activate);
        if (await assistant.getAttribute("data-step") === "arrange") {
          await activate(assistant.locator(".scene-assistant__primary"));
        }
        await expect(assistant).toHaveAttribute("data-step", "frame");
        const redo = assistant.getByRole("button", { name: "장면 다시 실행", exact: true });
        await expect(redo).toBeDisabled();
        await visibleMailbox(canvas, frame => sameMailbox(far, frame));
        await activate(assistant.getByRole("button", { name: "장면 실행 취소", exact: true }));
        await visibleMailbox(canvas, frame => sameMailbox(near, frame));
        await activate(redo);
        await visibleMailbox(canvas, frame => sameMailbox(far, frame));
        await expect(redo).toBeDisabled();
        journey.assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(journey.diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}

// The red mailbox is a real downloaded catalog model, not a painted DOM target.
// Use an interior red pixel of its rendered body, avoiding gizmo/axis lines and anti-aliased edges.
function mailboxPickPixel(png: Buffer) {
  const image = decodePng(png).convertColor("RGBA");
  const { width, height } = image;
  const { data } = image.getRawImage();
  const red = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return data[i] > 70 && data[i] > data[i + 1] * 1.38 && data[i] - data[i + 2] > 32;
  };
  const candidates: { x: number; y: number }[] = [];
  for (let y = 8; y < height - 8; y++) {
    for (let x = 8; x < width - 8; x++) {
      if (red(x, y) && red(x - 2, y) && red(x + 2, y) && red(x, y - 2) && red(x, y + 2)) candidates.push({ x, y });
    }
  }
  if (candidates.length < 12) return null;
  const center = candidates.reduce((sum, point) => ({ x: sum.x + point.x / candidates.length, y: sum.y + point.y / candidates.length }), { x: 0, y: 0 });
  const point = candidates.reduce((best, item) => Math.hypot(item.x - center.x, item.y - center.y) < Math.hypot(best.x - center.x, best.y - center.y) ? item : best);
  return { ...point, pixels: candidates.length };
}

async function quadMailboxPixel(pane: Locator, minimumPixels = 12) {
  let sample = { x: 0, y: 0, pixels: 0 };
  await expect.poll(async () => {
    sample = mailboxPickPixel(await pane.screenshot({ scale: "css" })) ?? { x: 0, y: 0, pixels: 0 };
    return sample.pixels;
  }, { timeout: PREPARE }).toBeGreaterThanOrEqual(minimumPixels);
  return sample;
}

test.describe("desktop quad scene", () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  test("four-view shared scene renders and selects one actual model", async ({ page, baseURL }, info) => {
    test.setTimeout(300_000);
    const journey = createStudioStageJourney(baseURL, false);
    const { activate } = journey;
    try {
      const { dialog, editor } = await openGestureFrame(page, journey, "우체통");
      const lock = editor.getByRole("button", { name: "구도 고정", exact: true });
      if (await lock.getAttribute("aria-pressed") === "true") await activate(lock);
      await openStudioBg3dProfessionalMode(dialog, PREPARE);
      const viewport = dialog.getByTestId("studio-bg3d-viewport");
      const canvas = viewport.locator("canvas:visible");
      const selection = "data-studio-bg3d-viewport-selected-ids";
      await expect(viewport).toHaveCount(1);
      await expect(canvas).toHaveCount(1);
      await visibleMailbox(canvas);
      await expect(viewport).toHaveAttribute(selection, /^[^,]+$/u, { timeout: PREPARE });
      const selected = await viewport.getAttribute(selection);
      if (!selected) throw new Error("실제 우체통 선택을 확인할 수 없습니다.");
      const originalCanvas = await canvas.evaluateHandle(node => node);
      const openQuad = dialog.getByRole("button", { name: "4분할 뷰 열기", exact: true });
      const closeQuad = dialog.getByRole("button", { name: "단일 뷰로 복귀", exact: true });
      const split = viewport.locator("[data-bg3d-quad-view]");
      const panes = split.locator(":scope > div");
      const sceneAttribute = "data-bg3d-rendered-scene";
      async function checkSharedScene(expected?: string) {
        await expect(panes).toHaveCount(4);
        for (let i = 0; i < 4; i++) {
          await expect(panes.nth(i)).toBeVisible();
          await expect(panes.nth(i)).toHaveAttribute(sceneAttribute, /.+/u, { timeout: PREPARE });
        }
        const sceneIds = await panes.evaluateAll(elements => elements.map(node => node.getAttribute("data-bg3d-rendered-scene")));
        expect(new Set(sceneIds).size).toBe(1);
        const sceneId = sceneIds[0];
        if (!sceneId) throw new Error("4분할 장면 렌더 식별자가 없습니다.");
        if (expected) expect(sceneId).toBe(expected);
        await expect(canvas).toHaveCount(1);
        expect(await canvas.evaluate((node, original) => node === original, originalCanvas)).toBe(true);
        await expect(viewport).toHaveCount(1);
        return sceneId;
      }
      try {
        const more = viewport.getByTestId("bg3d-viewport-more-tools-btn");
        if (await more.getAttribute("aria-expanded") === "false") await activate(more);
        await expect(more).toHaveAttribute("aria-expanded", "true");
        await expect(openQuad).toBeVisible();
        await activate(openQuad);
        const sceneId = await checkSharedScene();
        await expect(viewport).toHaveAttribute(selection, selected);
        const front = panes.nth(2), right = panes.nth(3);
        // In each orthographic pane, an empty region must clear the same authoritative selection,
        // and hitting the actual rendered model must select the same stable entity id again.
        await front.click({ position: { x: 12, y: 12 } });
        await expect(viewport).toHaveAttribute(selection, "");
        const beforeZoom = await quadMailboxPixel(front);
        await front.hover();
        await page.mouse.wheel(0, -350);
        const enlarged = await quadMailboxPixel(front, Math.ceil(beforeZoom.pixels * 1.12));
        await front.click({ position: { x: enlarged.x, y: enlarged.y } });
        await expect(viewport).toHaveAttribute(selection, selected);
        await right.click({ position: { x: 12, y: 12 } });
        await expect(viewport).toHaveAttribute(selection, "");
        const fromRight = await quadMailboxPixel(right);
        await right.click({ position: { x: fromRight.x, y: fromRight.y } });
        await expect(viewport).toHaveAttribute(selection, selected);
        await checkSharedScene(sceneId);
        await page.screenshot({ path: info.outputPath("quad-shared-scene.png") });

        await activate(closeQuad);
        await expect(split).toHaveCount(0);
        await expect(canvas).toHaveCount(1);
        expect(await canvas.evaluate((node, original) => node === original, originalCanvas)).toBe(true);
        await expect(viewport).toHaveAttribute(selection, selected);
        await activate(openQuad);
        await checkSharedScene(sceneId);
        await expect(viewport).toHaveAttribute(selection, selected);
        journey.assertClean();
      } finally {
        await originalCanvas.dispose();
      }
    } finally {
      await info.attach("stage-diagnostics", { body: JSON.stringify(journey.diagnostics, null, 2), contentType: "application/json" });
    }
  });
});
