import { useEffect, useLayoutEffect, useState } from "react";

import {
  clearStudioRasterPictureStore,
  forgetStudioDecodedPicture,
  isStudioRasterPictureReusable,
  isStudioRasterSourceLeased,
  readStudioDecodedPicture,
  rememberStudioDecodedPicture,
  retainStudioPendingPicture,
  studioRasterPictureStoreEpoch,
  touchStudioDecodedPicture,
} from "./studio-raster-picture-store";

export interface LoadedImageState {
  readonly image: HTMLImageElement;
  readonly src: string;
}

function keptState(src: string, reusable: boolean): LoadedImageState | undefined {
  const image = reusable ? readStudioDecodedPicture(src) : undefined;
  return image ? { image, src } : undefined;
}

/** 원본을 풀어 돌려준다. 조금 전에 푼 그림이면 첫 렌더부터 있고, 움직이는 GIF와 임대 원본은 늘 새로 읽는다. */
export function useStudioDecodedRasterImage(src: string, isAnimatedGif: boolean): LoadedImageState | undefined {
  const reusable = !isAnimatedGif && isStudioRasterPictureReusable(src);
  const [loadedImage, setLoadedImage] = useState<LoadedImageState | undefined>(() => keptState(src, reusable));

  // 같은 노드의 원본만 바뀌었을 때도 갖고 있는 그림이면 화면에 그려지기 전에 넣는다.
  useLayoutEffect(() => {
    const kept = keptState(src, reusable);
    if (kept) setLoadedImage((current) => current?.src === src && current.image === kept.image ? current : kept);
  }, [reusable, src]);

  useEffect(() => {
    const stored = keptState(src, reusable);
    if (stored) {
      touchStudioDecodedPicture(src);
      // 위 layout effect 뒤에 다른 노드의 읽기가 끝나 담겼을 수 있다. 여기서 넣지 않으면 다시 읽지도 않아 계속 빈다.
      setLoadedImage((current) => current?.src === src && current.image === stored.image ? current : stored);
      return;
    }
    const im = new globalThis.Image();
    const epoch = studioRasterPictureStoreEpoch();
    let active = true;
    let settled = false;
    let kept = false;
    let releaseResolvedSource: (() => void) | null = null;
    const keep = () => {
      if (reusable && epoch === studioRasterPictureStoreEpoch()) kept = rememberStudioDecodedPicture(src, im);
    };
    im.onload = () => {
      settled = true;
      if (!active) return;
      keep();
      setLoadedImage({ image: im, src });
    };
    im.onerror = () => {
      settled = true;
      if (!active) return;
      if (reusable) forgetStudioDecodedPicture(src);
      // 현재 src의 재로딩까지 실패했다면 이전 성공 이미지를 남기지 않는다. 다른 src가 이미
      // 성공한 뒤 도착한 오래된 error는 그 상태를 지우지 않는다.
      setLoadedImage((current) => current?.src === src ? undefined : current);
    };
    // Canonical linked-3D pass bytes stay in OPFS/CAS. Acquire the shared, verified presentation
    // lease only for decode/presentation; ordinary sources retain their synchronous assignment
    // path. The lease owns both the bounded CAS read and the ref-counted Blob URL lifetime.
    if (isStudioRasterSourceLeased(src)) {
      void import("./studio-raster-source-lease")
        .then(({ acquireStudioRasterSourceLease }) =>
          acquireStudioRasterSourceLease(src, {
            consumer: "studio-konva-image-node",
          }))
        .then((lease) => {
          if (!active) {
            lease.release();
            return;
          }
          if (lease.kind !== "linked-3d-cas" && lease.kind !== "procedural-svg") {
            lease.release();
            im.onerror?.(new Event("error"));
            return;
          }
          releaseResolvedSource = lease.release;
          im.src = lease.src;
        })
        .catch(() => {
          if (active) im.onerror?.(new Event("error"));
        });
    } else {
      // Cached data/blob URLs can complete in the assignment tick, so handlers are attached first.
      im.src = src;
    }
    return () => {
      active = false;
      im.onload = null;
      im.onerror = null;
      setLoadedImage((current) => current?.src === src ? undefined : current);
      const cancelSource = () => {
        try {
          im.removeAttribute("src");
        } catch {
          // A non-DOM Image shim may not expose attributes; dropping handlers and state still fences it.
        }
      };
      if (reusable && !settled && epoch === studioRasterPictureStoreEpoch()) {
        // GPU 표면이 먼저 페이지를 넘겨받으면 최근 읽기를 이어가되, 보관 한도와 화면 수명에 묶는다.
        let continuing = true;
        const finish = () => {
          im.onload = null;
          im.onerror = null;
          continuing = false;
          releasePending();
        };
        const releasePending = retainStudioPendingPicture(src, () => {
          finish();
          cancelSource();
        });
        im.onload = () => {
          if (!continuing) return;
          finish();
          keep();
          if (!kept) cancelSource();
        };
        im.onerror = () => {
          if (!continuing) return;
          finish();
          cancelSource();
        };
        return;
      }
      if (!kept) cancelSource();
      releaseResolvedSource?.();
    };
  }, [reusable, src]);

  return loadedImage;
}

/** 캔버스 화면이 사라지면 보관한 그림도 놓는다. */
export function useStudioRasterPictureStoreLifetime(): void {
  useEffect(() => clearStudioRasterPictureStore, []);
}
