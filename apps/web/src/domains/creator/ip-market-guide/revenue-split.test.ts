import { describe, expect, it } from "vitest";

import { splitRevenue } from "./revenue-split";

const people = (...weights: readonly number[]) => weights.map((weight, index) => ({ id: `${index}`, name: `사람 ${index + 1}`, weight }));

describe("함께 만든 사람끼리 수익 나누기", () => {
  it("수수료를 빼고 비중대로 나눈다", () => {
    expect(splitRevenue({ sale: 100_000, feePercent: 10, people: people(55, 25, 20) })).toEqual({
      fee: 10_000,
      pool: 90_000,
      shares: [
        { id: "0", name: "사람 1", percent: 55, amount: 49_500 },
        { id: "1", name: "사람 2", percent: 25, amount: 22_500 },
        { id: "2", name: "사람 3", percent: 20, amount: 18_000 },
      ],
    });
  });

  it("똑같이 나누면 차이가 1원을 넘지 않는다", () => {
    const { shares } = splitRevenue({ sale: 100_000_000, feePercent: 0, people: people(1, 1, 1) })!;
    expect(shares.map(({ amount }) => amount).sort()).toEqual([33_333_333, 33_333_333, 33_333_334]);
    expect(shares.map(({ percent }) => percent).sort()).toEqual([33.33, 33.33, 33.34]);
  });

  it.each([
    [333_333, 10, [55, 25, 20]],
    [1, 0, [1, 1, 1]],
    [999_999_999_999, 3.3, [0.1, 0.2, 99.7]],
    [70_001, 12.5, [1, 2, 3, 4, 5, 6, 7]],
  ])("나눈 금액의 합은 나눌 금액과 같고, 비율의 합은 100%%다: %i원", (sale, feePercent, weights) => {
    const { pool, fee, shares } = splitRevenue({ sale, feePercent, people: people(...weights) })!;
    expect(fee + pool).toBe(sale);
    expect(shares.reduce((sum, { amount }) => sum + amount, 0)).toBe(pool);
    expect(Math.round(shares.reduce((sum, { percent }) => sum + percent * 100, 0))).toBe(10_000);
  });

  it("비중이 0인 사람은 빼고, 나눌 사람이 없으면 계산하지 않는다", () => {
    expect(splitRevenue({ sale: 1_000, feePercent: 0, people: people(1, 0) })!.shares.map(({ id }) => id)).toEqual(["0"]);
    expect(splitRevenue({ sale: 1_000, feePercent: 0, people: people(0, 0) })).toBeNull();
  });
});
