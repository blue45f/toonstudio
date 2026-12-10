import type { PrintBeatKind } from "./print-motion-tokens";
import { PRINT_BEATS, PRINT_MOTION_BUDGET_MS } from "./print-motion-tokens";

export interface PrintBeat {
  readonly kind: PrintBeatKind;
  /** 기본 길이에 곱하는 가중치(1 = 기본). 0 이하는 0.1 로 본다. */
  readonly weight: number;
}

export interface PrintSlot {
  /** 시작(ms). 그림 시작 기준. */
  readonly at: number;
  /** 길이(ms). */
  readonly dur: number;
}

/**
 * 박자 → 시작·길이. 박자는 앞 박자 끝에서 `lead` 만큼 겹쳐 들어온다. 합계가 예산(1,200ms)을 넘으면
 * 모든 시작·길이를 같은 비율로 줄인다 — 순서와 겹침의 모양은 그대로 둔다. 결과는 정수 ms.
 */
export function schedulePrint(beats: readonly PrintBeat[], budget: number = PRINT_MOTION_BUDGET_MS): readonly PrintSlot[] {
  const slots: { at: number; dur: number }[] = [];
  let cursor = 0;
  beats.forEach((beat, index) => {
    const base = PRINT_BEATS[beat.kind];
    const dur = base.dur * Math.max(0.1, beat.weight);
    const at = index === 0 ? 0 : Math.max(0, cursor - base.lead);
    slots.push({ at, dur });
    cursor = Math.max(cursor, at + dur);
  });
  const total = slots.reduce((end, slot) => Math.max(end, slot.at + slot.dur), 0);
  const scale = total > budget && total > 0 ? budget / total : 1;
  return slots.map((slot) => ({ at: Math.round(slot.at * scale), dur: Math.max(1, Math.floor(slot.dur * scale)) }));
}

/** 시간표 한 칸을 CSS 변수로. 부품이 `style` 에 펼친다. */
export function printSlotStyle(slot: PrintSlot | undefined): Readonly<Record<"--at" | "--dur", string>> | undefined {
  if (!slot) return undefined;
  return { "--at": `${slot.at}ms`, "--dur": `${slot.dur}ms` };
}
