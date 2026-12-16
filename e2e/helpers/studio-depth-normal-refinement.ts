import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, type Route, type TestInfo } from "@playwright/test";

import { openStudioMainMenu } from "../../scripts/lib/studio-shell-interactions";

import { drawingRecord } from "./studio-ai-drawing-layer-fixture";
import {
  activateDrawingControl, closeDrawingInspector, drawingBackup, drawingImageSrc,
  type DrawingBackup,
} from "./studio-ai-drawing-layer-ui";
import { historyDepth } from "./studio-auto-color-workflow";
import { installGuestOfflineEnvironment } from "./studio-editor-a11y";
import { expectNoShadingHorizontalOverflow, verifyShadingContrast } from "./studio-shading-accessibility";
import { expandShadingMobileInspector } from "./studio-shading-region";

export const NORMAL_REFINEMENT_SIZE = { width: 96, height: 80 } as const;
export const NORMAL_RECEIVED = "읽은 형태의 RGB 노멀맵을 받았어요. OpenGL · Y 위로 조명을 미리 보고 있어요.";
export const NORMAL_RESTORED = "저장한 조명 설정과 편집 원본을 불러왔어요. 재적용하면 이전 조명 출력을 교체해요.";
// Match the actual lazy converter module, not the eagerly imported -i18n chunk.
const normalModule = /\/studio-depth-normal-map(?:\.ts|-[A-Za-z0-9_-]{8}\.js)(?:[?#]|$)/u;
const execution = /\/(?:ai|studio-ai)(?:\/|$)|\/images\/|\/chat\/completions|\/responses|generate|colorize|train|relight/iu;

/** 기존 게스트 오프라인 fixture만 사용한다. 정상 JS 응답의 내용은 바꾸지 않고 최초 도착만 늦춘다. */
export async function installNormalRefinementEnvironment(page: Page) {
  await installGuestOfflineEnvironment(page, { dismissStartDock: true });
  await page.addLocatorHandler(page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }), async () => {
    await page.getByRole("button", { name: "나중에 설정", exact: true }).click({ timeout: 10_000 });
  });
  const pageErrors: string[] = [], routeErrors: string[] = [], aiRequests: string[] = [], modelRequests: string[] = [];
  const consoleErrors: { text: string; url: string }[] = [], failedRequests: { url: string; error: string | null }[] = [];
  const expectedOstCancellations: typeof failedRequests = [];
  const offlineResponses = new Set<string>(), heldUrls: string[] = [];
  let release: () => void = () => undefined;
  let holding = false, settled = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => { if (message.type() === "error") consoleErrors.push({ text: message.text(), url: message.location().url }); });
  page.on("requestfailed", request => {
    const failure = { url: request.url(), error: request.failure()?.errorText ?? null };
    const resource = new URL(failure.url);
    // The app intentionally aborts this unrelated fetch when its music player effect
    // cleans up (including React StrictMode in Vite). Retain it in the audit evidence.
    if (failure.error === "net::ERR_ABORTED" && request.method() === "GET" && request.resourceType() === "fetch"
      && resource.pathname === "/audio/playlist.json" && resource.origin === new URL(page.url()).origin) {
      expectedOstCancellations.push(failure);
    } else {
      failedRequests.push(failure);
    }
  });
  page.on("response", response => {
    if (response.status() === 503 && new URL(response.url()).pathname.startsWith("/api/")) offlineResponses.add(response.url());
  });
  page.on("request", request => {
    const pathname = new URL(request.url()).pathname;
    if (/\.onnx(?:[?#]|$)/iu.test(pathname)) modelRequests.push(request.url());
    if (request.method() === "POST" && execution.test(pathname)) aiRequests.push(request.url());
  });
  // 실수로 AI 버튼을 누르더라도 유료 실행이나 모델 다운로드를 보내지 않는다.
  await page.route("**/*", async route => {
    const request = route.request(), pathname = new URL(request.url()).pathname;
    if (/\.onnx(?:[?#]|$)/iu.test(pathname)
      || request.method() === "POST" && execution.test(pathname) && !pathname.startsWith("/api/")) {
      await route.abort();
    } else await route.fallback();
  });
  const holdModule = async (route: Route) => {
    if (!holding || heldUrls.length > 0) { await route.fallback(); return; }
    heldUrls.push(route.request().url());
    try {
      const response = await route.fetch();
      if (!response.ok()) throw new Error("실제 노멀 변환 모듈을 읽지 못했습니다: " + response.status());
      await gate;
      await route.fulfill({ response });
    } catch (cause) {
      routeErrors.push(String(cause));
      await route.abort().catch(error => { routeErrors.push(String(error)); });
    } finally { settled = true; }
  };
  await page.route(url => normalModule.test(url.pathname), holdModule);
  return {
    heldUrls,
    holdNextModule() { holding = true; },
    async waitHeld() { await expect.poll(() => heldUrls.length, { timeout: 30_000 }).toBe(1); },
    release() { holding = false; release(); },
    async waitSettled() { await expect.poll(() => settled, { timeout: 30_000 }).toBe(true); },
    async audit(info: TestInfo) {
      holding = false; release();
      const unexpectedConsole = consoleErrors.filter(error => !(offlineResponses.has(error.url)
        && error.text === "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"));
      await info.attach("normal-refinement-network", { body: JSON.stringify({
        pageErrors, routeErrors, aiRequests, modelRequests, failedRequests, consoleErrors, unexpectedConsole,
        offlineResponses: [...offlineResponses], expectedOstCancellations, heldUrls, settled,
      }), contentType: "application/json" });
      expect(pageErrors).toEqual([]); expect(routeErrors).toEqual([]);
      expect(aiRequests).toEqual([]); expect(modelRequests).toEqual([]);
      expect(failedRequests).toEqual([]); expect(unexpectedConsole).toEqual([]);
    },
  };
}

/** 자체 제작 입력 PNG만 만든다. 원고·저장소·React 상태에는 접근하지 않는다. */
export async function createNormalRefinementSource(page: Page): Promise<string> {
  return page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("입력 PNG 표면이 없습니다.");
    const image = context.createImageData(width, height);
    // 왼쪽·아래에 닿는 비대칭 실루엣: 전역 기울기와 작은 굴곡을 함께 가진다.
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const inside = x < 2 || y >= 68 && x < 14 || y >= 7 && y < 11 && x < 8;
      if (!inside) continue;
      const offset = (y * width + x) * 4;
      image.data[offset] = 128 + (x % 5) * 8;
      image.data[offset + 1] = 72 + (y % 7) * 5;
      image.data[offset + 2] = 38; image.data[offset + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL("image/png");
  }, NORMAL_REFINEMENT_SIZE);
}

async function openEffectWorkflow(page: Page): Promise<Locator> {
  const workflow = page.locator('[data-studio-production-workflow="true"]').filter({ visible: true });
  if (!await workflow.isVisible()) {
    const menu = await openStudioMainMenu(page, "ai");
    await activateDrawingControl(menu.locator('[data-studio-menu-item-id="ai-assist"]'));
  }
  await expect(workflow).toBeVisible({ timeout: 30_000 });
  await activateDrawingControl(workflow.getByRole("button", { name: "효과", exact: true }));
  return workflow;
}
export async function openNormalRefinement(page: Page): Promise<Locator> {
  const workflow = await openEffectWorkflow(page);
  await activateDrawingControl(workflow.getByRole("button", { name: "입체 명암 만들기", exact: true }));
  const panel = page.getByTestId("studio-shading-assist-wired-panel").filter({ visible: true });
  await expect(panel).toBeVisible({ timeout: 30_000 });
  const withoutAi = panel.getByRole("button", { name: "AI 없이 실루엣 입체로 보기", exact: true });
  await activateDrawingControl(withoutAi);
  await expect(withoutAi).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("button", { name: "읽은 형태를 노멀맵으로 사용", exact: true })).toBeEnabled({ timeout: 30_000 });
  return panel;
}
export async function openRefinementLighting(page: Page): Promise<Locator> {
  const workflow = await openEffectWorkflow(page);
  await activateDrawingControl(workflow.getByRole("button", { name: "광원·노멀맵 편집", exact: true }));
  const panel = page.locator('[data-studio-normal-lighting="true"]').filter({ visible: true });
  await expect(panel).toBeVisible({ timeout: 30_000 }); return panel;
}
export async function setNormalRefinement(panel: Locator, calibration: boolean, detail: boolean): Promise<void> {
  for (const [name, checked] of [["노멀 정면 보정", calibration], ["노멀 디테일 강조", detail]] as const) {
    const input = panel.getByRole("checkbox", { name, exact: true });
    await expect(input).toBeEnabled({ timeout: 10_000 });
    if (await input.isChecked() !== checked) await activateDrawingControl(input.locator("xpath=parent::label"));
    await expect(input).toBeChecked({ checked });
  }
}
export async function closeNormalRefinementSurface(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1440) >= 768) return;
  const lighting = page.locator('[data-studio-normal-lighting="true"]').filter({ visible: true });
  const shape = page.getByTestId("studio-shading-assist-wired-panel").filter({ visible: true });
  if (await lighting.count() || await shape.count()) {
    await page.keyboard.press("Escape");
    await expect(lighting).toHaveCount(0); await expect(shape).toHaveCount(0);
  }
  await closeDrawingInspector(page);
}
export async function normalRefinementBackup(page: Page, info: TestInfo, name: string): Promise<DrawingBackup> {
  await closeNormalRefinementSurface(page);
  return drawingBackup(page, info, name);
}

