import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractStoryPdfText } from "./story-manuscript-pdf";
import { MAX_MANUSCRIPT_CHARACTERS, MAX_MANUSCRIPT_PDF_PAGES } from "./story-manuscript-import";

const pdf = vi.hoisted(() => ({ getDocument: vi.fn(), GlobalWorkerOptions: { workerSrc: "" } }));
vi.mock("pdfjs-dist", () => pdf);
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/pdf-worker.mjs" }));

const item = (str: string, x = 0, y = 100, hasEOL = false) => ({ str, width: str.length * 5, height: 10, transform: [1, 0, 0, 1, x, y], hasEOL });
function documentFixture(pages: ReturnType<typeof item>[][]) {
  const pageFixtures = pages.map((items) => ({ getTextContent: vi.fn().mockResolvedValue({ items }), cleanup: vi.fn() }));
  const task = {
    promise: Promise.resolve({ numPages: pages.length, getPage: vi.fn(async (index: number) => {
      const page = pageFixtures[index - 1];
      if (!page) throw new Error("없는 페이지");
      return page;
    }) }),
    destroy: vi.fn().mockResolvedValue(undefined),
  };
  pdf.getDocument.mockReturnValue(task);
  return { task, pageFixtures };
}
beforeEach(() => { vi.clearAllMocks(); });

describe("PDF 원고의 텍스트 추출과 자원 정리", () => {
  it("문자 간격·줄·페이지 순서를 유지하고 모든 페이지와 작업을 정리한다", async () => {
    const { task, pageFixtures } = documentFixture([[item("첫", 0), item("장", 10, 100, true), item("대사", 0, 80)], [item("다음 장")]]);
    await expect(extractStoryPdfText(new Uint8Array([1]), new AbortController().signal)).resolves.toBe("첫 장\n대사\n\n다음 장");
    expect(pdf.GlobalWorkerOptions.workerSrc).toBe("/pdf-worker.mjs");
    expect(task.destroy).toHaveBeenCalledOnce();
    for (const page of pageFixtures) expect(page.cleanup).toHaveBeenCalledOnce();
  });

  it("글자가 이어진 위치는 붙이고 기준선이 달라지면 줄을 나눈다", async () => {
    documentFixture([[item("한", 0), item("글", 5), item("둘째", 0, 80)]]);
    await expect(extractStoryPdfText(new Uint8Array(), new AbortController().signal)).resolves.toBe("한글\n둘째");
  });

  it("이미지 전용 PDF를 OCR 성공으로 표시하지 않는다", async () => {
    const { task } = documentFixture([[]]);
    await expect(extractStoryPdfText(new Uint8Array(), new AbortController().signal)).rejects.toMatchObject({ code: "no-text" });
    expect(task.destroy).toHaveBeenCalledOnce();
  });

  it("페이지 한도를 확인하고 작업을 정리한다", async () => {
    const { task } = documentFixture(Array.from({ length: MAX_MANUSCRIPT_PDF_PAGES + 1 }, () => []));
    await expect(extractStoryPdfText(new Uint8Array(), new AbortController().signal)).rejects.toMatchObject({ code: "pages" });
    expect(task.destroy).toHaveBeenCalledOnce();
  });

  it("추출 문자 한도를 초과하면 페이지와 작업을 모두 정리한다", async () => {
    const { task, pageFixtures } = documentFixture([[item("가".repeat(MAX_MANUSCRIPT_CHARACTERS + 1))]]);
    await expect(extractStoryPdfText(new Uint8Array(), new AbortController().signal)).rejects.toMatchObject({ code: "length" });
    expect(pageFixtures[0]?.cleanup).toHaveBeenCalledOnce();
    expect(task.destroy).toHaveBeenCalledOnce();
  });

  it.each(["PasswordException", "InvalidPDFException"])("%s 실패도 작업을 정리한다", async (name) => {
    const error = new Error(name); error.name = name;
    const destroy = vi.fn().mockResolvedValue(undefined);
    pdf.getDocument.mockReturnValue({ promise: Promise.reject(error), destroy });
    await expect(extractStoryPdfText(new Uint8Array(), new AbortController().signal)).rejects.toMatchObject({ code: name === "PasswordException" ? "password" : "invalid-pdf" });
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("페이지 읽기 실패에서도 자원을 해제한다", async () => {
    const { task, pageFixtures } = documentFixture([[item("내용")]]);
    pageFixtures[0]?.getTextContent.mockRejectedValue(new Error("손상된 페이지"));
    await expect(extractStoryPdfText(new Uint8Array(), new AbortController().signal)).rejects.toMatchObject({ code: "invalid-pdf" });
    expect(pageFixtures[0]?.cleanup).toHaveBeenCalledOnce();
    expect(task.destroy).toHaveBeenCalledOnce();
  });

  it("초기 PDF 파싱을 취소하면 destroy를 한 번만 호출한다", async () => {
    let rejectDocument: ((cause: Error) => void) | undefined;
    const promise = new Promise<never>((_resolve, reject) => { rejectDocument = reject; });
    const destroy = vi.fn(async () => { rejectDocument?.(new Error("파싱 중단")); });
    pdf.getDocument.mockReturnValue({ promise, destroy });
    const controller = new AbortController();
    const result = extractStoryPdfText(new Uint8Array(), controller.signal);
    await vi.waitFor(() => expect(pdf.getDocument).toHaveBeenCalledOnce());
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(destroy).toHaveBeenCalledOnce();
  });
});
