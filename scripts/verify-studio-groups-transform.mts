import { join } from "node:path";

import { type Page, type Locator } from "playwright";

import { planStudioDrawObjectTransform } from "../apps/web/src/domains/creator/brush/studio-draw-object-transform";
import { type TextEl, type DrawEl } from "../apps/web/src/domains/creator/studio-element-model";

import { setStudioPrimaryColorThroughUi } from "./lib/studio-primary-color-interactions";
import { POSITION_TOLERANCE, type KonvaElementTransformState, type ScreenPoint, assertCanvasPoint, type PersistedSnapshot, LIVE_DRAW_STROKE, invariant, drawMousePath, FIXTURE_TEXT_FILL, visible, type PersistedElement, KONVA_DOUBLE_CLICK_WINDOW_MS, log, type SingleDrawLiveTransformState, SCRATCH } from "./verify-studio-groups-fixture.mts";
import { waitForSnapshot, createFixturePng, rawElementById, activateSelectionTool, waitForWholeGroupSelection, readStudioHistoryDiagnostics, sameGeometry, waitForStudioHistoryDiagnostics, drawPlannerGeometryMatches, assertDrawPlannerGeometry } from "./verify-studio-groups-geometry.mts";
import { waitForSingleDrawLiveTransformState, konvaDocumentPointsToScreen, konvaElementHitAt, waitForGroupResizeHandle, singleDrawLiveTransformState, didSingleDrawLivePresentationMove, singleDrawLivePixelsTrackProxy } from "./verify-studio-groups-konva.mts";

async function waitForSingleDrawRendererCleanup(
  page: Page,
  drawId: string,
  description: string,
): Promise<void> {
  await waitForSingleDrawLiveTransformState(
    page,
    drawId,
    description,
    (state) => {
      const wrapper = state.wrapper;
      return state.presentation === "none"
        && state.draftChildCount === 0
        && state.parkedChromeCount === 0
        && wrapper !== null
        && wrapper.visible
        && !wrapper.active
        && Math.abs(wrapper.x) <= POSITION_TOLERANCE
        && Math.abs(wrapper.y) <= POSITION_TOLERANCE
        && Math.abs(wrapper.scaleX - 1) <= POSITION_TOLERANCE
        && Math.abs(wrapper.scaleY - 1) <= POSITION_TOLERANCE
        && Math.abs(wrapper.rotation) <= POSITION_TOLERANCE
        && Math.abs(wrapper.offsetX) <= POSITION_TOLERANCE
        && Math.abs(wrapper.offsetY) <= POSITION_TOLERANCE
        && wrapper.layerName !== "studio-single-object-drag-layer"
        && state.proxyLayerName !== "studio-single-object-drag-layer"
        && state.transformerLayerName !== "studio-single-object-drag-layer";
    },
  );
}

async function konvaElementTransformStates(
  page: Page,
  elementId: string,
): Promise<KonvaElementTransformState[]> {
  return page.evaluate((id) => {
    interface BrowserKonvaNode {
      attrs?: Record<string, unknown>;
      getClassName: () => string;
      name: () => string;
      draggable: () => boolean;
      x: () => number;
      y: () => number;
      scaleX: () => number;
      scaleY: () => number;
    }
    interface BrowserKonvaStage {
      container: () => HTMLElement;
      find: (predicate: (node: BrowserKonvaNode) => boolean) => BrowserKonvaNode[];
    }
    const runtime = (window as typeof window & {
      Konva?: { stages?: BrowserKonvaStage[] };
    }).Konva;
    const stage = runtime?.stages?.find((candidate) => {
      const content = candidate.container().querySelector<HTMLElement>(".konvajs-content");
      const bounds = content?.getBoundingClientRect();
      return content?.isConnected === true
        && bounds !== undefined
        && bounds.width > 0
        && bounds.height > 0;
    });
    if (!stage) return [];
    return stage
      .find((node) => node.attrs?.studioElementId === id)
      .map((node) => ({
        className: node.getClassName(),
        name: node.name(),
        draggable: node.draggable(),
        x: node.x(),
        y: node.y(),
        scaleX: node.scaleX(),
        scaleY: node.scaleY(),
      }));
  }, elementId);
}

