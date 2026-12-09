import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { openStudioMainMenu } from "../scripts/lib/studio-shell-interactions";
import { studioHistoryControlSelector } from "../scripts/lib/studio-verify-history-controls.mts";

import { installGuestOfflineEnvironment } from "./helpers/studio-editor-a11y";

import type { Locator, Page } from "@playwright/test";

function historyControl(page: Page, kind: "undo" | "redo") {
  return page.locator(studioHistoryControlSelector(kind))
    .or(page.getByRole("button", { name: kind === "undo" ? "되돌리기" : "다시 하기", exact: true }))
    .filter({ visible: true }).first();
}

function observeExecutionRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" &&
      /(?:\/(?:ai|studio-ai)(?:\/|$)|\/images\/|\/chat\/completions|\/responses|generate|colorize|train|relight)/u.test(new URL(request.url()).pathname)) {
      requests.push(request.url());
    }
  });
  return requests;
}

async function openEditor(page: Page, mobile: boolean): Promise<void> {
  await installGuestOfflineEnvironment(page, { dismissStartDock: true });
  await page.goto("/studio/canvas", { waitUntil: "domcontentloaded" });
  const entry = mobile
    ? '[data-studio-clarity-more-trigger="true"]'
    : '[data-studio-clarity-menu-trigger="true"], [data-studio-standard-seven-menu="true"]';
  await page.locator(entry).filter({ visible: true }).first().waitFor({ state: "visible", timeout: 120_000 });
}

async function openProductionWorkflow(page: Page) {
  const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
  if (!(await workflow.isVisible())) {
    // 폰에서는 같은 도우미가 더보기 → 화면과 도움말 → 프로젝트·창 도구로 이동한다.
    const menu = await openStudioMainMenu(page, "ai");
    await menu.locator('[data-studio-menu-item-id="ai-assist"]').click();
  }
  await expect(workflow).toBeVisible();
  await workflow.scrollIntoViewIfNeeded();
  return workflow;
}

async function openNormalLighting(page: Page) {
  const workflow = await openProductionWorkflow(page);
  await workflow.getByRole("button", { name: "효과", exact: true }).click({ timeout: 10_000 });
  await workflow.getByRole("button", { name: "광원·노멀맵 편집", exact: true }).click({ timeout: 10_000 });
  const heading = page.getByRole("heading", { name: "노멀맵 · 다중 광원", exact: true });
  await expect(heading).toBeVisible({ timeout: 30_000 });
  return heading;
}

