import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const documentLayerSource = readFileSync(
  new URL("./StudioCanvasViewportDocumentLayer.tsx", import.meta.url),
  "utf8",
);
const interactionSource = readFileSync(
  new URL("./studio-canvas-viewport-interaction.ts", import.meta.url),
  "utf8",
);

function sourceBetween(source: string, startToken: string, endToken: string): string {
  const start = source.indexOf(startToken);
  const end = source.indexOf(endToken, start + startToken.length);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("Studio canvas mask hit isolation boundary", () => {
  it("wraps every render-as-mask clone in a non-listening Konva ancestor", () => {
    const renderElement = sourceBetween(
      documentLayerSource,
      "const renderEl = (el: El",
      "// 문서 마스터 밑그림",
    );

    expect(renderElement).toContain("const isNonInteractiveRender =");
    expect(renderElement).toMatch(
      /opts\.asMask === true[\s\S]*?\|\|\s*isAdvancedFillVirtualPreview/u,
    );
    expect(renderElement).toContain("const wrapRenderInteraction =");
    expect(renderElement).toMatch(
      /isNonInteractiveRender\s*\?\s*\(\s*<Group[\s\S]*?listening=\{false\}/u,
    );
    expect(renderElement).toContain(
      "return wrapRenderInteraction(clippedNode)",
    );
    expect(renderElement).toMatch(
      /if \(el\.type === "frame"\) \{\s*return wrapRenderInteraction\(/u,
    );
    expect(renderElement).toContain("!isNonInteractiveRender &&");
    expect(renderElement).toContain(
      "const onSelect = isNonInteractiveRender",
    );
    expect(renderElement).toContain(
      "const setRef = isNonInteractiveRender",
    );
  });

  it("does not create the select-only draw hit Shape for a mask clone", () => {
    const drawBranch = sourceBetween(
      documentLayerSource,
      'if (el.type === "draw") {',
      'if (el.type === "text")',
    );

    expect(drawBranch).toContain("<StudioDrawNode");
    expect(drawBranch).toContain("paperSurface={paperSurfaceForPreview}");
    expect(drawBranch).toContain(
      '{tool === "select" && !isNonInteractiveRender ? (',
    );
    expect(drawBranch).toContain("hitFunc={(context, shape) => {");
    expect(drawBranch).toContain("listening");
    expect(drawBranch).toContain("onMouseDown={onSelect}");
    expect(drawBranch).toContain("onTap={onSelect}");
    expect(drawBranch).not.toContain('{tool === "select" ? (');
  });

  it("marks every duplicate mask source non-interactive while leaving authored content interactive", () => {
    const composite = sourceBetween(
      documentLayerSource,
      "const renderBackdropEls =",
      "return (\n                  <>",
    );
    // 문서 마스터의 밑그림, 마스터를 고칠 때 비추는 쪽 고스트, 이미지의 자기 마스크는 언제나 사본이다.
    const maskCloneCalls =
      composite.match(/renderEl\((?:[^()]|\([^()]*\))*,\s*\{(?:\s*\.\.\.opts,)?\s*asMask:\s*true\s*\}\)/gu) ?? [];

    expect(maskCloneCalls).toHaveLength(2);
    expect(composite).toContain(
      "renderElement: (el, idx, opts) => renderEl(el, idx, { ...opts, asMask: true }),",
    );
    expect(composite).toMatch(/<Group listening=\{false\}>\s*\{renderBackdropEls\(masterRenderEls\)\}/u);
    expect(composite).toMatch(/<Group listening=\{false\} opacity=\{MASTER_EDIT_GHOST_OPACITY\}>\s*\{renderBackdropEls\(studioWorkAssetRenderProjection\.elements/u);
    expect(composite).toContain(
      "renderEl(studioLayerMaskElement(el, el.maskSrc), idx, { asMask: true })",
    );
    // 클리핑 기준의 사본도 기준의 자기 마스크까지 적용해 그린다. 입력을 받지 않는지는 `studio-document-tree.test.tsx`가 확인한다.
    expect(composite).toContain("renderElement: renderWithOwnMask,");
    // The sandwich content must be `source-in` unconditionally. It used to inherit the caller's
    // composite, so on the plain (non-clipBelow) branch it rendered `source-over`, covered its
    // mask sibling instead of being clipped by it, and painting on the mask changed nothing.
    expect(composite).toContain(
      'renderEl(el, idx, { ...opts, compositeOverride: "source-in" })',
    );
    expect(composite).toContain(
      "if (el.type !== \"image\" || !el.maskSrc || !shouldApplyLayerMask(el)) return renderEl(el, idx, opts)",
    );
    // The caller's intent survives on the cached sandwich root: clipBelow's source-in keeps
    // clipping to the layer below, and a masked layer's blend mode is not silently dropped.
    expect(composite).toContain(
      "composite={(opts.compositeOverride ?? studioElementComposite(el)) as GlobalCompositeOperation}",
    );
    // 마스크 사본에는 레이어 마스크의 주인 표시를 달지 않는다. PSD 내보내기와 장면 저장이 이 표시로 노드를 찾는다.
    expect(composite).toContain("layerMaskOwnerId={opts.asMask ? undefined : el.id}");
  });
});

describe("Studio canvas selection interaction guards", () => {
  it("keeps 44px resize hit targets on wide coarse-pointer devices", () => {
    expect(interactionSource).toContain(
      'import { useMediaQuery } from "@/shared/hooks/use-media-query"',
    );
    expect(interactionSource).toContain(
      'const hasCoarsePointer = useMediaQuery("(pointer: coarse)")',
    );
    // 2026-08-21 intentional: the proxy call site moved verbatim into the selection-decorations
    // leaf, so the slice reads that file (and its shallower indentation) instead.
    const decorations = readFileSync(
      new URL("./StudioCanvasSelectionDecorations.tsx", import.meta.url),
      "utf8",
    );
    const proxyStart = decorations.indexOf("<StudioGroupUniformResizeProxy");
    const proxyEnd = decorations.indexOf("/>\n        </Suspense>\n      ) : null}", proxyStart);
    expect(proxyStart).toBeGreaterThanOrEqual(0);
    expect(proxyEnd).toBeGreaterThan(proxyStart);
    const resizeProxy = decorations.slice(proxyStart, proxyEnd);
    expect(resizeProxy).toContain("mobile={isMobile}");
    expect(resizeProxy).toContain("coarse={hasCoarsePointer}");
  });

  it("disables alignment for both fully and partially locked selections", () => {
    const selectionGuards = sourceBetween(
      interactionSource,
      "const selectionLockedCount =",
      "const multiSelectionVisibleBounds =",
    );

    expect(selectionGuards).toContain(
      "isEffectivelyLocked(element, groups)",
    );
    expect(selectionGuards).toContain("selectionLockedCount > 0");
    expect(selectionGuards).toContain(
      "잠긴 객체가 있어서 정렬, 분배, 반전을 할 수 없어요. 선택 항목의 잠금을 모두 해제하세요.",
    );
    expect(selectionGuards.indexOf("selectionLockedCount > 0")).toBeLessThan(
      selectionGuards.indexOf("topLevelSelectedGroupIds.size > 0"),
    );
  });
});
