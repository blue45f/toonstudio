import { readFile } from "node:fs/promises";

import { expect, test, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";
import { unzipSync } from "fflate";

import { openStudioExportPanel, openStudioLayerNavigator, openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { enabledStudioHistoryControl } from "../scripts/lib/studio-verify-history-controls.mts";

import { armHints, drawHint, historyDepth, images, openHints, seedCount, waitApplied, workflowStatus } from "./helpers/studio-auto-color-workflow";
import { installGuestOfflineEnvironment, warmUpEditor } from "./helpers/studio-editor-a11y";
import { confirmFixtureEditingRights } from "./helpers/studio-image-copy-rights";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("객체 형식이 아닌 출력입니다.");
  return Object.fromEntries(Object.entries(value));
}
function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("배열 형식이 아닌 출력입니다.");
  return value.map(record);
}
async function activate(target: Locator, mobile: boolean): Promise<void> {
  await expect(target).toBeVisible({ timeout: 10_000 });
  if (mobile) await target.tap({ timeout: 10_000 });
  else await target.click({ timeout: 10_000 });
}
async function fileBytes(download: Download, info: TestInfo, name: string): Promise<Buffer> {
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(name);
  await download.saveAs(path);
  return readFile(path);
}
async function closeVisibleTools(page: Page, mobile: boolean): Promise<void> {
  const panel = page.locator('[data-studio-export-menu-panel="true"]').filter({ visible: true });
  if (await panel.count()) {
    const close = panel.getByRole("button", { name: "닫기", exact: true }).filter({ visible: true });
    if (await close.count()) await activate(close, mobile);
    else await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0, { timeout: 10_000 });
  }
  if (mobile) {
    // An offscreen inert sheet stays mounted to retain the active coloring session.
    const sheet = page.getByRole("dialog", { name: "작업 패널", exact: true })
      .and(page.locator('[data-studio-sheet-id="props"]:not([inert])')).filter({ visible: true });
    if (await sheet.count()) {
      await activate(sheet.getByRole("button", { name: "설정 닫기", exact: true }), mobile);
      await expect(sheet).toHaveCount(0, { timeout: 10_000 });
    }
    const close = page.getByRole("button", { name: "레이어·속성 · 닫기", exact: true }).filter({ visible: true });
    if (await close.count()) await activate(close, mobile);
  }
}
async function projectBackup(page: Page, info: TestInfo, name: string, mobile: boolean): Promise<Record<string, unknown>> {
  await closeVisibleTools(page, mobile);
  const menu = await openStudioMainMenu(page, "file");
  const action = menu.locator('[data-studio-menu-item-id="export-json"]');
  await expect(action).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    activate(action, mobile),
  ]);
  const envelope = record(JSON.parse((await fileBytes(download, info, name)).toString("utf8")));
  expect(record(envelope.format).id).toBe("toonstudio.studio-project");
  const payload = record(envelope.payload);
  expect(payload.type).toBe("project");
  return record(payload.data);
}
function imagesIn(project: Record<string, unknown>) {
  const pages = records(project.pagesList);
  const current = pages.find(value => value.id === project.currentPageId) ?? pages[0];
  if (!current) throw new Error("원고 페이지가 없습니다.");
  return { page: current, images: records(current.elements).filter(value => value.type === "image") };
}
function pngBytes(image: Record<string, unknown>): Buffer {
  if (typeof image.src !== "string" || !image.src.startsWith("data:image/png;base64,")) throw new Error("검증할 원본 PNG가 없습니다.");
  return Buffer.from(image.src.split(",")[1]!, "base64");
}
async function pixelFacts(page: Page, bytes: Uint8Array) {
  return page.evaluate(async input => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(input)], { type: "image/png" }));
    const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("PNG 검증 표면 없음");
    context.drawImage(bitmap, 0, 0); bitmap.close();
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let transparent = 0, visible = 0, colored = 0, dark = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const r = pixels[index]!, g = pixels[index + 1]!, b = pixels[index + 2]!, a = pixels[index + 3]!;
      if (a === 0) transparent += 1;
      else { visible += 1; if (r > g + 10 && g > b + 10) colored += 1; if (r < 80 && g < 80 && b < 80) dark += 1; }
    }
    return { width: canvas.width, height: canvas.height, transparent, visible, colored, dark };
  }, [...bytes]);
}

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  await warmUpEditor(browser, baseURL);
});

