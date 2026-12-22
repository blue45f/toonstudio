import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { captureStudioAiGeneratedAssetProvenance, type StudioAiGeneratedAssetProvenance } from "../../ai/studio-ai-generated-asset-model";
import { studioImageAiProviderContext } from "../../ai/studio-ai-provenance-recorder";
import { snapshotStudioFreeLayerSource, STUDIO_FREE_LAYER_EDIT_BROWSER_IO } from "../../ai/studio-free-image-layer-edit";
import { studioFreeLayerEditPixelLimit } from "../../ai/studio-free-image-layer-edit-target";
import type { StudioAiSettings } from "../../ai/studio-ai-settings";
import { studioCanvasDecodedPixelLimit } from "../../canvas/studio-canvas-image-io";
import type { CharacterImagePreset } from "../../comic/character-image-presets";
import { inspectCreativeImagePixels, runCreativeImageBatch, type CreativeImageResult } from "../../generative/creative-image-engine";
import { characterImageEditPrompt } from "./character-image-edit-plan";
import { characterImageEditFrame, type CharacterImageEditSource } from "./character-image-edit-frame";

const t = (ko: string, en: string) => translateBilingualPair("studio.characterImageEdit", ko, en);

export interface CharacterImageEditResult {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly provenance: StudioAiGeneratedAssetProvenance;
  readonly fittedFrom?: { readonly width: number; readonly height: number };
}

/** 퀵바를 열었다는 이유로 요청하지 않는다. 원본 준비와 제공자 호출은 별개의 동작이다. */
export async function prepareCharacterImageSource(src: string, signal: AbortSignal): Promise<CharacterImageEditSource> {
  const result = await snapshotStudioFreeLayerSource(src, { signal, maxPixels: studioFreeLayerEditPixelLimit(studioCanvasDecodedPixelLimit()) });
  signal.throwIfAborted();
  if (!result.ok) throw new Error(result.code === "tooLarge"
    ? t("그림이 너무 커요. 크기를 줄인 편집용 사본을 선택해 주세요.", "The image is too large. Select a smaller editing copy.")
    : t("원본 그림을 읽지 못했어요. PNG·JPEG·WebP 파일로 다시 가져와 주세요.", "The source image could not be read. Import a PNG, JPEG or WebP file."));
  const pixels = await inspectCreativeImagePixels(result.dataUrl, signal);
  return { dataUrl: result.dataUrl, ...pixels };
}

async function fitToSource(source: CharacterImageEditSource, result: CreativeImageResult, signal: AbortSignal) {
  const frame = characterImageEditFrame(source, result);
  if (!frame.resize) return { dataUrl: result.dataUrl, width: source.width, height: source.height };
  const io = STUDIO_FREE_LAYER_EDIT_BROWSER_IO;
  const image = await io.loadImage(result.dataUrl, signal);
  signal.throwIfAborted();
  if (image.naturalWidth !== result.width || image.naturalHeight !== result.height) {
    throw new Error(t("수정 결과의 크기를 확인하지 못했어요. 다시 생성해 주세요.", "The edited image size could not be verified. Generate it again."));
  }
  const surface = io.createCanvas(frame.width, frame.height);
  if (!surface) throw new Error(t("수정 결과를 원본 크기에 맞추지 못했어요. 다시 시도해 주세요.", "The result could not be fitted to the original frame. Try again."));
  let encoded = false;
  try {
    surface.ctx.clearRect(0, 0, frame.width, frame.height);
    // 5개 인자의 drawImage는 이미지 전체를 그린다. 비율이 다르면 투명 여백을 남긴다.
    surface.ctx.drawImage(image, frame.left, frame.top, frame.drawnWidth, frame.drawnHeight);
    const dataUrl = await io.encodePng(surface.canvas, signal);
    signal.throwIfAborted();
    encoded = true;
    return { dataUrl, width: frame.width, height: frame.height,
      ...(frame.padded ? { fittedFrom: { width: result.width, height: result.height } } : {}) };
  } finally {
    // 돌려준 그림의 캔버스는 래스터 편집 표면 캐시가 이어서 그린다. 비우면 그림이 화면에서 사라진다.
    if (!encoded) { surface.canvas.width = 0; surface.canvas.height = 0; }
  }
}

/** 기존 이미지 편집 엔진을 한 번만 호출한다. 재시도·다른 유료 경로 전환은 자동으로 하지 않는다. */
export async function runCharacterImageEdit(
  settings: StudioAiSettings, source: CharacterImageEditSource, requested: CharacterImagePreset, signal: AbortSignal,
  run: typeof runCreativeImageBatch = runCreativeImageBatch,
): Promise<CharacterImageEditResult> {
  signal.throwIfAborted();
  characterImageEditFrame(source, source);
  const provenance = captureStudioAiGeneratedAssetProvenance(studioImageAiProviderContext(settings), "edited");
  const results: CreativeImageResult[] = [];
  const summary = await run(settings, {
    operation: "edit", prompt: characterImageEditPrompt(requested), sourceDataUrl: source.dataUrl,
    // size는 엔진 입력 스키마 값이다. Images Edits 요청에는 전송되지 않아 아래에서 실제 응답 비율을 보정한다.
    references: [], size: "1024x1024", batchCount: 1,
  }, { signal, onResult: async (result) => { signal.throwIfAborted(); results.push(result); } });
  signal.throwIfAborted();
  const result = results[0];
  if (summary.cancelled || summary.completed !== 1 || results.length !== 1 || !result) {
    throw new Error(t("완성된 수정 결과를 받지 못했어요. 원본은 그대로예요.", "No complete edit was returned. The original is unchanged."));
  }
  if (result.dataUrl === source.dataUrl) throw new Error(t("AI가 원본과 같은 그림을 돌려줬어요. 다른 항목으로 다시 시도해 주세요.", "The AI returned the original image unchanged. Try another edit."));
  const fitted = await fitToSource(source, result, signal);
  signal.throwIfAborted();
  return { ...fitted, provenance };
}
