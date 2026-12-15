import { createContext } from "react";
import type { StudioServerFreeImageReference } from "../workspace/server-ai-client";
import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";

export const StoryRenderCapture = createContext<((signal: AbortSignal) => Promise<string>) | null>(null);

export interface RenderInput {
  readonly preview: string;
  readonly image: StudioServerFreeImageReference;
  readonly revision: number;
}

export interface StoryReferences {
  readonly shots: Readonly<Record<number, RenderInput>>;
  readonly character?: RenderInput;
  readonly style?: RenderInput;
}

export function referencesForCut(inputs: StoryReferences, cut: number) {
  const entries = [
    [inputs.shots[cut], "Use this camera framing, subject poses, lighting and scene geometry."],
    [inputs.character, "Preserve this character's identity and clothing."],
    [inputs.style, "Match the palette and linework of this style."],
  ] as const;
  return entries.flatMap(([entry, instruction], slot) => entry ? [{ entry, instruction, slot }] : []);
}

export async function captureStoryRender(
  adapter: StudioBg3dCaptureAdapter,
  background: string,
  signal: AbortSignal,
): Promise<string> {
  const { captureStudioBg3dRaster, getStudioBg3dCaptureSourceSize } = await import("./studio-bg3d-capture-adapter");
  const source = getStudioBg3dCaptureSourceSize(adapter);
  const scale = Math.min(1, 1280 / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const raster = await captureStudioBg3dRaster(adapter, {
    width, height, background: { color: background, alpha: 1 }, includeDepth: false,
  }, { signal, timeoutMs: 20_000 });
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("장면을 이미지로 변환하지 못했어요.");
    const pixels = context.createImageData(width, height);
    pixels.data.set(raster.rgba);
    context.putImageData(pixels, 0, 0);
    const result = canvas.toDataURL("image/png");
    if (!result.startsWith("data:image/png;base64,")) throw new Error("장면 PNG를 만들지 못했어요.");
    return result;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
