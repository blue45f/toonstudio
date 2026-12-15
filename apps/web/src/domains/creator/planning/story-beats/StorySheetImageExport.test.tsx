// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { StorySheetImageExport } from "./StorySheetImageExport";
import type { exportStoryImages, StoryImageExportResult } from "./story-image-export";

const mocks = vi.hoisted(() => ({
  images: vi.fn<typeof exportStoryImages>(), download: vi.fn(), actor: "owner", revision: 1,
  listeners: new Set<() => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.actor, getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners,
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => mocks.actor }));
vi.mock("./story-image-export", () => ({ exportStoryImages: mocks.images }));
vi.mock("./story-export-raster", () => ({ downloadStoryExportBytes: mocks.download }));

const output: StoryImageExportResult = { bytes: new Uint8Array([1, 2]), mimeType: "image/png", filename: "all-panels.png", renderedCutCount: 6, previewCutCount: 1 };
function pendingExport() {
  const { promise, resolve } = Promise.withResolvers<StoryImageExportResult>();
  mocks.images.mockReturnValueOnce(promise);
  return resolve;
}
beforeEach(() => {
  mocks.images.mockReset().mockResolvedValue(output);
  mocks.download.mockReset();
  mocks.actor = "owner"; mocks.revision = 1;
});
afterEach(() => { cleanup(); mocks.listeners.clear(); });

describe("바이블의 전체 컷 PNG 출력과 늦은 결과 차단", () => {
  it("4컷으로 자르지 않고 전체 원고를 정본 출력기에 넘겨 실제 파일을 다운로드한다", async () => {
    const base = createPlotrDocumentFromTemplate("sheet", "rofan");
    const document = { ...base, cuts: [...base.cuts, ...base.cuts.slice(0, 2).map((cut) => ({ ...cut, id: cut.id + "-extra" }))] };
    const before = JSON.stringify(document);
    render(<StorySheetImageExport document={document} />);
    fireEvent.click(screen.getByRole("button", { name: "전체 컷 PNG 저장" }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledOnce());
    expect(mocks.images).toHaveBeenCalledWith(document, expect.objectContaining({ format: "long-png", widthPx: 640 }));
    expect(mocks.download).toHaveBeenCalledWith(output.bytes, output.mimeType, output.filename, expect.any(AbortSignal));
    expect(screen.getByRole("status").textContent).toContain("이미지가 없어 구도 미리보기를 포함");
    expect(JSON.stringify(document)).toBe(before);
  });
  it("취소 즉시 다시 시작할 수 있고 이전 작업의 늦은 결과는 다운로드하지 않는다", async () => {
    const resolve = pendingExport();
    render(<StorySheetImageExport document={createPlotrDocumentFromTemplate("sheet", "rofan")} />);
    fireEvent.click(screen.getByRole("button", { name: "전체 컷 PNG 저장" }));
    await waitFor(() => expect(mocks.images).toHaveBeenCalledOnce());
    const signal = mocks.images.mock.calls[0]?.[1].signal;
    if (!signal) throw new Error("내보내기 취소 신호가 없어요.");
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "전체 컷 PNG 저장" }).hasAttribute("disabled")).toBe(false);
    await act(async () => { resolve(output); await Promise.resolve(); });
    expect(mocks.download).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "전체 컷 PNG 저장" }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledOnce());
  });
  it("내보내기 도중 원고를 바꾸면 이전 문서 결과를 다운로드하지 않는다", async () => {
    const resolve = pendingExport();
    const view = render(<StorySheetImageExport document={createPlotrDocumentFromTemplate("first", "rofan")} />);
    fireEvent.click(screen.getByRole("button", { name: "전체 컷 PNG 저장" }));
    await waitFor(() => expect(mocks.images).toHaveBeenCalledOnce());
    view.rerender(<StorySheetImageExport document={createPlotrDocumentFromTemplate("second", "thriller")} />);
    await act(async () => { resolve(output); await Promise.resolve(); });
    expect(mocks.download).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("렌더 사이 계정이 A→B→A로 돌아와도 원래 작업을 무효화한다", async () => {
    const resolve = pendingExport();
    render(<StorySheetImageExport document={createPlotrDocumentFromTemplate("sheet", "rofan")} />);
    fireEvent.click(screen.getByRole("button", { name: "전체 컷 PNG 저장" }));
    await waitFor(() => expect(mocks.images).toHaveBeenCalledOnce());
    act(() => {
      mocks.actor = "other"; mocks.revision += 1; mocks.listeners.forEach((listener) => listener());
      mocks.actor = "owner"; mocks.revision += 1; mocks.listeners.forEach((listener) => listener());
    });
    await act(async () => { resolve(output); await Promise.resolve(); });
    expect(mocks.download).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
