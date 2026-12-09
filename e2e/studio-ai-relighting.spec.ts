import { buffer } from "node:stream/consumers";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { openStudioLayerNavigator, openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { studioHistoryControlSelector } from "../scripts/lib/studio-verify-history-controls.mts";

import { installGuestOfflineEnvironment, warmUpEditor } from "./helpers/studio-editor-a11y";

type JsonRecord = Record<string, unknown>;
interface ImageFixture { readonly source: string; readonly generated: string }
interface CapturedGeneration { readonly body: JsonRecord; readonly operationId: string | undefined }

const ACTOR = { id: "123e4567-e89b-42d3-a456-000000000057", name: "조명 검증 작가", email: "relight@example.test", image: null, role: "creator" };
const RETURNED_MODEL = "fixture-returned-light-v2";
const releaseFixtureReplies = new WeakMap<Page, () => void>();

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function historyControl(page: Page, kind: "undo" | "redo") {
  return page.locator(studioHistoryControlSelector(kind))
    .or(page.getByRole("button", { name: kind === "undo" ? "되돌리기" : "다시 하기", exact: true }))
    .filter({ visible: true }).first();
}

/** 인증·공급자 응답만 fixture로 바꾼다. 편집기 문서·이미지 처리·history는 실제 제품을 사용한다. */
async function fixtureApi(page: Page) {
  await installGuestOfflineEnvironment(page, { dismissStartDock: true });
  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }) });
  await page.addLocatorHandler(onboarding, async () => { await onboarding.locator('button[aria-label="나중에 설정"]').click(); });
  const requests: CapturedGeneration[] = [];
  const unexpectedAi: string[] = [];
  const pending: Array<() => void> = [];
  let output = "";
  let hold = false;
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/auth/session")) {
      await route.fulfill({ json: { authenticated: true, user: ACTOR } });
      return;
    }
    if (path.endsWith("/studio-ai/status")) {
      await route.fulfill({ json: {
        configured: false, provider: "none", model: "", providers: [], capabilities: [], requiresAuth: true,
        images: { configured: true, model: "fixture-default", width: 1024, height: 1024, userDailyLimit: 20,
          references: { configured: true, model: "fixture-reference-alias", maxReferences: 1, maxEdge: 1024 } },
      } });
      return;
    }
    if (path.endsWith("/studio-ai/images") && request.method() === "POST") {
      const body: unknown = request.postDataJSON();
      if (!isRecord(body)) throw new Error("AI 요청 본문이 객체가 아닙니다.");
      requests.push({ body, operationId: request.headers()["idempotency-key"] });
      if (hold) await new Promise<void>(resolve => pending.push(resolve));
      try {
        await route.fulfill({ json: {
          provider: "cloudflare", model: RETURNED_MODEL,
          image: { contentType: "image/png", base64: output.split(",")[1], width: 256, height: 256 },
          quota: { userRemaining: 19, userDailyLimit: 20 },
        } });
      } catch (cause) {
        // 취소된 브라우저 요청은 응답을 받을 수 없다. 닫힌 요청만 허용한다.
        if (!/Target closed|Target page|Request.*(intercept|handled)|Invalid InterceptionId|Route is already handled/iu.test(String(cause))) throw cause;
      }
      return;
    }
    if (request.method() === "POST" && /\/(?:ai|studio-ai)(?:\/|$)|generate|colorize|relight|train/iu.test(path)) unexpectedAi.push(path);
    await route.fallback();
  });
  const release = () => { hold = false; for (const resolve of pending.splice(0)) resolve(); };
  releaseFixtureReplies.set(page, release);
  return {
    requests, unexpectedAi,
    setOutput: (value: string) => { output = value; },
    hold: () => { hold = true; }, release,
  };
}

async function openEditor(page: Page, mobile: boolean) {
  await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
  const entry = mobile ? '[data-studio-clarity-more-trigger="true"]'
    : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]';
  await page.locator(entry).filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }) });
  if (await onboarding.isVisible()) await onboarding.locator('button[aria-label="나중에 설정"]').click();
}

