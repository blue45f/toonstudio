import { generateStudioServerFreeImage } from "../workspace/server-ai-client";

import { STUDIO_FREE_REPAIR_CANVAS_IO, STUDIO_FREE_REPAIR_MAX_PIXELS, type StudioFreeRepairImageIo, type StudioFreeRepairRaster } from "./studio-ai-free-image-repair";
import { captureStudioAiGeneratedAssetProvenance, finalizeStudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";
import { studioFreeImageAiProviderContext } from "./studio-ai-provenance-recorder";
import { composeStudioFreeImageRelightPrompt, isStudioFreeImageRelightSettings, type StudioFreeImageRelightSettings } from "./studio-free-image-relight-settings";

import type { StudioAiResult } from "./studio-ai-client";
import type { StudioFreeLayerAiEditOutput } from "./studio-free-image-layer-edit";

import { translateNow } from "@/shared/lib/i18n";

import "./studio-free-image-relight-i18n";

function failure(code: "invalid_input" | "parse_error" | "network_error"): StudioAiResult<StudioFreeLayerAiEditOutput> {
  const error = code === "invalid_input"
    ? translateNow("studio.aiRelighting.invalid", "그림이나 조명 설정을 읽지 못했어요. 그림 파일과 설정을 다시 확인해 주세요.")
    : code === "parse_error"
      ? translateNow("studio.aiRelighting.failed", "조명 결과를 읽지 못했어요. 원본은 그대로예요. 다시 시도해 주세요.")
      : translateNow("studio.aiRelighting.cancelled", "조명 보정을 취소했어요.");
  return { ok: false, code, error };
}

function validRaster(source: StudioFreeRepairRaster | null): source is StudioFreeRepairRaster {
  return source !== null && Number.isInteger(source.width) && Number.isInteger(source.height)
    && source.width > 0 && source.height > 0 && source.width * source.height <= STUDIO_FREE_REPAIR_MAX_PIXELS
    && source.pixels.length === source.width * source.height * 4;
}

/** 생성한 RGB만 옮긴다. 원본 알파와 완전히 투명한 픽셀은 바이트 단위로 보존한다. */
export function preserveStudioRelightAlpha(source: StudioFreeRepairRaster, edited: Uint8ClampedArray): StudioFreeRepairRaster | null {
  if (!validRaster(source) || edited.length !== source.pixels.length) return null;
  const pixels = new Uint8ClampedArray(source.pixels);
  let visible = false;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if ((pixels[offset + 3] ?? 0) === 0) continue;
    if ((edited[offset + 3] ?? 0) === 0) return null;
    visible = true;
    for (let channel = 0; channel < 3; channel += 1) pixels[offset + channel] = edited[offset + channel] ?? 0;
  }
  return visible ? { width: source.width, height: source.height, pixels } : null;
}

/** 기존 참조 이미지 AI를 한 번만 호출한다. 문서 반영은 미리보기 뒤 사용자가 따로 선택한다. */
export async function relightStudioFreeLayerWithFreeImage(input: {
  readonly sourceDataUrl: string;
  readonly elementId: string;
  readonly referenceMaxEdge: number;
  readonly referenceModel?: string;
  readonly settings: StudioFreeImageRelightSettings;
  readonly signal?: AbortSignal;
  readonly io?: StudioFreeRepairImageIo;
}): Promise<StudioAiResult<StudioFreeLayerAiEditOutput>> {
  if (input.signal?.aborted) return failure("network_error");
  if (!input.sourceDataUrl.startsWith("data:image/") || !isStudioFreeImageRelightSettings(input.settings)
    || !Number.isFinite(input.referenceMaxEdge) || input.referenceMaxEdge < 16) return failure("invalid_input");
  const provenance = captureStudioAiGeneratedAssetProvenance(studioFreeImageAiProviderContext(input.referenceModel), "edited");
  const io = input.io ?? STUDIO_FREE_REPAIR_CANVAS_IO;
  try {
    const source = await io.read(input.sourceDataUrl);
    if (input.signal?.aborted) return failure("network_error");
    if (!validRaster(source)) return failure("invalid_input");
    if (!source.pixels.some((value, index) => index % 4 === 3 && value > 0)) return failure("invalid_input");
    const size = Math.max(source.width, source.height);
    const crop = { x: Math.floor((source.width - size) / 2), y: Math.floor((source.height - size) / 2), size };
    const edge = Math.min(1024, Math.max(16, Math.floor(input.referenceMaxEdge) - 8));
    const reference = await io.cropReference(input.sourceDataUrl, crop, edge);
    if (input.signal?.aborted) return failure("network_error");
    if (!reference) return failure("invalid_input");
    const generated = await generateStudioServerFreeImage({
      prompt: composeStudioFreeImageRelightPrompt(input.settings),
      references: [{ contentType: "image/jpeg", base64: reference }],
    }, input.signal);
    if (input.signal?.aborted) return failure("network_error");
    if (!generated.ok) return generated;
    const edited = await io.placeEdited(generated.data.dataUrl, crop, { x: 0, y: 0, width: source.width, height: source.height });
    if (input.signal?.aborted) return failure("network_error");
    const raster = edited ? preserveStudioRelightAlpha(source, edited) : null;
    if (!raster) return failure("parse_error");
    const src = io.write(raster);
    if (input.signal?.aborted) return failure("network_error");
    if (!src.startsWith("data:image/png;base64,") || src.length <= "data:image/png;base64,".length) return failure("parse_error");
    return { ok: true, data: { src, provenance: finalizeStudioAiGeneratedAssetProvenance(provenance, {
      model: generated.data.model,
    }) } };
  } catch {
    return failure(input.signal?.aborted ? "network_error" : "parse_error");
  }
}
