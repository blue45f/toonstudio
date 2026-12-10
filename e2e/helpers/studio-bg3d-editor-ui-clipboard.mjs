import { expect } from "@playwright/test";
import { selectBg3dUiTask, openBg3dUiDetails } from "./studio-bg3d-editor-ui-journey.mjs";

const selected = dialog => dialog.getByTestId("studio-bg3d-viewport").getAttribute("data-studio-bg3d-viewport-selected-ids");
const nodeIds = dialog => dialog.locator("[data-studio-bg3d-node-id]").evaluateAll(nodes =>
  [...new Set(nodes.map(node => node.getAttribute("data-studio-bg3d-node-id")).filter(Boolean))].sort());

export async function openBg3dUiClipboard(dialog) {
  const summary = dialog.page().locator("summary").filter({ hasText: /^오브젝트 복사·붙여넣기$/u });
  const details = dialog.locator("details").filter({ has: summary }).filter({ visible: true });
  await openBg3dUiDetails(details);
  return details;
}

async function readBg3dUiPlacementPoint(canvas, relative) {
  const box = await canvas.boundingBox(); if (!box) throw new Error("배치할 실제 캔버스가 없어요.");
  const position = { x: box.width * relative.x, y: box.height * relative.y };
  const hit = await canvas.evaluate((element, point) => {
    const bounds = element.getBoundingClientRect();
    const viewport = element.closest('[data-testid="studio-bg3d-viewport"]');
    const target = document.elementFromPoint(bounds.left + point.x, bounds.top + point.y);
    const control = Boolean(target?.closest('[data-bg3d-viewport-control="true"]'));
    const inert = Boolean(target?.closest("[inert]"));
    // R3F는 eventSource를 사용하면 canvas wrapper의 pointer-events를 끄고 실제 viewport host에서 입력받는다.
    return { reachable: Boolean(viewport && !control && !inert && (target === element || target === viewport)),
      tag: target?.tagName ?? null, testId: target?.getAttribute("data-testid") ?? null, control, inert };
  }, position);
  return { position, relative, client: { x: box.x + position.x, y: box.y + position.y }, hit };
}

async function aimBg3dUiPlacement(page, canvas, preview, mobile, kind) {
  const instruction = preview.locator('p[id$="-instructions"]');
  const candidates = kind === "floor" ? [[0.2, 0.58], [0.8, 0.58], [0.2, 0.42], [0.8, 0.42]]
    : [0.5, 0.44, 0.38, 0.56, 0.32].flatMap(y => [0.5, 0.45, 0.55, 0.4, 0.6].map(x => [x, y]));
  const target = new RegExp(`^${kind === "surface" ? "표면" : "바닥"}\\s*·`, "u");
  const attempts = [];
  for (const [x, y] of candidates) {
    const point = await readBg3dUiPlacementPoint(canvas, { x, y });
    if (!point.hit.reachable) { attempts.push(point); continue; }
    if (mobile) await page.touchscreen.tap(point.client.x, point.client.y);
    else await page.mouse.move(point.client.x, point.client.y);
    try {
      await expect.poll(() => instruction.innerText({ timeout: 500 }), { timeout: 500, intervals: [50, 100, 200] }).toMatch(target);
      return { ...point, instruction: await instruction.innerText() };
    } catch (error) {
      if (page.isClosed()) throw error;
      if (!(await preview.isVisible())) throw new Error("실제 배치 조준 중 미리보기가 종료됐어요.", { cause: error });
      attempts.push({ ...point, instruction: await instruction.innerText({ timeout: 500 }) });
    }
  }
  throw new Error(`실제 포인터 이동 후 ${kind === "surface" ? "물체 표면" : "바닥"} 조준 상태를 확인하지 못했어요. ${JSON.stringify(attempts)}`);
}

export async function confirmBg3dUiPlacement(page, dialog, mobile, requireSurface = false) {
  const viewport = dialog.getByTestId("studio-bg3d-viewport"), canvas = viewport.locator("canvas").first();
  const preview = dialog.getByTestId("bg3d-placement-preview-bar");
  await expect(preview).toBeVisible({ timeout: 60_000 });
  await canvas.scrollIntoViewIfNeeded();
  // 초기 기본 pose를 raycast 결과로 오인하지 않도록 먼저 바닥으로 실제 조준을 바꾼다.
  const floor = await aimBg3dUiPlacement(page, canvas, preview, mobile, "floor");
  const aimed = requireSurface ? await aimBg3dUiPlacement(page, canvas, preview, mobile, "surface") : floor;
  if (mobile) {
    await dialog.getByTestId("bg3d-confirm-placement").tap();
  } else {
    await expect(preview).not.toHaveAttribute("aria-busy", "true");
    const point = await readBg3dUiPlacementPoint(canvas, aimed.relative);
    if (!point.hit.reachable) throw new Error(`배치 확정 위치를 다른 컨트롤이 가리고 있어요. ${JSON.stringify(point)}`);
    await page.mouse.click(point.client.x, point.client.y);
  }
  await expect(preview).toBeHidden({ timeout: 60_000 });
  return { targetKind: requireSurface ? "surface" : "floor", floor, aimed };
}