async function createImageFixtures(page: Page): Promise<ImageFixture> {
  return page.evaluate(() => {
    const source = document.createElement("canvas");
    source.width = 240; source.height = 160;
    const context = source.getContext("2d");
    if (!context) throw new Error("PNG fixture canvas unavailable");
    context.fillStyle = "#3465a4";
    context.fillRect(80, 0, 160, 160);
    context.globalAlpha = 0.5;
    context.fillRect(40, 0, 40, 160);
    const generated = document.createElement("canvas");
    generated.width = 256; generated.height = 256;
    const generatedContext = generated.getContext("2d");
    if (!generatedContext) throw new Error("Generated fixture canvas unavailable");
    generatedContext.fillStyle = "#d08040";
    generatedContext.fillRect(0, 0, 256, 256);
    return { source: source.toDataURL("image/png"), generated: generated.toDataURL("image/png") };
  });
}

async function importImage(page: Page, src: string) {
  const layer = await openStudioMainMenu(page, "layer");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    layer.getByRole("menuitem", { name: /^이미지…/u }).click({ timeout: 10_000 }),
  ]);
  await chooser.setFiles({ name: "alpha-lighting-source.png", mimeType: "image/png", buffer: Buffer.from(src.split(",")[1], "base64") });
  await expect(historyControl(page, "undo")).toBeEnabled();
}

async function projectElements(page: Page): Promise<JsonRecord[]> {
  const menu = await openStudioMainMenu(page, "file");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    menu.locator('[data-studio-menu-item-id="export-json"]').click(),
  ]);
  expect(await download.failure()).toBeNull();
  const stream = await download.createReadStream();
  if (!stream) throw new Error("원고 백업을 읽을 수 없습니다.");
  const archive: unknown = JSON.parse((await buffer(stream)).toString("utf8"));
  if (!isRecord(archive) || !isRecord(archive.payload) || !isRecord(archive.payload.data)) throw new Error("정본 원고 백업 형식이 아닙니다.");
  const data = archive.payload.data;
  if (!Array.isArray(data.pagesList)) throw new Error("원고 백업에 페이지가 없습니다.");
  const current = data.pagesList.find((candidate: unknown) => isRecord(candidate) && candidate.id === data.currentPageId);
  if (!isRecord(current) || !Array.isArray(current.elements) || !current.elements.every(isRecord)) throw new Error("현재 페이지 요소를 읽을 수 없습니다.");
  return current.elements;
}

async function openRelighting(page: Page): Promise<Locator> {
  const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
  if (!(await workflow.isVisible())) {
    const menu = await openStudioMainMenu(page, "ai");
    await menu.locator('[data-studio-menu-item-id="ai-assist"]').click();
  }
  await expect(workflow).toBeVisible();
  await workflow.scrollIntoViewIfNeeded();
  await workflow.getByRole("button", { name: "효과", exact: true }).click();
  await workflow.getByRole("button", { name: "AI로 조명 보정", exact: true }).click();
  const dialog = page.locator('[data-studio-free-layer-edit-dialog="true"]');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole("button", { name: "조명 보정", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText("그림을 준비하는 중…", { exact: true })).toBeHidden({ timeout: 30_000 });
  return dialog;
}

async function closeRelighting(page: Page, dialog: Locator, mobile: boolean) {
  if (await dialog.isVisible()) await dialog.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(dialog).toBeHidden();
  if (mobile) await page.keyboard.press("Escape");
}

async function allowGeneration(dialog: Locator) {
  await dialog.getByRole("checkbox", { name: "이 그림을 AI로 고칠 권리가 있어요(내 작품이거나 권리자에게 허락받았어요).", exact: true }).check();
  await expect(dialog.getByTestId("free-layer-run-ai")).toBeEnabled();
}

/** 디코딩된 모든 알파와 완전 투명 픽셀을 해시로 비교해 한 점 샘플만 통과하는 일을 막는다. */
async function rasterEvidence(page: Page, src: string) {
  return page.evaluate(async source => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Raster evidence canvas unavailable");
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = new Uint8Array(canvas.width * canvas.height);
    const clear: number[] = [];
    for (let index = 0; index < alpha.length; index += 1) {
      alpha[index] = pixels[index * 4 + 3] ?? 0;
      if (alpha[index] === 0) clear.push(...pixels.slice(index * 4, index * 4 + 4));
    }
    const hash = async (bytes: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map(value => value.toString(16).padStart(2, "0")).join("");
    return {
      width: canvas.width, height: canvas.height, alpha: await hash(alpha), clear: await hash(Uint8Array.from(clear)),
      opaque: [...context.getImageData(100, 80, 1, 1).data],
      partial: [...context.getImageData(60, 80, 1, 1).data],
      transparent: [...context.getImageData(20, 80, 1, 1).data],
    };
  }, src);
}

test.beforeAll(async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  await warmUpEditor(browser, baseURL);
});

