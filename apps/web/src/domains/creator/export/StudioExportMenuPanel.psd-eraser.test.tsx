// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { renderExpandedExportPanel } from "./StudioExportMenuPanel.test-helpers";
import { StudioExportMenuPanel } from "./StudioExportMenuPanel";
import type { PsdExportResult } from "./studio-psd-export";

function setup(erasers: number, accepted: boolean, defer = false) {
  const blob = new Blob(["PSD snapshot"], { type: "image/vnd.adobe.photoshop" });
  const receipt: PsdExportResult = {
    blob, layerCount: 3, skipped: erasers ? ["지우기 전 모습"] : [], rubyReceipts: [],
    unappliedEraserLayerCount: erasers,
  };
  const pending = Promise.withResolvers<PsdExportResult>();
  const exportCurrentPageToPsd = vi.fn(() => defer ? pending.promise : Promise.resolve(receipt));
  const confirmation = vi.spyOn(window, "confirm").mockReturnValue(accepted);
  const create = vi.fn(() => "blob:psd");
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: vi.fn() }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  renderExpandedExportPanel(<StudioExportMenuPanel
    canvasWidth={32} canvasHeight={48} exportScale={1} exportFormat="png" exportTransparent
    exportPresetId={null} isExporting={false} exportTitle="test" pageCount={1} pageLabels={["1"]}
    watermark={{ enabled: false, text: "", opacity: 0.2, position: "br", size: 0.028 }}
    setExportScale={vi.fn()} setExportFormat={vi.fn()} setExportTransparent={vi.fn()}
    setExportPresetId={vi.fn()} setWatermark={vi.fn()} onCopyToClipboard={vi.fn()}
    capturePagesForPreset={vi.fn(async () => [])} exportCurrentPageToPsd={exportCurrentPageToPsd}
  />);
  fireEvent.click(screen.getByRole("button", { name: "PSD (레이어별)" }));
  return { blob, confirmation, create, click, exportCurrentPageToPsd, finish: () => pending.resolve(receipt) };
}

// 단추를 누르면 PSD 모듈을 그때 불러온다. 바쁜 컴퓨터에서는 그것만으로 기다리는 1초를 넘겨, 시험하려는 안내가 나오기 전에 끝난다.
beforeAll(async () => { await import("./studio-psd-export"); }, 60_000);
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("layered PSD eraser appearance warning", () => {
  it("warns before creating a download and respects cancel", async () => {
    const { confirmation, create, click } = setup(2, false);
    expect(await screen.findByText(/PSD 다운로드를 취소했어요/u)).toBeTruthy();
    expect(confirmation).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("다른 사람이 지운 그림을 볼 수 있어요"));
    expect(create).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
  it("downloads the explicitly accepted layered result, not a replacement PNG", async () => {
    const { blob, confirmation, create, click, exportCurrentPageToPsd } = setup(1, true);
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(confirmation).toHaveBeenCalledTimes(1);
    expect(confirmation.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0]!);
    expect(create).toHaveBeenCalledWith(blob);
    expect(click.mock.contexts[0]).toMatchObject({ download: "test.psd" });
    expect(exportCurrentPageToPsd).toHaveBeenCalledTimes(1);
  });
  it("discards a late result after the export menu closes", async () => {
    const { confirmation, create, click, finish, exportCurrentPageToPsd } = setup(1, true, true);
    expect(exportCurrentPageToPsd).toHaveBeenCalledTimes(1);
    cleanup();
    await act(async () => { finish(); });
    expect(confirmation).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });
  it("does not interrupt an export without an unapplied eraser", async () => {
    const { confirmation, click } = setup(0, false);
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(confirmation).not.toHaveBeenCalled();
  });
});
