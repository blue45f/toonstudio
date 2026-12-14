/** 공개 비용은 예상에만 사용한다. 계정 로그인·잔액·결제 제한을 검증하는 모듈이 아니다.
 * 확인: 2026-12-14
 * https://support.google.com/flow/answer/16526234
 * https://support.google.com/flow/answer/16352836
 */
export const FLOW_CREDIT_SOURCE_URL = "https://support.google.com/flow/answer/16526234?hl=ko";
export const FLOW_IMAGE_SOURCE_URL = "https://support.google.com/flow/answer/16729550?hl=ko";
export const FLOW_COSTS_CHECKED_ON = "2026-12-14";
export const FLOW_MAX_ENTERED_BALANCE = 1_000_000;

export const FLOW_SUBSCRIPTION_PLANS = [
  { id: "unknown", label: "확인 전", labelEn: "Not checked", monthlyVideoCredits: null },
  { id: "free", label: "무료", labelEn: "Free", monthlyVideoCredits: 0 },
  { id: "plus", label: "Google AI Plus", labelEn: "Google AI Plus", monthlyVideoCredits: 200 },
  { id: "pro", label: "Google AI Pro", labelEn: "Google AI Pro", monthlyVideoCredits: 1000 },
  { id: "ultra-5x", label: "Google AI Ultra 5x", labelEn: "Google AI Ultra 5x", monthlyVideoCredits: 10000 },
  { id: "ultra-20x", label: "Google AI Ultra 20x", labelEn: "Google AI Ultra 20x", monthlyVideoCredits: 25000 },
] as const;
export type FlowSubscriptionPlan = (typeof FLOW_SUBSCRIPTION_PLANS)[number]["id"];
export const FLOW_VIDEO_PRESETS = [
  { id: "omni-flash-360p", label: "Omni Flash 1.2 · 360p", colorToken: "var(--color-good)" },
  { id: "omni-flash-720p", label: "Omni Flash 1.2 · 720p", colorToken: "var(--color-accent)" },
  { id: "veo-lite", label: "Veo 3.1 Lite · 720p", colorToken: "var(--color-cool)" },
] as const;
export type FlowVideoPreset = (typeof FLOW_VIDEO_PRESETS)[number]["id"];

export interface FlowAccountBudget {
  readonly plan: FlowSubscriptionPlan;
  readonly videoCredits: number | null;
  readonly imageGenerations: number | null;
  readonly musicCredits: number | null;
}
export const EMPTY_FLOW_ACCOUNT_BUDGET: FlowAccountBudget = {
  plan: "unknown", videoCredits: null, imageGenerations: null, musicCredits: null,
};
export function isFlowSubscriptionPlan(value: string): value is FlowSubscriptionPlan {
  return FLOW_SUBSCRIPTION_PLANS.some((plan) => plan.id === value);
}
export function isFlowVideoPreset(value: string): value is FlowVideoPreset {
  return FLOW_VIDEO_PRESETS.some((preset) => preset.id === value);
}
/** 0은 확인한 소진 상태이며 빈 값·음수·소수·비정상 값과 구분한다. */
export function normalizeFlowBalance(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= FLOW_MAX_ENTERED_BALANCE ? value : null;
}
export function parseFlowBalanceInput(value: string): number | null {
  return /^\d+$/u.test(value.trim()) ? normalizeFlowBalance(Number(value)) : null;
}
export interface FlowVideoEstimate {
  readonly credits: number;
  readonly generationSeconds: number;
  readonly outputCount: 1;
  readonly priority: "standard";
}

/** 참고 이미지를 사용하는 생성 1개 기준. 긴 콘티를 임의로 잘라 비용을 만들어 내지 않는다. */
export function estimateFlowVideoCredits(
  model: FlowVideoPreset, durationSeconds: number, plan: FlowSubscriptionPlan = "unknown",
  aspectRatio: string = "16:9",
): FlowVideoEstimate | null {
  if (!isFlowVideoPreset(model) || !isFlowSubscriptionPlan(plan) || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || !["16:9", "9:16"].includes(aspectRatio)) return null;
  if (model === "veo-lite") {
    if (durationSeconds > 8 || plan === "unknown") return null;
    return { credits: plan.startsWith("ultra-") ? 5 : 10, generationSeconds: 8, outputCount: 1, priority: "standard" };
  }
  const subscribed = plan !== "free" && plan !== "unknown";
  const generationSeconds = Math.max(3, Math.ceil(durationSeconds));
  if (generationSeconds > (subscribed ? 15 : 10)) return null;
  const rate = model === "omni-flash-360p" ? 1 : 3;
  return {
    credits: Math.min(generationSeconds, 10) * rate + Math.max(0, generationSeconds - 10) * rate * 2,
    generationSeconds, outputCount: 1, priority: "standard",
  };
}

