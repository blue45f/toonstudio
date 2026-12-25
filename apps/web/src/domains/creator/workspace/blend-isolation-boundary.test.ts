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
    expect(viewport).toContain('const isolatedComposite = !isDirect && composite !== "source-over" && composite !== "destination-out"');
    expect(viewport).toMatch(/<StudioPanelClipGroup\s+key=\{el\.id\}\s+isolated=\{isolatedComposite\}\s+composite=\{composite\}\s+cacheKey=\{blendCacheKey\}\s+clip=\{clip\}>/u);
    expect(panel).toMatch(/if \(isolated\) return <BlendIsolationGroup\s+composite=\{composite\}\s+cacheKey=\{cacheKey\}\s+\{\.\.\.\(clip \? \{ clip \} : \{\}\)\}>/u);
    // The bare-Group fallback must carry clipping only. If `globalCompositeOperation` ever appears
    // on it again, stamps are compositing individually and every non-idempotent mode is broken.
    const bareClipGroup = /<Group\s+\{\.\.\.studioKonvaPanelClip\(clip\)\}[^>]*>/u.exec(panel)?.[0] ?? "";
    expect(bareClipGroup).not.toBe("");
    expect(bareClipGroup).not.toContain("globalCompositeOperation");
  });

  // 그림은 한 번에 그려져 되풀이해 섞일 일이 없다. 캐시에 담으면 확대할 때 흐려지므로 노드에 직접 건다.
  it("그림은 여러 번 나눠 그릴 때만 모으고, 아니면 합성 모드를 노드에 직접 건다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    expect(viewport).toContain("const isDirect = !effectiveEl.shadowColor && !isAnimTarget;");
    expect(viewport).toContain("composite={isDirect ? composite : undefined}");
    expect(viewport).toContain("{ isDirect, imagePresentationKey: studioOnionSkinCacheKey(onion) },");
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

  it("puts the composite on the group that gets cached, not on a child", () => {
    const group = source("./BlendIsolationGroup.tsx");
    // Caching is what makes Konva draw the subtree as one bitmap and apply the mode a single time.
    expect(group).toContain("node.cache({ pixelRatio: cachePixelRatio })");
    expect(group).toContain("node.clearCache()");
    expect(group).toContain("if (rect.width > 0 && rect.height > 0)");
    // The ref'd (cached) Group must be the one carrying the composite. On a child it would isolate
    // the stroke without ever blending it into the layer below.
    const groupTag = /<Group\s+ref=\{ref\}[\s\S]*?>/u.exec(group)?.[0] ?? "";
    expect(groupTag).not.toBe("");
    expect(groupTag).toContain("globalCompositeOperation={composite}");
    expect(groupTag).toContain("{...studioKonvaPanelClip(clip)}");
    expect(group).toContain("const cacheRect = shadowed ?? rect;");
    expect(group).toContain("node.cache({ ...studioFrameClipCacheBounds(cacheRect, currentClip), pixelRatio: cachePixelRatio })");
  });

  it("re-caches when the element's rendered result changes", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const group = source("./BlendIsolationGroup.tsx");
    // A cache that never invalidates would freeze the stroke at its first painted state.
    expect(group).toContain("[cacheKey, clipKey]");
    expect(group).toContain("const clipKey = JSON.stringify(clip)");
    expect(group).toContain("useLayoutEffect(() => { clipRef.current = clip; }, [clip])");
    // 무엇이 바뀌면 다시 만드는지는 `studio-blend-cache-key.test.ts`가 확인한다.
    expect(viewport).toMatch(/const blendCacheKey = isolatedComposite\s+\? studioBlendCacheKey\(el, \{/u);
  });

  it("페이지의 요소는 렌더 트리로 그리고, 클리핑 기준과 묶음에 든 요소도 자기 마스크까지 적용한 그림을 쓴다", () => {
    const viewport = source("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    // 클리핑·보정·합성 폴더를 어떻게 감싸는지는 `studio-document-tree.test.tsx`가 실제 픽셀로 확인한다.
    expect(viewport).toMatch(/const mainEls = renderStudioDocumentTree\(renderTree, \{\s+renderElement: renderWithOwnMask,/u);
    expect(viewport).toMatch(/buildStudioLiveAdjustmentRenderTree\(canvasRenderElements, isShown, \{\s+groups,/u);
  });
});