export async function waitForNeutralDrawPreviewTransform(
  page: Page,
  drawId: string,
  description: string,
  timeoutMs = 4_000,
): Promise<void> {
  const startedAt = Date.now();
  let latest: KonvaElementTransformState[] = [];
  while (Date.now() - startedAt < timeoutMs) {
    latest = await konvaElementTransformStates(page, drawId);
    if (
      latest.length > 0
      && latest.every(
        (node) =>
          Math.abs(node.x) <= POSITION_TOLERANCE
          && Math.abs(node.y) <= POSITION_TOLERANCE
          && Math.abs(node.scaleX - 1) <= POSITION_TOLERANCE
          && Math.abs(node.scaleY - 1) <= POSITION_TOLERANCE,
      )
    ) {
      return;
    }
    await page.waitForTimeout(80);
  }
  throw new Error(`${description}; draw node transforms=${JSON.stringify(latest)}`);
}

export async function fixtureKonvaTransformStates(
  page: Page,
  elementIds: readonly string[],
): Promise<Record<string, KonvaElementTransformState[]>> {
  const entries = await Promise.all(
    elementIds.map(async (elementId) => [
      elementId,
      await konvaElementTransformStates(page, elementId),
    ] as const),
  );
  return Object.fromEntries(entries);
}

function sameFixtureKonvaTransformStates(
  left: Readonly<Record<string, readonly KonvaElementTransformState[]>>,
  right: Readonly<Record<string, readonly KonvaElementTransformState[]>>,
): boolean {
  const leftIds = Object.keys(left).sort();
  const rightIds = Object.keys(right).sort();
  if (JSON.stringify(leftIds) !== JSON.stringify(rightIds)) return false;
  return leftIds.every((elementId) => {
    const leftNodes = left[elementId] ?? [];
    const rightNodes = right[elementId] ?? [];
    return leftNodes.length === rightNodes.length
      && leftNodes.every((leftNode, index) => {
        const rightNode = rightNodes[index];
        return rightNode !== undefined
          && leftNode.className === rightNode.className
          && leftNode.name === rightNode.name
          && leftNode.draggable === rightNode.draggable
          && Math.abs(leftNode.x - rightNode.x) <= POSITION_TOLERANCE
          && Math.abs(leftNode.y - rightNode.y) <= POSITION_TOLERANCE
          && Math.abs(leftNode.scaleX - rightNode.scaleX) <= POSITION_TOLERANCE
          && Math.abs(leftNode.scaleY - rightNode.scaleY) <= POSITION_TOLERANCE;
      });
  });
}

export async function waitForFixtureKonvaTransformState(
  page: Page,
  elementIds: readonly string[],
  expected: Readonly<Record<string, readonly KonvaElementTransformState[]>>,
  relation: "equal" | "different",
  description: string,
  timeoutMs = 4_000,
): Promise<void> {
  const startedAt = Date.now();
  let latest: Record<string, KonvaElementTransformState[]> = {};
  while (Date.now() - startedAt < timeoutMs) {
    latest = await fixtureKonvaTransformStates(page, elementIds);
    const equal = sameFixtureKonvaTransformStates(expected, latest);
    if ((relation === "equal" && equal) || (relation === "different" && !equal)) return;
    await page.waitForTimeout(60);
  }
  throw new Error(
    `${description}; expected=${JSON.stringify(expected)}, latest=${JSON.stringify(latest)}`,
  );
}

export async function dragFromTo(
  page: Page,
  from: ScreenPoint,
  to: ScreenPoint,
  steps = 14,
): Promise<void> {
  await assertCanvasPoint(page, from, "drag start");
  await assertCanvasPoint(page, to, "drag end");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
  await page.mouse.move(4, 4);
}