export async function auditNormalRefinementControls(page: Page, panel: Locator, info: TestInfo): Promise<void> {
  await expandShadingMobileInspector(page);
  const group = panel.getByRole("group", { name: "노멀 생성 옵션", exact: true });
  await group.scrollIntoViewIfNeeded();
  await expect(group).toBeInViewport({ ratio: 1 });
  for (const name of ["노멀 정면 보정", "노멀 디테일 강조"]) {
    const label = group.getByRole("checkbox", { name, exact: true }).locator("xpath=parent::label");
    const bounds = await label.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44); expect(bounds?.height).toBeGreaterThanOrEqual(44);
  }
  expect(await group.evaluate(element => getComputedStyle(element).wordBreak)).toBe("keep-all");
  await expectNoShadingHorizontalOverflow(page);
  const contrast = await new AxeBuilder({ page }).include('[data-testid="studio-shading-assist-wired-panel"] fieldset')
    .withRules(["color-contrast"]).analyze();
  expect(contrast.violations).toEqual([]);
  const measured = await verifyShadingContrast(page, contrast.incomplete);
  await info.attach("normal-refinement-contrast", { body: JSON.stringify({
    violations: contrast.violations, incomplete: contrast.incomplete, measured,
  }), contentType: "application/json" });
  await page.screenshot({ path: info.outputPath("normal-refinement-options.png") });
}

