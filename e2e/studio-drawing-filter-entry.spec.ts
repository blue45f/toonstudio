import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { buffer } from "node:stream/consumers";

import { expect, type Page } from "@playwright/test";
import { decodePng } from "image-js";

import { STUDIO_FILTER_DIALOG_CATALOG } from "../apps/web/src/domains/creator/filter/studio-filter-catalog";
import { waitForStudioDrawingReady, waitForStudioFullToolsEntry } from "../scripts/lib/studio-drawing-readiness";
import { openStudioExportPanel, openStudioLayerNavigator, openStudioMainMenu, showStudioProjectWindowTools } from "../scripts/lib/studio-shell-interactions";

import { prepareDrawingGuest } from "./fixtures/studio-drawing-guest";
import { test } from "./fixtures/studio-durable-test";

test.beforeEach(prepareDrawingGuest);

const singleFilters = STUDIO_FILTER_DIALOG_CATALOG.map(({ kind }) => kind);

async function downloadCurrentArtwork(page: Page, pngPath?: string, scale?: 1 | 2) {
  const panel = await openStudioExportPanel(page);
  if (scale) {
    const manual = panel.locator('details[data-studio-export-manual="true"]');
    const sizeOptions = panel.locator('[data-studio-export-resolution="true"]');
    if (await manual.count() > 0) {
      const summary = manual.locator(":scope > summary");
      if (await manual.getAttribute("open") === null) await summary.press("Enter");
      await sizeOptions.getByRole("button", { name: `${scale}×`, exact: true }).press("Enter");
      await expect(summary).toContainText(`${scale}×`);
    } else {
      const summary = sizeOptions.locator(":scope > summary");
      await expect(summary).toContainText("이미지 크기 변경");
      if (await sizeOptions.getAttribute("open") === null) await summary.press("Enter");
      await sizeOptions.getByRole("button", { name: `${scale}×`, exact: true }).press("Enter");
      await expect(summary).toContainText(`${scale}×`);
    }
  }
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "PNG로 내려받기", exact: true }).click();
  const artwork = await download;
  if (pngPath) await artwork.saveAs(pngPath);
  const stream = await artwork.createReadStream();
  if (!stream) throw new Error("내보낸 원고 PNG를 읽을 수 없습니다.");
  const pixels = decodePng(await buffer(stream));
  const close = panel.getByRole("button", { name: "닫기", exact: true });
  if (await close.isVisible()) await close.click();
  return Buffer.from(pixels.getRawImage().data);
}

async function readPagePreview(page: Page) {
  const url = await page.locator("[data-studio-canvas-viewport] .konvajs-content").evaluate(stage => {
    const layers = [...stage.querySelectorAll("canvas")];
    if (!layers.length) throw new Error("표시 중인 원고 레이어가 없습니다.");
    const thumbnail = document.createElement("canvas");
    thumbnail.width = 320;
    thumbnail.height = Math.round(320 * layers[0].height / layers[0].width);
    const drawing = thumbnail.getContext("2d");
    if (!drawing) throw new Error("원고 픽셀을 읽지 못했습니다.");
    for (const layer of layers) drawing.drawImage(layer, 0, 0, thumbnail.width, thumbnail.height);
    return thumbnail.toDataURL();
  });
  return decodePng(Buffer.from(url.substring(url.indexOf(",") + 1), "base64"));
}

