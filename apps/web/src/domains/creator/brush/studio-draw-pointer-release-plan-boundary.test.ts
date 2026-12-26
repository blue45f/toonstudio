import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  readStudioCuttoonEditorHostSource,
  readStudioCuttoonEditorSource,
} from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

interface ModuleFacts {
  imports: string[];
  source: string;
}

function moduleFacts(fileName: string): ModuleFacts {
  const fileUrl = new URL(fileName, import.meta.url);
  const rawSource = fileUrl.pathname.endsWith("/StudioCuttoonEditorHost.tsx")
    ? readStudioCuttoonEditorHostSource("host-relative")
    : readFileSync(fileUrl, "utf8");
  const source = fileName.endsWith("StudioPage.tsx") || fileName.endsWith("StudioCuttoonEditorHost.tsx")
    ? readStudioCuttoonEditorSource()
    : rawSource;
  const file = ts.createSourceFile(
    fileUrl.pathname,
    rawSource,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const imports: string[] = [];
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.push(statement.moduleSpecifier.text);
    }
  }
  return { imports, source };
}

function expectTokenOrder(value: string, tokens: readonly string[]): void {
  let cursor = -1;
  for (const token of tokens) {
    const index = value.indexOf(token, cursor + 1);
    expect(index, `missing or out-of-order token: ${token}`).toBeGreaterThan(cursor);
    cursor = index;
  }
}

