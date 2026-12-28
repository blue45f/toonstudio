import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const studioPageSource = readStudioCuttoonEditorSource();
const studioCanvasViewportSource = readFileSync(
  new URL("./StudioCanvasViewport.tsx", import.meta.url),
  "utf8",
);
const studioCanvasViewportInteractionSource = readFileSync(
  new URL("./studio-canvas-viewport-interaction.ts", import.meta.url),
  "utf8",
);
const studioCanvasViewportStageHostSource = readFileSync(
  new URL("./StudioCanvasViewportStageHost.tsx", import.meta.url),
  "utf8",
);
const studioCanvasViewportToolLayersSource = readFileSync(
  new URL("./StudioCanvasViewportToolLayers.tsx", import.meta.url),
  "utf8",
);
const studioCanvasViewportDocumentLayerSource = readFileSync(
  new URL("./StudioCanvasViewportDocumentLayer.tsx", import.meta.url),
  "utf8",
);
const studioCanvasViewportDomOverlaysSource = readFileSync(
  new URL("./StudioCanvasViewportDomOverlays.tsx", import.meta.url),
  "utf8",
);
// 스튜디오 전용 규칙의 정본은 studio-route.css다(globals.css 머리말 정책 — 스튜디오 규칙은
// 그쪽에만 두고 스튜디오 라우트 청크에서만 로드한다). 댓글 배치 커서 규칙도 거기에 있다.
const studioRouteCssSource = readFileSync(
  new URL("../../../shared/styles/studio-route.css", import.meta.url),
  "utf8",
);
const perspectiveSource = readFileSync(new URL("../drawing/StudioPerspectiveOverlay.tsx", import.meta.url), "utf8");
const isometricSource = readFileSync(new URL("../workspace/StudioIsometricGridOverlay.tsx", import.meta.url), "utf8");
const guideSource = readFileSync(new URL("./StudioCanvasGuideLayers.tsx", import.meta.url), "utf8");

