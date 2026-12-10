/** 작은 사용자 이미지는 문서에 함께 보존한다. 원격 URL·임시 blob URL은 저장하지 않는다. */
import * as THREE from "three";
import { normalizeStudioBg3dMaterialImage, STUDIO_BG3D_MATERIAL_IMAGE_MAX_BYTES, STUDIO_BG3D_MATERIAL_IMAGE_MAX_DIMENSION,
  type StudioBg3dMaterialEditing, type StudioBg3dMaterialImage } from "../contracts/studio-bg3d-material-editing";

export interface StudioBg3dMaterialImageResources {
  readonly textures: ReadonlyMap<string, THREE.Texture>;
  dispose(): void;
}
export type StudioBg3dMaterialImageLoader = (image: StudioBg3dMaterialImage) => Promise<THREE.Texture>;

function decodeImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image === "undefined") { reject(new Error("이 환경에서는 재질 이미지를 해독할 수 없어요.")); return; }
    const image = new Image();
    const timer = setTimeout(() => { image.onload = null; image.onerror = null; image.src = ""; reject(new Error("재질 이미지를 불러오는 시간이 초과됐어요.")); }, 10_000);
    image.onload = () => { clearTimeout(timer); image.onload = null; image.onerror = null; resolve(image); };
    image.onerror = () => { clearTimeout(timer); image.onload = null; image.onerror = null; reject(new Error("재질 이미지가 손상되었거나 지원하지 않는 형식이에요.")); };
    image.src = dataUrl;
  });
}
export async function readStudioBg3dMaterialImageFile(file: File): Promise<StudioBg3dMaterialImage> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size <= 0 || file.size > STUDIO_BG3D_MATERIAL_IMAGE_MAX_BYTES) {
    throw new Error("재질 이미지는 128 KiB 이하의 PNG·JPEG·WebP 파일을 사용해 주세요.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  const dataUrl = `data:${file.type};base64,${btoa(binary)}`;
  const decoded = await decodeImage(dataUrl);
  const candidate = normalizeStudioBg3dMaterialImage({ dataUrl, width: decoded.naturalWidth, height: decoded.naturalHeight });
  if (!candidate) throw new Error(`재질 이미지는 가로·세로 ${STUDIO_BG3D_MATERIAL_IMAGE_MAX_DIMENSION}px 이하로 준비해 주세요.`);
  return candidate;
}
async function loadImageTexture(image: StudioBg3dMaterialImage): Promise<THREE.Texture> {
  const decoded = await decodeImage(image.dataUrl);
  if (decoded.naturalWidth !== image.width || decoded.naturalHeight !== image.height) throw new Error("저장된 재질 이미지 크기가 원본과 달라요.");
  const texture = new THREE.Texture(decoded);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
export async function loadStudioBg3dMaterialImages(editing: StudioBg3dMaterialEditing | undefined,
  loader: StudioBg3dMaterialImageLoader = loadImageTexture): Promise<StudioBg3dMaterialImageResources> {
  const textures = new Map<string, THREE.Texture>();
  const dispose = () => { for (const texture of textures.values()) texture.dispose(); textures.clear(); };
  try {
    for (const definition of editing?.definitions ?? []) if (definition.image && !textures.has(definition.image.dataUrl)) {
      textures.set(definition.image.dataUrl, await loader(definition.image));
    }
    return { textures, dispose };
  } catch (cause) { dispose(); throw cause; }
}
