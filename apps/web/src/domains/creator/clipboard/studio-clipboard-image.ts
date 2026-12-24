const OS_CLIPBOARD_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

export type OsClipboardImageResult =
  | { readonly ok: true; readonly file: File }
  | { readonly ok: false; readonly reason: "unsupported" | "denied" | "empty" };

/**
 * 붙여넣기 이벤트에 파일이 없을 때 운영체제 클립보드의 이미지를 읽는다.
 * 터치 기기에는 Ctrl+V가 없어도 이 경로로 캔버스에 붙일 수 있다.
 */
export async function readOsClipboardImageFile(
  clipboard: Pick<Clipboard, "read"> | undefined = typeof navigator === "undefined" ? undefined : navigator.clipboard,
): Promise<OsClipboardImageResult> {
  if (!clipboard || typeof clipboard.read !== "function") return { ok: false, reason: "unsupported" };
  let items: ClipboardItems;
  try {
    items = await clipboard.read();
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    return { ok: false, reason: name === "NotFoundError" || name === "DataError" ? "empty" : "denied" };
  }
  const file = await osClipboardImageFileFromItems(items);
  return file ? { ok: true, file } : { ok: false, reason: "empty" };
}

/** 이미 읽은 클립보드에서 첫 그림을 꺼낸다. 다시 읽으면 권한을 또 묻는 브라우저가 있다. */
export async function osClipboardImageFileFromItems(items: ClipboardItems): Promise<File | null> {
  for (const item of items) {
    const type = OS_CLIPBOARD_IMAGE_TYPES.find((candidate) => item.types.includes(candidate));
    if (!type) continue;
    try {
      const blob = await item.getType(type);
      if (blob.size <= 0) continue;
      const extension = type.slice("image/".length);
      return new File([blob], `clipboard.${extension}`, { type });
    } catch {
      // 다음 항목을 본다.
    }
  }
  return null;
}
