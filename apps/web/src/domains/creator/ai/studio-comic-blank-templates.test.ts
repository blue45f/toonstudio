import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PdfPagesExportOptions } from "../export/studio-pdf-export";
import {
  STUDIO_COMIC_BLANK_PAGE,
  drawStudioComicBlankTemplate,
  exportStudioComicBlankTemplate,
  getStudioComicBlankFrames,
} from "./studio-comic-blank-templates";

const codecs = vi.hoisted(() => ({ png: vi.fn(), pdf: vi.fn(), download: vi.fn() }));
vi.mock("../export/studio-export", () => ({ canvasToBlob: codecs.png, downloadBlob: codecs.download }));
vi.mock("../export/studio-pdf-export", () => ({ exportPagesToPdf: codecs.pdf }));

const context = { fillStyle: "", strokeStyle: "", lineWidth: 0, fillRect: vi.fn(), strokeRect: vi.fn() };
const canvas = { width: 0, height: 0, getContext: vi.fn(() => context) };
const createElement = vi.fn(() => canvas);

/** 단위 테스트는 헤더 검증 경계를 검사한다. 실제 PNG/PDF 인코딩은 브라우저 다운로드 검사로 확인한다. */
function pngHeader(width = 3_300, height = 2_550): Blob {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  bytes.set(new TextEncoder().encode("IHDR"), 12);
  view.setUint32(16, width); view.setUint32(20, height);
  return new Blob([bytes], { type: "image/png" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("document", { createElement });
  canvas.width = 0; canvas.height = 0;
  canvas.getContext.mockReturnValue(context);
  codecs.png.mockResolvedValue(pngHeader());
  codecs.pdf.mockImplementation(async (options: PdfPagesExportOptions) => {
    const blob = new Blob(["%PDF-1.4\nunit-test-header\n%%EOF"], { type: "application/pdf" });
    const fileName = `${options.title}.pdf`;
    options.download?.(blob, fileName);
    return { pageCount: 1, bytes: blob.size, fileName };
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("빈 컷 공용 좌표", () => {
  it.each([
    { id: "row-4", count: 4, columns: 4, rows: 1, width: 720, height: 2_310 },
    { id: "grid-2x2", count: 4, columns: 2, rows: 2, width: 1_500, height: 1_125 },
    { id: "row-3", count: 3, columns: 3, rows: 1, width: 980, height: 2_310 },
    { id: "grid-3x2", count: 6, columns: 3, rows: 2, width: 980, height: 1_125 },
  ])("$id는 겹치지 않는 $columns열 $rows행을 3300×2550 안에 그린다", ({ id, count, columns, rows, width, height }) => {
    const frames = getStudioComicBlankFrames(id);
    expect(frames).toHaveLength(count);
    expect(new Set(frames.map(frame => frame.x)).size).toBe(columns);
    expect(new Set(frames.map(frame => frame.y)).size).toBe(rows);
    expect(frames[0]).toEqual({ x: 120, y: 120, width, height });
    expect(Math.max(...frames.map(frame => frame.x + frame.width))).toBe(3_180);
    expect(Math.max(...frames.map(frame => frame.y + frame.height))).toBe(2_430);
    for (const frame of frames) {
      expect(Object.values(frame).every(Number.isInteger)).toBe(true);
      for (const other of frames) {
        if (other === frame) continue;
        expect(frame.x + frame.width + 60 <= other.x || other.x + other.width + 60 <= frame.x
          || frame.y + frame.height + 60 <= other.y || other.y + other.height + 60 <= frame.y).toBe(true);
      }
    }
    drawStudioComicBlankTemplate(context, id);
    expect(context.fillStyle).toBe("#ffffff");
    expect(context.fillRect).toHaveBeenCalledExactlyOnceWith(0, 0, 3_300, 2_550);
    expect(context.strokeStyle).toBe("#000000"); expect(context.lineWidth).toBe(12);
    expect(context.strokeRect.mock.calls).toEqual(frames.map(frame => [frame.x, frame.y, frame.width, frame.height]));
  });

  it.each(["", "strip4", "__proto__", null, undefined, 4, { columns: 1_000_000 }])("허용 목록 밖의 선택 %j로 큰 캔버스를 만들지 않는다", async choice => {
    expect(() => getStudioComicBlankFrames(choice)).toThrow("지원하지 않는");
    await expect(exportStudioComicBlankTemplate(choice, "png")).rejects.toThrow("지원하지 않는");
    expect(createElement).not.toHaveBeenCalled(); expect(codecs.download).not.toHaveBeenCalled();
  });
});

describe("빈 컷 파일 내보내기", () => {
  it("기존 PNG 인코더의 시그니처와 IHDR 크기를 검사한 뒤 한 번 다운로드하고 캔버스를 놓는다", async () => {
    const blob = pngHeader(); codecs.png.mockResolvedValue(blob);
    const receipt = await exportStudioComicBlankTemplate("row-4", "png");
    expect(createElement).toHaveBeenCalledExactlyOnceWith("canvas");
    expect(codecs.png).toHaveBeenCalledExactlyOnceWith(canvas, "image/png");
    expect(codecs.download).toHaveBeenCalledExactlyOnceWith(blob, "toonstudio-blank-row-4.png");
    expect(receipt).toEqual({ templateId: "row-4", format: "png", fileName: "toonstudio-blank-row-4.png", bytes: 33, width: 3_300, height: 2_550 });
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0);
  });

  it.each([
    { label: "잘못된 시그니처", blob: new Blob(["not a png"], { type: "image/png" }) },
    { label: "뒤바뀐 가로세로", blob: pngHeader(2_550, 3_300) },
    { label: "다른 크기", blob: pngHeader(720, 1_080) },
    { label: "다른 MIME", blob: new Blob(["not a png"], { type: "image/jpeg" }) },
  ])("$label PNG를 다운로드하거나 성공으로 기록하지 않는다", async ({ blob }) => {
    codecs.png.mockResolvedValue(blob);
    await expect(exportStudioComicBlankTemplate("grid-2x2", "png")).rejects.toThrow();
    expect(codecs.download).not.toHaveBeenCalled();
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0);
  });

  it("PDF 코어에 실제 크기의 한 페이지를 넘기고 검증된 파일만 다운로드한다", async () => {
    const signal = new AbortController().signal;
    codecs.pdf.mockImplementationOnce(async (options: PdfPagesExportOptions) => {
      expect(options.pages).toHaveLength(1);
      expect(options.pages[0]?.width).toBe(STUDIO_COMIC_BLANK_PAGE.width);
      expect(options.pages[0]?.height).toBe(STUDIO_COMIC_BLANK_PAGE.height);
      expect(options.signal).toBe(signal);
      expect(codecs.download).not.toHaveBeenCalled();
      const blob = new Blob(["%PDF-1.4\nPDF core output\n%%EOF"], { type: "application/pdf" });
      options.download?.(blob, `${options.title}.pdf`);
      expect(codecs.download).not.toHaveBeenCalled();
      return { pageCount: 1, bytes: blob.size, fileName: `${options.title}.pdf` };
    });
    const receipt = await exportStudioComicBlankTemplate("grid-3x2", "pdf", signal);
    expect(receipt).toMatchObject({ templateId: "grid-3x2", format: "pdf", fileName: "toonstudio-blank-grid-3x2.pdf", width: 3_300, height: 2_550 });
    expect(codecs.pdf).toHaveBeenCalledOnce(); expect(codecs.png).not.toHaveBeenCalled();
    expect(codecs.download).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0);
  });

  it("PDF MIME만 붙인 잘못된 바이트를 다운로드하지 않는다", async () => {
    codecs.pdf.mockImplementationOnce(async (options: PdfPagesExportOptions) => {
      const blob = new Blob(["failed to export"], { type: "application/pdf" });
      options.download?.(blob, "broken.pdf");
      return { pageCount: 1, bytes: blob.size, fileName: "broken.pdf" };
    });
    await expect(exportStudioComicBlankTemplate("row-3", "pdf")).rejects.toThrow("PDF 파일");
    expect(codecs.download).not.toHaveBeenCalled(); expect(canvas.width).toBe(0);
  });

  it("완성된 한 페이지를 반환하지 않은 PDF를 성공 처리하지 않는다", async () => {
    codecs.pdf.mockResolvedValueOnce({ pageCount: 0, bytes: 0, fileName: "empty.pdf" });
    await expect(exportStudioComicBlankTemplate("row-3", "pdf")).rejects.toThrow("한 페이지");
    expect(codecs.download).not.toHaveBeenCalled(); expect(canvas.height).toBe(0);
  });

  it("시작 전 취소는 코덱과 캔버스에 접근하지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(exportStudioComicBlankTemplate("row-4", "png", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(createElement).not.toHaveBeenCalled(); expect(codecs.png).not.toHaveBeenCalled(); expect(codecs.download).not.toHaveBeenCalled();
  });

  it.each(["png", "pdf"] as const)("%s 인코딩 도중 취소하면 늦게 완성된 파일을 내려받지 않는다", async format => {
    const controller = new AbortController();
    if (format === "png") codecs.png.mockImplementationOnce(async () => { controller.abort(); return pngHeader(); });
    else codecs.pdf.mockImplementationOnce(async (options: PdfPagesExportOptions) => {
      controller.abort();
      const blob = new Blob(["%PDF-1.4\nlate result"], { type: "application/pdf" });
      options.download?.(blob, "late.pdf");
      return { pageCount: 1, bytes: blob.size, fileName: "late.pdf" };
    });
    await expect(exportStudioComicBlankTemplate("row-3", format, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(codecs.download).not.toHaveBeenCalled(); expect(canvas.width).toBe(0); expect(canvas.height).toBe(0);
  });

  it("다운로드 실행 실패를 전달하고 픽셀 버퍼를 놓는다", async () => {
    codecs.download.mockImplementationOnce(() => { throw new Error("다운로드를 시작할 수 없어요."); });
    await expect(exportStudioComicBlankTemplate("row-4", "png")).rejects.toThrow("다운로드를 시작할 수 없어요");
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0);
  });
});
