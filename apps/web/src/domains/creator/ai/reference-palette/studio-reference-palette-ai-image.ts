import { probeImageBlob } from "../../publishing/submission-archive/submission-image-probe";
import { fitWithinEdge, type ArtDirectorImageInput } from "../assist/assist-art-director";
import {
  ART_DIRECTOR_MAX_ENCODED_BYTES, ART_DIRECTOR_MAX_PIXELS,
  BROWSER_ART_DIRECTOR_IMAGE_DEPS, type ArtDirectorImageDeps,
} from "../assist/assist-art-director-image";
import { validateReferencePaletteFile } from "./studio-reference-palette";
import { ReferencePaletteAiError } from "./studio-reference-palette-ai";

/** 기존 검증·디코드·축소기를 재사용하되 참조 그림 전체를 한 장으로 보낸다. */
export async function prepareReferencePaletteAiImage(
  file: File, signal: AbortSignal, deps: ArtDirectorImageDeps = BROWSER_ART_DIRECTOR_IMAGE_DEPS,
): Promise<ArtDirectorImageInput> {
  signal.throwIfAborted();
  if (file.type === "image/gif") throw new ReferencePaletteAiError("aiUnsupportedFile");
  const invalid = validateReferencePaletteFile(file);
  if (invalid) throw new ReferencePaletteAiError(invalid === "largeFile" ? "aiImageTooLarge" : "aiUnsupportedFile");
  const probed = await probeImageBlob(file);
  signal.throwIfAborted();
  if (!probed.ok) throw new ReferencePaletteAiError(probed.failure === "unsupported" ? "aiUnsupportedFile" : "aiImageUnreadable");
  if (probed.width * probed.height > ART_DIRECTOR_MAX_PIXELS) throw new ReferencePaletteAiError("aiImageTooLarge");
  const bitmap = await deps.decode(file);
  try {
    signal.throwIfAborted();
    if (!(bitmap.width > 0 && bitmap.height > 0)) throw new ReferencePaletteAiError("aiImageUnreadable");
    if (bitmap.width * bitmap.height > ART_DIRECTOR_MAX_PIXELS) throw new ReferencePaletteAiError("aiImageTooLarge");
    const size = fitWithinEdge(bitmap.width, bitmap.height, 1_024);
    for (const encoding of [{ type: "image/png" }, { type: "image/jpeg", quality: 0.85 }] as const) {
      const blob = await deps.encode(bitmap, { top: 0, height: bitmap.height }, size, encoding.type, "quality" in encoding ? encoding.quality : undefined);
      signal.throwIfAborted();
      if (!blob || blob.size > ART_DIRECTOR_MAX_ENCODED_BYTES) continue;
      const data = await deps.toBase64(blob);
      signal.throwIfAborted();
      return { mediaType: encoding.type, data, ...size };
    }
    throw new ReferencePaletteAiError("aiImageTooLarge");
  } finally {
    bitmap.close();
  }
}
