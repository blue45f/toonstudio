// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createStarterEasyComicProject } from "./easy-comic-director";
import { createEasyComicPdfPages, renderEasyComicPdf, type EasyComicPdfPage } from "./easy-comic-pdf-export";

// PDF 페이지 순서·파일 구조 계약 검사용 JPEG marker다. 실제 브라우저 픽셀 검증은 별도 수행한다.
const rasterize = async (page: EasyComicPdfPage) => ({
  jpegBytes: Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), width: page.width, height: page.height,
});

describe("쉬운 만화 PDF 인계", () => {
  it("원고를 변경하지 않고 모든 컷을 순서대로 독립 페이지로 만든다", () => {
    const project = createStarterEasyComicProject("vertical-scroll");
    const before = JSON.stringify(project);
    const pages = createEasyComicPdfPages(project);
    expect(pages.map(page => page.panelId)).toEqual(project.panels.map(panel => panel.id));
    expect(pages).toHaveLength(6);
    expect(pages.every(page => page.width === 720 && page.height === 920)).toBe(true);
    expect(pages[0]?.svg).toContain("<svg");
    expect(JSON.stringify(project)).toBe(before);
  });

  it("기존 PDF 라이터가 전체 컷과 안전한 파일명을 가진 실제 PDF 구조를 반환한다", async () => {
    const project = { ...createStarterEasyComicProject(), title: '수업/원고: "첫 편"' };
    const renderPage = vi.fn(rasterize);
    const result = await renderEasyComicPdf(project, { canAccess: () => true, rasterize: renderPage });
    const text = new TextDecoder("latin1").decode(await result.blob.arrayBuffer());
    expect(result.blob.type).toBe("application/pdf");
    expect(result.pageCount).toBe(project.panels.length);
    expect(text).toMatch(/^%PDF-1\.4/u);
    expect(text).toContain("/Type /Pages /Kids [3 0 R 6 0 R 9 0 R 12 0 R] /Count 4");
    expect(text).toContain("/MediaBox [0 0 630 495]");
    expect(text).toContain("%%EOF");
    expect(renderPage.mock.calls.map(([page]) => page.panelId)).toEqual(project.panels.map(panel => panel.id));
    expect(result.fileName).toBe("수업_원고_ _첫 편_.pdf");
    expect(result.bytes).toBe(result.blob.size);
  });

  it("한 컷이라도 렌더에 실패하면 일부 페이지 PDF를 성공으로 반환하지 않는다", async () => {
    const project = createStarterEasyComicProject();
    const renderPage = vi.fn(rasterize).mockImplementationOnce(rasterize).mockRejectedValueOnce(new Error("두번째 컷 실패"));
    const before = JSON.stringify(project);
    await expect(renderEasyComicPdf(project, { canAccess: () => true, rasterize: renderPage })).rejects.toThrow("두번째 컷 실패");
    expect(renderPage).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(project)).toBe(before);
  });

  it("크기가 다른 렌더 결과와 JPEG가 아닌 결과를 거절한다", async () => {
    const project = createStarterEasyComicProject();
    await expect(renderEasyComicPdf(project, { canAccess: () => true,
      rasterize: async page => ({ ...await rasterize(page), width: 0 }),
    })).rejects.toThrow("컷 크기");
    await expect(renderEasyComicPdf(project, { canAccess: () => true,
      rasterize: async page => ({ ...await rasterize(page), jpegBytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]) }),
    })).rejects.toThrow("JPEG");
  });

  it("렌더 중 계정이 바뀌면 다음 컷이나 PDF 조립으로 진행하지 않는다", async () => {
    let current = true;
    const renderPage = vi.fn(async (page: EasyComicPdfPage) => { current = false; return rasterize(page); });
    await expect(renderEasyComicPdf(createStarterEasyComicProject(), {
      canAccess: () => current, rasterize: renderPage,
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(renderPage).toHaveBeenCalledTimes(1);
  });

  it("이미 취소된 요청은 렌더를 시작하지 않는다", async () => {
    const controller = new AbortController();
    controller.abort();
    const renderPage = vi.fn(rasterize);
    await expect(renderEasyComicPdf(createStarterEasyComicProject(), {
      canAccess: () => true, signal: controller.signal, rasterize: renderPage,
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(renderPage).not.toHaveBeenCalled();
  });
});
