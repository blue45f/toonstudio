// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runStudioExportCurrentPageToSvg, runStudioExportCurrentPageToVectorPdf } from "../cuttoon-edit/studio-host-project-save-export-helpers";
import { layoutTextInShape, readShapeFlowOutline, textWithShapeFlow } from "../lettering/studio-text-shape-flow";
import type { DrawEl, El, ImageEl, TextEl } from "../studio-element-model";
import { konvaGradientProps, legacyTextGradientToSpec } from "../workspace/gradient-engine";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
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

  it("저장한 도형 글자의 채우기 순서와 Canvas 그라데이션 좌표를 실제 SVG에 보존한다", async () => {
    const shape: DrawEl = {
      id: "triangle", type: "draw", kind: "triangle", points: [10, 20, 210, 220], stroke: "#111111", strokeWidth: 1,
    };
    const text: TextEl = {
      id: "caption", type: "text", flowShapeId: shape.id, text: "첫 줄\n둘째 줄", x: 20, y: 30, width: 50,
      rotation: 0, fontSize: 12, fill: "#ee0000", stroke: "#0000ee", strokeWidth: 3, paintOrder: "fill",
      fillType: "gradient", gradientColorStart: "#ee0000", gradientColorEnd: "#00ee00", gradientDirection: "horizontal",
    };
    const elements = [shape, text];
    const saved = serializeStudioProjectFile({ version: 2, pagesList: [{ id: "page", elements, bg: "#fff", bgGrad: null, canvasH: 1080 }] });
    const [reopened] = parseStudioProjectFile(JSON.parse(saved)).pagesList;
    if (!reopened) throw new Error("저장한 페이지를 열지 못했어요.");
    const restoredElements = reopened.elements as El[];
    expect(restoredElements).toEqual(elements);

    const outline = readShapeFlowOutline(textWithShapeFlow(text, elements));
    const layout = outline && layoutTextInShape(text.text, outline, text.fontSize);
    if (!layout) throw new Error("삼각형 조판을 준비하지 못했어요.");
    expect(Math.max(...layout.lines.map((line) => line.width))).toBeLessThan(layout.width);
    const gradient = legacyTextGradientToSpec(text.gradientColorStart, text.gradientColorEnd, text.gradientDirection);
    const canvas = konvaGradientProps(gradient, { x: 0, y: 0, width: layout.width, height: layout.height });

    const result = await runStudioExportCurrentPageToSvg({ ...input, elements: restoredElements });
    const xml = new DOMParser().parseFromString(result.svg, "image/svg+xml");
    expect(xml.querySelector("parsererror")).toBeNull();
    const rows = [...xml.querySelectorAll("text")];
    expect(rows.map((row) => row.textContent)).toEqual(layout.lines.map((line) => line.text));
    const fill = xml.querySelector("linearGradient");
    expect(fill?.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
    expect(Number(fill?.getAttribute("x2"))).toBeCloseTo(canvas.fillLinearGradientEndPoint?.x ?? Number.NaN, 2);
    expect(rows.map((row) => row.getAttribute("fill"))).toEqual(rows.map(() => `url(#${fill?.id})`));
    expect(rows.map((row) => row.getAttribute("paint-order"))).toEqual(layout.lines.map(() => "fill"));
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

  it("VectorPDF에 페이지의 그룹을 함께 넘겨, 섞이는 폴더에 든 획을 제 색으로 덧그리지 않게 한다", async () => {
    const canvas = document.createElement("canvas");
    const stroke: DrawEl & El = { id: "stroke", type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#336699", strokeWidth: 4, groupId: "shade" };
    const groups = [{ id: "shade", name: "그림자", compositePath: [{ id: "folder", blendMode: "multiply" }] }];
    await runStudioExportCurrentPageToVectorPdf({
      ensureSharedDocumentAvailableForExport: () => true, sharedDocRequiredError: "권한 변경",
      handleCapturePagesForPreset: async () => [canvas], activePage: { ...wide, elements: [stroke], groups }, title: "대지", captureCreateFailedMessage: "캡처 실패",
    });
    expect(harness.pdf).toHaveBeenCalledWith(expect.objectContaining({ drawElements: [stroke], groups }));
  });

  it("레이어 PNG용 투영도 페이지 폭을 유지하고 정본 이미지를 수정하지 않는다", () => {
    const projected = studioImageLayerExportPage(wide, image, PORTABLE);
    expect(projected.canvasW).toBe(1920);
    expect(projected.canvasH).toBe(1080);
    expect(projected.elements[0]).toMatchObject({ src: PORTABLE, x: 1200 });
    expect(wide.elements[0]?.src).toBe(SOURCE);
  });
});
