import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { assertDrawingNetwork, createDrawingImages, drawingRecord, installDrawingNetwork, type DrawingRequest } from "./helpers/studio-ai-drawing-layer-fixture";
import {
  activateDrawingControl, changeDrawingLayerFlag, closeDrawingDialog, drawingBackup, drawingHistory,
  drawingImageSrc, drawingNativePng, drawingPixelFacts, expectUnverifiedDrawingBlocked, importDrawingImage, openDrawingDialog,
  openDrawingEditor, prepareDrawingScope, selectDrawingImage, type DrawingMode, type DrawingScope,
} from "./helpers/studio-ai-drawing-layer-ui";
import { installGuestOfflineEnvironment, STUDIO_EDITOR_ROUTE, waitForEditorSettled } from "./helpers/studio-editor-a11y";

async function attachPng(info: TestInfo, name: string, src: string): Promise<void> {
  await info.attach(name, { body: Buffer.from(src.slice("data:image/png;base64,".length), "base64"), contentType: "image/png" });
}
async function setup(page: Page, info: TestInfo) {
  const network = await installDrawingNetwork(page);
  await openDrawingEditor(page);
  const images = await createDrawingImages(page); network.setOutput(images.generated);
  await importDrawingImage(page, images.red, "visible-red.png", 1);
  await importDrawingImage(page, images.green, "selected-half-alpha-green.png", 2);
  await importDrawingImage(page, images.blue, "hidden-blue.png", 3);
  const imported = await drawingBackup(page, info, "imported-three-images.json");
  expect(imported.elements).toHaveLength(3);
  const greenHash = (await drawingPixelFacts(page, images.green)).pixelSha256;
  const blueHash = (await drawingPixelFacts(page, images.blue)).pixelSha256;
  let selectedId: string | undefined, hiddenId: string | undefined;
  for (const element of imported.elements) {
    if (element.type !== "image" || typeof element.id !== "string" || typeof element.src !== "string") throw new Error("실제 가져온 이미지 요소가 아닙니다.");
    const facts = await drawingPixelFacts(page, element.src);
    if (facts.pixelSha256 === greenHash) selectedId = element.id;
    if (facts.pixelSha256 === blueHash) hiddenId = element.id;
  }
  if (!selectedId || !hiddenId || selectedId === hiddenId) throw new Error("실제 PNG 바이트로 선택·숨김 레이어를 식별하지 못했습니다.");
  await changeDrawingLayerFlag(page, hiddenId, "visibility");
  const baseline = await drawingBackup(page, info, "baseline-hidden-blue.json");
  expect(baseline.elements.find(element => element.id === hiddenId)?.hidden).toBe(true);
  expect(baseline.elements.find(element => element.id === selectedId)?.hidden ?? false).toBe(false);
  expect(network.requests).toHaveLength(0);
  return { network, images, baseline, selectedId, hiddenId };
}
function assertInput(facts: Awaited<ReturnType<typeof drawingPixelFacts>>, mode: DrawingMode, scope: DrawingScope): void {
  expect(facts.green).toBeGreaterThan(20);
  expect(facts.blue).toBe(0);
  if (scope === "visible") expect(facts.red).toBeGreaterThan(20);
  else expect(facts.red).toBe(0);
  if (mode === "lineart") {
    expect(facts.opaque).toBe(facts.total); expect(facts.corner).toEqual([255, 255, 255, 255]);
  } else {
    expect(facts.transparent).toBeGreaterThan(0);
    expect(facts.corner).toEqual([0, 0, 0, 0]);
    if (scope === "selected") expect(facts.maxAlpha).toBe(128);
  }
}
async function inspectRequest(page: Page, info: TestInfo, request: DrawingRequest, mode: DrawingMode, scope: DrawingScope, name: string, preserve = false) {
  expect(request.operationId).toMatch(/^free-image-[A-Za-z0-9._:-]+$/u);
  expect(request.body.promptVersion).toBe(1);
  const prompt = request.body.prompt;
  expect(typeof prompt).toBe("string");
  expect(prompt).toContain(mode === "lineart" ? "contour lines only on pure white" : "ONLY a separate grayscale cel-shadow matte");
  if (mode === "shadow") expect(prompt).toContain("top right");
  if (preserve) expect(prompt).toContain("Trace the existing strokes and contours in place.");
  else expect(prompt).not.toContain("Trace the existing strokes and contours in place.");
  const raw = request.body.references;
  if (!Array.isArray(raw) || raw.length !== 1) throw new Error("실제 PNG 참조가 한 장이어야 합니다.");
  const reference = drawingRecord(raw[0]);
  expect(reference.contentType).toBe("image/png");
  if (typeof reference.base64 !== "string") throw new Error("실제 참조 base64가 없습니다.");
  const bytes = Buffer.from(reference.base64, "base64");
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(bytes.byteLength).toBeLessThanOrEqual(768 * 1024);
  const src = "data:image/png;base64," + reference.base64, facts = await drawingPixelFacts(page, src);
  expect({ width: facts.width, height: facts.height }).toEqual({ width: 504, height: 504 });
  assertInput(facts, mode, scope);
  await attachPng(info, name + "-outgoing-reference", src);
  await info.attach(name + "-request-evidence", { body: JSON.stringify({ prompt, operationId: request.operationId, facts }), contentType: "application/json" });
}
async function assertVisibleUi(page: Page, dialog: Locator, info: TestInfo, name: string): Promise<void> {
  const modeGroup = dialog.getByRole("group", { name: "만들 결과", exact: true });
  await modeGroup.scrollIntoViewIfNeeded(); await expect(modeGroup).toBeInViewport({ ratio: 1 });
  const buttons = await modeGroup.getByRole("button").evaluateAll(nodes => nodes.map(node => {
    const { width, height } = node.getBoundingClientRect();
    return { width, height };
  }));
  const labels = await dialog.getByRole("radio").evaluateAll(nodes => nodes.map(node => {
    if (!(node.parentElement instanceof HTMLLabelElement)) throw new Error("선화·그림자 옵션에 터치 라벨이 없습니다.");
    const { width, height } = node.parentElement.getBoundingClientRect();
    return { width, height };
  }));
  expect(buttons.length).toBeGreaterThan(0);
  expect(labels.length).toBeGreaterThan(0);
  for (const bounds of [...buttons, ...labels]) {
    expect(bounds.width).toBeGreaterThanOrEqual(44); expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath(name + "-controls.png") });
}
async function assertDrawingDialogContrast(page: Page, info: TestInfo, name: string): Promise<void> {
  const selector = '[data-studio-ai-drawing-layer="true"]';
  const contrast = await new AxeBuilder({ page }).include(selector).withRules(["color-contrast"]).analyze();
  await info.attach(name + "-contrast", { body: JSON.stringify({ violations: contrast.violations, incomplete: contrast.incomplete }), contentType: "application/json" });
  expect(contrast.violations).toEqual([]);
  // A screenshot scroll can clip otherwise visible text at the sheet edge.
  // Recheck only that indeterminate node fully in view; never ignore a contrast violation.
  for (const node of contrast.incomplete.flatMap((result) => result.nodes)) {
    const [target] = node.target;
    expect(node.target).toHaveLength(1);
    if (typeof target !== "string") throw new Error("Expected one contrast target inside the drawing dialog.");
    expect(node.any.map((check) => check.data?.messageKey)).toEqual(["elmPartiallyObscured"]);
    const locator = page.locator(target);
    await expect(locator).toHaveCount(1);
    expect(await locator.evaluate((element, dialogSelector) => element.closest(dialogSelector) !== null, selector)).toBe(true);
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeInViewport({ ratio: 1 });
    const recheck = await new AxeBuilder({ page }).include(target).withRules(["color-contrast"]).analyze();
    expect(recheck.violations).toEqual([]);
    expect(recheck.incomplete).toEqual([]);
    expect(recheck.passes.flatMap((result) => result.nodes)).toHaveLength(1);
  }
}
async function runScope(page: Page, info: TestInfo, context: Awaited<ReturnType<typeof setup>>, mode: DrawingMode, scope: DrawingScope, preserve = false) {
  const { network, images, baseline, selectedId } = context, name = mode + "-" + scope + (preserve ? "-preserve" : "");
  await selectDrawingImage(page, selectedId);
  network.setOutput(images.generated, scope === "visible" ? 0 : 19);
  const beforeCount = network.requests.length, dialog = await openDrawingDialog(page, mode);
  expect(network.requests).toHaveLength(beforeCount);
  if (mode === "lineart") {
    const method = dialog.getByRole("radio", { name: preserve ? "원본 보존" : "기본", exact: true });
    await expect(method).toBeEnabled();
    if (preserve) await activateDrawingControl(method);
    await expect(method).toBeChecked();
  }
  await prepareDrawingScope(dialog, scope);
  if (mode === "shadow") {
    const direction = dialog.getByRole("combobox", { name: "빛이 오는 쪽", exact: true });
    await direction.selectOption("top-right");
  }
  expect(network.requests).toHaveLength(beforeCount);
  const sourceSrc = await drawingImageSrc(dialog.getByTestId("drawing-ai-source"));
  const inputFacts = await drawingPixelFacts(page, sourceSrc);
  expect(Math.max(inputFacts.width, inputFacts.height)).toBeLessThanOrEqual(1024);
  assertInput(inputFacts, mode, scope);
  await assertVisibleUi(page, dialog, info, name);
  await attachPng(info, name + "-actual-input", sourceSrc);
  await activateDrawingControl(dialog.getByTestId("drawing-ai-generate"));
  const preview = dialog.getByTestId("drawing-ai-preview"), previewSrc = await drawingImageSrc(preview);
  expect(network.requests).toHaveLength(beforeCount + 1);
  const request = network.requests[beforeCount]; if (!request) throw new Error("실제 생성 요청이 없습니다.");
  await inspectRequest(page, info, request, mode, scope, name, preserve);
  const pixels = await drawingPixelFacts(page, previewSrc);
  expect({ width: pixels.width, height: pixels.height }).toEqual({ width: inputFacts.width, height: inputFacts.height });
  if (mode === "lineart") {
    expect(pixels.nonGray).toBe(0); expect(pixels.opaque).toBe(pixels.total);
    if (preserve) expect(pixels.total - pixels.white).toBeGreaterThan(20);
    else expect(pixels.gray127).toBeGreaterThan(20);
    expect(pixels.white).toBeGreaterThan(20);
  } else {
    expect(pixels.nonBlackVisible).toBe(0); expect(pixels.maxAlpha).toBe(128);
    expect(pixels.halfAlpha).toBeGreaterThan(20); expect(pixels.transparent).toBeGreaterThan(20);
    expect(pixels.opaque).toBe(0);
  }
  // Center the image rather than stopping on a fractional scroll edge.
  await preview.evaluate((image) => image.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  await expect(preview).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath(name + "-preview.png") });
  await attachPng(info, name + "-preview-raster", previewSrc);
  await assertDrawingDialogContrast(page, info, name);
  // 장수가 0이 되어도 이미 받은 미리보기의 로컬 적용은 유효하다.
  const apply = dialog.getByRole("button", { name: "새 레이어로 넣기", exact: true });
  await expect(apply).toBeEnabled();
  await activateDrawingControl(apply);
  await expect(preview).toHaveCount(0);
  await closeDrawingDialog(page, dialog);
  const applied = await drawingBackup(page, info, name + "-applied.json");
  expect(applied.elements).toHaveLength(baseline.elements.length + 1);
  expect(applied.elements.slice(0, baseline.elements.length)).toEqual(baseline.elements);
  const output = applied.elements.at(-1);
  if (!output || typeof output.id !== "string") throw new Error("새 결과 레이어가 없습니다.");
  expect(output).toMatchObject({ type: "image", src: previewSrc, x: 0, y: 0, width: 720, height: baseline.page.canvasH,
    rotation: 0, opacity: 1, blendMode: "source-over", hidden: false,
    aiProvenance: { action: "generated", provider: "cloudflare", model: network.model, transport: "server", promptVersion: 1 } });
  for (const key of ["maskSrc", "groupId", "frameClipId", "normalLighting", "normalLightingAttachment", "autoColorLayerPair"]) expect(output).not.toHaveProperty(key);
  expect(output.maskEnabled ?? false).toBe(false); expect(output.clipBelow ?? false).toBe(false);
  await expectUnverifiedDrawingBlocked(page, output.id);
  if (typeof output.src !== "string") throw new Error("백업에 결과 PNG가 없습니다.");
  const nativeFacts = await drawingPixelFacts(page, output.src);
  expect({ width: nativeFacts.width, height: nativeFacts.height, hash: nativeFacts.pixelSha256 })
    .toEqual({ width: pixels.width, height: pixels.height, hash: pixels.pixelSha256 });
  await drawingHistory(page, "undo");
  expect((await drawingBackup(page, info, name + "-undo.json")).elements).toEqual(baseline.elements);
  await drawingHistory(page, "redo");
  expect((await drawingBackup(page, info, name + "-redo.json")).elements).toEqual(applied.elements);
  await drawingHistory(page, "undo");
  expect((await drawingBackup(page, info, name + "-restored.json")).elements).toEqual(baseline.elements);
  await info.attach(name + "-decoded-pixels", { body: JSON.stringify({ input: inputFacts, preview: pixels, saved: nativeFacts }), contentType: "application/json" });
  expect(network.requests).toHaveLength(beforeCount + 1);
}

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  const context = await browser.newContext({
    ...(baseURL === undefined ? {} : { baseURL }),
    locale: "ko-KR",
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    await installGuestOfflineEnvironment(page, { dismissStartDock: true });
    await page.goto(STUDIO_EDITOR_ROUTE, { waitUntil: "domcontentloaded", timeout: 300_000 });
    await page.locator("#studio-app-shell").waitFor({ state: "visible", timeout: 300_000 });
    await waitForEditorSettled(page);
    // 실제 내보내기 메뉴를 한 번 열어 첫 모듈 변환을 테스트 제한 시간 밖에서 처리한다.
    await activateDrawingControl(page.getByRole("button", { name: "내보내기", exact: true }));
    await expect(page.locator('[data-studio-export-section="image-layers"]')).toBeAttached({ timeout: 60_000 });
  } finally {
    await context.close();
  }
});
test.afterEach(async ({ page }, info) => { await assertDrawingNetwork(page, info); });

