import { StudioVectorReferenceError } from "./vector-fill-reference-error";

export function vectorReferenceAbortError(): StudioVectorReferenceError {
  const error = new StudioVectorReferenceError("aborted", "aborted");
  error.name = "AbortError";
  return error;
}

export function blobToDataUrl(blob: Blob, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    const cleanup = () => signal?.removeEventListener("abort", onAbort);
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const onAbort = () => finish(() => {
      reader.abort();
      reject(vectorReferenceAbortError());
    });
    reader.onerror = () => finish(() => reject(
      reader.error ?? new StudioVectorReferenceError("raster-unavailable", "pngReadFailed"),
    ));
    reader.onload = () => finish(() => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new StudioVectorReferenceError("raster-unavailable", "pngDataUrlFailed"));
    });
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    reader.readAsDataURL(blob);
  });
}

export function loadSvgBlobImage(blob: Blob, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image !== "function" || typeof URL.createObjectURL !== "function") {
      reject(new StudioVectorReferenceError("raster-unavailable", "imageUnavailable"));
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    let settled = false;
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      URL.revokeObjectURL(objectUrl);
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const onAbort = () => finish(() => {
      image.src = "";
      reject(vectorReferenceAbortError());
    });
    image.onload = () => finish(() => resolve(image));
    image.onerror = () => finish(() => reject(
      new StudioVectorReferenceError("raster-unavailable", "svgImageReadFailed"),
    ));
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    image.src = objectUrl;
  });
}

export function canvasToPngBlob(
  canvas: HTMLCanvasElement,
  maxOutputBytes: number,
  signal?: AbortSignal,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => signal?.removeEventListener("abort", onAbort);
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const onAbort = () => finish(() => reject(vectorReferenceAbortError()));
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    canvas.toBlob((blob) => finish(() => {
      if (!blob) {
        reject(new StudioVectorReferenceError("raster-unavailable", "pngEncodeFailed"));
      } else if (blob.size > maxOutputBytes) {
        reject(new StudioVectorReferenceError("png-budget-exceeded", "pngTooLarge"));
      } else {
        resolve(blob);
      }
    }), "image/png");
  });
}
