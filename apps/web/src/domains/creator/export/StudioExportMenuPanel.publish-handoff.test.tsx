// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderExpandedExportPanel } from "./StudioExportMenuPanel.test-helpers";

import { StudioExportMenuPanel } from "./StudioExportMenuPanel";

const handoffMocks = vi.hoisted(() => ({
  prepare: vi.fn(),
  href: vi.fn(),
}));

vi.mock("../publishing/publish-handoff", () => ({
  prepareStudioPublishHandoffFromCanvases: handoffMocks.prepare,
  studioPublishHandoffHref: handoffMocks.href,
}));

function canvas(width = 800, height = 1200): HTMLCanvasElement {
  return { width, height } as HTMLCanvasElement;
}
const baseProps = {
  canvasWidth: 800,
  canvasHeight: 1200,
  exportScale: 1 as const,
  exportFormat: "png" as const,
  exportTransparent: false,
  exportPresetId: null as string | null,
  watermark: {
    enabled: false,
    text: "",
    opacity: 0.2,
    position: "br" as const,
    size: 0.028,
  },
  isExporting: false,
  exportTitle: "성운의 왕관",
  setExportScale: vi.fn(),
  setExportFormat: vi.fn(),
  setExportTransparent: vi.fn(),
  setExportPresetId: vi.fn(),
  setWatermark: vi.fn(),
  onCopyToClipboard: vi.fn(),
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
describe("StudioExportMenuPanel publish handoff", () => {
  it("keeps selected page order and work context while navigating to publish", async () => {
    const captured = [canvas(), canvas(720, 1600)];
    const capturePagesForPreset = vi.fn(async (_scope: string, _purpose?: "publish", onDraftDecision?: (choice: "include" | "exclude") => void) => {
      onDraftDecision?.("exclude");
      return captured;
    });
    const onNavigateToPublish = vi.fn();
    handoffMocks.prepare.mockResolvedValue({ id: "handoff-ui", sourceWorkId: "work-1" });
    handoffMocks.href.mockReturnValue("/studio/work/work-1/publish?handoff=handoff-ui");

    renderExpandedExportPanel(
      <StudioExportMenuPanel
        {...baseProps}
        pageCount={2}
        pageLabels={["표지", "엔딩"]}
        sourceWorkId="work-1"
        capturePagesForPreset={capturePagesForPreset}
        onNavigateToPublish={onNavigateToPublish}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "선택 2페이지 보내기" }));
    await waitFor(() => expect(handoffMocks.prepare).toHaveBeenCalledTimes(1));
    // 게시할 그림이라고 알려야 밑그림을 뺄지 다시 묻는다.
    expect(capturePagesForPreset).toHaveBeenCalledWith("all", "publish", expect.any(Function));
    expect(handoffMocks.prepare).toHaveBeenCalledWith({
      title: "성운의 왕관",
      sourceWorkId: "work-1",
      canvases: captured,
      draftChoice: "exclude",
      pageNames: ["표지", "엔딩"],
    });
    expect(handoffMocks.href).toHaveBeenCalledWith("handoff-ui", "work-1");
    expect(onNavigateToPublish).toHaveBeenCalledWith(
      "/studio/work/work-1/publish?handoff=handoff-ui",
    );
    expect(
      await screen.findByText(/2페이지를 게시 명령 센터로 전달해요/u),
    ).toBeTruthy();
  });
  it("refuses raster capture without its explicit draft selection", async () => {
    const onNavigateToPublish = vi.fn();
    renderExpandedExportPanel(
      <StudioExportMenuPanel
        {...baseProps}
        pageCount={1}
        pageLabels={["표지"]}
        sourceWorkId="work-1"
        capturePagesForPreset={vi.fn(async () => [canvas()])}
        onNavigateToPublish={onNavigateToPublish}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "선택 1페이지 보내기" }));
    expect(await screen.findByText(/초안 포함 여부가 확인되지 않았어요/u)).toBeTruthy();
    expect(handoffMocks.prepare).not.toHaveBeenCalled();
    expect(onNavigateToPublish).not.toHaveBeenCalled();
  });
});
