/**
 * 도표 판의 배치 계산(DOM 없이) — 축 범위, 글자 폭 어림, 칸 밖 이름표 줄 쌓기, 이름표 줄바꿈.
 * 그리는 부품(InkBarMultiples·SpectrumSplitBar)과 시험이 같은 값을 쓴다.
 */

/** 판 너비 경계: 이보다 좁으면 이름표를 막대 위로 올리고 줄을 바꾼다. */
export const CHART_NARROW_PX = 520;

export interface NiceAxis {
  /** 축 끝(0부터 선형). */
  readonly max: number;
  readonly step: number;
  readonly ticks: readonly number[];
}

const NICE_STEPS = [1, 2, 2.5, 5, 10] as const;

/** 0부터 시작하는 선형 축. 가장 큰 값을 덮는 가장 작은 "고른 수" 끝을 찾는다(값이 없거나 0이면 끝 1). */
export function niceAxis(maxValue: number, tickCount = 4): NiceAxis {
  const top = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 0;
  if (top === 0) return { max: 1, step: 1, ticks: [0, 1] };
  const rough = top / Math.max(1, tickCount);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const unit = NICE_STEPS.find((candidate) => candidate * magnitude >= rough) ?? 10;
  const step = unit * magnitude;
  const max = Math.ceil(top / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= max + step / 2; value += step) ticks.push(Number(value.toPrecision(12)));
  return { max, step, ticks };
}

/** 한 글자 폭 어림(em): 한글·한자 1, 숫자(고정폭) 0.62, 그 밖 라틴 0.56, 공백 0.3. */
export function estimateTextWidth(text: string, fontPx: number): number {
  let em = 0;
  for (const char of text) {
    if (/[ᄀ-ᇿ㄰-㆏가-힯一-鿿]/u.test(char)) em += 1;
    else if (/\d/u.test(char)) em += 0.62;
    else if (char === " ") em += 0.3;
    else em += 0.56;
  }
  return em * fontPx;
}

export interface LabelSlot {
  /** 이름표가 서고 싶은 왼쪽 끝(구간 시작 등). */
  readonly start: number;
  readonly width: number;
}

export interface PlacedLabel {
  readonly x: number;
  /** 0 = 첫 줄. 겹치면 다음 줄로 내려 쌓는다. */
  readonly row: number;
}

/**
 * 칸 밖 이름표를 겹치지 않게 놓는다. 고른 항목(keep)을 먼저 자기 자리 첫 줄에 두고,
 * 나머지는 순서대로 자기 자리에서 가장 위의 빈 줄을 찾는다. 판 끝을 넘으면 안쪽으로 당긴다.
 */
export function layoutBarLabels(slots: readonly LabelSlot[], extent: number, gap = 8, keep?: number): PlacedLabel[] {
  const placed: (PlacedLabel | undefined)[] = slots.map(() => undefined);
  const rows: { from: number; to: number }[][] = [];
  const order = slots.map((_, index) => index);
  if (keep !== undefined && keep >= 0 && keep < slots.length) {
    order.splice(order.indexOf(keep), 1);
    order.unshift(keep);
  }
  for (const index of order) {
    const slot = slots[index];
    const x = Math.max(0, Math.min(slot.start, extent - slot.width));
    const span = { from: x, to: x + slot.width };
    let row = 0;
    while (rows[row]?.some((taken) => span.from < taken.to + gap && taken.from < span.to + gap)) row += 1;
    (rows[row] ??= []).push(span);
    placed[index] = { x, row };
  }
  return placed.map((value) => value ?? { x: 0, row: 0 });
}

/**
 * 이름표 줄바꿈: 낱말(띄어쓰기) 단위로 maxWidth 안에 담는다. 한국어는 어절을 쪼개지 않는다(keep-all).
 * 한 낱말이 혼자 넘치면 그 낱말만 한 줄에 둔다.
 */
export function wrapLabel(text: string, maxWidth: number, fontPx: number): string[] {
  const words = text.trim().split(/\s+/u).filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && estimateTextWidth(`${last} ${word}`, fontPx) <= maxWidth) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}
