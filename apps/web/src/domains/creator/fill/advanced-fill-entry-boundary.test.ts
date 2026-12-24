import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

const pageUrl = new URL("../StudioCuttoonEditorHost.tsx", import.meta.url);
const source = readStudioCuttoonEditorHostSource("host-relative");
const advancedFillEffectsSource = readFileSync(
  new URL("../project/page-advanced-fill.ts", import.meta.url),
  "utf8",
);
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

describe("Studio advanced fill entry boundary", () => {
  it("keeps every existing document, asset, layer, animation, and reference guard in one target policy", () => {
    const targetPolicy = nestedFunction("advancedFillTargetUnsupportedReason");
    const editor = nestedFunction("useCommentAndPixelTargetSlice");

    expect(editor).toContain("const advancedFillDocumentUnsupportedReason =");
    expect(editor).toContain("collaborationDocumentLocked");
    expect(editor).toContain("masterEditMode");
    expect(editor).toContain("pageEditLocked");
    expect(targetPolicy).toContain("advancedFillDocumentUnsupportedReason");
    expect(targetPolicy).toContain("studioWorkAssetDestructiveEditReason(target)");
    expect(targetPolicy).toContain("isEffectivelyLocked(target, groups)");
    expect(targetPolicy).toContain("isEffectivelyHidden(target, groups)");
    expect(targetPolicy).toContain("target.isAnimatedGif");
    expect(targetPolicy).toContain("target.frames?.length");
    expect(targetPolicy).toContain("timelinePlaying");
    expect(targetPolicy).toContain("collectOverlappingStudioFillReferenceLayers(");
    expect(targetPolicy).toContain("advancedFillHasVisibleVectorLineArt");
    expect(targetPolicy).toContain('advancedFillSettings.referenceScope === "reference"');
    expect(targetPolicy).toContain('advancedFillSettings.referenceScope === "all-visible"');
  });

  it("delegates raster ambiguity and vector fallback to the canonical non-mutating entry decision", () => {
    // 켜기와 레이어 바꾸기가 같은 함수로 대상을 맞추므로 함께 본다.
    const move = nestedFunction("moveAdvancedFillToChosenLayer");
    const arm = nestedFunction("armAdvancedFillVectorTarget");
    const toggle = [
      nestedFunction("toggleAdvancedFill"), arm, nestedFunction("advancedFillVectorReadyStatus"),
      nestedFunction("advancedFillAmbiguousMessage"), nestedFunction("advancedFillUnavailableMessage"),
    ].join("\n");
    const editor = nestedFunction("useCommentAndPixelTargetSlice");

    expect(source).toContain(
      'import { resolveStudioAdvancedFillEntry } from "./fill/advanced-fill-entry";',
    );
    expect(toggle).toContain("resolveStudioAdvancedFillEntry({");
    expect(toggle).toContain("getRasterUnsupportedReason: advancedFillTargetUnsupportedReason");
    expect(toggle).toContain("vectorInput: currentAdvancedFillVectorInput()");
    expect(toggle).toContain('entry.mode === "auto-select-raster"');
    expect(toggle).toContain('entry.mode === "ambiguous-raster"');
    expect(toggle).toContain('entry.mode === "virtual-vector-fill"');
    expect(toggle).toContain('entry.mode === "unavailable"');
    expect(toggle).toContain("setMarqueeIds([])");
    expect(toggle).toContain("setSelectedId(target.id)");
    expect(toggle).toContain("advancedFillAutoArmTargetRef.current = { targetId: target.id, status: readyStatus }");
    // 자동 무장 토큰의 1회 소비·재생은 studio-page-advanced-fill 훅의 리셋 effect 로 추출됐다.
    expect(advancedFillEffectsSource).toContain(
      "const pendingAutoArm = takeStudioAdvancedFillAutoArmTarget(advancedFillAutoArmTargetRef)",
    );
    expect(advancedFillEffectsSource).toContain("const pendingAutoArm = ref.current");
    expect(advancedFillEffectsSource).toContain("if (pendingAutoArm && pendingAutoArm.targetId === selectedId)");
    expect(advancedFillEffectsSource).toContain("setAdvancedFillVirtualTarget(pendingAutoArm.virtualTarget)");
    expect(advancedFillEffectsSource).toContain("setAdvancedFillStatus(pendingAutoArm.status)");
    expect(toggle).toContain("armAdvancedFillVectorTarget(entry.target,");
    expect(arm).toContain("advancedFillAutoArmTargetRef.current = { targetId, status, virtualTarget: target }");
    expect(toggle).toContain('selectInspectorRoute({ primary: "properties", image: "fill" }');
    expect(toggle).not.toContain(
      'openInspectorRoute({ primary: "properties", image: "fill" }, null)',
    );
    expect(toggle).toContain("setAdvancedFillActive(true)");
    expect(toggle).toContain("레이어에서 하나를 선택한 뒤 채우기를 다시 누르세요");
    expect(toggle).toContain("flushPendingStrokeCommitsRef.current()");
    expect(arm).toContain("setAdvancedFillVirtualTarget(target)");
    expect(toggle).toContain("layerId: findChosenFillLayer(groups)?.id ?? null");
    // 레이어를 고른 것만으로 패널을 열거나 닫지 않고, 넣은 색이 들어간 최신 원고로 대상을 정한다.
    expect(move).toContain("settleAdvancedFillRef.current(false)");
    expect(move).toContain("const vectorInput = currentAdvancedFillVectorInput()");
    expect(move.indexOf("settleAdvancedFillRef.current(false)")).toBeLessThan(move.indexOf("currentAdvancedFillVectorInput()"));
    expect(move).toContain("rasterLayers: vectorInput.elements.filter(");
    expect(move).toContain("layerId: chosen?.id ?? null");
    expect(move).toContain("armAdvancedFillVectorTarget(entry.target,");
    for (const other of ["setMobileSheet(", "selectInspectorRoute(", "disarmAllPixelTools(", "commit("]) expect(move).not.toContain(other);
    expect(toggle).toContain("적용 전까지 문서는 바뀌지 않아요");
    expect(toggle).not.toContain("rasterLayers.length === 0");
    expect(toggle).not.toContain("planStudioAdvancedFillVectorTarget(");
    expect(toggle).not.toContain("현재 페이지에 채울 래스터 이미지가 없어요");
    expect(toggle).not.toContain("setPages(");
    expect(toggle).not.toContain("commit(");
    expect(editor).toContain("const advancedFillEligibleRasterElements = elements.filter(");
    // 버튼을 막는 이유와 도구를 켜는 판단이 같은 기준으로 그림을 센다.
    expect(editor).toContain("countStudioFillRasterChoices({");
    expect(editor).toContain("layerId: findStudioChosenDrawingLayer(groups)?.id ?? null");
    expect(toggle).toContain("selectedByArtist: selected !== null && isStudioPickedElement(selected.id)");
    expect(toggle).toContain('existingRasterOnly: typeof advancedFillSettings.lassoFill === "string"');
    expect(editor).toContain("advancedFillHasVisibleVectorLineArt");
    expect(editor).not.toContain(
      "advancedFillRasterLayers.length === 0 && advancedFillHasVisibleVectorLineArt",
    );
  });

  it("routes the quick action through the same toggle and never pre-disables fill", () => {
    const quickAction = nestedFunction("executeQuickAction");
    const disabledStart = source.indexOf("const quickActionsDisabledActions = useMemo");
    const disabledEnd = source.indexOf("// 모바일 한 손 모드", disabledStart);
    const disabledPolicy = source.slice(disabledStart, disabledEnd);

    expect(quickAction).toContain('action !== "advanced-fill"');
    expect(quickAction).toContain('else if (action === "advanced-fill") toggleAdvancedFill()');
    expect(disabledPolicy).not.toContain('disabled.add("advanced-fill")');
  });

  // 래스터 대상에서 벡터 선화 참조는 래스터 경계 위에 얹는 추가 경계다. 예전에는 이 참조를
  // 정확히 만들지 못하면 채우기 전체를 던져 — 페이지 어딘가의 지우개 획 하나가 무관한 래스터
  // 레이어 채우기까지 막고 "먼저 레이어를 병합해 주세요" 배너를 띄웠다.
  it("drops the optional vector line-art reference instead of aborting a raster fill", () => {
    const run = adapterFunction("runAdvancedFillAt");

    expect(advancedFillRunSource).toContain("describeStudioAdvancedFillVectorReferenceExclusion,");
    expect(run).toContain(
      "vectorReferenceExclusion = exclusionNotice ? resolveStudioVectorFillExclusionNotice(exclusionNotice) : null",
    );
    // 실패 코드를 골라 살려두던 게이트는 남아 있으면 안 된다.
    expect(run).not.toContain('vectorPlan.code !== "no-visible-vector-draw"');
    // 계획 실패로 던지는 자리는 벡터 대상 경로 한 곳뿐이어야 한다.
    expect(run.match(/throw new StudioVectorReferenceError\(vectorPlan\.code, vectorPlan\.detail, vectorPlan\.params\)/g)).toHaveLength(1);
    // 제외 사실은 결과 문구에 실려 상태줄로 나간다 — 미리보기 문구에도 같이 남아야
    // 적용을 누르기 직전까지 무엇이 빠진 경계인지 보인다.
    expect(run).toContain("const previewMessage = withVectorExclusionNotice(previewSummary.message)");
    expect(run).toContain("message: previewMessage,");
    expect(run).toContain("setAdvancedFillStatus(previewMessage)");
    // 벡터 대상 경로에서는 참조가 경계 그 자체라 예전처럼 실패해야 한다.
    expect(run).toContain("if (!vectorPlan.ok) throw new StudioVectorReferenceError(vectorPlan.code, vectorPlan.detail, vectorPlan.params);");
  });

  // 선화를 빼면 참조가 0이 되는 페이지(대상 래스터 하나 + 선화)가 흔하다. 참조 범위는 대상
  // 자신을 늘 제외하므로, 이때 합성기를 부르면 "참조할 표시 래스터 레이어가 없습니다"로 던져
  // 채우기가 그대로 멈추고 제외 사유는 catch 로 사라진다 — 축소 계약이 무너지는 구멍이었다.
  it("falls back to the target boundary instead of composing an empty reference set", () => {
    const run = adapterFunction("runAdvancedFillAt");

    expect(run).toContain(
      "if (pageReferences.length === 0 && scopedRasterReferences.length === 0) {",
    );
    expect(run).toContain("referenceSrc = undefined;");
    expect(run).toContain("참조로 남은 레이어가 없어 대상 레이어만 경계로 사용했어요.");
    // 사유가 이미 있으면 덮어쓰지 말고 이어 붙여야 두 사실이 모두 남는다.
    expect(run).toContain("vectorReferenceExclusion === null");
    // 합성은 참조가 실제로 있을 때만 — 빈 집합으로 부르는 경로가 남으면 안 된다.
    expect(run).toMatch(
      /scopedRasterReferences\.length === 0\)[\s\S]*?\} else \{[\s\S]*?composeStudioFillReferenceImageWithPageReferences\(/,
    );
  });

  it("projects linked pass references through bounded verified leases before browser composition", () => {
    const run = adapterFunction("runAdvancedFillAt");

    expect(advancedFillRunSource).toContain('"../render/studio-raster-source-projection"');
    expect(run).toContain("withStudioRasterSourceProjection({");
    expect(run).toContain('consumer: "studio-advanced-fill-reference"');
    expect(run).toContain("collectOverlappingStudioFillReferenceLayers(");
    expect(run).toContain("projectedById.get(layer.id) ?? layer");
  });

  // 래스터 대상에서 벡터 선화 참조는 래스터 경계 위에 얹는 추가 경계다. 예전에는 이 참조를
  // 정확히 만들지 못하면 채우기 전체를 던져 — 페이지 어딘가의 지우개 획 하나가 무관한 래스터
  // 레이어 채우기까지 막고 "먼저 레이어를 병합해 주세요" 배너를 띄웠다.
  it("drops the optional vector line-art reference instead of aborting a raster fill", () => {
    const run = adapterFunction("runAdvancedFillAt");

    expect(advancedFillRunSource).toContain("describeStudioAdvancedFillVectorReferenceExclusion,");
    expect(run).toContain(
      "vectorReferenceExclusion = exclusionNotice ? resolveStudioVectorFillExclusionNotice(exclusionNotice) : null",
    );
    // 실패 코드를 골라 살려두던 게이트는 남아 있으면 안 된다.
    expect(run).not.toContain('vectorPlan.code !== "no-visible-vector-draw"');
    // 계획 실패로 던지는 자리는 벡터 대상 경로 한 곳뿐이어야 한다.
    expect(run.match(/throw new StudioVectorReferenceError\(vectorPlan\.code, vectorPlan\.detail, vectorPlan\.params\)/g)).toHaveLength(1);
    // 제외 사실은 결과 문구에 실려 상태줄로 나간다 — 미리보기 문구에도 같이 남아야
    // 적용을 누르기 직전까지 무엇이 빠진 경계인지 보인다.
    expect(run).toContain("const previewMessage = withVectorExclusionNotice(previewSummary.message)");
    expect(run).toContain("message: previewMessage,");
    expect(run).toContain("setAdvancedFillStatus(previewMessage)");
    // 벡터 대상 경로에서는 참조가 경계 그 자체라 예전처럼 실패해야 한다.
    expect(run).toContain("if (!vectorPlan.ok) throw new StudioVectorReferenceError(vectorPlan.code, vectorPlan.detail, vectorPlan.params);");
  });

  // 선화를 빼면 참조가 0이 되는 페이지(대상 래스터 하나 + 선화)가 흔하다. 참조 범위는 대상
  // 자신을 늘 제외하므로, 이때 합성기를 부르면 "참조할 표시 래스터 레이어가 없습니다"로 던져
  // 채우기가 그대로 멈추고 제외 사유는 catch 로 사라진다 — 축소 계약이 무너지는 구멍이었다.
  it("falls back to the target boundary instead of composing an empty reference set", () => {
    const run = adapterFunction("runAdvancedFillAt");

    expect(run).toContain(
      "if (pageReferences.length === 0 && scopedRasterReferences.length === 0) {",
    );
    expect(run).toContain("referenceSrc = undefined;");
    expect(run).toContain("참조로 남은 레이어가 없어 대상 레이어만 경계로 사용했어요.");
    // 사유가 이미 있으면 덮어쓰지 말고 이어 붙여야 두 사실이 모두 남는다.
    expect(run).toContain("vectorReferenceExclusion === null");
    // 합성은 참조가 실제로 있을 때만 — 빈 집합으로 부르는 경로가 남으면 안 된다.
    expect(run).toMatch(
      /scopedRasterReferences\.length === 0\)[\s\S]*?\} else \{[\s\S]*?composeStudioFillReferenceImageWithPageReferences\(/,
    );
  });
});
