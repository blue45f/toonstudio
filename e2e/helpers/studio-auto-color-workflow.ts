import { readFile } from "node:fs/promises";

import { expect, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";
import { unzipSync } from "fflate";

import { openStudioExportPanel, openStudioLayerNavigator, openStudioMainMenu } from "../../scripts/lib/studio-shell-interactions";
import { enabledStudioHistoryControl } from "../../scripts/lib/studio-verify-history-controls.mts";

export type WorkflowProject = Record<string, unknown>;
export interface WorkflowImage extends Record<string, unknown> {
  readonly id: string; readonly src: string; readonly x: number; readonly y: number;
  readonly width: number; readonly height: number;
}
export const AUTO_COLOR_SIZE = 160;

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("정본 출력에 객체가 없습니다.");
  return Object.fromEntries(Object.entries(value));
}
function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("정본 출력에 배열이 없습니다.");
  return value.map(record);
}
function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("이미지 기하가 올바르지 않습니다.");
  return value;
}
export function images(project: WorkflowProject): WorkflowImage[] {
  const current = records(project.pagesList).find(item => item.id === project.currentPageId);
  if (!current) throw new Error("정본 백업에 현재 페이지가 없습니다.");
  return records(current.elements).filter(item => item.type === "image").map(item => {
    if (typeof item.id !== "string" || typeof item.src !== "string") throw new Error("이미지 ID 또는 원본이 없습니다.");
    return { ...item, id: item.id, src: item.src, x: finite(item.x), y: finite(item.y),
      width: finite(item.width), height: finite(item.height) };
  });
}
export function family(project: WorkflowProject, sourceId: string, count: 2 | 3) {
  const all = images(project);
  const source = all.find(item => item.id === sourceId);
  const outputs = all.filter(item => item.autoColorLayerPair && record(item.autoColorLayerPair).sourceLayerId === sourceId);
  expect(outputs).toHaveLength(count);
  const color = outputs.find(item => record(item.autoColorLayerPair).role === "color");
  const line = outputs.find(item => record(item.autoColorLayerPair).role === "lineart");
  const background = outputs.find(item => record(item.autoColorLayerPair).role === "background");
  if (!source || !color || !line || count === 3 && !background) throw new Error("실제 채색 결과 묶음이 없습니다.");
  const tuple = { kind: "studio-auto-color-layer-pair", version: count === 3 ? 2 : 1,
    sourceLayerId: source.id, baseLayerId: color.id, lineartLayerId: line.id,
    ...(background ? { backgroundLayerId: background.id } : {}) };
  for (const output of outputs) {
    expect(output.autoColorLayerPair).toEqual({ ...tuple, role: record(output.autoColorLayerPair).role });
    expect([output.x, output.y, output.width, output.height, output.rotation ?? 0])
      .toEqual([source.x, source.y, source.width, source.height, source.rotation ?? 0]);
  }
  expect(outputs.map(item => record(item.autoColorLayerPair).role).sort())
    .toEqual(count === 3 ? ["background", "color", "lineart"] : ["color", "lineart"]);
  expect(new Set([source.id, ...outputs.map(item => item.id)]).size).toBe(count + 1);
  expect(source.hidden).toBe(true);
  return { source, color, line, background, outputs };
}
export async function activate(target: Locator): Promise<void> {
  await expect(target).toBeVisible({ timeout: 10_000 });
  await target.scrollIntoViewIfNeeded({ timeout: 10_000 });
  if ((target.page().viewportSize()?.width ?? 1440) < 768) await target.tap({ timeout: 10_000 });
  else await target.click({ timeout: 10_000 });
}
export function workflowStatus(page: Page): Locator {
  return page.locator('[data-studio-auto-color-workflow-status="true"]');
}
export async function closeInspector(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 1440) >= 768) return;
  const sheet = page.locator('#studio-inspector[data-studio-mobile-sheet="true"]:not([inert])');
  if (await sheet.count()) {
    await activate(sheet.locator('[data-inspector-control-id="panel.chrome.close"]'));
    await expect(sheet).toHaveCount(0, { timeout: 10_000 });
  }
}
async function closeExport(page: Page): Promise<void> {
  const panel = page.locator('[data-studio-export-menu-panel="true"]').filter({ visible: true });
  if (!await panel.count()) return;
  await activate(panel.getByRole("button", { name: "닫기", exact: true }));
  await expect(panel).toHaveCount(0, { timeout: 10_000 });
}
async function closeProjectTools(page: Page): Promise<void> {
  const close = page.getByRole("button", { name: "프로젝트 도구 닫기", exact: true }).filter({ visible: true });
  if (await close.count()) await activate(close);
}
async function downloadBytes(download: Download, info: TestInfo, name: string): Promise<Buffer> {
  expect(await download.failure()).toBeNull();
  const path = info.outputPath(name); await download.saveAs(path);
  return readFile(path);
}
export async function backup(page: Page, info: TestInfo, name: string): Promise<WorkflowProject> {
  await closeExport(page); await closeInspector(page);
  const menu = await openStudioMainMenu(page, "file");
  const action = menu.locator('[data-studio-menu-item-id="export-json"]');
  try { await expect(action).toBeEnabled({ timeout: 30_000 }); }
  catch (error) {
    await info.attach("backup-unavailable-" + name, { body: JSON.stringify(await action.evaluate(element => ({
      disabled: element.getAttribute("aria-disabled"), text: element.textContent,
      reasons: (element.getAttribute("aria-describedby") ?? "").split(/\s+/u).filter(Boolean)
        .map(id => document.getElementById(id)?.textContent),
    }))), contentType: "application/json" });
    throw error;
  }
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), activate(action)]);
  const envelope = record(JSON.parse((await downloadBytes(download, info, name)).toString("utf8")));
  expect(record(envelope.format).id).toBe("toonstudio.studio-project");
  const payload = record(envelope.payload); expect(payload.type).toBe("project");
  await closeProjectTools(page);
  return record(payload.data);
}
export async function fixtures(page: Page): Promise<{ line: string; character: string; background: string }> {
  // 입력 PNG만 만든다. 앱 문서·자산 저장소·React 상태를 변경하지 않는다.
  return page.evaluate(size => {
    const create = () => { const canvas = document.createElement("canvas"); canvas.width = canvas.height = size; return canvas; };
    const line = create(), character = create(), background = create();
    const ink = line.getContext("2d"), char = character.getContext("2d"), bg = background.getContext("2d");
    if (!ink || !char || !bg) throw new Error("입력 PNG 표면이 없습니다.");
    ink.fillStyle = "#ffffff"; ink.fillRect(0, 0, size, size);
    ink.strokeStyle = "#000000"; ink.lineWidth = 4; ink.strokeRect(40, 40, 80, 80);
    ink.beginPath(); ink.moveTo(80, 40); ink.lineTo(80, 120); ink.stroke();
    char.fillStyle = "#14b446"; char.fillRect(56, 76, 9, 9);
    bg.fillStyle = "#3264e6"; bg.fillRect(16, 76, 9, 9);
    return { line: line.toDataURL("image/png"), character: character.toDataURL("image/png"), background: background.toDataURL("image/png") };
  }, AUTO_COLOR_SIZE);
}
export async function importPng(page: Page, png: string, name: string, placement?: { readonly x: number; readonly y: number }): Promise<string> {
  const encoded = png.split(",")[1]; if (!encoded) throw new Error("입력 PNG가 없습니다.");
  await openStudioLayerNavigator(page, 30_000);
  const prior = await page.locator('[data-studio-layer-row="true"]').evaluateAll(rows => rows.map(row => row.id));
  await closeInspector(page);
  const menu = await openStudioMainMenu(page, "layer");
  const [picker] = await Promise.all([page.waitForEvent("filechooser", { timeout: 10_000 }),
    activate(menu.getByRole("menuitem", { name: /^이미지…/u }))]);
  await picker.setFiles({ name, mimeType: "image/png", buffer: Buffer.from(encoded, "base64") });
  await closeProjectTools(page);
  await openStudioLayerNavigator(page, 30_000);
  const selected = page.locator('[data-studio-layer-row="true"][aria-selected="true"]');
  await expect.poll(async () => (await selected.evaluateAll(rows => rows.map(row => row.id)))
    .filter(id => id.startsWith("studio-layer-") && !prior.includes(id)).length, { timeout: 30_000 }).toBe(1);
  const current = (await selected.evaluateAll(rows => rows.map(row => row.id))).find(id => !prior.includes(id));
  if (!current?.startsWith("studio-layer-")) throw new Error("새 이미지 커밋을 확인하지 못했습니다.");
  if (placement) {
    // Import intentionally offsets successive layers. The synthetic hints and line art
    // share a pixel grid; align them via the same geometry controls a user has.
    await activate(page.locator('[data-studio-inspector-primary-tab="properties"]:not([inert] *)').filter({ visible: true }));
    const transform = page.locator('[data-studio-selection-geometry-toggle="true"]:not([inert] *)').filter({ visible: true });
    if (await transform.getAttribute("aria-expanded") !== "true") await activate(transform);
    for (const [axis, position] of [["x", placement.x], ["y", placement.y]] as const) {
      const field = page.locator('[data-inspector-control-id="selection.' + axis + '"]:not([inert] *)').filter({ visible: true });
      await expect(field).toBeEnabled({ timeout: 10_000 });
      if (await field.getAttribute("aria-valuenow") === String(position)) continue;
      await field.fill(String(position), { timeout: 10_000 });
      await field.press("Enter", { timeout: 10_000 });
      await expect(field).toHaveAttribute("aria-valuenow", String(position));
    }
  }
  await closeInspector(page);
  return current.slice("studio-layer-".length);
}
export async function openHints(page: Page): Promise<Locator> {
  // Auto mode keeps the translated-away sheet mounted to own pending work.
  // Playwright visibility alone includes it, but its controls are inert.
  const hints = page.locator('[data-studio-auto-color-hints-panel="true"]:not([inert] *)').filter({ visible: true });
  if (!await hints.count()) {
    const retainedSheet = page.locator('#studio-inspector[inert]');
    if ((page.viewportSize()?.width ?? 1440) < 768 && await retainedSheet.count()) {
      const mobileLayers = page.locator('[data-studio-mobile-editing-dock="true"]')
        .getByRole("button", { name: "레이어 열기", exact: true });
      await activate(mobileLayers);
      await expect(page.locator('#studio-inspector[data-studio-mobile-sheet="true"]:not([inert])')).toHaveCount(1);
    }
    await openStudioLayerNavigator(page, 30_000);
    await activate(page.locator('[data-studio-inspector-primary-tab="properties"]').filter({ visible: true }));
    await activate(page.getByRole("tab", { name: "채우기·선화", exact: true }).filter({ visible: true }));
  }
  await expect(hints).toHaveCount(1, { timeout: 10_000 });
  await expect(hints.locator('[data-studio-auto-color-workflow="true"]')).toBeVisible({ timeout: 10_000 });
  return hints;
}
export async function historyDepth(page: Page): Promise<number> {
  const value = await page.locator('[data-studio-editor="true"]').getAttribute("data-studio-history-undo-depth");
  if (!value || !/^\d+$/u.test(value)) throw new Error("정본 실행 취소 깊이가 없습니다.");
  const depth = Number(value); if (!Number.isSafeInteger(depth)) throw new Error("실행 취소 깊이가 올바르지 않습니다.");
  return depth;
}
export async function waitApplied(page: Page, depth: number): Promise<void> {
  await expect.poll(() => historyDepth(page), { timeout: 30_000 }).toBe(depth + 1);
  const status = workflowStatus(page);
  await expect(status).toContainText("원본을 보존하고 밑색 결과를 한 번에 적용했어요.", { timeout: 30_000 });
  await expect(status).toHaveAttribute("data-phase", "idle");
  await expect(status).toHaveAttribute("aria-busy", "false");
}
export async function history(page: Page, kind: "undo" | "redo"): Promise<void> {
  await closeExport(page); await closeInspector(page);
  await activate(await enabledStudioHistoryControl(page, kind));
}
export async function setAuto(page: Page, enabled: boolean): Promise<Locator> {
  const hints = await openHints(page);
  const checkbox = hints.getByRole("checkbox", { name: /^힌트가 바뀌면 밑색 자동 적용/u });
  await expect(checkbox).toBeEnabled({ timeout: 10_000 });
  if (await checkbox.isChecked() !== enabled) {
    // Tap the authored 44px label, not its small input near the sticky header.
    const target = (page.viewportSize()?.width ?? 1440) < 768 ? checkbox.locator("xpath=parent::label") : checkbox;
    await activate(target);
  }
  await expect(checkbox).toBeChecked({ checked: enabled });
  await expect(workflowStatus(page)).toHaveAttribute("data-auto", enabled ? "on" : "off");
  await expect(workflowStatus(page)).toHaveAttribute("data-phase", "idle", { timeout: 30_000 });
  return hints;
}
export async function armHints(page: Page): Promise<void> {
  const hints = await openHints(page);
  const sourceSelect = hints.getByRole("button", { name: "원고에서 이 선화 선택", exact: true });
  if (await sourceSelect.count()) await activate(sourceSelect);
  await activate(hints.getByRole("radiogroup", { name: "스크리블 시드 색", exact: true })
    .getByRole("radio", { name: "피부", exact: true }));
  const arm = hints.locator('[data-studio-auto-color-canvas-scribble="true"]');
  await expect(arm).toBeEnabled({ timeout: 10_000 });
  if (await arm.getAttribute("aria-pressed") !== "true") await activate(arm);
  await expect(arm).toHaveAttribute("aria-pressed", "true");
  await closeInspector(page); await closeProjectTools(page);
  if ((page.viewportSize()?.width ?? 1440) < 768) {
    await expect(page.locator('#studio-inspector[inert]')).toHaveCount(1);
    await expect(workflowStatus(page)).toBeAttached();
  }
}
export async function seedCount(page: Page): Promise<number> {
  const text = await page.locator('[data-studio-auto-color-scribble="true"] p').filter({ hasText: /시드 [\d,]+개/u }).textContent();
  const match = /시드 ([\d,]+)개/u.exec(text ?? "");
  if (!match?.[1]) throw new Error("실제 힌트 시드 수를 확인하지 못했습니다.");
  return Number(match[1].replaceAll(",", ""));
}
async function point(page: Page, image: WorkflowImage, x: number, y: number) {
  return page.evaluate(({ image, x, y, size }) => {
    interface Stage {
      container(): HTMLElement;
      getAbsoluteTransform(): { point(value: { x: number; y: number }): { x: number; y: number } };
    }
    const runtime = (window as Window & { Konva?: { stages?: Stage[] } }).Konva;
    const stage = runtime?.stages?.find(candidate => {
      const content = candidate.container().querySelector(".konvajs-content");
      return content?.isConnected && content.getBoundingClientRect().width > 0;
    });
    const content = stage?.container().querySelector<HTMLElement>(".konvajs-content");
    const viewport = content?.closest("[data-studio-canvas-viewport]")?.getBoundingClientRect();
    if (!stage || !content || !viewport) throw new Error("실제 원고 좌표가 없습니다.");
    const bounds = content.getBoundingClientRect();
    const translated = stage.getAbsoluteTransform().point({
      x: image.x + (x + 0.5) * image.width / size, y: image.y + (y + 0.5) * image.height / size,
    });
    const result = { x: bounds.left + translated.x * bounds.width / content.clientWidth,
      y: bounds.top + translated.y * bounds.height / content.clientHeight };
    const hit = document.elementFromPoint(result.x, result.y);
    if (result.x < Math.max(0, viewport.left) || result.x >= Math.min(innerWidth, viewport.right)
      || result.y < Math.max(0, viewport.top) || result.y >= Math.min(innerHeight, viewport.bottom)
      || !hit || !content.contains(hit)) {
      throw new Error("힌트 입력 좌표가 도구에 가려졌습니다: " + JSON.stringify({ result, bounds: bounds.toJSON(), viewport: viewport.toJSON(), hit: hit?.outerHTML.slice(0, 300) }));
    }
    return result;
  }, { image, x, y, size: AUTO_COLOR_SIZE });
}
export async function drawHint(page: Page, image: WorkflowImage, kind: "tap" | "drag" | "cancel"): Promise<void> {
  const start = await point(page, image, kind === "tap" ? 60 : 100, kind === "tap" ? 80 : 65);
  const end = await point(page, image, 100, 95);
  const before = await seedCount(page);
  const mobile = (page.viewportSize()?.width ?? 1440) < 768;
  if (mobile) {
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...start, id: 1, radiusX: 1, radiusY: 1, force: 1 }] });
      await expect.poll(() => seedCount(page), { timeout: 10_000 }).toBe(before + 1);
      if (kind !== "tap") await session.send("Input.dispatchTouchEvent", {
        type: "touchMove", touchPoints: [{ ...end, id: 1, radiusX: 1, radiusY: 1, force: 1 }],
      });
      await session.send("Input.dispatchTouchEvent", { type: kind === "cancel" ? "touchCancel" : "touchEnd", touchPoints: [] });
    } finally { await session.detach(); }
  } else {
    if (kind === "cancel") throw new Error("취소 검증은 실제 모바일 touchCancel 입력을 사용합니다.");
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await expect.poll(() => seedCount(page), { timeout: 10_000 }).toBe(before + 1);
    if (kind === "drag") await page.mouse.move(end.x, end.y, { steps: 6 });
    await page.mouse.up();
  }
  if (kind === "cancel") await expect.poll(() => seedCount(page), { timeout: 10_000 }).toBe(before);
  else await expect.poll(() => seedCount(page), { timeout: 10_000 }).toBeGreaterThan(before);
  // 실제 이벤트와 React 렌더가 처리된 뒤 공개 상태·기록을 읽는다. 타이머로 완료를 추정하지 않는다.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}
