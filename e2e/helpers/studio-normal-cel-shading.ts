/// <reference types="node" />
import { readFile } from "node:fs/promises";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";

import { openStudioLayerNavigator, openStudioMainMenu } from "../../scripts/lib/studio-shell-interactions";

import { expectReadableControl } from "./expect-readable-control";
import { drawingRecord } from "./studio-ai-drawing-layer-fixture";
import { activateDrawingControl, closeDrawingInspector, drawingImageSrc, selectDrawingImage, type DrawingBackup } from "./studio-ai-drawing-layer-ui";
import { historyDepth } from "./studio-auto-color-workflow";
import { normalRefinementOutput, NORMAL_RESTORED, openRefinementLighting } from "./studio-depth-normal-refinement";
import { waitForStudioPageRestored } from "./studio-editor-restore-readiness";

export const CEL_IMAGE_SIZE = { width: 96, height: 80 } as const;

/** 자체 제작 PNG 두 장만 준비한다. 앱 문서·React·저장소 상태를 주입하지 않는다. */
export async function createCelImages(page: Page): Promise<{ source: string; normal: string }> {
  return page.evaluate(({ width, height }) => {
    const source = document.createElement("canvas"), normal = document.createElement("canvas");
    source.width = normal.width = width; source.height = normal.height = height;
    const colorContext = source.getContext("2d"), normalContext = normal.getContext("2d");
    if (!colorContext || !normalContext) throw new Error("검증 PNG를 만들 표면이 없습니다.");
    const colors = colorContext.createImageData(width, height), vectors = normalContext.createImageData(width, height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const inside = x >= 4 && x < width - 4 && y >= 4 && y < height - 4;
      if (inside) {
        colors.data[offset] = 132; colors.data[offset + 1] = 144; colors.data[offset + 2] = 156; colors.data[offset + 3] = 255;
      }
      const nx = 0.85 * (2 * x / (width - 1) - 1), ny = 0.28 * Math.sin(y / (height - 1) * Math.PI * 2);
      const nz = Math.sqrt(1 - nx * nx - ny * ny);
      vectors.data[offset] = Math.round((nx + 1) * 127.5);
      vectors.data[offset + 1] = Math.round((ny + 1) * 127.5);
      vectors.data[offset + 2] = Math.round((nz + 1) * 127.5); vectors.data[offset + 3] = 255;
    }
    colorContext.putImageData(colors, 0, 0); normalContext.putImageData(vectors, 0, 0);
    return { source: source.toDataURL("image/png"), normal: normal.toDataURL("image/png") };
  }, CEL_IMAGE_SIZE);
}

export async function waitCelPreview(panel: Locator, options: { differentFrom?: string; equalTo?: string } = {}): Promise<string> {
  const image = panel.getByRole("img", { name: "노멀맵 조명 미리보기", exact: true });
  await expect(image).toBeVisible({ timeout: 30_000 });
  if (options.differentFrom !== undefined) {
    await expect.poll(() => image.getAttribute("src"), { timeout: 30_000 }).not.toBe(options.differentFrom);
  }
  if (options.equalTo !== undefined) await expect(image).toHaveAttribute("src", options.equalTo, { timeout: 30_000 });
  await expect(panel.getByText("조명 미리보기 계산 중…", { exact: true })).toHaveCount(0, { timeout: 30_000 });
  await expect(panel.getByRole("alert")).toHaveCount(0);
  const source = await drawingImageSrc(image);
  await expect.poll(() => image.evaluate(element => element instanceof HTMLImageElement
    ? { width: element.naturalWidth, height: element.naturalHeight } : null)).toEqual(CEL_IMAGE_SIZE);
  return source;
}

export async function prepareCelLighting(page: Page, id: string, normal: string): Promise<{ panel: Locator; preview: string }> {
  await selectDrawingImage(page, id);
  const panel = await openRefinementLighting(page);
  const beforeMap = await waitCelPreview(panel);
  const input = panel.getByLabel("RGB 노멀맵 불러오기", { exact: true });
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.setInputFiles({ name: "independent-cel-normal.png", mimeType: "image/png", buffer: Buffer.from(normal.slice("data:image/png;base64,".length), "base64") });
  await expect(panel.getByRole("button", { name: "노멀맵 해제 · 평면 사용", exact: true })).toBeVisible({ timeout: 30_000 });
  return { panel, preview: await waitCelPreview(panel, { differentFrom: beforeMap }) };
}

