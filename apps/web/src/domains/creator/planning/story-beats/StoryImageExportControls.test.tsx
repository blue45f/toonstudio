// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryImageExportControls } from "./StoryImageExportControls";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { StoryImageExportResult } from "./story-image-export";
import type { StoryImageDisclosure } from "./story-image-disclosure";

const mocks = vi.hoisted(() => ({ images: vi.fn(), disclosure: vi.fn() }));
vi.mock("./story-image-export", () => ({ downloadStoryImages: mocks.images }));
vi.mock("./story-image-disclosure", () => ({ downloadStoryImageDisclosure: mocks.disclosure }));
const record: StoryImageDisclosure = { schemaVersion: 1, recordType: "toonstudio-unsigned-image-disclosure", exportedAtIso: "2026-12-09T00:00:00Z", title: "원고",
  output: { filename: "image.png", format: "long-png", mimeType: "image/png", bytes: 1, sha256: "a".repeat(64), requestedWidthPx: 3840 },
  aiGeneratedCutCount: 0, compositionPreviewCutCount: 1, visibleLabel: null, cuts: [], note: "unsigned",
  verification: { authenticatedSignature: false, c2paSignatureStatus: "not-verified", synthIdStatus: "not-verified", derivedWatermarkPreservation: "not-guaranteed" } };
const result: StoryImageExportResult = { bytes: new Uint8Array([1]), mimeType: "image/png", filename: "image.png", renderedCutCount: 1, previewCutCount: 1, disclosure: record };
beforeEach(() => { mocks.images.mockReset().mockResolvedValue(result); mocks.disclosure.mockReset(); });
afterEach(() => cleanup());

describe("4K 선택과 파생 이미지 출처 다운로드", () => {
  it("실제 너비를 전달하고 출력 완료 뒤 출처 다운로드를 제공한다", async () => {
    const document = createPlotrDocumentFromTemplate("exports", "rofan"); render(<StoryImageExportControls document={document} />);
    fireEvent.click(screen.getByRole("button", { name: "4K 너비 선택 · 3840px" }));
    expect(screen.getByLabelText("컷 너비 (px)").getAttribute("max")).toBe("4096");
    fireEvent.click(screen.getByRole("button", { name: "이미지 파일 다운로드" }));
    await screen.findByRole("button", { name: "생성·원본 출처 JSON 다운로드" });
    expect(mocks.images).toHaveBeenCalledWith(document, expect.objectContaining({ widthPx: 3840, format: "long-png" }));
    fireEvent.click(screen.getByRole("button", { name: "생성·원본 출처 JSON 다운로드" }));
    await waitFor(() => expect(mocks.disclosure).toHaveBeenCalledWith(document, record));
  });
  it("출처 모듈 대기 중 작품이 교체되면 이전 작품 JSON을 다운로드하지 않는다", async () => {
    const document = createPlotrDocumentFromTemplate("exports", "rofan"); const view = render(<StoryImageExportControls document={document} />);
    fireEvent.click(screen.getByRole("button", { name: "이미지 파일 다운로드" }));
    await screen.findByRole("button", { name: "생성·원본 출처 JSON 다운로드" });
    fireEvent.click(screen.getByRole("button", { name: "생성·원본 출처 JSON 다운로드" }));
    view.rerender(<StoryImageExportControls document={createPlotrDocumentFromTemplate("other", "thriller")} />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "생성·원본 출처 JSON 다운로드" })).toBeNull());
    expect(mocks.disclosure).not.toHaveBeenCalled();
  });
});
