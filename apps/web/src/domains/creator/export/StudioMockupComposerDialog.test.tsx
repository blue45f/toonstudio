// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioMockupComposerDialog } from "./StudioMockupComposerDialog";
import { createDemoCutRaster, renderPerspectiveMockupBuffer } from "./studio-mockup-presets";
import { StudioExportMenuPanel } from "./StudioExportMenuPanel";
import { getStudioExportC2paRuntimeConfig } from "./studio-export";

describe("원근 목업 합성기 다이얼로그", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("4종 프리셋(스마트폰·단행본·아크릴·포스터)으로 3x3 호모그래피 워핑을 수행한다", () => {
    const source = createDemoCutRaster(120, 180);
    for (const presetId of ["smartphone", "tankobon", "acrylic", "poster"] as const) {
      const result = renderPerspectiveMockupBuffer(source, 240, 240, presetId);
      expect(result.raster.width).toBe(240);
      expect(result.raster.height).toBe(240);
      expect(result.warpedPixels).toBeGreaterThan(2000);
    }
  });

  it("프리셋 전환 및 PNG 다운로드 버튼을 동작시킨다", async () => {
    const createUrl = vi.fn(() => "blob:mockup-test");
    const revokeUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeUrl });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const onClose = vi.fn();
    render(<StudioMockupComposerDialog open exportTitle="에피소드1" onClose={onClose} />);

    fireEvent.click(screen.getByTestId("mockup-preset-acrylic"));
    expect(screen.getByTestId("mockup-download-png-btn").textContent).toContain("아크릴 스탠드");

    fireEvent.click(screen.getByTestId("mockup-download-png-btn"));
    await waitFor(() => expect(screen.getByTestId("mockup-download-status").textContent).toContain("아크릴 스탠드"));
    expect(clickSpy).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("mockup-dialog-close-btn"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("열리면 첫 조작(현재 목업 종류)에 초점이 가고, Esc는 이 창만 닫고 밑의 시트로 전파되지 않는다", () => {
    const onClose = vi.fn();
    const sheetKeydown = vi.fn();
    document.addEventListener("keydown", sheetKeydown);
    try {
      render(<StudioMockupComposerDialog open onClose={onClose} />);
      expect(document.activeElement).toBe(screen.getByTestId("mockup-preset-smartphone"));
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(sheetKeydown).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", sheetKeydown);
    }
  });

  it("StudioExportMenuPanel에서 C2PA 옵션 토글, JSON 영수증, 지연 원근 목업 합성기 실행까지 연결된다", async () => {
    const createUrl = vi.fn(() => "blob:c2pa-receipt");
    const revokeUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createUrl });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeUrl });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <StudioExportMenuPanel
        canvasWidth={800}
        canvasHeight={1200}
        exportScale={1}
        exportFormat="png"
        exportTransparent={false}
        exportPresetId={null}
        isExporting={false}
        watermark={{ enabled: false, text: "", opacity: 0.2, position: "br", size: 0.028 }}
        exportTitle="C2PA 테스트"
        pageCount={1}
        pageLabels={["1"]}
        setExportScale={vi.fn()}
        setExportFormat={vi.fn()}
        setExportTransparent={vi.fn()}
        setExportPresetId={vi.fn()}
        setWatermark={vi.fn()}
        onCopyToClipboard={vi.fn()}
        capturePagesForPreset={vi.fn(async () => [])}
      />,
    );

    const checkbox = screen.getByTestId("export-c2pa-embed-checkbox") as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    expect(getStudioExportC2paRuntimeConfig().enabled).toBe(true);

    fireEvent.change(screen.getByTestId("export-c2pa-source-select"), { target: { value: "ai-assisted" } });
    fireEvent.click(screen.getByTestId("export-c2pa-sidecar-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("export-c2pa-provenance-badge").textContent).toContain("phash64:"),
    );

    fireEvent.click(screen.getByTestId("export-open-mockup-composer-btn"));
    await waitFor(() => expect(screen.getByTestId("studio-mockup-composer-dialog")).toBeTruthy());
  });
});