export async function transferNormalRefinement(page: Page, panel: Locator): Promise<{ panel: Locator; preview: string }> {
  await activateDrawingControl(panel.getByRole("button", { name: "읽은 형태를 노멀맵으로 사용", exact: true }));
  const lighting = page.locator('[data-studio-normal-lighting="true"]').filter({ visible: true });
  await expect(lighting.getByText(NORMAL_RECEIVED, { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(lighting.getByRole("combobox", { name: "노멀맵 Y 방향", exact: true })).toHaveValue("opengl");
  await expect(lighting.getByText("조명 미리보기 계산 중…", { exact: true })).toHaveCount(0, { timeout: 30_000 });
  const image = lighting.getByRole("img", { name: "노멀맵 조명 미리보기", exact: true });
  const preview = await drawingImageSrc(image);
  await expect.poll(() => image.evaluate(element => element instanceof HTMLImageElement
    ? { width: element.naturalWidth, height: element.naturalHeight } : null)).toEqual(NORMAL_REFINEMENT_SIZE);
  await expectNoShadingHorizontalOverflow(page);
  expect(await lighting.locator("img").evaluateAll(images => images.filter(image =>
    image instanceof HTMLImageElement && image.checkVisibility() && image.naturalWidth === 0).length)).toBe(0);
  return { panel: lighting, preview };
}

/** 실제 지연 모듈의 응답·실행 뒤 여러 프레임 동안 미삽입을 관찰하고 정본 백업으로 다시 확인한다. */
export async function assertCancelledNormalRefinement(page: Page, depth: number): Promise<void> {
  for (let index = 0; index < 12; index += 1) {
    await expect(page.getByText(NORMAL_RECEIVED, { exact: true })).toHaveCount(0);
    await expect(page.getByText("노멀맵 · 다중 광원에서 조명을 확인하고 적용해 주세요.", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "노멀맵 해제 · 평면 사용", exact: true })).toHaveCount(0);
    expect(await historyDepth(page)).toBe(depth);
    // 입력 크기 96×80의 비동기 변환보다 긴 관찰 창(3프레임×12회). 엔진·시계·상태를 바꾸지 않는다.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
        ),
    );
  }
}

