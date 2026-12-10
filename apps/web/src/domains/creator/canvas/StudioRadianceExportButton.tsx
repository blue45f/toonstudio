import { useState } from "react";

import { loadPixelEditImage } from "./studio-canvas-image-io";

async function radianceBytesForImage(src: string): Promise<Uint8Array> {
  const { encodeStudioRasterInterchange } = await import("../render/studio-raster-interchange");
  const image = await loadPixelEditImage(src);
  const width = Math.max(1, image.naturalWidth || image.width);
  const height = Math.max(1, image.naturalHeight || image.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("그림을 복사할 화면을 만들지 못했어요.");
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);
  return encodeStudioRasterInterchange("hdr", {
    width,
    height,
    data: pixels.data,
  }).bytes;
}

export function StudioRadianceExportButton({ src }: { readonly src: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-1">
      <button
        type="button"
        aria-label="Radiance로 받기"
        disabled={busy || src.length === 0}
        className="min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-60"
        onClick={() => {
          setBusy(true);
          setError(null);
          void radianceBytesForImage(src)
            .then((bytes) => {
              const blob = new Blob([new Uint8Array(bytes)], { type: "image/vnd.radiance" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = "picture.hdr";
              link.click();
              URL.revokeObjectURL(url);
            })
            .catch((reason: unknown) => {
              setError(reason instanceof Error ? reason.message : "Radiance로 저장하지 못했어요.");
            })
            .finally(() => setBusy(false));
        }}
      >
        Radiance로 받기
      </button>
      {error ? <p className="text-[11px] text-fg-2">{error}</p> : null}
    </div>
  );
}