export const FLOW_BUDGET_PRESETS = [
  { id: "balanced", labelKo: "고르게 만들기", labelEn: "Balanced", weights: [40, 40, 20] },
  { id: "trailer", labelKo: "예고편 집중", labelEn: "Trailer", weights: [15, 70, 15] },
  { id: "motion", labelKo: "컷 모션 집중", labelEn: "Panel motion", weights: [25, 15, 60] },
] as const;
export type FlowBudgetPresetId = (typeof FLOW_BUDGET_PRESETS)[number]["id"];
export interface FlowBudgetAllocation {
  readonly id: FlowVideoPreset;
  readonly label: string;
  readonly colorToken: string;
  readonly unitCredits: number | null;
  readonly units: number | null;
  readonly allocatedCredits: number | null;
  readonly sharePct: number;
}
export interface FlowBudgetPlan {
  readonly account: FlowAccountBudget;
  readonly accountVerified: false;
  readonly balanceSource: "user-entered" | "unconfirmed";
  readonly executionMode: "plan-only";
  readonly spendScope: "free-or-included";
  readonly presetId: FlowBudgetPresetId;
  readonly availableVideoCredits: number | null;
  readonly allocatedVideoCredits: number | null;
  readonly remainingVideoCredits: number | null;
  readonly items: readonly FlowBudgetAllocation[];
  readonly images: { readonly videoCreditCost: 0; readonly remainingGenerations: number | null };
  readonly music: { readonly remainingCredits: number | null; readonly creditsPerTrack: null };
}

function canSpendRemainder(amount: number, costs: readonly number[]): boolean {
  const reachable = new Uint8Array(amount + 1);
  reachable[0] = 1;
  for (let value = 1; value <= amount; value += 1) {
    reachable[value] = costs.some((cost) => cost <= value && reachable[value - cost] === 1) ? 1 : 0;
  }
  return reachable[amount] === 1;
}

/** 제공량은 현재 잔액으로 쓰지 않는다. 이미지·음악 지갑은 영상 배분 합계에 포함하지 않는다. */
export function planFlowBudget(input: Partial<FlowAccountBudget> = {}, presetId: FlowBudgetPresetId = "balanced"): FlowBudgetPlan {
  const account: FlowAccountBudget = {
    plan: input.plan && isFlowSubscriptionPlan(input.plan) ? input.plan : "unknown",
    videoCredits: normalizeFlowBalance(input.videoCredits),
    imageGenerations: normalizeFlowBalance(input.imageGenerations),
    musicCredits: normalizeFlowBalance(input.musicCredits),
  };
  const preset = FLOW_BUDGET_PRESETS.find((entry) => entry.id === presetId) ?? FLOW_BUDGET_PRESETS[0];
  const canAllocate = account.plan !== "unknown" && account.videoCredits !== null;
  const total = account.videoCredits;
  const items: FlowBudgetAllocation[] = FLOW_VIDEO_PRESETS.map((model, index) => {
    const unitCredits = estimateFlowVideoCredits(model.id, 8, account.plan)?.credits ?? null;
    const weight = preset.weights[index] ?? 0;
    const units = canAllocate && total !== null && unitCredits !== null ? Math.floor(total * weight / 100 / unitCredits) : null;
    return { ...model, unitCredits, units, allocatedCredits: units !== null && unitCredits !== null ? units * unitCredits : null, sharePct: 0 };
  });
  let remaining = canAllocate && total !== null ? total - items.reduce((sum, item) => sum + (item.allocatedCredits ?? 0), 0) : null;
  if (remaining !== null && total !== null) {
    const costs = items.flatMap((item) => item.unitCredits === null ? [] : [item.unitCredits]);
    // 첫 비율 배분 뒤 남는 양은 단가 합보다 작으므로 이 탐색은 잔액 크기와 무관하게 제한된다.
    while (costs.some((cost) => cost <= (remaining ?? 0))) {
      const amount = remaining;
      const fitting = items.flatMap((item, index) =>
        item.unitCredits !== null && item.unitCredits <= amount ? [{ item, index, cost: item.unitCredits }] : []);
      const exact = fitting.filter(({ cost }) => canSpendRemainder(amount - cost, costs));
      const choices = exact.length ? exact : fitting;
      choices.sort((left, right) =>
        (total * (preset.weights[right.index] ?? 0) / 100 - (right.item.allocatedCredits ?? 0)) / right.cost -
        (total * (preset.weights[left.index] ?? 0) / 100 - (left.item.allocatedCredits ?? 0)) / left.cost);
      const chosen = choices[0];
      if (!chosen) break;
      items[chosen.index] = {
        ...chosen.item, units: (chosen.item.units ?? 0) + 1,
        allocatedCredits: (chosen.item.allocatedCredits ?? 0) + chosen.cost,
      };
      remaining -= chosen.cost;
    }
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (item) items[index] = { ...item, sharePct: total > 0 ? (item.allocatedCredits ?? 0) / total * 100 : 0 };
    }
  }
  return {
    account, accountVerified: false, balanceSource: total === null ? "unconfirmed" : "user-entered",
    executionMode: "plan-only", spendScope: "free-or-included", presetId: preset.id,
    availableVideoCredits: total, allocatedVideoCredits: remaining === null || total === null ? null : total - remaining,
    remainingVideoCredits: remaining, items,
    images: { videoCreditCost: 0, remainingGenerations: account.imageGenerations },
    music: { remainingCredits: account.musicCredits, creditsPerTrack: null },
  };
}
