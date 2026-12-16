import { join } from "node:path";

import { type Browser } from "playwright";

import { createStudioGroupQaContext, closeStudioGroupQaContext } from "./lib/studio-qa-diagnostics.mjs";
import { resolveDurableStudioAutosaveModuleUrl } from "./lib/studio-verify-durable-autosave.mjs";
import { type DesktopAuditResult, STUDIO_UI_LOCALE, collectBrowserErrors, prepareStudioPage, invariant, readLatestSnapshot, SCRATCH, KONVA_DOUBLE_CLICK_WINDOW_MS, assertCanvasPoint, visible, reportBrowserErrors } from "./verify-studio-groups-fixture.mts";
import { activateSelectionTool, waitForWholeGroupSelection, waitForSnapshot, openLayerNavigator, waitForGroupLayerState, findFixtureColorBounds, shiftClick, waitForNoWholeGroupSelection, byId, samePositions, assertAtomicTranslation, sameGeometry, assertUniformResize, groupLayerState } from "./verify-studio-groups-geometry.mts";
import { konvaDocumentPointsToScreen, konvaElementHitAt, waitForGroupResizeHandle } from "./verify-studio-groups-konva.mts";
import { createMixedFixture, auditSingleDrawTransform, dragFromTo, waitForNeutralDrawPreviewTransform, fixtureKonvaTransformStates, waitForFixtureKonvaTransformState } from "./verify-studio-groups-transform.mts";