interface RuntimeDiagnostics {
  readonly pending: Set<string>;
  readonly errors: string[];
  readonly consoleErrors: { text: string; url: string }[];
  readonly offlineResponses: Set<string>;
}
const diagnostics = new WeakMap<Page, RuntimeDiagnostics>();
test.beforeEach(async ({ page }) => {
  const state: RuntimeDiagnostics = { pending: new Set(), errors: [], consoleErrors: [], offlineResponses: new Set() };
  diagnostics.set(page, state);
  page.on("request", request => state.pending.add(request.url()));
  page.on("requestfinished", request => state.pending.delete(request.url()));
  page.on("requestfailed", request => { state.pending.delete(request.url()); state.errors.push(request.url() + ": " + request.failure()?.errorText); });
  page.on("pageerror", error => state.errors.push(error.message));
  page.on("response", response => {
    if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) state.offlineResponses.add(response.url());
  });
  page.on("console", message => {
    if (message.type() === "error") state.consoleErrors.push({ text: message.text(), url: message.location().url });
  });
});
test.afterEach(async ({ page }, info) => {
  releaseFixtureReplies.get(page)?.();
  const state = diagnostics.get(page);
  // fixture가 실제로 반환한 API 503만 허용한다. 제품 코드의 다른 콘솔 오류는 실패한다.
  const unexpectedConsoleErrors = (state?.consoleErrors ?? []).filter(error => !(state?.offlineResponses.has(error.url)
    && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
  await info.attach("runtime-console-check", { body: JSON.stringify({ unexpectedConsoleErrors,
    expectedOfflineCount: (state?.consoleErrors.length ?? 0) - unexpectedConsoleErrors.length }), contentType: "application/json" });
  if (info.status !== info.expectedStatus || unexpectedConsoleErrors.length) {
    await info.attach("failure-network-diagnostics", { body: JSON.stringify({ pending: [...(state?.pending ?? [])].slice(0, 30), errors: state?.errors }), contentType: "application/json" });
  }
  expect(unexpectedConsoleErrors).toEqual([]);
});

for (const [width, height] of [[1440, 900], [375, 812]]) {
  const mobile = width < 768;
  test.describe(width + "px AI 조명 보정", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, actionTimeout: 10_000 });

    test("실제 참조 요청 뒤 비교하고 원본 보존 새 레이어를 한 번에 되돌린다", async ({ page }, info) => {
      test.setTimeout(240_000);
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      const fixture = await fixtureApi(page);
      await openEditor(page, mobile);
      const images = await createImageFixtures(page);
      fixture.setOutput(images.generated);
      await importImage(page, images.source);
      const baseline = await projectElements(page);
      expect(baseline).toHaveLength(1);
      const original = baseline[0];
      expect(original.type).toBe("image");
      const dialog = await openRelighting(page);
      const controls = dialog.locator('[data-studio-ai-relighting="true"]');
      await controls.scrollIntoViewIfNeeded();
      await expect(controls).toBeInViewport({ ratio: 1 });
      const bounds = await controls.boundingBox();
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      for (const label of ["빛의 분위기", "빛이 오는 쪽 · 그림 원본 기준", "보정 강도"]) {
        const field = controls.getByRole("combobox", { name: label, exact: true });
        await expect(field).toBeVisible({ timeout: 10_000 });
        const box = await field.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      await controls.getByRole("combobox", { name: "빛의 분위기", exact: true }).selectOption("rim");
      await controls.getByRole("combobox", { name: "빛이 오는 쪽 · 그림 원본 기준", exact: true }).selectOption("back");
      await controls.getByRole("combobox", { name: "보정 강도", exact: true }).selectOption("strong");
      const contrast = await new AxeBuilder({ page }).include('[data-studio-free-layer-edit-dialog="true"]').withRules(["color-contrast"]).analyze();
      expect(contrast.violations).toEqual([]);
      await page.screenshot({ path: info.outputPath("ai-relighting-controls-" + width + ".png") });
      expect(fixture.requests).toEqual([]);
      await allowGeneration(dialog);
      expect(fixture.requests).toEqual([]);
      await dialog.getByTestId("free-layer-run-ai").click();
      const pending = dialog.getByTestId("free-layer-pending");
      await expect(pending).toBeVisible({ timeout: 30_000 });
      await expect(dialog.getByText("적용했어요. 되돌리기 한 번으로 원래대로 돌아가요.", { exact: true })).toBeHidden();
      expect(fixture.requests).toHaveLength(1);
      const request = fixture.requests[0];
      expect(request.operationId).toMatch(/^free-image-/u);
      expect(request.body.promptVersion).toBe(1);
      expect(request.body.prompt).toContain("Relight the finished illustration in image 0");
      expect(request.body.prompt).toContain("rim light");
      expect(request.body.prompt).toContain("behind the subject");
      expect(request.body.prompt).toContain("strong dramatic change");
      expect(Array.isArray(request.body.references)).toBe(true);
      const references = request.body.references;
      if (!Array.isArray(references) || references.length !== 1 || !isRecord(references[0])) throw new Error("원본 참조가 한 장이어야 합니다.");
      expect(references[0].contentType).toBe("image/jpeg");
      expect(typeof references[0].base64).toBe("string");
      expect(Buffer.from(String(references[0].base64), "base64").subarray(0, 2)).toEqual(Buffer.from([255, 216]));
      const referenceEvidence = await page.evaluate(async base64 => {
        const image = new Image(); image.src = "data:image/jpeg;base64," + base64; await image.decode();
        const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d"); if (!context) throw new Error("Reference evidence canvas unavailable");
        context.drawImage(image, 0, 0);
        return { width: canvas.width, height: canvas.height,
          center: [...context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data],
          padding: [...context.getImageData(canvas.width / 2, 4, 1, 1).data] };
      }, String(references[0].base64));
      expect(referenceEvidence.width).toBe(1016);
      expect(referenceEvidence.height).toBe(1016);
      expect(referenceEvidence.center[2]).toBeGreaterThan(referenceEvidence.center[0] + 80);
      expect(referenceEvidence.padding.slice(0, 3).every(channel => channel >= 250)).toBe(true);
      await info.attach("real-reference-payload", { body: JSON.stringify(referenceEvidence), contentType: "application/json" });
      const source = pending.getByRole("img", { name: "조명 보정 전 원본", exact: true });
      const preview = pending.getByRole("img", { name: "AI 조명 보정 결과", exact: true });
      await expect.poll(() => preview.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(240);
      const sourceSrc = await source.getAttribute("src");
      const previewSrc = await preview.getAttribute("src");
      if (!sourceSrc || !previewSrc) throw new Error("원본·조명 비교 이미지가 없습니다.");
      const before = await rasterEvidence(page, sourceSrc);
      const after = await rasterEvidence(page, previewSrc);
      expect({ width: after.width, height: after.height, alpha: after.alpha, clear: after.clear })
        .toEqual({ width: 240, height: 160, alpha: before.alpha, clear: before.clear });
      expect(after.opaque).toEqual([208, 128, 64, 255]);
      expect(after.partial[3]).toBe(before.partial[3]);
      expect(after.transparent).toEqual(before.transparent);
      expect(after.opaque).not.toEqual(before.opaque);
      await pending.scrollIntoViewIfNeeded();
      await expect(pending).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath("ai-relighting-preview-" + width + ".png") });
      await info.attach("decoded-alpha-and-size", { body: JSON.stringify({ before, after }), contentType: "application/json" });
      const apply = pending.getByRole("button", { name: "조명 결과를 새 레이어로 넣기", exact: true });
      await expect(apply).toBeVisible({ timeout: 10_000 });
      const applyBounds = await apply.boundingBox();
      expect(applyBounds?.width).toBeGreaterThanOrEqual(44); expect(applyBounds?.height).toBeGreaterThanOrEqual(44);
      if (mobile) await apply.tap(); else await apply.click();
      // 새 이미지 선택으로 인스펙터가 다시 마운트될 수 있어 정본 문서로 적용을 판정한다.
      await expect(pending).toBeHidden();
      await closeRelighting(page, dialog, mobile);
      const applied = await projectElements(page);
      expect(applied).toHaveLength(2);
      const preserved = applied.find(element => element.id === original.id);
      expect(preserved).toEqual({ ...original, hidden: true });
      const output = applied.find(element => element.id !== original.id);
      expect(output).toBeDefined();
      expect(output).toMatchObject({ type: "image", name: "AI 조명 보정", hidden: false, src: previewSrc,
        aiProvenance: { action: "edited", provider: "cloudflare", model: RETURNED_MODEL, transport: "server", promptVersion: 1 } });
      expect(output).not.toHaveProperty("normalLighting");
      expect(output).not.toHaveProperty("normalLightingAttachment");
      await historyControl(page, "undo").click();
      expect(await projectElements(page)).toEqual(baseline);
      await historyControl(page, "redo").click();
      expect(await projectElements(page)).toEqual(applied);
      await info.attach("applied-image-metadata", { body: JSON.stringify(applied.map(({ src: _src, ...element }) => element)), contentType: "application/json" });
      expect(fixture.requests).toHaveLength(1);
      expect(fixture.unexpectedAi).toEqual([]);
      expect(errors).toEqual([]);
    });

    test("취소와 창 닫기 뒤 늦은 결과를 버리고 잠긴 원본에서는 요청하지 않는다", async ({ page }, info) => {
      test.setTimeout(240_000);
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      const fixture = await fixtureApi(page);
      await openEditor(page, mobile);
      const images = await createImageFixtures(page);
      fixture.setOutput(images.generated);
      await importImage(page, images.source);
      const baseline = await projectElements(page);
      let dialog = await openRelighting(page);
      await allowGeneration(dialog);
      fixture.hold();
      await dialog.getByTestId("free-layer-run-ai").click();
      await expect.poll(() => fixture.requests.length).toBe(1);
      await dialog.getByRole("button", { name: "취소", exact: true }).click();
      await expect(dialog.getByText("취소했어요.", { exact: true })).toBeVisible({ timeout: 15_000 });
      fixture.release();
      await expect(dialog.getByTestId("free-layer-pending")).toHaveCount(0);
      await closeRelighting(page, dialog, mobile);
      expect(await projectElements(page)).toEqual(baseline);
      dialog = await openRelighting(page);
      await allowGeneration(dialog);
      fixture.hold();
      await dialog.getByTestId("free-layer-run-ai").click();
      await expect.poll(() => fixture.requests.length).toBe(2);
      await closeRelighting(page, dialog, mobile);
      fixture.release();
      expect(await projectElements(page)).toEqual(baseline);
      dialog = await openRelighting(page);
      await expect(dialog.getByTestId("free-layer-pending")).toHaveCount(0);
      await closeRelighting(page, dialog, mobile);
      await openStudioLayerNavigator(page, 30_000);
      const row = page.locator('[data-studio-layer-row="true"]').filter({ visible: true }).first();
      await row.locator('[data-studio-layer-row-action="lock"]').click();
      if (mobile) await page.keyboard.press("Escape");
      const locked = await projectElements(page);
      expect(locked).toHaveLength(1);
      expect(locked[0].locked).toBe(true);
      const menu = await openStudioMainMenu(page, "ai");
      await menu.locator('[data-studio-menu-item-id="ai-assist"]').click();
      const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
      await workflow.scrollIntoViewIfNeeded();
      await workflow.getByRole("button", { name: "효과", exact: true }).click();
      await workflow.getByRole("button", { name: "AI로 조명 보정", exact: true }).click();
      await expect(page.getByText(/이 그림은 AI로 고칠 수 없어요.*잠/u).filter({ visible: true }).first()).toBeVisible();
      await expect(page.locator('[data-studio-free-layer-edit-dialog="true"]')).toHaveCount(0);
      expect(fixture.requests).toHaveLength(2);
      await info.attach("cancel-close-lock-request-count", { body: JSON.stringify({ requests: fixture.requests.length, originalLayers: baseline.length, lockedLayers: locked.length }), contentType: "application/json" });
      expect(fixture.unexpectedAi).toEqual([]);
      expect(errors).toEqual([]);
    });
  });
}
