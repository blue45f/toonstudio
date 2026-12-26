import { readFile } from "node:fs/promises";

import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioExportPanel, openStudioLayerNavigator } from "../../scripts/lib/studio-shell-interactions";

import { activate, closeInspector, type WorkflowImage } from "./studio-auto-color-workflow";
import { confirmFixtureEditingRights } from "./studio-image-copy-rights";

export const SHADING_REGION_WIDTH = 160;
export const SHADING_REGION_HEIGHT = 120;

export async function regionFixture(page: Page): Promise<string> {
  // 실제 파일 선택에 쓰는 PNG만 만든다. 원고나 앱 상태에는 직접 쓰지 않는다.
  return page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("입력 PNG 표면이 없습니다.");
    context.fillStyle = "#ffffff"; context.fillRect(0, 0, width, height);
    context.fillStyle = "#785a46"; context.fillRect(24, 16, 112, 88);
    context.fillStyle = "#ffffff"; context.fillRect(60, 50, 16, 16);
    context.clearRect(32, 37, 5, 5);
    return canvas.toDataURL("image/png");
  }, { width: SHADING_REGION_WIDTH, height: SHADING_REGION_HEIGHT });
}

export async function selectImage(page: Page, id: string): Promise<void> {
  await openStudioLayerNavigator(page, 30_000);
  const row = page.locator('[id=' + JSON.stringify("studio-layer-" + id) + ']');
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.scrollIntoViewIfNeeded({ timeout: 10_000 });
  await row.press("Enter", { timeout: 10_000 });
  await expect(row).toHaveAttribute("aria-selected", "true");
}

export async function openShading(page: Page, id: string): Promise<Locator> {
  await selectImage(page, id);
  await activate(page.locator('[data-studio-inspector-primary-tab="properties"]').filter({ visible: true }));
  await activate(page.getByRole("tab", { name: "빠른 수정", exact: true }).filter({ visible: true }));
  const trigger = page.getByRole("button", { name: "자동 명암", exact: true }).filter({ visible: true });
  await expect(trigger).toHaveCount(1, { timeout: 10_000 });
  if (await trigger.getAttribute("aria-expanded") !== "true") await activate(trigger);
  const panel = page.getByTestId("studio-shading-assist-wired-panel").filter({ visible: true });
  await expect(panel).toBeVisible({ timeout: 30_000 });
  const region = panel.locator('[data-studio-shading-region="true"]');
  if (await region.getAttribute("open") === null) await activate(region.locator(":scope > summary"));
  const surface = region.getByRole("application", { name: "명암 적용 영역 선택", exact: true });
  const canvas = surface.locator('[data-studio-shading-region-canvas="true"]');
  await expect(surface).toHaveAttribute("aria-disabled", "false", { timeout: 30_000 });
  await expect(canvas).toHaveAttribute("width", String(SHADING_REGION_WIDTH));
  await expect(canvas).toHaveAttribute("height", String(SHADING_REGION_HEIGHT));
  return panel;
}

export function regionStatus(panel: Locator): Locator {
  return panel.locator('[data-studio-shading-region-status="true"]');
}

export async function expandShadingMobileInspector(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1440) >= 768) return;
  const size = page.locator('#studio-inspector[data-studio-mobile-sheet="true"] [data-studio-sheet-kind="props"][role="slider"]');
  if (!await size.count()) return;
  for (let index = 0; index < 2 && await size.getAttribute("aria-valuenow") !== "2"; index += 1) {
    await size.press("ArrowUp");
  }
  await expect(size).toHaveAttribute("aria-valuenow", "2");
}

export async function decodedRasterIdentity(page: Page, bytes: Uint8Array) {
  return page.evaluate(async input => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(input)], { type: "image/png" }));
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("PNG 분석 표면이 없습니다.");
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(pixels));
      return { width: bitmap.width, height: bitmap.height, digest: Array.from(new Uint8Array(digest)) };
    } finally { bitmap.close(); }
  }, Array.from(bytes));
}

