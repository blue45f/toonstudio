// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { encodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";
import { LayeredStageIncomingPsdBanner } from "./LayeredStageIncomingPsdBanner";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./layered-stage-storage-authority", () => ({
  WorkbenchStorageConflictError: class extends Error {}, captureLayeredStageStorageGuard: vi.fn(),
}));
afterEach(cleanup);
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function props() {
  const bytes = encodeLayeredPsdOrPsb({ format: "psd", canvasWidth: 1, canvasHeight: 1, layers: [{
    kind: "raster", id: "incoming", name: "분리한 층", visible: true, opacity: 1, blendMode: "normal",
    x: 0, y: 0, width: 1, height: 1, rgba: new Uint8Array([120, 30, 40, 128]),
  }] });
  const file = new File([Uint8Array.from(bytes).buffer], "레이어.psd", { type: "image/vnd.adobe.photoshop" });
  Object.defineProperty(file, "arrayBuffer", { value: vi.fn(async () => Uint8Array.from(bytes).buffer) });
  return { incoming: { id: "packet-a", file }, document: createInitialWorkbenchState(), documentIdentity: "document-a", revision: 2,
    disabled: false, onImportDocument: vi.fn(async () => undefined), onDismiss: vi.fn() };
}
describe("분리 레이어 가져오기 수신", () => {
  it("사용자가 적용하기 전에는 읽거나 저장하지 않고, 저장 성공 뒤 제안을 닫는다", async () => {
    const value = props(); render(<LayeredStageIncomingPsdBanner {...value} />);
    expect(value.incoming.file.arrayBuffer).not.toHaveBeenCalled();
    expect(value.onImportDocument).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어 추가" }));
    await waitFor(() => expect(value.onDismiss).toHaveBeenCalledWith("packet-a"));
    const call = value.onImportDocument.mock.calls[0];
    expect(call).toBeDefined();
    expect(value.onImportDocument).toHaveBeenCalledWith(expect.objectContaining({ documentId: value.document.documentId }), 2, "document-a", expect.any(Function));
  });

  it("저장을 거부하면 실패 안내와 재시도를 남기고 기존 원고를 유지한다", async () => {
    const value = props(); value.onImportDocument.mockRejectedValue(new Error("저장 공간 부족"));
    render(<LayeredStageIncomingPsdBanner {...value} />);
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어 추가" }));
    expect((await screen.findByRole("alert")).textContent).toBe("저장 공간 부족");
    expect(value.onDismiss).not.toHaveBeenCalled();
  });

  it("기존 원고와 Undo 이력이 한도를 채우면 파일 사본을 만들기 전에 거부한다", async () => {
    const value = props();
    render(<LayeredStageIncomingPsdBanner {...value} retainedBytes={192 * 1024 * 1024} />);
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어 추가" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/메모리/u);
    expect(value.incoming.file.arrayBuffer).not.toHaveBeenCalled();
    expect(value.onImportDocument).not.toHaveBeenCalled();
  });

  it("파일을 읽는 동안 프로젝트 제안이 없어지면 결과를 적용하지 않는다", async () => {
    const value = props(); const read = deferred<ArrayBuffer>();
    vi.mocked(value.incoming.file.arrayBuffer).mockImplementation(() => read.promise);
    const view = render(<LayeredStageIncomingPsdBanner {...value} />);
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어 추가" }));
    view.rerender(<LayeredStageIncomingPsdBanner {...value} incoming={undefined} />);
    await act(async () => { read.resolve(new ArrayBuffer(8)); });
    expect(value.onImportDocument).not.toHaveBeenCalled(); expect(value.onDismiss).not.toHaveBeenCalled();
  });

  it("파일을 읽는 동안 편집 revision이 바뀌면 원고를 덮어쓰지 않는다", async () => {
    const value = props(); const read = deferred<ArrayBuffer>();
    vi.mocked(value.incoming.file.arrayBuffer).mockImplementation(() => read.promise);
    const view = render(<LayeredStageIncomingPsdBanner {...value} />);
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어 추가" }));
    view.rerender(<LayeredStageIncomingPsdBanner {...value} revision={3} />);
    await act(async () => { read.resolve(new ArrayBuffer(8)); });
    expect(value.onImportDocument).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toMatch(/원고나 프로젝트/u);
  });

  it("저장 경계에 전달한 유효성 검사는 닫기 이후의 커밋을 거부한다", async () => {
    const value = props(); const save = deferred<void>();
    let guard: (() => void) | undefined;
    const onImportDocument = vi.fn<ComponentProps<typeof LayeredStageIncomingPsdBanner>["onImportDocument"]>(async (_document, _revision, _identity, assertCurrent) => { guard = assertCurrent; await save.promise; });
    render(<LayeredStageIncomingPsdBanner {...value} onImportDocument={onImportDocument} />);
    fireEvent.click(screen.getByRole("button", { name: "원고에 레이어 추가" }));
    await waitFor(() => expect(onImportDocument).toHaveBeenCalledOnce());
    expect(() => guard?.()).not.toThrow();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(() => guard?.()).toThrow();
    await act(async () => { save.resolve(); });
  });
});