export function normalRefinementOutput(backup: DrawingBackup, targetId: string, originalSrc: string) {
  const target = backup.elements.find(element => element.id === targetId);
  if (!target || target.type !== "image" || typeof target.src !== "string") throw new Error("합성 대상 PNG가 없습니다.");
  const document = drawingRecord(target.normalLighting);
  expect(document.kind).toBe("studio-normal-lighting"); expect(document.output).toBe("bake");
  expect(document.outputLayerIds).toEqual([]);
  expect(drawingRecord(document.settings).convention).toBe("opengl");
  const source = backup.elements.find(element => element.id === document.sourceLayerId);
  const normal = backup.elements.find(element => element.id === document.normalLayerId);
  if (!source || !normal || typeof source.src !== "string" || typeof normal.src !== "string") throw new Error("저장된 원본·노멀 참조가 없습니다.");
  for (const [element, role] of [[source, "source"], [normal, "normal"]] as const) {
    expect(element.type).toBe("image"); expect(element.hidden).toBe(true); expect(element.locked).toBe(true);
    expect(element.normalLightingAttachment).toEqual({ ownerId: targetId, role });
    expect([element.x, element.y, element.width, element.height, element.rotation ?? 0])
      .toEqual([target.x, target.y, target.width, target.height, target.rotation ?? 0]);
  }
  expect(source.src).toBe(originalSrc);
  expect(normal.src.startsWith("data:image/png;base64,")).toBe(true);
  expect(backup.elements.filter(element => element.normalLightingAttachment
    && drawingRecord(element.normalLightingAttachment).role === "normal")).toHaveLength(1);
  return { normalSrc: normal.src, bakedSrc: target.src, document };
}

export async function attachNormalPng(info: TestInfo, name: string, src: string): Promise<void> {
  if (!src.startsWith("data:image/png;base64,")) throw new Error("내려받은 결과가 실제 PNG가 아닙니다.");
  const bytes = Buffer.from(src.slice("data:image/png;base64,".length), "base64");
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await info.attach(name, { body: bytes, contentType: "image/png" });
}

/** 입력·다운로드 PNG만 읽는 독립 관찰자. 소스 알파 밖 변경과 실제 RGB 법선 차이를 센다. */
export async function compareNormalPng(page: Page, source: string, baseline: string, result: string) {
  return page.evaluate(async ({ source, baseline, result }) => {
    const decode = async (src: string) => {
      const image = new Image(); image.src = src; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true }); if (!context) throw new Error("PNG 읽기 표면이 없습니다.");
      context.drawImage(image, 0, 0);
      return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
    };
    const [input, previous, next] = await Promise.all([decode(source), decode(baseline), decode(result)]);
    if (input.width !== previous.width || input.height !== previous.height
      || input.width !== next.width || input.height !== next.height) throw new Error("원본과 노멀 PNG 크기가 다릅니다.");
    let changedInside = 0, changedOutside = 0, alphaErrors = 0, inside = 0;
    const priorMean = [0, 0, 0], nextMean = [0, 0, 0];
    const addNormal = (pixels: Uint8ClampedArray, offset: number, mean: number[]) => {
      const x = (pixels[offset] ?? 0) / 127.5 - 1, y = (pixels[offset + 1] ?? 0) / 127.5 - 1, z = (pixels[offset + 2] ?? 0) / 127.5 - 1;
      const length = Math.hypot(x, y, z);
      if (length < 0.1 || !Number.isFinite(length)) throw new Error("실제 RGB 노멀에 유효한 방향이 없습니다.");
      mean[0] = (mean[0] ?? 0) + x / length; mean[1] = (mean[1] ?? 0) + y / length; mean[2] = (mean[2] ?? 0) + z / length;
    };
    for (let offset = 0; offset < input.data.length; offset += 4) {
      const changed = [0, 1, 2, 3].some(channel => previous.data[offset + channel] !== next.data[offset + channel]);
      if ((input.data[offset + 3] ?? 0) > 0) {
        inside += 1; if (changed) changedInside += 1;
        addNormal(previous.data, offset, priorMean); addNormal(next.data, offset, nextMean);
      } else if (changed) changedOutside += 1;
      if (previous.data[offset + 3] !== 255 || next.data[offset + 3] !== 255) alphaErrors += 1;
    }
    const tilt = (mean: number[]) => Math.atan2(Math.hypot(mean[0] ?? 0, mean[1] ?? 0), mean[2] ?? 0);
    const sha = async (pixels: Uint8ClampedArray) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(pixels).buffer))]
      .map(value => value.toString(16).padStart(2, "0")).join("");
    return { width: input.width, height: input.height, inside, changedInside, changedOutside, alphaErrors,
      baselineTilt: tilt(priorMean), resultTilt: tilt(nextMean),
      baselineSha: await sha(previous.data), resultSha: await sha(next.data) };
  }, { source, baseline, result });
}