async function drawTestStroke(page: Page, mobile: boolean) {
  await waitForStudioDrawingReady(page, { requireFullTools: true, timeoutMs: 90_000 });
  const pen = mobile
    ? page.locator('[data-studio-mobile-editing-dock="true"]').getByRole("button", { name: "펜", exact: true })
    : page.locator('[data-studio-rail-tool-id="pen"]');
  await waitForStudioFullToolsEntry(page, pen, 90_000);
  const viewport = page.locator("[data-studio-canvas-viewport]").first();
  await expect(viewport).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
  if (await pen.getAttribute("aria-pressed") !== "true") await pen.click();
  await expect(pen).toHaveAttribute("aria-pressed", "true");
  const stage = viewport.locator(".konvajs-content");
  await expect(stage).toBeVisible();
  const fractions = [[0.48, 0.43], [0.56, 0.53]] as const;
  const strokePoints = () => viewport.evaluate((node, positions) => {
    const box = node.getBoundingClientRect();
    return positions.map(([x, y]) => ({ x: box.x + box.width * x, y: box.y + box.height * y }));
  }, fractions);
  await expect.poll(async () => {
    const points = await strokePoints();
    return stage.evaluate((node, coordinates) => coordinates.every(({ x, y }) => {
      const target = document.elementFromPoint(x, y);
      return target?.tagName === "CANVAS" && node.contains(target);
    }), points);
  }, { message: "획의 시작과 끝이 화면에 표시된 원고 캔버스를 가리킨다" }).toBe(true);
  const [start, end] = await strokePoints();
  if (!start || !end) throw new Error("획의 시작과 끝 좌표를 찾을 수 없습니다.");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: /^(되돌리기 · 실행취소|되돌리기)$/u }).filter({ visible: true })).toBeEnabled();
}

