import { describe, expect, it } from "vitest";

import { resolveCharacterInkToolShortcut } from "./character-viewport-input-guide";

describe("3D 펜선 도구 단축키", () => {
  it("B 는 펜, E 는 지우개를 고르고, 보조 키를 누르면 고르지 않는다", () => {
    expect(resolveCharacterInkToolShortcut({ key: "b", code: "KeyB" })).toBe("pen");
    expect(resolveCharacterInkToolShortcut({ key: "E", code: "KeyE" })).toBe("eraser");
    expect(resolveCharacterInkToolShortcut({ key: "e", code: "KeyE", ctrlKey: true })).toBeNull();
    expect(resolveCharacterInkToolShortcut({ key: "b", code: "KeyB", metaKey: true })).toBeNull();
    expect(resolveCharacterInkToolShortcut({ key: "b", code: "KeyB", altKey: true })).toBeNull();
    expect(resolveCharacterInkToolShortcut({ key: "z", code: "KeyZ" })).toBeNull();
  });

  it("라틴 글자가 아닌 글자를 내는 배열(한글 두벌식 ㅠ · ㄷ, 러시아어 и · у)에서도 같은 자리의 키로 고른다", () => {
    expect(resolveCharacterInkToolShortcut({ key: "ㅠ", code: "KeyB" })).toBe("pen");
    expect(resolveCharacterInkToolShortcut({ key: "ㄷ", code: "KeyE" })).toBe("eraser");
    expect(resolveCharacterInkToolShortcut({ key: "и", code: "KeyB" })).toBe("pen");
    expect(resolveCharacterInkToolShortcut({ key: "у", code: "KeyE" })).toBe("eraser");
    expect(resolveCharacterInkToolShortcut({ key: "ㅠ", code: "KeyB", ctrlKey: true })).toBeNull();
  });

  it("라틴 글자를 내는 배열은 글자를 따르고, 이름 있는 키는 자리로 고르지 않는다", () => {
    // 드보락 배열에서 KeyB 자리는 x, KeyD 자리는 e 를 낸다.
    expect(resolveCharacterInkToolShortcut({ key: "x", code: "KeyB" })).toBeNull();
    expect(resolveCharacterInkToolShortcut({ key: "e", code: "KeyD" })).toBe("eraser");
    expect(resolveCharacterInkToolShortcut({ key: "Process", code: "KeyB" })).toBeNull();
    expect(resolveCharacterInkToolShortcut({ key: "Unidentified", code: "KeyE" })).toBeNull();
  });
});
