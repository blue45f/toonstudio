import { describe, expect, it } from "vitest";
import { decode } from "image-js";
import { unzipSync } from "fflate";
import { initializeCanvas, readPsd } from "ag-psd";
import { PDFDocument } from "pdf-lib";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import { exportStoryImages } from "./story-image-export";
import type { StoryCutRenderer } from "./story-image-export-renderer";
import { wrapStoryText } from "./story-image-export-renderer";
import { STORY_EXPORT_LIMITS, createStoryRaster, squareStoryRaster } from "./story-export-raster";

initializeCanvas(() => { throw new Error("PSD 픽셀 검증은 DOM 캔버스를 사용하지 않아요."); }, (width, height) => ({
  width, height, colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4),
}));

function fixture(count = 7): PlotrDocumentState {
  const doc = createPlotrDocumentFromTemplate("image-export-test", "rofan");
  const first = doc.cuts[0];
  if (!first) throw new Error("검증용 컷이 없어요.");
  return { ...doc, title: "출력 검증", cuts: Array.from({ length: count }, (_, index) => ({ ...first, id: `cut-${index}`, orderIndex: index, sceneTitle: `${index + 1}컷` })) };
}

const renderer: StoryCutRenderer = async (_document, cut, options) => {
  const raster = createStoryRaster(options.widthPx ?? 128, 40);
  const red = 20 + cut.orderIndex * 20 % 200;
  for (let index = 0; index < raster.data.length; index += 4) raster.data.set([red, 80, 150, 255], index);
  const effects = new Uint8ClampedArray(raster.data.length);
  effects.set([0, 0, 255, 255], 4);
  const lettering = new Uint8ClampedArray(raster.data.length);
  lettering.set([255, 255, 255, 255], 8);
  const composite = Uint8ClampedArray.from(raster.data);
  composite.set([0, 0, 255, 255], 4);
  composite.set([255, 255, 255, 255], 8);
  return {
    ...raster, data: composite, cutId: cut.id, preview: cut.orderIndex === 6,
    layers: options.includeLayers ? [
      { ...raster, role: "image", name: "이미지" },
      { ...raster, data: effects, role: "effects", name: "효과" },
      { ...raster, data: lettering, role: "lettering", name: "래스터 식자" },
    ] : [],
  };
};

