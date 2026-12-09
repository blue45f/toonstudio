import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioLayerNavigator, openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { enabledStudioHistoryControl } from "../scripts/lib/studio-verify-history-controls.mts";

import { installGuestOfflineEnvironment, warmUpEditor } from "./helpers/studio-editor-a11y";

type Reference = "표시색" | "현재 레이어" | "최상위 레이어";
type Average = "정확히" | "3×3" | "11×11";
type Rgb = readonly [number, number, number];
interface ImageLayer {
  readonly id: string; readonly src: string; readonly x: number; readonly y: number;
  readonly width: number; readonly height: number;
}
interface SamplingOptions {
  readonly reference: Reference; readonly average?: Average; readonly excludeLocked?: boolean;
}
const LOWER: Rgb = [204, 34, 0];
const UPPER: Rgb = [0, 68, 204];
const MERGED: Rgb = [102, 51, 102];

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("원고 백업에 객체가 없습니다.");
  return Object.fromEntries(Object.entries(value));
}
function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("원고 백업에 배열이 없습니다.");
  return value.map(record);
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("레이어 기하가 올바르지 않습니다.");
  return value;
}
function currentImages(project: Record<string, unknown>): ImageLayer[] {
  const current = records(project.pagesList).find(page => page.id === project.currentPageId);
  if (!current) throw new Error("원고 백업에 현재 페이지가 없습니다.");
  return records(current.elements).filter(element => element.type === "image").map(element => {
    if (typeof element.id !== "string" || typeof element.src !== "string") throw new Error("이미지 식별자 또는 원본이 없습니다.");
    expect(element.rotation ?? 0).toBe(0);
    expect(element.flipX ?? false).toBe(false);
    expect(element.flipY ?? false).toBe(false);
    return { id: element.id, src: element.src, x: finite(element.x), y: finite(element.y),
      width: finite(element.width), height: finite(element.height) };
  });
}
async function clickVisible(target: Locator): Promise<void> {
  await expect(target).toBeVisible({ timeout: 10_000 });
  if ((target.page().viewportSize()?.width ?? 1440) < 768) await target.tap({ timeout: 10_000 });
  else await target.click({ timeout: 10_000 });
}
async function closeProjectTools(page: Page): Promise<void> {
  const close = page.getByRole("button", { name: "프로젝트 도구 닫기", exact: true }).filter({ visible: true });
  if (await close.count()) await clickVisible(close);
}
async function closeInspector(page: Page): Promise<void> {
  const popup = page.locator('[data-studio-drawing-palette-overlay="palette"][data-studio-drawing-palette-overlay-id="tool-properties"]');
  if (await popup.filter({ visible: true }).count()) {
    // 아이콘 팝업의 실제 토글로 닫는다. Escape는 스포이드나 선택을 해제할 수 있다.
    const trigger = page.locator('[data-studio-drawing-palette-icon-trigger="tool-properties"][aria-expanded="true"]')
      .filter({ visible: true });
    await clickVisible(trigger);
    await expect(popup).toBeHidden({ timeout: 10_000 });
  }
  if ((page.viewportSize()?.width ?? 1440) >= 768) return;
  const inspector = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]');
  if (!await inspector.count()) return;
  await clickVisible(inspector.locator('[data-inspector-control-id="panel.chrome.close"]'));
  await expect(inspector).toHaveCount(0, { timeout: 10_000 });
}
async function projectBackup(page: Page, info: TestInfo, name: string): Promise<Record<string, unknown>> {
  await closeInspector(page);
  const menu = await openStudioMainMenu(page, "file");
  const action = menu.locator('[data-studio-menu-item-id="export-json"]');
  // 정본 저장 준비가 실패하면 가드를 우회하지 않고 실제 사유를 남긴다.
  try { await expect(action).toBeEnabled({ timeout: 30_000 }); }
  catch (error) {
    await info.attach("backup-unavailable-" + name, { body: await action.evaluate(element => ({
      disabled: element.getAttribute("aria-disabled"), text: element.textContent,
      reasons: (element.getAttribute("aria-describedby") ?? "").split(/\s+/u).filter(Boolean)
        .map(id => document.getElementById(id)?.textContent),
    })).then(value => JSON.stringify(value)), contentType: "application/json" });
    throw error;
  }
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), clickVisible(action)]);
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(name); await download.saveAs(path);
  const envelope = record(JSON.parse(await readFile(path, "utf8")));
  expect(record(envelope.format).id).toBe("toonstudio.studio-project");
  const payload = record(envelope.payload); expect(payload.type).toBe("project");
  await closeProjectTools(page);
  return record(payload.data);
}
async function importFixture(page: Page, png: string, name: string): Promise<void> {
  const encoded = png.split(",")[1];
  if (!encoded) throw new Error("PNG 파일 데이터가 없습니다.");
  await openStudioLayerNavigator(page, 30_000);
  const priorRows = await page.locator('[data-studio-layer-row="true"]').evaluateAll(rows => rows.map(row => row.id));
  await closeInspector(page);
  const menu = await openStudioMainMenu(page, "layer");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    clickVisible(menu.getByRole("menuitem", { name: /^이미지…/u })),
  ]);
  await chooser.setFiles({ name, mimeType: "image/png", buffer: Buffer.from(encoded, "base64") });
  await expect(await enabledStudioHistoryControl(page, "undo")).toBeEnabled();
  await closeProjectTools(page);
  await openStudioLayerNavigator(page, 30_000);
  // 두 번째 import는 첫 작업의 Undo 활성화와 구분하여 새 레이어 커밋까지 기다린다.
  await expect.poll(async () => {
    const selectedIds = await page.locator('[data-studio-layer-row="true"][aria-selected="true"]')
      .evaluateAll(rows => rows.map(row => row.id));
    return selectedIds.some(id => id.startsWith("studio-layer-") && !priorRows.includes(id));
  }, { timeout: 30_000 }).toBe(true);
  await closeInspector(page);
}
async function fixtures(page: Page): Promise<{ lower: string; upper: string }> {
  // 테스트 파일의 픽셀만 생성한다. 앱 store·문서·자산 DB를 쓰지 않는다.
  return page.evaluate(() => {
    const lower = document.createElement("canvas"); lower.width = lower.height = 512;
    const background = lower.getContext("2d"); if (!background) throw new Error("하단 PNG 표면이 없습니다.");
    background.fillStyle = "#cc2200"; background.fillRect(0, 0, 512, 512);
    const upper = document.createElement("canvas"); upper.width = upper.height = 160;
    const foreground = upper.getContext("2d"); if (!foreground) throw new Error("상단 PNG 표면이 없습니다.");
    const pixels = foreground.createImageData(160, 160);
    for (let y = 0; y < 160; y += 1) for (let x = 0; x < 120; x += 1) {
      pixels.data.set([0, 68, 204, 128], (y * 160 + x) * 4);
    }
    foreground.putImageData(pixels, 0, 0);
    foreground.fillStyle = "#00cc00"; foreground.fillRect(75, 75, 11, 11);
    foreground.fillStyle = "#0044cc"; foreground.fillRect(80, 80, 1, 1);
    return { lower: lower.toDataURL("image/png"), upper: upper.toDataURL("image/png") };
  });
}
async function selectLayer(page: Page, layer: ImageLayer): Promise<void> {
  await openStudioLayerNavigator(page, 30_000);
  const row = page.locator('[id=' + JSON.stringify("studio-layer-" + layer.id) + ']');
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.focus(); await row.press("Enter");
  await expect(row).toHaveAttribute("aria-selected", "true");
  // 레이어 트리의 키 입력과 모달을 벗어나 정본 펜 버튼으로 선택 ID를 보존한다.
  await closeInspector(page);
  const pen = page.getByRole("button", { name: /^펜(?: [(]B[)])?$/u }).filter({ visible: true });
  await clickVisible(pen);
  await expect(pen).toHaveAttribute("aria-pressed", "true");
  // 도구 활성화는 현재 레이어 탭을 유지할 수 있으므로 실제 속성 탭을 연다.
  await samplingPanel(page);
}
function toolPropertiesSurface(page: Page): Locator {
  // 데스크톱 팝업은 document.body 포털, 모바일은 인스펙터 안의 전체 팔레트다.
  return page.locator('[data-studio-drawing-palette-overlay="palette"][data-studio-drawing-palette-overlay-id="tool-properties"], [data-studio-drawing-palette="tool-properties"]')
    .filter({ visible: true });
}
async function samplingPanel(page: Page): Promise<Locator> {
  const propertiesSurface = toolPropertiesSurface(page);
  const current = propertiesSurface.locator('[data-studio-eyedropper-panel="true"]').filter({ visible: true });
  if (!await current.count()) {
    await openStudioLayerNavigator(page, 30_000);
    const properties = page.locator('[data-studio-inspector-primary-tab="properties"]').filter({ visible: true });
    await clickVisible(properties);
    const drawing = page.getByTestId("studio-inspector-context-drawing-panel").filter({ visible: true });
    await expect(drawing).toBeVisible({ timeout: 10_000 });
    const popupTrigger = drawing.locator('[data-studio-drawing-palette-icon-trigger="tool-properties"]')
      .filter({ visible: true });
    if (await popupTrigger.count()) {
      if (await popupTrigger.getAttribute("aria-expanded") !== "true") await clickVisible(popupTrigger);
      await expect(popupTrigger).toHaveAttribute("aria-expanded", "true");
    }
    await expect(propertiesSurface).toHaveCount(1, { timeout: 10_000 });
    const summary = propertiesSurface.locator("summary").filter({ hasText: /^스포이드 샘플링 설정$/u });
    await expect(summary).toBeVisible({ timeout: 10_000 });
    const details = summary.locator("xpath=..");
    if (await details.getAttribute("open") === null) await clickVisible(summary);
  }
  await expect(current).toHaveCount(1, { timeout: 10_000 });
  // 시트·팝업은 닫을 때 unmount될 수 있으므로 useId를 저장하지 않고 현재 패널을 다시 찾는다.
  return current;
}
async function toggle(panel: Locator, name: RegExp, checked: boolean): Promise<void> {
  const control = panel.getByRole("switch", { name });
  await expect(control).toBeEnabled({ timeout: 10_000 });
  if (await control.getAttribute("aria-checked") !== String(checked)) await clickVisible(control);
  await expect(control).toHaveAttribute("aria-checked", String(checked));
}
async function configureSampling(page: Page, options: SamplingOptions): Promise<Locator> {
  const panel = await samplingPanel(page);
  const reference = panel.getByRole("radiogroup", { name: "스포이드 참조 대상", exact: true })
    .getByRole("radio", { name: new RegExp("^" + options.reference + " ·", "u") });
  await clickVisible(reference);
  await expect(reference).toHaveAttribute("aria-checked", "true");
  const average = panel.getByRole("button", { name: options.average ?? "정확히", exact: true });
  await clickVisible(average); await expect(average).toHaveAttribute("aria-pressed", "true");
  await toggle(panel, /^채집 후 이전 도구로/u, true);
  const primary = panel.getByRole("radiogroup", { name: "스포이드 색상 슬롯", exact: true })
    .getByRole("radio", { name: /^주 색에 채집/u });
  await clickVisible(primary); await expect(primary).toHaveAttribute("aria-checked", "true");
  const exclusions = panel.locator("summary").filter({ hasText: /^제외 설정/u });
  if (await exclusions.locator("xpath=..").getAttribute("open") === null) await clickVisible(exclusions);
  const locked = panel.getByRole("switch", { name: "잠긴 레이어", exact: true });
  if (options.reference === "표시색") await expect(locked).toBeDisabled();
  else await toggle(panel, /^잠긴 레이어$/u, options.excludeLocked ?? false);
  return panel;
}
async function brushColor(page: Page): Promise<Rgb> {
  const input = toolPropertiesSurface(page).getByLabel("사용자 정의 색상 선택", { exact: true });
  await expect(input).toHaveCount(1, { timeout: 10_000 });
  const value = await input.inputValue();
  if (!/^#[0-9a-f]{6}$/iu.test(value)) throw new Error("정본 브러시 색을 읽지 못했습니다: " + value);
  return [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];
}
function difference(actual: Rgb, expected: Rgb): number {
  return Math.max(Math.abs(actual[0] - expected[0]), Math.abs(actual[1] - expected[1]), Math.abs(actual[2] - expected[2]));
}
async function canvasPoint(page: Page, layer: ImageLayer, pixel: { x: number; y: number }) {
  return page.evaluate(({ layer, pixel }) => {
    interface Stage {
      container(): HTMLElement;
      getAbsoluteTransform(): { point(point: { x: number; y: number }): { x: number; y: number } };
    }
    const runtime = (window as Window & { Konva?: { stages?: Stage[] } }).Konva;
    const stage = runtime?.stages?.find(candidate => {
      const element = candidate.container().querySelector(".konvajs-content");
      return element?.isConnected && element.getBoundingClientRect().width > 0;
    });
    const content = stage?.container().querySelector<HTMLElement>(".konvajs-content");
    const viewport = content?.closest("[data-studio-canvas-viewport]")?.getBoundingClientRect();
    if (!stage || !content || !viewport) throw new Error("정본 원고의 화면 좌표를 읽지 못했습니다.");
    const bounds = content.getBoundingClientRect();
    const transformed = stage.getAbsoluteTransform().point({
      x: layer.x + (pixel.x + 0.5) * layer.width / 160,
      y: layer.y + (pixel.y + 0.5) * layer.height / 160,
    });
    const point = { x: bounds.left + transformed.x * bounds.width / content.clientWidth,
      y: bounds.top + transformed.y * bounds.height / content.clientHeight };
    const hit = document.elementFromPoint(point.x, point.y);
    if (point.x < Math.max(0, viewport.left) || point.x >= Math.min(innerWidth, viewport.right)
      || point.y < Math.max(0, viewport.top) || point.y >= Math.min(innerHeight, viewport.bottom)
      || !hit || !content.contains(hit)) {
      throw new Error("실제 보이는 원고 픽셀을 도구가 가립니다: " + JSON.stringify({
        point, bounds: bounds.toJSON(), viewport: viewport.toJSON(), hit: hit?.outerHTML.slice(0, 400),
      }));
    }
    return point;
  }, { layer, pixel });
}
async function sample(
  page: Page, info: TestInfo, label: string, layer: ImageLayer, pixel: { x: number; y: number },
  options: SamplingOptions, expected: Rgb, expectedStatus: "sampled" | "empty" = "sampled",
): Promise<void> {
  const panel = await configureSampling(page, options);
  const active = panel.locator('button[aria-keyshortcuts="I"]');
  if (await active.getAttribute("aria-pressed") !== "true") await clickVisible(active);
  await expect(active).toHaveAttribute("aria-pressed", "true");
  await closeInspector(page); await closeProjectTools(page);
  const point = await canvasPoint(page, layer, pixel);
  const status = page.locator("output[data-studio-eyedropper-status]");
  await expect(status).toHaveCount(1, { timeout: 10_000 });
  await expect(status).toHaveAttribute("data-studio-eyedropper-active", "true");
  const requestValue = await status.getAttribute("data-studio-eyedropper-request");
  if (!requestValue || !/^\d+$/u.test(requestValue)) throw new Error("정본 스포이드 요청 번호가 없습니다.");
  const priorRequest = Number(requestValue);
  if (!Number.isSafeInteger(priorRequest)) throw new Error("스포이드 요청 번호가 올바르지 않습니다.");
  if ((page.viewportSize()?.width ?? 1440) < 768) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  // 이전 색이나 이전 완료 상태로 통과하지 않는다. 새 실제 요청의 결과와 종료를 함께 기다린다.
  await expect(status).toHaveAttribute("data-studio-eyedropper-request", String(priorRequest + 1), { timeout: 10_000 });
  await expect(status).toHaveAttribute("data-studio-eyedropper-status", expectedStatus, { timeout: 30_000 });
  await expect(status).toHaveAttribute("aria-busy", "false");
  // 패널 재진입이 도구를 해제하기 전에 정본 active 값으로 자동 복귀를 먼저 확인한다.
  await expect(status).toHaveAttribute("data-studio-eyedropper-active", "false", { timeout: 10_000 });
  const completedPanel = await samplingPanel(page);
  await expect(completedPanel.locator('button[aria-keyshortcuts="I"]'))
    .toHaveAttribute("aria-pressed", "false", { timeout: 10_000 });
  await expect.poll(async () => difference(await brushColor(page), expected), { timeout: 10_000 }).toBeLessThanOrEqual(2);
  await info.attach("sample-" + label, { body: JSON.stringify({
    options, pixel, point, request: priorRequest + 1, status: expectedStatus,
    expected, actual: await brushColor(page), message: await status.textContent(),
  }), contentType: "application/json" });
}
async function setLayerFlag(page: Page, layer: ImageLayer, flag: "visibility" | "lock", active: boolean): Promise<void> {
  await closeInspector(page);
  await openStudioLayerNavigator(page, 30_000);
  const row = page.locator('[id=' + JSON.stringify("studio-layer-" + layer.id) + ']');
  const control = row.locator('[data-studio-layer-row-action="' + flag + '"]');
  await expect(control).toBeVisible({ timeout: 10_000 });
  const current = flag === "lock" ? await control.getAttribute("aria-pressed") === "true"
    : (await control.getAttribute("aria-label"))?.endsWith(" 표시") === true;
  if (current !== active) await clickVisible(control);
  if (flag === "lock") await expect(control).toHaveAttribute("aria-pressed", String(active));
  else await expect(control).toHaveAttribute("aria-label", active ? / 표시$/u : / 숨김$/u);
}

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  await warmUpEditor(browser, baseURL);
});

