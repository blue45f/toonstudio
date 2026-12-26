import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/** 투명색으로 칠하기가 편집기에 이어져 있는지 확인한다. 각 부품의 동작은 저마다의 시험이 맡는다. */
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("투명색으로 칠하기 연결", () => {
  it("색을 정하는 상태와 도구 상태가 투명색을 끈다", () => {
    const state = source("../cuttoon-editor/slices/useFilterBrushStateSlice.ts");
    expect(state).toContain("const [color, setColor] = useStudioPaintColorState(");
    expect(state).toContain("useStudioTransparentColorToolSync(tool, drawMode);");
  });

  it("도구 단추로 펜을 다시 고르면 꺼지고, 브러시만 바꿔 고르면 켜진 채로 남는다", () => {
    const session = source("../cuttoon-editor/slices/useDrawingSessionSlice.ts");
    const activation = session.slice(
      session.indexOf("function activatePrimaryCanvasTool("),
      session.indexOf("return executeStudioPrimaryCanvasToolTransition("),
    );
    expect(activation).toContain("if (!selectionWillReplaceToolSnapshot) setStudioTransparentColorActive(false);");
  });

  it("긋는 동안 본문 레이어가 문서와 지우기 초안을 함께 그린다", () => {
    const viewport = source("../canvas/StudioCanvasViewport.tsx");
    expect(viewport).toContain("const surfaceDrawMode = useStudioSurfaceDrawMode(props.tool, props.drawMode);");
    expect(viewport).toContain("useStudioCanvasViewportLiveSurfaces({ ...props, drawMode: surfaceDrawMode })");
    const stage = source("../canvas/StudioCanvasViewportStageHost.tsx");
    const mainLayer = stage.slice(stage.indexOf("<Layer ref={mainLayerRef}>"), stage.indexOf("<StudioCanvasViewportToolLayers "));
    const documentAt = mainLayer.indexOf("<StudioCanvasViewportDocumentLayer {...documentLayerProps} />");
    const draftAt = mainLayer.indexOf("{frameGraphOwnsDocumentPixels ? eraseDraft : null}");
    // 문서를 다른 화면이 그릴 때만 여기서 그리고, 아니면 문서 레이어가 지울 레이어 안에 넣어 그린다.
    expect(stage).toContain(
      "const documentLayerProps = buildStudioDocumentLayerProps({ viewport, live, interaction, eraseDraft, eraseScope });",
    );
    expect(source("../canvas/StudioEraseLiveDraft.tsx")).toContain("<StudioBrushEraseLiveDraft ");
    // 따라 그리기 안내와 선택 표시는 지우지 않으므로 그보다 먼저 그린다.
    expect(documentAt).toBeGreaterThan(0);
    expect(draftAt).toBeGreaterThan(documentAt);
    expect(draftAt).toBeLessThan(mainLayer.indexOf('renderDrawingPracticeGuide("above-artwork")'));
    expect(draftAt).toBeLessThan(mainLayer.indexOf("renderStudioCanvasSelectionDecorations("));
  });

  it("문서에서 획을 감싼 그룹이 지우는 합성을 걸되, 자르거나 기준으로 쓸 때는 걸지 않는다", () => {
    const layer = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    expect(layer).toContain("globalCompositeOperation={studioDrawGroupComposite(el, opts.compositeOverride)}");
  });

  it("가둔 획은 그림을 쥐고 있으므로 페이지 크기까지만 잡는다", () => {
    const layer = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const node = layer.slice(layer.indexOf("<StudioDrawNode"), layer.indexOf("/>", layer.indexOf("<StudioDrawNode")));
    expect(node).toContain("opts.compositeOverride ? { pageWidth: studioPageCanvasWidth(activePage), pageHeight: activePage.canvasH } : undefined");
  });

  it("지운 획은 보이지 않으므로 선을 맞출 대상에서 뺀다", () => {
    const snap = source("../studio-cuttoon-editor/studio-cuttoon-stage-pointers-snap.ts");
    const targets = snap.slice(snap.indexOf("function collectStrokeObjectSnapTargets("), snap.indexOf("return targets;"));
    expect(targets).toContain('if (el.type === "draw" && el.mode === "eraser") continue;');
  });
});
