import { describe, expect, it } from "vitest";

import type { PrintBeat } from "./print-motion-schedule";
import { printSlotStyle, schedulePrint } from "./print-motion-schedule";
import { PRINT_BEATS, PRINT_MOTION_BUDGET_MS } from "./print-motion-tokens";

const end = (slots: readonly { at: number; dur: number }[]) => Math.max(...slots.map((slot) => slot.at + slot.dur));

describe("schedulePrint — 박자 → 시간표", () => {
  it("진입 그림 기준 박자는 예산 안에서 그대로 겹쳐 들어온다", () => {
    const beats: PrintBeat[] = ["pencil", "ink", "plate", "pop", "sfx"].map((kind) => ({ kind, weight: 1 }) as PrintBeat);
    const slots = schedulePrint(beats);
    expect(slots[0]).toEqual({ at: 0, dur: PRINT_BEATS.pencil.dur });
    expect(slots[1]!.at).toBe(PRINT_BEATS.pencil.dur - PRINT_BEATS.ink.lead);
    for (let i = 1; i < slots.length; i += 1) expect(slots[i]!.at).toBeGreaterThanOrEqual(slots[i - 1]!.at);
    expect(end(slots)).toBeLessThanOrEqual(PRINT_MOTION_BUDGET_MS);
  });

  it("합계가 1,200ms 를 넘으면 같은 비율로 줄인다 — 순서는 그대로, 끝은 예산 안", () => {
    const beats: PrintBeat[] = Array.from({ length: 9 }, (_, i) => ({ kind: i % 2 ? "ink" : "set", weight: 1.6 }) as PrintBeat);
    const slots = schedulePrint(beats);
    expect(end(slots)).toBeLessThanOrEqual(PRINT_MOTION_BUDGET_MS);
    expect(end(slots)).toBeGreaterThan(PRINT_MOTION_BUDGET_MS - 20);
    for (let i = 1; i < slots.length; i += 1) expect(slots[i]!.at).toBeGreaterThanOrEqual(slots[i - 1]!.at);
    for (const slot of slots) expect(Number.isInteger(slot.at) && Number.isInteger(slot.dur)).toBe(true);
  });

  it("예산을 따로 주면 그 예산을 지킨다(404 그림 700ms)", () => {
    const beats: PrintBeat[] = ["ink", "plate", "pop", "sfx", "set"].map((kind) => ({ kind, weight: 1 }) as PrintBeat);
    expect(end(schedulePrint(beats, 700))).toBeLessThanOrEqual(700);
  });

  it("가중치 0 이하는 0.1 로 보고, 시간표 한 칸은 CSS 변수로 펼친다", () => {
    const [slot] = schedulePrint([{ kind: "pop", weight: 0 }]);
    expect(slot!.dur).toBe(Math.floor(PRINT_BEATS.pop.dur * 0.1));
    expect(printSlotStyle({ at: 120, dur: 200 })).toEqual({ "--at": "120ms", "--dur": "200ms" });
    expect(printSlotStyle(undefined)).toBeUndefined();
  });
});
