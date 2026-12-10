/**
 * oklch 문자열 → 종이 위 대비. 계약 시험(토큰 파일을 읽어)과 /design 견본(계산된 CSS 변수를 읽어)이 같은 셈을 쓴다.
 * 값을 표로 적어 두지 않고 언제나 토큰에서 다시 센다.
 */

export interface Oklch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

/** "oklch(0.645 0.195 36)" → 값. 못 읽으면 null. */
export function parseOklch(value: string): Oklch | null {
  const match = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i.exec(value.trim());
  if (!match) return null;
  const l = Number(match[1]) / (match[2] === "%" ? 100 : 1);
  return { l, c: Number(match[3]), h: Number(match[4]) };
}

/** 상대 휘도(WCAG, 선형 sRGB, 색역 밖은 잘라 냄). */
export function oklchLuminance({ l, c, h }: Oklch): number {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l1 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m1 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s1 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const r = clamp(4.0767416621 * l1 - 3.3077115913 * m1 + 0.2309699292 * s1);
  const g = clamp(-1.2684380046 * l1 + 2.6097574011 * m1 - 0.3413193965 * s1);
  const bl = clamp(-0.0041960863 * l1 - 0.7034186147 * m1 + 1.707614701 * s1);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

/** 두 색의 대비(1~21). 둘 중 하나라도 못 읽으면 null. */
export function oklchContrast(first: string, second: string): number | null {
  const x = parseOklch(first);
  const y = parseOklch(second);
  if (!x || !y) return null;
  const [hi, lo] = [oklchLuminance(x), oklchLuminance(y)].sort((p, q) => q - p);
  return (hi! + 0.05) / (lo! + 0.05);
}
