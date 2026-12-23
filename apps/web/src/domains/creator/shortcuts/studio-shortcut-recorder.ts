type RecordedKey = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** 브라우저가 먼저 쓰거나 초점을 옮기는 키. 정해도 쓸 수 없다. */
const UNUSABLE = new Set(["Tab", "Mod+W", "Mod+T", "Mod+N"]);

function recordedKey({ code, key }: RecordedKey): string {
  if (code === "BracketLeft") return "[";
  if (code === "BracketRight") return "]";
  if (code === "Space" || key === " ") return "Space";
  if (code === "Tab") return "Tab";
  if (key === "?") return "?";
  if (/^[ -~]$/u.test(key)) return key.toUpperCase();
  // 한글 자모와 맥의 Option 글자는 자판 위치로 읽는다.
  if (/^Key[A-Z]$/u.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/u.test(code)) return code.slice(5);
  return ["Control", "Meta", "Shift", "Alt"].includes(key) ? "" : key;
}

/** 누른 키를 설정에 적는 모양(`Mod+Shift+K`)으로 바꾼다. 조합 키만 눌렀거나 쓸 수 없는 키면 null. */
export function readRecordedChord(event: RecordedKey): string | null {
  const key = recordedKey(event);
  if (!key) return null;
  const chord = [
    (event.metaKey || event.ctrlKey) && "Mod", event.shiftKey && "Shift", event.altKey && "Alt", key,
  ].filter(Boolean).join("+");
  return UNUSABLE.has(chord) ? null : chord;
}
