import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export interface CharacterImageEditSource {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
}

type PixelSize = Pick<CharacterImageEditSource, "width" | "height">;

/** 받은 그림 전체를 원본 자연 프레임 안에 맞춘다. 원본 프레임·그림 비율을 유지하고 자르지 않는다. */
export function characterImageEditFrame(source: PixelSize, result: PixelSize) {
  for (const size of [source, result]) {
    if (![size.width, size.height].every((value) => Number.isSafeInteger(value) && value >= 1 && value <= 8192)
      || size.width * size.height > 16_777_216) throw new Error(translateBilingualPair("studio.characterImageEdit", "이미지 크기를 확인하지 못했어요. 원본을 다시 선택해 주세요.", "The image dimensions could not be verified. Select the source image again."));
  }
  const scale = Math.min(source.width / result.width, source.height / result.height);
  const width = result.width * scale;
  const height = result.height * scale;
  return {
    width: source.width, height: source.height,
    left: (source.width - width) / 2, top: (source.height - height) / 2,
    drawnWidth: width, drawnHeight: height,
    resize: source.width !== result.width || source.height !== result.height,
    padded: source.width * result.height !== source.height * result.width,
  };
}
