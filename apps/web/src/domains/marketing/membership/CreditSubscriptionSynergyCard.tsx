import { ArrowRight, Check, Minus, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { MEMBERSHIP_ECONOMY_POLICY } from "@toonstudio/contracts/membership-wallet";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  MONTHLY_WORKLOAD_PRESETS,
  TRANSPARENT_CREDIT_ACTION_COSTS,
  WALLET_DEDUCTION_AND_EXPIRY_RULES,
  calculateMonthlyCreditSynergy,
  type MonthlyWorkloadInput,
} from "./credit-subscription-synergy";

export interface CreditSubscriptionSynergyCardProps {
  readonly className?: string;
}

type Localize = (ko: string, en: string) => string;

const COUNT_FORMATTER = new Intl.NumberFormat("ko-KR");
const MAX_WORKLOAD_COUNT = 2_000;

function formatCount(value: number): string {
  return COUNT_FORMATTER.format(value);
}

const STEP_BUTTON_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-45 motion-reduce:transition-none";

const OUTLINE_LINK_CLASS =
  "inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 font-semibold text-fg transition-colors hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

/**
 * 한 줄 증감 조절. 묶음(`role="group"`)이 항목 이름을 갖고, 값 칸은 바뀔 때마다
 * 새 값과 한 달 합계를 읽어 준다(`aria-live="polite"`).
 * 끝값에서는 `disabled` 대신 `aria-disabled`로 막는다 — `disabled`는 누르던 단추의
 * 키보드 초점을 문서 밖(BODY)으로 떨어뜨린다.
 */
