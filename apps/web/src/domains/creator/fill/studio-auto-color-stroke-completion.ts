import {
  mapStudioDocumentPointToAutoColorSeed,
  sampleStudioAutoColorStrokeSeeds,
  type StudioAutoColorCanvasImageFrame,
  type StudioAutoColorCanvasSeedHit,
  type StudioAutoColorCanvasSeedSample,
} from "../studio-auto-color-hints-canvas-seed";

export function createStudioAutoColorPreviewHit(
  sample: StudioAutoColorCanvasSeedSample,
  nonce: number,
): StudioAutoColorCanvasSeedHit {
  return { ...sample, nonce, strokeNonce: nonce, phase: "preview" };
}

/** 실제 획 종료만 전달하며 취소와 pointerdown 미리보기를 자동 적용에 섞지 않는다. */
export function finishStudioAutoColorStroke(input: {
  readonly eventType: string;
  readonly documentPoints: readonly number[];
  readonly image: StudioAutoColorCanvasImageFrame;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly nonce: number;
}): { readonly hits: readonly StudioAutoColorCanvasSeedHit[]; readonly nonce: number } {
  if (!Number.isSafeInteger(input.nonce) || input.nonce < 0) return { hits: [], nonce: input.nonce };
  const first = mapStudioDocumentPointToAutoColorSeed({
    documentX: input.documentPoints[0] ?? Number.NaN,
    documentY: input.documentPoints[1] ?? Number.NaN,
    image: input.image,
    pixelWidth: input.pixelWidth,
    pixelHeight: input.pixelHeight,
  });
  if (!first) return { hits: [], nonce: input.nonce };
  if (!["pointerup", "mouseup", "touchend"].includes(input.eventType)) {
    return {
      hits: [{ ...first, nonce: input.nonce, strokeNonce: input.nonce, phase: "cancelled" }],
      nonce: input.nonce,
    };
  }
  const samples = sampleStudioAutoColorStrokeSeeds(input);
  let nonce = input.nonce;
  const hits: StudioAutoColorCanvasSeedHit[] = [];
  for (const sample of samples) {
    nonce += 1;
    if (!Number.isSafeInteger(nonce)) return { hits: [], nonce: input.nonce };
    hits.push({ ...sample, nonce, strokeNonce: input.nonce, phase: "completed" });
  }
  return { hits, nonce };
}
