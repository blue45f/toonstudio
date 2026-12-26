import { readFile } from "node:fs/promises";

import { expect, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioExportPanel, openStudioLayerNavigator, openStudioMainMenu, selectStudioLayerThroughNavigator } from "../../scripts/lib/studio-shell-interactions";
import { enabledStudioHistoryControl } from "../../scripts/lib/studio-verify-history-controls.mts";

import { drawingRecord, type DrawingRecord } from "./studio-ai-drawing-layer-fixture";
import { confirmFixtureEditingRights } from "./studio-image-copy-rights";
import { downloadStudioProjectBackup } from "./studio-project-backup";

export type DrawingMode = "lineart" | "shadow";
export type DrawingScope = "selected" | "visible";
export interface DrawingBackup { readonly page: DrawingRecord; readonly elements: DrawingRecord[] }

export async function activateDrawingControl(control: Locator): Promise<void> {
  // tap과 click이 한 개의 대상·표시·활성·이벤트 수신 여부를 확인하고 화면 안으로 스크롤한다.
  // 같은 대상을 사전에 여러 번 찾으면 터치 원고에서 매 단계마다 큰 DOM을 다시 순회한다.
  if ((control.page().viewportSize()?.width ?? 1440) < 768) await control.tap({ timeout: 10_000 });
  else await control.click({ timeout: 10_000 });
}
export async function closeDrawingInspector(page: Page): Promise<void> {
  // Auto-color can retain a closed sheet offscreen. It is not an interactive dialog.
  const sheet = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]:not([inert])').filter({ visible: true });
  if (await sheet.count()) {
    await activateDrawingControl(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
    await expect(sheet).toHaveCount(0, { timeout: 10_000 });
    return;
  }
  if ((page.viewportSize()?.width ?? 1440) >= 768) return;
  const pane = page.locator("#studio-drawing-clarity-panel-layers").filter({ visible: true });
  if (await pane.count()) {
    await activateDrawingControl(pane.getByRole("button", { name: /레이어·속성 · 닫기|Layers and properties · Close/u }));
    await expect(pane).toHaveCount(0);
  }
}
async function closeExport(page: Page): Promise<void> {
  const panel = page.locator('[data-studio-export-menu-panel="true"]').filter({ visible: true });
  if (await panel.count()) { await page.keyboard.press("Escape"); await expect(panel).toHaveCount(0); }
}
export async function openDrawingEditor(page: Page): Promise<void> {
  await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
  const entry = (page.viewportSize()?.width ?? 1440) < 768 ? '[data-studio-clarity-more-trigger="true"]'
    : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]';
  const menuEntry = page.locator(entry).filter({ visible: true }).first();
  const showAllTools = page.locator('[data-studio-canvas-focus-toggle="show-all-tools"]').filter({ visible: true }).first();
  await showAllTools.or(menuEntry).first().waitFor({ state: "visible", timeout: 120_000 });
  if (await showAllTools.isVisible()) {
    await activateDrawingControl(showAllTools);
  }
  await menuEntry.waitFor({ state: "visible", timeout: 120_000 });
  await expect(page.locator("[data-studio-canvas-viewport]").first()).toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 90_000 });
}
export async function importDrawingImage(page: Page, src: string, name: string, expectedLayers: number): Promise<void> {
  const layer = await openStudioMainMenu(page, "layer");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), activateDrawingControl(layer.getByRole("menuitem", { name: /^이미지…/u }))]);
  await chooser.setFiles({ name, mimeType: "image/png", buffer: Buffer.from(src.slice("data:image/png;base64,".length), "base64") });
  await openStudioLayerNavigator(page, 30_000);
  await expect(page.locator('[data-studio-layer-row="true"]').filter({ visible: true })).toHaveCount(expectedLayers, { timeout: 30_000 });
  await closeDrawingInspector(page);
}
export async function selectDrawingImage(page: Page, id: string): Promise<void> {
  await selectStudioLayerThroughNavigator(page, id);
  await closeDrawingInspector(page);
}
export async function changeDrawingLayerFlag(page: Page, id: string, action: "visibility" | "lock"): Promise<void> {
  await openStudioLayerNavigator(page, 30_000);
  const row = page.locator("[id=" + JSON.stringify("studio-layer-" + id) + "]");
  await activateDrawingControl(row.locator('[data-studio-layer-row-action="' + action + '"]'));
  await closeDrawingInspector(page);
}
async function bytes(download: Download, info: TestInfo, name: string): Promise<Buffer> {
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(name); await download.saveAs(path);
  return readFile(path);
}
export async function drawingBackup(page: Page, info: TestInfo, name: string): Promise<DrawingBackup> {
  await closeExport(page); await closeDrawingInspector(page);
  const download = await downloadStudioProjectBackup(page, info, name);
  const envelope = drawingRecord(JSON.parse((await bytes(download, info, name)).toString("utf8")));
  expect(drawingRecord(envelope.format).id).toBe("toonstudio.studio-project");
  const payload = drawingRecord(envelope.payload); expect(payload.type).toBe("project");
  const data = drawingRecord(payload.data);
  if (!Array.isArray(data.pagesList)) throw new Error("정본 페이지 목록이 없습니다.");
  const current = data.pagesList.map(drawingRecord).find(value => value.id === data.currentPageId);
  if (!current || !Array.isArray(current.elements)) throw new Error("현재 원고가 없습니다.");
  return { page: current, elements: current.elements.map(drawingRecord) };
}
export async function openDrawingDialog(page: Page, mode: DrawingMode): Promise<Locator> {
  const menu = await openStudioMainMenu(page, "ai");
  await activateDrawingControl(menu.locator('[data-studio-menu-item-id="ai-assist"]'));
  const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
  await expect(workflow).toBeVisible({ timeout: 10_000 });
  await activateDrawingControl(workflow.getByRole("button", { name: mode === "lineart" ? "선화" : "효과", exact: true }));
  await activateDrawingControl(workflow.getByRole("button", { name: mode === "lineart" ? "AI 선따기 열기" : "AI 그림자 열기", exact: true }));
  const dialog = page.locator('[data-studio-ai-drawing-layer="true"]');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole("button", { name: mode === "lineart" ? "AI 선따기" : "AI 그림자", exact: true })).toHaveAttribute("aria-pressed", "true");
  return dialog;
}
export async function closeDrawingDialog(page: Page, dialog: Locator): Promise<void> {
  if (await dialog.count()) {
    await activateDrawingControl(dialog.getByRole("button", { name: "닫기", exact: true }));
    await expect(dialog).toHaveCount(0);
  }
  await closeDrawingInspector(page);
}
export async function prepareDrawingScope(dialog: Locator, scope: DrawingScope): Promise<void> {
  const radio = dialog.getByRole("radio", { name: scope === "selected" ? "선택한 이미지" : "보이는 원고", exact: true });
  await expect(radio).toBeEnabled({ timeout: 30_000 });
  if (!await radio.isChecked()) {
    const source = dialog.getByTestId("drawing-ai-source");
    const previous = await source.count() === 1 ? await source.getAttribute("src") : null;
    await activateDrawingControl(radio.locator("xpath=parent::label"));
    await expect(radio).toBeChecked();
    await expect.poll(async () => {
      if (await source.count() !== 1) return false;
      const current = await source.getAttribute("src");
      return current !== null && current !== previous;
    }, { timeout: 30_000 }).toBe(true);
  }
  await expect(radio).toBeChecked();
  const generate = dialog.getByTestId("drawing-ai-generate");
  await expect(generate).toBeDisabled();
  const rights = dialog.getByRole("checkbox", { name: "입력에 보이는 모든 그림·글을 AI로 보낼 권리와 허락이 있어요.", exact: true });
  await expect(rights).toBeEnabled({ timeout: 30_000 });
  await activateDrawingControl(rights.locator("xpath=parent::label"));
  await expect(rights).toBeChecked();
  await expect(generate).toBeEnabled({ timeout: 30_000 });
}
export async function drawingImageSrc(image: Locator): Promise<string> {
  await expect(image).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => image.evaluate(element => element instanceof HTMLImageElement ? element.naturalWidth : 0), { timeout: 30_000 }).toBeGreaterThan(0);
  const src = await image.getAttribute("src");
  if (!src?.startsWith("data:image/png;base64,")) throw new Error("실제 PNG 미리보기가 없습니다.");
  return src;
}
async function drawingImageSection(page: Page, id: string) {
  await selectDrawingImage(page, id);
  const panel = await openStudioExportPanel(page), section = panel.locator('[data-studio-export-section="image-layers"]');
  await expect(section).toBeAttached({ timeout: 10_000 });
  for (const ancestor of await section.locator("xpath=ancestor::details").all()) {
    if (await ancestor.getAttribute("open") === null) await activateDrawingControl(ancestor.locator(":scope > summary"));
  }
  if (await section.getAttribute("open") === null) await activateDrawingControl(section.locator(":scope > summary"));
  return section;
}
export async function expectUnverifiedDrawingBlocked(page: Page, id: string) {
  const section = await drawingImageSection(page, id);
  await expect(section.getByRole("button", { name: "선택 이미지 원본 크기 PNG", exact: true })).toBeDisabled();
  await expect(section.getByRole("checkbox", { name: /편집용으로 저장할 권한/u })).toHaveCount(0);
  await expect(page.getByTestId("studio-export-rights-block")).toBeVisible();
  await closeExport(page);
}
export async function drawingNativePng(page: Page, info: TestInfo, id: string, name: string): Promise<string> {
  const section = await drawingImageSection(page, id);
  await confirmFixtureEditingRights(section);
  const action = section.getByRole("button", { name: "선택 이미지 원본 크기 PNG", exact: true });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), activateDrawingControl(action)]);
  const png = await bytes(download, info, name);
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await closeExport(page);
  return "data:image/png;base64," + png.toString("base64");
}
export async function drawingHistory(page: Page, kind: "undo" | "redo"): Promise<void> {
  await closeExport(page); await closeDrawingInspector(page);
  await activateDrawingControl(await enabledStudioHistoryControl(page, kind, 10_000));
}

