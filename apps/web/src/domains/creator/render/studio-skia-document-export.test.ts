// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import type { SkiaDocumentFrame, SkiaDocumentRenderer } from "@toonstudio/studio-engine-skia";

import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import { captureStudioSkiaDocumentForExport } from "./studio-skia-document-export";

function frame(id: string, x = 0): El {
  return {
    id,
    type: "frame",
    x,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    bgColor: "#ffffff",
    stroke: "#000000",
    strokeWidth: 1,
  } as El;
}

function page(patch: Partial<PageState> = {}): PageState {
  return {
    id: "page-1",
    elements: [frame("page-frame", 120)],
    bg: "#fefefe",
    bgGrad: null,
    canvasH: 300,
    ...patch,
  };
}

function rendererHarness() {
  let presented: SkiaDocumentFrame | null = null;
  const renderer: SkiaDocumentRenderer = {
    present: vi.fn(async (next) => {
      presented = next;
      return {
        status: "presented" as const,
        revision: next.revision,
        stats: {
          compiledItems: next.items.length,
          compiledBatches: 1,
          cachedBatches: 1,
          cachedItems: next.items.length,
          paintedItems: next.items.length,
          presentation: "full" as const,
          pictureBytes: 1,
          retainedSnapshotBytes: 0,
          gpuCacheBytes: 1,
          imageTextureBytes: 0,
          cachedImages: 0,
          fontBytes: 0,
          cachedFonts: 0,
          frameMs: 1,
          interactiveReadbacks: 0 as const,
        },
      };
    }),
    snapshotPng: vi.fn((revision) =>
      presented?.revision === revision ? Uint8Array.of(1, 2, 3) : null
    ),
    dispose: vi.fn(),
  };
  return { renderer, get presented() { return presented; } };
}

function dependencies(harness = rendererHarness()) {
  const projection = {
    sources: new Map(),
    hasLiveFrames: false,
    release: vi.fn(),
  };
  const output = document.createElement("canvas");
  return {
    harness,
    projection,
    output,
    value: {
      createRenderer: vi.fn(async () => harness.renderer),
      prepareSpecialistProjection: vi.fn(async () => projection),
      createCanvas: vi.fn(() => document.createElement("canvas")),
      decodePng: vi.fn(async (_bytes: Uint8Array, width: number, height: number) => {
        output.width = width;
        output.height = height;
        return output;
      }),
    },
  };
}