test("320px 원고에서 그린 부분을 검색으로 선택하고 가로 이동 없이 경계를 조절한다", { tag: "@drawing-canvas" }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/studio/draft/drawing-filter-entry-${randomUUID()}?uiMode=full`, { waitUntil: "domcontentloaded" });
  await drawTestStroke(page, true);
  await page.locator('[data-studio-clarity-more-trigger="true"]').filter({ visible: true }).click();
  const tasks = page.getByRole("dialog", { name: "원고 도구" });
  const search = tasks.getByRole("searchbox");
  await search.fill("영역 선택");
  await expect(tasks.locator("[data-studio-pixel-tool]")).toHaveCount(6);
  await search.fill("네모 선택");
  await expect(tasks.getByRole("button", { name: "사각 선택" })).toBeEnabled();
  await search.press("Enter");
  await expect(tasks).toBeHidden();
  const viewport = page.locator("[data-studio-canvas-viewport]").first();
  await expect(viewport).toHaveAttribute("data-studio-canvas-input-state", "ready");
  const bounds = await viewport.boundingBox();
  if (!bounds) throw new Error("선택 영역을 그릴 캔버스를 찾을 수 없습니다.");
  await page.mouse.move(bounds.x + bounds.width * .32, bounds.y + bounds.height * .38);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * .68, bounds.y + bounds.height * .57, { steps: 18 });
  await page.mouse.up();
  const hud = page.getByRole("toolbar", { name: "픽셀 선택 빠른 작업" });
  await expect(hud).toBeVisible({ timeout: 15_000 });
  const feather = hud.getByRole("spinbutton", { name: "선택 페더 픽셀" });
  await expect.poll(() => hud.evaluate(node => {
    const box = node.getBoundingClientRect();
    const controls = Array.from(node.querySelectorAll("button, input"));
    return controls.filter(control => {
      const rect = control.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44 && rect.left >= Math.max(0, box.left)
        && rect.right <= Math.min(innerWidth, box.right) && rect.top >= box.top && rect.bottom <= box.bottom
        && control.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }).length;
  })).toBe(12);
  await feather.fill("8");
  await feather.press("Enter");
  await expect(feather).toHaveAttribute("aria-valuetext", "8px");
  await hud.getByRole("button", { name: "픽셀 선택 해제" }).click();
  await expect(hud).toBeHidden();
});

test("데스크톱 원고 상단의 실행 취소·다시 실행과 메뉴가 겹치지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(`/studio/draft/filter-toolbar-${randomUUID()}?uiMode=full&startTool=draw`, { waitUntil: "domcontentloaded" });
  await drawTestStroke(page, false);
  const toolbar = page.locator('[data-studio-drawing-clarity-header="true"]:not(.studio-drawing-clarity-mobile-header)');
  const undo = toolbar.getByRole("button", { name: "되돌리기 · 실행취소", exact: true });
  const redo = toolbar.getByRole("button", { name: "다시 · 다시실행", exact: true });
  for (const width of [1180, 1240, 1279, 1280, 1440, 1599, 1600, 1999, 2000, 2400]) {
    await page.setViewportSize({ width, height: 960 });
    await expect.poll(() => toolbar.evaluate(header => {
      const right = header.getBoundingClientRect().right;
      return Math.ceil(Math.max(...Array.from(header.children, child => child.getBoundingClientRect().right)) - right);
    }), { message: `${width}px 상단 버튼이 화면 밖으로 밀리지 않는다` }).toBeLessThanOrEqual(0);
    await undo.click({ trial: true });
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await undo.click();
  await redo.click();
  await expect(undo).toBeEnabled();
});

for (const width of [1440, 390]) {
  const mobile = width === 390;
  test(`${width}px 원고의 첫 필터 목록에서 선택을 바꾸고 적용·취소한다`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: mobile ? 844 : 960 });
    await page.goto(`/studio/draft/drawing-filter-entry-${randomUUID()}?uiMode=full`, { waitUntil: "domcontentloaded" });
    await drawTestStroke(page, mobile);

    async function openMosaic() {
      if (mobile) {
        await page.locator('[data-studio-clarity-more-trigger="true"]').filter({ visible: true }).click();
        const tasks = page.getByRole("dialog", { name: "원고 도구" });
        const category = tasks.locator('[data-drawing-task-category="drawing"]');
        if (!await category.isVisible()) await tasks.getByText("모든 원고 도구", { exact: true }).click();
        await category.click();
        const list = tasks.getByRole("combobox", { name: "필터 선택" });
        const ids = await list.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value));
        expect(ids).toEqual(expect.arrayContaining(singleFilters));
        await expect(list.locator('option[value="mosaic"]')).toBeEnabled();
        await list.selectOption("mosaic");
      } else {
        const list = await openStudioMainMenu(page, "filter");
        await expect(page.locator("[data-studio-brush-active-pill]").filter({ visible: true })).toContainText("브러시");
        expect(await list.locator("[data-studio-menu-item-id]").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-studio-menu-item-id")))).toEqual(expect.arrayContaining(singleFilters));
        await list.locator('[data-studio-menu-item-id="mosaic"]').click();
      }
      const dialog = page.getByRole("dialog", { name: "모자이크 / 픽셀화", exact: true });
      await expect(dialog).toBeVisible({ timeout: 45_000 });
      return dialog;
    }

    const initial = await openMosaic();
    await initial.getByRole("button", { name: /다른 필터 둘러보기/u }).click();
    await expect(initial.locator("[data-studio-filter-gallery-card]")).toHaveCount(singleFilters.length);
    await initial.locator('[data-studio-filter-gallery-card="gaussian-blur"]').click();
    const blur = page.getByRole("dialog", { name: "가우시안 블러", exact: true });
    await expect(blur.getByRole("slider", { name: "반지름", exact: true })).toBeVisible();
    await blur.getByRole("button", { name: "취소", exact: true }).click();
    await expect(blur).toBeHidden();
    const apply = await openMosaic();
    await testInfo.attach(`filter-selected-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    await apply.getByRole("button", { name: "적용", exact: true }).click();
    await expect(apply).toBeHidden({ timeout: 45_000 });
    await expect(page.getByRole("status").filter({ hasText: "원본을 보존한 페이지 필터 레이어를 추가했어요" }).first()).toBeVisible();
  });
}

