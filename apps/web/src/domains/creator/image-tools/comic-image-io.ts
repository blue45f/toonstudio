import { creativeBlobDataUrl, creativeReferenceBlob, decodeCreativeImage } from "../generative/creative-tools/creative-input";

const LIMIT = 8 * 1024 * 1024;
export function validateComicImageSize(width: number, height: number) {
  if (![width,height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 2048) || width * height > 4_000_000)
    throw Error("한 변 2,048 px, 전체 400만 화소 이내의 이미지를 선택하세요.");
}

export function comicReference(dataUrl: string, id = "original") {
  return { id, name: "comic-image", kind: "image" as const, role: "source" as const, dataUrl };
}

/** 원본 파일의 서명과 크기를 먼저 검사한다. EXIF 회전은 브라우저가 적용한 표시 치수로 확인한다. */
export async function checkedComicImage(dataUrl: string, signal?: AbortSignal) {
  const reference = comicReference(dataUrl);
  const blob = creativeReferenceBlob(reference);
  if (blob.size > LIMIT) throw Error("이미지 용량은 최대 8 MiB입니다.");
  const image = await decodeCreativeImage(reference, signal);
  try {
    validateComicImageSize(image.naturalWidth, image.naturalHeight);
    signal?.throwIfAborted();
    return { dataUrl, width: image.naturalWidth, height: image.naturalHeight };
  } finally { image.removeAttribute("src"); }
}

export async function readComicImage(file: File, signal?: AbortSignal): Promise<string> {
  if (file.size > LIMIT || file.size === 0 || !["image/png","image/jpeg","image/webp"].includes(file.type))
    throw Error("PNG, JPEG, WebP 파일을 8 MiB 이내로 선택하세요.");
  return (await checkedComicImage(await creativeBlobDataUrl(file, signal), signal)).dataUrl;
}

export async function applicationCopy(dataUrl: string, edge: number, quality: number, signal: AbortSignal) {
  if (![768,1024,1536].includes(edge) || ![70,80,90].includes(quality)) throw Error("사본 설정을 확인하세요.");
  const image = await decodeCreativeImage(comicReference(dataUrl), signal);
  try {
    const canvas = document.createElement("canvas");
    const ratio = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("이미지를 변환할 수 없습니다.");
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const copy = await new Promise<Blob>((resolve,reject) =>
      canvas.toBlob(blob => blob?.type === "image/webp" ? resolve(blob) : reject(Error("이 기기는 WebP 저장을 지원하지 않습니다.")), "image/webp",quality/100));
    signal.throwIfAborted();
    return await checkedComicImage(await creativeBlobDataUrl(copy,signal),signal);
  } finally { image.removeAttribute("src"); }
}
