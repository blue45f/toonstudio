// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PdfRenderResult } from "../export/studio-pdf-export";
import * as studioExport from "../export/studio-export";
import { createStarterEasyComicProject } from "./easy-comic-director";
import { createEasyComicLibraryController, type EasyComicLibraryController } from "./easy-comic-project-controller";
import { EasyComicPdfExportButton } from "./EasyComicPdfExportButton";

const mocks = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock("./easy-comic-pdf-export", () => ({ renderEasyComicPdf: mocks.render }));

const controllers: EasyComicLibraryController[] = [];
const result: PdfRenderResult = {
  blob: new Blob(["%PDF-1.4"], { type: "application/pdf" }), pageCount: 4, bytes: 8, fileName: "원고.pdf",
};
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function renderButton(isCurrent = () => true) {
  const controller = createEasyComicLibraryController({ actorId: "writer", isCurrent });
  controller.activate();
  controllers.push(controller);
  const status = vi.fn();
  const rendered = render(<EasyComicPdfExportButton project={createStarterEasyComicProject()} controller={controller} onStatus={status} />);
  return { ...rendered, status };
}
beforeEach(() => { mocks.render.mockReset(); });
afterEach(() => {
  cleanup();
  controllers.forEach(controller => controller.dispose());
  controllers.length = 0;
  vi.restoreAllMocks();
});

describe("쉬운 만화 PDF 저장 버튼", () => {
  it("빠른 중복 클릭은 한 번만 렌더하고 모든 페이지 완료 후 한 번만 내려받는다", async () => {
    const pending = deferred<PdfRenderResult>();
    mocks.render.mockReturnValue(pending.promise);
    const download = vi.spyOn(studioExport, "downloadBlob").mockImplementation(() => {});
    const { status } = renderButton();
    const button = screen.getByRole("button", { name: "PDF 저장" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(mocks.render).toHaveBeenCalledTimes(1));
    expect(download).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(result); await pending.promise; });
    expect(download).toHaveBeenCalledExactlyOnceWith(result.blob, "원고.pdf");
    expect(status).toHaveBeenCalledWith(expect.stringContaining("4페이지"));
  });

  it("화면을 떠난 뒤 완료한 렌더는 파일을 내려받지 않는다", async () => {
    const pending = deferred<PdfRenderResult>();
    mocks.render.mockReturnValue(pending.promise);
    const download = vi.spyOn(studioExport, "downloadBlob").mockImplementation(() => {});
    const view = renderButton();
    fireEvent.click(screen.getByRole("button", { name: "PDF 저장" }));
    await waitFor(() => expect(mocks.render).toHaveBeenCalledTimes(1));
    view.unmount();
    await act(async () => { pending.resolve(result); await pending.promise; });
    expect(download).not.toHaveBeenCalled();
    expect(view.status).not.toHaveBeenCalled();
  });

  it("계정 전환 뒤 이전 원고 렌더 결과는 내려받지 않는다", async () => {
    let current = true;
    const pending = deferred<PdfRenderResult>();
    mocks.render.mockReturnValue(pending.promise);
    const download = vi.spyOn(studioExport, "downloadBlob").mockImplementation(() => {});
    const { status } = renderButton(() => current);
    fireEvent.click(screen.getByRole("button", { name: "PDF 저장" }));
    await waitFor(() => expect(mocks.render).toHaveBeenCalledTimes(1));
    current = false;
    await act(async () => { pending.resolve(result); await pending.promise; });
    expect(download).not.toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
  });

  it("렌더 실패를 알리고 같은 원고로 다시 시도할 수 있다", async () => {
    mocks.render.mockRejectedValueOnce(new Error("렌더 실패")).mockResolvedValueOnce(result);
    const download = vi.spyOn(studioExport, "downloadBlob").mockImplementation(() => {});
    const { status } = renderButton();
    fireEvent.click(screen.getByRole("button", { name: "PDF 저장" }));
    await waitFor(() => expect(status).toHaveBeenCalledWith(expect.stringContaining("원고는 그대로")));
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "PDF 저장" }));
    await waitFor(() => expect(download).toHaveBeenCalledExactlyOnceWith(result.blob, "원고.pdf"));
    expect(mocks.render).toHaveBeenCalledTimes(2);
  });
});
