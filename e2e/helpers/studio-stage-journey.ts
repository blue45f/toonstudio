import { randomUUID } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { decodePng } from "image-js";

import { openStudioAllTools } from "../../scripts/lib/studio-bg3d-ui-interactions";
import { openStudioMainMenu } from "../../scripts/lib/studio-shell-interactions";

import { attachBg3dEditorUiDiagnostics, prepareBg3dEditorUiEnvironment } from "./studio-bg3d-editor-ui-environment.mjs";
import { waitForStudioCanvasTools } from "./studio-canvas-entry";

export const PREPARE = 120_000;

/** 실제 안내가 있을 때만 WebGL2를 선택하고, 복구 뒤 표시된 캔버스까지 확인한다. */
export async function waitForStageAssistant(dialog: Locator, activate: (target: Locator) => Promise<void>) {
  const assistant = dialog.getByTestId("studio-bg3d-scene-assistant");
  await expect(assistant).toHaveAttribute("data-assistant-readiness", /^(ready|error)$/u, { timeout: PREPARE });
  if (await assistant.getAttribute("data-assistant-readiness") === "error") {
    const fallback = assistant.getByRole("button", { name: "WebGL2로 계속", exact: true }).filter({ visible: true }).first();
    await expect(fallback).toBeVisible();
    await activate(fallback);
  }
  await expect(assistant).toHaveAttribute("data-assistant-readiness", "ready", { timeout: PREPARE });
  await expect(assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first()).toBeVisible();
  return assistant;
}

/** 빈 무대에서는 배역·검색·공간이 거르기 안에 접혀 있다. 이미 놓은 것이 있으면 처음부터 펼쳐져 단추가 없다. */
export async function openStageFilters(library: Locator, activate: (target: Locator) => Promise<void>) {
  const toggle = library.getByTestId("webtoon-stage-filter-toggle");
  if (await toggle.count() && await toggle.getAttribute("aria-expanded") === "false") await activate(toggle);
  await expect(library.getByRole("searchbox")).toBeVisible();
}

/** 첫 화면에서는 배경·인물·소품 갈래가 이름표 하나로 접혀 있다. */
export async function openStageGoals(assistant: Locator, activate: (target: Locator) => Promise<void>) {
  const toggle = assistant.locator("[data-scene-goal-toggle]");
  if (await toggle.count() && await toggle.getAttribute("aria-expanded") === "false") await activate(toggle);
  await expect(assistant.locator("[data-scene-goal]").first()).toBeVisible();
}

/** 삽입 오류가 나면 닫히지 않는 창을 기다리는 대신 실제 편집기 안내를 보고한다. */
export async function waitForStageInsertion(dialog: Locator, assistant: Locator, info: TestInfo) {
  const started = Date.now();
  let failure = "";
  try {
    await expect.poll(async () => {
      if (!await dialog.isVisible()) return true;
      failure = await assistant.locator(".scene-assistant__notice[role=alert]:visible")
        .evaluateAll(items => items.map(item => item.textContent?.trim()).filter(Boolean).join(" · "));
      return Boolean(failure);
    }, { timeout: PREPARE, message: "3D 장면을 원고에 적용하고 있습니다." }).toBe(true);
    expect(failure, "장면 도우미의 원고 적용 오류").toBe("");
    await expect(dialog).toBeHidden();
  } catch (error) {
    await dialog.page().screenshot({ path: info.outputPath("insert-failure.png") });
    throw error;
  } finally {
    await info.attach("insertion-duration", { body: String(Date.now() - started), contentType: "text/plain" });
  }
}

export async function placeActorByLighthouse(page: Page, mobile: boolean, journey: ReturnType<typeof createStudioStageJourney>) {
  const { prepare, openTool, activate } = journey;
  const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
  await prepare(page, "/studio/draft/saved-frames-" + randomUUID() + "?workspace=draw");
  await openTool(page, "vrm3d");
  const place = page.locator('[data-character-stage-placement="' + (mobile ? "dock" : "header") + '"]');
  await expect(place).toBeEnabled({ timeout: PREPARE });
  await activate(place);
  const assistant = await waitForStageAssistant(dialog, activate);
  await activate(assistant.getByRole("button", { name: "장소 찾기", exact: true }));
  await assistant.getByRole("searchbox", { name: "배경 모델 검색" }).fill("붉은 등대");
  const fit = assistant.getByRole("button", { name: /붉은 등대와 방파제.*인물에 맞춰 배치/u });
  await expect(fit).toBeEnabled({ timeout: PREPARE });
  await activate(fit);
  await expect(assistant).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });
  return { dialog, assistant };
}

