import { inspectStrictStaticWebpDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { Image } from "image-js";
import type { CanvasKit } from "canvaskit-wasm";

// 다른 편집 엔진과 같은 고정 버전을 WebP를 처음 읽을 때만 로드한다.
// 고정 미리보기의 한도와 동일하다(16,777,216 화소 / RGBA 64 MiB).
export const PINNED_STATIC_WEBP_MAX_PIXELS = 16_777_216;
let decoder: Promise<CanvasKit> | undefined;

function loadDecoder(): Promise<CanvasKit> {
  decoder ??= import("canvaskit-wasm").then(({ default: init }) => init({
    locateFile: () => require.resolve("canvaskit-wasm/bin/canvaskit.wasm"),
  })).catch((error: unknown) => {
    decoder = undefined;
    throw error;
  });
  return decoder;
}

export function inspectPinnedStaticWebp(bytes: Uint8Array, width?: number, height?: number): { width: number; height: number } {
  const size = inspectStrictStaticWebpDimensions(bytes);
  if (size.width * size.height > PINNED_STATIC_WEBP_MAX_PIXELS
    || (width !== undefined && size.width !== width) || (height !== undefined && size.height !== height)) {
    throw new Error("WebP dimensions are outside the protected preview budget");
  }
  return size;
}

export async function decodePinnedStaticWebp(
  bytes: Uint8Array,
  expected: { readonly width: number; readonly height: number },
): Promise<Image> {
  const codec = await loadDecoder();
  const raster = codec.MakeImageFromEncoded(bytes);
  if (!raster) throw new Error("WebP data could not be decoded");
  try {
    const { width, height } = expected;
    if (raster.width() !== width || raster.height() !== height) throw new Error("decoded WebP dimensions do not match the preview");
    const rgba = raster.readPixels(0, 0, {
      width,
      height,
      colorType: codec.ColorType.RGBA_8888,
      alphaType: codec.AlphaType.Unpremul,
      colorSpace: codec.ColorSpace.SRGB,
    });
    if (!(rgba instanceof Uint8Array) || rgba.length !== width * height * 4) throw new Error("decoded WebP pixels are invalid");
    return new Image(width, height, { data: rgba, colorModel: "RGBA" });
  } finally {
    raster.delete();
  }
}