export async function setCelEnabled(panel: Locator, enabled: boolean): Promise<void> {
  const checkbox = panel.getByRole("checkbox", { name: "셀 명암 사용", exact: true });
  await expect(checkbox).toBeEnabled({ timeout: 30_000 });
  if (await checkbox.isChecked() !== enabled) await activateDrawingControl(checkbox.locator("xpath=parent::label"));
  await expect(checkbox).toBeChecked({ checked: enabled });
}

export async function openCelAdjustments(panel: Locator): Promise<Locator> {
  const controls = panel.locator('[data-studio-normal-cel-controls="true"]');
  const details = controls.locator("details");
  if (await details.getAttribute("open") === null) await activateDrawingControl(details.locator(":scope > summary"));
  await expect(controls.getByRole("slider", { name: "명암 곡선", exact: true })).toBeVisible();
  return controls;
}

export async function applyCelLighting(page: Page, panel: Locator, depth: number): Promise<void> {
  await activateDrawingControl(panel.getByRole("button", { name: "원본 보존 합성", exact: true }));
  await expect.poll(() => historyDepth(page), { timeout: 30_000 }).toBe(depth + 1);
  await expect(page.getByText(NORMAL_RESTORED, { exact: true }).filter({ visible: true })).toBeVisible({ timeout: 30_000 });
}

export function readCelOutput(backup: DrawingBackup, id: string, originalSrc: string) {
  const output = normalRefinementOutput(backup, id, originalSrc);
  const settings = drawingRecord(output.document.settings);
  const cel = settings.cel === undefined ? null : drawingRecord(settings.cel);
  return { ...output, settings, cel };
}

/** 내려받은 PNG의 RGBA만 비교한다. 원본 알파 밖의 RGB와 알파 변화도 별도로 센다. */
export async function compareCelPixels(page: Page, source: string, baseline: string, result: string) {
  return page.evaluate(async ({ source, baseline, result }) => {
    const decode = async (src: string) => {
      const image = new Image(); image.src = src; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true }); if (!context) throw new Error("PNG 읽기 표면이 없습니다.");
      context.drawImage(image, 0, 0);
      return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
    };
    const [input, previous, next] = await Promise.all([decode(source), decode(baseline), decode(result)]);
    if (input.width !== previous.width || input.height !== previous.height || input.width !== next.width || input.height !== next.height) {
      throw new Error("입력·출력의 실제 PNG 크기가 다릅니다.");
    }
    let changedInside = 0, changedOutside = 0, alphaErrors = 0, opaque = 0, transparent = 0;
    for (let offset = 0; offset < input.data.length; offset += 4) {
      const alpha = input.data[offset + 3] ?? 0;
      const changed = [0, 1, 2, 3].some(channel => previous.data[offset + channel] !== next.data[offset + channel]);
      if (alpha > 0) { opaque += 1; if (changed) changedInside += 1; }
      else { transparent += 1; if (changed) changedOutside += 1; }
      if (previous.data[offset + 3] !== alpha || next.data[offset + 3] !== alpha) alphaErrors += 1;
    }
    const sha = async (pixels: Uint8ClampedArray) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(pixels).buffer))]
      .map(value => value.toString(16).padStart(2, "0")).join("");
    return { width: input.width, height: input.height, changedInside, changedOutside, alphaErrors, opaque, transparent,
      baselineSha: await sha(previous.data), resultSha: await sha(next.data) };
  }, { source, baseline, result });
}