function StepperRow({
  id,
  labelKo,
  labelEn,
  unitCostCredits,
  value,
  step,
  onChange,
  bi,
}: {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly unitCostCredits: number;
  readonly value: number;
  readonly step: number;
  readonly onChange: (next: number) => void;
  readonly bi: Localize;
}) {
  const labelId = `synergy-stepper-${id}-label`;
  const monthly = formatCount(value * unitCostCredits);
  const atMin = value <= 0;
  const atMax = value >= MAX_WORKLOAD_COUNT;
  return (
    <li role="group" aria-labelledby={labelId} className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p id={labelId} className="text-sm font-bold text-fg">{bi(labelKo, labelEn)}</p>
        <p className="mt-0.5 text-xs text-fg-3 tabular-nums">
          {bi(`한 번에 ${formatCount(unitCostCredits)} 크레딧`, `${formatCount(unitCostCredits)} credits each`)}
          <span aria-hidden="true" className="hidden sm:inline">{" · "}</span>
          <strong data-testid={`synergy-stepper-${id}-monthly`} className="block whitespace-nowrap font-bold text-fg sm:inline">
            {bi(`한 달 ${monthly} 크레딧`, `${monthly} credits a month`)}
          </strong>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          data-testid={`synergy-stepper-${id}-minus`}
          aria-label={bi(`${labelKo} ${step}회 줄이기`, `Decrease ${labelEn} by ${step}`)}
          aria-disabled={atMin ? true : undefined}
          onClick={() => {
            if (!atMin) onChange(Math.max(0, value - step));
          }}
          className={STEP_BUTTON_CLASS}
        >
          <Minus size={14} aria-hidden="true" />
        </button>
        <span
          data-testid={`synergy-stepper-${id}-value`}
          aria-live="polite"
          aria-atomic="true"
          className="min-w-[3.25rem] text-center text-sm font-extrabold text-fg tabular-nums"
        >
          {formatCount(value)}
          <span className="sr-only">
            {bi(`회, 한 달 ${monthly} 크레딧`, ` runs, ${monthly} credits a month`)}
          </span>
        </span>
        <button
          type="button"
          data-testid={`synergy-stepper-${id}-plus`}
          aria-label={bi(`${labelKo} ${step}회 늘리기`, `Increase ${labelEn} by ${step}`)}
          aria-disabled={atMax ? true : undefined}
          onClick={() => {
            if (!atMax) onChange(Math.min(MAX_WORKLOAD_COUNT, value + step));
          }}
          className={STEP_BUTTON_CLASS}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

/**
 * 한 달 작업량을 크레딧으로 세고, 각 등급의 한 달 크레딧 안에 드는지 보여 준다.
 * 등급에는 아직 가격이 없으므로 원화는 계산하지 않는다(MONETIZATION.md).
 * 카드 안에 카드를 두지 않고, 묶음은 구분선으로만 나눈다.
 *
 * 참고: /pricing 페이지의 4-article 카드 계약(screen.getAllByRole("article") === 4)을
 * 보존하기 위해 내부에 <article> 태그를 두지 않는다.
 */
export function CreditSubscriptionSynergyCard({
  className,
}: CreditSubscriptionSynergyCardProps) {
  const bi = useBilingual("CreditSubscriptionSynergyCard");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("serial");
  const [workload, setWorkload] = useState<MonthlyWorkloadInput>(
    MONTHLY_WORKLOAD_PRESETS[1]!.input,
  );

  const summary = useMemo(
    () => calculateMonthlyCreditSynergy(workload),
    [workload],
  );
  const recommendedPlan = summary.plans.find(
    (plan) => plan.planId === summary.recommendedPlanId,
  ) ?? summary.plans[0]!;
  const purchasesOff = !MEMBERSHIP_ECONOMY_POLICY.creditPurchasesEnabled;
  const total = formatCount(summary.totalMonthlyCredits);

  function applyPreset(presetId: string, nextInput: MonthlyWorkloadInput): void {
    setSelectedPresetId(presetId);
    setWorkload(nextInput);
  }

  function updateField(field: keyof MonthlyWorkloadInput, value: number): void {
    setSelectedPresetId("custom");
    setWorkload((prev) => ({ ...prev, [field]: value }));
  }

  return (
    <section
      id="credit-synergy"
      data-testid="credit-subscription-synergy-card"
      aria-labelledby="credit-synergy-heading"
      className={cn(
        "paper-backed-surface rounded-2xl p-4 sm:p-6 [word-break:keep-all]",
        className,
      )}
    >
      <div className="space-y-1.5 border-b border-line pb-4 [&>*]:max-w-2xl">
        <h2
          id="credit-synergy-heading"
          className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl"
        >
          {bi("한 달에 크레딧이 얼마나 드는지 계산", "Estimate your credits for a month")}
        </h2>
        {/* 0 크레딧 안내는 아래 "크레딧을 쓰는 순서" 1번 한 곳에만 둔다 */}
        <p data-testid="synergy-mode-badge" className="text-sm leading-6 text-fg-2">
          {purchasesOff
            ? bi(
                "크레딧은 아직 살 수 없어요. 등급마다 주는 한 달 크레딧과 활동으로 받은 크레딧만 써요.",
                "Credits can't be bought yet. You use your tier's monthly credits and credits earned from activity.",
              )
            : bi(
                "한 달 크레딧이 모자라면 크레딧을 따로 살 수 있어요.",
                "If your monthly credits run short, you can buy more.",
              )}
        </p>
      </div>

      {/* 작업량 예시 — 누르면 아래 세 칸이 그 값으로 바뀐다 */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label={bi("작업량 예시", "Example workloads")}>
        {MONTHLY_WORKLOAD_PRESETS.map((preset) => {
          const active = selectedPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`synergy-preset-${preset.id}`}
              aria-pressed={active}
              onClick={() => applyPreset(preset.id, preset.input)}
              className={cn(
                "min-h-11 rounded-lg border px-3.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
                active
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
              )}
            >
              <span className="block font-bold">{bi(preset.labelKo, preset.labelEn)}</span>
              <span className="mt-0.5 block text-fg-3">{bi(preset.summaryKo, preset.summaryEn)}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-12 lg:gap-8">
        {/* 왼쪽: 작업량 조절과 한 달 합계 */}
        <div className="lg:col-span-5">
          <ul className="divide-y divide-line border-y border-line">
            <StepperRow
              id="storyboards"
              labelKo="스토리보드 콘티 시안"
              labelEn="Storyboard sequences"
              unitCostCredits={10}
              value={summary.input.storyboardsPerMonth}
              step={10}
              onChange={(next) => updateField("storyboardsPerMonth", next)}
              bi={bi}
            />
            <StepperRow
              id="images"
              labelKo="AI 보조 이미지 시안"
              labelEn="AI reference images"
              unitCostCredits={8}
              value={summary.input.imagesPerMonth}
              step={20}
              onChange={(next) => updateField("imagesPerMonth", next)}
              bi={bi}
            />
            <StepperRow
              id="threeD"
              labelKo="3D 소품·배경 만들기"
              labelEn="3D props and backgrounds"
              unitCostCredits={20}
              value={summary.input.threeDAssetsPerMonth}
              step={5}
              onChange={(next) => updateField("threeDAssetsPerMonth", next)}
              bi={bi}
            />
          </ul>

          <div data-testid="synergy-estimate-summary" className="pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-bold text-fg-2">
                {bi("한 달 예상", "Estimated per month")}
              </span>
              <span data-testid="synergy-total-credits" className="numeral text-2xl font-extrabold text-fg tabular-nums">
                {bi(`${total} 크레딧`, `${total} credits`)}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-fg-3 tabular-nums">
              {bi(
                `하루 평균 약 ${formatCount(summary.dailyAverageCredits)} 크레딧`,
                `About ${formatCount(summary.dailyAverageCredits)} credits a day`,
              )}
            </p>
            <p data-testid="synergy-recommended-plan" className="mt-2 text-sm font-semibold text-fg">
              {recommendedPlan.fitsWithoutTopUp
                ? bi(
                    `${recommendedPlan.label} 등급부터 한 달 크레딧 안에 들어가요.`,
                    `Fits within monthly credits from the ${recommendedPlan.label} tier up.`,
                  )
                : bi(
                    `가장 넉넉한 ${recommendedPlan.label} 등급으로도 ${formatCount(recommendedPlan.shortfallCredits)} 크레딧 모자라요.`,
                    `Even ${recommendedPlan.label}, the largest tier, is ${formatCount(recommendedPlan.shortfallCredits)} credits short.`,
                  )}
            </p>
          </div>
        </div>

        {/* 오른쪽: 등급별 한 달 크레딧과 쓰는 순서 */}
        <div className="space-y-6 lg:col-span-7">
          <div>
            <h3 className="text-sm font-bold text-fg">{bi("등급별 한 달 크레딧", "Monthly credits by tier")}</h3>
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {summary.plans.map((plan) => {
                const isBest = plan.planId === summary.recommendedPlanId;
                return (
                  <li
                    key={plan.planId}
                    data-testid={`synergy-plan-${plan.planId}`}
                    data-recommended={isBest ? "true" : "false"}
                    className="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 py-2.5 text-sm sm:grid-cols-[6rem_9rem_minmax(0,1fr)]"
                  >
                    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap font-bold", isBest ? "text-accent" : "text-fg")}>
                      {isBest ? <Check size={14} aria-hidden="true" /> : null}
                      {plan.label}
                    </span>
                    <span className="font-semibold text-fg tabular-nums">
                      {bi(`${formatCount(plan.monthlyIncludedCredits)} 크레딧`, `${formatCount(plan.monthlyIncludedCredits)} credits`)}
                    </span>
                    <span
                      className={cn(
                        "col-start-2 text-xs tabular-nums sm:col-start-auto sm:text-right",
                        plan.fitsWithoutTopUp ? "text-good" : "text-fg-3",
                      )}
                    >
                      {plan.fitsWithoutTopUp
                        ? bi(`${formatCount(plan.remainingCredits)} 크레딧 남아요`, `${formatCount(plan.remainingCredits)} credits left`)
                        : bi(`${formatCount(plan.shortfallCredits)} 크레딧 모자라요`, `${formatCount(plan.shortfallCredits)} credits short`)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-bold text-fg">{bi("크레딧을 쓰는 순서", "Order credits are used in")}</h3>
            <ol className="mt-2 divide-y divide-line border-y border-line">
              {WALLET_DEDUCTION_AND_EXPIRY_RULES.map((rule) => (
                <li
                  key={rule.id}
                  data-testid={`synergy-rule-${rule.id}`}
                  className="grid gap-0.5 py-2.5 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-x-4"
                >
                  <p className="font-bold text-fg tabular-nums">
                    {rule.stepOrder}. {bi(rule.bucketKo, rule.bucketEn)}
                    <span className="mt-0.5 block font-semibold text-fg-2">{bi(rule.cadenceKo, rule.cadenceEn)}</span>
                  </p>
                  <p className="text-fg-2">{bi(rule.rolloverKo, rule.rolloverEn)}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      {/* 기능별 크레딧 표 — 필요할 때만 펼친다 */}
      <details
        data-testid="synergy-action-costs-disclosure"
        className="group mt-6 border-y border-line"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="tabular-nums">
            {bi(
              `기능별 크레딧 (${TRANSPARENT_CREDIT_ACTION_COSTS.length}가지)`,
              `Credits per feature (${TRANSPARENT_CREDIT_ACTION_COSTS.length})`,
            )}
          </span>
          <span className="text-xs font-semibold text-fg-3 group-open:hidden">{bi("펼치기", "Show")}</span>
          <span className="hidden text-xs font-semibold text-fg-3 group-open:inline">{bi("접기", "Hide")}</span>
        </summary>
        <dl className="grid gap-x-6 pb-3 sm:grid-cols-2 lg:grid-cols-3">
          {TRANSPARENT_CREDIT_ACTION_COSTS.map((cost) => {
            const base = formatCount(cost.baseCredits);
            const ranged = cost.minimumCredits !== cost.maximumCredits;
            const range = `${formatCount(cost.minimumCredits)}~${formatCount(cost.maximumCredits)}`;
            return (
              <div key={cost.key} className="flex items-center justify-between gap-2 border-t border-line/60 py-2 text-xs">
                <dt className="min-w-0">
                  <span className="block font-semibold text-fg">{bi(cost.labelKo, cost.labelEn)}</span>
                  <span className="block text-fg-3">{bi(cost.unitHintKo, cost.unitHintEn)}</span>
                </dt>
                <dd className="shrink-0 text-right font-bold text-fg tabular-nums">
                  {bi(`${base} 크레딧`, `${base} credits`)}
                  {ranged ? (
                    <span className="block font-medium text-fg-3">{bi(`${range} 사이`, `${range} range`)}</span>
                  ) : null}
                </dd>
              </div>
            );
          })}
        </dl>
      </details>

      {/* 순위 공정성 + 관련 동선 */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <p data-testid="synergy-ranking-fairness-note" className="max-w-2xl leading-5 text-fg-2">
          {bi(
            "등급, 쓴 크레딧, 후원은 작품 순위와 검색 결과에 영향을 주지 않아요. 광고 자리에는 늘 AD 표시를 붙여요.",
            "Your tier, credit use, and donations never change rankings or search results. Sponsored spots always carry an AD label.",
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/membership" className={OUTLINE_LINK_CLASS}>
            <span>{bi("크레딧·적립 규칙 보기", "Credit and reward rules")}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
          <Link href="/studio/ai-lab#ai-credit-playbook" className={OUTLINE_LINK_CLASS}>
            <span>{bi("크레딧 아껴 쓰는 법", "Ways to save credits")}</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
