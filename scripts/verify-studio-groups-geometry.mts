import { type Page, type Locator } from "playwright";

import { type DrawEl } from "../apps/web/src/domains/creator/studio-element-model";

import { readDurableStudioAutosaveError } from "./lib/studio-verify-durable-autosave.mjs";
import { type PersistedSnapshot, readLatestSnapshot, type StudioHistoryDiagnostics, invariant, POSITION_TOLERANCE, type PersistedElement, RESIZE_TOLERANCE, type ScreenPoint, type ColorBounds, visible, assertCanvasPoint } from "./verify-studio-groups-fixture.mts";

export async function waitForSnapshot(
  page: Page,
  description: string,
  predicate: (snapshot: PersistedSnapshot) => boolean,
  timeoutMs = 9_000,
): Promise<PersistedSnapshot> {
  const startedAt = Date.now();
  let latest: PersistedSnapshot | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    latest = await readLatestSnapshot(page);
    if (latest && predicate(latest)) return latest;
    await page.waitForTimeout(120);
  }
  const summary = latest
    ? {
        savedAt: latest.savedAt,
        types: latest.elements.map((element) => element.type),
        groupIds: latest.elements.map((element) => element.groupId),
        groups: latest.groups,
      }
    : null;
  const readError = await readDurableStudioAutosaveError(page);
  throw new Error(
    `${description}; latest autosave=${JSON.stringify(summary)}`
    + (readError ? `; last durable read error=${readError}` : ""),
  );
}

export async function readStudioHistoryDiagnostics(
  page: Page,
): Promise<StudioHistoryDiagnostics> {
  const editor = page.locator('[data-studio-editor="true"]').first();
  const [rawEntryCount, rawUndoDepth] = await Promise.all([
    editor.getAttribute("data-studio-history-entry-count"),
    editor.getAttribute("data-studio-history-undo-depth"),
  ]);
  const entryCount = Number(rawEntryCount);
  const undoDepth = Number(rawUndoDepth);
  invariant(
    Number.isInteger(entryCount) && entryCount >= 1,
    `invalid Studio history entry count ${String(rawEntryCount)}`,
  );
  invariant(
    Number.isInteger(undoDepth) && undoDepth >= 0,
    `invalid Studio history undo depth ${String(rawUndoDepth)}`,
  );
  return { entryCount, undoDepth };
}

export async function waitForStudioHistoryDiagnostics(
  page: Page,
  expected: StudioHistoryDiagnostics,
  description: string,
  timeoutMs = 4_000,
): Promise<StudioHistoryDiagnostics> {
  const startedAt = Date.now();
  let latest: StudioHistoryDiagnostics | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    latest = await readStudioHistoryDiagnostics(page);
    if (
      latest.entryCount === expected.entryCount
      && latest.undoDepth === expected.undoDepth
    ) {
      return latest;
    }
    await page.waitForTimeout(50);
  }
  throw new Error(
    `${description}; expected=${JSON.stringify(expected)}, latest=${JSON.stringify(latest)}`,
  );
}

export function rawElementById<T extends { readonly id: string }>(
  snapshot: PersistedSnapshot,
  id: string,
): T {
  const payload = JSON.parse(snapshot.raw) as {
    currentPageId?: unknown;
    pagesList?: Array<{ id?: unknown; elements?: unknown[] }>;
  };
  const pageRecord =
    payload.pagesList?.find((candidate) => candidate.id === payload.currentPageId)
    ?? payload.pagesList?.[0];
  const element = pageRecord?.elements?.find((candidate) =>
    Boolean(candidate)
    && typeof candidate === "object"
    && !Array.isArray(candidate)
    && (candidate as { id?: unknown }).id === id
  );
  invariant(element, `raw autosave no longer contains fixture element ${id}`);
  return element as T;
}

function canonicalJson(value: unknown): string {
  const normalize = (candidate: unknown): unknown => {
    if (Array.isArray(candidate)) return candidate.map(normalize);
    if (!candidate || typeof candidate !== "object") return candidate;
    return Object.fromEntries(
      Object.entries(candidate as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, normalize(item)]),
    );
  };
  return JSON.stringify(normalize(value));
}

