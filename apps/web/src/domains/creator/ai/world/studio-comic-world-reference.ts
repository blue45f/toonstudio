import { COMIC_WORLD_REFERENCE_MAX_CHARS } from "@toonstudio/contracts/studio-comic-world";
import { isPortableCanonReference } from "@toonstudio/contracts/studio-character-canon";

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("장소 참조 읽기를 취소했어요.", "AbortError");
}

/** 링크도 실제 파일을 읽고 고정한다. 주소만 같고 그림이 바뀐 경우를 놓치지 않는다. */
export async function readStudioComicWorldReference(source: string, signal?: AbortSignal): Promise<string> {
  assertNotAborted(signal);
  if (!isPortableCanonReference(source) || source.length > COMIC_WORLD_REFERENCE_MAX_CHARS) {
    throw new Error("장소 참조는 2 MiB 이내의 PNG·JPEG·WebP·GIF 이미지여야 해요.");
  }
  if (source.startsWith("data:")) return source;
  const response = await fetch(source, { signal, credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("장소 참조 이미지를 읽지 못했어요. 주소와 접근 권한을 확인해 주세요.");
  const blob = await response.blob();
  assertNotAborted(signal);
  if (!/^image\/(?:png|jpeg|webp|gif)$/u.test(blob.type) || blob.size > COMIC_WORLD_REFERENCE_MAX_CHARS * 0.75) {
    throw new Error("장소 참조의 형식이나 용량을 확인해 주세요. 이미지를 생략하고 생성하지 않았어요.");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    const cleanup = () => signal?.removeEventListener("abort", abort);
    reader.onload = () => { cleanup(); if (typeof reader.result === "string") resolve(reader.result); else reject(new Error("장소 참조를 변환하지 못했어요.")); };
    reader.onerror = () => { cleanup(); reject(new Error("장소 참조를 읽지 못했어요.")); };
    reader.onabort = () => { cleanup(); reject(new DOMException("장소 참조 읽기를 취소했어요.", "AbortError")); };
    signal?.addEventListener("abort", abort, { once: true });
    reader.readAsDataURL(blob);
  });
  assertNotAborted(signal);
  if (dataUrl.length > COMIC_WORLD_REFERENCE_MAX_CHARS) throw new Error("장소 참조가 2 MiB를 넘어요. 더 작은 이미지를 선택해 주세요.");
  return dataUrl;
}

export async function studioComicWorldReferenceDigest(dataUrl: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("이 환경에서는 장소 참조의 무결성을 확인할 수 없어요.");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(dataUrl));
  return "sha256:" + [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
}
