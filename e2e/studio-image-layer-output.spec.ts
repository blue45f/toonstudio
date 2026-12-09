import { readFile } from "node:fs/promises";

import { expect, test, type Download, type Page, type TestInfo } from "@playwright/test";
import { unzipSync } from "fflate";

import { openStudioExportPanel, openStudioLayerNavigator, openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { enabledStudioHistoryControl } from "../scripts/lib/studio-verify-history-controls.mts";

import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("객체 형식이 아닌 출력입니다.");
  return Object.fromEntries(Object.entries(value));
}
function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("배열 형식이 아닌 출력입니다.");
  return value.map(record);
}
async function fileBytes(download: Download, info: TestInfo, name: string): Promise<Buffer> {
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(name);
  await download.saveAs(path);
  return readFile(path);
}
async function closeExport(page: Page): Promise<void> {
  const panel = page.locator('[data-studio-export-menu-panel="true"]').filter({ visible: true });
  if (await panel.count()) { await page.keyboard.press("Escape"); await expect(panel).toHaveCount(0); }
}
async function projectBackup(page: Page, info: TestInfo, name: string): Promise<Record<string, unknown>> {
  await closeExport(page);
  const menu = await openStudioMainMenu(page, "file");
  const pending = page.waitForEvent("download", { timeout: 60_000 });
  await menu.locator('[data-studio-menu-item-id="export-json"]').click();
  const envelope = record(JSON.parse((await fileBytes(await pending, info, name)).toString("utf8")));
  expect(record(envelope.format).id).toBe("toonstudio.studio-project");
  const payload = record(envelope.payload);
  expect(payload.type).toBe("project");
  return record(payload.data);
}
function imageFrom(project: Record<string, unknown>) {
  const pages = records(project.pagesList);
  const page = pages.find(value => value.id === project.currentPageId) ?? pages[0];
  if (!page) throw new Error("출력 원고에 페이지가 없습니다.");
  const images = records(page.elements).filter(element => element.type === "image");
  expect(images).toHaveLength(1);
  const image = images[0];
  if (!image || typeof image.src !== "string") throw new Error("출력 원고에 실제 이미지 원본이 없습니다.");
  return { page, image, src: image.src };
}
async function nativePixelDifference(page: Page, png: Buffer, source: string, opacity: number) {
  return page.evaluate(async ({ bytes, source, opacity }) => {
    const decode = async (blob: Blob) => {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("픽셀 검증 표면 없음");
      return { bitmap, canvas, context };
    };
    const actual = await decode(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    const expected = await decode(await (await fetch(source)).blob());
    actual.context.drawImage(actual.bitmap, 0, 0);
    expected.context.globalAlpha = opacity; expected.context.drawImage(expected.bitmap, 0, 0);
    actual.bitmap.close(); expected.bitmap.close();
    if (actual.canvas.width !== expected.canvas.width || actual.canvas.height !== expected.canvas.height) throw new Error("원본 크기가 달라졌습니다.");
    const a = actual.context.getImageData(0, 0, actual.canvas.width, actual.canvas.height).data;
    const b = expected.context.getImageData(0, 0, expected.canvas.width, expected.canvas.height).data;
    let changed = 0;
    for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) changed += 1;
    return { width: actual.canvas.width, height: actual.canvas.height, changed };
  }, { bytes: [...png], source, opacity });
}
async function documentPixelFacts(page: Page, png: Uint8Array, image: Record<string, unknown>) {
  return page.evaluate(async ({ bytes, x, y, width, height }) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("문서 PNG 검증 표면 없음");
    context.drawImage(bitmap, 0, 0); bitmap.close();
    const pixel = (px: number, py: number) => [...context.getImageData(Math.round(px), Math.round(py), 1, 1).data];
    return {
      width: canvas.width, height: canvas.height,
      left: pixel(x + width * 0.25, y + height * 0.5),
      right: pixel(x + width * 0.75, y + height * 0.5),
      outside: pixel(0, 0),
    };
  }, { bytes: [...png], x: Number(image.x), y: Number(image.y), width: Number(image.width), height: Number(image.height) });
}

