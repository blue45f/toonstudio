// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGeneratedVideoComposition, createGeneratedVideoCompositionRenderer } from "./generated-video-composition";
import { defaultGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";
import type { StudioMediaProvenance } from "../media-provenance/studio-media-provenance";

vi.mock("./generated-video-media", () => ({
  assertGeneratedVideoActive: (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException("Aborted", "AbortError"); },
  seekGeneratedVideoFrame: vi.fn(async () => undefined),
  openGeneratedVideo: vi.fn(async () => { const video = document.createElement("video"); Object.defineProperties(video, { videoWidth: { value: 320 }, videoHeight: { value: 180 } }); return { video, dispose: vi.fn() }; }),
}));
const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
const ai: StudioMediaProvenance = { schemaVersion: 1, origin: "ai-generated", provider: "fixture" };
function clip(provenance?: StudioMediaProvenance): EditableGeneratedClip {
  return { id: "one", name: "one", blob: new Blob(["source"]), caption: "caption", provenance, source: { durationSec: 1, width: 320, height: 180, mimeType: "video/webm" }, edit: defaultGeneratedVideoEdit(1) };
}
afterEach(() => { vi.restoreAllMocks(); if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext); });
describe("미리보기·파일 출력이 공유하는 AI 표시", () => {
  it.each(["video", "audio", "unknown"] as const)("%s 출처는 실제 합성한 프레임에만 동일하게 반영한다", async (kind) => {
    const text: { text: string; color: string }[] = [];
    const context = { globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "", font: "", textBaseline: "top", clearRect: vi.fn(), fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), scale: vi.fn(), drawImage: vi.fn(),
      measureText: (value: string) => ({ width: value.length * 8 }), fillText: (value: string) => { text.push({ text: value, color: context.fillStyle }); } };
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => context });
    const original = clip(kind === "video" ? ai : undefined); const canvas = document.createElement("canvas");
    const renderer = createGeneratedVideoCompositionRenderer(canvas, createGeneratedVideoComposition([original]), { audioProvenance: kind === "audio" ? [ai] : [] });
    const frame = await renderer.render(0.5);
    expect(frame.aiDisclosureVisible).toBe(kind !== "unknown");
    expect(text.filter((entry) => entry.text === "AI GENERATED")).toEqual(kind === "unknown" ? [] : [{ text: "AI GENERATED", color: "#ffffff" }]);
    expect(await original.blob.text()).toBe("source"); renderer.dispose(); expect(canvas.width).toBe(0);
  });
});