function studioPageSourceBetween(startMarker: string, endMarker: string): string {
  const start = studioPageSource.indexOf(startMarker);
  const end = studioPageSource.indexOf(endMarker, start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return studioPageSource.slice(start, end);
}

describe("Studio canvas cursor integration boundary", () => {
  it("projects pan cursors to the workspace and precision cursors only to the paper", () => {
    expect(studioCanvasViewportInteractionSource).toContain(
      "studioCanvasViewportCursorClassName(canvasCursorInput)",
    );
    expect(studioCanvasViewportInteractionSource).toContain("studioCanvasCursorClassName(canvasCursorInput)");
    expect(studioCanvasViewportStageHostSource).toContain(
      "data-studio-comment-placement-active={commentPinArmed",
    );
    expect(studioCanvasViewportSource).toContain(
      "data-studio-viewport-cursor={viewportCursorClassName",
    );
    expect(studioCanvasViewportStageHostSource).toContain(
      "data-studio-canvas-cursor={canvasCursorClassName",
    );
    expect(studioCanvasViewportStageHostSource).toContain("studioEraserLatchActive");
    expect(studioRouteCssSource).toContain('[data-studio-eraser-latch="true"]');
  });

  it("wires saved brush cursor preferences to a renderer-specific contact cursor", () => {
    const authoritativeMove = studioPageSourceBetween(
      "onAuthoritativeMove: (pointerEvent) => {",
      "onRawPreviewMove: (pointerEvent) => {",
    );
    const rawUpdate = studioPageSourceBetween(
      "onRawPreviewMove: (pointerEvent) => {",
      "onDiscard: () => {",
    );
    const cursorRenderer = studioPageSourceBetween(
      "function drawBrushCursorLayer(deferToFrame: boolean)",
      "function hideStrokeGuide(deferToFrame = false)",
    );
    const snapshot = authoritativeMove.indexOf(
      "const pointerMapperCache = stagePointerFrameMapperCacheRef.current;",
    );
    const mapper = authoritativeMove.indexOf(
      "pointerMapperCache.mapperFor(stage).pointFor(pointerEvent)",
    );
    const contactPoint = authoritativeMove.indexOf(
      "const contactPoint = pointerMapperCache.mapperFor(stage).pointFor(pointerEvent);",
    );
    const consume = authoritativeMove.indexOf("consumeFreehandPointerBatch(");
    const cursor = authoritativeMove.indexOf(
      "updateBrushCursor(stage, pointerEvent, contactPoint, true);",
    );

    expect(studioCanvasViewportInteractionSource).toContain(
      "const brushCursorStyle = appSettings.general.brushCursorStyle"
    );
    expect(studioCanvasViewportToolLayersSource).toContain('brushCursorStyle !== "none"');
    expect(studioCanvasViewportToolLayersSource).toContain("<StudioBrushCursor");
    expect(studioCanvasViewportToolLayersSource).toContain(
      "brushId={drawMode === \"eraser\" && !eraserPresetActive ? \"eraser\" : brush}",
    );
    expect(studioCanvasViewportToolLayersSource).toContain(
      'drawMode === "pen" || lowDensityEraserActive',
    );
    expect(studioCanvasViewportInteractionSource).toContain(
      'resolveStudioBrushPresetOperation(brush) === "erase"',
    );
    expect(studioCanvasViewportDocumentLayerSource).toContain(
      '!isStudioBrushEraserAliasId(liveEl.brush)',
    );
    expect(snapshot).toBeGreaterThanOrEqual(0);
    expect(consume).toBeGreaterThanOrEqual(0);
    expect(snapshot).toBeGreaterThan(consume);
    expect(mapper).toBeGreaterThanOrEqual(snapshot);
    expect(contactPoint).toBe(mapper - "const contactPoint = ".length);
    expect(cursor).toBeGreaterThan(mapper);
    expect(authoritativeMove).toContain("if (!consumeFreehandPointerBatch(");
    expect(authoritativeMove.match(/pointerMapperCache\.mapperFor\(stage\)/gu)).toHaveLength(1);
    expect(authoritativeMove.match(/\.pointFor\(pointerEvent\)/gu)).toHaveLength(1);
    expect(rawUpdate.match(/pointerMapperCache\.mapperFor\(stage\)/gu)).toHaveLength(1);
    expect(rawUpdate.match(/coordinateMapper\.pointFor\(pointerEvent\)/gu)).toHaveLength(1);
    expect(studioPageSource).toContain("acquireStudioStagePointerFrameMapperCache(");
    expect(studioPageSource).toContain("mapperCacheLease.release();");
    expect(studioPageSource).toContain("stagePointerFrameMapperCacheRef.current?.invalidate();");
    expect(studioPageSource).not.toContain("stagePointerFrameMapperCacheRef.current?.dispose();");
    expect(rawUpdate).toContain("replaceStudioRawPenInkPreview(rawState, {");
    expect(rawUpdate).toContain("rawTransition.predictionSurface");
    expect(rawUpdate).toContain("updateBrushCursor(stage, pointerEvent, contactPoint, true);");
    expect(rawUpdate).not.toContain("consumeFreehandPointerBatch(");
    expect(rawUpdate).not.toContain("drawingRef.current =");
    expect(rawUpdate).not.toContain("appendDrawingCrdtSampleSuffix(");
    expect(rawUpdate).not.toContain("scheduleDraft(");
    expect(studioCanvasViewportDomOverlaysSource).toContain(
      "transientPenInkSurfaceEnabled && webGpuViewportSurface",
    );
    expect(studioPageSource).toContain(
      "transientPenInkSurfaceEnabled={STUDIO_TRANSIENT_PEN_INK_SURFACE_ENABLED}",
    );
    expect(cursorRenderer).toContain("if (brushCursorDrawRafRef.current !== null) return;");
    expect(cursorRenderer).toContain("globalThis.requestAnimationFrame(() => {");
    expect(cursorRenderer.match(/paintBrushCursorLayer\(\);/gu)).toHaveLength(2);
    expect(studioPageSource).toMatch(/layer\.drawScene\(\);[\s\S]*?const isCursorVisible = cursor\?\.isVisible\?\.\(\) === true;[\s\S]*?cursorCanvas\.toggleAttribute\?\.\("data-studio-brush-cursor-visible", isCursorVisible\);[\s\S]*?cursorParent\.toggleAttribute\?\.\("data-studio-brush-cursor-visible", isCursorVisible\);/u);
    expect(studioRouteCssSource).toContain(
      '[data-studio-canvas-cursor="crosshair"] .konvajs-content[data-studio-brush-cursor-visible]',
    );
    expect(studioPageSource).toContain("drawBrushCursorLayer(deferToFrame);");
    expect(studioPageSource).toContain("if (nativeFreehandMoveOwnsStage) return;");
    expect(studioPageSource).not.toContain("nativeFreehandMoveOwnsCursor");
    expect(studioPageSource).not.toContain("Hide the hover-only size preview");
  });

  it("shows the comment cursor only while the resolved paper cursor is a usable crosshair", () => {
    expect(studioRouteCssSource).toContain('@media (pointer: fine)');
    expect(studioRouteCssSource).toContain(
      '[data-studio-comment-placement-active="true"][data-studio-canvas-cursor="crosshair"] canvas'
    );
    expect(studioRouteCssSource).toContain('9 9, crosshair !important');
  });

  it.each([
    ["tool-select", 'activatePrimaryCanvasTool("select");'],
    // Draw tools go through a thin wrapper that also surfaces properties.
    ["tool-pen", 'activateDrawToolWithProperties("pen");'],
    ["tool-eraser", 'activateDrawToolWithProperties("eraser");'],
    ["tool-pixel", 'activateDrawToolWithProperties("pixel");'],
  ])(
    "routes the %s shortcut through the stroke-safe primary tool transition",
    (shortcut, expectedTransition) => {
      const shortcutStart = studioPageSource.indexOf(`matchStudioShortcut(sc["${shortcut}"], e)`);
      expect(shortcutStart).toBeGreaterThan(-1);
      const shortcutBlock = studioPageSource.slice(shortcutStart, shortcutStart + 360);
      expect(shortcutBlock).toContain(expectedTransition);
      expect(shortcutBlock).not.toContain("setTool(");
    }
  );

  it("keeps transient disarm inside the shared primary tool transition", () => {
    const transition = studioPageSourceBetween(
      "function activatePrimaryCanvasTool(\n",
      "function activateDrawToolWithProperties(",
    );

    expect(transition).toContain("executeStudioPrimaryCanvasToolTransition(");
    expect(transition).toContain("cancelActiveStroke: discardDrawingPointerSession,");
    expect(transition).toContain("disarm: disarmAllPixelTools,");
    expect(transition).not.toContain("openInspectorRoute(");
    expect(studioPageSource).toContain(
      "activatePrimaryCanvasTool(\"draw\", nextDrawMode);",
    );
  });

  it("lets guide handles restore the inherited mode cursor after hover", () => {
    for (const source of [perspectiveSource, isometricSource, guideSource]) {
      expect(source).not.toContain('style.cursor = "default"');
      expect(source).toContain('style.cursor = ""');
    }
  });

  it("드로잉 중 이중 원형 포인터가 겹치지 않도록 단일 Konva 브러시 커서 권위와 입자 전용 VFX 오버레이 경계를 강제한다", () => {
    const canvasColumnSource = readFileSync(
      new URL("../studio-cuttoon-editor/StudioCuttoonEditorCanvasColumn.tsx", import.meta.url),
      "utf8",
    );
    const retouchMoveSource = readFileSync(
      new URL("../studio-cuttoon-editor/studio-cuttoon-stage-pointers-move-retouch.ts", import.meta.url),
      "utf8",
    );

    // 1) 정렬되지 않은 컬럼 컨테이너에는 Nib VFX 오버레이를 직접 마운트하지 않는다
    expect(canvasColumnSource).not.toContain("<LazyStudioNibTactileVfxOverlay");
    // 2) Edge quick sliders는 Konva StudioBrushCursor와 겹치는 DOM 원형 호버 커서를 끈다
    expect(canvasColumnSource).toContain("showStylusHoverCursor={false}");
    // 3) 문서 표면 박스 내부의 Nib VFX 오버레이는 showNibCursor={false} + documentScale={effScale}로 입자만 렌더한다
    expect(studioCanvasViewportDomOverlaysSource).toContain("<StudioNibTactileVfxOverlay");
    expect(studioCanvasViewportDomOverlaysSource).toContain("showNibCursor={false}");
    expect(studioCanvasViewportDomOverlaysSource).toContain("documentScale={effScale}");
    // 4) 리터치/마스크 원형 커서가 무장된 동안 StudioBrushCursor는 숨겨 단일 원형 포인터를 보장한다
    expect(studioCanvasViewportToolLayersSource).toContain("const retouchOrMaskCursorArmed =");
    expect(studioCanvasViewportToolLayersSource).toContain("&& !retouchOrMaskCursorArmed");
    expect(retouchMoveSource).toContain("api.hideBrushCursor(true)");
  });
});