export function createStudioStageJourney(baseURL: string | undefined, mobile: boolean) {
  const activate = (control: Locator) => mobile ? control.tap() : control.click();
  if (!baseURL) throw new Error("로컬 원고 주소가 없습니다.");
  const origin = new URL(baseURL).origin;
  expect(["127.0.0.1", "localhost"]).toContain(new URL(origin).hostname);
  const diagnostics: ReturnType<typeof attachBg3dEditorUiDiagnostics>[] = [];
  const prepare = async (current: Page, url: string) => {
    const record = attachBg3dEditorUiDiagnostics(current);
    diagnostics.push(record);
    await prepareBg3dEditorUiEnvironment(current, origin, record, { localDraftOnly: true });
    await current.goto(url, { waitUntil: "domcontentloaded" });
    const ready = current.locator('[data-studio-canvas-input-state="ready"]').filter({ visible: true }).first();
    await waitForStudioCanvasTools(current, ready, PREPARE);
  };
  const openTool = async (current: Page, tool: "vrm3d" | "bg3d") => {
    const tools = await openStudioAllTools(current);
    await activate(tools.locator('[data-studio-catalog-tool-id="' + tool + '"]'));
  };
  const saveDraft = async (page: Page) => {
    if (mobile) {
      await activate(page.locator('[data-studio-mobile-document-trigger="true"]:visible'));
      await activate(page.locator('[data-studio-document-sheet="true"] [data-studio-document-popover-item="save-now"]'));
    } else {
      const file = await openStudioMainMenu(page, "file");
      await activate(file.locator('[data-studio-menu-item-id="save-draft"]'));
    }
    await page.locator('[data-studio-save-dot-state="saved"]').first().waitFor({ state: "attached", timeout: 60_000 });
  };
  const assertClean = () => {
    for (const record of diagnostics) {
      expect(record.mockedApi).toContainEqual({ method: "GET", path: "/api/health/capabilities", status: 200 });
    }
    expect(diagnostics.flatMap(d => d.pageErrors)).toEqual([]);
    expect(diagnostics.flatMap(d => d.consoleErrors)).toEqual([]);
    expect(diagnostics.flatMap(d => d.httpErrors)).toEqual([]);
    expect(diagnostics.flatMap(d => d.failedRequests)).toEqual([]);
  };
  return { prepare, diagnostics, openTool, saveDraft, activate, assertClean };
}

