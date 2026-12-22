import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { studioElementComposite } from "../live/live-adjustment";

import type { DrawEl } from "../studio-element-model";

function source(fileName: string): string {
  return readFileSync(new URL(fileName, import.meta.url), "utf8");
}

/**
 * Blend modes were applied per stamp instead of per element.
 *
 * A Konva Group with `globalCompositeOperation` does not composite as one unit — it sets the mode
 * on the context and then draws each child against the layer canvas. A freehand stroke is dozens of
 * stamps, so the same physics ran dozens of times and most modes collapsed to the fixed point of
 * repeated compositing. Measured before the fix: a single tap (one fill) with multiply landed on
 * [113,26,23] against a theoretical [113,26,22] — accurate to 1/255 — while a 30-stamp stroke of the
 * same brush went black. Only darken and lighten were correct, because only those two are idempotent
 * under repeated application.
 *
 * The same code path carried `source-in` for below-layer clipping, where repeated intersection drove
 * the result to the empty set and erased the clipped layer entirely.
 *
 * These assertions are source-level because the defect lives in how nodes are arranged for Konva,
 * and jsdom has no canvas to composite with. They are written to fail if the arrangement regresses.
 */
describe("blend modes composite once per element", () => {
  it("지우개 외의 합성 모드를 컷 경로와 함께 격리 캐시 그룹으로 연결한다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const panel = source("../canvas/StudioPanelClipGroup.tsx");
    expect(viewport).toContain('const isolatedComposite = composite !== "source-over" && composite !== "destination-out"');
    expect(viewport).toMatch(/<StudioPanelClipGroup\s+key=\{el\.id\}\s+isolated=\{isolatedComposite\}\s+composite=\{composite\}\s+cacheKey=\{blendCacheKey\}\s+clip=\{clip\}>/u);
    expect(panel).toMatch(/if \(isolated\) return <BlendIsolationGroup\s+composite=\{composite\}\s+cacheKey=\{cacheKey\}\s+\{\.\.\.\(clip \? \{ clip \} : \{\}\)\}>/u);
    // The bare-Group fallback must carry clipping only. If `globalCompositeOperation` ever appears
    // on it again, stamps are compositing individually and every non-idempotent mode is broken.
    const bareClipGroup = /<Group\s+\{\.\.\.studioKonvaPanelClip\(clip\)\}[^>]*>/u.exec(panel)?.[0] ?? "";
    expect(bareClipGroup).not.toBe("");
    expect(bareClipGroup).not.toContain("globalCompositeOperation");
  });

  it("지우개 획은 레이어의 혼합 모드를 바꿔도 아래를 지운다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    // 지우는 획을 혼합 모드로 한 장에 모으면 빈 장에서 지우게 되어, 지운 자리가 도로 나타난다.
    expect(viewport).toContain("const composite = (opts.compositeOverride ?? studioElementComposite(el)) as GlobalCompositeOperation;");
    const eraser: DrawEl = {
      id: "eraser", type: "draw", kind: "freehand", mode: "eraser",
      points: [0, 0, 10, 0], stroke: "#000000", strokeWidth: 8, blendMode: "multiply",
    };
    expect(studioElementComposite(eraser)).toBe("destination-out");
    expect(studioElementComposite({ ...eraser, mode: "pen" })).toBe("multiply");
  });

  it("클리핑된 조정은 기준을 빈 장에 일반 합성으로 그리고, 보정한 한 장을 기준의 합성 모드로 얹는다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const boundary = source("../canvas/StudioAdjustmentElLazyBoundary.tsx");
    expect(viewport).toContain('renderAdjustmentNodes(node.children, node.kind !== "group" && node.isolatedSource, maskPrefix)');
    expect(viewport).toMatch(/<StudioAdjustmentElLazyBoundary key=\{node\.id\} element=\{node\.element\}\s+composite=\{neutralizeComposite \? "source-over" : node\.composite\}/u);
    expect(boundary).toContain("composite={composite}");
  });

  it("puts the composite on the group that gets cached, not on a child", () => {
    const group = source("./BlendIsolationGroup.tsx");
    // Caching is what makes Konva draw the subtree as one bitmap and apply the mode a single time.
    expect(group).toContain("node.cache({ pixelRatio: cachePixelRatio })");
    expect(group).toContain("node.clearCache()");
    expect(group).toContain("if (rect.width > 0 && rect.height > 0)");
    // The ref'd (cached) Group must be the one carrying the composite. ClipMaskGroup deliberately
    // does the opposite — composite on a child, cache to contain it — and copying that arrangement
    // here would isolate the stroke without ever blending it into the layer below.
    const groupTag = /<Group\s+ref=\{ref\}[\s\S]*?>/u.exec(group)?.[0] ?? "";
    expect(groupTag).not.toBe("");
    expect(groupTag).toContain("globalCompositeOperation={composite}");
    expect(groupTag).toContain("{...studioKonvaPanelClip(clip)}");
    expect(group).toContain("node.cache({ ...studioFrameClipCacheBounds(rect, currentClip), pixelRatio: cachePixelRatio })");
  });

  it("re-caches when the element's rendered result changes", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const group = source("./BlendIsolationGroup.tsx");
    // A cache that never invalidates would freeze the stroke at its first painted state.
    expect(group).toContain("[cacheKey, clipKey]");
    expect(group).toContain("const clipKey = JSON.stringify(clip)");
    expect(group).toContain("useLayoutEffect(() => { clipRef.current = clip; }, [clip])");
    expect(viewport).toMatch(
      /\[\s*el\.id,\s*studioLiveAdjustmentObjectRevision\(el\),\s*nodeEditDraft\s*&&\s*nodeEditDraft\.elId\s*===\s*el\.id\s*\?\s*studioLiveAdjustmentObjectRevision\(nodeEditDraft\)\s*:\s*"authoritative",\s*composite,\s*pagesHi,\s*previewSequence\s*\?\?\s*"authoritative",\s*JSON\.stringify\(elBounds\(el\)\),\s*\]\.join\("\|"\)/u,
    );
  });

  it("keeps the alpha-clipping arrangement intact", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    // `source-in` must stay a child of ClipMaskGroup so it intersects the mask sibling rather than
    // the whole layer. Isolation fixes the repetition; it must not relocate the operand.
    expect(viewport).toMatch(/\{mask\.node\}\s+\{renderWithOwnMask\(el, idx, \{ asMask, compositeOverride: "source-in" \}\)\}\s+<\/ClipMaskGroup>/u);
  });

  it("클리핑한 요소의 합성 모드는 자른 결과를 겹치는 바깥 그룹에 건다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    // 안쪽 자리는 source-in이 차지한다. 바깥 그룹에도 걸지 않으면 곱하기 그림자를 클리핑한 순간 일반 합성으로 그려진다.
    expect(viewport).toMatch(/<ClipMaskGroup key=\{el\.id\}[^>]*\}\s+composite=\{\(compositeOverride \?\? studioElementComposite\(el\)\) as GlobalCompositeOperation\}>/u);
  });

  it("클리핑 기준은 자기 마스크까지 적용한 그림으로 자른다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    expect(viewport).toContain('renderWithOwnMask(base.element, base.index, { asMask: true, compositeOverride: "source-over" })');
  });

  it("기준에 잇달아 클리핑한 요소는 페이지에서도 보정 레이어 안에서도 한 장으로 합쳐 기준의 합성 모드로 얹는다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    expect(viewport).toContain("foldStudioClipRuns(nodes, clipBaseAt, isDrawnHere)");
    expect(viewport).toContain('composite={neutralizeComposite ? "source-over" : studioElementComposite(node.base.element)}');
    // 묶음에 든 요소도 자기 마스크를 적용한다. 합성 모드는 묶음 그룹이 정해 준 것을 쓴다.
    expect(viewport).toMatch(/renderElement=\{\(el, idx, compositeOverride\) => renderWithOwnMask\(el, idx, \{ asMask: Boolean\(maskPrefix\), compositeOverride \}\)\}/u);
    expect(viewport).toContain("const mainEls = renderAdjustmentNodes(hasLiveAdjustments");
    expect(viewport).toContain("const children = renderAdjustmentNodes(node.children,");
  });
});
