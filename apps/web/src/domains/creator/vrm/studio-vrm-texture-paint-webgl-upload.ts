import type {
  StudioVrmTexturePaintDirtyRectSyncInput,
  StudioVrmTexturePaintGpuDirtyRect,
} from "./studio-vrm-texture-paint-gpu-upload";

export interface StudioVrmTexturePaintWebGl2ContextLike {
  readonly TEXTURE_2D: number;
  readonly RGBA: number;
  readonly UNSIGNED_BYTE: number;
  readonly UNPACK_ALIGNMENT: number;
  readonly UNPACK_FLIP_Y_WEBGL?: number;
  readonly TEXTURE_BINDING_2D?: number;
  getParameter?(key: number): unknown;
  generateMipmap?(target: number): void;
  bindTexture(target: number, texture: unknown): void;
  pixelStorei(pname: number, param: number | boolean): void;
  texSubImage2D(
    target: number, level: number, xoffset: number, yoffset: number,
    width: number, height: number, format: number, type: number, pixels: Uint8Array | Uint8ClampedArray,
  ): void;
}

let webglSubImageScratch = new Uint8Array(0);

function packDirtyRectRgba(
  source: Uint8Array | Uint8ClampedArray, sourceWidth: number, rectX: number, rectY: number,
  rect: StudioVrmTexturePaintGpuDirtyRect, flipRows: boolean,
): Uint8Array {
  const needed = rect.width * rect.height * 4;
  if (webglSubImageScratch.byteLength < needed) webglSubImageScratch = new Uint8Array(needed);
  const rowBytes = rect.width * 4;
  for (let row = 0; row < rect.height; row += 1) {
    const srcOffset = ((rectY + (flipRows ? rect.height - 1 - row : row)) * sourceWidth + rectX) * 4;
    webglSubImageScratch.set(source.subarray(srcOffset, srcOffset + rowBytes), row * rowBytes);
  }
  return webglSubImageScratch.subarray(0, needed);
}

function resolveWebGl2Target(input: StudioVrmTexturePaintDirtyRectSyncInput): { readonly gl: StudioVrmTexturePaintWebGl2ContextLike; readonly glTexture: unknown } | null {
  const rawGl = input.gl ?? input.renderer?.getContext?.();
  if (!rawGl || typeof (rawGl as StudioVrmTexturePaintWebGl2ContextLike).texSubImage2D !== "function") return null;
  const props = input.renderer?.properties?.get?.(input.texture);
  const glTexture = input.glTexture ?? (props && typeof props === "object" && "__webglTexture" in props ? props.__webglTexture : null);
  return glTexture != null ? { gl: rawGl as StudioVrmTexturePaintWebGl2ContextLike, glTexture } : null;
}

/** Three가 추적하는 바인딩과 픽셀 저장 설정은 업로드가 실패해도 원상 복구한다. */
export function uploadWebGlPaintRect(input: StudioVrmTexturePaintDirtyRectSyncInput): StudioVrmTexturePaintGpuDirtyRect | null {
  const target = resolveWebGl2Target(input);
  if (!target || input.texture.premultiplyAlpha) return null;
  const { gl, glTexture } = target;
  const { textureWidth, textureHeight, dirtyRect: rect } = input;
  const flipY = input.texture.flipY !== false;
  const source = input.rgba ?? input.readDirtyRectRgba?.(rect);
  if (!source) return null;
  const packed = input.rgba
    ? packDirtyRectRgba(source, textureWidth, rect.x, rect.y, rect, flipY)
    : packDirtyRectRgba(source, rect.width, 0, 0, rect, flipY);
  const y = flipY ? textureHeight - rect.y - rect.height : rect.y;
  const previous = gl.TEXTURE_BINDING_2D === undefined ? null : gl.getParameter?.(gl.TEXTURE_BINDING_2D);
  const alignment = gl.getParameter?.(gl.UNPACK_ALIGNMENT);
  const flip = gl.UNPACK_FLIP_Y_WEBGL === undefined ? false : gl.getParameter?.(gl.UNPACK_FLIP_Y_WEBGL);
  try {
    gl.bindTexture(gl.TEXTURE_2D, glTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (gl.UNPACK_FLIP_Y_WEBGL !== undefined) gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x, y, rect.width, rect.height, gl.RGBA, gl.UNSIGNED_BYTE, packed);
    if (input.texture.generateMipmaps) gl.generateMipmap?.(gl.TEXTURE_2D);
    return { ...rect, y };
  } finally {
    if (gl.getParameter) {
      if (gl.UNPACK_FLIP_Y_WEBGL !== undefined) gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, Boolean(flip));
      if (typeof alignment === "number") gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
      gl.bindTexture(gl.TEXTURE_2D, previous);
    }
  }
}