export async function exerciseBg3dUiDuplicate(page, dialog, mobile, checkpoint) {
  await selectBg3dUiTask(dialog, "layers");
  const before = await nodeIds(dialog), originalSelection = await selected(dialog);
  expect(before.length).toBeGreaterThan(0); expect(originalSelection).toBeTruthy();
  const clipboard = await openBg3dUiClipboard(dialog);
  await checkpoint("clipboard-controls", '[role="group"][aria-label="배경 클립보드"]');
  const viewport = dialog.getByTestId("studio-bg3d-viewport");
  await viewport.focus(); await page.keyboard.press("Control+d");
  await expect(clipboard.getByRole("status")).toContainText("면 위에서 위치", { timeout: 60_000 });
  expect(await nodeIds(dialog)).toEqual(before);
  await checkpoint("duplicate-preview", '[data-testid="bg3d-placement-preview-bar"]');
  const placement = await confirmBg3dUiPlacement(page, dialog, mobile, true);
  await expect.poll(() => nodeIds(dialog)).toHaveLength(before.length + 1);
  const after = await nodeIds(dialog), duplicateSelection = await selected(dialog);
  expect(duplicateSelection).not.toBe(originalSelection);
  if (mobile) {
    const more = dialog.getByTestId("bg3d-mobile-viewport-more-btn");
    if (await more.getAttribute("aria-expanded") !== "true") await more.tap();
    const menu = dialog.getByTestId("bg3d-mobile-viewport-more-popover");
    const undo = menu.getByRole("button", { name: "장면 실행 취소", exact: true });
    await expect(undo).toBeEnabled();
    await undo.tap();
    await expect(menu).toBeHidden();
  } else {
    const more = viewport.getByTestId("bg3d-viewport-more-tools-btn");
    if (await more.getAttribute("aria-expanded") !== "true") await more.click();
    const undo = viewport.getByRole("button", { name: "실행 취소", exact: true }).filter({ visible: true });
    await expect(undo).toBeEnabled();
    await undo.click();
  }
  await expect.poll(() => nodeIds(dialog)).toEqual(before);
  return { before, after, undone: await nodeIds(dialog), originalSelection, duplicateSelection, placement,
    keyboard: "Control+d", confirmation: mobile ? "touch-aim-and-confirm" : "canvas-click", undo: mobile ? "touch-button" : "button" };
}

/** OS 클립보드의 브라우저 기본 이벤트를 사용한다. ClipboardEvent를 직접 만들거나 API를 모의하지 않는다. */
export async function copyBg3dUiSelection(page, dialog) {
  const viewport = dialog.getByTestId("studio-bg3d-viewport");
  const ids = await selected(dialog); if (!ids) throw new Error("브라우저 클립보드에 복사할 선택이 없어요.");
  const panel = await openBg3dUiClipboard(dialog);
  await viewport.focus(); await page.keyboard.press("ControlOrMeta+c");
  await expect(panel.getByRole("status")).toContainText("복사했어요", { timeout: 30_000 });
  const text = await page.evaluate(() => navigator.clipboard.readText());
  if (!text.startsWith("TOONSTUDIO_BG3D")) throw new Error("실제 OS 클립보드에 배경 데이터가 없어요.");
  return { selectedIds: ids, bytes: Buffer.byteLength(text), prefix: text.slice(0, text.indexOf("\n") === -1 ? 80 : text.indexOf("\n")) };
}

export async function pasteBg3dUiSelection(page, dialog, mobile) {
  await selectBg3dUiTask(dialog, "layers");
  const before = await nodeIds(dialog);
  const panel = await openBg3dUiClipboard(dialog);
  await dialog.getByTestId("studio-bg3d-viewport").focus(); await page.keyboard.press("ControlOrMeta+v");
  await expect(panel.getByRole("status")).toContainText("면 위에서 위치", { timeout: 60_000 });
  const placement = await confirmBg3dUiPlacement(page, dialog, mobile);
  await expect.poll(async () => (await nodeIds(dialog)).length).toBeGreaterThan(before.length);
  return { before, after: await nodeIds(dialog), selectedIds: await selected(dialog), url: page.url(), placement };
}
