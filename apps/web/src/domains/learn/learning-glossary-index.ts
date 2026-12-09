const INITIALS = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"] as const;
const SIMPLE: Readonly<Record<string, string>> = { "ㄲ": "ㄱ", "ㄸ": "ㄷ", "ㅃ": "ㅂ", "ㅆ": "ㅅ", "ㅉ": "ㅈ" };

export const GLOSSARY_INITIALS = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ", "ABC", "#"] as const;

export function glossaryInitial(name: string): string {
  const first = name.normalize("NFKC").trim().charAt(0);
  const code = first.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const initial = INITIALS[Math.floor((code - 0xac00) / 588)] ?? "#";
    return SIMPLE[initial] ?? initial;
  }
  if (/^[a-z]$/iu.test(first)) return "ABC";
  return "#";
}