async function solidImage(page: Page, color: string): Promise<Buffer> {
  const dataUrl = await page.evaluate(fill => {
    const canvas = document.createElement("canvas");
    canvas.width = 16; canvas.height = 16;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("PNG fixture canvas unavailable");
    context.fillStyle = fill; context.fillRect(0, 0, 16, 16);
    return canvas.toDataURL("image/png");
  }, color);
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

/** 실제 셸에서 제작 단계의 도달성·터치 크기·명시 실행 경계를 검증한다. */
for (const [width, height] of [[1440, 900], [375, 812]]) {
  const mobile = width < 768;
  test.describe(width + "px 제작 단계", () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });

    test("실제 AI 메뉴에 연결되고 원고 없이 실행하지 않는다", async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      const runtimeErrors: string[] = [];
      page.on("pageerror", error => runtimeErrors.push(error.message));
      const generationRequests = observeExecutionRequests(page);
      await openEditor(page, mobile);
      await expect(historyControl(page, "undo")).toBeDisabled();
      const workflow = await openProductionWorkflow(page);
      const layout = await workflow.evaluate(element => {
        const hub = element.closest<HTMLElement>('[data-studio-ai-assist-hub="true"]');
        const body = element.parentElement?.parentElement;
        return { hubHeight: hub?.clientHeight ?? 0, bodyHeight: body?.clientHeight ?? 0, hubOverflow: hub ? getComputedStyle(hub).overflowY : null };
      });
      expect(layout.hubHeight).toBeGreaterThan(0);
      expect(layout.bodyHeight).toBeGreaterThan(0);
      expect(layout.hubOverflow).toBe("auto");
      await testInfo.attach("workflow-scroll-geometry", {
        body: JSON.stringify({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, ...layout }),
        contentType: "application/json",
      });
      for (const label of ["기획", "콘티", "선화", "채색", "효과"]) {
        const step = workflow.getByRole("button", { name: label, exact: true });
        await step.scrollIntoViewIfNeeded();
        const box = await step.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
        await step.click({ timeout: 10_000 });
        await expect(step).toHaveAttribute("aria-pressed", "true");
      }
      await expect(workflow.getByRole("button", { name: "입체 명암 만들기", exact: true })).toBeVisible();
      await expect(workflow.getByRole("button", { name: "광원·노멀맵 편집", exact: true })).toBeVisible();
      await workflow.getByRole("button", { name: "채색", exact: true }).click();
      await expect(workflow.getByRole("button", { name: "색상 힌트로 채우기", exact: true })).toBeVisible();
      const paletteAction = workflow.getByRole("button", { name: "참조 팔레트로 채색", exact: true });
      await expect(paletteAction).toBeVisible();
      const geometry = await workflow.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, viewport: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1);
      expect(geometry.overflow).toBe(false);
      await page.screenshot({ path: testInfo.outputPath("production-workflow-" + width + ".png") });
      await paletteAction.click();
      const notice = page.getByText(/캔버스에서 그림 레이어를 먼저 골라 주세요/u).filter({ visible: true }).first();
      await expect(notice).toBeVisible();
      await testInfo.attach("empty-document-selection-notice", { body: await notice.innerText(), contentType: "text/plain" });
      // 창의 열림 상태 대신 실제 선택 안내, 문서 기록, 실행 요청의 불변성을 확인한다.
      await expect(historyControl(page, "undo")).toBeDisabled();
      expect(generationRequests).toEqual([]);
      expect(runtimeErrors).toEqual([]);
    });

    test("선택 그림에 참조 배색과 노멀 조명을 적용하고 한 번에 되돌린다", async ({ page }, testInfo) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("crash", () => { errors.push("Chromium page crashed"); console.error("Chromium page crashed"); });
      const generationRequests = observeExecutionRequests(page);
      await openEditor(page, mobile);
      const source = await solidImage(page, "#845529");
      const normal = await solidImage(page, "#8080ff");
      const layers = await openStudioMainMenu(page, "layer");
      const [filePicker] = await Promise.all([
        page.waitForEvent("filechooser"),
        layers.getByRole("menuitem", { name: /^이미지…/u }).click({ timeout: 10_000 }),
      ]);
      await filePicker.setFiles({ name: "lighting-source.png", mimeType: "image/png", buffer: source });
      await expect(historyControl(page, "undo")).toBeEnabled();
      const workflow = await openProductionWorkflow(page);
      await workflow.getByRole("button", { name: "채색", exact: true }).click();
      // 속성 패널을 먼저 열지 않는다. 단계 버튼이 닫힌 패널의 지연 로드와 포커스까지 책임진다.
      await workflow.getByRole("button", { name: "참조 팔레트로 채색", exact: true }).click();
      const palette = page.locator('[data-studio-reference-palette="true"]').filter({ visible: true });
      await expect(palette).toBeVisible({ timeout: 30_000 });
      await palette.getByLabel("참조 이미지 선택", { exact: true }).setInputFiles({ name: "reference.png", mimeType: "image/png", buffer: source });
      const extractedColor = palette.getByRole("button", { name: /#[0-9a-f]{6}.*배정/iu }).first();
      await expect(extractedColor).toBeVisible();
      await extractedColor.click({ timeout: 10_000 });
      await palette.getByRole("button", { name: "채색 지시에 적용", exact: true }).click({ timeout: 10_000 });
      await expect(palette.getByRole("status").filter({ hasText: "부위의 색이 채색 지시에 반영됐어요" })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("reference-palette-" + width + ".png") });
      if (mobile) {
        await page.keyboard.press("Escape");
        await expect(palette).toBeHidden();
      }
      const normalHeading = await openNormalLighting(page);
      const normalInput = page.getByLabel("RGB 노멀맵 불러오기", { exact: true });
      await expect(normalInput).toBeEnabled();
      await normalInput.setInputFiles({ name: "flat-normal.png", mimeType: "image/png", buffer: normal });
      await expect(page.getByRole("button", { name: "노멀맵 해제 · 평면 사용", exact: true })).toBeVisible();
      const preview = page.getByRole("img", { name: "노멀맵 조명 미리보기", exact: true });
      await expect(preview).toBeVisible();
      await expect.poll(() => preview.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      const ambient = page.getByLabel("주변광 세기", { exact: true });
      await expect(ambient).toHaveValue("0.35");
      await ambient.fill("0.8");
      await page.getByRole("button", { name: "조명 설정 실행 취소", exact: true }).click();
      await expect(ambient).toHaveValue("0.35");
      await page.getByRole("button", { name: "조명 설정 다시 실행", exact: true }).click();
      await expect(ambient).toHaveValue("0.8");
      await page.getByRole("button", { name: "원본 보존 합성", exact: true }).click();
      const restored = page.getByText("저장한 조명 설정과 편집 원본을 불러왔어요. 재적용하면 이전 조명 출력을 교체해요.", { exact: true });
      await expect(restored).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("normal-lighting-" + width + ".png") });
      if (mobile) {
        await page.keyboard.press("Escape");
        await expect(normalHeading).toBeHidden();
      }
      await expect(historyControl(page, "undo")).toBeEnabled();
      await historyControl(page, "undo").click({ timeout: 10_000 });
      if (mobile) await openNormalLighting(page);
      await expect(restored).toBeHidden();
      if (mobile) {
        await page.keyboard.press("Escape");
        await expect(normalHeading).toBeHidden();
      }
      await expect(historyControl(page, "redo")).toBeEnabled();
      await historyControl(page, "redo").click({ timeout: 10_000 });
      if (mobile) await openNormalLighting(page);
      await expect(restored).toBeVisible();
      expect(generationRequests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test("읽은 형태를 RGB 노멀로 옮겨 후면광과 림광을 저장한다", async ({ page }, testInfo) => {
      test.setTimeout(240_000);
      const errors: string[] = [], modelRequests: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      const consoleErrors: { text: string; url: string }[] = [], offlineResponses = new Set<string>();
      // 게스트 fixture가 의도한 API 503만 실제 응답 URL로 구분하고, 다른 콘솔 오류는 실패시킨다.
      page.on("response", response => {
        if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) offlineResponses.add(response.url());
      });
      page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
      const activate = async (target: Locator) => { if (mobile) await target.tap(); else await target.click(); };
      page.on("request", request => { if (/\.onnx(?:[?#]|$)/iu.test(new URL(request.url()).pathname)) modelRequests.push(request.url()); });
      const generationRequests = observeExecutionRequests(page);
      await openEditor(page, mobile);
      const source = await solidImage(page, "#845529");
      const layers = await openStudioMainMenu(page, "layer");
      const [picker] = await Promise.all([
        page.waitForEvent("filechooser"),
        layers.getByRole("menuitem", { name: /^이미지…/u }).click(),
      ]);
      await picker.setFiles({ name: "shape-source.png", mimeType: "image/png", buffer: source });
      const workflow = await openProductionWorkflow(page);
      await workflow.getByRole("button", { name: "효과", exact: true }).click();
      await workflow.getByRole("button", { name: "입체 명암 만들기", exact: true }).click();
      await page.getByRole("button", { name: "AI 없이 실루엣 입체로 보기", exact: true }).click();
      const useNormal = page.getByRole("button", { name: "읽은 형태를 노멀맵으로 사용", exact: true });
      await expect(useNormal).toBeEnabled();
      await useNormal.scrollIntoViewIfNeeded();
      const transferBox = await useNormal.boundingBox();
      expect(transferBox?.width).toBeGreaterThanOrEqual(44);
      expect(transferBox?.height).toBeGreaterThanOrEqual(44);
      await activate(useNormal);
      const panel = page.locator('[data-studio-normal-lighting="true"]').filter({ visible: true });
      await expect(panel.getByText("읽은 형태의 RGB 노멀맵을 받았어요. OpenGL · Y 위로 조명을 미리 보고 있어요.", { exact: true })).toBeVisible();
      await expect(panel.getByRole("combobox", { name: "노멀맵 Y 방향", exact: true })).toHaveValue("opengl");
      const preview = panel.getByRole("img", { name: "노멀맵 조명 미리보기", exact: true });
      await expect(preview).toBeVisible();
      await expect.poll(() => preview.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(16);
      const before = await preview.getAttribute("src");
      const elevation = panel.getByLabel("고도 (°)", { exact: true });
      await activate(elevation); await elevation.press("ControlOrMeta+A"); await elevation.pressSequentially("-35");
      await expect(elevation).toHaveValue("-35");
      await activate(panel.getByText("후면광 · 림광", { exact: true }));
      for (const label of ["후면광 켜기", "림광 켜기"]) {
        const checkbox = panel.getByRole("checkbox", { name: label, exact: true });
        await activate(checkbox.locator(".."));
        await expect(checkbox).toBeChecked();
      }
      const rim = panel.getByLabel("림광 세기", { exact: true });
      await rim.fill("0.65");
      await panel.getByRole("button", { name: "조명 설정 실행 취소", exact: true }).click();
      await expect(rim).toHaveValue("0.5");
      await panel.getByRole("button", { name: "조명 설정 다시 실행", exact: true }).click();
      await expect(rim).toHaveValue("0.65");
      await expect.poll(() => preview.getAttribute("src")).not.toBe(before);
      for (const label of ["후면광 켜기", "림광 켜기"]) {
        const box = await panel.getByRole("checkbox", { name: label, exact: true }).locator("..").boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44); expect(box?.height).toBeGreaterThanOrEqual(44);
      }
      const contrast = await new AxeBuilder({ page }).include('[data-studio-normal-lighting="true"]').withRules(["color-contrast"]).analyze();
      expect(contrast.violations).toEqual([]);
      await activate(panel.getByLabel("후면광 세기", { exact: true }));
      await page.screenshot({ path: testInfo.outputPath("normal-shape-backlight-" + width + ".png") });
      await activate(rim);
      await page.screenshot({ path: testInfo.outputPath("normal-shape-controls-" + width + ".png") });
      const visual = await page.evaluate(() => ({
        overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        broken: [...document.querySelectorAll<HTMLImageElement>('[data-studio-normal-lighting="true"] img')].filter(image => image.checkVisibility() && image.naturalWidth === 0).length,
      }));
      expect(visual).toEqual({ overflow: 0, broken: 0 });
      await panel.getByRole("button", { name: "원본 보존 합성", exact: true }).click();
      const restored = page.getByText("저장한 조명 설정과 편집 원본을 불러왔어요. 재적용하면 이전 조명 출력을 교체해요.", { exact: true });
      await expect(restored).toBeVisible();
      if (mobile) await page.keyboard.press("Escape");
      await historyControl(page, "undo").click();
      if (mobile) await openNormalLighting(page);
      await expect(restored).toBeHidden();
      if (mobile) await page.keyboard.press("Escape");
      await historyControl(page, "redo").click();
      if (mobile) await openNormalLighting(page);
      await expect(restored).toBeVisible();
      const options = page.locator('[data-studio-normal-lighting="true"] details').filter({ hasText: "후면광 · 림광" });
      if (await options.getAttribute("open") === null) await options.locator("summary").click();
      await expect(page.getByLabel("후면광 세기", { exact: true })).toHaveValue("0.5");
      await expect(page.getByLabel("림광 세기", { exact: true })).toHaveValue("0.65");
      const unexpectedConsoleErrors = consoleErrors.filter(error => !(offlineResponses.has(error.url) &&
        error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
      await testInfo.attach("normal-lighting-browser-checks", {
        body: JSON.stringify({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, visual, offlineResponses: [...offlineResponses], consoleErrors }),
        contentType: "application/json",
      });
      expect(modelRequests).toEqual([]); expect(generationRequests).toEqual([]); expect(errors).toEqual([]);
      expect(unexpectedConsoleErrors).toEqual([]);
    });
  });
}
