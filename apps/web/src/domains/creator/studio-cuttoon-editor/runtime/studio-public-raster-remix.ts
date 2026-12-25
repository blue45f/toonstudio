import { isStudioCanvasHeight, isStudioCanvasWidth } from "@toonstudio/contracts/studio-authoring-geometry";
import { canShareCreatorWork } from "@/shared/lib/public-share-policy";
import { resolveCreatorPublicationReaderPolicy } from "../../workspace/creator-publication-reader";
import { parseStudioUploadImageDimensions, STUDIO_UPLOAD_MAX_SOURCE_BATCH_BYTES, STUDIO_UPLOAD_MAX_SOURCE_FILE_BYTES } from "../../studio-upload-image-safety";
import { sha256HexInBackground } from "../../studio-sha256";
import { blobToDataUrl } from "../../drawing/vector-fill-reference-io";
import { loadPixelEditImage, studioCanvasDecodedPixelLimit } from "../../canvas/studio-canvas-image-io";
import type { WorkDetail } from "@/platform/creator-client";

const FAILURE = "공개된 원고 이미지의 출처와 내용을 확인할 수 없어요. 원작에서 다시 리믹스해 주세요.";

export async function hydrateStudioPublicRasterRemix(work: WorkDetail, workId: string, signal: AbortSignal): Promise<WorkDetail> {
  const directive = resolveCreatorPublicationReaderPolicy(work.doc);
  if (work.id !== workId || work.isOwner !== false || work.revision !== undefined ||
      !canShareCreatorWork(work, directive.directive) || !directive.remixAllowed ||
      work.format !== "upload" || work.doc?.publicDraftRasterOnly !== true ||
      ["pagesList", "master", "elements", "publicDraftProjection"].some(key => Object.hasOwn(work.doc, key)) ||
      !Array.isArray(work.pages) || !work.pages.length || work.pages.length > 40) throw new Error(FAILURE);

  const pages = [];
  let remainingBytes = STUDIO_UPLOAD_MAX_SOURCE_BATCH_BYTES;
  let remainingPixels = studioCanvasDecodedPixelLimit();
  for (const [index, src] of work.pages.entries()) {
    signal.throwIfAborted();
    const prefix = `/api/creator/works/${encodeURIComponent(workId)}/media/pages/${index}/`;
    if (typeof src !== "string" || !src.startsWith(prefix) || !/^[a-f0-9]{64}$/u.test(src.slice(prefix.length))) throw new Error(FAILURE);
    const response = await fetch(src, { credentials: "omit", cache: "no-store", redirect: "error", signal });
    const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim();
    if (!response.ok || !response.body || !mime || !["image/png", "image/jpeg", "image/webp"].includes(mime)) throw new Error(FAILURE);
    const limit = Math.min(remainingBytes, STUDIO_UPLOAD_MAX_SOURCE_FILE_BYTES);
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let length = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > limit) throw new Error(FAILURE);
        chunks.push(Uint8Array.from(value));
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    remainingBytes -= length;
    const blob = new Blob(chunks, { type: mime });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (await sha256HexInBackground(bytes) !== src.slice(prefix.length)) throw new Error(FAILURE);
    const dimensions = parseStudioUploadImageDimensions(bytes);
    const { width, height, pixels } = dimensions;
    if (!isStudioCanvasWidth(width) || !isStudioCanvasHeight(height) ||
        mime !== `image/${dimensions.format}` || pixels > remainingPixels) throw new Error(FAILURE);
    remainingPixels -= pixels;
    const dataUrl = await blobToDataUrl(blob, signal);
    const image = await loadPixelEditImage(dataUrl, signal);
    if (image.naturalWidth !== width || image.naturalHeight !== height) throw new Error(FAILURE);
    signal.throwIfAborted();
    pages.push({
      id: `public-raster-page-${index + 1}`, bg: "#ffffff", bgGrad: null, canvasW: width, canvasH: height,
      elements: [{ id: `public-raster-image-${index + 1}`, type: "image", name: "공개 원고 이미지", src: dataUrl,
        x: 0, y: 0, width, height, rotation: 0 }],
    });
  }
  // Never copy private or unknown authoring extensions from a public raster response.
  return { ...work, format: "cuttoon", doc: { pagesList: pages } };
}
