import { describe, expect, it } from "vitest";

import { normalizeStudioWetPaperEnvironment, type StudioWetPaperEnvironment } from "./studio-wet-paper-environment";

const NEUTRAL_SPELLINGS: readonly unknown[] = [
  { tiltXDeg: 0, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "auto" },
  { gravityStrength: 0.8 },
  { tiltXDeg: 30, gravityStrength: 0 },
  { tiltXDeg: 30, gravityStrength: 0.004 },
  { tiltXDeg: -0.4 },
  { tiltXDeg: Number.NaN, tiltYDeg: Number.POSITIVE_INFINITY, gravityStrength: "0.7", dryingMode: "flood" },
];

const CANONICAL_CASES: readonly (readonly [unknown, StudioWetPaperEnvironment])[] = [
  [{ dryingMode: "dry" }, { tiltXDeg: 0, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "dry" }],
  [{ tiltXDeg: 25.4 }, { tiltXDeg: 25, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "auto" }],
  [{ tiltXDeg: 999, tiltYDeg: -999 }, { tiltXDeg: 60, tiltYDeg: -60, gravityStrength: 0.5, dryingMode: "auto" }],
  [{ tiltXDeg: -0.4, dryingMode: "rewet" }, { tiltXDeg: 0, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "rewet" }],
  [{ tiltXDeg: 30, gravityStrength: 0.333 }, { tiltXDeg: 30, tiltYDeg: 0, gravityStrength: 0.33, dryingMode: "auto" }],
  [{ tiltXDeg: 30, gravityStrength: 7 }, { tiltXDeg: 30, tiltYDeg: 0, gravityStrength: 1, dryingMode: "auto" }],
  [{ tiltXDeg: 30, dryingMode: "dry", gravityStrength: 0 }, { tiltXDeg: 0, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "dry" }],
  [{ tiltYDeg: -12.5, gravityStrength: 0.25, dryingMode: "rewet" }, { tiltXDeg: 0, tiltYDeg: -12, gravityStrength: 0.25, dryingMode: "rewet" }],
];

const KEY_ORDER = ["tiltXDeg", "tiltYDeg", "gravityStrength", "dryingMode"];

function hasNegativeZero(environment: StudioWetPaperEnvironment): boolean {
  return [environment.tiltXDeg, environment.tiltYDeg, environment.gravityStrength].some((value) => Object.is(value, -0));
}

describe("normalizeStudioWetPaperEnvironment", () => {
  it("객체가 아니거나 배열이거나 빈 객체면 키를 두지 않는다", () => {
    const tilted = { tiltXDeg: 30, dryingMode: "dry" };
    const values: readonly unknown[] = [
      undefined, null, 0, 42, "dry", true, Symbol("environment"),
      Object.assign(() => undefined, tilted),
      [], [30, 0, 0.5, "dry"], Object.assign([30, 0], tilted),
      {},
    ];
    for (const value of values) expect(normalizeStudioWetPaperEnvironment(value)).toBeUndefined();
    expect(normalizeStudioWetPaperEnvironment({ ...tilted })).toEqual({ tiltXDeg: 30, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "dry" });
  });

  it.each(NEUTRAL_SPELLINGS)("중립을 뜻하는 모든 값은 키를 두지 않는다: %j", (value) => {
    expect(normalizeStudioWetPaperEnvironment(value)).toBeUndefined();
  });

  it.each(CANONICAL_CASES)("공유 규칙으로 정규화한다: %j", (input, expected) => {
    const result = normalizeStudioWetPaperEnvironment(input);
    expect(result).toEqual(expected);
    expect(result && Object.keys(result)).toEqual(KEY_ORDER);
    expect(result && hasNegativeZero(result)).toBe(false);
  });

  it("음수 반올림으로 생긴 −0을 +0으로 바꾼다", () => {
    const result = normalizeStudioWetPaperEnvironment({ tiltXDeg: -0.4, tiltYDeg: -0, dryingMode: "rewet" });
    expect(result).toBeDefined();
    expect(Object.is(result?.tiltXDeg, 0)).toBe(true);
    expect(Object.is(result?.tiltYDeg, 0)).toBe(true);
    const tilted = normalizeStudioWetPaperEnvironment({ tiltXDeg: -0.2, tiltYDeg: 15, dryingMode: "dry" });
    expect(Object.is(tilted?.tiltXDeg, 0)).toBe(true);
    expect(tilted?.tiltYDeg).toBe(15);
  });

  it("다른 키는 버리고 네 키만 정해진 순서로 남긴다", () => {
    const result = normalizeStudioWetPaperEnvironment({
      dryingMode: "dry",
      lightAzimuthDeg: 10,
      gravityStrength: 0.75,
      wetPulseCount: 3,
      tiltYDeg: -20,
      metallicFoil: "gold",
      tiltXDeg: 15,
    });
    expect(result).toEqual({ tiltXDeg: 15, tiltYDeg: -20, gravityStrength: 0.75, dryingMode: "dry" });
    expect(Object.keys(result ?? {})).toEqual(KEY_ORDER);
  });

  it("상속한 속성은 읽지 않는다", () => {
    const inherited: unknown = Object.create({ tiltXDeg: 30, dryingMode: "dry" });
    expect(normalizeStudioWetPaperEnvironment(inherited)).toBeUndefined();
  });

  it("정규화는 멱등이고 결과는 늘 새 객체다", () => {
    const inputs = [...NEUTRAL_SPELLINGS, ...CANONICAL_CASES.map(([input]) => input), ...CANONICAL_CASES.map(([, expected]) => expected)];
    for (const input of inputs) {
      const once = normalizeStudioWetPaperEnvironment(input);
      const twice = normalizeStudioWetPaperEnvironment(once);
      expect(twice).toEqual(once);
      if (once !== undefined) {
        expect(once).not.toBe(input);
        expect(twice).not.toBe(once);
      }
    }
  });

  it("이미 정규형인 입력에도 같은 객체를 돌려주지 않고, 결과를 얼리지 않는다", () => {
    const canonical: StudioWetPaperEnvironment = { tiltXDeg: 30, tiltYDeg: -15, gravityStrength: 0.5, dryingMode: "dry" };
    const result = normalizeStudioWetPaperEnvironment(canonical);
    expect(result).toEqual(canonical);
    expect(result).not.toBe(canonical);
    expect(result && Object.isFrozen(result)).toBe(false);
  });
});