for (const width of [1440, 375]) {
  const mobile = width < 768;
  test.describe(width + "px 캔버스 스포이드", () => {
    test.use({ viewport: { width, height: mobile ? 812 : 900 }, isMobile: mobile, hasTouch: mobile, actionTimeout: 10_000 });
    test("참조·평균·레이어 제외가 실제 브러시 색에 반영되고 원고와 기록을 보존한다", async ({ page }, info) => {
      test.setTimeout(300_000);
      const errors: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [];
      const consoleWarnings: { text: string; url: string }[] = [];
      const storageResponses: { path: string; status: number }[] = [];
      const failedRequests: { url: string; error: string | null }[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
      page.on("requestfailed", request => failedRequests.push({ url: request.url(), error: request.failure()?.errorText ?? null }));
      page.on("console", message => { if (message.type() === "warning") consoleWarnings.push({ text: message.text(), url: message.location().url }); });
      page.on("response", response => {
        const path = new URL(response.url()).pathname;
        if (/sqlite|opfs|autosave|[.]wasm$/iu.test(path)) storageResponses.push({ path, status: response.status() });
      });
      try {
        await installGuestOfflineEnvironment(page, { dismissStartDock: true });
        const onboarding = page.getByRole("dialog").filter({
          has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }),
        });
        await page.addLocatorHandler(onboarding, async () => {
          await clickVisible(onboarding.locator('button[aria-label="나중에 설정"]'));
        });
        await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
        await page.locator(mobile ? '[data-studio-clarity-more-trigger="true"]'
          : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]')
          .filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
        await expect(page.locator("[data-studio-canvas-viewport]").first())
          .toHaveAttribute("data-studio-canvas-input-state", "ready", { timeout: 60_000 });
        // 캔버스 입력 ready와 별개인 정본 복구·백업 게이트를 첫 편집 전에 확인한다.
        const empty = await projectBackup(page, info, "before-import.json");
        expect(currentImages(empty)).toHaveLength(0);
        const png = await fixtures(page);
        await importFixture(page, png.lower, "eyedropper-lower.png");
        const first = await projectBackup(page, info, "first-image.json");
        expect(currentImages(first)).toHaveLength(1);
        await importFixture(page, png.upper, "eyedropper-upper.png");
        const before = await projectBackup(page, info, "before-sampling.json");
        const images = currentImages(before); expect(images).toHaveLength(2);
        const lower = images.find(image => image.width > 160);
        const upper = images.find(image => image.width === 160 && image.height === 160);
        if (!lower || !upper) throw new Error("실제 가져온 두 PNG의 기하가 준비되지 않았습니다.");
        expect(upper.x).toBeGreaterThanOrEqual(lower.x); expect(upper.y).toBeGreaterThanOrEqual(lower.y);
        expect(upper.x + upper.width).toBeLessThanOrEqual(lower.x + lower.width);
        expect(upper.y + upper.height).toBeLessThanOrEqual(lower.y + lower.height);
        const view = await openStudioMainMenu(page, "view");
        await clickVisible(view.locator('[data-studio-menu-item-id="fit"]')); await closeProjectTools(page);

        await selectLayer(page, upper);
        await sample(page, info, "merged", upper, { x: 40, y: 40 }, { reference: "표시색" }, MERGED);
        await sample(page, info, "active-upper", upper, { x: 40, y: 40 }, { reference: "현재 레이어" }, UPPER);
        await sample(page, info, "active-transparent", upper, { x: 140, y: 40 }, { reference: "현재 레이어" }, UPPER, "empty");
        await sample(page, info, "top-transparent-falls-through", upper, { x: 140, y: 40 }, { reference: "최상위 레이어" }, LOWER);

        await selectLayer(page, lower);
        await sample(page, info, "active-lower-under-blue", upper, { x: 40, y: 40 }, { reference: "현재 레이어" }, LOWER);
        await sample(page, info, "top-independent-of-selection", upper, { x: 40, y: 40 }, { reference: "최상위 레이어" }, UPPER);
        await selectLayer(page, upper);
        await sample(page, info, "exact-center", upper, { x: 80, y: 80 }, { reference: "현재 레이어" }, UPPER);
        // 원형 반경 1은 5픽셀, 반경 5는 81픽셀이다. 중심 1개만 파랑, 나머지는 녹색이다.
        await sample(page, info, "average-three", upper, { x: 80, y: 80 }, { reference: "현재 레이어", average: "3×3" }, [0, 177, 41]);
        await sample(page, info, "average-eleven", upper, { x: 80, y: 80 }, { reference: "현재 레이어", average: "11×11" }, [0, 202, 3]);
        expect((await projectBackup(page, info, "after-source-and-average.json")).pagesList).toEqual(before.pagesList);

        await setLayerFlag(page, upper, "lock", true);
        const locked = await projectBackup(page, info, "before-locked-sampling.json");
        await selectLayer(page, lower);
        await sample(page, info, "locked-included", upper, { x: 40, y: 40 }, { reference: "최상위 레이어" }, UPPER);
        await sample(page, info, "locked-excluded", upper, { x: 40, y: 40 }, { reference: "최상위 레이어", excludeLocked: true }, LOWER);
        await sample(page, info, "merged-ignores-layer-exclusions", upper, { x: 40, y: 40 }, { reference: "표시색" }, MERGED);
        await selectLayer(page, upper);
        await sample(page, info, "active-locked-included", upper, { x: 40, y: 40 }, { reference: "현재 레이어" }, UPPER);
        await sample(page, info, "active-locked-excluded-keeps-color", upper, { x: 40, y: 40 }, { reference: "현재 레이어", excludeLocked: true }, UPPER, "empty");
        expect((await projectBackup(page, info, "after-locked-sampling.json")).pagesList).toEqual(locked.pagesList);

        await setLayerFlag(page, upper, "visibility", true);
        const hidden = await projectBackup(page, info, "before-hidden-sampling.json");
        await selectLayer(page, lower);
        await sample(page, info, "hidden-top-skipped", upper, { x: 40, y: 40 }, { reference: "최상위 레이어" }, LOWER);
        await sample(page, info, "hidden-merged-skipped", upper, { x: 40, y: 40 }, { reference: "표시색" }, LOWER);
        await selectLayer(page, upper);
        await sample(page, info, "active-hidden-keeps-color", upper, { x: 40, y: 40 }, { reference: "현재 레이어" }, LOWER, "empty");
        expect((await projectBackup(page, info, "after-hidden-sampling.json")).pagesList).toEqual(hidden.pagesList);
        await closeInspector(page);
        await clickVisible(await enabledStudioHistoryControl(page, "undo"));
        expect((await projectBackup(page, info, "undo-hidden-after-sampling.json")).pagesList).toEqual(locked.pagesList);
        await page.screenshot({ path: info.outputPath("eyedropper-sampling-" + width + ".png") });
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
        expect(errors).toEqual([]);
      } finally {
        await info.attach("eyedropper-runtime-diagnostics", {
          body: JSON.stringify({ errors, consoleErrors, consoleWarnings, storageResponses, failedRequests }), contentType: "application/json",
        });
      }
    });
  });
}
