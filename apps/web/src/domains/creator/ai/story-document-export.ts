import type { TgExportedFilePayload, TgFileType, TgSupportedFont } from "./story-cut-splitter-suite";

const PDF_PAGE = { width: 1240, height: 1754, margin: 104, lineHeight: 40, fontSize: 25 } as const;

function escapeHtml(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;").replace(/'/gu, "&#39;");
}

export function storyDocumentFileName(title: string, extension: string): string {
  const titleCharacters = Array.from(title.trim() || "story", (character) => character.charCodeAt(0) < 32 ? "_" : character).join("");
  const name = titleCharacters.replace(/[\\/:*?"<>|]/gu, "_").replace(/[. ]+$/u, "");
  return `${name.slice(0, 120) || "story"}.${extension}`;
}

/** 원문 전체를 사용한다. 편집기 미리보기의 글자 수 제한을 문서 출력에 적용하지 않는다. */
export async function encodeStoryDocument(
  title: string,
  text: string,
  fileType: TgFileType,
  font: TgSupportedFont,
): Promise<TgExportedFilePayload> {
  const documentTitle = title.trim() || "무제 스토리";
  let content: Uint8Array;
  let extension: string;
  let mimeType: string;
  const hasUtf8Bom = fileType === "Html" || fileType === "Txt";

  switch (fileType) {
    case "Txt":
      extension = "txt";
      mimeType = "text/plain;charset=utf-8";
      content = new TextEncoder().encode(`\uFEFF${documentTitle}\n\n${text}`);
      break;
    case "Html": {
      extension = "html";
      mimeType = "text/html;charset=utf-8";
      const body = escapeHtml(text).replace(/==([^=\n]+)==/gu, "<mark>$1</mark>");
      content = new TextEncoder().encode(`\uFEFF<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(documentTitle)}</title><style>body{font-family:'${escapeHtml(font)}',sans-serif;line-height:1.75;margin:24px;overflow-wrap:anywhere}main{white-space:pre-wrap}mark{background:#fff2a8}</style></head><body><h1>${escapeHtml(documentTitle)}</h1><main>${body}</main></body></html>`);
      break;
    }
    case "Docx": {
      const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
      const document = new Document({
        title: documentTitle,
        creator: "ToonStudio",
        styles: { default: { document: { run: { font, size: 24 } } } },
        sections: [{ children: [
          new Paragraph({ text: documentTitle, heading: HeadingLevel.TITLE }),
          ...text.replace(/\r\n?/gu, "\n").split("\n").map((line) => new Paragraph({
            children: [new TextRun({ text: line, font, size: 24 })],
          })),
        ] }],
      });
      content = new Uint8Array(await (await Packer.toBlob(document)).arrayBuffer());
      extension = "docx";
      mimeType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      break;
    }
    case "PDF":
      content = await createStoryPdfBytes(documentTitle, text, font);
      extension = "pdf";
      mimeType = "application/pdf";
      break;
  }

  return { fileType, fileName: storyDocumentFileName(title, extension), mimeType, content, byteLength: content.byteLength, hasUtf8Bom };
}

export function wrapStoryText(text: string, measure: (text: string) => number, width: number): readonly string[] {
  if (!Number.isFinite(width) || width <= 0) throw new Error("페이지 너비가 올바르지 않습니다.");
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n?/gu, "\n").replace(/\t/gu, "    ").split("\n")) {
    let line = "";
    for (const character of Array.from(paragraph)) {
      if (line && measure(line + character) > width) {
        lines.push(line);
        line = character;
      } else {
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

export type StoryPdfPageRenderer = (title: string, text: string, font: TgSupportedFont) => AsyncIterable<Uint8Array>;

/** 브라우저 글꼴 렌더러로 한글과 이모지를 보존한다. PDF 본문은 페이지 이미지로 저장된다. */
async function* renderStoryPdfPages(title: string, text: string, font: TgSupportedFont): AsyncIterable<Uint8Array> {
  if (typeof document === "undefined") throw new Error("PDF 내보내기는 브라우저에서 실행해 주세요.");
  await document.fonts?.ready;
  const canvas = document.createElement("canvas");
  canvas.width = PDF_PAGE.width;
  canvas.height = PDF_PAGE.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PDF 페이지를 그릴 수 없습니다.");
  context.font = `${PDF_PAGE.fontSize}px '${font}', sans-serif`;
  const lines = wrapStoryText(`${title}\n\n${text}`, (line) => context.measureText(line).width, canvas.width - PDF_PAGE.margin * 2);
  const pageLines = Math.floor((canvas.height - PDF_PAGE.margin * 2) / PDF_PAGE.lineHeight);
  for (let offset = 0; offset < lines.length; offset += pageLines) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#171717";
    context.font = `${PDF_PAGE.fontSize}px '${font}', sans-serif`;
    context.textBaseline = "top";
    lines.slice(offset, offset + pageLines).forEach((line, index) => context.fillText(line, PDF_PAGE.margin, PDF_PAGE.margin + index * PDF_PAGE.lineHeight));
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("PDF 페이지를 이미지로 변환할 수 없습니다."));
    }, "image/png"));
    yield new Uint8Array(await blob.arrayBuffer());
  }
}

export async function createStoryPdfBytes(
  title: string,
  text: string,
  font: TgSupportedFont,
  renderPages: StoryPdfPageRenderer = renderStoryPdfPages,
): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator("ToonStudio");
  for await (const bytes of renderPages(title, text, font)) {
    const image = await pdf.embedPng(bytes);
    const page = pdf.addPage([595.28, 841.89]);
    page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  if (pdf.getPageCount() === 0) throw new Error("내보낼 PDF 페이지가 없습니다.");
  return pdf.save();
}
