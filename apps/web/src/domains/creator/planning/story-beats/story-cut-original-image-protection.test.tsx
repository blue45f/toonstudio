// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoryCutQuickEditModal } from "./StoryCutQuickEditModal";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { applyCutCanvasRegionEdit, colorizeCutLineartOnDevice } from "./story-cut-canvas-edit-engine";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";

const PNG_WITH_TRANSPARENCY_KEY = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAABnRSTlMAAQACAAPJS6v1AAAAD0lEQVR4nGNgZGJmZmIEAAAxAA1zJjedAAAAAElFTkSuQmCC";

function cutDocument(source?: string) {
  const base = createPlotrDocumentFromTemplate("source-image-protection", "rofan");
  const cut = { ...base.cuts[0]!, generatedImage: undefined, contiSketchDataUrl: source };
  const doc = { ...base, cuts: [cut] };
  return { doc, cut };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("컷 로컬 편집 원본 보호", () => {
  it.each([
    ["지원하지 않는 형식", "data:image/jpeg;base64,AA=="],
    ["디코더 크기 상한을 넘긴 PNG", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAwEAAAABCAYAAACG96KIAAAAGUlEQVR4nO3BAQEAAACCIP+vbkhAAQAAVwYMBQABg/TnmwAAAABJRU5ErkJggg=="],
    ["투명색 키가 있는 PNG", PNG_WITH_TRANSPARENCY_KEY],
  ])("%s 원본을 합성 이미지로 덮지 않는다", (_label, source) => {
    const { doc, cut } = cutDocument(source);
    expect(decodePngDataUrlToRgba(source)).toBeNull();
    expect(() => applyCutCanvasRegionEdit({ doc, cutId: cut.id, operation: "flip-h" })).toThrow(/원본은 변경하지 않았어요/u);
    expect(() => colorizeCutLineartOnDevice(doc, cut.id)).toThrow(/원본은 변경하지 않았어요/u);
    expect(doc.cuts[0]).toBe(cut);
    expect(cut.contiSketchDataUrl).toBe(source);
    expect(cut.generatedImage).toBeUndefined();
  });

  it("미리보기에 표시된 저장 이미지가 지원되지 않으면 다른 손그림으로 바꿔 편집하지 않는다", () => {
    const { doc, cut } = cutDocument(encodeRgbaPixelsToPngDataUrl(2, 1, new Uint8Array(8)));
    const dataUrl = "data:image/webp;base64,AA==";
    const existing = { ...cut, generatedImage: { dataUrl, width: 2, height: 1, origin: "imported" as const,
      model: "test", provider: "local-device", prompt: "", inputFingerprint: "test", createdAtIso: "2026-01-01T00:00:00Z" } };
    expect(() => applyCutCanvasRegionEdit({ doc: { ...doc, cuts: [existing] }, cutId: cut.id, operation: "flip-h" })).toThrow(/원본은 변경하지 않았어요/u);
    expect(existing.generatedImage.dataUrl).toBe(dataUrl);
  });

  it("512px 초과의 지원되는 원본도 크기·행 배치·알파를 그대로 저장한다", () => {
    const width = 700;
    const pixels = new Uint8Array(width * 2 * 4);
    pixels.set([20, 30, 40, 57], (width - 1) * 4);
    pixels.set([90, 80, 70, 36], width * 4);
    const { doc, cut } = cutDocument(encodeRgbaPixelsToPngDataUrl(width, 2, pixels));
    const edited = applyCutCanvasRegionEdit({ doc, cutId: cut.id, operation: "flip-h" });
    const decoded = decodePngDataUrlToRgba(edited.nextDocument.cuts[0]?.generatedImage?.dataUrl);
    expect(decoded?.width).toBe(width);
    expect(decoded?.height).toBe(2);
    expect(decoded?.pixels).toEqual(edited.outputBuffer.pixels);
    expect(decoded?.pixels.slice(0, 4)).toEqual(Uint8Array.of(20, 30, 40, 57));
    expect(decoded?.pixels.slice(-4)).toEqual(Uint8Array.of(90, 80, 70, 36));
  });

  it("원본이 없는 컷의 기본 구도 생성은 유지한다", () => {
    const { doc, cut } = cutDocument();
    const next = applyCutCanvasRegionEdit({ doc, cutId: cut.id, operation: "flip-h" }).nextDocument;
    expect(next.cuts[0]?.generatedImage?.dataUrl).toMatch(/^data:image\/png;base64,/u);
  });

  it("가로 미리보기의 실제 이미지 경계를 기준으로 선택을 배치한다", () => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    const { doc, cut } = cutDocument(encodeRgbaPixelsToPngDataUrl(8, 2, new Uint8Array(64)));
    render(<StoryCutQuickEditModal document={doc} cut={cut} onUpdateDocument={vi.fn()} onClose={vi.fn()} />);
    const image = screen.getByRole("img", { name: /영역 선택 미리보기/u });
    const preview = screen.getByTestId(`story-region-preview-box-${cut.id}`);
    const bounds = (width: number, height: number) => ({ width, height, left: 50, top: 20, right: 50 + width, bottom: 20 + height, x: 50, y: 20, toJSON() {} });
    Object.defineProperty(image, "naturalWidth", { value: 8 });
    vi.spyOn(image, "getBoundingClientRect").mockReturnValue(bounds(200, 50));
    vi.spyOn(preview, "getBoundingClientRect").mockReturnValue(bounds(200, 200));
    expect(image.classList.contains("h-auto")).toBe(true);
    expect(image.classList.contains("object-cover")).toBe(false);
    fireEvent.pointerDown(preview, { clientX: 100, clientY: 30 });
    fireEvent.pointerMove(preview, { clientX: 200, clientY: 60 });
    fireEvent.pointerUp(preview, { clientX: 200, clientY: 60 });
    const { style } = screen.getByTestId(`story-marquee-overlay-${cut.id}`);
    expect([style.left, style.top, style.width, style.height]).toEqual(["25%", "20%", "50%", "60%"]);
  });
});