test("가로 태블릿에서 브러시 초점을 복원하고 작업 메뉴의 엠보스를 적용·되돌린다", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`/studio/draft/tablet-image-tools-${randomUUID()}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-studio-canvas-viewport]").first())
    .toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
  await expect(page.locator('[data-studio-clarity-menu-trigger="true"]').filter({ visible: true })).toBeVisible();
  const layers = await openStudioMainMenu(page, "layer");
  const filePicker = page.waitForEvent("filechooser");
  await layers.getByRole("menuitem", { name: /^이미지…/u }).click();
  await (await filePicker).setFiles("apps/web/public/assets/studio/cc0-20260906/previews/kenney-watercraft-boat-speed-b.png");

  const tools = page.locator(".studio-drawing-selected-tools");
  const brush = tools.getByRole("button", { name: "브러시", exact: true });
  await expect(brush).toBeInViewport();
  await brush.press("Enter");
  await page.getByRole("button", { name: "펜·브러시 · 닫기" }).click();
  await expect(brush).toBeFocused();
  // 가져온 배의 모래색 선체에서 픽셀을 읽어 도구 초점이나 상태 알림에 영향을 받지 않는다.
  const hull = new Map<number, number>();
  await expect.poll(async () => {
    const image = await readPagePreview(page);
    hull.clear();
    for (let i = 0; i < image.size; i++) {
      const [r, g, b] = image.getPixelByIndex(i);
      if (r > 230 && g > 210 && g < 241 && b > 145 && b < 195) hull.set(i, (r << 16) | (g << 8) | b);
    }
    return hull.size;
  }).toBeGreaterThan(30);
  async function changedHullPixels() {
    const image = await readPagePreview(page);
    let different = 0;
    for (const [index, color] of hull) {
      const [r, g, b] = image.getPixelByIndex(index);
      if (((r << 16) | (g << 8) | b) !== color) different++;
    }
    return different;
  }
  const filterMenu = await openStudioMainMenu(page, "filter");
  const emboss = filterMenu.locator('[data-studio-menu-item-id="emboss"]');
  await expect(emboss).toBeVisible();
  await emboss.press("Enter");
  const dialog = page.getByRole("dialog", { name: /엠보스/u });
  await expect(dialog.getByText("선택한 이미지 레이어에 비파괴 필터로 적용해요.")).toBeVisible();
  // SW가 모듈을 캐시해도 실제 Worker의 첫 처리 요청을 늦춘 뒤 원래 요청과 전송 버퍼를 그대로 보낸다.
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    const queued: Array<() => void> = [];
    Worker.prototype.postMessage = function (this: Worker, ...args: [message: unknown, options?: Transferable[] | StructuredSerializeOptions]) {
      const [message] = args;
      if (typeof message === "object" && message !== null && "type" in message
        && typeof message.type === "string" && message.type.startsWith("studio-image-filter/")) {
        queued.push(() => Reflect.apply(post, this, args));
        document.documentElement.dataset.heldFilterMessages = String(queued.length);
      } else {
        Reflect.apply(post, this, args);
      }
    };
    window.addEventListener("qa-release-filter-processing", () => {
      Worker.prototype.postMessage = post;
      for (const send of queued) send();
      delete document.documentElement.dataset.heldFilterMessages;
    }, { once: true });
  });
  const releaseWorker = () => page.evaluate(() => { window.dispatchEvent(new Event("qa-release-filter-processing")); });
  try {
    await dialog.getByRole("button", { name: "적용", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-held-filter-messages", /^[1-9]\d*$/);
    const progress = page.getByRole("progressbar", { name: "필터 렌더링" });
    await expect(progress).toBeVisible();
    await new Promise(resolve => setTimeout(resolve, 4_500));
    await expect(progress).toBeVisible();
    await releaseWorker();
    await expect(progress).toBeHidden({ timeout: 45_000 });
    await expect.poll(changedHullPixels).toBeGreaterThan(30);
    const filteredPixels = await downloadCurrentArtwork(page);
    await page.getByRole("button", { name: "되돌리기 · 실행취소", exact: true }).click();
    await expect.poll(changedHullPixels).toBe(0);
    const restoredPixels = await downloadCurrentArtwork(page);
    expect(restoredPixels.length).toBe(filteredPixels.length);
    expect(restoredPixels.equals(filteredPixels)).toBe(false);
  } finally {
    if (!page.isClosed()) await releaseWorker();
  }
});

test("여러 줄인 프로젝트 메뉴에서 포인터를 옮겨 필터를 열 수 있다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/studio/draft/project-filter-${randomUUID()}`, { waitUntil: "domcontentloaded" });
  await drawTestStroke(page, true);
  await showStudioProjectWindowTools(page);
  const menus = page.getByRole("menubar", { name: "프로젝트 메뉴" });
  await menus.getByRole("menuitem", { name: "캔버스", exact: true }).hover();
  await expect(menus.getByRole("menuitem", { name: "캔버스", exact: true })).toHaveAccessibleDescription(/도우미/u);
  await menus.getByRole("menuitem", { name: "필터", exact: true }).click();
  await page.getByRole("menu", { name: "필터", exact: true }).getByRole("menuitem", { name: /^필터 갤러리/u }).click();
  const gallery = page.getByRole("dialog", { name: /필터 갤러리/u });
  await gallery.getByRole("searchbox", { name: "효과 검색" }).fill("명도 반전");
  await gallery.getByRole("list", { name: "효과 목록" }).getByRole("button", { name: /^명도 반전/u }).click();
  await expect(gallery.getByRole("list", { name: "쌓인 효과" }).getByRole("button", { name: "명도 반전 끄기" })).toBeVisible();
  await gallery.getByRole("button", { name: "적용", exact: true }).click();
  await expect(gallery).toBeHidden({ timeout: 45_000 });
});