/** 내려받은 파일과 실제 입력·결과 PNG만 디코딩한다. 앱 상태를 주입하거나 수정하지 않는다. */
export async function drawingPixelFacts(page: Page, src: string) {
  return page.evaluate(async source => {
    const image = new Image(); image.src = source; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true }); if (!context) throw new Error("PNG 검증 표면 없음");
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0, green = 0, blue = 0, opaque = 0, transparent = 0, halfAlpha = 0, nonGray = 0, gray127 = 0, white = 0, nonBlackVisible = 0, maxAlpha = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const r = pixels[offset] ?? 0, g = pixels[offset + 1] ?? 0, b = pixels[offset + 2] ?? 0, a = pixels[offset + 3] ?? 0;
      if (a >= 80 && r > 100 && r > g + 5 && r > b + 30) red += 1;
      if (a >= 80 && g > r + 40 && g > b + 40) green += 1;
      if (a >= 80 && b > r + 50 && b > g + 40) blue += 1;
      if (a === 255) opaque += 1; if (a === 0) transparent += 1; if (a === 128) halfAlpha += 1;
      if (r !== g || g !== b) nonGray += 1;
      if (r === 127 && g === 127 && b === 127 && a === 255) gray127 += 1;
      if (r === 255 && g === 255 && b === 255 && a === 255) white += 1;
      if (a > 0 && (r !== 0 || g !== 0 || b !== 0)) nonBlackVisible += 1;
      maxAlpha = Math.max(maxAlpha, a);
    }
    const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(pixels).buffer);
    return { width: canvas.width, height: canvas.height, total: canvas.width * canvas.height,
      red, green, blue, opaque, transparent, halfAlpha, nonGray, gray127, white, nonBlackVisible, maxAlpha,
      corner: Array.from(pixels.subarray(0, 4)), pixelSha256: [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("") };
  }, src);
}
