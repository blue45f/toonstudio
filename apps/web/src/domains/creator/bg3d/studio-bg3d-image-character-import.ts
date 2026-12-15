import { inspectSpecialistImage } from "../scene-3d/core-runtime/specialists/specialist-image-budget";
import { buildStudioBg3dImageCharacterAsset, type StudioBg3dImageCharacterOptions, type StudioBg3dImageCharacterPixels } from "./studio-bg3d-image-character-asset";
import { assertStudioBg3dImagePixels, STUDIO_BG3D_IMAGE_CHARACTER_MAX_BYTES } from "./studio-bg3d-image-character-format";

/** ICC/EXIF는 브라우저에서 sRGB·표시 방향으로 정규화하고 GPU 읽기로 straight alpha를 보존한다. */
export async function decodeStudioBg3dImageCharacter(blob: Blob, signal: AbortSignal): Promise<StudioBg3dImageCharacterPixels> {
  signal.throwIfAborted();
  if (!/^(image\/png|image\/jpeg|image\/webp)$/u.test(blob.type) || blob.size <= 0 || blob.size > STUDIO_BG3D_IMAGE_CHARACTER_MAX_BYTES)
    throw new Error("16MiB 이하의 PNG·JPEG·정지 WebP를 선택해 주세요.");
  const bytes = new Uint8Array(await blob.arrayBuffer()); signal.throwIfAborted();
  const inspected = inspectSpecialistImage(bytes, blob.type);
  assertStudioBg3dImagePixels(inspected.width, inspected.height, inspected.width * inspected.height * 4);
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") throw new Error("이미지를 읽을 수 있는 WebGL2 지원 브라우저가 필요해요.");
  const bitmap = await createImageBitmap(new Blob([bytes], { type: blob.type }), {
    colorSpaceConversion: "default", premultiplyAlpha: "none", imageOrientation: "from-image",
  });
  let gl: WebGL2RenderingContext | null = null, texture: WebGLTexture | null = null, framebuffer: WebGLFramebuffer | null = null;
  try {
    signal.throwIfAborted(); assertStudioBg3dImagePixels(bitmap.width, bitmap.height, bitmap.width * bitmap.height * 4);
    if (!((bitmap.width === inspected.width && bitmap.height === inspected.height) || (bitmap.width === inspected.height && bitmap.height === inspected.width)))
      throw new Error("이미지 헤더와 디코딩 치수가 달라 가져오기를 중단했어요.");
    gl = new OffscreenCanvas(1, 1).getContext("webgl2", { premultipliedAlpha: false, antialias: false });
    if (!gl) throw new Error("이미지의 투명도를 보존하려면 WebGL2가 필요해요.");
    texture = gl.createTexture(); framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) throw new Error("이미지 변환 자원을 준비하지 못했어요.");
    gl.bindTexture(gl.TEXTURE_2D, texture); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("이미지 픽셀을 읽을 수 없어요.");
    const data = new Uint8Array(bitmap.width * bitmap.height * 4);
    gl.readPixels(0, 0, bitmap.width, bitmap.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (gl.getError() !== gl.NO_ERROR) throw new Error("이미지 픽셀 변환에 실패했어요.");
    signal.throwIfAborted(); return { width: bitmap.width, height: bitmap.height, data };
  } finally {
    bitmap.close();
    if (gl) { if (texture) gl.deleteTexture(texture); if (framebuffer) gl.deleteFramebuffer(framebuffer); gl.getExtension("WEBGL_lose_context")?.loseContext(); }
  }
}

export async function prepareStudioBg3dImageCharacter(file: File, options: StudioBg3dImageCharacterOptions, signal: AbortSignal): Promise<File> {
  const image = await decodeStudioBg3dImageCharacter(file, signal); signal.throwIfAborted();
  const asset = buildStudioBg3dImageCharacterAsset(image, options); signal.throwIfAborted();
  const stem = file.name.replace(/\.[^.]+$/u, "");
  const name = Array.from(stem, character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127
    || character === "/" || character === "\\" ? "-" : character).join("").slice(0, 120) || "image-character";
  return new File([asset.bytes], `${name}.glb`, { type: "model/gltf-binary" });
}