export async function createMixedFixture(
  page: Page,
): Promise<{ drawPath: ScreenPoint[]; initial: PersistedSnapshot }> {
  await page.keyboard.press("b");
  await page.locator('[data-studio-draw-options="true"]').waitFor({ state: "visible" });
  await setStudioPrimaryColorThroughUi(page, LIVE_DRAW_STROKE);
  const stage = page.locator(".konvajs-content").first();
  const stageBox = await stage.boundingBox();
  const viewport = page.viewportSize();
  invariant(stageBox && viewport, "could not measure the desktop stage");

  const left = Math.max(stageBox.x + 70, viewport.width * 0.34);
  const right = Math.min(stageBox.x + stageBox.width - 70, viewport.width * 0.69);
  const top = Math.max(stageBox.y + 90, viewport.height * 0.2);
  invariant(right - left >= 300, "visible canvas is too narrow for the group fixture");
  // Keep enough horizontal ink on both desktop layouts for the later top-left resize to remove
  // a large, measurable portion of the native SceneCanvas footprint. A short fixture can still
  // exercise selection, but cannot prove that a stale source raster was actually cleared.
  const drawSpan = Math.min(280, right - left - 80);
  const drawPath = Array.from({ length: 9 }, (_, index) => ({
    x: left + 20 + index * (drawSpan / 8),
    y: top + 42 + Math.sin((index / 8) * Math.PI) * 18,
  }));
  await assertCanvasPoint(page, drawPath[0]!, "draw fixture start");
  await assertCanvasPoint(page, drawPath.at(-1)!, "draw fixture end");
  await drawMousePath(page, drawPath);
  await waitForSnapshot(
    page,
    "draw fixture was not persisted",
    (snapshot) =>
      snapshot.elements.length === 1
      && snapshot.elements[0]?.type === "draw"
      && snapshot.elements[0].points.length >= 4,
  );

  // Text insertion inherits Studio's primary colour. Reset it so the native SceneCanvas sentinel
  // scan can attribute every green pixel to the draw fixture instead of unioning a distant glyph.
  await setStudioPrimaryColorThroughUi(page, FIXTURE_TEXT_FILL);
  invariant(
    (await page.locator('[data-studio-draw-options="true"] [data-studio-dual-color-well="true"]').getAttribute("data-studio-primary-color")) === FIXTURE_TEXT_FILL,
    "fixture primary colour did not leave the draw pixel sentinel",
  );
  const addText = await visible(
    page.locator('[data-studio-rail-tool-id="text"]'),
  );
  await addText.click();
  const textEditor = page.locator('textarea[aria-label="캔버스 글자 편집"]');
  await textEditor.waitFor({ state: "visible", timeout: 8_000 });
  await page.keyboard.press("Escape");
  await textEditor.waitFor({ state: "hidden" });
  await waitForSnapshot(
    page,
    "text fixture was not persisted",
    (snapshot) =>
      snapshot.elements.length === 2
      && snapshot.elements.some((element) => element.type === "draw")
      && snapshot.elements.some((element) => element.type === "text"),
  );

  const png = await createFixturePng(page);
  // The rail's "이미지 추가" name lives on the visible button; the file input beside it is
  // an unlabelled `sr-only` element the button clicks. Go through the shipped control and
  // answer the chooser it opens, which is the same path a person takes.
  const imageTool = await visible(page.locator('[data-studio-rail-tool-id="image"]'));
  const [imageChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    imageTool.click(),
  ]);
  await imageChooser.setFiles({
    name: "group-fixture.png",
    mimeType: "image/png",
    buffer: png,
  });
  const initial = await waitForSnapshot(
    page,
    "image fixture was not persisted",
    (snapshot) => {
      const types = snapshot.elements.map((element) => element.type).sort();
      return snapshot.elements.length === 3
        && JSON.stringify(types) === JSON.stringify(["draw", "image", "text"]);
    },
  );
  const textElement = initial.elements.find((element) => element.type === "text");
  invariant(textElement, "the mixed fixture has no text member");
  const textSourceRaw = rawElementById<TextEl>(initial, textElement.id);
  invariant(
    textSourceRaw.fill.toLowerCase() !== LIVE_DRAW_STROKE,
    "text fixture contaminated the draw-only SceneCanvas pixel sentinel",
  );
  return { drawPath, initial };
}