/** 실제 사용자 경로와 내려받은 파일을 검사한다. 내부 상태를 쓰는 테스트 전용 hook은 사용하지 않는다. */
for (const [width, height] of [[1440, 900], [375, 812]]) {
  const mobile = width < 768;
  test.describe(width + "px 이미지 레이어 출력", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    test("선택 원본과 숨김 레이어 ZIP의 실제 픽셀·문서·기록을 보존한다", async ({ page }, info) => {
      test.setTimeout(240_000);
      const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
      await page.locator(mobile ? '[data-studio-clarity-more-trigger="true"]' : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]')
        .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
      const fixture = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 16; canvas.height = 10;
        const context = canvas.getContext("2d"); if (!context) throw new Error("PNG 준비 표면 없음");
        context.fillStyle = "#ee3030"; context.fillRect(0, 0, 8, 10);
        context.fillStyle = "#20cc50"; context.fillRect(8, 0, 8, 10);
        return canvas.toDataURL("image/png");
      });
      const layerMenu = await openStudioMainMenu(page, "layer");
      const [picker] = await Promise.all([page.waitForEvent("filechooser"), layerMenu.getByRole("menuitem", { name: /^이미지…/u }).click()]);
      await picker.setFiles({ name: "layer-pixels.png", mimeType: "image/png", buffer: Buffer.from(fixture.split(",")[1], "base64") });
      await expect(await enabledStudioHistoryControl(page, "undo")).toBeEnabled();
      const before = await projectBackup(page, info, "before-native.json");
      const original = imageFrom(before);
      const exportPanel = await openStudioExportPanel(page);
      const section = exportPanel.locator('[data-studio-export-section="image-layers"]');
      await section.locator("summary").click();
      const nativeButton = section.getByRole("button", { name: "선택 이미지 원본 크기 PNG", exact: true });
      await expect(nativeButton).toBeEnabled();
      const bounds = await nativeButton.boundingBox(); expect(bounds?.height).toBeGreaterThanOrEqual(44);
      const nativeDownload = page.waitForEvent("download", { timeout: 60_000 });
      await nativeButton.click();
      const native = await fileBytes(await nativeDownload, info, "native.png");
      const nativeFacts = await nativePixelDifference(page, native, original.src, Number(original.image.opacity ?? 1));
      expect(nativeFacts).toEqual({ width: 16, height: 10, changed: 0 });
      await expect(section.getByRole("status")).toContainText("이미지 1개를 저장했어요.");
      await page.screenshot({ path: info.outputPath("image-export-" + width + ".png") });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      const afterNative = await projectBackup(page, info, "after-native.json");
      expect(afterNative.pagesList).toEqual(before.pagesList);

      await openStudioLayerNavigator(page, 30_000);
      const selectedRow = page.locator('[data-studio-layer-row="true"][data-studio-layer-selected="true"]').filter({ visible: true }).first();
      await expect(selectedRow).toBeVisible();
      await selectedRow.locator('[data-studio-layer-row-action="visibility"]').click();
      await expect(selectedRow.locator('[data-studio-layer-row-action="visibility"]')).toHaveAttribute("aria-label", /표시$/u);
      if (mobile) await page.keyboard.press("Escape");
      const hidden = await projectBackup(page, info, "before-hidden-zip.json");
      const hiddenImage = imageFrom(hidden);
      expect(hiddenImage.image.hidden).toBe(true); expect(hiddenImage.src).toBe(original.src);
      const zipPanel = await openStudioExportPanel(page);
      const zipSection = zipPanel.locator('[data-studio-export-section="image-layers"]');
      await zipSection.locator("summary").click();
      const zipDownload = page.waitForEvent("download", { timeout: 90_000 });
      await zipSection.getByRole("button", { name: "모든 이미지 레이어 PNG ZIP", exact: true }).click();
      const zip = unzipSync(await fileBytes(await zipDownload, info, "hidden-layers.zip"));
      const manifest = record(JSON.parse(new TextDecoder().decode(zip["manifest.json"])));
      expect(manifest).toMatchObject({ schema: "toonstudio.image-layer-png/v1", width: 720, height: hiddenImage.page.canvasH, totalCount: 1, exportedCount: 1, failedCount: 0 });
      const exported = records(manifest.layers)[0];
      expect(exported).toMatchObject({ layerId: hiddenImage.image.id, hidden: true });
      if (!exported || typeof exported.path !== "string" || !zip[exported.path]) throw new Error("실제 숨김 PNG 파일이 없습니다.");
      const facts = await documentPixelFacts(page, zip[exported.path]!, hiddenImage.image);
      expect(facts.width).toBe(720); expect(facts.height).toBe(hiddenImage.page.canvasH);
      expect(facts.left[3]).toBeGreaterThan(0); expect(facts.right[3]).toBeGreaterThan(0);
      expect(facts.left[0]).toBeGreaterThan(facts.left[1]!);
      expect(facts.right[1]).toBeGreaterThan(facts.right[0]!);
      expect(facts.outside[3]).toBe(0);
      await info.attach("download-pixel-facts", { body: JSON.stringify({ native: nativeFacts, document: facts, manifest }), contentType: "application/json" });
      const afterZip = await projectBackup(page, info, "after-hidden-zip.json");
      expect(afterZip.pagesList).toEqual(hidden.pagesList);
      await (await enabledStudioHistoryControl(page, "undo")).click();
      const undone = await projectBackup(page, info, "undo-hide.json");
      expect(imageFrom(undone).image.hidden).not.toBe(true);
      expect(imageFrom(undone).src).toBe(original.src);

      const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
      if (!(await workflow.isVisible())) {
        const aiMenu = await openStudioMainMenu(page, "ai");
        await aiMenu.locator('[data-studio-menu-item-id="ai-assist"]').click();
      }
      await workflow.getByRole("button", { name: "효과", exact: true }).click();
      await workflow.getByRole("button", { name: "광원·노멀맵 편집", exact: true }).click();
      const normalData = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 16; canvas.height = 10;
        const context = canvas.getContext("2d"); if (!context) throw new Error("노멀맵 표면 없음");
        context.fillStyle = "#8080ff"; context.fillRect(0, 0, 16, 10); return canvas.toDataURL("image/png");
      });
      await page.getByLabel("RGB 노멀맵 불러오기", { exact: true }).setInputFiles({ name: "flat-normal.png", mimeType: "image/png", buffer: Buffer.from(normalData.split(",")[1], "base64") });
      const preview = page.getByRole("img", { name: "노멀맵 조명 미리보기", exact: true });
      await expect.poll(() => preview.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await page.getByRole("button", { name: "원본 보존 합성", exact: true }).click();
      await expect(page.getByText("저장한 조명 설정과 편집 원본을 불러왔어요. 재적용하면 이전 조명 출력을 교체해요.", { exact: true })).toBeVisible();
      if (mobile) await page.keyboard.press("Escape");
      const beforeFamily = await projectBackup(page, info, "before-lighting-family.json");
      const familyPage = records(beforeFamily.pagesList).find(value => value.id === hiddenImage.page.id);
      if (!familyPage) throw new Error("조명 결과 페이지 없음");
      const familyImages = records(familyPage.elements).filter(element => element.type === "image");
      const owner = familyImages.find(element => element.id === original.image.id);
      if (!owner || !owner.normalLighting) throw new Error("조명 결과 메타데이터 없음");
      const familyPanel = await openStudioExportPanel(page);
      const familySection = familyPanel.locator('[data-studio-export-section="image-layers"]');
      await familySection.locator("summary").click();
      const familyDownload = page.waitForEvent("download", { timeout: 90_000 });
      await familySection.getByRole("button", { name: "선택한 조명 결과 묶음", exact: true }).click();
      const familyZip = unzipSync(await fileBytes(await familyDownload, info, "lighting-results.zip"));
      const familyManifest = record(JSON.parse(new TextDecoder().decode(familyZip["manifest.json"])));
      expect(familyManifest).toMatchObject({ schema: "toonstudio.normal-lighting-result/v1", ownerId: owner.id, output: "bake", pixelMode: "source-rgba", opacityAndGeometry: "manifest-only", complete: true, exportedCount: 3 });
      const exportedEntries = records(familyManifest.entries).filter(entry => entry.status === "exported");
      expect(exportedEntries.map(entry => entry.role)).toEqual(["source", "composite", "normal"]);
      for (const entry of exportedEntries) {
        const asset = familyImages.find(element => element.id === entry.layerId);
        if (!asset || typeof asset.src !== "string" || typeof entry.path !== "string" || !familyZip[entry.path]) throw new Error("조명 묶음의 실제 원본 파일 없음");
        const bytes = Buffer.from(familyZip[entry.path]!);
        expect((await nativePixelDifference(page, bytes, asset.src, 1)).changed).toBe(0);
        if (asset.src.startsWith("data:image/png;base64,")) expect(bytes).toEqual(Buffer.from(asset.src.split(",")[1], "base64"));
      }
      const afterFamily = await projectBackup(page, info, "after-lighting-family.json");
      expect(afterFamily.pagesList).toEqual(beforeFamily.pagesList);
      await info.attach("lighting-family-manifest", { body: JSON.stringify(familyManifest), contentType: "application/json" });
      expect(errors).toEqual([]);
    });
  });
}