export function drawPlannerGeometryMatches(expected: DrawEl, actual: DrawEl): boolean {
  return expected.id === actual.id
    && expected.type === actual.type
    && expected.points.length === actual.points.length
    && expected.points.every(
      (value, index) => Math.abs(value - actual.points[index]!) <= POSITION_TOLERANCE,
    )
    && Math.abs(expected.strokeWidth - actual.strokeWidth) <= POSITION_TOLERANCE
    && sameOptionalNumber(
      expected.sampleSpacing ?? null,
      actual.sampleSpacing ?? null,
      POSITION_TOLERANCE,
    )
    && canonicalJson(expected.shapeParams) === canonicalJson(actual.shapeParams)
    && canonicalJson(expected.symmetry) === canonicalJson(actual.symmetry)
    && canonicalJson(expected.brushTip) === canonicalJson(actual.brushTip);
}

export function assertDrawPlannerGeometry(expected: DrawEl, actual: DrawEl): void {
  invariant(
    drawPlannerGeometryMatches(expected, actual),
    "single-draw transform did not persist the planner-equivalent geometry; "
      + `expected=${canonicalJson({
        points: expected.points,
        strokeWidth: expected.strokeWidth,
        sampleSpacing: expected.sampleSpacing,
        shapeParams: expected.shapeParams,
        symmetry: expected.symmetry,
        brushTip: expected.brushTip,
      })}, actual=${canonicalJson({
        points: actual.points,
        strokeWidth: actual.strokeWidth,
        sampleSpacing: actual.sampleSpacing,
        shapeParams: actual.shapeParams,
        symmetry: actual.symmetry,
        brushTip: actual.brushTip,
      })}`,
  );
}

export function byId(snapshot: PersistedSnapshot, id: string): PersistedElement {
  const element = snapshot.elements.find((candidate) => candidate.id === id);
  invariant(element, `autosave no longer contains fixture element ${id}`);
  return element;
}

function positionVector(element: PersistedElement): number[] {
  if (element.points.length >= 2) return [...element.points];
  invariant(
    element.x !== null && element.y !== null,
    `${element.id}/${element.type} has no translatable coordinates`,
  );
  return [element.x, element.y];
}

export function samePositions(
  left: PersistedSnapshot,
  right: PersistedSnapshot,
  ids: readonly string[],
): boolean {
  return ids.every((id) => {
    const a = positionVector(byId(left, id));
    const b = positionVector(byId(right, id));
    return a.length === b.length
      && a.every((value, index) => Math.abs(value - b[index]!) <= POSITION_TOLERANCE);
  });
}

function sameOptionalNumber(
  left: number | null,
  right: number | null,
  tolerance: number,
): boolean {
  if (left === null || right === null) return left === right;
  return Math.abs(left - right) <= tolerance;
}

export function sameGeometry(
  left: PersistedSnapshot,
  right: PersistedSnapshot,
  ids: readonly string[],
): boolean {
  return ids.every((id) => {
    const a = byId(left, id);
    const b = byId(right, id);
    return a.type === b.type
      && a.groupId === b.groupId
      && a.locked === b.locked
      && sameOptionalNumber(a.x, b.x, POSITION_TOLERANCE)
      && sameOptionalNumber(a.y, b.y, POSITION_TOLERANCE)
      && sameOptionalNumber(a.width, b.width, POSITION_TOLERANCE)
      && sameOptionalNumber(a.height, b.height, POSITION_TOLERANCE)
      && sameOptionalNumber(a.fontSize, b.fontSize, POSITION_TOLERANCE)
      && sameOptionalNumber(a.strokeWidth, b.strokeWidth, POSITION_TOLERANCE)
      && a.points.length === b.points.length
      && a.points.every(
        (value, index) =>
          Math.abs(value - b.points[index]!) <= POSITION_TOLERANCE,
      );
  });
}