test("첫 필터 엔진 수신이 늦어도 취소·다시 선택해 원고에 한 번만 적용한다", async ({ page, context }, info) => {
  let releaseAssets: (() => void) | undefined;
  const held = new Promise<void>(resolve => { releaseAssets = resolve; });
  let delayFilterEngine = false;
  let delayedWorkers = 0;
  await context.route(/\/studio-svg-export\.worker(?:-[^/?.]+)?\.(?:js|ts)(?:\?|$)/u, async (route) => {
    if (!delayFilterEngine) return route.continue();
    delayedWorkers++;
    await held;
    await route.continue().catch(error => {
      if (!page.isClosed() && !String(error).includes("Target closed")) throw error;
    });
  });
  try {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(`/studio/draft/slow-first-filter-${randomUUID()}?uiMode=full`, { waitUntil: "domcontentloaded" });
    await drawTestStroke(page, false);
    const original = await downloadCurrentArtwork(page, info.outputPath("mosaic-before.png"));
    // 내보내기에서 사용한 워커와 분리해, 새로 연 원고의 첫 필터 엔진부터 지연시킨다.
    delayFilterEngine = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-studio-canvas-viewport]").first()).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
    const open = async () => {
      const menu = await openStudioMainMenu(page, "filter");
      await menu.locator('[data-studio-menu-item-id="mosaic"]').click();
    };
    const preparing = page.locator('[data-studio-filter-preparing="true"]');
    await open();
    await expect(preparing).toBeVisible();
    await expect.poll(() => delayedWorkers).toBeGreaterThan(0);
    await preparing.getByRole("button", { name: "취소" }).click();
    await expect(preparing).toBeHidden();
    await open();
    await expect(preparing).toBeVisible();
    // 이전 3초 제한을 넘어 실제 모듈 요청을 보류한 뒤 같은 요청을 재개한다.
    await new Promise(resolve => setTimeout(resolve, 4_500));
    await expect(preparing).toBeVisible();
    releaseAssets?.();
    const dialog = page.getByRole("dialog", { name: "모자이크 / 픽셀화", exact: true });
    await expect(dialog).toHaveCount(1, { timeout: 45_000 });
    // 지연 작업이 끝나면 안내가 잠시 표시된다. 누르기 전부터 확인해야 닫힌 뒤의 토스트를 놓치지 않는다.
    const done = page.getByRole("status").filter({ hasText: "원본을 보존한 페이지 필터 레이어를 추가했어요" }).first();
    await Promise.all([
      expect(done).toBeVisible({ timeout: 45_000 }),
      dialog.getByRole("button", { name: "적용", exact: true }).click(),
    ]);
    await expect(dialog).toBeHidden();
    const filtered = await downloadCurrentArtwork(page, info.outputPath("mosaic-applied.png"));
    expect(filtered.length).toBe(original.length);
    expect(filtered.equals(original)).toBe(false);
    const undo = page.getByRole("button", { name: "되돌리기 · 실행취소", exact: true }).filter({ visible: true });
    await undo.click({ timeout: 5_000 });
    const restored = await downloadCurrentArtwork(page, info.outputPath("mosaic-undo.png"));
    expect(restored.equals(original)).toBe(true);
    await page.getByRole("button", { name: "다시 · 다시실행", exact: true }).filter({ visible: true }).click();
    const repeated = await downloadCurrentArtwork(page, info.outputPath("mosaic-redo.png"));
    expect(repeated.equals(filtered)).toBe(true);
  } finally {
    releaseAssets?.();
    await context.unrouteAll({ behavior: "wait" });
  }
});