describe("studio draw pointer-release planning ownership boundary", () => {
  it("keeps the planner pure and free of pointer, renderer, collaboration, and history I/O", () => {
    const planner = moduleFacts("./studio-draw-pointer-release-plan.ts");

    expect(planner.imports).toEqual([
      "./brush",
      "../workspace/pixel-pencil",
      "../workspace/quickshape-release-promotion",
      "./studio-draw-completion",
      "../studio-element-model",
      "../workspace/smart-shape-brush-effect",
    ]);
    expect(planner.source).not.toMatch(/from\s+["'](?:react|konva|react-konva)/u);
    expect(planner.source).not.toMatch(
      /\b(?:window|document|globalThis|PointerEvent|MouseEvent|TouchEvent|CanvasRenderingContext2D)\b/u
    );
    for (const pageOwnedAction of [
      "drawingRef",
      "studioCrdt",
      "appendStrokeSamples(",
      "deleteStroke(",
      "queueDeferredStrokeCommit(",
      "commit(",
      "draftPreviewStoreRef",
      "liveInkOverlayRendererRef",
      "webGpuCanvasHandleRef",
      "pendingStrokeCommitsRef",
      "announceDrawingShortcut(",
      "setError(",
    ]) {
      expect(planner.source).not.toContain(pageOwnedAction);
    }
    expect(planner.source.split("\n").length).toBeLessThanOrEqual(180);
  });

  it("leaves release capture, CRDT sealing, surfaces, commit recovery, and cleanup in StudioPage", () => {
    const page = moduleFacts("../StudioCuttoonEditorHost.tsx").source;
    const start = page.indexOf("function finishDrawingPointer");
    const end = page.indexOf("return finishDrawingPointer;", start);
    const finish = page.slice(start, end);
    const sealStart = page.indexOf("function sealStudioDrawReleaseInput");
    const sealEnd = page.indexOf("function finishStudioSpecialistStroke", sealStart);
    const sealInput = page.slice(sealStart, sealEnd);
    const specialistEnd = page.indexOf("function finishDrawingPointer", sealEnd);
    const specialistRelease = page.slice(sealEnd, specialistEnd);

    expect(page).toMatch(/from ["'].*brush\/studio-draw-pointer-release-plan["']/);
    expect(finish).toContain("planStudioDrawPointerRelease({");
    expect(finish).not.toContain("promoteFreehandQuickShapeOnRelease(");
    expect(finish).not.toContain("smoothStrokePoints(");
    expect(finish).not.toContain("isStudioImmediateFreehandCommit(");
    expect(finish).not.toContain("let finished = drawingRef.current");
    // Pending-admission preservation added the fail-closed release branch. Keep a bounded ratchet
    // so recovery logic remains owned here without allowing the pointerup function to grow freely.
    expect(finish.split("\n").length).toBeLessThanOrEqual(440);
    expect(sealStart).toBeGreaterThan(-1);
    expectTokenOrder(sealInput, [
      "updateActiveShapeEndpoint(stage, pointerEvent, false)",
      "consumeFreehandPointerBatch(stage, pointerEvent, false",
      'transitionFixedRateStrokeFilter(fixedRateState, { type: "release" })',
      "if (gpuLiveInkPinnedRef.current) gpuUncorrectedReleaseStroke = drawingRef.current",
      "drawingRef.current = planStudioPointerReleaseLiftTail({",
      "h.pendingStrokeAdmissionRef.current.update(drawingRef.current)",
      "return drawingRef.current",
      "const releaseSource = gpuUncorrectedReleaseStroke ?? drawingRef.current",
      "appendDrawingCrdtSampleSuffix(releaseSource, crdtReleaseSampleStart)",
      "sealCausalPostCorrectionState(drawingRef.current)",
      "authoritativeLiveStroke = gpuUncorrectedReleaseStroke ?? (drawingRef.current as DrawEl)",
      "flushDirectLiveDraftNow(authoritativeLiveStroke)",
    ]);
    expect(specialistRelease).toContain("finishStudioLivingInkStroke(livingInkStroke, finished)");
    expect(specialistRelease).toContain("finishStudioHokusaiLiveStroke(hokusaiStroke, finished)");

    expectTokenOrder(finish, [
      "stopFixedRateStrokePump()",
      "authoritativeLiveStroke = sealStudioDrawReleaseInput(",
      "isCompleteStudioDrawOp(drawingRef.current)",
      "const overlayRenderer = liveInkOverlayRendererRef.current",
      "planStudioDrawPointerRelease({",
      // The announcement is localized at runtime; retain its ownership and ordering without
      // coupling the release boundary to one language or the old literal interpolation.
      "if (releasePlan.quickShapeAnnouncementKind)",
      "announceDrawingShortcut(",
      "shownQuickShapeLabel(QUICKSHAPE_KIND_LABELS[kind] ?? kind)",
      "finishStudioSpecialistStroke(finished)",
      'releasePlan.commitMode === "deferred"',
      "queueDeferredStrokeCommit(finished)",
      "const committed = commit(committedElements, layerPatch, activePage.id)",
      "restorePendingStrokeCommits({",
      "studioCrdtDocumentRef.current?.deleteStroke(drawingRef.current.id)",
      "finally {",
      "releaseDrawingPointerSession()",
      "clearDraftPreview({ preserveInkForDeferredCommit: deferInkCleanup })",
      "reauthorLastSettledFromDocumentPoints",
      "liveBrushPressureSamplesFor(releaseAuthoritativeStroke)",
      "endLiveResourceEdit()",
      "restoreStrandedDeferredStrokeCommitTimer()",
    ]);
    const timerRestoreStart = page.indexOf("function restoreStrandedDeferredStrokeCommitTimer");
    expect(timerRestoreStart).toBeGreaterThan(-1);
    expectTokenOrder(page.slice(timerRestoreStart, start), [
      "if (!strandedBatch || strandedBatch.timer !== null) return",
      "strandedBatch.timer = globalThis.setTimeout(",
      "if (!current) return",
      "if (drawingRef.current)",
      "current.timer = globalThis.setTimeout(",
      "flushPendingStrokeCommitsRef.current()",
    ]);
    // Reauthor must feed alias-mapped live pressures, not raw DrawEl.pressures — otherwise
    // fineliner/marker strokes flash a different dab radius at stroke complete.
    const reauthorCall = finish.slice(
      finish.indexOf("reauthorLastSettledFromDocumentPoints")
    );
    expect(reauthorCall).toContain("liveBrushPressureSamplesFor(releaseAuthoritativeStroke)");
    expect(reauthorCall).not.toContain("pressures: releaseAuthoritativeStroke.pressures");
  });

  it("keeps a short Living Ink stroke hidden until its own receipt without a vector substitute", () => {
    const page = moduleFacts("../StudioCuttoonEditorHost.tsx").source;
    const failStart = page.indexOf("function failStudioLivingInkStroke");
    const discardStart = page.indexOf("function discardStudioLivingInkStroke", failStart);
    const discardEnd = page.indexOf("function armStudioLivingInkCanonicalHandoffTimeout", discardStart);
    const clearStart = page.indexOf("function clearStudioLivingInkRetainedDraftPixels(\n");
    const releaseStart = page.indexOf("function releaseStudioLivingInkPresentation(expectedToken", clearStart);
    const releaseEnd = page.indexOf("function beginStudioLivingInkStroke", releaseStart);
    const finishStart = page.indexOf("function finishDrawingPointer");
    const finishEnd = page.indexOf("return finishDrawingPointer;", finishStart);

    expect(clearStart).toBeGreaterThan(-1);
    expect(failStart).toBeGreaterThan(-1);
    expect(discardStart).toBeGreaterThan(failStart);
    expect(discardEnd).toBeGreaterThan(discardStart);
    expect(releaseStart).toBeGreaterThan(clearStart);
    expect(releaseEnd).toBeGreaterThan(releaseStart);
    expect(finishEnd).toBeGreaterThan(finishStart);

    const clearShadow = page.slice(clearStart, releaseStart);
    const discardStroke = page.slice(discardStart, discardEnd);
    const releasePresentation = page.slice(releaseStart, releaseEnd);
    const finishPointer = page.slice(finishStart, finishEnd);

    expectTokenOrder(clearShadow, [
      "liveDraftVisualRef.current?.id === state.strokeId",
      "liveDraftVisualRef.current = null",
      "liveDraftPendingRef.current = null",
      "liveDraftDirectRef.current = false",
    ]);
    expectTokenOrder(discardStroke, [
      "livingInkOverlaySurfaceRef.current?.renderer.clear()",
      "clearStudioLivingInkRetainedDraftPixels(state)",
      "livingInkStrokeRef.current = null",
    ]);
    expectTokenOrder(releasePresentation, [
      'if (!handoff || handoff.kind === "stroke")',
      "const state = livingInkStrokeRef.current",
      "if (state) clearStudioLivingInkRetainedDraftPixels(state)",
      "livingInkStrokeRef.current = null",
    ]);
    expect(finishPointer).toContain(
      "pointer-up never restores a Konva vector shadow",
    );
    expect(finishPointer).not.toContain("showStudioLivingInkVectorShadow(");
    expect(page).not.toContain("function showStudioLivingInkVectorShadow(");
    const liveFlush = page.slice(
      page.indexOf("const flushDirectLiveDraft ="),
      page.indexOf("const flushDirectLiveDraftNow ="),
    );
    expect(liveFlush).toContain("liveDraftVisualRef.current = null;");
    expect(liveFlush).not.toContain("studioLivingInkVectorShadowElement");
  });
});
