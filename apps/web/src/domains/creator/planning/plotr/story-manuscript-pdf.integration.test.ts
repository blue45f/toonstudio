import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { readStoryManuscript } from "./story-manuscript-import";

// Node에서는 같은 PDF.js 패키지의 legacy 진입점으로 실제 PDF 바이트를 파싱한다.
vi.mock("pdfjs-dist", async () => import("pdfjs-dist/legacy/build/pdf.mjs"));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({
  default: pathToFileURL(createRequire(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")).href,
}));

describe("실제 PDF 파일에서 대본 가져오기", () => {
  it("두 페이지의 글자·줄·순서를 실제 PDF.js로 읽는다", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const first = pdf.addPage([300, 300]);
    first.drawText("[Panel 1] Rooftop", { x: 20, y: 250, size: 12, font });
    first.drawText("Alice: Hello!", { x: 20, y: 220, size: 12, font });
    pdf.addPage([300, 300]).drawText("[Panel 2] Street", { x: 20, y: 250, size: 12, font });
    const file = new File([new Uint8Array(await pdf.save())], "episode.pdf", { type: "application/pdf" });
    const text = await readStoryManuscript(file, new AbortController().signal);
    expect(text).toBe("[Panel 1] Rooftop\nAlice: Hello!\n\n[Panel 2] Street");
  });

  it("실제 빈 PDF를 원고로 적용하지 않는다", async () => {
    const pdf = await PDFDocument.create(); pdf.addPage([300, 300]);
    const file = new File([new Uint8Array(await pdf.save())], "scanned.pdf", { type: "application/pdf" });
    await expect(readStoryManuscript(file, new AbortController().signal)).rejects.toMatchObject({ code: "no-text" });
  });
});
