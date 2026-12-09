/** 미리보기와 다운로드가 함께 쓰는 고정 크기의 빈 컷 좌표다. */
export const STUDIO_COMIC_BLANK_PAGE = {
  width: 3_300,
  height: 2_550,
  margin: 120,
  gap: 60,
  lineWidth: 12,
  // 출력물의 종이·잉크 색은 앱 테마와 무관한 원고 데이터다.
  paperColor: "#ffffff",
  inkColor: "#000000",
} as const;

export type StudioComicBlankTemplateId = "row-4" | "grid-2x2" | "row-3" | "grid-3x2";
export type StudioComicBlankFormat = "png" | "pdf";

export interface StudioComicBlankTemplate {
  readonly id: StudioComicBlankTemplateId;
  readonly columns: number;
  readonly rows: number;
  readonly labelKo: string;
  readonly labelEn: string;
}

export const STUDIO_COMIC_BLANK_TEMPLATES: readonly StudioComicBlankTemplate[] = [
  { id: "row-4", columns: 4, rows: 1, labelKo: "4칸 가로", labelEn: "4 across" },
  { id: "grid-2x2", columns: 2, rows: 2, labelKo: "2×2", labelEn: "2×2" },
  { id: "row-3", columns: 3, rows: 1, labelKo: "3칸 가로", labelEn: "3 across" },
  { id: "grid-3x2", columns: 3, rows: 2, labelKo: "3×2", labelEn: "3×2" },
];

export interface StudioComicBlankFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioComicBlankExportReceipt {
  readonly templateId: StudioComicBlankTemplateId;
  readonly format: StudioComicBlankFormat;
  readonly fileName: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
}

export function getStudioComicBlankTemplate(value: unknown): StudioComicBlankTemplate {
  const template = STUDIO_COMIC_BLANK_TEMPLATES.find(item => item.id === value);
  if (!template) throw new Error("지원하지 않는 빈 컷 템플릿이에요.");
  return template;
}

export function getStudioComicBlankFrames(templateId: unknown): readonly StudioComicBlankFrame[] {
  const { columns, rows } = getStudioComicBlankTemplate(templateId);
  const { width, height, margin, gap } = STUDIO_COMIC_BLANK_PAGE;
  const frameWidth = (width - margin * 2 - gap * (columns - 1)) / columns;
  const frameHeight = (height - margin * 2 - gap * (rows - 1)) / rows;
  return Array.from({ length: columns * rows }, (_, index) => ({
    x: margin + (index % columns) * (frameWidth + gap),
    y: margin + Math.floor(index / columns) * (frameHeight + gap),
    width: frameWidth,
    height: frameHeight,
  }));
}

type BlankDrawingContext = Pick<CanvasRenderingContext2D, "fillStyle" | "strokeStyle" | "lineWidth" | "fillRect" | "strokeRect">;

/** 외부 이미지 없이 흰 종이와 검은 프레임만 그린다. */
export function drawStudioComicBlankTemplate(context: BlankDrawingContext, templateId: unknown): void {
  const frames = getStudioComicBlankFrames(templateId);
  context.fillStyle = STUDIO_COMIC_BLANK_PAGE.paperColor;
  context.fillRect(0, 0, STUDIO_COMIC_BLANK_PAGE.width, STUDIO_COMIC_BLANK_PAGE.height);
  context.strokeStyle = STUDIO_COMIC_BLANK_PAGE.inkColor;
  context.lineWidth = STUDIO_COMIC_BLANK_PAGE.lineWidth;
  for (const frame of frames) context.strokeRect(frame.x, frame.y, frame.width, frame.height);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("빈 컷 내보내기를 취소했어요.", "AbortError");
}

async function validateBlankOutput(blob: Blob, format: StudioComicBlankFormat): Promise<void> {
  const header = new Uint8Array(await blob.slice(0, 33).arrayBuffer());
  if (format === "pdf") {
    if (blob.type !== "application/pdf" || !new TextDecoder().decode(header).startsWith("%PDF-1.4")) {
      throw new Error("PDF 파일을 확인하지 못했어요. 다시 시도해 주세요.");
    }
    return;
  }
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (blob.type !== "image/png" || header.length < 33 || !signature.every((byte, index) => header[index] === byte)) {
    throw new Error("PNG 파일을 확인하지 못했어요. 다시 시도해 주세요.");
  }
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (view.getUint32(8) !== 13 || new TextDecoder().decode(header.slice(12, 16)) !== "IHDR"
    || view.getUint32(16) !== STUDIO_COMIC_BLANK_PAGE.width || view.getUint32(20) !== STUDIO_COMIC_BLANK_PAGE.height) {
    throw new Error("빈 컷 이미지의 크기를 확인하지 못했어요. 다시 시도해 주세요.");
  }
}

/** 인코딩과 검증이 끝난 파일만 기존 다운로드 경로에 넘긴다. 무거운 코덱은 클릭 후 로드한다. */
export async function exportStudioComicBlankTemplate(
  templateId: unknown,
  format: StudioComicBlankFormat,
  signal?: AbortSignal,
): Promise<StudioComicBlankExportReceipt> {
  const template = getStudioComicBlankTemplate(templateId);
  if (format !== "png" && format !== "pdf") throw new Error("지원하지 않는 빈 컷 파일 형식이에요.");
  throwIfAborted(signal);
  const { canvasToBlob, downloadBlob } = await import("../export/studio-export");
  throwIfAborted(signal);
  const canvas = document.createElement("canvas");
  canvas.width = STUDIO_COMIC_BLANK_PAGE.width;
  canvas.height = STUDIO_COMIC_BLANK_PAGE.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이 브라우저에서 빈 컷 이미지를 만들 수 없어요.");
    drawStudioComicBlankTemplate(context, template.id);
    let blob: Blob;
    let fileName = `toonstudio-blank-${template.id}.png`;
    if (format === "png") {
      blob = await canvasToBlob(canvas, "image/png");
    } else {
      const { exportPagesToPdf } = await import("../export/studio-pdf-export");
      throwIfAborted(signal);
      // PDF 코어가 만든 결과를 검증한 뒤 한 번만 다운로드한다.
      const outputs: { blob: Blob; fileName: string }[] = [];
      const result = await exportPagesToPdf({
        pages: [canvas],
        title: `toonstudio-blank-${template.id}`,
        quality: 1,
        signal,
        download: (output, name) => { outputs.push({ blob: output, fileName: name }); },
      });
      const output = outputs[0];
      if (!output || outputs.length !== 1 || result.pageCount !== 1 || result.bytes !== output.blob.size) {
        throw new Error("빈 컷 PDF 한 페이지를 준비하지 못했어요.");
      }
      blob = output.blob;
      fileName = output.fileName;
    }
    throwIfAborted(signal);
    await validateBlankOutput(blob, format);
    throwIfAborted(signal);
    downloadBlob(blob, fileName);
    return {
      templateId: template.id, format, fileName, bytes: blob.size,
      width: STUDIO_COMIC_BLANK_PAGE.width, height: STUDIO_COMIC_BLANK_PAGE.height,
    };
  } finally {
    // 3300×2550의 큰 픽셀 버퍼를 성공·실패·취소 모두에서 놓는다.
    canvas.width = 0;
    canvas.height = 0;
  }
}
