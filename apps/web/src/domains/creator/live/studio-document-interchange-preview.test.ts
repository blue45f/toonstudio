import { describe, expect, it } from "vitest";

import {
  createStudioCbzImportLossPreview,
  createStudioOpenRasterImportLossPreview,
  createStudioPsdImportLossPreview,
} from "../project/document-interchange-preview";
import { buildPsdAdjustmentImportReport } from "../export/psd-adjustment-report";
import { summarizeStudioInterchangeLoss } from "../workspace/interchange-loss-preview";

import type { StudioCbzImportResult } from "../workspace/cbz-interchange";
import type { StudioOpenRasterImportResult } from "../studio-openraster-interchange";
import type { PsdImportResult } from "../studio-psd-import";

const OPTIONS = { canvasWidth: 1_080, maxEmbeddedBytes: 64 * 1024 * 1024 } as const;

describe("studio document interchange preview adapters", () => {
  it("explains PSD raster proxy and skipped editing features before applying", () => {
    const preview = createStudioPsdImportLossPreview("episode.psd", {
      elements: [{ id: "layer", type: "image" } as never],
      sourceWidth: 2_160,
      sourceHeight: 4_000,
      scale: 0.5,
      skipped: [{ code: "passthrough", params: { name: "텍스트 레이어", detail: "래스터화했습니다." } }],
    } satisfies PsdImportResult, OPTIONS);
    const summary = summarizeStudioInterchangeLoss(preview);

    expect(preview.proxy).toMatchObject({ enabled: true, originalRetained: false });
    expect(summary.status).toBe("review");
    expect(summary.findings.find((finding) => finding.category === "resolution")).toMatchObject({
      resultValue: "1,080 × 2,000 px",
      severity: "warning",
    });
    expect(summary.findings.find((finding) => finding.category === "editability")?.notes).toContain(
      "텍스트 레이어: 래스터화했습니다.",
    );
  });

  it("shows the PSD adjustment support table and per-file fidelity report in the preview", () => {
    const restored = [
      { name: "레벨1", kind: "levels" as const, notes: [] as readonly string[] },
      {
        name: "룩업1",
        kind: "color-lookup" as const,
        notes: ["LUT 데이터가 PSD에 들어 있지 않아 파라미터만 보존했어요. 픽셀에는 적용되지 않아요."] as readonly string[],
      },
    ];
    const preview = createStudioPsdImportLossPreview("adjust.psd", {
      elements: [{ id: "layer", type: "image" } as never],
      adjustmentLayers: restored.map((layer, index) => ({
        id: `adj-${index}`,
        stackIndex: index + 1,
        ...layer,
        parameters: {},
      })),
      adjustmentReport: buildPsdAdjustmentImportReport(restored, []),
      sourceWidth: 1_080,
      sourceHeight: 1_920,
      scale: 1,
      skipped: [],
    } satisfies PsdImportResult, OPTIONS);

    // 레이어 수에 조정 레이어가 포함된다(래스터 1 + 조정 2).
    expect(preview.source.layerCount).toBe(3);
    expect(preview.result.layerCount).toBe(3);
    const messages = (preview.constraints ?? []).map((constraint) => constraint.message);
    expect(messages.some((message) => message.includes("대응표(전체 16종)"))).toBe(true);
    expect(messages.some((message) => message.includes("조정 레이어 2개 — 복원 2개(정확 1 · 근사 0 · 파라미터만 보존 1) · 제외 0개"))).toBe(true);
    expect(messages.some((message) => message.includes("룩업1(컬러 룩업): 파라미터만 보존"))).toBe(true);
    // 정확 변환 행은 상세 고지로 늘어놓지 않는다.
    expect(messages.some((message) => message.includes("레벨1(레벨): 정확"))).toBe(false);
  });

  it("maps the structured PSD feature manifest into loss-preview categories", () => {
    const preview = createStudioPsdImportLossPreview("profile.psd", {
      elements: [{ id: "layer", type: "image" } as never],
      sourceWidth: 1_080,
      sourceHeight: 1_920,
      scale: 1,
      skipped: [],
      lossManifest: {
        direction: "import",
        source: {
          container: "psd",
          width: 1_080,
          height: 1_920,
          channels: 4,
          bitsPerChannel: 8,
          colorMode: "RGB",
        },
        target: {
          container: "studio",
          width: 1_080,
          height: 1_920,
          channels: 4,
          bitsPerChannel: 8,
          colorMode: "sRGB",
        },
        decisions: [
          {
            feature: "layer-mask",
            disposition: "rasterized",
            count: 2,
            message: "벡터 마스크 2개를 래스터화합니다.",
          },
          {
            feature: "color-space",
            disposition: "rasterized",
            count: 1,
            message: "ICC 프로필은 유지하지 않습니다.",
          },
        ],
        budgets: {
          maxFileBytes: 128,
          maxDecodedBytes: 128,
          maxDimensionPx: 30_000,
        },
        alternatives: ["원본 PSD 보관"],
      },
    } satisfies PsdImportResult, OPTIONS);

    expect(preview.source.colorSpace).toBe("RGB 8bit");
    expect(preview.result.colorSpace).toBe("sRGB 8bit");
    expect(preview.constraints).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: "alpha", message: expect.stringContaining("벡터 마스크") }),
      expect.objectContaining({ category: "color-space", message: expect.stringContaining("ICC") }),
    ]));
  });

  it("blocks PSD application when converted layer payloads exceed the durable project budget", () => {
    const preview = createStudioPsdImportLossPreview("large.psd", {
      elements: [{
        id: "layer",
        type: "image",
        // Decoded bytes fit 32, but the data URL stored in project JSON does not.
        src: `data:image/png;base64,${"A".repeat(40)}`,
      } as never],
      sourceWidth: 1_080,
      sourceHeight: 1_080,
      scale: 1,
      skipped: [],
    } satisfies PsdImportResult, { canvasWidth: 1_080, maxEmbeddedBytes: 32 });

    expect(summarizeStudioInterchangeLoss(preview)).toMatchObject({
      status: "blocked",
      canConfirm: false,
    });
  });

  it("counts editable PNG maskSrc together with its raster source in the durable PSD budget", () => {
    const preview = createStudioPsdImportLossPreview("masked.psd", {
      elements: [{
        id: "layer",
        type: "image",
        src: `data:image/webp;base64,${"A".repeat(20)}`,
        maskSrc: `data:image/png;base64,${"B".repeat(20)}`,
      } as never],
      sourceWidth: 1_080,
      sourceHeight: 1_080,
      scale: 1,
      skipped: [],
    } satisfies PsdImportResult, { canvasWidth: 1_080, maxEmbeddedBytes: 64 });

    expect(preview.proxy?.format).toBe("WebP 레이어 + 무손실 PNG 마스크");
    expect(summarizeStudioInterchangeLoss(preview)).toMatchObject({
      status: "blocked",
      canConfirm: false,
    });
  });

  it("blocks ORA confirmation when durable embedded image bytes exceed the device profile", () => {
    const preview = createStudioOpenRasterImportLossPreview("large.ora", {
      width: 2_000,
      height: 3_000,
      // 48MiB raw expands beyond the 64MiB durable data-URL budget.
      layers: [{ byteLength: 48 * 1024 * 1024 }] as never,
      groups: [],
      mergedImage: new Blob(),
      thumbnail: new Blob(),
      mergedImageInfo: { colorType: 6 } as never,
      thumbnailInfo: {} as never,
      summary: {} as never,
      warnings: [],
    } satisfies StudioOpenRasterImportResult, OPTIONS);
    const summary = summarizeStudioInterchangeLoss(preview);

    expect(summary.status).toBe("blocked");
    expect(summary.canConfirm).toBe(false);
    expect(summary.findings.find((finding) => finding.category === "editability")?.notes[0]).toContain(
      "프로젝트 포함 한도 64MB",
    );
  });

  it("warns when nested ORA group compositing must be flattened and approximated", () => {
    const preview = createStudioOpenRasterImportLossPreview("groups.ora", {
      width: 1_080,
      height: 1_920,
      layers: [{ byteLength: 10 }] as never,
      groups: [{
        depth: 2,
        isolation: "auto",
        opacity: 0.5,
        blendMode: "multiply",
      }] as never,
      mergedImage: new Blob(),
      thumbnail: new Blob(),
      mergedImageInfo: { colorType: 6 } as never,
      thumbnailInfo: {} as never,
      summary: {} as never,
      warnings: [],
    } satisfies StudioOpenRasterImportResult, OPTIONS);
    const layerFinding = summarizeStudioInterchangeLoss(preview).findings.find(
      (finding) => finding.category === "layers",
    );

    expect(layerFinding?.severity).toBe("warning");
    expect(layerFinding?.notes.join(" ")).toContain("Studio 그룹 하나로");
    expect(layerFinding?.notes.join(" ")).toContain("그룹 단위");
  });

  it("preserves CBZ page count but clearly reports canvas-fit display scaling", () => {
    const preview = createStudioCbzImportLossPreview("episode.cbz", {
      pages: [{ width: 2_000, height: 4_000 }] as never,
      metadata: {},
      summary: {
        pageCount: 1,
        totalEncodedBytes: 1_000,
        totalDecodedPixels: 8_000_000,
        totalDecodedBytes: 32_000_000,
        maxWidth: 2_000,
        maxHeight: 4_000,
        hasComicInfo: false,
        ignoredEntryCount: 0,
      },
      warnings: [{ code: "COMICINFO_MISSING", variant: "missing" }],
    } satisfies StudioCbzImportResult, OPTIONS);
    const summary = summarizeStudioInterchangeLoss(preview);

    expect(preview.source.pageCount).toBe(1);
    expect(preview.result).toMatchObject({ pageCount: 1, width: 1_080, height: 2_160 });
    expect(summary.status).toBe("review");
    expect(summary.findings.find((finding) => finding.category === "resolution")?.notes).toContain(
      "원본 픽셀은 보관하지만 1,080px Studio 페이지 폭에 맞춰 표시 크기를 조정해요.",
    );
  });

  it("blocks a CBZ that would exceed the persisted Studio page limit", () => {
    const pages = Array.from({ length: 2 }, (_, index) => ({
      path: `${index + 1}.png`,
      width: 1_080,
      height: 1_920,
    })) as never;
    const preview = createStudioCbzImportLossPreview("long.cbz", {
      pages,
      metadata: {},
      summary: {
        pageCount: 2,
        totalEncodedBytes: 1_000,
        totalDecodedPixels: 1,
        totalDecodedBytes: 4,
        maxWidth: 1_080,
        maxHeight: 1_920,
        hasComicInfo: false,
        ignoredEntryCount: 0,
      },
      warnings: [],
    } satisfies StudioCbzImportResult, { ...OPTIONS, currentPageCount: 199 });

    expect(summarizeStudioInterchangeLoss(preview)).toMatchObject({
      status: "blocked",
      canConfirm: false,
    });
  });

  it("uses one real representative CBZ page and aggregates repeated codec warnings", () => {
    const warnings = Array.from({ length: 100 }, (_, index) => ({
      code: "IGNORED_ENTRY" as const,
      variant: "nonImage" as const,
      params: { path: `entry-${index + 1}` },
    }));
    const preview = createStudioCbzImportLossPreview("mixed.cbz", {
      pages: [
        { width: 2_000, height: 1_000 },
        { width: 1_000, height: 3_000 },
      ] as never,
      metadata: {},
      summary: {
        pageCount: 2,
        totalEncodedBytes: 1_000,
        totalDecodedPixels: 5_000_000,
        totalDecodedBytes: 20_000_000,
        maxWidth: 2_000,
        maxHeight: 3_000,
        hasComicInfo: false,
        ignoredEntryCount: 100,
      },
      warnings,
    } satisfies StudioCbzImportResult, OPTIONS);
    const summary = summarizeStudioInterchangeLoss(preview);

    expect(preview.source).toMatchObject({ width: 1_000, height: 3_000 });
    expect(preview.source).not.toMatchObject({ width: 2_000, height: 3_000 });
    const notes = summary.findings.flatMap((finding) => finding.notes);
    expect(notes.filter((note) => note.includes("같은 유형"))).toHaveLength(1);
    expect(notes.join(" ")).toContain("100건");
  });

  it("blocks a page whose fitted height cannot be persisted", () => {
    const preview = createStudioCbzImportLossPreview("tall.cbz", {
      pages: [{ width: 1, height: 100_001 }] as never,
      metadata: {},
      summary: {
        pageCount: 1,
        totalEncodedBytes: 1,
        totalDecodedPixels: 100_001,
        totalDecodedBytes: 400_004,
        maxWidth: 1,
        maxHeight: 100_001,
        hasComicInfo: false,
        ignoredEntryCount: 0,
      },
      warnings: [],
    } satisfies StudioCbzImportResult, OPTIONS);

    expect(summarizeStudioInterchangeLoss(preview)).toMatchObject({
      status: "blocked",
      canConfirm: false,
    });
  });
});


it("distinguishes retained native PNG pixels from reduced page placement and legacy proxies", () => {
  const preview = createStudioPsdImportLossPreview("original.psd", {
    layerPixelStorage: "native-png", sourceWidth: 2560, sourceHeight: 1600,
    scale: 1080 / 2560, skipped: [],
    elements: [{ id: "native", type: "image", src: "data:image/png;base64,NATIVE", x: 0, y: 0, width: 1080, height: 675, rotation: 0 }],
  }, OPTIONS);
  expect(preview.proxy?.enabled).toBe(false);
  expect(preview.proxy?.format).toBe("원본 해상도 PNG 레이어");
  expect(preview.result.width).toBe(1080);
  expect(preview.source.width).toBe(2560);
  expect(preview.constraints?.some((constraint) => constraint.message.includes("원본 픽셀을 무손실 PNG"))).toBe(true);
  expect(preview.constraints?.some((constraint) => constraint.message.includes("편집 구조가 모두 그대로 남는다는 뜻은 아니에요"))).toBe(true);
});
