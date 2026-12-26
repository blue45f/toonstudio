import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { studioHistoryControlSelector } from "../scripts/lib/studio-verify-history-controls.mts";

import { waitForStudioCanvasTools } from "./helpers/studio-canvas-entry";
import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
  return value as Record<string, unknown>;
}
function history(page: Page, kind: "undo" | "redo") {
  return page.locator(studioHistoryControlSelector(kind))
    .or(page.getByRole("button", { name: kind === "undo" ? "되돌리기" : "다시 하기", exact: true }))
    .filter({ visible: true }).first();
}

/** 화면 밖 컨트롤의 실제 DOM·스크롤 상태만 증거로 남긴다. 숨김 속성을 바꾸지 않는다. */
async function controlEvidence(target: Locator, info: TestInfo, label: string): Promise<void> {
  const evidence = await target.evaluateAll(elements => elements.map(element => {
    const ancestors = [];
    let current: Element | null = element;
    while (current && ancestors.length < 10) {
      const style = getComputedStyle(current), bounds = current.getBoundingClientRect();
      ancestors.push({ tag: current.tagName, role: current.getAttribute("role"), ariaHidden: current.getAttribute("aria-hidden"),
        display: style.display, visibility: style.visibility, contentVisibility: style.contentVisibility,
        containIntrinsicSize: style.containIntrinsicSize, overflow: style.overflow, overflowY: style.overflowY,
        rect: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        scrollTop: current.scrollTop, scrollHeight: current.scrollHeight, clientHeight: current.clientHeight });
      if (current.getAttribute("role") === "dialog") break;
      current = current.parentElement;
    }
    return { ancestors, viewport: { width: innerWidth, height: innerHeight } };
  }));
  await info.attach(label, { body: JSON.stringify(evidence), contentType: "application/json" });
}

/** 다운로드/요청의 실제 이미지 바이트를 브라우저 디코더로 읽는다. 제품 상태는 주입하지 않는다. */
async function imagePixels(page: Page, dataUrl: string) {
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image decoder canvas unavailable");
    context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0, black = 0, colorful = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0;
      if (data[i + 3] === 255) opaque += 1;
      if (r < 8 && g < 8 && b < 8) black += 1;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 32 && Math.max(r, g, b) > 64) colorful += 1;
    }
    const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(data).buffer);
    return { width: canvas.width, height: canvas.height, opaque, black, colorful, pixels: canvas.width * canvas.height,
      pixelSha256: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("") };
  }, dataUrl);
}

