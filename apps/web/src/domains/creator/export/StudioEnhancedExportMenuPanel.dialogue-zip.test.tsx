// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderExpandedExportPanel } from "./StudioExportMenuPanel.test-helpers";
import { StudioEnhancedExportMenuPanel } from "./StudioEnhancedExportMenuPanel";
import { resetStudioExportGeometryDraft } from "./studio-export-geometry-draft";

import type { DialogueElementLike } from "../lettering/studio-dialogue-batch";
import type { DialogueReviewPageLike } from "../lettering/studio-dialogue-review";
import type { StudioExportMenuPanelProps } from "./StudioExportMenuPanel";

const hoisted = vi.hoisted(() => ({
  download: vi.fn<(blob: Blob, fileName: string) => void>(),
  buildPackage: vi.fn<typeof import("./studio-download-package").buildStudioDownloadPackage>(),
}));

vi.mock("./studio-export", async (original) => ({
  ...(await original<typeof import("./studio-export")>()),
  canvasToBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
  downloadBlob: hoisted.download,
}));

vi.mock("./studio-download-package", async (original) => {
  const actual = await original<typeof import("./studio-download-package")>();
  hoisted.buildPackage.mockImplementation(async (input) => ({
    blob: new Blob(["mock-zip"], { type: actual.STUDIO_DOWNLOAD_PACKAGE_MIME }),
    fileName: actual.studioDownloadPackageFileName(input.title),
    manifest: {
      schema: actual.STUDIO_DOWNLOAD_PACKAGE_SCHEMA,
      schemaVersion: 1,
      generator: { name: "ToonStudio Studio", feature: "verified-page-download-package" },
      createdAt: "2026-09-09T00:00:00.000Z",
      title: input.title,
      format: input.format,
      scale: input.scale,
      transparentRequested: input.transparentRequested,
      captureMode: "flattened-page",
      checksum: "SHA-256",
      pageCount: input.pages.length,
      totalPageBytes: 0,
      pages: [],
      ...(input.dialogueTxt
        ? { dialogueTxt: { path: input.dialogueTxt.fileName, bytes: input.dialogueTxt.text.length, sha256: "0" } }
        : {}),
    },
  }));
  return {
    ...actual,
    buildStudioDownloadPackage: hoisted.buildPackage,
  };
});

function canvasOf(width = 720, height = 1000): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function dialoguePages(): DialogueReviewPageLike[] {
  const bubble = (id: string, text: string): DialogueElementLike => ({
    id,
    type: "bubble",
    text,
    x: 40,
    y: 40,
    width: 120,
    height: 40,
  });
  return [
    { id: "p1", elements: [bubble("b1", "안녕하세요")] },
    { id: "p2", elements: [bubble("b2", "잘 가요")] },
  ];
}

function createProps(): StudioExportMenuPanelProps {
  return {
    canvasWidth: 720,
    canvasHeight: 1000,
    exportScale: 1,
    exportFormat: "png",
    exportTransparent: false,
    exportPresetId: null,
    isExporting: false,
    watermark: { enabled: false, text: "", opacity: 0.2, position: "br", size: 0.028 },
    exportTitle: "별빛 아래",
    pageCount: 2,
    pageLabels: ["1", "2"],
    setExportScale: vi.fn(),
    setExportFormat: vi.fn(),
    setExportTransparent: vi.fn(),
    setExportPresetId: vi.fn(),
    setWatermark: vi.fn(),
    onCopyToClipboard: vi.fn(),
    capturePagesForPreset: vi.fn(() => Promise.resolve([canvasOf(), canvasOf()])),
    capturePagesForIndices: vi.fn((indices: number[]) => Promise.resolve(indices.map(() => canvasOf()))),
    dialoguePages: dialoguePages(),
    sourceWorkId: "work-1",
  };
}

describe("StudioEnhancedExportMenuPanel verified ZIP dialogue TXT inclusion", () => {
  beforeEach(() => {
    resetStudioExportGeometryDraft();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("includes dialogue TXT in the ZIP download when 대사 TXT 포함 is checked", async () => {
    renderExpandedExportPanel(<StudioEnhancedExportMenuPanel {...createProps()} />);

    const checkbox = screen.getByLabelText(/대사 TXT 포함/u) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);

    const zipButton = screen.getByRole("button", { name: "페이지 ZIP 다운로드" }) as HTMLButtonElement;
    expect(zipButton.disabled).toBe(false);
    fireEvent.click(zipButton);
    await waitFor(() => {
      const alertText = screen.queryByRole("alert")?.textContent;
      if (alertText) throw new Error(`Alert rendered: ${alertText}`);
      expect(hoisted.download).toHaveBeenCalledTimes(1);
    });

    const passedInput = hoisted.buildPackage.mock.calls[0]?.[0];
    expect(passedInput?.dialogueTxt?.fileName).toBe("별빛 아래.txt");
    expect(passedInput?.dialogueTxt?.text).toContain("안녕하세요");
    expect(passedInput?.dialogueTxt?.text).toContain("잘 가요");
    expect(hoisted.download).toHaveBeenCalledTimes(1);
  });
});
