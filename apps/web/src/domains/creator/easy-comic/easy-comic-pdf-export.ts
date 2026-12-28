import type { PdfJpegPage, PdfRenderResult } from "../export/studio-pdf-export";
import { getEasyComicFormat, type EasyComicProject } from "./easy-comic-catalog";
import { validateEasyComicProject } from "./easy-comic-project-schema";
import { assertEasyComicVisualDialogueFits, renderComicPanelSvg } from "./easy-comic-svg-renderer";

export interface EasyComicPdfPage {
  readonly panelId: string;
  readonly index: number;
  readonly svg: string;
  readonly width: number;
  readonly height: number;
}
export interface EasyComicPdfOptions {
  readonly canAccess: () => boolean;
  readonly assetDataUrls?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  readonly rasterize?: (page: EasyComicPdfPage, signal?: AbortSignal) => Promise<PdfJpegPage>;
}

function assertActive(options: EasyComicPdfOptions): void {
  if (options.signal?.aborted || !options.canAccess()) {
    throw new DOMException("PDF 내보내기가 취소됐어요.", "AbortError");
  }
}

/** 한 컷을 한 페이지로 담아 긴 세로 원고를 종이 한 장 크기로 줄이지 않는다. */
export function createEasyComicPdfPages(project: EasyComicProject, assetDataUrls: Readonly<Record<string, string>> = {}): readonly EasyComicPdfPage[] {
  const validated = validateEasyComicProject(project);
  assertEasyComicVisualDialogueFits(validated);
  const format = getEasyComicFormat(validated.formatId);
  return validated.panels.map((panel, index) => ({
    panelId: panel.id, index, width: format.panelWidth * 2, height: format.panelHeight * 2,
    svg: renderComicPanelSvg(panel, validated.characters, validated.formatId, index + 1, { assetDataUrls }),
  }));
}

async function rasterizePage(page: EasyComicPdfPage, signal?: AbortSignal): Promise<PdfJpegPage> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("PDF를 만들 수 있는 브라우저 화면이 필요해요.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = page.height;
  let url: string | null = null;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("PDF 그림을 만들지 못했어요.");
    url = URL.createObjectURL(new Blob([page.svg], { type: "image/svg+xml;charset=utf-8" }));
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      const clean = () => {
        image.onload = null;
        image.onerror = null;
        signal?.removeEventListener("abort", abort);
      };
      const abort = () => { clean(); reject(new DOMException("PDF 내보내기가 취소됐어요.", "AbortError")); };
      image.onload = () => { clean(); resolve(); };
      image.onerror = () => { clean(); reject(new Error("PDF의 컷 이미지를 읽지 못했어요.")); };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) { abort(); return; }
      image.src = url ?? "";
    });
    if (signal?.aborted) throw new DOMException("PDF 내보내기가 취소됐어요.", "AbortError");
    if (!Number.isFinite(image.naturalWidth) || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
      throw new Error("PDF의 컷 이미지 크기를 확인하지 못했어요.");
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, page.width, page.height);
    ctx.drawImage(image, 0, 0, page.width, page.height);
    const { canvasToJpegBytes } = await import("../export/studio-pdf-export");
    const jpegBytes = await canvasToJpegBytes(canvas);
    return { jpegBytes, width: page.width, height: page.height };
  } finally {
    if (url !== null) URL.revokeObjectURL(url);
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 기존 PDF 라이터를 요청 시에만 읽는다. 렌더 실패 시 일부 컷만 담은 파일을 내보내지 않는다. */
export async function renderEasyComicPdf(project: EasyComicProject, options: EasyComicPdfOptions): Promise<PdfRenderResult> {
  assertActive(options);
  const descriptors = createEasyComicPdfPages(project, options.assetDataUrls);
  const { buildPdfFromJpegPages, pdfExportFileName } = await import("../export/studio-pdf-export");
  assertActive(options);
  const pages: PdfJpegPage[] = [];
  for (const descriptor of descriptors) {
    assertActive(options);
    const rendered = await (options.rasterize ?? rasterizePage)(descriptor, options.signal);
    assertActive(options);
    if (rendered.width !== descriptor.width || rendered.height !== descriptor.height) {
      throw new Error("PDF의 컷 크기를 확인하지 못했어요.");
    }
    pages.push(rendered);
  }
  const bytes = buildPdfFromJpegPages(pages, { title: project.title });
  assertActive(options);
  const safeTitle = project.title.replace(/[\p{Cc}<>:"/\\|?*]/gu, "_").replace(/[. ]+$/u, "").slice(0, 120);
  return {
    blob: new Blob([Uint8Array.from(bytes)], { type: "application/pdf" }),
    pageCount: pages.length, bytes: bytes.byteLength, fileName: pdfExportFileName(safeTitle),
  };
}
