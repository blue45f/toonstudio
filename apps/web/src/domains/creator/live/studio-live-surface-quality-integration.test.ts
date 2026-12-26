import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { readStudioCanvasViewportStack } from "../canvas/read-studio-canvas-viewport-stack";



function source(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function liveSurfaceStartSource(): string {
  const host = readStudioCuttoonEditorHostSource("host-relative");
  expect(host).toContain('import { bindStudioDrawLiveSurfaces } from "./studio-cuttoon-editor/studio-live-surface-start"');
  expect(host).toContain("const beginStudioDrawLiveSurfaces = bindStudioDrawLiveSurfaces({");
  expect(host).toContain("    beginStudioDrawLiveSurfaces,");
  expect(source("../studio-cuttoon-editor/studio-cuttoon-stage-pointers-down-draw.ts"))
    .toContain("if (!beginStudioDrawLiveSurfaces(next, pointerSample, strokeOrigin, {");
  return source("../studio-cuttoon-editor/studio-live-surface-start.ts");
}

describe("Studio native live-surface quality integration", () => {
  it("lets only a native-DPR Canvas overlay with a successful begin own the draft", () => {
    const page = readStudioCuttoonEditorHostSource("host-relative");
    const surfaceStart = liveSurfaceStartSource();
    const begin = surfaceStart.indexOf("const overlayCandidate =");
    const end = surfaceStart.indexOf("const predictionTailEligible =", begin);
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(begin);
    expect(page).toContain("beginStudioDrawLiveSurfaces = bindStudioDrawLiveSurfaces({");
    const pointerDown = source("../studio-cuttoon-editor/studio-cuttoon-stage-pointers-down-draw.ts");
    expect(pointerDown).toContain("if (!beginStudioDrawLiveSurfaces(next, pointerSample, strokeOrigin, {");
    const start = surfaceStart.slice(begin, end);

    expect(start).toContain(
      "liveInkOverlayRendererRef.current.isNativeSurfaceReady",
    );
    expect(start).toContain("let liveInkOverlayStarted = false");
    expect(start).toContain(
      "liveInkOverlayStarted = causalPostCorrectionEligible",
    );
    const directStart = start.indexOf("const direct =");
    const directEnd = start.indexOf(";", directStart);
    const directAuthority = start.slice(directStart, directEnd);
    expect(directAuthority).toContain('strokeSurfaceRoute.kind !== "konva"');
    expect(directAuthority).toContain('next.mode === "eraser"');
    expect(directAuthority).toContain("isDirectLiveDraftEl(next)");
    expect(directAuthority).toContain("|| pixelDirect");
    expect(directAuthority).not.toContain("overlayCandidate");
    // 경로는 후보가 아니라 실제로 시작한 표면만 받는다. 시작하지 못하면 konva 본문 초안이 그린다.
    const routeStart = start.indexOf("const strokeSurfaceRoute = resolveStudioStrokeSurfaceRoute({");
    expect(routeStart).toBeGreaterThanOrEqual(0);
    expect(routeStart).toBeLessThan(directStart);
    const routeAuthority = start.slice(routeStart, start.indexOf("});", routeStart));
    for (const admission of [
      "admitted: livingInkAdmitted",
      "admitted: hokusaiPinned",
      "stampAdmitted: stampDirect",
      "gpuAdmitted: gpuPin",
      "liveInkAdmitted: liveInkOverlayStarted",
      "wetInkAdmitted: wetInkOverlayStarted",
      "retainedMediaAdmitted: retainedMediaDirect",
      "dynamicAdmitted: dynamicBrushDirect",
    ]) expect(routeAuthority).toContain(admission);
    expect(routeAuthority).not.toContain("overlayCandidate");
    expect(start).not.toContain(
      "const direct = pixelDirect || overlayCandidate || gpuPin",
    );
  });

  it("paints the live eraser draft on the main layer with destination-out for real pixel lifting", () => {
    const page = readStudioCuttoonEditorHostSource("host-relative");
    const viewport = readStudioCanvasViewportStack(import.meta.url, "../canvas/");
    const flushStart = page.indexOf("const flushDirectLiveDraft =");
    const flushEnd = page.indexOf("const flushDirectLiveDraftNow =", flushStart);
    const flush = page.slice(flushStart, flushEnd);
    const draft = source("../canvas/StudioEraseLiveDraft.tsx");

    expect(flush).toContain(
      '(next.mode === "eraser" ? mainLayerRef.current : liveDraftLayerRef.current)?.batchDraw();',
    );
    // 본문 레이어가 문서와 함께 그린다. 어느 레이어 안에 놓이는지는 `studio-document-tree.test.tsx`가 픽셀로 확인한다.
    expect(viewport).toContain("<StudioEraseLiveDraft ");
    expect(viewport).toContain(
      "const documentLayerProps = buildStudioDocumentLayerProps({ viewport, live, interaction, eraseDraft, eraseScope });",
    );
    const layerProps = source("../canvas/studio-stage-layer-props.ts");
    expect(layerProps).toMatch(/return \{[^}]*\beraseDraft,\s+eraseScope,/u);
    expect(viewport).toContain("<StudioCanvasViewportDocumentLayer {...documentLayerProps} />");
    expect(viewport).toContain("eraseDraft: { node: eraseDraft, folderId: eraseScope?.folderId }");
    expect(draft).toContain('element.mode !== "eraser"');
    expect(draft).toContain("drawLiveFreehandDraftToContext(context, element);");
  });

  it("does not admit prediction or block the exact dynamic fallback from a mere candidate", () => {
    const page = readStudioCuttoonEditorHostSource("host-relative");
    const surfaceStart = liveSurfaceStartSource();
    const begin = surfaceStart.indexOf("const overlayCandidate =");
    const end = surfaceStart.indexOf("armTransientPenInkSurfaces({", begin);
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(begin);
    expect(page).toContain('from "./studio-cuttoon-editor/studio-live-surface-start"');
    const start = surfaceStart.slice(begin, end);

    expect(start).toContain("&& !liveInkOverlayStarted");
    expect(start).toContain("&& liveInkOverlayStarted");
    expect(start).not.toContain("&& overlayDirect");
  });
});
