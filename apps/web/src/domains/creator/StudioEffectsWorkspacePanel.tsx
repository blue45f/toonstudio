/**
 * Recipe browser and deterministic render-load diagnostics for the canonical smart-filter stack.
 */

import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { useId, useMemo, useState } from "react";

import {
  STUDIO_EFFECT_RECIPE_CATEGORY_ORDER,
  STUDIO_EFFECT_RECIPES,
  applyStudioEffectRecipe,
  diagnoseStudioEffectStack,
  estimateStudioEffectRecipeCost,
  searchStudioEffectRecipes,
  studioEffectCostTierLabel,
  studioEffectRecipeCategoryLabel,
  type StudioEffectRecipeApplyMode,
  type StudioEffectRecipeCategory,
} from "./workspace/effects-workspace";

import {
  createEmptyStudioAdjustmentStack,
  type StudioAdjustmentStack,
} from "./filter/adjustment-stack";
import { studioEffectCostTierName, studioEffectRecipeCategoryName, studioEffectRecipeCopy } from "./workspace/effect-recipe-copy";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioEffectsWorkspacePanelProps {
  readonly stack: StudioAdjustmentStack;
  readonly onChange: (next: StudioAdjustmentStack) => void;
}

const MODE_LABEL: Readonly<Record<StudioEffectRecipeApplyMode, readonly [ko: string, en: string]>> = {
  append: ["현재 스택에 추가", "Add to these effects"],
  replace: ["현재 스택 교체", "Replace these effects"],
};

type StudioEffectAnnouncement = Readonly<{
  message: string;
  tone: "info" | "success" | "warning" | "error";
}>;

function announcementTone(tone: StudioEffectAnnouncement["tone"]): string {
  switch (tone) {
    case "info": return "border-line bg-card/60 text-fg-2";
    case "success": return "border-good/35 bg-good/10 text-good";
    case "warning": return "border-warn/35 bg-warn/10 text-warn";
    case "error": return "border-bad/35 bg-bad/10 text-bad";
  }
}

function diagnosticTone(tier: ReturnType<typeof diagnoseStudioEffectStack>["tier"]): string {
  switch (tier) {
    case "light": return "border-good/45 bg-good/10 text-good";
    case "balanced": return "border-warn/45 bg-warn/10 text-warn";
    case "heavy": return "border-bad/45 bg-bad/10 text-bad";
  }
}