/** 그라데이션 등으로 axe가 판정하지 못한 글자는 글리프를 뺀 실제 배경에서 대비를 확인한다. */
export async function measureStudioTextContrast(page: Page, selector: string, targets: string[]) {
  if (!targets.length) return [];
  // WebGL 합성 중에는 스타일을 바꾸기 전 프레임이 캡처될 수 있다. 글리프를 숨긴 채 한 프레임을 그린 뒤 읽는다.
  const mask = await page.addStyleTag({
    // SVG 글자는 HTML 글자색을 가려도 fill로 계속 그려진다. 배경 도형과 글자 위치는 그대로 둔다.
    content: `
      ${selector} * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; transition: none !important; }
      ${selector} svg :is(text, tspan, textPath) { fill-opacity: 0 !important; stroke-opacity: 0 !important; }
    `,
  });
  let backdrop: Buffer;
  try {
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    backdrop = await page.screenshot({ scale: "css" });
  } finally {
    await mask.evaluate(style => { style.parentNode?.removeChild(style); });
    await mask.dispose();
  }
  return page.evaluate(async ({ targets, png, selector }) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: "image/png" }));
    const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("배경을 읽을 수 없습니다.");
    ctx.drawImage(image, 0, 0);
    image.close();
    const ink = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    if (!ink) throw new Error("글자 색을 읽을 수 없습니다.");
    const relative = (channel: number) => channel <= 10.31475 ? channel / 3294.6 : ((channel / 255 + 0.055) / 1.055) ** 2.4;
    const luminance = (r: number, g: number, b: number) => 0.2126 * relative(r) + 0.7152 * relative(g) + 0.0722 * relative(b);
    const results: { text: string; ratio: number }[] = [];
    const root = document.querySelector(selector);
    for (const target of new Set(targets)) {
      for (const element of document.querySelectorAll(target)) {
        if (!root?.contains(element) || element.closest(":disabled, [aria-disabled=true], [aria-hidden=true]")) continue;
        const style = getComputedStyle(element);
        const range = document.createRange();
        for (const child of element.childNodes) {
          const text = child.textContent?.trim();
          if (child.nodeType !== Node.TEXT_NODE || !text) continue;
          range.selectNodeContents(child);
          ink.clearRect(0, 0, 1, 1);
          const svg = element instanceof SVGTextContentElement;
          const color = svg ? style.fill : style.webkitTextFillColor || style.color;
          if (!CSS.supports("color", color)) throw new Error("글자색을 확인할 수 없습니다. " + color);
          ink.fillStyle = color;
          ink.fillRect(0, 0, 1, 1);
          const fg = ink.getImageData(0, 0, 1, 1).data;
          let alpha = fg[3] / 255 * (svg ? Number(style.fillOpacity) : 1);
          for (let node: Element | null = element; node; node = node.parentElement) alpha *= Number(getComputedStyle(node).opacity);
          if (!alpha) continue;
          const samples: number[] = [];
          for (const rect of range.getClientRects()) {
            for (const f of [0.18, 0.5, 0.82]) {
              const x = Math.floor(rect.left + rect.width * f);
              const y = Math.floor(rect.top + rect.height / 2);
              if (!element.contains(document.elementFromPoint(x, y))) continue;
              const bg = ctx.getImageData(x, y, 1, 1).data;
              const blend = (i: number) => fg[i] * alpha + bg[i] * (1 - alpha);
              const a = luminance(blend(0), blend(1), blend(2));
              const b = luminance(bg[0], bg[1], bg[2]);
              samples.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
            }
          }
          if (samples.length) results.push({ text: text.slice(0, 52), ratio: Math.floor(Math.min(...samples) * 100) / 100 });
        }
      }
    }
    return results;
  }, { targets, png: backdrop.toString("base64"), selector });
}

/** 도구가 안쪽에서 스크롤되는 동안 단계 제목과 작업 버튼이 밀리지 않아야 한다. */
export async function checkStagePanelEdges(assistant: Locator) {
  const panel = assistant.locator(".scene-assistant__panel");
  await expect.poll(() => panel.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const head = el.querySelector(".scene-assistant__panel-head")?.getBoundingClientRect();
    const foot = el.querySelector(".scene-assistant__footer")?.getBoundingClientRect();
    return !!head && !!foot && head.top >= bounds.top && Math.abs(foot.bottom - bounds.bottom) < 2;
  })).toBe(true);
}

/** 실제 표시된 패널에서 클릭 영역과 가독성을 검사한다. 이동 중인 스크롤 바깥은 다음 조작에서 검사한다. */
export async function checkStageAssistantLayout(page: Page, info: TestInfo, step: string, area: "scene" | "character" = "scene") {
  const selector = area === "character" ? '[data-character-shaper="true"]' : '[data-testid="studio-bg3d-scene-assistant"]';
  await checkStudioToolLayout(page, info, step, selector);
}

