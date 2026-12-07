import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { studioBrushCatalogItemById } from "./studio-brush-catalog";
import { resolveStudioBrushWithAuditFallbackId } from "./studio-brush-canonical-dedupe";
import {
  buildProceduralBrushMotifPrimitives,
  listStudioBrushDedupeClustersSummary,
  resolveStudioBrushDedupeClusterView,
  synthesizeLazyBrushFingerprintBackdrop,
} from "./studio-brush-library-dedupe-view";
import { LargeBrushPreview, StudioBrushLibrarySheet } from "./StudioBrushLibrarySheet";

describe("studio-brush-library-dedupe-view", () => {
  it("16개 시각 중복 클러스터 요약을 O(N²) 전체 감사 없이 즉시 제공하고 100% 별칭 fallback을 보존한다", () => {
    const summary = listStudioBrushDedupeClustersSummary();
    expect(summary.totalClusters).toBe(16);
    expect(summary.baselineDuplicatePairs).toBe(46);
    expect(summary.mergedCanonicalCount).toBeGreaterThanOrEqual(3);

    expect(resolveStudioBrushWithAuditFallbackId("procreate-shale-brush")).toBe("calligraphy-brush");
    expect(resolveStudioBrushWithAuditFallbackId("gm-oriental-bold-flat-calligraphy")).toBe("calligraphy-brush");
    expect(resolveStudioBrushWithAuditFallbackId("magma-pixel-crisp-1px")).toBe("pixel-pen");

    const oilView = resolveStudioBrushDedupeClusterView("oil-paint");
    expect(oilView).not.toBeNull();
    expect(oilView?.clusterId).toBe("dup-cluster-05");
    expect(oilView?.variants.some((v) => v.id === "csp-palette-knife")).toBe(true);
    expect(oilView?.variants.some((v) => v.id === "oil-paint" && v.isCanonical)).toBe(true);

    const charcoalView = resolveStudioBrushDedupeClusterView("csp-chalk");
    expect(charcoalView?.clusterId).toBe("dup-cluster-07");
  });

  it("지연 64×32 스트로크 지문을 매체별로 차별화하고 LRU 캐시로 재사용하며 비음수 모티프 SVG를 만든다", () => {
    const pencil = synthesizeLazyBrushFingerprintBackdrop({
      id: "pencil-grain",
      mediaGroup: "pencil",
      defaultOpacity: 0.78,
      operation: "paint",
    });
    const watercolor = synthesizeLazyBrushFingerprintBackdrop({
      id: "watercolor",
      mediaGroup: "watercolor",
      defaultOpacity: 0.56,
      operation: "paint",
    });
    expect(pencil.cells.length).toBeGreaterThan(0);
    expect(watercolor.cells.length).toBeGreaterThan(0);
    expect(pencil.metrics.toothContrast).not.toBe(watercolor.metrics.toothContrast);
    expect(pencil.cells.every((c) => c.x >= 0 && c.y >= 0 && c.width > 0 && c.height > 0)).toBe(true);

    // LRU 히트 동일 참조 반환
    expect(
      synthesizeLazyBrushFingerprintBackdrop({
        id: "pencil-grain",
        mediaGroup: "pencil",
        defaultOpacity: 0.78,
        operation: "paint",
      }),
    ).toBe(pencil);

    const heart = buildProceduralBrushMotifPrimitives("heart-stamp", 123, 0.25);
    expect(heart.items[0]).toMatchObject({ kind: "path" });

    const oilItem = studioBrushCatalogItemById("oil-impasto-heavy")!;
    expect(oilItem).not.toBeNull();
    const previewHtml = renderToStaticMarkup(createElement(LargeBrushPreview, { item: oilItem, active: false }));
    expect(previewHtml).toContain('data-studio-brush-fingerprint-64x32="true"');

    const sheetHtml = renderToStaticMarkup(
      createElement(StudioBrushLibrarySheet, {
        open: true,
        embedded: true,
        activeBrushId: "oil-impasto-heavy",
        restoredView: { tab: "all", query: "", viewMode: "stroke" },
        onClose: vi.fn(),
        onSelect: vi.fn(),
      }),
    );
    expect(sheetHtml).toContain("유사 변형");
    expect(sheetHtml).toContain('data-studio-brush-dedupe-details="dup-cluster-05"');
  });
});
