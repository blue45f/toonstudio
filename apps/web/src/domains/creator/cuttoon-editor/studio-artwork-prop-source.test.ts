// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderStudioArtworkProp, selectStudioArtworkSources } from "./studio-artwork-prop-source";
import { selectAllPixels } from "../studio-selection-tools";
import type { El } from "../studio-element-model";
import type { StudioArtworkSelection } from "./studio-artwork-selection";

const runtime = vi.hoisted(() => ({
  snapshot: vi.fn(),
  worker: vi.fn(),
  encode: vi.fn(),
  output: vi.fn(),
  move: vi.fn(),
  rotate: vi.fn(),
  translate: vi.fn(),
  rect: vi.fn(),
  panelFill: vi.fn(),
  eraseEdge: vi.fn(),
  scale: vi.fn(),
  buffers: [] as HTMLCanvasElement[],
}));

vi.mock("../layer/studio-layer-lift-source-snapshot", () => ({
  createStudioLayerLiftSourceSnapshot: runtime.snapshot,
}));
vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  encodeStudioPixelEditResultPng: runtime.encode,
}));
vi.mock("../drawing/vector-fill-reference", () => ({
  prepareStudioVectorReferenceExport: vi.fn(),
  renderPreparedStudioVectorReference: vi.fn(),
}));
vi.mock("../render/studio-raster-edit-preparation", () => ({
  prepareAndRenderStudioEditableRasterCopy: runtime.worker,
  isStudioEditableRasterCopyPlanCurrent: () => true,
}));
vi.mock("../canvas/studio-canvas-image-io", () => ({
  createPixelEditCanvas: (width: number, height: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    runtime.buffers.push(canvas);
    const ctx = {
      putImageData: runtime.eraseEdge, drawImage: runtime.output, scale: runtime.scale, translate: runtime.translate,
      rotate: runtime.rotate, rect: runtime.rect, globalCompositeOperation: "source-over", beginPath: vi.fn(), moveTo: runtime.move, lineTo: vi.fn(), closePath: vi.fn(),
      save: vi.fn(), restore: vi.fn(), clearRect: vi.fn(),
      fill() { runtime.panelFill(this.globalCompositeOperation); }, fillRect: vi.fn(), getImageData: () => {
        const data = new Uint8ClampedArray(width * height * 4);
        data[3] = 255;
        data[(width + 2) * 4 + 3] = 72;
        return { data };
      },
    };
    return { ctx, canvas };
  },
  loadPixelEditImage: async () => ({ naturalWidth: 4, naturalHeight: 3 }),
}));

const image: Extract<El, { type: "image" }> = {
  id: "flower", type: "image", src: "data:image/png;base64,AA==",
  x: 2, y: 3, width: 4, height: 3, rotation: 0,
};
const line: El = { type: "draw", id: "vase", stroke: "#000", strokeWidth: 1, points: [2, 3, 4, 5] };

function artwork(overrides: Partial<StudioArtworkSelection> = {}): StudioArtworkSelection {
  return {
    ownerId: null, documentKey: "work", pageId: "page", locked: false,
    elements: [image, line], groups: [], hidden: new Set(), ids: [image.id],
    pixels: null, pixelOwner: () => image.id, captureValidity: () => () => true,
    rasterContext: () => { throw new Error("원고 전체를 읽으면 안 됨"); },
    ...overrides,
  };
}
function read(overrides: Partial<StudioArtworkSelection>) {
  return renderStudioArtworkProp(artwork(overrides), new AbortController().signal, () => true);
}

beforeEach(() => {
  vi.clearAllMocks();
  runtime.buffers.length = 0;
});

afterEach(() => { vi.unstubAllGlobals(); });