/** 선택한 도구 안에서 화면에 드러난 조작 영역과 글자만 측정한다. */
export async function checkStudioToolLayout(page: Page, info: TestInfo, step: string, selector: string) {
  const layout = await page.locator(selector).evaluate(async root => {
    await document.fonts.ready;
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height || !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      const center = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return center !== null && element.contains(center);
    };
    // 배역 목록이 로딩 카드에서 실제 버튼으로 바뀌면 이전 이미지의 decode가 취소된다.
    // 화면에 남아 있는 요소와 주소가 일치할 때만 그 결과로 레이아웃을 판정한다.
    const shownImages = () => Array.from(root.querySelectorAll("img")).filter(visible);
    let images = shownImages();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const inputs = images.map(img => img.currentSrc || img.src);
      await Promise.allSettled(images.map(img => img.decode()));
      const current = shownImages();
      const stable = current.length === images.length && current.every((img, i) =>
        img === images[i] && (img.currentSrc || img.src) === inputs[i]);
      images = current;
      if (stable && images.every(img => img.complete)) break;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    const sizes = Array.from(root.querySelectorAll<HTMLElement>("button, select, a[href], summary, [role=button]"))
      .filter(visible).map(item => {
        const box = item.getBoundingClientRect();
        return [item.getAttribute("aria-label") || item.textContent?.trim().slice(0, 52), box.width, box.height] as const;
      });
    return {
      overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      broken: images.filter(img => !img.complete || !img.naturalWidth || !img.naturalHeight).map(img => img.getAttribute("src")),
      small: sizes.filter(([, w, h]) => w < 44 || h < 44),
      buttons: sizes.length,
      images: images.length,
    };
  });
  const axe = await new AxeBuilder({ page }).include(selector).withRules(["color-contrast"]).analyze();
  const contrast = axe.violations.flatMap(issue => issue.nodes.map(node => ({ target: node.target, details: node.failureSummary })));
  const review = axe.incomplete.flatMap(issue => issue.nodes.map(node => node.target));
  const measured = await measureStudioTextContrast(page, selector, review.flat().filter((item): item is string => typeof item === "string"));
  await info.attach("layout-" + step, {
    contentType: "application/json", body: JSON.stringify({ ...layout, contrast, review, measured }),
  });
  expect.soft(layout.overflow, step).toBe(0);
  expect.soft(layout.broken, step).toEqual([]);
  expect.soft(layout.buttons, step).toBeGreaterThan(0);
  expect.soft(layout.small, step).toEqual([]);
  expect.soft(contrast, step).toEqual([]);
  expect.soft(measured.filter(item => item.ratio < 4.5), step).toEqual([]);
}

export function stageFrame(bytes: Buffer) {
  // 실제 브라우저 스크린샷을 한 번만 풀어 전체와 중앙을 같은 시점에 비교한다.
  const image = decodePng(bytes);
  function sample(center: boolean) {
    const x = center ? image.width / 4 : 0;
    const y = center ? image.height / 8 : 0;
    const dx = (image.width - 2 * x) / 48;
    const dy = (image.height - 2 * y) / 32;
    // 출력 픽셀의 가운데를 원본 좌표로 옮겨 두 영역 모두 같은 방식으로 보간한다.
    const scaled = image.transform([
      [dx, 0, x + (dx - 1) / 2],
      [0, dy, y + (dy - 1) / 2],
    ], { width: 48, height: 32, inverse: true, borderType: "replicate", interpolationType: "bilinear" });
    return Array.from(scaled.convertColor("RGBA").getRawImage().data);
  }
  return { full: sample(false), center: sample(true) };
}

/** 화면에서 모델을 바꿀 때 잠시 나타나는 단색 프레임은 기준으로 삼지 않는다. */
export async function settledStageFrame(canvas: Locator, options: {
  previous?: number[];
  timeout?: number;
  matchesCenter?: (center: number[]) => boolean;
} = {}) {
  const { previous, timeout = 30_000, matchesCenter } = options;
  let current: ReturnType<typeof stageFrame> = { full: [], center: [] };
  await expect.poll(async () => {
    const frame = stageFrame(await canvas.screenshot());
    const colors = new Set(new Uint32Array(Uint8Array.from(frame.full).buffer));
    const ready = colors.size > 80 && (!previous || changedArea(previous, frame.full) > 0.12)
      && current.full.length === frame.full.length && changedArea(current.full, frame.full) < 0.035
      && (!matchesCenter || (matchesCenter(current.center) && matchesCenter(frame.center)));
    current = frame;
    return ready;
  }, { timeout, message: "3D 장면이 안정적으로 그려지기를 기다립니다." }).toBe(true);
  return current;
}

/** WebGL 캔버스가 같은 위치에서 다른 화면을 실제로 그렸는지 검사한다. */
export async function frameSample(canvas: Locator, region: "full" | "center" = "full") {
  return stageFrame(await canvas.screenshot())[region];
}

export async function renderedStageSample(canvas: Locator, previous?: number[], timeout = 30_000) {
  return (await settledStageFrame(canvas, { previous, timeout })).full;
}

export function changedArea(previous: number[], next: number[]) {
  let changed = 0;
  for (let i = 0; i < previous.length; i += 4) {
    const delta = Math.abs(previous[i] - next[i]) + Math.abs(previous[i + 1] - next[i + 1])
      + Math.abs(previous[i + 2] - next[i + 2]);
    if (delta > 45) changed++;
  }
  return 4 * changed / previous.length;
}