/** 실제 파일과 공개 UI만 사용한다. 문서 상태를 쓰는 전용 hook이나 유료 생성 요청은 없다. */
for (const [width, height] of [[1440, 900], [375, 812]]) {
  const mobile = width < 768;
  test.describe(width + "px 자동채색 결과 묶음", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: "ko-KR", reducedMotion: "reduce", actionTimeout: 10_000 });
    test("원본·밑색·투명 선화 PNG와 관계를 저장하고 한 번에 되돌린다", async ({ page }, info) => {
      test.setTimeout(300_000);
      const errors: string[] = [], executionRequests: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [], offlineResponses = new Set<string>();
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
      page.on("response", response => {
        if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) offlineResponses.add(response.url());
      });
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (/\.onnx$/iu.test(path) || request.method() === "POST" && (/^\/api\/.*(?:generate|relight|depth|comfy)/iu.test(path) || /\/(?:ai|studio-ai)(?:\/|$)/u.test(path))) executionRequests.push(request.url());
      });
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
      await page.locator(mobile ? '[data-studio-clarity-more-trigger="true"]' : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]')
        .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
      const fixture = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 64; canvas.height = 64;
        const context = canvas.getContext("2d"); if (!context) throw new Error("선화 준비 표면 없음");
        context.fillStyle = "#ffffff"; context.fillRect(0, 0, 64, 64);
        context.strokeStyle = "#000000"; context.lineWidth = 4; context.strokeRect(8, 8, 48, 48);
        return canvas.toDataURL("image/png");
      });
      const layerMenu = await openStudioMainMenu(page, "layer");
      const [picker] = await Promise.all([
        page.waitForEvent("filechooser", { timeout: 10_000 }),
        activate(layerMenu.getByRole("menuitem", { name: /^이미지…/u }), mobile),
      ]);
      await picker.setFiles({ name: "color-lineart.png", mimeType: "image/png", buffer: Buffer.from(fixture.split(",")[1]!, "base64") });
      await expect(await enabledStudioHistoryControl(page, "undo")).toBeEnabled({ timeout: 10_000 });
      const before = await projectBackup(page, info, "before-color.json", mobile);
      const originalImages = images(before);
      expect(originalImages).toHaveLength(1);
      const original = originalImages[0]!;
      const depth = await historyDepth(page);

      const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
      if (!(await workflow.isVisible())) {
        const menu = await openStudioMainMenu(page, "ai");
        await activate(menu.locator('[data-studio-menu-item-id="ai-assist"]'), mobile);
      }
      await expect(workflow).toBeVisible({ timeout: 10_000 });
      await activate(workflow.getByRole("button", { name: "채색", exact: true }), mobile);
      await activate(workflow.getByRole("button", { name: "색상 힌트로 채우기", exact: true }), mobile);
      const hints = page.locator('[data-studio-auto-color-hints-panel="true"]').filter({ visible: true });
      await expect(hints).toBeVisible({ timeout: 10_000 });
      const plan = hints.getByRole("button", { name: "힌트 계획 실행", exact: true });
      await activate(plan, mobile);
      const status = workflowStatus(page);
      await expect(status).toContainText("현재 입력으로 밑색 계획을 준비했어요.");
      await expect(status).toHaveAttribute("data-auto", "off");
      await expect.poll(() => seedCount(page)).toBe(0);
      await armHints(page);
      await drawHint(page, original, "tap");
      await expect.poll(() => seedCount(page)).toBe(1);
      expect(await historyDepth(page)).toBe(depth);
      await openHints(page);
      await activate(plan, mobile);
      await expect(status).toContainText("현재 입력으로 밑색 계획을 준비했어요.");
      const controls = hints.locator('[data-studio-auto-color-apply-target="true"]');
      const target = controls.getByRole("radio", { name: /^투명 선화·밑색 레이어/u });
      await expect(target).toBeEnabled({ timeout: 10_000 });
      await activate(target, mobile);
      const apply = controls.getByRole("button", { name: "투명 선화·밑색 레이어로 적용", exact: true });
      await expect(apply).toBeEnabled({ timeout: 10_000 });
      await controls.scrollIntoViewIfNeeded({ timeout: 10_000 });
      expect((await apply.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath("color-controls-" + width + ".png") });
      await activate(apply, mobile);
      await waitApplied(page, depth);
      const applied = await projectBackup(page, info, "applied-color.json", mobile);
      const family = imagesIn(applied);
      expect(family.images).toHaveLength(3);
      const source = family.images.find(image => image.id === original.id);
      const color = family.images.find(image => image.autoColorLayerPair && record(image.autoColorLayerPair).role === "color");
      const line = family.images.find(image => image.autoColorLayerPair && record(image.autoColorLayerPair).role === "lineart");
      if (!source || !color || !line) throw new Error("실제 두 PNG와 보존 원본이 없습니다.");
      expect(source).toEqual({ ...original, hidden: true });
      const tuple = { kind: "studio-auto-color-layer-pair", version: 1, sourceLayerId: source.id, baseLayerId: color.id, lineartLayerId: line.id };
      expect(color.autoColorLayerPair).toEqual({ ...tuple, role: "color" });
      expect(line.autoColorLayerPair).toEqual({ ...tuple, role: "lineart" });
      expect(new Set([source.id, color.id, line.id]).size).toBe(3);

      const exportPanel = await openStudioExportPanel(page);
      const section = exportPanel.locator('[data-studio-export-section="image-layers"]');
      await expect(section).toBeAttached({ timeout: 10_000 });
      for (const ancestor of await section.locator("xpath=ancestor::details").all()) {
        if (await ancestor.getAttribute("open") === null) await activate(ancestor.locator(":scope > summary"), mobile);
      }
      if (await section.getAttribute("open") === null) await activate(section.locator(":scope > summary"), mobile);
      await confirmFixtureEditingRights(section);
      const bundleButton = section.getByRole("button", { name: "선택한 채색 결과 묶음", exact: true });
      await expect(bundleButton).toBeEnabled({ timeout: 10_000 });
      await bundleButton.scrollIntoViewIfNeeded({ timeout: 10_000 });
      expect((await bundleButton.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: info.outputPath("color-export-" + width + ".png") });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      const pending = page.waitForEvent("download", { timeout: 90_000 });
      await activate(bundleButton, mobile);
      const zip = unzipSync(await fileBytes(await pending, info, "color-results.zip"));
      expect(Object.keys(zip).sort()).toEqual(["images/color.png", "images/lineart.png", "images/source.png", "manifest.json"]);
      const manifest = record(JSON.parse(new TextDecoder().decode(zip["manifest.json"])));
      expect(manifest).toMatchObject({
        schema: "toonstudio.auto-color-layer-pair/v1", sourceLayerId: source.id, baseLayerId: color.id, lineartLayerId: line.id,
        pixelMode: "source-rgba", opacityAndGeometry: "manifest-only", complete: true, totalCount: 3, exportedCount: 3,
      });
      expect(records(manifest.entries).map(entry => entry.role)).toEqual(["source", "color", "lineart"]);
      for (const [role, image] of [["source", source], ["color", color], ["lineart", line]] as const) {
        const bytes = zip["images/" + role + ".png"];
        if (!bytes) throw new Error("묶음 PNG 누락: " + role);
        expect(Buffer.from(bytes)).toEqual(pngBytes(image));
      }
      const baseFacts = await pixelFacts(page, zip["images/color.png"]!);
      const lineFacts = await pixelFacts(page, zip["images/lineart.png"]!);
      expect(baseFacts).toMatchObject({ width: 64, height: 64 });
      expect(baseFacts.colored).toBeGreaterThan(0);
      expect(lineFacts).toMatchObject({ width: 64, height: 64 });
      expect(lineFacts.transparent).toBeGreaterThan(0); expect(lineFacts.dark).toBeGreaterThan(0);
      const afterExport = await projectBackup(page, info, "after-color-export.json", mobile);
      expect(afterExport.pagesList).toEqual(applied.pagesList);
      await activate(await enabledStudioHistoryControl(page, "undo"), mobile);
      const undone = await projectBackup(page, info, "undo-color.json", mobile);
      expect(undone.pagesList).toEqual(before.pagesList);

      // 내려받은 정본 JSON을 실제 파일 메뉴로 다시 열어 관계와 세 PNG가 복구되는지 확인한다.
      const fileMenu = await openStudioMainMenu(page, "file");
      const [projectPicker] = await Promise.all([
        page.waitForEvent("filechooser", { timeout: 10_000 }),
        activate(fileMenu.locator('[data-studio-menu-item-id="import-json"]'), mobile),
      ]);
      await projectPicker.setFiles({ name: "reopen-color.json", mimeType: "application/json", buffer: await readFile(info.outputPath("applied-color.json")) });
      // 가져오기 완료 상태는 프로젝트 센터를 열 때 렌더된다.
      const completedMenu = await openStudioMainMenu(page, "file");
      await activate(completedMenu.locator('[data-studio-menu-item-id="project"]'), mobile);
      const center = page.locator('[data-studio-project-actions-menu="true"]').filter({ visible: true });
      await expect(center).toBeVisible({ timeout: 10_000 });
      const completion = center.getByRole("status").filter({ hasText: "프로젝트 불러오기가 완료됐어요." });
      await expect(completion).toHaveText("프로젝트 불러오기가 완료됐어요.", { timeout: 30_000 });
      await completion.scrollIntoViewIfNeeded({ timeout: 10_000 });
      await expect(completion).toBeVisible({ timeout: 10_000 });
      await activate(page.getByRole("button", { name: "프로젝트 센터 닫기", exact: true }).filter({ visible: true }).first(), mobile);
      // 원고 교체가 끝나기 전에 연 모바일 레이어 창은 복원 중에 닫힐 수 있다.
      await openStudioLayerNavigator(page, 30_000);
      for (const restored of [source, color, line]) {
        await expect(page.locator(`[id=${JSON.stringify("studio-layer-" + String(restored.id))}]`)).toBeVisible({ timeout: 30_000 });
      }
      await closeVisibleTools(page, mobile);
      const reopened = await projectBackup(page, info, "reopened-color.json", mobile);
      expect(reopened.pagesList).toEqual(applied.pagesList);
      await info.attach("color-family-evidence", { body: JSON.stringify({ manifest, baseFacts, lineFacts }), contentType: "application/json" });
      expect(executionRequests).toEqual([]);
      expect(errors).toEqual([]);
      const unexpectedConsoleErrors = consoleErrors.filter(error => !(offlineResponses.has(error.url)
        && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
      expect(unexpectedConsoleErrors).toEqual([]);
    });
  });
}