describe("detached Skia document export", () => {
  it("renders solid background, master, and page in exact z-order at export scale", async () => {
    const deps = dependencies();
    const result = await captureStudioSkiaDocumentForExport({
      page: page(),
      masterElements: [frame("master-frame")],
      exportScale: 2,
      transparent: false,
    }, deps.value);

    expect(result).toMatchObject({ status: "captured" });
    expect(deps.harness.presented?.items.map((item) => item.id)).toEqual([
      "__toonspectrum_skia_export_background__",
      "master-frame",
      "page-frame",
    ]);
    expect(deps.harness.presented).toMatchObject({ width: 720, height: 300, dpr: 2 });
    expect(deps.output).toMatchObject({ width: 1440, height: 600 });
    expect(deps.output.dataset.studioRasterExportBackend).toBe("skia-document");
    expect(deps.projection.release).toHaveBeenCalledWith({ invalidateLiveFrames: true });
    expect(deps.harness.renderer.dispose).toHaveBeenCalledOnce();
  });

  it("소수 배율에서도 고른 크기와 같은 정수 크기로 만든다", async () => {
    const deps = dependencies();
    // B5 원고(1760×2508): 720 × (1760 / 720)은 1760.0000000000002라서, 올림하면 1761px이 된다.
    await captureStudioSkiaDocumentForExport({ page: page({ canvasH: 1026 }), exportScale: 1760 / 720, transparent: false }, deps.value);
    expect(deps.output).toMatchObject({ width: 1760, height: 2508 });
  });

  it.each([false, true])("지우개 마스크 뒤에만 종이를 합성하고 투명 출력 선택을 지킨다 (%s)", async transparent => {
    const deps = dependencies();
    const paperPass = vi.fn();
    const context = { save: vi.fn(), restore: vi.fn(), globalCompositeOperation: "source-over", fillStyle: "",
      fillRect(...size: number[]) { paperPass(this.globalCompositeOperation, this.fillStyle, size); } };
    Object.defineProperty(deps.output, "getContext", { value: () => context });
    const result = await captureStudioSkiaDocumentForExport({
      page: page({ bg: "#aabbcc", elements: [{ id: "erase", type: "draw", kind: "freehand",
        brush: "standard-eraser", mode: "eraser", strokeWidth: 20, opacity: 1, stroke: "#000",
        points: [8, 8, 20, 20], pressures: [1, 1], sampleSpacing: 1 }] }),
      transparent, exportScale: 1,
    }, deps.value);
    expect(result.status).toBe("captured");
    expect(deps.harness.presented?.items.map(item => item.id)).toEqual(["erase"]);
    if (transparent) expect(paperPass).not.toHaveBeenCalled();
    else expect(paperPass).toHaveBeenCalledWith("destination-over", "#aabbcc", [0, 0, 720, 300]);
  });

  it.each([
    [false, [["#FAF8F3", [48, 32, 800, 440]], ["#ffffff", [0, 0, 1440, 600]]]],
    // 투명하게 내보내면 페이지의 배경만 빠진다. 컷의 종이는 캔버스처럼 지운 자리에 남는다.
    [true, [["#FAF8F3", [48, 32, 800, 440]]]],
  ] as const)("크림 패널 위 지우개 출력 시 페이지 배경 전에 패널 색지 바탕을 destination-over로 합성한다 (투명 %s)", async (transparent, papers) => {
    const deps = dependencies();
    const calls: Array<{ op: string; fill: string; rect: number[] }> = [];
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      globalCompositeOperation: "source-over",
      fillStyle: "",
      fillRect(...rect: number[]) {
        calls.push({ op: this.globalCompositeOperation, fill: this.fillStyle, rect });
      },
    };
    Object.defineProperty(deps.output, "getContext", { value: () => context });
    const creamFrame = {
      ...frame("cream-panel", 24),
      y: 16,
      width: 400,
      height: 220,
      bgColor: "#FAF8F3",
    } as El;
    const result = await captureStudioSkiaDocumentForExport({
      page: page({
        bg: "#ffffff",
        elements: [
          creamFrame,
          {
            id: "erase",
            type: "draw",
            kind: "freehand",
            brush: "standard-eraser",
            mode: "eraser",
            strokeWidth: 20,
            opacity: 1,
            stroke: "#000",
            points: [40, 40, 120, 40],
            pressures: [1, 1],
            sampleSpacing: 1,
          },
        ],
      }),
      transparent,
      exportScale: 2,
    }, deps.value);

    expect(result.status).toBe("captured");
    expect(calls).toEqual(papers.map(([fill, rect]) => ({ op: "destination-over", fill, rect })));
  });

  it("keeps transparent exports free of the authored page background", async () => {
    const deps = dependencies();
    const result = await captureStudioSkiaDocumentForExport({
      page: page(),
      exportScale: 1,
      transparent: true,
    }, deps.value);

    expect(result.status).toBe("captured");
    expect(deps.harness.presented?.items.map((item) => item.id)).toEqual(["page-frame"]);
  });

  it("does not approximate gradient, paper, timeline, or over-budget documents", async () => {
    for (const candidate of [
      page({ bgGrad: ["#fff", "#000"] }),
      page({ paperSurface: { kind: "cold-press", seed: 1 } }),
      page({
        animTimeline: { fps: 24, frameCount: 1, tracks: {} } as PageState["animTimeline"],
      }),
      page({ canvasH: 9000 }),
    ]) {
      const deps = dependencies();
      const result = await captureStudioSkiaDocumentForExport({
        page: candidate,
        exportScale: 1,
        transparent: false,
      }, deps.value);
      expect(result.status).toBe("unsupported");
      expect(deps.value.createRenderer).not.toHaveBeenCalled();
    }
  });

  it.each([
    { name: "보통 폴더", folder: {}, paper: "first" },
    { name: "섞이는 폴더", folder: { blendMode: "multiply" }, paper: "last" },
  ])("$name는 한 장으로 합쳐 내보내고, 섞이는 폴더 밑에는 화면처럼 종이를 나중에 깐다", async ({ folder, paper }) => {
    const deps = dependencies();
    const paperPass = vi.fn();
    Object.defineProperty(deps.output, "getContext", { value: () => ({ save: vi.fn(), restore: vi.fn(), fillRect: paperPass }) });
    const result = await captureStudioSkiaDocumentForExport({
      page: page({
        elements: [frame("page-frame", 120), { ...frame("folded-frame"), groupId: "sheet" } as El],
        groups: [{ id: "sheet", name: "폴더", compositePath: [{ id: "folder", ...folder }] }],
      }),
      exportScale: 1,
      transparent: false,
    }, deps.value);
    expect(result).toMatchObject({ status: "captured", ownedDocumentIds: ["page-frame", "folded-frame"] });
    const items = deps.harness.presented?.items ?? [];
    expect(items.at(-1)?.folder?.items.map(({ id }) => id)).toEqual(["folded-frame"]);
    expect(items.some(({ id }) => id === "__toonspectrum_skia_export_background__")).toBe(paper === "first");
    expect(paperPass.mock.calls.length > 0).toBe(paper === "last");
  });

  it.each([
    { name: "보통 그림", blendMode: undefined, folder: null, paper: "first" },
    { name: "섞이는 그림", blendMode: "multiply", folder: null, paper: "last" },
    { name: "보통 폴더 안의 섞이는 그림", blendMode: "multiply", folder: {}, paper: "first" },
  ])("$name: 종이와 섞일 수 있을 때만 화면처럼 종이를 나중에 깐다", async ({ blendMode, folder, paper }) => {
    const deps = dependencies();
    const paperPass = vi.fn();
    const context = { save: vi.fn(), restore: vi.fn(), globalCompositeOperation: "source-over", fillStyle: "",
      fillRect(...rect: number[]) { paperPass(this.globalCompositeOperation, this.fillStyle, rect); } };
    Object.defineProperty(deps.output, "getContext", { value: () => context });
    const image = { id: "shade", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 40, height: 40, rotation: 0, blendMode, groupId: folder ? "sheet" : undefined } as El;
    const result = await captureStudioSkiaDocumentForExport({
      page: page({
        bg: "#f2e6c8", elements: [frame("panel", 120), image],
        groups: folder ? [{ id: "sheet", name: "폴더", compositePath: [{ id: "folder", ...folder }] }] : [],
      }),
      exportScale: 1, transparent: false,
    }, deps.value);
    expect(result).toMatchObject({ status: "captured", ownedDocumentIds: ["panel", "shade"] });
    const isFirst = deps.harness.presented?.items.some(({ id }) => id === "__toonspectrum_skia_export_background__");
    expect(isFirst).toBe(paper === "first");
    // 지운 것이 없으면 컷의 색지는 화면에도 따로 깔리지 않는다. 반투명한 컷이 두 번 칠해지면 안 된다.
    expect(paperPass.mock.calls).toEqual(paper === "last" ? [["destination-over", "#f2e6c8", [0, 0, 720, 300]]] : []);
  });

  it("아래에 클리핑한 폴더가 있는 페이지는 맡지 않고, 그 폴더를 숨기면 맡는다", async () => {
    const capture = (hidden: boolean) => captureStudioSkiaDocumentForExport({
      page: page({
        elements: [frame("page-frame", 120), { ...frame("folded-frame"), groupId: "sheet" } as El],
        groups: [{ id: "sheet", name: "폴더", hidden, compositePath: [{ id: "folder", clipBelow: true }] }],
      }),
      exportScale: 1,
      transparent: false,
    }, dependencies().value);
    expect(await capture(false)).toEqual({ status: "unsupported", reason: "unsupported-composite-folder" });
    expect((await capture(true)).status).toBe("captured");
  });

  it("requires an exact presented receipt and snapshot before publishing pixels", async () => {
    const deps = dependencies();
    vi.mocked(deps.harness.renderer.snapshotPng).mockReturnValue(null);
    const result = await captureStudioSkiaDocumentForExport({
      page: page(),
      exportScale: 1,
      transparent: false,
    }, deps.value);

    expect(result).toEqual({
      status: "unavailable",
      reason: "document-export-snapshot-unavailable",
    });
    expect(deps.value.decodePng).not.toHaveBeenCalled();
    expect(deps.projection.release).toHaveBeenCalledOnce();
  });

  it("honors group visibility and page-level master suppression", async () => {
    const deps = dependencies();
    const hidden = { ...frame("hidden-frame"), groupId: "hidden" } as El;
    const result = await captureStudioSkiaDocumentForExport({
      page: page({
        hideMaster: true,
        elements: [hidden, frame("visible-frame")],
        groups: [{ id: "hidden", name: "hidden", hidden: true }],
      }),
      masterElements: [frame("master-frame")],
      exportScale: 1,
      transparent: true,
    }, deps.value);

    expect(result.status).toBe("captured");
    expect(deps.harness.presented?.items.map((item) => item.id)).toEqual(["visible-frame"]);
  });
});

