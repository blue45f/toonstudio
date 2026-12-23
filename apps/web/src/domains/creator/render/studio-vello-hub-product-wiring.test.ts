import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCanvasViewportStack } from "../canvas/read-studio-canvas-viewport-stack";



const viewportSource = readStudioCanvasViewportStack(import.meta.url, "../canvas/");
const canvasTargetSource = readFileSync(
  new URL("./studio-vello-hub-canvas-target.ts", import.meta.url),
  "utf8",
);
const hubSource = readFileSync(
  new URL("./studio-vello-hub.ts", import.meta.url),
  "utf8",
);
const verifierSource = readFileSync(
  new URL("../../../../../../scripts/verify-studio-vello-candidate.mts", import.meta.url),
  "utf8",
);

describe("GPU document /studio product wiring and retained Vello comparison boundaries", () => {
  it("mounts the Skia document surface from the real StudioCanvasViewport call site", () => {
    expect(viewportSource).toContain(
      'import { StudioSkiaDocumentSurface } from "../render/StudioSkiaDocumentSurface"',
    );
    expect(viewportSource).toContain("<StudioSkiaDocumentSurface");
    expect(viewportSource).toContain("elements={elements}");
    expect(viewportSource).toContain(
      "documentTransform={velloSceneDocumentTransform}",
    );
    expect(viewportSource).toContain("sceneRevision={velloSceneRevision}");
    expect(viewportSource).toContain("frameTheme={webtoonTheme}");
    expect(viewportSource).toContain("frameTheme: webtoonTheme");
    expect(viewportSource).toContain("enabled={velloDocumentSurfaceEnabled}");
    expect(viewportSource).toContain('((element.opacity ?? 1) <= 0 && element.type !== "frame")');
    // 합성 폴더는 그릴 수 있는 것만 맡는다. 레이어 그룹이 바뀌면 다시 그려야 하므로 장면의 판에도 들어 있다.
    expect(viewportSource).toContain("&& areStudioSkiaFoldersSupported(velloDocumentElements.filter((element) => !element.hidden), groups)");
    expect(viewportSource).toContain("elements: velloDocumentElements, groups,");
    expect(viewportSource).toContain("groups={groups}");
    // 고른 마른 재료 하나만 따로 그리는 표면은 폴더에 든 획을 맡지 않는다.
    expect(viewportSource).toContain("&& canonicalDryMediaPanelClip === null && !hasStudioCompositeFolder([canonicalDryMediaSelectedElement], groups)");
    expect(viewportSource).toContain("width={stageViewLayout.width}");
    expect(viewportSource).toContain("height={stageViewLayout.height}");
    expect(viewportSource).toContain("isPenDown={readVelloHubPenDown}");
    expect(viewportSource).toContain("() => drawingRef.current !== null");
    expect(viewportSource).toContain(
      'data-studio-vello-hub-authority={velloHubAuthority.status}',
    );
  });

  it("keeps one document owner and enables Pixi only at the explicit legacy boundary", () => {
    expect(viewportSource).toContain(
      '!velloHubCapability.enabled\n              || velloHubAuthority.status === "legacy"',
    );
    expect(viewportSource).toContain('velloHubAuthority.status === "unavailable"');
    expect(viewportSource).toContain('data-studio-vello-unavailable="true"');
    expect(viewportSource).toContain("studio.brushCanvasStatus.canvas.gpuNotSwitched");
    expect(viewportSource).toContain("onClick={() => setRendererAttempt((value) => value + 1)}");
    expect(canvasTargetSource).toContain(
      'dataset.studioVelloHubPrimary = "true"',
    );
    expect(canvasTargetSource).toContain("holdLastGood(reason)");
    expect(canvasTargetSource).not.toContain("getImageData(");
    expect(canvasTargetSource).not.toContain("readPixels");
    expect(canvasTargetSource).toContain("One visible canvas");
    expect(canvasTargetSource).toContain("studio-frame-graph-retained");
    expect(canvasTargetSource).toContain("requestAnimationFrame");
    expect(canvasTargetSource).not.toContain('style.zIndex = "6"');
  });

  it("gives FrameGraph document pixels while Konva keeps pointer routing", () => {
    const shadowAt = viewportSource.indexOf(
      "name={STUDIO_KONVA_DOCUMENT_SHADOW_NAME}",
    );
    const documentAt = viewportSource.indexOf(
      "<StudioCanvasViewportDocumentLayer {...documentLayerProps} />",
      shadowAt,
    );
    const shadowOpening = viewportSource.slice(shadowAt, documentAt);

    expect(canvasTargetSource).toContain('canvas.style.pointerEvents = "none"');
    expect(viewportSource).toContain("data-studio-frame-graph-document");
    expect(viewportSource).toContain("frameGraphOwnsDocumentPixels");
    expect(viewportSource).toContain("velloEligibleDocumentIds");
    expect(viewportSource).toContain("name={STUDIO_KONVA_DOCUMENT_SHADOW_NAME}");
    expect(viewportSource).toContain("visible={!frameGraphOwnsDocumentPixels}");
    expect(viewportSource).toContain("<StudioSkiaDocumentHitLayer");
    expect(viewportSource).toContain('data-studio-konva-document-shadow={frameGraphOwnsDocumentPixels ? "unmounted" : "mounted"}');
    expect(viewportSource).toContain(
      "<StudioCanvasViewportDocumentLayer {...documentLayerProps} />",
    );
    expect(shadowAt).toBeGreaterThan(-1);
    expect(documentAt).toBeGreaterThan(shadowAt);
    expect(shadowOpening).not.toContain("listening={false}");
    expect(viewportSource).not.toContain("const documentLayer = (");
    expect(viewportSource).toContain(
      "velloHubAuthority.sceneRevision === velloSceneRevision",
    );
    expect(viewportSource).not.toContain(
      'canvas.style.opacity = frameGraphOwnsDocumentPixels ? "0" : "1"',
    );
    expect(viewportSource).toContain("<Stage");
    expect(viewportSource).toContain("onPointerDown={onStageDown}");
    expect(viewportSource).toContain("onPointerMove={onStageMove}");
    expect(viewportSource).toContain("onPointerUp={onStageUp}");
  });

  it("keeps CPU/comparison as explicit QA APIs and schedules no product shadow work", () => {
    expect(hubSource).toContain("async renderReference(");
    expect(hubSource).toContain("async compareToReferenceForQa(");
    expect(hubSource).toContain('referenceOnly: true');
    expect(hubSource).not.toContain("scheduleClassicShadow");
    expect(hubSource).not.toContain("runClassicShadow");
    expect(hubSource).not.toContain("flushShadowWork");
    expect(hubSource).not.toContain("recoverGpuIslandToCpu");
    expect(hubSource).not.toContain("forceCpu");
    expect(hubSource).not.toContain("onUnrecoverableFallback");
  });

  it("verifies the bounded product seam instead of enforcing blanket research-only", () => {
    expect(verifierSource).toContain("STUDIO_VELLO_HUB_PRODUCT_CAPABILITY");
    expect(verifierSource).toContain("product seam active:");
    expect(verifierSource).not.toContain(
      "Vello must remain research-only until every promotion gate passes",
    );
    expect(verifierSource).not.toContain(
      "Vello runtime activation is forbidden by the current evidence",
    );
  });
});
