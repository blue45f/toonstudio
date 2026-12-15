import { parseStudioWorkAssetSourceUri } from "@/shared/lib/studio-work-asset-contract";
import { StudioImageLayerExportError, throwIfStudioImageExportAborted, type StudioExportImageLayer } from "./studio-image-layer-export-contract";

export interface StudioImageLayerSourceLease {
  readonly src: string;
  readonly blob?: Blob;
  release(): void;
}

/** 숨김 여부와 무관하게 정본 자산을 읽는다. 임시 URL은 문서에 쓰지 않는다. */
export async function acquireStudioImageLayerSource(
  layer: StudioExportImageLayer,
  sourceWorkId?: string | null,
  signal?: AbortSignal,
): Promise<StudioImageLayerSourceLease> {
  throwIfStudioImageExportAborted(signal);
  if (layer.src.startsWith("procedural-svg:")) {
    const { acquireStudioRasterSourceLease } = await import("../render/studio-raster-source-lease");
    const lease = await acquireStudioRasterSourceLease(layer.src, {
      signal, consumer: `studio-image-layer-export:${layer.id}`,
    });
    try {
      throwIfStudioImageExportAborted(signal);
      return { src: lease.src, ...(lease.blob ? { blob: lease.blob } : {}), release: () => lease.release() };
    } catch (error) {
      lease.release();
      throw error;
    }
  }
  const reference = parseStudioWorkAssetSourceUri(layer.src);
  if (!reference) {
    if (!/^(?:data:image\/|blob:|https?:\/\/|\/)/iu.test(layer.src)) {
      throw new StudioImageLayerExportError("이 이미지의 원본 주소는 현재 PNG 출력에서 읽을 수 없어요.");
    }
    if (/^data:image\/(?!png[;,]|jpe?g[;,])/iu.test(layer.src)) {
      // 바이트는 그대로 두고 브라우저 자산 URL로 바꾼다. WebP도 기존 이미지 디코더가 읽는다.
      const blob = await (await fetch(layer.src, { signal })).blob();
      throwIfStudioImageExportAborted(signal);
      const src = URL.createObjectURL(blob);
      return { src, blob, release: () => URL.revokeObjectURL(src) };
    }
    return { src: layer.src, release: () => undefined };
  }
  if (!sourceWorkId || reference.elementType !== "image" || reference.assetId !== layer.id) {
    throw new StudioImageLayerExportError("작품 자산과 이미지 레이어가 일치하지 않아요.");
  }
  const { downloadStudioWorkAsset } = await import("../project/work-asset-client");
  const { blob } = await downloadStudioWorkAsset(sourceWorkId, reference, signal);
  throwIfStudioImageExportAborted(signal);
  const src = URL.createObjectURL(blob);
  return { src, blob, release: () => URL.revokeObjectURL(src) };
}
