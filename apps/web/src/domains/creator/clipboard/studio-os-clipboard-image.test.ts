import { describe, expect, it } from "vitest";

import { readOsClipboardImageFile } from "./studio-os-clipboard-image";

function clipboardWith(items: ClipboardItem[]): Pick<Clipboard, "read"> {
  return { read: async () => items };
}

describe("readOsClipboardImageFile", () => {
  it("운영체제 클립보드의 PNG를 캔버스에 붙일 파일로 돌려준다", async () => {
    const blob = new Blob([Uint8Array.from([1, 2, 3])], { type: "image/png" });
    const item: ClipboardItem = {
      presentationStyle: "unspecified",
      types: ["image/png"],
      getType: async () => blob,
    };
    const result = await readOsClipboardImageFile(clipboardWith([item]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.file.type).toBe("image/png");
    expect(result.file.size).toBe(3);
  });

  it("이미지가 없거나 클립보드를 막을 때는 이유를 돌려준다", async () => {
    expect(await readOsClipboardImageFile(undefined)).toEqual({ ok: false, reason: "unsupported" });
    expect(await readOsClipboardImageFile(clipboardWith([]))).toEqual({ ok: false, reason: "empty" });
    const denied: Pick<Clipboard, "read"> = {
      read: async () => {
        throw new DOMException("no", "NotAllowedError");
      },
    };
    expect(await readOsClipboardImageFile(denied)).toEqual({ ok: false, reason: "denied" });
  });
});
