import { describe, expect, it } from "vitest";

import { readRecordedChord } from "./studio-shortcut-recorder";

const press = (init: Partial<KeyboardEvent>) => readRecordedChord({
  key: "", code: "", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init,
});

describe("눌러서 정하는 단축키", () => {
  it("누른 조합을 설정에 적는 모양으로 바꾼다", () => {
    expect(press({ key: "w", code: "KeyW", altKey: true })).toBe("Alt+W");
    expect(press({ key: "K", code: "KeyK", ctrlKey: true, shiftKey: true })).toBe("Mod+Shift+K");
    expect(press({ key: "k", code: "KeyK", metaKey: true })).toBe("Mod+K");
    expect(press({ key: "{", code: "BracketLeft", shiftKey: true })).toBe("Shift+[");
    expect(press({ key: " ", code: "Space" })).toBe("Space");
    expect(press({ key: "F2", code: "F2" })).toBe("F2");
  });

  it("맥에서 Option이 바꾼 글자와 한글 자모 대신 실제로 누른 자판을 적는다", () => {
    expect(press({ key: "∑", code: "KeyW", altKey: true })).toBe("Alt+W");
    expect(press({ key: "ㅈ", code: "KeyW" })).toBe("W");
  });

  it("조합 키만 누르거나 브라우저가 먼저 쓰는 키는 정하지 않는다", () => {
    expect(press({ key: "Alt", code: "AltLeft", altKey: true })).toBeNull();
    expect(press({ key: "Tab", code: "Tab" })).toBeNull();
    for (const key of ["w", "t", "n"]) {
      expect(press({ key, code: `Key${key.toUpperCase()}`, ctrlKey: true }), key).toBeNull();
    }
  });
});