export async function manualApply(page: Page, depth: number): Promise<void> {
  const hints = await openHints(page);
  await activate(hints.getByRole("button", { name: "힌트 계획 실행", exact: true }));
  await expect(workflowStatus(page)).toHaveAttribute("data-phase", "idle", { timeout: 30_000 });
  await expect(workflowStatus(page)).toContainText("현재 입력으로 밑색 계획을 준비했어요.");
  const controls = hints.locator('[data-studio-auto-color-apply-target="true"]');
  const radio = controls.getByRole("radio", { name: /^투명 선화·밑색 레이어/u });
  if (await radio.getAttribute("aria-checked") !== "true") await activate(radio);
  const apply = controls.getByRole("button", { name: "투명 선화·밑색 레이어로 적용", exact: true });
  await expect(apply).toBeEnabled({ timeout: 10_000 });
  await activate(apply); await waitApplied(page, depth);
}
export async function exportFamily(page: Page, info: TestInfo, name: string) {
  const panel = await openStudioExportPanel(page);
  const section = panel.locator('[data-studio-export-section="image-layers"]');
  await expect(section).toBeAttached({ timeout: 10_000 });
  for (const ancestor of await section.locator("xpath=ancestor::details").all()) {
    if (await ancestor.getAttribute("open") === null) await activate(ancestor.locator(":scope > summary"));
  }
  if (await section.getAttribute("open") === null) await activate(section.locator(":scope > summary"));
  const button = section.getByRole("button", { name: "선택한 채색 결과 묶음", exact: true });
  await expect(button).toBeEnabled({ timeout: 10_000 });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), activate(button)]);
  const files = unzipSync(await downloadBytes(download, info, name));
  await closeExport(page);
  return files;
}
export async function pngSamples(page: Page, bytes: Uint8Array) {
  return page.evaluate(async input => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(input)], { type: "image/png" }));
    const canvas = document.createElement("canvas"); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("실제 PNG 분석 표면이 없습니다.");
    context.drawImage(bitmap, 0, 0); bitmap.close();
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const rgba = (x: number, y: number) => Array.from(data.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 4));
    return { width: canvas.width, height: canvas.height, character: rgba(60, 80), secondCharacter: rgba(100, 80), background: rgba(20, 80), line: rgba(40, 80) };
  }, [...bytes]);
}