export function StudioEffectsWorkspacePanel({
  stack,
  onChange,
}: StudioEffectsWorkspacePanelProps): React.ReactElement {
  const bt = useBilingual("studio.effectsWorkspace");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const modeLabel = (value: StudioEffectRecipeApplyMode) => bt(MODE_LABEL[value][0], MODE_LABEL[value][1]);
  const categoryName = (value: StudioEffectRecipeCategory) => studioEffectRecipeCategoryName(bt, value, studioEffectRecipeCategoryLabel(value));
  const tierName = (value: ReturnType<typeof diagnoseStudioEffectStack>["tier"]) => studioEffectCostTierName(bt, value, studioEffectCostTierLabel(value));
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<StudioEffectRecipeCategory | "all">("all");
  const [mode, setMode] = useState<StudioEffectRecipeApplyMode>("append");
  const [showAll, setShowAll] = useState(false);
  const [clearArmed, setClearArmed] = useState(false);
  const [announcement, setAnnouncement] = useState<StudioEffectAnnouncement | null>(null);

  const diagnostics = useMemo(() => diagnoseStudioEffectStack(stack, bt), [bt, stack]);
  const matchingRecipes = useMemo(
    () => searchStudioEffectRecipes(query, category),
    [category, query],
  );
  const compactCatalog = !query.trim() && category === "all" && !showAll;
  const visibleRecipes = compactCatalog
    ? matchingRecipes.filter((recipe) => recipe.featured)
    : matchingRecipes;

  function applyRecipe(recipeId: string): void {
    setClearArmed(false);
    const receipt = applyStudioEffectRecipe(stack, recipeId, mode);
    if (receipt.status !== "accepted" || !receipt.recipe) {
      setAnnouncement({
        message: receipt.status === "serialized-byte-budget-exceeded"
          ? r3c07StatusText("studio.panelStatus.r3c07.effectsWorkspace.budgetExceeded", "효과 스택 저장 예산을 초과해 기존 스택을 유지했어요.")
          : r3c07StatusText("studio.panelStatus.r3c07.effectsWorkspace.applyFailed", "레시피를 적용하지 못했어요."),
        tone: "error",
      });
      return;
    }
    onChange(receipt.stack);
    setAnnouncement({
      message: mode === "replace"
        ? say("{name} 레시피로 바꿨어요. 기존 효과 {count}개는 이번 변경으로 빠졌어요.", "Switched to {name}. Effects removed: {count}.", { name: studioEffectRecipeCopy(bt, receipt.recipe).title, count: receipt.replacedCount })
        : say("{name} 레시피의 효과 {count}개를 현재 스택 뒤에 추가했어요.", "Added {name} after your other effects. Effects added: {count}.", { name: studioEffectRecipeCopy(bt, receipt.recipe).title, count: receipt.addedCount }),
      tone: "success",
    });
  }

  return (
    <section
      data-studio-effects-workspace="true"
      aria-labelledby={`${searchId}-title`}
      className="space-y-3 rounded-xl border border-accent/25 bg-accent-soft/10 p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-accent">
            {bt("효과 작업공간", "Effects")}
          </p>
          <h3 id={`${searchId}-title`} className="mt-0.5 text-sm font-bold text-fg">
            {bt("웹툰 레시피 · 렌더 진단", "Webtoon recipes · load check")}
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-3">
            {bt("지금 쓰는 스마트 필터 엔진만 조합해요. 원본, 실행 취소, 필터 마스크, 내보내기 경로는 그대로예요. 부하 점수는 기기에서 잰 시간이 아니라 상대적인 추정치예요.", "Recipes combine the same smart filters listed below, so your original, undo, masks, and exports work as usual. Load points are a rough comparison, not a time measured on your device.")}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          <span
            className={`rounded-full border px-2 py-1 text-xs font-bold tabular-nums ${diagnosticTone(diagnostics.tier)}`}
          >
            {tierName(diagnostics.tier)} · {say("{count}점", "{count} pts", { count: diagnostics.costPoints })}
          </span>
          {diagnostics.entryCount > 0 ? (
            <button
              type="button"
              aria-label={clearArmed ? bt("전체 효과 제거 확인", "Press again to remove all effects") : bt("전체 효과 제거", "Remove all effects")}
              onBlur={() => {
                if (!clearArmed) return;
                setClearArmed(false);
                setAnnouncement({
                  message: bt("전체 효과 제거를 취소했어요.", "Kept your effects."),
                  tone: "info",
                });
              }}
              onClick={() => {
                if (!clearArmed) {
                  setClearArmed(true);
                  setAnnouncement({
                    message: bt("전체 효과를 지우려면 같은 버튼을 한 번 더 누르세요. 이 변경은 실행 취소할 수 있어요.", "Press the same button again to remove all effects. You can undo this."),
                    tone: "warning",
                  });
                  return;
                }
                onChange(createEmptyStudioAdjustmentStack());
                setClearArmed(false);
                setAnnouncement({
                  message: bt("스마트 필터 스택의 효과를 모두 지웠어요.", "Removed all smart filters."),
                  tone: "success",
                });
              }}
              className={
                clearArmed
                  ? "min-h-11 rounded-full border border-bad/50 bg-bad/10 px-2.5 text-xs font-bold text-bad pointer-coarse:min-h-11"
                  : "min-h-11 rounded-full border border-line bg-card/70 px-2.5 text-xs font-semibold text-fg-3 hover:border-bad/40 hover:text-bad pointer-coarse:min-h-11"
              }
            >
              {clearArmed ? bt("한 번 더 눌러 제거", "Press again to remove") : bt("전체 제거", "Remove all")}
            </button>
          ) : null}
        </div>
      </div>

      <div
        role="group"
        aria-label={bt("효과 스택 진단 요약", "Effect summary")}
        className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
      >
        <div className="rounded-lg border border-line/70 bg-card/60 px-2 py-2">
          <p className="text-xs font-semibold text-fg-3">{bt("활성 효과", "Effects on")}</p>
          <p className="mt-0.5 text-sm font-bold tabular-nums text-fg">{diagnostics.activeCount}</p>
        </div>
        <div className="rounded-lg border border-line/70 bg-card/60 px-2 py-2">
          <p className="text-xs font-semibold text-fg-3">{bt("꺼짐 / 0%", "Off / 0%")}</p>
          <p className="mt-0.5 text-sm font-bold tabular-nums text-fg">
            {diagnostics.disabledCount} / {diagnostics.zeroOpacityCount}
          </p>
        </div>
        <div className="rounded-lg border border-line/70 bg-card/60 px-2 py-2">
          <p className="text-xs font-semibold text-fg-3">{bt("고비용 효과", "Slow effects")}</p>
          <p className="mt-0.5 text-sm font-bold tabular-nums text-fg">{diagnostics.expensiveEngineCount}</p>
        </div>
        <div className="rounded-lg border border-line/70 bg-card/60 px-2 py-2">
          <p className="text-xs font-semibold text-fg-3">{bt("권장 미리보기", "Best preview size")}</p>
          <p className="mt-0.5 text-sm font-bold tabular-nums text-fg">
            {Math.round(diagnostics.recommendedPreviewScale * 100)}%
          </p>
        </div>
      </div>

      {diagnostics.messages.length > 0 ? (
        <ul className="space-y-1" aria-label={bt("효과 스택 진단", "Things to check")}>
          {diagnostics.messages.slice(0, 4).map((message) => (
            <li
              key={message.id}
              className={
                message.severity === "warning"
                  ? "rounded-lg border border-warn/35 bg-warn/10 px-2.5 py-2"
                  : "rounded-lg border border-line/70 bg-card/45 px-2.5 py-2"
              }
            >
              <p className="text-xs font-bold text-fg-2">{message.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{message.detail}</p>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-2 rounded-xl border border-line/70 bg-card/45 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <fieldset className="flex min-w-0 flex-wrap items-center gap-1" aria-label={bt("레시피 적용 방식", "How to apply recipes")}>
            <legend className="sr-only">{bt("레시피 적용 방식", "How to apply recipes")}</legend>
            {(["append", "replace"] as const).map((candidate) => (
              <button
                key={candidate}
                type="button"
                aria-pressed={mode === candidate}
                onClick={() => setMode(candidate)}
                className={
                  mode === candidate
                    ? "min-h-11 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-bold text-accent pointer-coarse:min-h-11"
                    : "min-h-11 rounded-lg border border-line bg-canvas/60 px-2.5 text-xs font-semibold text-fg-3 hover:border-accent/45 hover:text-fg pointer-coarse:min-h-11"
                }
              >
                {modeLabel(candidate)}
              </button>
            ))}
          </fieldset>
          <span className="text-xs tabular-nums text-fg-3">
            {say("{shown} / {total}개 조합", "{shown} of {total} recipes", { shown: matchingRecipes.length, total: STUDIO_EFFECT_RECIPES.length })}
          </span>
        </div>

        <label htmlFor={searchId} className="block">
          <span className="sr-only">{bt("효과 레시피 검색", "Search effect recipes")}</span>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={bt("장면·재질·효과 검색: 선화, 야간, 인쇄…", "Search scenes or effects: ink, night, print…")}
            className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent pointer-coarse:min-h-11"
          />
        </label>

        <div
          role="group"
          aria-label={bt("레시피 분류", "Recipe categories")}
          className="flex gap-1 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:thin]"
        >
          <button
            type="button"
            aria-pressed={category === "all"}
            onClick={() => setCategory("all")}
            className={
              category === "all"
                ? "min-h-11 shrink-0 rounded-full border border-accent bg-accent-soft px-2.5 text-xs font-bold text-accent pointer-coarse:min-h-11"
                : "min-h-11 shrink-0 rounded-full border border-line bg-canvas/60 px-2.5 text-xs font-semibold text-fg-3 hover:text-fg pointer-coarse:min-h-11"
            }
          >
            {bt("전체", "All")}
          </button>
          {STUDIO_EFFECT_RECIPE_CATEGORY_ORDER.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={category === item}
              onClick={() => setCategory(item)}
              className={
                category === item
                  ? "min-h-11 shrink-0 rounded-full border border-accent bg-accent-soft px-2.5 text-xs font-bold text-accent pointer-coarse:min-h-11"
                  : "min-h-11 shrink-0 rounded-full border border-line bg-canvas/60 px-2.5 text-xs font-semibold text-fg-3 hover:text-fg pointer-coarse:min-h-11"
              }
            >
              {categoryName(item)}
            </button>
          ))}
        </div>

        {visibleRecipes.length > 0 ? (
          <div className="grid max-h-[32rem] gap-2 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:thin] sm:grid-cols-2">
            {visibleRecipes.map((recipe) => {
              const estimate = estimateStudioEffectRecipeCost(recipe);
              const copy = studioEffectRecipeCopy(bt, recipe);
              return (
                <article key={recipe.id} className="flex min-w-0 flex-col rounded-xl border border-line/70 bg-canvas/55 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold uppercase tracking-wider text-accent">
                        {categoryName(recipe.category)}
                      </p>
                      <h4 className="mt-0.5 text-xs font-bold text-fg">{copy.title}</h4>
                    </div>
                    <span className="shrink-0 rounded-md border border-line bg-card px-1.5 py-0.5 text-xs tabular-nums text-fg-3">
                      {say("{steps}단계 · {points}점", "{steps} steps · {points} pts", { steps: recipe.entries.length, points: estimate.costPoints })} · {tierName(estimate.tier)}
                    </span>
                  </div>
                  <p className="mt-1.5 flex-1 text-xs leading-relaxed text-fg-3">
                    {copy.description}
                  </p>
                  <div
                    role="group"
                    aria-label={say("{name} 검색 태그", "Tags for {name}", { name: copy.title })}
                    className="mt-2 flex flex-wrap gap-1"
                  >
                    {copy.tags.slice(0, 4).map((tag) => (
                      <span key={tag} className="rounded-full bg-raised px-1.5 py-0.5 text-xs text-fg-3">
                        {tag}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => applyRecipe(recipe.id)}
                    aria-label={say("{name} 레시피 {action}", "{action}: {name}", { name: copy.title, action: modeLabel(mode) })}
                    className="mt-2 min-h-11 rounded-lg border border-accent/40 bg-accent-soft px-2.5 text-xs font-bold text-accent hover:border-accent hover:bg-accent-soft/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent pointer-coarse:min-h-11"
                  >
                    {modeLabel(mode)}
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-line px-3 py-5 text-center">
            <p className="text-xs font-semibold text-fg-2">{r3c07StatusText("studio.panelStatus.r3c07.effectsWorkspace.recipesEmpty", "일치하는 레시피가 없어요")}</p>
            <p className="mt-1 text-xs text-fg-3">{bt("검색어를 줄이거나 다른 제작 목적을 선택하세요.", "Try fewer words or another category.")}</p>
          </div>
        )}

        {compactCatalog && matchingRecipes.length > visibleRecipes.length ? (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="min-h-11 w-full rounded-lg border border-line bg-canvas/50 px-3 text-xs font-bold text-fg-2 hover:border-accent/45 hover:text-fg pointer-coarse:min-h-11"
          >
            {say("전체 {count}개 레시피 보기", "Show all {count} recipes", { count: matchingRecipes.length })}
          </button>
        ) : null}
      </div>

      <p
        role="status"
        aria-live="polite"
        className={
          announcement
            ? `rounded-lg border px-2.5 py-2 text-xs font-semibold ${announcementTone(announcement.tone)}`
            : "sr-only"
        }
      >
        {announcement?.message ?? ""}
      </p>
    </section>
  );
}