export async function runDesktopGroupAudit(
  browser: Browser,
  studioUrl: string,
): Promise<DesktopAuditResult> {
  const context = await createStudioGroupQaContext(browser, STUDIO_UI_LOCALE);
  const page = await context.newPage();
  const errors = collectBrowserErrors(page, "desktop-groups", studioUrl);
  const screenshots: string[] = [];

  try {
    await prepareStudioPage(page, studioUrl);
    const { initial } = await createMixedFixture(page);
    const fixtureIds = initial.elements.map((element) => element.id);
    const fixtureTypes = initial.elements.map((element) => element.type).sort();
    invariant(fixtureIds.length === 3, "mixed fixture did not contain exactly three elements");
    const stage = page.locator(".konvajs-content").first();
    const drawElement = initial.elements.find((element) => element.type === "draw");
    invariant(drawElement, "the mixed fixture has no draw member");
    const drawDocumentPoints = Array.from(
      { length: Math.floor(drawElement.points.length / 2) },
      (_, index) => ({
        x: drawElement.points[index * 2]!,
        y: drawElement.points[index * 2 + 1]!,
      }),
    );

    const singleDraw = await auditSingleDrawTransform(
      page, stage, initial, fixtureIds, drawElement, drawDocumentPoints, screenshots,
    );

    await activateSelectionTool(page);
    await page.keyboard.press("Meta+A");
    await waitForWholeGroupSelection(page, 3);
    const groupButton = page.getByRole("button", { name: "선택 요소 그룹화", exact: true });
    if (process.env.TOONSPECTRUM_GROUPS_DEBUG === "1") {
      page.on("pageerror", (error) => {
        console.log(`[groups-debug] pageerror: ${error.message}`);
      });
      page.on("console", (message) => {
        console.log(`[groups-debug] console.${message.type()}: ${message.text()}`);
      });
      await page.evaluate(() => {
        (globalThis as { __studioGroupsDebug?: boolean }).__studioGroupsDebug = true;
      });
    }
    // One deliberate click is the product contract. Retrying hid a stale select-all ref: the
    // visible rail said "3개 선택" while every click still read the previous selection authority.
    await groupButton.click();
    await page.getByRole("button", { name: "선택 그룹 해제", exact: true }).waitFor({
      state: "visible",
      timeout: 3_000,
    });
    if (process.env.TOONSPECTRUM_GROUPS_DEBUG === "1") {
      for (let sample = 0; sample < 12; sample += 1) {
        await page.waitForTimeout(700);
        const snap = await readLatestSnapshot(page).catch(() => null);
        const groupIds = snap
          ? JSON.stringify(snap.elements.map((element) => element.groupId))
          : "read-error";
        let saveBusy = "";
        if (snap && snap.groups.length === 0 && sample >= 1) {
          const bodyText = await page
            .locator("body")
            .innerText()
            .catch(() => "");
          if (bodyText.includes("저장 중에는")) {
            saveBusy = " SAVE-IN-FLIGHT-BANNER";
          }
        }
        console.log(`[groups-debug] t=${(sample + 1) * 0.7}s savedAt=${snap?.savedAt ?? "?"} groups=${JSON.stringify(snap?.groups?.length ?? null)} ids=${groupIds}${saveBusy}`);
      }
    }

    const grouped = await waitForSnapshot(
      page,
      "mixed fixture was not persisted as one group",
      (snapshot) => {
        const groupIds = snapshot.elements.map((element) => element.groupId);
        return snapshot.elements.length === 3
          && snapshot.groups.length === 1
          && typeof groupIds[0] === "string"
          && groupIds.every((groupId) => groupId === groupIds[0]);
      },
    );
    const groupId = grouped.elements[0]?.groupId;
    invariant(groupId, "grouped fixture has no groupId");
    const groupName = grouped.groups.find((group) => group.id === groupId)?.name ?? null;

    await openLayerNavigator(page);
    await waitForGroupLayerState(page, "all");
    // Keep the locator stable while the attribute changes between all/none/partial.
    const groupLayer = page.locator("[data-studio-layer-group-selection]").first();
    const groupLayerRow = groupLayer.locator(':scope > [role="treeitem"]');
    invariant(
      await groupLayerRow.getAttribute("aria-selected") === "true",
      "the completely selected group row is not exposed as aria-selected",
    );
    const groupLayerLabel = await groupLayerRow.getAttribute("aria-label");
    invariant(
      groupLayerLabel?.includes("그룹") === true
      && groupLayerLabel.includes("3개 레이어"),
      `the group row has an incomplete accessible label: ${String(groupLayerLabel)}`,
    );
    const groupLayerShortcuts = await groupLayerRow.getAttribute("aria-keyshortcuts");
    invariant(
      groupLayerShortcuts?.includes("Enter") === true
      && groupLayerShortcuts.includes("Space"),
      `the group row does not expose keyboard selection shortcuts: ${String(groupLayerShortcuts)}`,
    );
    const groupedScreenshot = join(SCRATCH, "studio-group-desktop-created.png");
    await stage.screenshot({ path: groupedScreenshot, animations: "disabled" });
    screenshots.push(groupedScreenshot);

    // A normal member click must select the complete group again after a full deselect.
    await page.keyboard.press("Escape");
    await waitForGroupLayerState(page, "none");
    let imageBounds = await findFixtureColorBounds(page, stage);
    await page.mouse.click(imageBounds.center.x, imageBounds.center.y);
    await waitForWholeGroupSelection(page, 3);
    await waitForGroupLayerState(page, "all");
    // React DOM status and the Konva node listener are committed by separate renderers. Give the
    // canvas bridge one animation frame to install the selection-aware handler before toggling it.
    await page.waitForTimeout(40);
    const canvasClickSelectedWholeGroup = true;

    // Shift-click toggles a top-level group as one PPT/Figma selection unit. It must never
    // leave one child selected merely because the pointer landed on that child. Reuse the
    // deliberately distant draw fixture so the additive modifier reaches Konva's native event
    // without image loading or alpha-hit timing entering the assertion.
    const drawScreenPoints = await konvaDocumentPointsToScreen(page, drawDocumentPoints);
    invariant(
      drawScreenPoints.length === drawDocumentPoints.length,
      "could not project the draw fixture into the current Studio viewport",
    );
    const drawSelectionPoint =
      drawScreenPoints[Math.floor(drawScreenPoints.length / 2)]!;
    const drawHit = await konvaElementHitAt(page, drawSelectionPoint);
    invariant(
      drawHit.elementId === drawElement.id,
      `Shift-click did not hit the draw fixture: ${JSON.stringify(drawHit)}`,
    );
    await shiftClick(page, drawSelectionPoint);
    await waitForNoWholeGroupSelection(page, 3);
    await waitForGroupLayerState(page, "none");
    const shiftClickRemovedWholeGroup = true;
    // The selection overlay and per-node drag contract are reconciled by the Konva renderer after
    // the DOM status rail commits, so the second Shift click must exercise the new unselected
    // node contract rather than an element being replaced mid-contact. It must also read as a
    // second *click*: both clicks land on the same pixel, and Konva coalesces same-target
    // presses inside `Konva.dblClickWindow` (400ms) into a double click, which enters the group
    // instead of re-selecting it. Stay clear of that window.
    await page.waitForTimeout(KONVA_DOUBLE_CLICK_WINDOW_MS + 80);
    const unselectedDrawScreenPoints =
      await konvaDocumentPointsToScreen(page, drawDocumentPoints);
    invariant(
      unselectedDrawScreenPoints.length === drawDocumentPoints.length,
      "could not reproject the draw fixture after removing the group selection",
    );
    const unselectedDrawSelectionPoint =
      unselectedDrawScreenPoints[Math.floor(unselectedDrawScreenPoints.length / 2)]!;
    const restoredDrawHit = await konvaElementHitAt(page, unselectedDrawSelectionPoint);
    invariant(
      restoredDrawHit.elementId === drawElement.id,
      `second Shift-click lost the draw fixture: ${JSON.stringify(restoredDrawHit)}`,
    );
    await shiftClick(page, unselectedDrawSelectionPoint);
    await waitForWholeGroupSelection(page, 3);
    await waitForGroupLayerState(page, "all");
    const shiftClickRestoredWholeGroup = true;

    // The Layer Navigator group row is a direct, accessible whole-group selection target.
    // This follows canvas interaction so Escape still belongs to the canvas before the row
    // deliberately takes keyboard focus.
    await page.keyboard.press("Escape");
    await waitForGroupLayerState(page, "none");
    await groupLayerRow.click();
    await waitForWholeGroupSelection(page, 3);
    await waitForGroupLayerState(page, "all");
    invariant(
      await groupLayerRow.getAttribute("aria-selected") === "true",
      "clicking the Layer Navigator group row did not select the complete group",
    );
    const layerNavigatorRowSelectedWholeGroup = true;

    const selectedScreenshot = join(SCRATCH, "studio-group-desktop-selected.png");
    await stage.screenshot({ path: selectedScreenshot, animations: "disabled" });
    screenshots.push(selectedScreenshot);

    // Group drag must translate draw points and coordinate elements by the same document delta.
    await dragFromTo(
      page,
      imageBounds.center,
      { x: imageBounds.center.x + 58, y: imageBounds.center.y + 34 },
    );
    const moved = await waitForSnapshot(
      page,
      "group drag did not reach autosave",
      (snapshot) =>
        snapshot.elements.length === 3
        && fixtureIds.every((id) => byId(snapshot, id).groupId === groupId)
        && !samePositions(grouped, snapshot, fixtureIds),
    );
    const firstDragDelta = assertAtomicTranslation(grouped, moved, fixtureIds, groupId);
    await waitForNeutralDrawPreviewTransform(
      page,
      drawElement.id,
      "successful group drag left an imperative draw preview transform behind",
    );

    // Escape during a live group drag is a cancellation, not a selection-clear followed by a
    // delayed mouseup commit. Assert both layers of the contract: Konva's imperative preview must
    // return to the exact pre-drag transform while the pointer is still held, and releasing that
    // pointer must not publish a new document snapshot. The following Undo then proves no hidden
    // history entry was inserted by the cancelled gesture.
    imageBounds = await findFixtureColorBounds(page, stage);
    const beforeEscapeDragTransforms =
      await fixtureKonvaTransformStates(page, fixtureIds);
    invariant(
      fixtureIds.every(
        (id) => (beforeEscapeDragTransforms[id]?.length ?? 0) > 0,
      ),
      `could not capture every group member before the Escape drag: `
        + JSON.stringify(beforeEscapeDragTransforms),
    );
    const escapeDragTarget = {
      x: imageBounds.center.x + 52,
      y: imageBounds.center.y + 30,
    };
    await assertCanvasPoint(page, imageBounds.center, "Escape drag start");
    await assertCanvasPoint(page, escapeDragTarget, "Escape drag target");
    await page.mouse.move(imageBounds.center.x, imageBounds.center.y);
    await page.mouse.down();
    await page.mouse.move(escapeDragTarget.x, escapeDragTarget.y, { steps: 14 });
    await waitForFixtureKonvaTransformState(
      page,
      fixtureIds,
      beforeEscapeDragTransforms,
      "different",
      "group drag never produced a live preview before Escape",
    );
    await page.keyboard.press("Escape");
    await waitForFixtureKonvaTransformState(
      page,
      fixtureIds,
      beforeEscapeDragTransforms,
      "equal",
      "Escape did not restore the complete group preview while the pointer was held",
    );
    const escapeCancelledDragPreviewRestored = true;
    await page.mouse.up();
    await page.mouse.move(4, 4);
    await page.waitForTimeout(650);
    const afterEscapeDrag = await readLatestSnapshot(page);
    invariant(afterEscapeDrag, "autosave disappeared after the Escape-cancelled group drag");
    const escapeCancelledDragPersistedUnchanged =
      samePositions(moved, afterEscapeDrag, fixtureIds);
    invariant(
      escapeCancelledDragPersistedUnchanged,
      "Escape-cancelled group drag changed persisted member coordinates after mouseup",
    );
    await waitForWholeGroupSelection(page, 3);

    // One Undo must restore every member while preserving the group relationship.
    const undo = await visible(page.getByRole("button", { name: "실행취소", exact: true }));
    invariant(!await undo.isDisabled(), "Undo is disabled after a group drag");
    await undo.click();
    const undone = await waitForSnapshot(
      page,
      "one Undo did not restore the complete group",
      (snapshot) =>
        fixtureIds.every((id) => byId(snapshot, id).groupId === groupId)
        && samePositions(grouped, snapshot, fixtureIds),
    );
    const undoRestoredAllMembers = samePositions(grouped, undone, fixtureIds);
    const escapeCancelledDragUndoStackUnchanged = undoRestoredAllMembers;
    await waitForNeutralDrawPreviewTransform(
      page,
      drawElement.id,
      "group drag Undo restored the model but not the draw node transform",
    );

    // A dedicated corner Transformer must resize the mixed draw + text + PNG group as one
    // positive uniform affine unit. The assertion reads the persisted model, not just pixels:
    // every draw point and every coordinate/size field must share one scale and one offset.
    const resizeHandle = await waitForGroupResizeHandle(page, true);
    invariant(
      resizeHandle.point
        && resizeHandle.cornerName?.split(/\s+/u).includes("bottom-right") === true,
      `the visible group Transformer has no bottom-right corner: ${JSON.stringify(resizeHandle)}`,
    );
    const resizeHit = await konvaElementHitAt(page, resizeHandle.point);
    invariant(
      resizeHit.ancestry.some((entry) => entry.includes("bottom-right"))
        && resizeHit.ancestry.some((entry) =>
          entry.includes("studio-group-uniform-resize-transformer")
        ),
      `the group resize corner is not pointer-addressable: `
        + `${JSON.stringify({ resizeHandle, resizeHit })}`,
    );
    const stageBoxBeforeResize = await stage.boundingBox();
    invariant(stageBoxBeforeResize, "could not measure the stage for group resize");
    const resizeTarget = {
      x: Math.min(
        resizeHandle.point.x + 72,
        stageBoxBeforeResize.x + stageBoxBeforeResize.width - 14,
      ),
      y: Math.min(
        resizeHandle.point.y + 72,
        stageBoxBeforeResize.y + stageBoxBeforeResize.height - 14,
      ),
    };
    invariant(
      resizeTarget.x - resizeHandle.point.x >= 36
        && resizeTarget.y - resizeHandle.point.y >= 36,
      `the visible canvas has insufficient room for a material corner resize: `
        + `${JSON.stringify({ from: resizeHandle.point, to: resizeTarget, stageBoxBeforeResize })}`,
    );
    await dragFromTo(page, resizeHandle.point, resizeTarget, 18);
    const resized = await waitForSnapshot(
      page,
      "corner Transformer resize did not reach autosave",
      (snapshot) =>
        fixtureIds.every((id) => byId(snapshot, id).groupId === groupId)
        && !sameGeometry(undone, snapshot, fixtureIds),
    );
    const uniformResize = assertUniformResize(undone, resized, fixtureIds, groupId);
    const uniformResizeTransformedAllMembers = true;
    await waitForNeutralDrawPreviewTransform(
      page,
      drawElement.id,
      "group corner resize left an imperative draw transform behind",
    );
    await waitForWholeGroupSelection(page, 3);
    await waitForGroupResizeHandle(page, true);
    const resizedScreenshot = join(SCRATCH, "studio-group-desktop-resized.png");
    await stage.screenshot({ path: resizedScreenshot, animations: "disabled" });
    screenshots.push(resizedScreenshot);

    invariant(!await undo.isDisabled(), "Undo is disabled after a group corner resize");
    await undo.click();
    const resizeUndone = await waitForSnapshot(
      page,
      "one Undo did not restore all group resize geometry",
      (snapshot) =>
        fixtureIds.every((id) => byId(snapshot, id).groupId === groupId)
        && sameGeometry(undone, snapshot, fixtureIds),
    );
    const resizeUndoRestoredAllMembers =
      sameGeometry(undone, resizeUndone, fixtureIds);
    await waitForNeutralDrawPreviewTransform(
      page,
      drawElement.id,
      "group resize Undo restored the model but not the draw node transform",
    );
    const drawPreviewTransformNeutral = true;
    await waitForGroupResizeHandle(page, true);

    // Complete-group lock blocks the identical drag; unlock restores atomic movement.
    imageBounds = await findFixtureColorBounds(page, stage);
    await waitForWholeGroupSelection(page, 3);
    await page.getByRole("button", { name: "선택 잠금", exact: true }).click();
    const locked = await waitForSnapshot(
      page,
      "group lock was not persisted",
      (snapshot) => snapshot.groups.some((group) => group.id === groupId && group.locked),
    );
    const hiddenResizeHandle = await waitForGroupResizeHandle(page, false);
    const lockedGroupResizeHandleHidden =
      !hiddenResizeHandle.transformerVisible
      && hiddenResizeHandle.attachedNodeCount === 0
      && hiddenResizeHandle.point === null;
    invariant(
      lockedGroupResizeHandleHidden,
      `a locked group still exposes a resize handle: ${JSON.stringify(hiddenResizeHandle)}`,
    );
    const lockedScreenshot = join(SCRATCH, "studio-group-desktop-locked.png");
    await stage.screenshot({ path: lockedScreenshot, animations: "disabled" });
    screenshots.push(lockedScreenshot);
    const groupLockButton = groupLayerRow.locator('button[aria-pressed="true"]');
    await groupLockButton.waitFor({ state: "visible" });
    invariant(
      (await groupLockButton.getAttribute("aria-label"))?.endsWith("그룹 잠금 해제") === true,
      "the locked Layer Navigator group does not expose an accessible unlock action",
    );
    await dragFromTo(
      page,
      imageBounds.center,
      { x: imageBounds.center.x + 46, y: imageBounds.center.y + 28 },
    );
    await page.waitForTimeout(500);
    const afterLockedDrag = await readLatestSnapshot(page);
    invariant(afterLockedDrag, "autosave disappeared after locked drag");
    const lockedDragUnchanged = samePositions(locked, afterLockedDrag, fixtureIds);
    invariant(lockedDragUnchanged, "a locked group moved from a canvas drag");

    await page.getByRole("button", { name: "선택 잠금 해제", exact: true }).click();
    const unlocked = await waitForSnapshot(
      page,
      "group unlock was not persisted",
      (snapshot) => snapshot.groups.some((group) => group.id === groupId && !group.locked),
    );
    const groupUnlockButton = groupLayerRow.locator('button[aria-pressed="false"]');
    await groupUnlockButton.waitFor({ state: "visible" });
    invariant(
      (await groupUnlockButton.getAttribute("aria-label"))?.endsWith("그룹 잠금") === true,
      "the unlocked Layer Navigator group does not expose an accessible lock action",
    );
    const layerNavigatorGroupLockAccessible = true;
    await waitForGroupResizeHandle(page, true);
    imageBounds = await findFixtureColorBounds(page, stage);
    await dragFromTo(
      page,
      imageBounds.center,
      { x: imageBounds.center.x + 44, y: imageBounds.center.y - 30 },
    );
    const movedAfterUnlock = await waitForSnapshot(
      page,
      "unlocked group did not move",
      (snapshot) =>
        fixtureIds.every((id) => byId(snapshot, id).groupId === groupId)
        && !samePositions(unlocked, snapshot, fixtureIds),
    );
    const unlockedDragDelta =
      assertAtomicTranslation(unlocked, movedAfterUnlock, fixtureIds, groupId);
    await (await visible(page.getByRole("button", { name: "실행취소", exact: true }))).click();
    await waitForSnapshot(
      page,
      "Undo did not restore the unlocked group drag",
      (snapshot) => samePositions(unlocked, snapshot, fixtureIds),
    );

    // Double-click enters the group; Escape returns to the complete group selection.
    imageBounds = await findFixtureColorBounds(page, stage);
    await page.mouse.dblclick(imageBounds.center.x, imageBounds.center.y, { delay: 70 });
    await waitForGroupLayerState(page, "partial");
    const doubleClickEnteredGroup =
      await groupLayerState(page) === "partial"
      && !await page.locator('[data-studio-canvas-status-rail]')
        .getByText("3개 선택", { exact: true })
        .isVisible()
        .catch(() => false);
    invariant(doubleClickEnteredGroup, "double-click did not enter the selected group");
    await page.keyboard.press("Escape");
    await waitForWholeGroupSelection(page, 3);
    await waitForGroupLayerState(page, "all");
    const escapeRestoredWholeGroup = true;

    const enteredScreenshot = join(SCRATCH, "studio-group-desktop-enter-exit.png");
    await stage.screenshot({ path: enteredScreenshot, animations: "disabled" });
    screenshots.push(enteredScreenshot);

    // A marquee touching only the distant draw member must expand to the whole group.
    await page.keyboard.press("Escape");
    await waitForGroupLayerState(page, "none");
    const marqueeDrawScreenPoints =
      await konvaDocumentPointsToScreen(page, drawDocumentPoints);
    invariant(
      marqueeDrawScreenPoints.length === drawDocumentPoints.length,
      "could not project the draw fixture for marquee selection",
    );
    const marqueeStart = {
      x: Math.min(...marqueeDrawScreenPoints.map((point) => point.x)) - 18,
      y: Math.min(...marqueeDrawScreenPoints.map((point) => point.y)) - 18,
    };
    const marqueeEnd = {
      x: Math.max(...marqueeDrawScreenPoints.map((point) => point.x)) + 18,
      y: Math.max(...marqueeDrawScreenPoints.map((point) => point.y)) + 18,
    };
    await dragFromTo(page, marqueeStart, marqueeEnd, 10);
    await waitForWholeGroupSelection(page, 3);
    await waitForGroupLayerState(page, "all");
    const marqueeSelectedWholeGroup = true;

    const marqueeScreenshot = join(SCRATCH, "studio-group-desktop-marquee.png");
    await stage.screenshot({ path: marqueeScreenshot, animations: "disabled" });
    screenshots.push(marqueeScreenshot);

    // Context-clicking one member must keep the same whole-group selection unit.
    await page.keyboard.press("Escape");
    await waitForGroupLayerState(page, "none");
    imageBounds = await findFixtureColorBounds(page, stage);
    await page.mouse.click(imageBounds.center.x, imageBounds.center.y, { button: "right" });
    await page.locator('[data-studio-canvas-context-menu="true"]').waitFor({
      state: "visible",
    });
    await waitForWholeGroupSelection(page, 3);
    await waitForGroupLayerState(page, "all");
    const rightClickSelectedWholeGroup = true;
    await page.mouse.click(8, 8);

    const finalSnapshot = await readLatestSnapshot(page);
    invariant(finalSnapshot, "final grouped autosave is missing");
    invariant(
      fixtureIds.every((id) => byId(finalSnapshot, id).groupId === groupId),
      "a browser selection scenario broke the persisted group relationship",
    );

    reportBrowserErrors(errors);
    const errorCount = errors.messages.length + errors.failedResponses.length;
    invariant(errorCount === 0, `desktop group audit recorded ${errorCount} browser errors`);
    const storageState = await context.storageState();
    const durableAutosaveModuleUrl = await resolveDurableStudioAutosaveModuleUrl(page);
    return {
      evidence: {
        fixtureIds,
        fixtureTypes,
        ...singleDraw,
        groupId,
        groupName,
        firstDragDelta,
        unlockedDragDelta,
        uniformResizeScale: uniformResize.scale,
        uniformResizeOffset: uniformResize.offset,
        uniformResizeTransformedAllMembers,
        resizeUndoRestoredAllMembers,
        lockedGroupResizeHandleHidden,
        drawPreviewTransformNeutral,
        escapeCancelledDragPreviewRestored,
        escapeCancelledDragPersistedUnchanged,
        escapeCancelledDragUndoStackUnchanged,
        lockedDragUnchanged,
        undoRestoredAllMembers,
        canvasClickSelectedWholeGroup,
        shiftClickRemovedWholeGroup,
        shiftClickRestoredWholeGroup,
        layerNavigatorRowSelectedWholeGroup,
        layerNavigatorGroupLockAccessible,
        doubleClickEnteredGroup,
        escapeRestoredWholeGroup,
        marqueeSelectedWholeGroup,
        rightClickSelectedWholeGroup,
        screenshots,
        errorCount,
      },
      storageState,
      durableAutosaveRaw: finalSnapshot.raw,
      durableAutosaveModuleUrl,
    };
  } finally {
    await closeStudioGroupQaContext(context, join(SCRATCH, "diagnostic-events.json"));
  }
}
