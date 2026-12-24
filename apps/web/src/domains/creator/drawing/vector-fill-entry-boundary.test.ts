import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { readStudioCanvasViewportStack } from "../canvas/read-studio-canvas-viewport-stack";

const pageUrl = new URL("../StudioCuttoonEditorHost.tsx", import.meta.url);
const previewUrl = new URL("../fill/advanced-fill-preview.ts", import.meta.url);
const source = readStudioCuttoonEditorHostSource("host-relative");
const viewportSource = readStudioCanvasViewportStack(import.meta.url, "../canvas/");
const previewSource = readFileSync(previewUrl, "utf8");
// runAdvancedFillAt는 래칫 분리로 어댑터 모듈이 소유한다 — 본문 단언은 어댑터를 대상으로 한다.
const advancedFillRunUrl = new URL(
  "../studio-cuttoon-editor/studio-cuttoon-advanced-fill-run.ts",
  import.meta.url,
);
const advancedFillRunSource = readFileSync(advancedFillRunUrl, "utf8");
const advancedFillRunFile = ts.createSourceFile(
  advancedFillRunUrl.pathname,
  advancedFillRunSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS,
);

function adapterFunction(name: string): string {
  let match: ts.FunctionExpression | ts.FunctionDeclaration | null = null;
  function visit(node: ts.Node): void {
    if (
      (ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node))
      && node.name?.text === name
    ) {
      match = node;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(advancedFillRunFile);
  if (!match) throw new Error(`Missing adapter function ${name}`);
  return (match as ts.FunctionExpression).getText(advancedFillRunFile);
}
const file = ts.createSourceFile(
  pageUrl.pathname,
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);

function nestedFunction(name: string): string {
  let match: ts.FunctionDeclaration | null = null;
  function visit(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      match = node;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!match) throw new Error(`Missing nested function ${name}`);
  return (match as ts.FunctionDeclaration).getText(file);
}

describe("Studio vector line-art advanced fill entry boundary", () => {
  it("plans from the latest page snapshot and never mutates while arming", () => {
    const input = nestedFunction("currentAdvancedFillVectorInput");
    const arm = nestedFunction("armAdvancedFillVectorTarget");
    const toggle = `${nestedFunction("toggleAdvancedFill")}\n${arm}`;

    expect(input).toContain("pagesHistoryRef.current");
    expect(input).toContain("pagesHiRef.current");
    expect(input).toContain("currentPageIdRef.current");
    expect(input).toContain("currentStudioVectorReferenceBudgets()");
    expect(toggle).toContain("flushPendingStrokeCommitsRef.current()");
    expect(toggle).toContain("resolveStudioAdvancedFillEntry({");
    expect(toggle).toContain("vectorInput: currentAdvancedFillVectorInput()");
    expect(toggle).toContain('entry.mode === "virtual-vector-fill"');
    expect(toggle).toContain("armAdvancedFillVectorTarget(entry.target,");
    expect(arm).toContain("setAdvancedFillVirtualTarget(target)");
    expect(toggle).toContain("advancedFillAutoArmTargetRef.current = {");
    expect(arm).toContain("virtualTarget: target");
    expect(toggle).not.toContain("planStudioAdvancedFillVectorTarget(");
    expect(toggle).not.toContain("commit(");
    expect(toggle).not.toContain("patchEl(");
  });

  it("rasterizes visible vectors through the abortable reference seam before filling", () => {
    const run = adapterFunction("runAdvancedFillAt");

    expect(run).toContain("advancedFillVirtualReferenceRef.current");
    expect(run).toContain("renderStudioAdvancedFillVectorReference(vectorInput");
    expect(run.match(/rasterExecutionBackend: "offscreen-worker"/gu)).toHaveLength(2);
    expect(run).toContain("signal: controller.signal");
    expect(run).toContain("renderedReference.fingerprint !== vectorTarget.sourceFingerprint");
    expect(run).toContain("referenceSrc = renderedReference.dataUrl");
    expect(run).toContain("runStudioAdvancedFillInBrowser({");
    expect(run).toContain("pagesHiRef.current !== historyIndex");
    expect(run).toContain("canApplyStudioMutation(mutationTicket)");
    expect(run).toContain("currentPlan.target.sourceFingerprint !== vectorTarget.sourceFingerprint");
    expect(run).toContain("virtualTarget: vectorTarget, layerId: fillLayerId");
    // 다른 레이어에 칠한 미리보기에는 이어 붙이지 않는다.
    for (const name of ["runAdvancedFillAt", "runAdvancedFillLassoPath"]) {
      expect(adapterFunction(name)).toContain("advancedFillPreview.layerId === fillLayerId");
    }
  });

  it("includes the same visible vector reference when filling an existing raster target", () => {
    const run = adapterFunction("runAdvancedFillAt");

    expect(run).toContain("renderStudioAdvancedFillVectorReference(vectorInput");
    expect(run).toContain("composeStudioFillReferenceImageWithPageReferences(");
    expect(run).toContain("pageWidth: vectorInput.width");
    expect(run).toContain("pageHeight: vectorInput.height");
    expect(run).toContain("fillReference: true");
  });

  it("keeps preview paint-only and applies exactly one image layer in one history commit", () => {
    // «적용» 단추와, 다음 작업으로 넘어갈 때의 저절로 적용이 같은 함수를 쓴다.
    const apply = nestedFunction("settleAdvancedFill");
    const cancel = nestedFunction("cancelAdvancedFillPreview");
    const renderStart = viewportSource.indexOf("const canvasRenderElements: El[] =");
    const renderEnd = viewportSource.indexOf("const timelineComposite =", renderStart);
    const paintProjection = viewportSource.slice(renderStart, renderEnd);
    const renderEl = viewportSource.slice(
      viewportSource.indexOf("const renderEl =", renderEnd),
      viewportSource.indexOf("// 문서 마스터 밑그림", renderEnd),
    );

    expect(previewSource).toContain("virtualTarget?: StudioAdvancedFillVirtualTarget");
    expect(paintProjection).toContain("materializeStudioAdvancedFillVectorTarget(");
    expect(paintProjection).toContain("canvasRenderElements.splice(insertionIndex, 0, virtualFillPreviewElement)");
    expect(renderEl).toContain("isAdvancedFillVirtualPreview");
    expect(renderEl).toContain("const isNonInteractiveRender =");
    expect(renderEl).toMatch(
      /opts\.asMask === true\s*\|\|\s*isAdvancedFillVirtualPreview/u,
    );
    expect(renderEl).not.toContain(
      "opts.asMask || isAdvancedFillVirtualPreview",
    );
    expect(renderEl).toContain("const wrapRenderInteraction =");
    expect(renderEl).toMatch(
      /isNonInteractiveRender\s*\?\s*\(\s*<Group[\s\S]*?listening=\{false\}/u,
    );
    expect(renderEl).toContain(
      '{tool === "select" && !isNonInteractiveRender ? (',
    );

    expect(apply).toContain("planStudioAdvancedFillVectorTarget(vectorInput)");
    expect(apply).toContain("materializeStudioAdvancedFillVectorTarget(currentPlan.target, preview.resultSrc)");
    // 넣을 자리는 insertStudioFillIntoLayer가 정한다(studio-layer-fill-place.test.ts). 여기서는 선화 자리와 채색 하나만 넘긴다.
    expect(apply.match(/insertStudioFillIntoLayer\(\s*vectorInput\.elements as El\[\], materialized, currentPlan\.target\.insertionIndex,/gu)).toHaveLength(1);

    expect(apply.match(/\bcommit\(/gu)).toHaveLength(1);
    expect(apply).toContain("if (!commit(nextElements)) return");
    // 미리보기를 본 뒤 숨긴 레이어로 대상을 바꿔도, 보이지 않는 채색을 저장하지 않는다.
    expect(apply).toMatch(/if \(refuseBlockedDrawingTarget\(fillLayers\(\), setError, preview\.layerId\)\) \{[^}]*return;\s*\}[\s\S]*insertStudioFillIntoLayer\(/);
    // 그리기 대상은 화면을 다시 그리지 않고도 바뀐다. 칠한 레이어에 넣고, 그 레이어가 없을 때만 적용하는 순간의 레이어를 쓴다.
    expect(apply).toMatch(/insertStudioFillIntoLayer\([^;]*resolveStudioFillLayerId\(preview\.layerId, fillLayers\(\), findAdvancedFillLayer\(\)\?\.id\),/u);
    expect(apply).toMatch(/isEffectivelyHidden\(current, activeGroupsRef\.current\)[\s\S]*patchEl\(preview.targetId/u);
    expect(cancel).not.toContain("commit(");
    expect(cancel).not.toContain("patchEl(");
  });
});
