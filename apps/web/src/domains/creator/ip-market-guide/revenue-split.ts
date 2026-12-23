/** 함께 만든 사람끼리 판매 금액을 나눠 본다. 셈만 하고 돈을 주고받지는 않는다. */

export interface SplitPerson {
  readonly id: string;
  readonly name: string;
  readonly weight: number;
}

export interface RevenueShare {
  readonly id: string;
  readonly name: string;
  readonly percent: number;
  readonly amount: number;
}

export interface RevenueSplit {
  readonly fee: number;
  readonly pool: number;
  readonly shares: readonly RevenueShare[];
}

/** 누적한 몫을 반올림해 나눈다. 정확한 몫과의 차이는 1보다 작고, 합계는 언제나 `total`이다. */
function divideWhole(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  let seen = 0;
  let given = 0;
  return weights.map((weight, index) => {
    seen += weight;
    const upTo = index === weights.length - 1 ? total : Math.round((total * seen) / sum);
    const part = upTo - given;
    given = upTo;
    return part;
  });
}

/** 수수료를 뺀 금액을 비중대로 나눈다. 비중이 있는 사람이 없으면 null이다. */
export function splitRevenue({ sale, feePercent, people }: {
  readonly sale: number;
  readonly feePercent: number;
  readonly people: readonly SplitPerson[];
}): RevenueSplit | null {
  const sharing = people.filter(({ weight }) => weight > 0);
  if (sharing.length === 0) return null;
  const total = Math.round(sale);
  const fee = Math.round((total * feePercent) / 100);
  const weights = sharing.map(({ weight }) => weight);
  const amounts = divideWhole(total - fee, weights);
  // 비율은 소수 둘째 자리까지 보여 준다.
  const percents = divideWhole(10_000, weights);
  return {
    fee,
    pool: total - fee,
    shares: sharing.map(({ id, name }, index) => ({ id, name, percent: percents[index]! / 100, amount: amounts[index]! })),
  };
}