for (const [width, height] of [[1440, 900], [375, 812]]) {
  test.describe(width + "px AI 선화·그림자 실제 원고 입력", () => {
    test.use({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768, actionTimeout: 10_000 });
    for (const { mode, preserve } of [{ mode: "lineart", preserve: false }, { mode: "lineart", preserve: true }, { mode: "shadow", preserve: false }] as const) {
      test(mode + (preserve ? " 원본 보존" : "") + " 선택 이미지·보이는 원고의 PNG와 단일 undo/redo", async ({ page }, info) => {
        // 터치 화면에서는 선택 이미지와 보이는 원고 각각의 다운로드·복원에 시트 전환이 추가된다.
        test.setTimeout(width < 768 ? 360_000 : 240_000);
        const context = await setup(page, info);
        const native = await drawingNativePng(page, info, context.selectedId, "source-native.png");
        expect(await drawingPixelFacts(page, native)).toEqual(await drawingPixelFacts(page, context.images.green));
        for (const scope of ["selected", "visible"] as const) await runScope(page, info, context, mode, scope, preserve);
        expect(context.network.requests).toHaveLength(2);
        expect(new Set(context.network.requests.map(request => request.operationId)).size).toBe(2);
      });
    }
    test("미적용·취소·닫기·빈 결과와 잠긴 선택 이미지가 원고를 바꾸지 않는다", async ({ page }, info) => {
      test.setTimeout(width < 768 ? 360_000 : 240_000);
      const context = await setup(page, info), { network, images, baseline, selectedId } = context;
      await selectDrawingImage(page, selectedId);
      let dialog = await openDrawingDialog(page, "shadow");
      await prepareDrawingScope(dialog, "selected");
      await activateDrawingControl(dialog.getByTestId("drawing-ai-generate"));
      await drawingImageSrc(dialog.getByTestId("drawing-ai-preview"));
      await closeDrawingDialog(page, dialog);
      // 실제 결과가 와도 적용 버튼을 누르지 않으면 정본 백업은 그대로다.
      expect((await drawingBackup(page, info, "preview-not-applied.json")).elements).toEqual(baseline.elements);
      for (const action of ["cancel", "close"] as const) {
        await selectDrawingImage(page, selectedId);
        dialog = await openDrawingDialog(page, "shadow"); await prepareDrawingScope(dialog, "selected");
        const count = network.requests.length; network.hold();
        await activateDrawingControl(dialog.getByTestId("drawing-ai-generate"));
        await expect.poll(() => network.requests.length).toBe(count + 1);
        network.allowCancelledLast();
        if (action === "cancel") {
          await activateDrawingControl(dialog.getByRole("button", { name: "취소", exact: true }));
          await expect(dialog.getByText("취소했어요. 생성이 시작된 뒤라면 무료 장수가 사용될 수 있어요.", { exact: true })).toBeVisible();
        } else await closeDrawingDialog(page, dialog);
        network.release();
        await expect.poll(() => network.settledCount).toBe(count + 1);
        if (action === "cancel") {
          await expect(dialog.getByTestId("drawing-ai-generate")).toBeEnabled();
          // 응답을 풀어 준 뒤에도 대화상자를 열어 두고 늦은 미리보기를 관찰한다.
          for (let sample = 0; sample < 12; sample += 1) {
            await page.evaluate(
              () =>
                new Promise<void>((resolve) =>
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
                  ),
                ),
            );
            await expect(dialog.getByTestId("drawing-ai-preview")).toHaveCount(0);
          }
          await closeDrawingDialog(page, dialog);
        }
        expect((await drawingBackup(page, info, action + "-unchanged.json")).elements).toEqual(baseline.elements);
      }
      await selectDrawingImage(page, selectedId);
      network.setOutput(images.empty);
      dialog = await openDrawingDialog(page, "lineart"); await prepareDrawingScope(dialog, "selected");
      await activateDrawingControl(dialog.getByTestId("drawing-ai-generate"));
      await expect(dialog.getByText("AI가 유효한 선화·그림자 매트를 주지 않았어요. 원본은 그대로예요.", { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(dialog.getByTestId("drawing-ai-preview")).toHaveCount(0);
      await closeDrawingDialog(page, dialog);
      expect((await drawingBackup(page, info, "empty-unchanged.json")).elements).toEqual(baseline.elements);
      expect(network.requests).toHaveLength(4);
      await changeDrawingLayerFlag(page, selectedId, "lock");
      const locked = await drawingBackup(page, info, "locked-source.json");
      expect(locked.elements.find(element => element.id === selectedId)?.locked).toBe(true);
      await selectDrawingImage(page, selectedId);
      dialog = await openDrawingDialog(page, "shadow");
      await expect(dialog.getByTestId("drawing-ai-generate")).toBeDisabled();
      await expect(dialog.getByRole("alert")).toContainText("잠금");
      await expect(dialog.getByTestId("drawing-ai-source")).toHaveCount(0);
      await closeDrawingDialog(page, dialog);
      expect((await drawingBackup(page, info, "locked-unchanged.json")).elements).toEqual(locked.elements);
      expect(network.requests).toHaveLength(4);
    });
  });
}