export async function drawRegion(page: Page, panel: Locator, kind: "empty" | "rectangle" | "cancel"): Promise<void> {
  const surface = panel.getByRole("application", { name: "명암 적용 영역 선택", exact: true });
  const mobile = (page.viewportSize()?.width ?? 1440) < 768;
  if (mobile) await expandShadingMobileInspector(page);
  // A surface can intersect the viewport but still be occluded by the sticky
  // mobile inspector header. Center it before checking the actual touch points.
  await surface.evaluate(element => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  await expect(surface).toHaveAttribute("aria-disabled", "false");
  const bounds = await surface.boundingBox();
  if (!bounds || bounds.width < 100 || bounds.height < 75) throw new Error("실제 영역 선택 표면이 너무 작습니다.");
  const path = kind === "empty" ? [[0.5, 0.5]]
    : kind === "cancel" ? [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8]]
    : [[0.05, 0.25], [0.95, 0.25], [0.95, 0.75], [0.05, 0.75], [0.05, 0.25]];
  const points = path.map(([x, y]) => {
    if (x === undefined || y === undefined) throw new Error("라소 입력 좌표가 없습니다.");
    return { x: bounds.x + bounds.width * x, y: bounds.y + bounds.height * y };
  });
  const first = points[0]; if (!first) throw new Error("라소 시작점이 없습니다.");
  for (const point of points) {
    const result = await surface.evaluate((element, at) => {
      const hit = document.elementFromPoint(at.x, at.y);
      return { ok: hit === element, hit: hit?.tagName, hitClass: hit?.getAttribute("class") };
    }, point);
    expect(result.ok, JSON.stringify({ point, bounds, ...result })).toBe(true);
  }
  if (mobile) {
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...first, id: 7, radiusX: 1, radiusY: 1, force: 1 }] });
      await expect(regionStatus(panel)).toHaveText("영역을 그리는 중이에요. 손을 떼거나 취소한 뒤 명암을 만들어 주세요.");
      for (const point of points.slice(1)) {
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, id: 7, radiusX: 1, radiusY: 1, force: 1 }] });
      }
      await session.send("Input.dispatchTouchEvent", { type: kind === "cancel" ? "touchCancel" : "touchEnd", touchPoints: [] });
    } finally { await session.detach(); }
  } else {
    await page.mouse.move(first.x, first.y); await page.mouse.down();
    await expect(regionStatus(panel)).toHaveText("영역을 그리는 중이에요. 손을 떼거나 취소한 뒤 명암을 만들어 주세요.");
    for (const point of points.slice(1)) await page.mouse.move(point.x, point.y, { steps: 3 });
    if (kind === "cancel") {
      // 포인터를 유지한 채 실제 취소 단추를 키보드로 실행한다.
      await panel.getByRole("button", { name: "영역 선택 취소", exact: true }).press("Enter");
    }
    await page.mouse.up();
  }
  await expect(regionStatus(panel)).toHaveText(kind === "cancel"
    ? "영역 선택을 취소했어요. 이전 영역을 유지해요."
    : kind === "empty" ? "선택 영역에 명암을 넣을 픽셀이 없어요. 영역을 다시 그리거나 전체 영역을 선택해 주세요."
      : "라소 영역을 선택했어요.", { timeout: 10_000 });
}

export async function nativePng(page: Page, image: WorkflowImage, info: TestInfo, name: string): Promise<Buffer> {
  await selectImage(page, image.id); await closeInspector(page);
  const panel = await openStudioExportPanel(page);
  const section = panel.locator('[data-studio-export-section="image-layers"]');
  await expect(section).toBeAttached({ timeout: 10_000 });
  for (const ancestor of await section.locator("xpath=ancestor::details").all()) {
    if (await ancestor.getAttribute("open") === null) await activate(ancestor.locator(":scope > summary"));
  }
  if (await section.getAttribute("open") === null) await activate(section.locator(":scope > summary"));
  await confirmFixtureEditingRights(section);
  const button = section.getByRole("button", { name: "선택 이미지 원본 크기 PNG", exact: true });
  await expect(button).toBeEnabled({ timeout: 10_000 });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), activate(button)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(name); await download.saveAs(path);
  const bytes = await readFile(path);
  await activate(panel.getByRole("button", { name: "닫기", exact: true }));
  await expect(panel).toHaveCount(0, { timeout: 10_000 });
  return bytes;
}

export async function shadingPixels(page: Page, bytes: Uint8Array) {
  return page.evaluate(async input => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(input)], { type: "image/png" }));
    const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("PNG 분석 표면이 없습니다.");
    context.drawImage(bitmap, 0, 0); bitmap.close();
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let outsideAlpha = 0, insideAlpha = 0, transparentHoleAlpha = 0;
    for (let y = 0; y < canvas.height; y += 1) for (let x = 0; x < canvas.width; x += 1) {
      const alpha = data[(y * canvas.width + x) * 4 + 3] ?? 0;
      const inside = x >= 24 && x < 136 && y >= 30 && y < 90;
      if (!inside && alpha > 0) outsideAlpha += 1;
      if (inside && alpha > 0) insideAlpha += 1;
      if (x >= 32 && x < 37 && y >= 37 && y < 42 && alpha > 0) transparentHoleAlpha += 1;
    }
    const rgba = (x: number, y: number) => Array.from(data.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 4));
    return { width: canvas.width, height: canvas.height, outsideAlpha, insideAlpha, transparentHoleAlpha,
      insideWhite: rgba(64, 56), insideBackground: rgba(12, 60), outsideSelection: rgba(80, 20) };
  }, [...bytes]);
}