async function addFilterTestBitmap(page: Page) {
  const imageLayer = await openStudioMainMenu(page, "layer");
  const picker = page.waitForEvent("filechooser");
  await imageLayer.getByRole("menuitem", { name: /^이미지…/u }).click();
  await (await picker).setFiles("apps/web/public/assets/studio/cc0-20260906/previews/kenney-watercraft-boat-speed-b.png");
  const projectTools = page.getByRole("button", { name: "프로젝트 도구 닫기", exact: true });
  if (await projectTools.isVisible()) await projectTools.click();
}

async function openManuscriptFilter(page: Page, id: string) {
  const menu = await openStudioMainMenu(page, "filter");
  const item = menu.locator(`[data-studio-menu-item-id="${id}"]`);
  await expect(item).toBeEnabled({ timeout: 5_000 });
  await item.click();
  const dialog = page.locator('[role="dialog"][aria-labelledby="studio-filter-dialog-title"]');
  await expect(dialog).toBeVisible();
  return dialog;
}

test("비트맵과 펜 획이 있는 원고는 중립 보정 전후와 색 필터 실행 취소 후 1·2배 PNG의 모든 픽셀이 같다", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(`/studio/draft/filter-fidelity-${randomUUID()}?uiMode=full`, { waitUntil: "domcontentloaded" });
  await addFilterTestBitmap(page);

  const artwork = async (label: string) => {
    const pixels = [];
    for (const scale of [1, 2] as const) {
      pixels.push(await downloadCurrentArtwork(page, info.outputPath(`${label}-${scale}x.png`), scale));
    }
    return pixels;
  };
  const bitmap = await artwork("bitmap");
  await drawTestStroke(page, false);
  await openStudioLayerNavigator(page);
  const layers = page.locator('[data-studio-layer-row="true"]:visible');
  await expect(layers).toHaveCount(2);
  const original = await artwork("original");
  expect(original.map((pixels, i) => pixels.equals(bitmap[i]))).toEqual([false, false]);
  const editor = page.locator("[data-studio-history-undo-depth]");
  const depth = Number(await editor.getAttribute("data-studio-history-undo-depth"));
  expect(depth).toBeGreaterThanOrEqual(2);


  const readPreviewPixels = async () => Buffer.from((await readPagePreview(page)).getRawImage().data);
  // 내보낸 직후에는 화면을 그리는 층이 바뀌며 같은 획이 잠깐 두 번 그려진다. 0.5초 넘게 그대로인 화면을 기준으로 삼는다.
  let sourcePreview = await readPreviewPixels();
  let unchangedReads = 0;
  await expect.poll(async () => {
    const next = await readPreviewPixels();
    unchangedReads = next.equals(sourcePreview) ? unchangedReads + 1 : 0;
    sourcePreview = next;
    return unchangedReads;
  }, { intervals: [250], timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  const neutral = await openManuscriptFilter(page, "brightness-contrast");
  await expect(neutral.getByText(/합성 레이어로 만들고/u)).toBeVisible();
  await expect(neutral.getByRole("slider")).toHaveCount(2);
  for (const slider of await neutral.getByRole("slider").all()) await expect(slider).toHaveValue("0");
  await neutral.getByRole("slider").first().press("End");
  await expect.poll(async () => (await readPreviewPixels()).equals(sourcePreview), { timeout: 30_000 }).toBe(false);
  await neutral.getByRole("button", { name: "기본값", exact: true }).click();
  for (const slider of await neutral.getByRole("slider").all()) await expect(slider).toHaveValue("0");
  await expect.poll(async () => (await readPreviewPixels()).equals(sourcePreview), { timeout: 30_000 }).toBe(true);
  await neutral.getByRole("button", { name: "적용", exact: true }).click();
  await expect(neutral).toBeHidden();
  const unchanged = await artwork("neutral");
  expect(unchanged.map((pixels, i) => pixels.equals(original[i]))).toEqual([true, true]);
  await expect(layers).toHaveCount(2);
  await expect(editor).toHaveAttribute("data-studio-history-undo-depth", String(depth));

  const color = await openManuscriptFilter(page, "solarize");
  await color.getByRole("slider").first().press("ArrowUp");
  await color.getByRole("button", { name: "적용", exact: true }).click();
  await expect(color).toBeHidden();
  await expect(editor).toHaveAttribute("data-studio-history-undo-depth", String(depth + 1));
  const changed = await artwork("colored");
  expect(changed.map((pixels, i) => pixels.equals(original[i]))).toEqual([false, false]);
  await page.getByRole("button", { name: "되돌리기 · 실행취소", exact: true }).filter({ visible: true }).click();
  const restored = await artwork("color-undo");
  expect(restored.map((pixels, i) => pixels.equals(original[i]))).toEqual([true, true]);
  await expect(layers).toHaveCount(2);
  await expect(editor).toHaveAttribute("data-studio-history-undo-depth", String(depth));

  // 같은 탭에서 PNG 출력을 마치고도 원고의 다음 합성 작업을 바로 시작할 수 있어야 한다.
  for (const id of ["gaussian-blur", "motion-blur"]) {
    await test.step(id, async () => {
      const dialog = await openManuscriptFilter(page, id);
      await dialog.getByRole("slider").first().press("ArrowUp");
      await dialog.getByRole("button", { name: "적용", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(editor).toHaveAttribute("data-studio-history-undo-depth", String(depth + 1));
      await expect(layers).toHaveCount(3);
      const applied = await downloadCurrentArtwork(page, info.outputPath(`${id}-2x.png`), 2);
      expect(applied.equals(original[1])).toBe(false);
      await page.getByRole("button", { name: "되돌리기 · 실행취소", exact: true }).filter({ visible: true }).click();
      await expect(editor).toHaveAttribute("data-studio-history-undo-depth", String(depth));
      await expect(layers).toHaveCount(2);
      const undoPixels = await downloadCurrentArtwork(page, info.outputPath(`${id}-undo-2x.png`), 2);
      expect(undoPixels.equals(original[1])).toBe(true);
    });
  }
});

test("선택한 펜 레이어의 색 필터는 해당 획만 바꾸고 실행 취소하면 원본 PNG와 레이어가 복원된다", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(`/studio/draft/stroke-filter-${randomUUID()}?uiMode=full`, { waitUntil: "domcontentloaded" });
  await addFilterTestBitmap(page);
  await openStudioLayerNavigator(page);
  const rows = page.locator('[data-studio-layer-row="true"]:visible');
  await expect(rows).toHaveCount(1);
  const bitmapId = await rows.first().getAttribute("id");
  const bitmapFile = info.outputPath("underlying-bitmap.png");
  const bitmap = await downloadCurrentArtwork(page, bitmapFile, 1);
  const { width, channels } = decodePng(await readFile(bitmapFile));
  await drawTestStroke(page, false);
  await expect(rows).toHaveCount(2);
  const bitmapRow = page.locator(`[id="${bitmapId}"]`);
  const stroke = page.locator(`[data-studio-layer-row="true"]:not([id="${bitmapId}"]):visible`);
  const strokeId = await stroke.getAttribute("id");
  const sourceRow = page.locator(`[id="${strokeId}"]`);
  const original = await downloadCurrentArtwork(page, info.outputPath("selected-stroke-original.png"), 1);
  // 좁은 행은 왼쪽 끝이 순서 바꾸기 손잡이라서, 사람이 고르듯 레이어 이름을 누른다.
  await sourceRow.locator("[data-studio-layer-name-cell]").click();
  await expect(sourceRow).toHaveAttribute("aria-selected", "true");
  const editor = page.locator("[data-studio-history-undo-depth]");
  const depth = Number(await editor.getAttribute("data-studio-history-undo-depth"));
  const dialog = await openManuscriptFilter(page, "solarize");
  await expect(dialog.getByText(/선택한 레이어에만 효과를 적용해요/u)).toBeVisible();
  await dialog.getByRole("slider").first().press("ArrowUp");
  await dialog.getByRole("button", { name: "적용", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveAttribute("data-studio-history-undo-depth", String(depth + 1));
  await expect(rows).toHaveCount(3);
  await expect(sourceRow.locator('[data-studio-layer-row-action="visibility"]')).toHaveAccessibleName(/ 표시$/u);
  await expect(bitmapRow.locator('[data-studio-layer-row-action="visibility"]')).toHaveAccessibleName(/ 숨김$/u);

  const colored = await downloadCurrentArtwork(page, info.outputPath("selected-stroke-filtered.png"), 1);
  expect(colored.equals(original)).toBe(false);
  // 획의 실제 래스터 경계와 가장자리 안티앨리어싱 한 픽셀 밖은 비트맵까지 그대로여야 한다.
  let xMin = width, xMax = -1, yMin = Infinity, yMax = -1;
  for (let i = 0; i < original.length; i++) {
    if (bitmap[i] === original[i]) continue;
    const pixel = Math.floor(i / channels), x = pixel % width, y = Math.floor(pixel / width);
    xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
  }
  expect(xMax).toBeGreaterThan(xMin);
  let changedOutsideStroke = 0;
  for (let i = 0; i < original.length; i++) {
    if (original[i] === colored[i]) continue;
    const pixel = Math.floor(i / channels), x = pixel % width, y = Math.floor(pixel / width);
    if (x < xMin - 1 || x > xMax + 1 || y < yMin - 1 || y > yMax + 1) changedOutsideStroke++;
  }
  expect(changedOutsideStroke).toBe(0);

  await page.getByRole("button", { name: "되돌리기 · 실행취소", exact: true }).filter({ visible: true }).click();
  await expect(editor).toHaveAttribute("data-studio-history-undo-depth", String(depth));
  await expect(rows).toHaveCount(2);
  await expect(sourceRow.locator('[data-studio-layer-row-action="visibility"]')).toHaveAccessibleName(/ 숨김$/u);
  const restored = await downloadCurrentArtwork(page, info.outputPath("selected-stroke-undo.png"), 1);
  expect(restored.equals(original)).toBe(true);
});