function assertNear(
  actual: number,
  expected: number,
  label: string,
  tolerance = RESIZE_TOLERANCE,
): void {
  invariant(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected.toFixed(4)}, received ${actual.toFixed(4)}`,
  );
}

export function assertUniformResize(
  before: PersistedSnapshot,
  after: PersistedSnapshot,
  ids: readonly string[],
  expectedGroupId: string,
): { scale: number; offset: ScreenPoint } {
  const imageId = ids.find((id) => byId(before, id).type === "image");
  invariant(imageId, "uniform resize fixture has no image member");
  const imageBefore = byId(before, imageId);
  const imageAfter = byId(after, imageId);
  invariant(
    imageBefore.x !== null
      && imageBefore.y !== null
      && imageBefore.width !== null
      && imageBefore.width > 0
      && imageBefore.height !== null
      && imageBefore.height > 0
      && imageAfter.x !== null
      && imageAfter.y !== null
      && imageAfter.width !== null
      && imageAfter.height !== null,
    "uniform resize image member has incomplete box geometry",
  );
  const scale = imageAfter.width / imageBefore.width;
  const imageHeightScale = imageAfter.height / imageBefore.height;
  invariant(
    Number.isFinite(scale)
      && scale > 0
      && Math.abs(scale - 1) >= 0.03,
    `corner drag did not produce a material positive scale: ${String(scale)}`,
  );
  assertNear(
    imageHeightScale,
    scale,
    "image width and height did not use the same uniform scale",
    0.002,
  );
  const offset = {
    x: imageAfter.x - imageBefore.x * scale,
    y: imageAfter.y - imageBefore.y * scale,
  };
  invariant(
    Number.isFinite(offset.x) && Number.isFinite(offset.y),
    "uniform resize produced a non-finite affine offset",
  );

  for (const id of ids) {
    const previous = byId(before, id);
    const next = byId(after, id);
    invariant(
      previous.type === next.type,
      `${id}: element type changed during uniform resize`,
    );
    invariant(
      previous.groupId === expectedGroupId && next.groupId === expectedGroupId,
      `${id}: groupId changed during uniform resize`,
    );
    invariant(
      previous.locked === next.locked,
      `${id}: element lock state changed during uniform resize`,
    );

    if (previous.points.length > 0 || next.points.length > 0) {
      invariant(
        previous.points.length === next.points.length
          && previous.points.length % 2 === 0,
        `${id}: point geometry shape changed during uniform resize`,
      );
      for (let index = 0; index < previous.points.length; index += 2) {
        assertNear(
          next.points[index]!,
          previous.points[index]! * scale + offset.x,
          `${id}: point ${index / 2} x did not share the group affine transform`,
        );
        assertNear(
          next.points[index + 1]!,
          previous.points[index + 1]! * scale + offset.y,
          `${id}: point ${index / 2} y did not share the group affine transform`,
        );
      }
    }

    if (previous.x !== null || next.x !== null) {
      invariant(previous.x !== null && next.x !== null, `${id}: x geometry disappeared`);
      assertNear(
        next.x,
        previous.x * scale + offset.x,
        `${id}: x did not share the group affine transform`,
      );
    }
    if (previous.y !== null || next.y !== null) {
      invariant(previous.y !== null && next.y !== null, `${id}: y geometry disappeared`);
      assertNear(
        next.y,
        previous.y * scale + offset.y,
        `${id}: y did not share the group affine transform`,
      );
    }
    for (const field of ["width", "height", "fontSize"] as const) {
      const previousValue = previous[field];
      const nextValue = next[field];
      if (previousValue === null && nextValue === null) continue;
      invariant(
        previousValue !== null && nextValue !== null,
        `${id}: ${field} geometry disappeared`,
      );
      assertNear(
        nextValue,
        previousValue * scale,
        `${id}: ${field} did not share the uniform scale`,
      );
    }
    if (previous.type === "draw") {
      invariant(
        sameOptionalNumber(
          previous.strokeWidth,
          next.strokeWidth,
          POSITION_TOLERANCE,
        ),
        `${id}: default object resize unexpectedly scaled authored stroke width`,
      );
    }
  }
  return { scale, offset };
}

export function assertAtomicTranslation(
  before: PersistedSnapshot,
  after: PersistedSnapshot,
  ids: readonly string[],
  expectedGroupId: string,
): ScreenPoint {
  const anchorId =
    ids.find((id) => {
      const element = byId(before, id);
      return element.x !== null && element.y !== null;
    })
    ?? ids[0];
  invariant(anchorId, "atomic translation assertion has no fixture elements");
  const anchorBefore = positionVector(byId(before, anchorId));
  const anchorAfter = positionVector(byId(after, anchorId));
  const dx = anchorAfter[0]! - anchorBefore[0]!;
  const dy = anchorAfter[1]! - anchorBefore[1]!;
  invariant(
    Math.hypot(dx, dy) > 2,
    `group drag did not move: delta=${dx.toFixed(2)},${dy.toFixed(2)}`,
  );

  for (const id of ids) {
    const previous = byId(before, id);
    const next = byId(after, id);
    invariant(
      previous.groupId === expectedGroupId && next.groupId === expectedGroupId,
      `${id}: groupId changed during translation`,
    );
    const previousVector = positionVector(previous);
    const nextVector = positionVector(next);
    invariant(
      previousVector.length === nextVector.length,
      `${id}: coordinate shape changed during translation`,
    );
    for (let index = 0; index < previousVector.length; index += 2) {
      const memberDx = nextVector[index]! - previousVector[index]!;
      const memberDy = nextVector[index + 1]! - previousVector[index + 1]!;
      invariant(
        Math.abs(memberDx - dx) <= POSITION_TOLERANCE
        && Math.abs(memberDy - dy) <= POSITION_TOLERANCE,
        `${id}: member delta ${memberDx.toFixed(2)},${memberDy.toFixed(2)} `
          + `does not match group delta ${dx.toFixed(2)},${dy.toFixed(2)}`,
      );
    }
  }
  return { x: dx, y: dy };
}

/**
 * The user-visible whole-group selection readout.
 *
 * The desktop canvas status rail reserves a selection command lane that spells the count out
 * as "N개 선택". The mobile layout deliberately does not mount that lane at all
 * (`StudioCanvasStatusRail`: `selectionCommandLaneMounted = !useIsMobile()` — those 51px go
 * back to the drawing area), and shows the same selection through the on-canvas selection
 * command bar, which publishes the count as `data-studio-selection-count`. Matching either
 * keeps both audits asserting the same fact a person reads off the screen.
 */
function wholeGroupSelectionReadout(page: Page, expectedCount: number): Locator {
  const statusRailReadout = page
    .locator("[data-studio-canvas-status-rail]")
    .getByText(`${expectedCount}개 선택`, { exact: true });
  const onCanvasReadout = page.locator(
    '[data-studio-selection-context-bar="true"]'
    + `[data-studio-selection-count="${expectedCount}"]`,
  );
  return statusRailReadout.or(onCanvasReadout).first();
}

export async function waitForWholeGroupSelection(
  page: Page,
  expectedCount: number,
): Promise<void> {
  await wholeGroupSelectionReadout(page, expectedCount).waitFor({ state: "visible" });
}

export async function waitForNoWholeGroupSelection(
  page: Page,
  expectedCount: number,
): Promise<void> {
  await wholeGroupSelectionReadout(page, expectedCount).waitFor({ state: "hidden" });
}

export async function groupLayerState(page: Page): Promise<"all" | "partial" | "none"> {
  const group = page.locator("[data-studio-layer-group-selection]").first();
  await group.waitFor({ state: "attached" });
  const value = await group.getAttribute("data-studio-layer-group-selection");
  invariant(
    value === "all" || value === "partial" || value === "none",
    `unexpected group selection state ${String(value)}`,
  );
  return value;
}

export async function waitForGroupLayerState(
  page: Page,
  state: "all" | "partial" | "none",
): Promise<void> {
  await page.locator(`[data-studio-layer-group-selection="${state}"]`).first().waitFor({
    state: "attached",
  });
}

export async function findFixtureColorBounds(
  page: Page,
  stage: Locator,
  timeoutMs = 6_000,
): Promise<ColorBounds> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const stageBox = await stage.boundingBox();
    invariant(stageBox, "could not measure the Konva stage");
    const screenshot = await stage.screenshot({ animations: "disabled" });
    const local = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let left = canvas.width;
      let top = canvas.height;
      let right = -1;
      let bottom = -1;
      let count = 0;
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          const offset = (y * canvas.width + x) * 4;
          const red = pixels[offset]!;
          const green = pixels[offset + 1]!;
          const blue = pixels[offset + 2]!;
          const alpha = pixels[offset + 3]!;
          if (red < 200 || green > 105 || blue < 175 || alpha < 180) continue;
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x);
          bottom = Math.max(bottom, y);
          count += 1;
        }
      }
      return count > 80
        ? { left, top, right, bottom, count, width: canvas.width, height: canvas.height }
        : null;
    }, screenshot.toString("base64"));
    if (local) {
      const scaleX = stageBox.width / local.width;
      const scaleY = stageBox.height / local.height;
      const left = stageBox.x + local.left * scaleX;
      const top = stageBox.y + local.top * scaleY;
      const right = stageBox.x + local.right * scaleX;
      const bottom = stageBox.y + local.bottom * scaleY;
      return {
        left,
        top,
        right,
        bottom,
        center: { x: (left + right) / 2, y: (top + bottom) / 2 },
        pixelCount: local.count,
      };
    }
    await page.waitForTimeout(120);
  }
  throw new Error("the distinctive magenta image fixture is not visible on the Konva stage");
}

export async function createFixturePng(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 144;
    canvas.height = 96;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D canvas is unavailable");
    context.fillStyle = "#f000ff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffe500";
    context.fillRect(16, 16, 28, 28);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 5;
    context.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
    return canvas.toDataURL("image/png");
  });
  const base64 = dataUrl.split(",")[1];
  invariant(base64, "fixture canvas did not produce a PNG data URL");
  return Buffer.from(base64, "base64");
}

export async function activateSelectionTool(page: Page): Promise<void> {
  await page.keyboard.press("v");
  const button = await visible(page.getByRole("button", { name: "선택 (V)", exact: true }));
  // Click even when already active: this moves focus out of a just-closed inline text editor so
  // the following Meta+A is handled by Studio instead of a stale textbox selection boundary.
  await button.click();
  invariant(
    await button.getAttribute("aria-pressed") === "true",
    "selection tool did not become active",
  );
}

export async function openLayerNavigator(page: Page): Promise<void> {
  const navigator = page.getByTestId("studio-inspector-navigator");
  await navigator.waitFor({ state: "visible" });
  const tab = navigator.locator('[data-studio-inspector-primary-tab="layers"]');
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
}

export async function shiftClick(page: Page, point: ScreenPoint): Promise<void> {
  await assertCanvasPoint(page, point, "Shift-click target");
  const observedPointerDown = page.evaluate(() => new Promise<{
    shiftKey: boolean;
    targetTag: string | null;
  }>((resolve) => {
    document.addEventListener("pointerdown", (event) => {
      resolve({
        shiftKey: event.shiftKey,
        targetTag: event.target instanceof Element ? event.target.tagName : null,
      });
    }, { capture: true, once: true });
  }));
  const observedMouseDown = page.evaluate(() => new Promise<{
    shiftKey: boolean;
    targetTag: string | null;
  }>((resolve) => {
    document.addEventListener("mousedown", (event) => {
      resolve({
        shiftKey: event.shiftKey,
        targetTag: event.target instanceof Element ? event.target.tagName : null,
      });
    }, { capture: true, once: true });
  }));
  await page.keyboard.down("Shift");
  try {
    await page.mouse.click(point.x, point.y);
  } finally {
    await page.keyboard.up("Shift");
  }
  const observed = await observedPointerDown;
  const observedMouse = await observedMouseDown;
  invariant(
    observed.shiftKey && observedMouse.shiftKey,
    "browser lost the Shift modifier: "
      + `pointerdown=${observed.shiftKey}/${String(observed.targetTag)}, `
      + `mousedown=${observedMouse.shiftKey}/${String(observedMouse.targetTag)}`,
  );
}