describe("실제 콘티 이미지 파일", () => {
  it("긴 PNG는 일곱 컷을 모두 담고 각 컷의 픽셀과 순서가 다시 해독된다", async () => {
    const output = await exportStoryImages(fixture(), { format: "long-png", widthPx: 128 }, renderer);
    const decoded = decode(output.bytes);
    expect(output.bytes.subarray(0, 8)).toEqual(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10));
    expect([decoded.width, decoded.height]).toEqual([128, 7 * 40 + 6 * 8]);
    for (let index = 0; index < 7; index += 1) expect(decoded.getPixel(0, index * 48)).toEqual([20 + index * 20, 80, 150, 255]);
    expect(output.renderedCutCount).toBe(7);
    expect(output.previewCutCount).toBe(1);
  });

  it("긴 JPEG를 실제 JPEG 디코더로 다시 연다", async () => {
    const output = await exportStoryImages(fixture(2), { format: "long-jpg", widthPx: 128 }, renderer);
    expect(Array.from(output.bytes.subarray(0, 2))).toEqual([255, 216]);
    const decoded = decode(output.bytes);
    expect([decoded.width, decoded.height]).toEqual([128, 88]);
    expect(decoded.getPixel(80, 60)[0]).toBeCloseTo(40, -1);
  });

  it.each(["panels-png-zip", "panels-jpg-zip"] as const)("%s는 네 컷 이후에도 개별 파일을 보존한다", async (format) => {
    const result = await exportStoryImages(fixture(), { format, widthPx: 128 }, renderer);
    const files = unzipSync(result.bytes);
    const images = Object.entries(files).filter(([name]) => name.startsWith("cuts/"));
    expect(images).toHaveLength(7);
    expect(images.map(([name]) => name).at(-1)).toMatch(/cut-007\.(png|jpg)$/u);
    for (const [, bytes] of images) expect([decode(bytes).width, decode(bytes).height]).toEqual([128, 40]);
    expect(JSON.parse(new TextDecoder().decode(files["manifest.json"])).previewCutCount).toBe(1);
  });

  it("정사각 ZIP은 컷을 자르지 않고 가운데 여백 배치한다", async () => {
    const result = await exportStoryImages(fixture(1), { format: "square-zip", widthPx: 128 }, renderer);
    const bytes = unzipSync(result.bytes)["cuts/cut-001.png"];
    if (!bytes) throw new Error("정사각 파일이 없어요.");
    const image = decode(bytes);
    expect([image.width, image.height]).toEqual([128, 128]);
    expect(image.getPixel(0, 0)).toEqual([255, 255, 255, 255]);
    expect(image.getPixel(0, 44)).toEqual([20, 80, 150, 255]);
    expect(image.getPixel(127, 83)).toEqual([20, 80, 150, 255]);
  });

  it("2×2 시트는 일곱 컷을 두 시트에 모두 담는다", async () => {
    const result = await exportStoryImages(fixture(), { format: "sheets-zip", widthPx: 128 }, renderer);
    const files = unzipSync(result.bytes);
    expect(Object.keys(files).filter((name) => name.startsWith("sheets/"))).toHaveLength(2);
    const bytes = files["sheets/sheet-002.png"];
    if (!bytes) throw new Error("두 번째 시트가 없어요.");
    const image = decode(bytes);
    expect([image.width, image.height]).toEqual([264, 88]);
    expect(image.getPixel(0, 0)).toEqual([100, 80, 150, 255]);
    expect(image.getPixel(0, 48)).toEqual([140, 80, 150, 255]);
    expect(image.getPixel(136, 48)).toEqual([255, 255, 255, 255]);
  });

  it("PDF는 실제 PDF 파서에서 일곱 페이지로 열린다", async () => {
    const result = await exportStoryImages(fixture(), { format: "pdf", widthPx: 128 }, renderer);
    expect(new TextDecoder().decode(result.bytes.subarray(0, 5))).toBe("%PDF-");
    const pdf = await PDFDocument.load(result.bytes);
    expect(pdf.getPageCount()).toBe(7);
    expect(pdf.getPage(0).getWidth()).toBe(595);
  });

  it("PSD는 모든 컷 그룹과 실제 이미지·효과·래스터 식자 픽셀을 보존한다", async () => {
    const result = await exportStoryImages(fixture(), { format: "psd", widthPx: 128 }, renderer);
    expect(new TextDecoder().decode(result.bytes.subarray(0, 4))).toBe("8BPS");
    const psd = readPsd(result.bytes, { useImageData: true });
    expect([psd.width, psd.height]).toEqual([128, 328]);
    expect(psd.children).toHaveLength(7);
    const last = psd.children?.at(-1);
    expect(last?.name).toContain("미리보기");
    expect(last?.children?.map((layer) => layer.name)).toEqual(["이미지", "효과", "래스터 식자"]);
    expect(last?.children?.[0]?.top).toBe(288);
    expect(Array.from(last?.children?.[0]?.imageData?.data.subarray(0, 4) ?? [])).toEqual([140, 80, 150, 255]);
    expect(Array.from(last?.children?.[1]?.imageData?.data.subarray(4, 8) ?? [])).toEqual([0, 0, 255, 255]);
    expect(Array.from(last?.children?.[2]?.imageData?.data.subarray(8, 12) ?? [])).toEqual([255, 255, 255, 255]);
  });

  it("개별 ZIP은 안전한 작은 컷 200개까지 수용한다", async () => {
    const result = await exportStoryImages(fixture(200), { format: "panels-png-zip", widthPx: 128 }, renderer);
    expect(Object.keys(unzipSync(result.bytes)).filter((name) => name.startsWith("cuts/"))).toHaveLength(200);
  });

  it("빈 문서·201컷·잘못된 너비·큰 캔버스는 조용히 누락하지 않고 실패한다", async () => {
    await expect(exportStoryImages(fixture(0), { format: "pdf" }, renderer)).rejects.toThrow("컷");
    await expect(exportStoryImages(fixture(201), { format: "pdf" }, renderer)).rejects.toThrow("200");
    await expect(exportStoryImages(fixture(), { format: "pdf", widthPx: Number.NaN }, renderer)).rejects.toThrow("너비");
    expect(() => createStoryRaster(128, STORY_EXPORT_LIMITS.maxDimension + 1)).toThrow("안전 크기");
    expect(() => squareStoryRaster({ width: 128, height: 5000, data: new Uint8ClampedArray(128 * 5000 * 4) })).toThrow("안전 크기");
    const tall: StoryCutRenderer = async (document, cut, options) => ({ ...await renderer(document, cut, options), ...createStoryRaster(128, 10_000) });
    await expect(exportStoryImages(fixture(2), { format: "long-png", widthPx: 128 }, tall)).rejects.toThrow("개별 컷 ZIP");
  });

  it("취소된 입력과 뒤늦은 합성 결과 모두 파일 완성을 막는다", async () => {
    const canceled = new AbortController();
    canceled.abort();
    await expect(exportStoryImages(fixture(), { format: "pdf", signal: canceled.signal }, renderer)).rejects.toMatchObject({ name: "AbortError" });
    const late = new AbortController();
    const lateRenderer: StoryCutRenderer = async (...args) => { const result = await renderer(...args); late.abort(); return result; };
    await expect(exportStoryImages(fixture(), { format: "panels-png-zip", widthPx: 128, signal: late.signal }, lateRenderer)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("긴 식자는 어절·명시 줄바꿈·이모지를 누락하지 않고 줄을 나눈다", () => {
    const measure = { measureText: (text: string) => ({ width: [...text].length * 10 }) };
    const lines = wrapStoryText(measure, "첫 번째 대사\n길고긴문자열🙂끝", 50);
    expect(lines).toEqual(["첫 번째", "대사", "길고긴문자", "열🙂끝"]);
    expect(lines.join("").replaceAll(" ", "")).toBe("첫번째대사길고긴문자열🙂끝");
  });
});
