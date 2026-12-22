/** 숫자 칸에 적은 글을 읽는다. 비었거나 범위를 벗어나면 null이다. */
export function readAmount(text: string, max: number): number | null {
  const value = Number(text);
  return text.trim() && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}
