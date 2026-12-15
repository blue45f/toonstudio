import { generateStudioServerFreeImage } from "../../workspace/server-ai-client";
import { STUDIO_FREE_REPAIR_CANVAS_IO, type StudioFreeRepairImageIo } from "../studio-ai-free-image-repair";
import { captureStudioAiGeneratedAssetProvenance, finalizeStudioAiGeneratedAssetProvenance } from "../studio-ai-generated-asset-model";
import { normalizeStudioAiDrawingLayerPixels, studioAiDrawingReferencePixels, validStudioAiDrawingRaster } from "./studio-ai-drawing-layer-pixels";
import { STUDIO_AI_LINEART_STYLES, STUDIO_AI_SHADOW_DIRECTIONS, type StudioAiDrawingLayerMode, type StudioAiLineartStyle, type StudioAiShadowDirection } from "./studio-ai-drawing-layer-types";
import { constrainStudioAiLineartToSource, prepareStudioAiLineartSourceGuide } from "./studio-ai-lineart-source-guide";

import type { StudioAiGeneratedAssetProvenance } from "../studio-ai-generated-asset-model";

export type StudioAiDrawingLayerResult =
  | { readonly ok: true; readonly src: string; readonly provenance: StudioAiGeneratedAssetProvenance }
  | { readonly ok: false; readonly reason: "invalid" | "emptyResult" | "cancelled" | "provider"; readonly message?: string };

export function studioAiDrawingLayerPrompt(mode: StudioAiDrawingLayerMode, direction: StudioAiShadowDirection, lineartStyle: StudioAiLineartStyle = "basic"): string {
  const common = "Use the attached image as the exact composition reference. Preserve positions, silhouettes, characters, pose, camera, framing, and empty margins. Output a square image with the same padding as the reference. Do not add text, a border, a watermark, or new objects.";
  return mode === "lineart"
    ? common + " Produce clean black and gray comic contour lines only on pure white. Remove color, texture, illumination, and shading; preserve the subject's structure. Do not return a grayscale shaded painting."
      + (lineartStyle === "preserve" ? " Trace the existing strokes and contours in place. Keep their exact positions, facial features, proportions, gesture, and line rhythm. Do not reinterpret the drawing or move, invent, or replace contours. Refine only along the original marks." : "")
    : common + " Produce ONLY a separate grayscale cel-shadow matte, not a completed drawing or a relit photograph. Use pure white for unshadowed or empty regions and darker gray/black solely for shadow coverage. Do not copy base colors, outlines, highlights, or texture. Light comes from the " + direction.replace("-", " ") + " of the image.";
}

function pngReference(dataUrl: string): string | null {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) return null;
  const body = dataUrl.slice(prefix.length);
  if (!body || body.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(body)) return null;
  const bytes = body.length / 4 * 3 - (body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0);
  return bytes > 0 && bytes <= 768 * 1024 ? body : null;
}

/** 같은 입력을 크기 제한에 맞춰 PNG로 보낸다. 제공자 오류·빈 매트를 다른 입력이나 결과로 대체하지 않는다. */
export async function generateStudioAiDrawingLayer(input: {
  readonly sourceDataUrl: string;
  readonly mode: StudioAiDrawingLayerMode;
  readonly lineartStyle?: StudioAiLineartStyle;
  readonly direction: StudioAiShadowDirection;
  readonly referenceMaxEdge: number;
  readonly referenceModel: string;
  readonly signal: AbortSignal;
  readonly io?: StudioFreeRepairImageIo;
}): Promise<StudioAiDrawingLayerResult> {
  const io = input.io ?? STUDIO_FREE_REPAIR_CANVAS_IO;
  const lineartStyle = input.lineartStyle ?? "basic";
  const invalid = (): StudioAiDrawingLayerResult => ({ ok: false, reason: "invalid" });
  const cancelled = (): StudioAiDrawingLayerResult => ({ ok: false, reason: "cancelled" });
  if (input.signal.aborted) return cancelled();
  if ((input.mode !== "lineart" && input.mode !== "shadow") || !STUDIO_AI_LINEART_STYLES.includes(lineartStyle) || !STUDIO_AI_SHADOW_DIRECTIONS.includes(input.direction)
    || !Number.isFinite(input.referenceMaxEdge) || input.referenceMaxEdge < 24 || !input.sourceDataUrl.startsWith("data:image/png;base64,")) return invalid();
  try {
    const source = await io.read(input.sourceDataUrl);
    if (input.signal.aborted) return cancelled();
    if (!source || !validStudioAiDrawingRaster(source)) return invalid();
    let hasSource = false;
    for (let index = 3; index < source.pixels.length; index += 4) if ((source.pixels[index] ?? 0) > 0) { hasSource = true; break; }
    if (!hasSource) return invalid();
    const sourceGuide = input.mode === "lineart" && lineartStyle === "preserve" ? prepareStudioAiLineartSourceGuide(source) : null;
    if (input.mode === "lineart" && lineartStyle === "preserve" && !sourceGuide) return invalid();
    let reference: string | null = null;
    // PNG 용량 한도 안에서 동일 비율을 유지한다. 캡처 범위나 원본 선택은 바꾸지 않는다.
    for (let edge = Math.min(504, Math.floor(input.referenceMaxEdge) - 8); edge >= 32; edge = Math.floor(edge * 0.8)) {
      const raster = studioAiDrawingReferencePixels(source, edge, input.mode === "lineart");
      if (!raster) return invalid();
      reference = pngReference(io.write(raster));
      if (reference) break;
    }
    if (!reference) return invalid();
    if (input.signal.aborted) return cancelled();
    const provenance = captureStudioAiGeneratedAssetProvenance(
      { provider: "cloudflare", model: input.referenceModel, transport: "server" }, "generated",
    );
    const generated = await generateStudioServerFreeImage({
      prompt: studioAiDrawingLayerPrompt(input.mode, input.direction, lineartStyle),
      references: [{ contentType: "image/png", base64: reference }],
    }, input.signal);
    if (input.signal.aborted) return cancelled();
    if (!generated.ok) return { ok: false, reason: "provider", message: generated.error };
    const size = Math.max(source.width, source.height);
    const crop = { x: Math.floor((source.width - size) / 2), y: Math.floor((source.height - size) / 2), size };
    const pixels = await io.placeEdited(generated.data.dataUrl, crop, { x: 0, y: 0, width: source.width, height: source.height });
    if (input.signal.aborted) return cancelled();
    if (!pixels) return { ok: false, reason: "emptyResult" };
    const normalized = normalizeStudioAiDrawingLayerPixels({ width: source.width, height: source.height, pixels }, input.mode);
    if (!normalized) return { ok: false, reason: "emptyResult" };
    const raster = sourceGuide ? constrainStudioAiLineartToSource(sourceGuide, normalized) : normalized;
    if (!raster) return { ok: false, reason: "emptyResult" };
    const src = io.write(raster);
    if (!src.startsWith("data:image/png;base64,") || src.length <= 22) return invalid();
    return { ok: true, src, provenance: finalizeStudioAiGeneratedAssetProvenance({ ...provenance, provider: generated.data.provider.trim() || provenance.provider }, { model: generated.data.model }) };
  } catch {
    return input.signal.aborted ? cancelled() : invalid();
  }
}