export async function auditCelControls(page: Page, panel: Locator, info: TestInfo): Promise<void> {
  const controls = await openCelAdjustments(panel);
  const targets = controls.locator('button, input[type="range"], input[type="color"], summary, label:has(> input[type="checkbox"])');
  const measured: Array<{ name: string; width: number; height: number }> = [];
  expect(await targets.count()).toBe(19);
  for (const target of await targets.all()) {
    // 고정된 작업 패널 머리글을 피해 실제 클릭을 받을 위치까지 스크롤한다.
    await target.click({ trial: true, timeout: 10_000 });
    await expect(target).toBeInViewport();
    const bounds = await target.boundingBox(); if (!bounds) throw new Error("새 명암 컨트롤의 실제 크기가 없습니다.");
    expect(bounds.width).toBeGreaterThanOrEqual(44); expect(bounds.height).toBeGreaterThanOrEqual(44);
    measured.push({ name: await target.getAttribute("aria-label") ?? await target.textContent() ?? "", width: bounds.width, height: bounds.height });
  }
  expect(await controls.evaluate(element => getComputedStyle(element).wordBreak)).toBe("keep-all");
  await expectNoCelHorizontalOverflow(page);
  const result = await new AxeBuilder({ page }).include('[data-studio-normal-cel-controls="true"]').withRules(["color-contrast"]).analyze();
  expect(result.violations).toEqual([]);
  const contrast: string[] = [];
  for (const node of result.incomplete.flatMap(rule => rule.nodes)) {
    // axe가 판정하지 못한 글자는 브라우저의 실제 전경색과 합성 배경색을 개별 측정한다.
    expect(node.target).toHaveLength(1);
    const [selector] = node.target;
    if (typeof selector !== "string") throw new Error("대비를 다시 측정할 글자 위치가 없습니다.");
    const text = page.locator(selector);
    await text.scrollIntoViewIfNeeded();
    await expect(text).toBeInViewport();
    await expectReadableControl(text);
    contrast.push(selector);
  }
  await info.attach("cel-controls-accessibility", { body: JSON.stringify({ measured, contrast, violations: result.violations, incomplete: result.incomplete }), contentType: "application/json" });
  await controls.getByRole("checkbox", { name: "셀 명암 사용", exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("cel-lighting-controls.png") });
  const preview = panel.getByRole("img", { name: "노멀맵 조명 미리보기", exact: true });
  await preview.scrollIntoViewIfNeeded(); await expect(preview).toBeInViewport();
  expect(await preview.evaluate(element => element instanceof HTMLImageElement && element.naturalWidth > 0)).toBe(true);
  await page.screenshot({ path: info.outputPath("cel-lighting-preview.png") });
}

export async function expectNoCelHorizontalOverflow(page: Page): Promise<void> {
  const { content, available } = await page.evaluate(() => {
    const root = document.documentElement;
    // Chromium은 scrollbar-gutter가 예약한 폭까지 clientWidth에 포함한다.
    const available = Math.min(root.clientWidth, innerWidth, Math.round(root.getBoundingClientRect().width));
    return { content: root.scrollWidth, available };
  });
  expect(content).toBeLessThanOrEqual(available);
}

/** 정본 JSON 다운로드를 실제 메뉴로 가져온다. 불러오기 완료 상태까지 확인한다. */
export async function reopenCelProject(page: Page, info: TestInfo, name: string, savedPage: DrawingBackup["page"]): Promise<void> {
  const menu = await openStudioMainMenu(page, "file");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 10_000 }),
    activateDrawingControl(menu.locator('[data-studio-menu-item-id="import-json"]')),
  ]);
  await chooser.setFiles({ name: "saved-cel-project.json", mimeType: "application/json", buffer: await readFile(info.outputPath(name)) });
  await openStudioLayerNavigator(page, 30_000);
  await waitForStudioPageRestored(page, savedPage);
  await closeDrawingInspector(page);
  const completedMenu = await openStudioMainMenu(page, "file");
  await activateDrawingControl(completedMenu.locator('[data-studio-menu-item-id="project"]'));
  const center = page.locator('[data-studio-project-actions-menu="true"]').filter({ visible: true });
  await expect(center).toBeVisible({ timeout: 10_000 });
  await expect(center.getByRole("status").filter({ hasText: "프로젝트 불러오기가 완료됐어요." }))
    .toHaveText("프로젝트 불러오기가 완료됐어요.", { timeout: 30_000 });
  await activateDrawingControl(page.getByRole("button", { name: "프로젝트 센터 닫기", exact: true }).filter({ visible: true }).first());
}