export async function auditSingleDrawTransform(
  page: Page, stage: Locator, initial: PersistedSnapshot, fixtureIds: string[],
  drawElement: PersistedElement, drawDocumentPoints: { x: number; y: number }[], screenshots: string[],
) {
  // Before grouping, exercise the single-stroke free Transformer with a trusted mouse gesture.
  // A horizontal-only side/corner drag is deliberately non-uniform: the retained Konva subtree
  // cannot match the planner's geometric-mean nib scaling there, so the exact model-draft root is
  // the preferred presentation. Throughout the held pointer the durable document and history
  // diagnostics must stay frozen; mouseup is the sole model/history boundary.
  await activateSelectionTool(page);
  await page.waitForTimeout(KONVA_DOUBLE_CLICK_WINDOW_MS + 40);
  const singleDrawScreenPoints = await konvaDocumentPointsToScreen(page, drawDocumentPoints);
  invariant(
    singleDrawScreenPoints.length === drawDocumentPoints.length,
    "could not project the ungrouped draw fixture for its live-transform gate",
  );
  const singleDrawSelectionPoint =
    singleDrawScreenPoints[Math.floor(singleDrawScreenPoints.length / 2)]!;
  const singleDrawHit = await konvaElementHitAt(page, singleDrawSelectionPoint);
  invariant(
    singleDrawHit.elementId === drawElement.id,
    `single-draw selection did not hit the fixture: ${JSON.stringify(singleDrawHit)}`,
  );
  await page.mouse.click(singleDrawSelectionPoint.x, singleDrawSelectionPoint.y);
  await waitForWholeGroupSelection(page, 1);

  // Exact drafts use an isolated Layer and therefore deliberately fail closed when authored
  // artwork paints above the selected stroke: lifting it would invert occlusion until mouseup.
  // Exercise the positive live path at a z-order where its composition preflight is truthful.
  const bringSingleDrawFront = await visible(
    page.getByRole("button", { name: "맨 앞으로", exact: true }),
  );
  await bringSingleDrawFront.click();
  await waitForSnapshot(
    page,
    "single-draw fixture did not move to the front for the live-transform composition gate",
    (snapshot) => snapshot.elements.at(-1)?.id === drawElement.id,
  );

  const singleDrawResizeHandle = await waitForGroupResizeHandle(
    page,
    true,
    6_000,
    "top-left",
  );
  invariant(
    singleDrawResizeHandle.point
      && singleDrawResizeHandle.cornerName?.split(/\s+/u).includes("top-left") === true,
    `the single draw Transformer has no top-left anchor: `
      + JSON.stringify(singleDrawResizeHandle),
  );
  const singleDrawResizeHit = await konvaElementHitAt(
    page,
    singleDrawResizeHandle.point,
  );
  invariant(
    singleDrawResizeHit.ancestry.some((entry) => entry.includes("_anchor"))
      && singleDrawResizeHit.ancestry.some((entry) =>
        entry.includes("studio-group-uniform-resize-transformer")
      ),
    `the single draw resize anchor is not pointer-addressable: `
      + JSON.stringify({ singleDrawResizeHandle, singleDrawResizeHit }),
  );
  const singleDrawSourceRaw = rawElementById<DrawEl>(initial, drawElement.id);
  invariant(
    singleDrawSourceRaw.type === "draw" && singleDrawSourceRaw.points.length >= 4,
    "the raw single-draw source is not a transformable DrawEl",
  );
  invariant(
    singleDrawSourceRaw.stroke.toLowerCase() === LIVE_DRAW_STROKE,
    `single-draw fixture lost its pixel sentinel: ${singleDrawSourceRaw.stroke}`,
  );
  const singleDrawSourceScene = await singleDrawLiveTransformState(
    page,
    drawElement.id,
    singleDrawSourceRaw.stroke,
  );
  invariant(
    singleDrawSourceScene.proxyBounds
      && singleDrawSourceScene.proxyRotation !== null
      && singleDrawSourceScene.draftBounds
      && singleDrawSourceScene.backingPixelCount > 24,
    `the single draw transform proxy has no source pose: `
      + JSON.stringify(singleDrawSourceScene),
  );
  const singleDrawSourceBounds = singleDrawSourceScene.proxyBounds;
  if (process.env.TOONSPECTRUM_GROUPS_DEBUG === "1") {
    log(`single-draw source=${JSON.stringify({
      brush: singleDrawSourceRaw.brush,
      brushCatalogId: singleDrawSourceRaw.brushCatalogId,
      kind: singleDrawSourceRaw.kind,
      sampleSpacing: singleDrawSourceRaw.sampleSpacing,
      symmetry: singleDrawSourceRaw.symmetry,
      tiltSamples: singleDrawSourceRaw.tiltXs?.length ?? 0,
      twistSamples: singleDrawSourceRaw.twists?.length ?? 0,
    })}`);
  }
  const singleDrawHistoryBefore = await readStudioHistoryDiagnostics(page);
  const singleDrawStageBox = await stage.boundingBox();
  invariant(singleDrawStageBox, "could not measure the stage for single-draw resize");
  const singleDrawScreenRight = Math.max(...singleDrawScreenPoints.map((point) => point.x));
  const singleDrawShrinkCapacity =
    singleDrawScreenRight - singleDrawResizeHandle.point.x - 36;
  invariant(
    singleDrawShrinkCapacity >= 48,
    `the draw fixture is too narrow for a stale-pixel-detecting live resize: `
      + JSON.stringify({ singleDrawResizeHandle, singleDrawStageBox }),
  );
  // Move the top-left anchor rightward while extending it slightly upward: X shrinks and moves,
  // Y grows and moves. The old source raster then extends beyond the terminal exact draft; if
  // drawScene fails to clear the backing canvas, its pixel bounds cannot track all four axes.
  const singleDrawFinalDelta = Math.min(72, singleDrawShrinkCapacity);
  const singleDrawFirstTarget = {
    x: singleDrawResizeHandle.point.x + singleDrawFinalDelta * 0.55,
    // A tiny vertical component makes Konva's corner-anchor drag unmistakable while the much
    // larger horizontal delta still produces a strongly non-uniform scale.
    y: singleDrawResizeHandle.point.y - 4,
  };
  const singleDrawFinalTarget = {
    x: singleDrawResizeHandle.point.x + singleDrawFinalDelta,
    y: singleDrawResizeHandle.point.y - 8,
  };
  await assertCanvasPoint(page, singleDrawResizeHandle.point, "single draw resize start");
  await assertCanvasPoint(page, singleDrawFirstTarget, "single draw first live target");
  await assertCanvasPoint(page, singleDrawFinalTarget, "single draw final live target");

  let singleDrawPointerHeld = false;
  let singleDrawFirstLiveState: SingleDrawLiveTransformState;
  let singleDrawTerminalState: SingleDrawLiveTransformState;
  let singleDrawLivePresentationMoved: boolean;
  let singleDrawLiveAutosaveUnchanged: boolean;
  let singleDrawLiveHistoryUnchanged: boolean;
  try {
    await page.mouse.move(
      singleDrawResizeHandle.point.x,
      singleDrawResizeHandle.point.y,
    );
    await page.mouse.down();
    singleDrawPointerHeld = true;
    await page.mouse.move(singleDrawFirstTarget.x, singleDrawFirstTarget.y, { steps: 10 });
    singleDrawFirstLiveState = await waitForSingleDrawLiveTransformState(
      page,
      drawElement.id,
      "single draw never produced a live presentation while the pointer was held",
      (state) => state.presentation !== "none",
      4_000,
      singleDrawSourceRaw.stroke,
    );
    // The chosen corner gesture changes width much more than height, so parity requires the
    // exact model draft. The state reader still understands retained-affine presentations for
    // uniform or route-stable gestures, keeping this verifier compatible with both strategies.
    invariant(
      singleDrawFirstLiveState.presentation === "exact-draft",
      `non-uniform single-draw resize did not prefer the exact draft root: `
        + JSON.stringify(singleDrawFirstLiveState),
    );

    await page.mouse.move(singleDrawFinalTarget.x, singleDrawFinalTarget.y, { steps: 10 });
    const previousLiveState = singleDrawFirstLiveState;
    singleDrawTerminalState = await waitForSingleDrawLiveTransformState(
      page,
      drawElement.id,
      "single draw live presentation did not follow the second held-pointer move",
      (state) =>
        state.presentation === "exact-draft"
        && didSingleDrawLivePresentationMove(previousLiveState, state)
        && singleDrawLivePixelsTrackProxy(singleDrawSourceScene, state),
      4_000,
      singleDrawSourceRaw.stroke,
    );
    singleDrawLivePresentationMoved = true;

    const duringSingleDrawTransform = await waitForSnapshot(
      page,
      "single-draw held preview changed durable autosave geometry",
      (snapshot) =>
        fixtureIds.every((id) => snapshot.elements.some((element) => element.id === id))
        && sameGeometry(initial, snapshot, fixtureIds),
      2_500,
    );
    singleDrawLiveAutosaveUnchanged = sameGeometry(
      initial,
      duringSingleDrawTransform,
      fixtureIds,
    );
    const singleDrawHistoryDuring = await readStudioHistoryDiagnostics(page);
    singleDrawLiveHistoryUnchanged =
      singleDrawHistoryDuring.entryCount === singleDrawHistoryBefore.entryCount
      && singleDrawHistoryDuring.undoDepth === singleDrawHistoryBefore.undoDepth;
    invariant(
      singleDrawLiveHistoryUnchanged,
      "single-draw held preview inserted history before mouseup: "
        + JSON.stringify({
          before: singleDrawHistoryBefore,
          during: singleDrawHistoryDuring,
        }),
    );
    const liveScreenshot = join(SCRATCH, "studio-single-draw-live-transform.png");
    await stage.screenshot({ path: liveScreenshot, animations: "disabled" });
    screenshots.push(liveScreenshot);
    await page.mouse.up();
    singleDrawPointerHeld = false;
  } finally {
    if (singleDrawPointerHeld) {
      await page.mouse.up().catch(() => undefined);
    }
    await page.mouse.move(4, 4).catch(() => undefined);
  }
  invariant(
    singleDrawFirstLiveState?.presentation === "exact-draft"
      && singleDrawTerminalState?.presentation === "exact-draft"
      && singleDrawTerminalState?.proxyBounds
      && singleDrawTerminalState.proxyRotation !== null,
    "single-draw live-transform terminal pose was not captured",
  );
  const singleDrawLivePresentation = singleDrawFirstLiveState.presentation;
  const singleDrawTerminalLivePresentation = singleDrawTerminalState.presentation;
  const singleDrawLiveBackingPixelsObserved =
    singleDrawFirstLiveState.backingPixelCount > 24
    && singleDrawTerminalState.backingPixelCount > 24;
  invariant(
    singleDrawLiveBackingPixelsObserved,
    "single-draw live pixels were absent from the browser-facing Konva SceneCanvas",
  );
  const singleDrawLiveBackingPixelsReplaced = Boolean(
    singleDrawTerminalState.draftBounds
    && singleDrawSourceScene.draftBounds
    && singleDrawTerminalState.draftBounds.width
      <= singleDrawSourceScene.draftBounds.width * 0.8,
  );
  invariant(
    singleDrawLiveBackingPixelsReplaced,
    "single-draw live SceneCanvas retained stale source pixels after an exact shrink: "
      + JSON.stringify({
        source: singleDrawSourceScene.draftBounds,
        terminal: singleDrawTerminalState.draftBounds,
      }),
  );
  const singleDrawLiveBackingPixelsMatchedProxy = singleDrawLivePixelsTrackProxy(
    singleDrawSourceScene,
    singleDrawTerminalState,
  );
  invariant(
    singleDrawLiveBackingPixelsMatchedProxy,
    "single-draw live SceneCanvas pixels did not track the terminal Transformer proxy",
  );
  const singleDrawScaleX =
    singleDrawTerminalState.proxyBounds.width / singleDrawSourceBounds.width;
  const singleDrawScaleY =
    singleDrawTerminalState.proxyBounds.height / singleDrawSourceBounds.height;
  invariant(
    Math.abs(singleDrawScaleX - singleDrawScaleY) >= 0.03,
    `single-draw trusted pointer did not produce a material non-uniform transform: `
      + JSON.stringify({ singleDrawScaleX, singleDrawScaleY }),
  );
  const expectedSingleDraw = planStudioDrawObjectTransform({
    el: singleDrawSourceRaw,
    sourceBounds: singleDrawSourceBounds,
    targetBounds: singleDrawTerminalState.proxyBounds,
    rotationDeg: singleDrawTerminalState.proxyRotation,
  });
  invariant(
    expectedSingleDraw && expectedSingleDraw !== singleDrawSourceRaw,
    "single-draw browser gesture did not produce a material planner transform",
  );
  const singleDrawHistoryAfter = await waitForStudioHistoryDiagnostics(
    page,
    {
      entryCount: singleDrawHistoryBefore.entryCount + 1,
      undoDepth: singleDrawHistoryBefore.undoDepth + 1,
    },
    "single-draw mouseup did not create exactly one history step",
  );
  const singleDrawTransformHistoryEntryDelta =
    singleDrawHistoryAfter.entryCount - singleDrawHistoryBefore.entryCount;
  const singleDrawTransformUndoDepthDelta =
    singleDrawHistoryAfter.undoDepth - singleDrawHistoryBefore.undoDepth;
  const singleDrawTransformed = await waitForSnapshot(
    page,
    "single-draw mouseup did not persist planner-equivalent geometry",
    (snapshot) => drawPlannerGeometryMatches(
      expectedSingleDraw,
      rawElementById<DrawEl>(snapshot, drawElement.id),
    ),
  );
  assertDrawPlannerGeometry(
    expectedSingleDraw,
    rawElementById<DrawEl>(singleDrawTransformed, drawElement.id),
  );
  const singleDrawPlannerGeometryMatched = true;
  await waitForSingleDrawRendererCleanup(
    page,
    drawElement.id,
    "single-draw mouseup left a hidden draft or renderer transform behind",
  );
  const singleDrawRendererCleanupComplete = true;

  const singleDrawUndo = await visible(
    page.getByRole("button", { name: "실행취소", exact: true }),
  );
  invariant(!await singleDrawUndo.isDisabled(), "Undo is disabled after single-draw resize");
  await singleDrawUndo.click();
  const singleDrawUndone = await waitForSnapshot(
    page,
    "single-draw Undo did not restore the pre-transform mixed fixture",
    (snapshot) => sameGeometry(initial, snapshot, fixtureIds),
  );
  const singleDrawUndoRestoredInitial = sameGeometry(
    initial,
    singleDrawUndone,
    fixtureIds,
  );
  await waitForStudioHistoryDiagnostics(
    page,
    {
      entryCount: singleDrawHistoryBefore.entryCount + 1,
      undoDepth: singleDrawHistoryBefore.undoDepth,
    },
    "single-draw Undo did not restore the pre-transform history depth",
  );
  await waitForSingleDrawRendererCleanup(
    page,
    drawElement.id,
    "single-draw Undo left a draft or renderer transform behind",
  );
  return {
    singleDrawLivePresentation,
    singleDrawTerminalLivePresentation,
    singleDrawLiveBackingPixelsObserved,
    singleDrawLiveBackingPixelsReplaced,
    singleDrawLiveBackingPixelsMatchedProxy,
    singleDrawLivePresentationMoved,
    singleDrawLiveAutosaveUnchanged,
    singleDrawLiveHistoryUnchanged,
    singleDrawTransformHistoryEntryDelta,
    singleDrawTransformUndoDepthDelta,
    singleDrawPlannerGeometryMatched,
    singleDrawRendererCleanupComplete,
    singleDrawUndoRestoredInitial,
  };
}
