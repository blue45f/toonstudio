// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runStudioExportCurrentPageToSvg, runStudioExportCurrentPageToVectorPdf } from "../studio-cuttoon-edit/studio-host-wave5-project-save-export-helpers";
import type { ImageEl } from "../studio-element-model";
import { exportPageToSvg, type SvgExportPageInput } from "./studio-svg-export";
import { studioImageLayerExportPage } from "./studio-image-layer-raster";

const harness = vi.hoisted(() => ({ acquire: vi.fn(), release: vi.fn(), worker: vi.fn(), pdf: vi.fn() }));
vi.mock("../render/studio-raster-source-lease", () => ({ acquireStudioRasterSourceLease: harness.acquire }));
vi.mock("./studio-document-export-loaders", () => ({ loadStudioSvgExportWorkerClientModule: async () => ({ runStudioSvgExportWorker: harness.worker }) }));
vi.mock("./studio-vector-pdf-product", () => ({ exportStudioCurrentPageVectorPdf: harness.pdf }));

const SOURCE = "procedural-svg:render/test-source-lease";
const PORTABLE = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="#ff0000"/></svg>');
const image: ImageEl = { id: "shape", type: "image", src: SOURCE, x: 1200, y: 20, width: 32, height: 24, rotation: 0 };
const wide = { id: "wide", canvasW: 1920, canvasH: 1080, bg: "#fff", bgGrad: null, elements: [image] };

beforeEach(() => {
  vi.clearAllMocks();
  harness.acquire.mockImplementation(async () => ({ kind: "procedural-svg", src: PORTABLE, blob: new Blob(["svg"], { type: "image/svg+xml" }), receipt: null, release: harness.release }));
  // 브라우저 Worker 경계만 대체하고 실제 SVG 직렬화기를 실행한다.
  harness.worker.mockImplementation(async (input: SvgExportPageInput) => ({ result: exportPageToSvg(input) }));
  harness.pdf.mockResolvedValue({ blob: new Blob(["pdf"], { type: "application/pdf" }) });
});

const input = {
  ensureSharedDocumentAvailableForExport: () => true,
  sharedDocRequiredError: "문서 권한이 변경됨",
  elements: [image], canvasW: 1920, canvasH: 1080,
  bg: "#fff", bgGrad: null, exportTransparent: false, groups: [], webtoonTheme: "classic" as const,
};

describe("페이지 실제 크기와 편집 원본의 출력 투영", () => {
  it("SVG에 실제 viewBox와 휴대 가능한 SVG 자산을 기록하고 원본 좌표·주소는 보존한다", async () => {
    const result = await runStudioExportCurrentPageToSvg(input);
    const xml = new DOMParser().parseFromString(result.svg, "image/svg+xml");
    expect(xml.querySelector("parsererror")).toBeNull();
    expect(xml.documentElement.getAttribute("width")).toBe("1920");
    expect(xml.documentElement.getAttribute("height")).toBe("1080");
    expect(xml.documentElement.getAttribute("viewBox")).toBe("0 0 1920 1080");
    expect(result.svg).toContain("data:image/svg+xml");
    expect(result.svg).not.toContain("procedural-svg:");
    expect(harness.worker.mock.calls[0]?.[0]).toMatchObject({ width: 1920, height: 1080, elements: [{ id: "shape", x: 1200, src: PORTABLE }] });
    expect(harness.acquire).toHaveBeenCalledExactlyOnceWith(SOURCE, expect.objectContaining({ consumer: "studio-portable-svg-export" }));
    expect(harness.release).toHaveBeenCalledOnce();
    expect(image.src).toBe(SOURCE);
    expect(image.x).toBe(1200);
  });

  it("동일 원본을 한 번만 임대하고 직렬화 실패에도 해제한다", async () => {
    harness.worker.mockRejectedValueOnce(new Error("SVG worker failed"));
    await expect(runStudioExportCurrentPageToSvg({ ...input, elements: [image, { ...image, id: "copy" }] })).rejects.toThrow("SVG worker failed");
    expect(harness.acquire).toHaveBeenCalledOnce();
    expect(harness.release).toHaveBeenCalledOnce();
    expect(image.src).toBe(SOURCE);
  });

  it("비동기 원본 해석 중 권한이 사라지면 출력을 시작하지 않는다", async () => {
    const guard = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    await expect(runStudioExportCurrentPageToSvg({ ...input, ensureSharedDocumentAvailableForExport: guard })).rejects.toThrow("문서 권한이 변경됨");
    expect(harness.worker).not.toHaveBeenCalled();
    expect(harness.release).toHaveBeenCalledOnce();
  });

  it("처음부터 거부된 출력은 원본도 임대하지 않는다", async () => {
    await expect(runStudioExportCurrentPageToSvg({ ...input, ensureSharedDocumentAvailableForExport: () => false })).rejects.toThrow("문서 권한이 변경됨");
    expect(harness.acquire).not.toHaveBeenCalled();
    expect(harness.worker).not.toHaveBeenCalled();
  });

  it("이전 호출자가 폭을 생략하면 legacy720 폭을 유지한다", async () => {
    const { canvasW: _width, ...legacyInput } = input;
    const result = await runStudioExportCurrentPageToSvg({ ...legacyInput, elements: [] });
    expect(result.svg).toContain('viewBox="0 0 720 1080"');
  });

  it("VectorPDF가 캡처한 실제 페이지의 논리 치수를 받는다", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 3840; canvas.height = 2160;
    await runStudioExportCurrentPageToVectorPdf({
      ensureSharedDocumentAvailableForExport: () => true, sharedDocRequiredError: "권한 변경",
      handleCapturePagesForPreset: async () => [canvas], activePage: wide, title: "대지", captureCreateFailedMessage: "캡처 실패",
    });
    expect(harness.pdf).toHaveBeenCalledWith(expect.objectContaining({ canvas, logicalWidth: 1920, logicalHeight: 1080 }));
  });

  it("레이어 PNG용 투영도 페이지 폭을 유지하고 정본 이미지를 수정하지 않는다", () => {
    const projected = studioImageLayerExportPage(wide, image, PORTABLE);
    expect(projected.canvasW).toBe(1920);
    expect(projected.canvasH).toBe(1080);
    expect(projected.elements[0]).toMatchObject({ src: PORTABLE, x: 1200 });
    expect(wide.elements[0]?.src).toBe(SOURCE);
  });
});