describe("bounded document-space Skia captures", () => {
  it("captures a small region of a long page with the original document and camera coordinates", async () => {
    const deps = dependencies();
    const result = await captureStudioSkiaDocumentForExport({
      page: page({ canvasH: 30_000 }), transparent: false, exportScale: 1,
      captureRect: { x: 20, y: 20_000, width: 11, height: 11 },
    }, deps.value);
    expect(result.status).toBe("captured");
    expect(deps.harness.presented).toMatchObject({
      width: 11, height: 11, documentWidth: 720, documentHeight: 30_000,
      camera: { offsetX: -20, offsetY: -20_000, scaleX: 1, scaleY: 1, rotation: 0 },
    });
    expect(deps.output).toMatchObject({ width: 11, height: 11 });
    expect(deps.projection.release).toHaveBeenCalledOnce();
    expect(deps.harness.renderer.dispose).toHaveBeenCalledOnce();
  });

  it.each([
    { x: -1, y: 0, width: 5, height: 5 },
    { x: 719, y: 0, width: 2, height: 5 },
    { x: 0.5, y: 0, width: 5, height: 5 },
    { x: 0, y: 299, width: 5, height: 2 },
  ])("rejects an invalid crop before allocating a renderer: %j", async captureRect => {
    const deps = dependencies();
    expect(await captureStudioSkiaDocumentForExport({
      page: page(), transparent: true, exportScale: 1, captureRect,
    }, deps.value)).toEqual({ status: "unsupported", reason: "invalid-capture-rect" });
    expect(deps.value.createRenderer).not.toHaveBeenCalled();
  });

  it("translates the retained paper pass with the crop after erasing", async () => {
    const deps = dependencies();
    const context = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(),
      globalCompositeOperation: "source-over", fillStyle: "", fillRect: vi.fn() };
    Object.defineProperty(deps.output, "getContext", { value: () => context });
    const result = await captureStudioSkiaDocumentForExport({
      page: page({ elements: [{ id: "erase", type: "draw", kind: "freehand",
        brush: "standard-eraser", mode: "eraser", strokeWidth: 20, opacity: 1, stroke: "#000",
        points: [8, 8, 20, 20], pressures: [1, 1], sampleSpacing: 1 }] }),
      transparent: false, exportScale: 2, captureRect: { x: 10, y: 10, width: 11, height: 11 },
    }, deps.value);
    expect(result.status).toBe("captured");
    expect(context.translate).toHaveBeenCalledExactlyOnceWith(-20, -20);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 1440, 600);
    expect(context.globalCompositeOperation).toBe("destination-over");
  });

  it.each([719, 721, 1441])("native 폭 %s를 투명/불투명 모두 scale1로 보존한다", async documentWidth => {
    for (const transparent of [true, false]) {
      const deps = dependencies();
      const result = await captureStudioSkiaDocumentForExport({
        page: page({ canvasH: 83 }), documentWidth, exportScale: 1, transparent,
      }, deps.value);
      expect(result.status).toBe("captured");
      expect(deps.harness.presented).toMatchObject({
        width: documentWidth, height: 83, documentWidth, documentHeight: 83, dpr: 1,
      });
      expect(deps.output).toMatchObject({ width: documentWidth, height: 83 });
    }
  });

  it.each([0, -1, 2.5, Number.NaN, 8193])("유효하지 않은 native documentWidth %s는 렌더 전에 거부한다", async documentWidth => {
    const deps = dependencies();
    const result = await captureStudioSkiaDocumentForExport({
      page: page(), documentWidth, exportScale: 1, transparent: true,
    }, deps.value);
    expect(result.status).toBe("unsupported");
    expect(deps.value.createRenderer).not.toHaveBeenCalled();
    expect(deps.value.decodePng).not.toHaveBeenCalled();
  });

  it("native 폭의 마지막 픽셀 crop은 허용하고 범위를 넘긴 crop은 거부한다", async () => {
    const deps = dependencies();
    const request = { page: page({ canvasH: 83 }), documentWidth: 721, exportScale: 1, transparent: true };
    const last = await captureStudioSkiaDocumentForExport({
      ...request, captureRect: { x: 720, y: 0, width: 1, height: 1 },
    }, deps.value);
    expect(last.status).toBe("captured");
    expect(deps.harness.presented).toMatchObject({ width: 1, height: 1, documentWidth: 721 });
    expect(deps.output).toMatchObject({ width: 1, height: 1 });
    const outside = dependencies();
    expect((await captureStudioSkiaDocumentForExport({
      ...request, captureRect: { x: 721, y: 0, width: 1, height: 1 },
    }, outside.value)).status).toBe("unsupported");
    expect(outside.value.createRenderer).not.toHaveBeenCalled();
  });
});