for (const [width, height] of [[1440, 900], [375, 812]]) {
  const mobile = width < 768;
  test.describe(width + "px 실제 OpenPose PNG", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });

    test("현재 카메라의 PNG를 저장하고 선택한 포즈 지도를 생성 참조로 보낸다", async ({ page }, testInfo) => {
      test.setTimeout(240_000);
      const errors: string[] = [], blockedProviderCalls: string[] = [], modelRequests: string[] = [];
      const consoleErrors: { text: string; url: string }[] = [], offlineResponses = new Set<string>();
      const requests: { body: Record<string, unknown>; idempotencyPresent: boolean }[] = [];
      let output = "";
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
      page.on("response", response => { if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) offlineResponses.add(response.url()); });
      page.on("request", request => { if (/\.onnx$/iu.test(new URL(request.url()).pathname)) modelRequests.push(request.url()); });
      await installGuestOfflineEnvironment(page, { dismissStartDock: true });
      await page.route("**/api/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.endsWith("/auth/session")) {
          await route.fulfill({ json: { authenticated: true, user: { id: "123e4567-e89b-42d3-a456-000000000058", name: "포즈 검증 작가", email: "pose@example.test", image: null, role: "creator" } } });
        } else if (path.endsWith("/studio-ai/status")) {
          await route.fulfill({ json: { configured: false, provider: "none", model: "", providers: [], capabilities: [], requiresAuth: true,
            images: { configured: true, model: "fixture-default", width: 1024, height: 1024, userDailyLimit: 20,
              references: { configured: true, model: "fixture-reference-alias", maxReferences: 1, maxEdge: 1024 } } } });
        } else if (path.endsWith("/studio-ai/images") && request.method() === "POST") {
          requests.push({ body: record(request.postDataJSON()), idempotencyPresent: Boolean(await request.headerValue("idempotency-key")) });
          if (!output) throw new Error("Output fixture is not ready");
          await route.fulfill({ json: { provider: "cloudflare", model: "fixture-returned-pose", image: { contentType: "image/png", base64: output.split(",")[1], width: 256, height: 256 }, quota: { userRemaining: 19, userDailyLimit: 20 } } });
        } else await route.fallback();
      });
      // 외부 공급자로 직접 보내는 회귀도 실제 네트워크에 도달하기 전에 차단한다.
      await page.route("**/*", async route => {
        const request = route.request(), url = new URL(request.url());
        if (request.method() === "POST" && !url.pathname.startsWith("/api/") && /images|generate|chat\/completions|responses/u.test(url.pathname)) {
          blockedProviderCalls.push(url.origin + url.pathname);
          await route.abort();
        } else await route.fallback();
      });
      await page.addLocatorHandler(page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기" }), async () => {
        await page.getByRole("button", { name: "나중에 설정", exact: true }).click({ timeout: 10_000 });
      });
      const activate = async (target: Locator) => {
        await expect(target).toHaveCount(1, { timeout: 10_000 });
        await target.scrollIntoViewIfNeeded({ timeout: 10_000 });
        await expect(target).toBeVisible({ timeout: 10_000 });
        if (mobile) await target.tap({ timeout: 10_000 }); else await target.click({ timeout: 10_000 });
      };
      await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
      await waitForStudioCanvasTools(page, page.locator('[data-studio-editor="true"]'), 120_000);
      output = await page.evaluate(() => {
        const canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 256;
        const context = canvas.getContext("2d"); if (!context) throw new Error("Output fixture unavailable");
        context.fillStyle = "#3178cc"; context.fillRect(0, 0, 256, 256);
        return canvas.toDataURL("image/png");
      });
      await expect(history(page, "undo")).toBeDisabled();
      const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
      if (!(await workflow.isVisible())) {
        const menu = await openStudioMainMenu(page, "ai");
        await activate(menu.locator('[data-studio-menu-item-id="ai-assist"]'));
      }
      await expect(workflow).toBeVisible({ timeout: 60_000 });
      await activate(workflow.getByRole("button", { name: "콘티", exact: true }));
      await activate(workflow.getByRole("button", { name: "3D 포즈·카메라 열기", exact: true }));
      const poser = page.getByRole("dialog", { name: "3D 데생 인형", exact: true });
      await expect(poser).toBeVisible({ timeout: 120_000 });
      await activate(poser.getByRole("button", { name: "카메라·캡처", exact: true }));
      // content-visibility로 접근성 트리에서 빠진 화면 밖 버튼도 DOM에서 찾은 뒤 실제로 스크롤한다.
      const save = poser.locator("button").filter({ hasText: /^OpenPose PNG 저장$/u });
      await expect(save).toBeEnabled({ timeout: 30_000 });
      await expect.poll(() => poser.locator('[data-studio-mannequin-aside-scroll="true"]').evaluate(element => element.clientHeight)).toBeGreaterThanOrEqual(88);
      const canvas = poser.locator("canvas").filter({ visible: true });
      await expect(canvas).toHaveCount(1);
      expect(await canvas.evaluate(element => element instanceof HTMLCanvasElement && Boolean(element.getContext("webgl2")))).toBe(true);
      const box = await canvas.boundingBox();
      if (!box || box.width < 100 || box.height < 100) throw new Error("The real poser viewport has no usable size");
      await canvas.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("openpose-viewport-" + width + ".png") });
      const capture = async (label: string) => {
        await controlEvidence(save, testInfo, label + "-before-scroll");
        let download: Download;
        try {
          [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 30_000 }),
            activate(save),
          ]);
        } catch (cause) {
          await controlEvidence(save, testInfo, label + "-failed-control");
          throw cause;
        }
        await controlEvidence(save, testInfo, label + "-after-scroll");
        expect(download.suggestedFilename()).toMatch(/^toonstudio-openpose-\d+\.png$/u);
        const path = testInfo.outputPath(label + ".png");
        await download.saveAs(path);
        const bytes = await readFile(path);
        expect(bytes.length).toBeGreaterThan(32);
        expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        const pixels = await imagePixels(page, "data:image/png;base64," + bytes.toString("base64"));
        expect(pixels.width).toBe(bytes.readUInt32BE(16)); expect(pixels.height).toBe(bytes.readUInt32BE(20));
        expect(Math.abs(pixels.width / pixels.height - box.width / box.height)).toBeLessThan(0.01);
        expect(pixels.opaque).toBe(pixels.pixels); expect(pixels.black / pixels.pixels).toBeGreaterThan(0.5); expect(pixels.colorful).toBeGreaterThan(20);
        await testInfo.attach(label + "-pixels", { body: JSON.stringify(pixels), contentType: "application/json" });
        return pixels;
      };
      const first = await capture("openpose-current-" + width);
      await activate(poser.locator("button").filter({ hasText: /^측면$/u }));
      const side = await capture("openpose-side-" + width);
      expect(side.pixelSha256).not.toBe(first.pixelSha256);
      await activate(poser.locator("button").filter({ hasText: /^직교$/u }));
      const orthographic = await capture("openpose-orthographic-" + width);
      expect(orthographic.pixelSha256).not.toBe(side.pixelSha256);
      // 포저 내부 히스토리와 원고 히스토리를 구분한다. 닫힌 뒤 실제 원고 도구에서 불변을 확인한다.
      await page.keyboard.press("Escape");
      await expect(poser).toBeHidden({ timeout: 10_000 });
      await expect(history(page, "undo")).toBeDisabled();
      expect(requests).toEqual([]);
      if (!(await workflow.isVisible())) {
        const resumeMenu = await openStudioMainMenu(page, "ai");
        await activate(resumeMenu.locator('[data-studio-menu-item-id="ai-assist"]'));
      }
      await expect(workflow).toBeVisible({ timeout: 60_000 });
      await activate(workflow.getByRole("button", { name: "콘티", exact: true }));
      await activate(workflow.getByRole("button", { name: "3D 포즈·카메라 열기", exact: true }));
      await expect(poser).toBeVisible({ timeout: 120_000 });
      await activate(poser.locator("button").filter({ hasText: /^카메라·캡처$/u }));
      const assist = poser.getByTestId("composition-image-assist");
      await assist.scrollIntoViewIfNeeded({ timeout: 10_000 });
      await activate(assist.getByRole("radio", { name: "OpenPose 18관절", exact: true }).locator(".."));
      await expect(assist.getByRole("radio", { name: "OpenPose 18관절", exact: true })).toBeChecked();
      expect(requests).toEqual([]);
      for (const target of [save, assist.getByRole("radio", { name: "OpenPose 18관절", exact: true }).locator("..")]) {
        const bounds = await target.boundingBox(); expect(bounds?.width).toBeGreaterThanOrEqual(44); expect(bounds?.height).toBeGreaterThanOrEqual(44);
      }
      await assist.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("openpose-reference-controls-" + width + ".png") });
      const contrast = await new AxeBuilder({ page }).include('[data-testid="composition-image-assist"]').withRules(["color-contrast"]).analyze();
      expect(contrast.violations).toEqual([]);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))).toBe(0);
      await activate(assist.locator("button").filter({ hasText: /^이 구도로 생성하기$/u }));
      await expect.poll(() => requests.length, { timeout: 30_000 }).toBe(1);
      const body = requests[0]?.body;
      if (!body || !Array.isArray(body.references)) throw new Error("Missing actual image reference payload");
      expect(body.references).toHaveLength(1);
      const reference = record(body.references[0]);
      if (typeof reference.contentType !== "string" || typeof reference.base64 !== "string" || !/^image\/(png|jpeg|webp)$/u.test(reference.contentType)) throw new Error("Invalid reference image encoding");
      const sent = await imagePixels(page, "data:" + reference.contentType + ";base64," + reference.base64);
      expect(sent.opaque).toBe(sent.pixels); expect(sent.black / sent.pixels).toBeGreaterThan(0.5); expect(sent.colorful).toBeGreaterThan(20);
      expect(body.prompt).toEqual(expect.stringContaining("OpenPose COCO 18 pose reference"));
      expect(body.prompt).not.toEqual(expect.stringContaining("Replace the mannequin"));
      const inserted = assist.locator('[role="status"]').filter({ hasText: "생성 이미지를 캔버스에 넣었어요." });
      await inserted.scrollIntoViewIfNeeded({ timeout: 30_000 });
      await expect(inserted).toBeVisible({ timeout: 30_000 });
      await page.keyboard.press("Escape");
      await expect(poser).toBeHidden({ timeout: 10_000 });
      await expect(history(page, "undo")).toBeEnabled();
      await activate(history(page, "undo")); await expect(history(page, "undo")).toBeDisabled();
      await activate(history(page, "redo")); await expect(history(page, "undo")).toBeEnabled();
      const unexpectedConsoleErrors = consoleErrors.filter(error => !(offlineResponses.has(error.url) && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
      await testInfo.attach("openpose-browser-evidence", { body: JSON.stringify({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
        first, side, orthographic, sent, requestCount: requests.length, idempotencyPresent: requests[0]?.idempotencyPresent, offlineResponses: [...offlineResponses], consoleErrors }), contentType: "application/json" });
      expect(requests).toHaveLength(1); expect(blockedProviderCalls).toEqual([]); expect(modelRequests).toEqual([]);
      expect(errors).toEqual([]); expect(unexpectedConsoleErrors).toEqual([]);
    });
  });
}