describe("원고 선택에서 입체 소품용 그림 준비", () => {
  it("여러 레이어는 선택 순서와 관계없이 아래에서 위로 읽고, 누락된 항목은 건너뛰지 않는다", async () => {
    expect(selectStudioArtworkSources(artwork({ ids: [line.id, image.id] }))).toEqual([image, line]);
    expect(await read({ ids: [image.id, "gone"] })).toEqual({ ok: false, reason: "changed" });
    expect(await read({ ids: [image.id, image.id] })).toEqual({ ok: false, reason: "changed" });
    expect(runtime.worker).not.toHaveBeenCalled();
  });

  it("컷 안에 겹쳐 있어도 다른 컷에 연결한 그림과 컷 바깥 그림은 넣지 않는다", () => {
    const frame: El = { type: "frame", id: "cut", x: 0, y: 0, width: 80, height: 80 };
    const elements: El[] = [
      frame, { ...frame, id: "else", x: 84 }, { ...image, frameClipId: "cut" },
      { ...image, id: "link", frameClipId: "else" }, { ...image, id: "free", noClip: true },
      { ...image, id: "hidden", hidden: true },
    ];
    expect(selectStudioArtworkSources(artwork({ elements, ids: ["cut"] })).map((el) => el.id)).toEqual(["flower"]);
  });

  it("편집 잠금, 나만 숨김, 권리가 분리된 모델, 원격 이미지는 디코딩 전에 차단한다", async () => {
    expect(await read({ locked: true })).toEqual({ ok: false, reason: "locked" });
    expect(await read({ hidden: new Set([image.id]) })).toEqual({ ok: false, reason: "locked" });
    expect(await read({ elements: [image, { ...line, locked: true }], ids: [image.id, line.id] }))
      .toEqual({ ok: false, reason: "locked" });
    expect(await read({ elements: [{ ...image, bg3dLtLicensedModelHashes: ["model"] }] }))
      .toEqual({ ok: false, reason: "rights" });
    expect(await read({ elements: [{ ...image, src: "https://example.invalid/picture.png" }] }))
      .toEqual({ ok: false, reason: "rights" });
    expect(runtime.snapshot).not.toHaveBeenCalled();
    expect(runtime.worker).not.toHaveBeenCalled();
    expect(runtime.buffers).toHaveLength(0);
  });

  it("다른 그림의 픽셀 선택이나 과도한 크기를 전체 그림으로 대체하지 않는다", async () => {
    expect(await read({ pixels: selectAllPixels(), pixelOwner: () => "other" }))
      .toEqual({ ok: false, reason: "unsupported" });
    expect(await read({ elements: [{ ...image, width: 40000 }] })).toEqual({ ok: false, reason: "budget" });
    expect(runtime.snapshot).not.toHaveBeenCalled();
  });

  it("선택이 사라져 필터가 페이지 모드로 돌아가거나 요소가 바뀌면 렌더링 자체를 시작하지 않는다", async () => {
    const input = { pageId: "page", width: 4, height: 3, elements: [image, line] };
    expect(await read({ ids: [line.id], rasterContext: () => ({ input }) }))
      .toEqual({ ok: false, reason: "changed" });
    expect(await read({
      ids: [line.id],
      rasterContext: () => ({ input: {
        ...input, elements: [{ ...line, locked: true }], sourceIds: [line.id], includeBackground: false,
      } }),
    })).toEqual({ ok: false, reason: "changed" });
    expect(runtime.worker).not.toHaveBeenCalled();
  });

  it("동일한 원고에서 선택한 그림만 투명하게 합성하고 알파 여백 제거 뒤 임시 캔버스를 비운다", async () => {
    const rendered = { dataUrl: "data:image/png;base64,AQ==" };
    const ids = [image.id, line.id];
    const signal = new AbortController().signal;
    const selection = artwork({
      ids, rasterContext: () => ({
        input: {
          pageId: "page", width: 4, height: 3, elements: [image, line], sourceIds: ids,
          includeBackground: false, sourceDisposition: "hide-originals", sourceDispositionIds: ids,
        },
      }),
    });
    runtime.worker.mockResolvedValueOnce({ ok: true, plan: { sourceIds: ids }, rendered });
    runtime.encode.mockImplementationOnce(async (out: HTMLCanvasElement) => {
      expect([out.width, out.height]).toEqual([3, 2]);
      return rendered.dataUrl;
    });
    expect(await renderStudioArtworkProp(selection, signal, () => true)).toEqual({ ok: true, ...rendered });
    expect(runtime.worker).toHaveBeenCalledWith(
      expect.objectContaining({ sourceIds: ids, includeBackground: false, sourceDisposition: "preserve-visible", sourceDispositionIds: [] }),
      expect.any(Function), expect.any(Function), { rasterExecutionBackend: "offscreen-worker", signal },
    );
    expect(runtime.encode).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), signal);
    expect(runtime.buffers).toHaveLength(2);
    expect(runtime.buffers.every((canvas) => !canvas.width && !canvas.height)).toBe(true);
  });

  it("픽셀 마스크와 좌우 반전을 화면대로 적용하고 원본은 보존한다", async () => {
    vi.stubGlobal("ImageData", class {});
    const original = { ...image, flipped: true };
    const source = { width: 4, height: 3, bytes: new Uint8Array(48).fill(255) };
    runtime.snapshot.mockResolvedValueOnce({ ok: true, source });
    const dataUrl = "data:image/png;base64,AQ==";
    runtime.encode.mockResolvedValueOnce(dataUrl);
    expect(await read({ elements: [original], pixels: {
      subpaths: [{ mode: "add", points: [{ x: 0.25, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }],
      featherPx: 0, invert: false,
    } })).toEqual({ ok: true, dataUrl });
    expect(runtime.snapshot).toHaveBeenCalledTimes(1);
    expect(runtime.move).toHaveBeenCalledWith(3, 0);
    expect(runtime.output).toHaveBeenCalledWith(runtime.buffers[1], 0, 0);
    expect(runtime.scale).toHaveBeenCalledWith(-1, 1);
    expect(original).toEqual({ ...image, flipped: true });
    expect(runtime.buffers.every((canvas) => !canvas.width && !canvas.height)).toBe(true);
  });

  it.each([true, false])("선택을 반전해도 컷 바깥은 읽지 않는다 (명시 연결 %s)", async explicit => {
    vi.stubGlobal("ImageData", class {});
    const cut: El = { type: "frame", id: "cut", x: 3, y: 2, width: 4, height: 4 };
    const original = { ...image, frameClipId: explicit ? cut.id : undefined };
    runtime.snapshot.mockResolvedValueOnce({
      ok: true, source: { width: 8, height: 6, bytes: new Uint8Array(192).fill(255) },
    });
    runtime.encode.mockResolvedValueOnce("data:image/png;base64,AQ==");
    const pixels = { ...selectAllPixels(), featherPx: 1 };
    expect((await read({ elements: [original, cut], pixels })).ok).toBe(true);
    expect(runtime.rect).toHaveBeenCalledWith(3, 2, 4, 4);
    expect(runtime.translate).toHaveBeenCalledWith(-2, -3);
    expect(runtime.scale).toHaveBeenCalledWith(2, 2);
    expect(runtime.panelFill).toHaveBeenCalledWith("source-over");
    expect(runtime.eraseEdge.mock.calls.at(-1)?.[0].data[(8 + 2) * 4 + 3]).toBe(0);
    expect(runtime.panelFill.mock.invocationCallOrder.at(-1)).toBeLessThan(runtime.encode.mock.invocationCallOrder[0] ?? -1);
  });

  it("다각형 컷은 문서 좌표에서 원본 픽셀로 역회전·반전하고 잘못된 경로는 전송하지 않는다", async () => {
    vi.stubGlobal("ImageData", class {});
    const cut: El = { type: "frame", id: "panel", x: 3, y: 2, width: 4, height: 4, points: [0, 1, 4, 0, 2, 3] };
    const original = { ...image, frameClipId: cut.id, rotation: 90, flipped: true, flippedY: true };
    const pixels = selectAllPixels();
    const source = { width: 8, height: 6, bytes: new Uint8Array(192).fill(255) };
    runtime.snapshot.mockResolvedValueOnce({ ok: true, source }).mockResolvedValueOnce({ ok: true, source });
    runtime.encode.mockResolvedValueOnce("data:image/png;base64,AQ==");
    expect((await read({ elements: [cut, original], pixels })).ok).toBe(true);
    expect(runtime.move).toHaveBeenCalledWith(3, 3);
    expect(runtime.rotate).toHaveBeenCalledWith(-Math.PI / 2);
    expect(runtime.translate).toHaveBeenCalledWith(8, 6);
    expect(runtime.scale).toHaveBeenCalledWith(-2, -2);
    expect(runtime.panelFill).toHaveBeenCalledWith("source-over");
    expect(runtime.eraseEdge.mock.calls.at(-1)?.[0].data[(8 + 2) * 4 + 3]).toBe(0);
    expect((await read({ elements: [{ ...cut, points: [0, 0, 1] }, original], pixels })).ok).toBe(false);
    expect(runtime.encode).toHaveBeenCalledTimes(1);
    expect(runtime.buffers.every((canvas) => !canvas.width && !canvas.height)).toBe(true);
  });

  it("스냅샷을 읽는 중 취소하면 새 캔버스를 만들거나 인코딩하지 않는다", async () => {
    const controller = new AbortController();
    runtime.snapshot.mockImplementationOnce(async () => {
      controller.abort();
      return { ok: true };
    });
    expect(await renderStudioArtworkProp(artwork(), controller.signal, () => true))
      .toEqual({ ok: false, reason: "changed" });
    expect(runtime.buffers).toHaveLength(0);
    expect(runtime.encode).not.toHaveBeenCalled();
  });
});
