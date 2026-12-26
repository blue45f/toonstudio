import {
  ArrowRight,
  AudioLines,
  BookOpenCheck,
  Box,
  Check,
  ChevronDown,
  Copy,
  Database,
  Eye,
  Film,
  RotateCcw,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { StudioCreditMaximizerPanel } from "./StudioCreditMaximizerPanel";
import {
  CREDIT_PLAYBOOK_ANCHOR,
  CREDIT_PLAYBOOK_CATEGORIES,
  CREDIT_PLAYBOOK_RECIPES,
  CREDIT_PLAYBOOK_STORAGE_KEY,
  PLAYBOOK_FREE_ONLY_POLICY,
  SUBSCRIPTION_BENEFIT_LANES,
  countPlaybookRecipesByCategory,
  filterCreditPlaybookRecipes,
  formatCreditPlaybookChecklistMarkdown,
  getPlaybookRecipeStepProgress,
  makePlaybookStepKey,
  parseStoredPlaybookSteps,
  summarizeCreditPlaybookSelection,
  togglePlaybookChecklistStep,
  type CreditPlaybookCategoryId,
  type CreditPlaybookFilterId,
  type CreditPlaybookPoolTier,
} from "./credit-utilization-playbook";

export interface CreditUtilizationPlaybookSectionProps {
  /** 현재 세션에 연결된 개인 BYOK 제공자 식별자(표시 전용) */
  readonly activeUserByokProvider?: string | null;
  /** 서버 연결 여부(표시 전용). 무료 잔액이나 과금 설정을 검증한 값이 아니다. */
  readonly serverPoolConnected?: boolean;
  readonly className?: string;
}

const CATEGORY_ICONS: Readonly<Record<CreditPlaybookCategoryId, LucideIcon>> = Object.freeze({
  continuity: BookOpenCheck,
  "vision-qa": Eye,
  "3d-staging": Box,
  "semantic-index": Database,
  "promo-video": Film,
  "design-voice": AudioLines,
});

function poolTierBadgeClass(tier: CreditPlaybookPoolTier): string {
  switch (tier) {
    case "free-tier":
      return "bg-good/12 text-good";
    case "included-quota":
      return "bg-accent-soft text-accent";
    case "retained-balance":
      return "bg-warn/12 text-warn";
    case "connected-mcp":
      return "bg-raised text-fg";
  }
}

function readPersistedPlaybookSteps(): Readonly<Record<string, boolean>> {
  try {
    if (typeof window === "undefined" || !window.localStorage) return Object.freeze({});
    return parseStoredPlaybookSteps(window.localStorage.getItem(CREDIT_PLAYBOOK_STORAGE_KEY));
  } catch {
    return Object.freeze({});
  }
}

function writePersistedPlaybookSteps(steps: Readonly<Record<string, boolean>>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const hasChecked = Object.values(steps).some(Boolean);
    if (!hasChecked) {
      window.localStorage.removeItem(CREDIT_PLAYBOOK_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(CREDIT_PLAYBOOK_STORAGE_KEY, JSON.stringify(steps));
  } catch {
    // Private browsing or quota errors must not interrupt manual checklist updates.
  }
}

/**
 * 계정의 무료·구독 포함 한도를 확인한 뒤 수동으로 실행할 작업별 계획.
 */
export function CreditUtilizationPlaybookSection({
  activeUserByokProvider = null,
  serverPoolConnected = false,
  className,
}: CreditUtilizationPlaybookSectionProps) {
  const bi = useBilingual("credit-utilization-playbook");
  const [selectedCategory, setSelectedCategory] = useState<CreditPlaybookFilterId>("all");
  const [checkedSteps, setCheckedSteps] = useState<Readonly<Record<string, boolean>>>(() =>
    readPersistedPlaybookSteps(),
  );
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (copyStatus === "idle") return;
    const timer = globalThis.setTimeout(() => setCopyStatus("idle"), 2200);
    return () => globalThis.clearTimeout(timer);
  }, [copyStatus]);

  const categoryCounts = useMemo(
    () => countPlaybookRecipesByCategory(CREDIT_PLAYBOOK_RECIPES),
    [],
  );

  const visibleRecipes = useMemo(
    () => filterCreditPlaybookRecipes(selectedCategory, CREDIT_PLAYBOOK_RECIPES),
    [selectedCategory],
  );

  const summary = useMemo(
    () => summarizeCreditPlaybookSelection(selectedCategory, checkedSteps, CREDIT_PLAYBOOK_RECIPES),
    [selectedCategory, checkedSteps],
  );

  const connectionHintKo = activeUserByokProvider
    ? `내 키(${activeUserByokProvider}) 연결 · 무료 잔액 미확인`
    : serverPoolConnected
      ? "서버 연결됨 · 무료 잔액 미확인"
      : "오프라인 · 계정 한도 미확인";

  function handleToggleStep(recipeId: string, stepId: string): void {
    const key = makePlaybookStepKey(recipeId, stepId);
    setCheckedSteps((prev) => {
      const next = togglePlaybookChecklistStep(prev, key);
      writePersistedPlaybookSteps(next);
      return next;
    });
  }

  function handleResetSteps(): void {
    const empty = Object.freeze({});
    setCheckedSteps(empty);
    writePersistedPlaybookSteps(empty);
  }

  async function handleCopyChecklistMarkdown(): Promise<void> {
    const markdown = formatCreditPlaybookChecklistMarkdown(
      selectedCategory,
      checkedSteps,
      CREDIT_PLAYBOOK_RECIPES,
    );
    const ok = await copyText(markdown);
    setCopyStatus(ok ? "copied" : "failed");
  }

  return (
    <section
      id={CREDIT_PLAYBOOK_ANCHOR}
      data-testid="credit-utilization-playbook-section"
      data-execution-mode={PLAYBOOK_FREE_ONLY_POLICY.executionMode}
      data-account-verified={PLAYBOOK_FREE_ONLY_POLICY.accountVerified}
      data-ink="panel"
      aria-labelledby="ai-credit-playbook-title"
      className={cn(
        "scroll-mt-24 min-w-0 rounded-3xl border border-line bg-card/85 p-4 sm:p-6 [word-break:keep-all]",
        className,
      )}
    >
      <header className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 max-w-2xl space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-accent">
            <WalletCards className="size-3.5 shrink-0" aria-hidden="true" />
            <span>무료·구독 포함 한도 · 작업별 수동 제작 계획</span>
          </p>
          <h2
            id="ai-credit-playbook-title"
            className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl"
          >
            무료·구독 포함분을 확인하고 제작 계획 세우기
          </h2>
          <p className="text-sm leading-6 text-fg-2">
            {PLAYBOOK_FREE_ONLY_POLICY.detailKo}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="playbook-zero-billing-badge"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg tabular-nums"
          >
            <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            <span>{PLAYBOOK_FREE_ONLY_POLICY.labelKo}</span>
          </span>
          <span
            data-testid="playbook-connection-hint"
            className="inline-flex items-center rounded-full bg-raised px-3 py-1.5 text-xs font-semibold text-fg-2"
          >
            {connectionHintKo}
          </span>
          <span
            data-testid="playbook-progress-badge"
            className="inline-flex items-center rounded-full bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent tabular-nums"
          >
            표시 {summary.visibleRecipes}/{summary.totalRecipes}종 · 준비 체크 {summary.completedSteps}/{summary.totalSteps}
          </span>
          <button
            type="button"
            data-testid="playbook-copy-markdown-btn"
            onClick={() => void handleCopyChecklistMarkdown()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {copyStatus === "copied" ? (
              <Check className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {copyStatus === "copied"
                ? bi("체크리스트 복사됨", "Checklist copied")
                : bi("체크리스트 마크다운 복사", "Copy checklist Markdown")}
            </span>
          </button>
          {summary.completedSteps > 0 ? (
            <button
              type="button"
              data-testid="playbook-reset-steps-btn"
              onClick={handleResetSteps}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised hover:text-fg enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
              <span>체크 초기화</span>
            </button>
          ) : null}
          {copyStatus !== "idle" ? (
            <span
              role="status"
              aria-live="polite"
              data-testid="playbook-copy-status"
              className={cn(
                "text-xs font-semibold [word-break:keep-all]",
                copyStatus === "copied" ? "text-good" : "text-warn",
              )}
            >
              {copyStatus === "copied"
                ? bi("체크리스트 마크다운을 클립보드에 복사했어요.", "Copied checklist Markdown to clipboard.")
                : bi("클립보드 복사가 차단됐어요. 브라우저 권한을 확인해 주세요.", "Clipboard copy was blocked. Check browser permissions.")}
            </span>
          ) : null}
        </div>
      </header>

      <div
        role="group"
        aria-label="크레딧 활용 레시피 공정 필터"
        data-testid="playbook-category-filter-rail"
        className="fx-swipe-snap-rail mt-4 items-center gap-2 pb-1 pr-6 sm:flex-wrap sm:overflow-visible"
      >
        {CREDIT_PLAYBOOK_CATEGORIES.map((category) => {
          const active = selectedCategory === category.id;
          const count = categoryCounts[category.id];
          return (
            <button
              key={category.id}
              type="button"
              data-testid={`playbook-filter-${category.id}`}
              aria-pressed={active}
              onClick={() => setSelectedCategory(category.id)}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold tabular-nums transition-colors enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none",
                active
                  ? "bg-accent text-on-accent"
                  : "border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <span>{category.labelKo}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
                  active ? "bg-on-accent/20 text-on-accent" : "bg-raised text-fg-3",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <ul
        data-testid="playbook-recipe-list"
        aria-label="크레딧 활용 레시피 목록"
        data-ink-stagger="panel"
        className="mt-4 grid gap-3.5 md:grid-cols-2 xl:grid-cols-3"
      >
        {visibleRecipes.map((recipe) => {
          const Icon = CATEGORY_ICONS[recipe.category];
          const progress = getPlaybookRecipeStepProgress(recipe, checkedSteps);
          return (
            <li key={recipe.id} className="min-w-0">
              <article
                data-testid={`playbook-recipe-${recipe.id}`}
                data-category={recipe.category}
                data-ink="panel"
                className="atelier-surface-card ink-frame ink-sheen flex h-full min-w-0 flex-col justify-between gap-3.5 rounded-2xl p-4 [word-break:keep-all]"
              >
                <div className="min-w-0 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-raised px-2.5 py-1 text-xs font-bold text-fg">
                      <Icon className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                      <span>{recipe.categoryLabelKo}</span>
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-bold",
                        poolTierBadgeClass(recipe.poolTier),
                      )}
                    >
                      {recipe.poolTierLabelKo}
                    </span>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-bold text-accent">{recipe.poolProviderKo}</p>
                    <h3 className="text-balance text-base font-bold leading-snug text-fg">
                      {recipe.titleKo}
                    </h3>
                    <p className="break-words text-xs font-semibold text-fg-3 tabular-nums">
                      {recipe.poolSpecKo}
                    </p>
                  </div>

                  <p className="text-xs leading-5 text-fg-2">{recipe.workflowSummaryKo}</p>

                  <div className="flex flex-wrap gap-1.5">
                    {recipe.modelsAndTools.map((tool) => (
                      <span
                        key={tool}
                        className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg tabular-nums"
                      >
                        {tool}
                      </span>
                    ))}
                  </div>

                  {recipe.referenceLinks ? (
                    <div className="flex flex-wrap gap-2">
                      {recipe.referenceLinks.map((reference) => (
                        <a key={reference.href} href={reference.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-xs font-semibold text-accent underline underline-offset-2">
                          {reference.labelKo}
                        </a>
                      ))}
                    </div>
                  ) : null}

                  <div className="rounded-xl border border-line bg-panel/75 p-2.5 text-xs">
                    <p
                      data-testid={`playbook-balance-guard-${recipe.id}`}
                      className="flex items-start gap-1.5 font-bold text-fg tabular-nums"
                    >
                      <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" />
                      <span>{recipe.balanceGuardKo}</span>
                    </p>
                    <p className="mt-1 leading-5 text-fg-2">{recipe.expectedBenefitKo}</p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <details
                    data-testid={`playbook-steps-${recipe.id}`}
                    className="group/steps rounded-xl border border-line bg-panel/70"
                  >
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
                      <span className="tabular-nums">
                        실행 순서 · 준비 체크 ({progress.completed}/{progress.total})
                      </span>
                      <ChevronDown
                        className="size-4 shrink-0 text-fg-3 transition-transform duration-150 group-open/steps:rotate-180 motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    </summary>
                    <div className="space-y-1.5 border-t border-line p-2.5">
                      {recipe.steps.map((step, stepIndex) => {
                        const stepKey = makePlaybookStepKey(recipe.id, step.id);
                        const checked = Boolean(checkedSteps[stepKey]);
                        return (
                          <button
                            key={step.id}
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            data-testid={`playbook-step-${recipe.id}-${step.id}`}
                            onClick={() => handleToggleStep(recipe.id, step.id)}
                            className={cn(
                              "flex min-h-11 w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors enabled:active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none",
                              checked
                                ? "border-good/40 bg-good/10 text-fg"
                                : "border-line bg-card/85 text-fg hover:bg-raised",
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border text-xs font-extrabold leading-none tabular-nums",
                                checked
                                  ? "border-good bg-good text-on-accent"
                                  : "border-line bg-panel text-fg-3",
                              )}
                            >
                              {checked ? <Check className="size-3.5" /> : stepIndex + 1}
                            </span>
                            <span className="min-w-0 space-y-0.5">
                              <span className="block text-xs font-bold leading-snug">{step.labelKo}</span>
                              <span className="block text-xs leading-4 text-fg-2">{step.detailKo}</span>
                            </span>
                          </button>
                        );
                      })}
                      <p className="px-1 pt-1 text-xs leading-4 text-fg-3">
                        {recipe.cascadeLinkHintKo}
                      </p>
                    </div>
                  </details>

                  <div className="flex flex-wrap gap-2">
                    {recipe.routes.map((route) => (
                      <Link
                        key={`${recipe.id}:${route.href}`}
                        href={route.href}
                        data-testid={`playbook-route-${recipe.id}`}
                        className="ink-arrow inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent-soft/80 px-3.5 text-xs font-bold text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <span>{route.labelKo}</span>
                        <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ul>

      <details
        data-testid="playbook-subscription-lanes-disclosure"
        className="group/subs mt-4 rounded-2xl border border-line bg-panel/70"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span className="tabular-nums">
            보유 AI·클라우드 구독 혜택 분배표 (Google AI · Claude · ChatGPT/Codex · Grok · ₩0 로컬 · {SUBSCRIPTION_BENEFIT_LANES.length}개)
          </span>
          <ChevronDown
            className="size-4 shrink-0 text-fg-3 transition-transform duration-150 group-open/subs:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>
        <div className="grid gap-2.5 border-t border-line p-3 sm:grid-cols-2 xl:grid-cols-3">
          {SUBSCRIPTION_BENEFIT_LANES.map((lane) => (
            <div
              key={lane.id}
              data-testid={`playbook-subscription-lane-${lane.id}`}
              className="rounded-xl border border-line bg-card/90 p-3 text-xs [word-break:keep-all]"
            >
              <p className="font-bold text-accent">{lane.providerKo}</p>
              <p className="mt-1 font-semibold text-fg">{lane.includedPlanKo}</p>
              <p className="mt-1 leading-5 text-fg-2">{lane.assignRoleKo}</p>
              <p className="mt-1.5 text-xs font-semibold text-good tabular-nums">{lane.zeroExtraGuardKo}</p>
            </div>
          ))}
        </div>
      </details>

      <div
        data-testid="playbook-membership-synergy-bridge"
        className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-xs [word-break:keep-all]"
      >
        <div className="min-w-0 space-y-1">
          <p className="font-bold text-fg">
            {bi(
              "툰스튜디오 멤버십 월 크레딧 통합 안내 (Free 500 C · Creator 2,000 C · Pro 5,000 C · Team 20,000 C)",
              "ToonStudio membership monthly credits (Free 500 C · Creator 2,000 C · Pro 5,000 C · Team 20,000 C)",
            )}
          </p>
          <p className="text-fg-2">
            {bi(
              "로컬 실행과 외부 API 키(BYOK)의 공급자 비용은 별개예요. 이 계획은 공급사에서 확인한 무료·구독 포함분만 사용하며, 구매 잔액·단건 충전·자동 충전은 제외해요. 크레딧 사용은 공개 작품 랭킹에 영향을 주지 않아요.",
              "Local execution is separate from external provider costs when using your own API key (BYOK). This plan uses only free or included allowances verified with the provider and excludes purchased balances, one-time top-ups, and auto-recharge. Credit use does not affect public artwork rankings.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/pricing#credit-synergy"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 font-bold text-fg transition-colors hover:bg-raised"
          >
            <span>{bi("월간 소모량 예측기", "Monthly usage estimator")}</span>
            <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            href="/membership"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 font-bold text-fg transition-colors hover:bg-raised"
          >
            <span>{bi("내 크레딧·활동 적립", "My credits and activity rewards")}</span>
            <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <StudioCreditMaximizerPanel className="mt-4" />
    </section>
  );
}
