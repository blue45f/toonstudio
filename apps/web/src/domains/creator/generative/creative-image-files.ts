import { dataUrlToBlob } from "../ai/studio-ai-client";
import { inspectCreativeImagePixels } from "./creative-image-engine";

export interface CreativeImageInput {
  readonly dataUrl: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly resultId?: string;
}

/** 원본을 축소하거나 다시 인코딩하지 않고 검증한 파일만 받는다. */
export async function readCreativeImageFile(file: File): Promise<CreativeImageInput> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)
    || file.size < 12 || file.size > 12 * 1024 * 1024) {
    throw new Error("12MiB 이하의 PNG·JPEG·WebP 이미지를 선택해 주세요.");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result) : reject(new Error("이미지 파일을 읽지 못했어요."));
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했어요."));
    reader.onabort = () => reject(new Error("이미지 읽기를 취소했어요."));
    reader.readAsDataURL(file);
  });
  const dimensions = await inspectCreativeImagePixels(dataUrl, new AbortController().signal);
  return { dataUrl, name: file.name.slice(0, 160), ...dimensions };
}

export function downloadCreativeImage(dataUrl: string, name: string): void {
  const blob = dataUrlToBlob(dataUrl);
  if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type)) throw new Error("내려받을 이미지 형식을 확인할 수 없어요.");
  const extension = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name.replace(/[^a-zA-Z0-9가-힣_-]/gu, "-").slice(0, 100) + "." + extension;
  document.body.append(anchor); anchor.click(); anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
