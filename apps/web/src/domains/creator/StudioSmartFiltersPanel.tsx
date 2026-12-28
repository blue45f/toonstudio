/** Searchable, reorderable, non-destructive smart-filter stack for image elements. */
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useId, useState } from "react";

import { StudioEffectsWorkspacePanel } from "./StudioEffectsWorkspacePanel";
import { StudioSmartFilterControls } from "./filter/StudioSmartFilterControls";
import {
  STUDIO_ADJUSTMENT_ADDABLE_ENGINE_IDS,
  STUDIO_ADJUSTMENT_ENGINE_IDS,
  admitStudioAdjustmentStack,
  appendStudioAdjustmentEntry,
  normalizeStudioAdjustmentStack,
  removeStudioAdjustmentEntry,
  reorderStudioAdjustmentEntry,
  setStudioAdjustmentEntryEnabled,
  studioAdjustmentDefaultParams,
  studioAdjustmentEngineLabel,
  type StudioAdjustmentEngineId,
  type StudioAdjustmentStack,
} from "./filter/adjustment-stack";
import {
  STUDIO_FILTER_GROUP_ORDER,
  searchStudioFilterCatalog,
  studioFilterCatalogEntry,
} from "./filter/studio-filter-catalog";
import { studioFilterGroupDisplayLabel } from "./filter/studio-filter-catalog-meta";
import { studioFilterDescription, studioFilterTitle } from "./filter/studio-filter-names";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";
import {
  duplicateStudioEffectEntry,
  resetStudioEffectEntry,
} from "./workspace/effects-workspace";
import { studioSmartFilterMutationError } from "./workspace/smart-filter-mutation";

import type { SmartFilterParams } from "./filter/smart-filter-control-specs";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function StudioSmartFiltersPanel({
  stack,
  onChange,
  maxEntries,
  validateStack,
}: {
  stack: StudioAdjustmentStack | undefined;
  onChange: (next: StudioAdjustmentStack) => void;
  maxEntries?: number;
  validateStack?: (next: StudioAdjustmentStack) => string | null;
}): React.ReactElement {
  const searchId = useId();
  const bt = useBilingual("studio.smartFilters");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [query, setQuery] = useState("");
  const [mutationError, setMutationError] = useState<string | null>(null);
  const current = normalizeStudioAdjustmentStack(stack);
  const visibleCatalog = searchStudioFilterCatalog(query, STUDIO_ADJUSTMENT_ADDABLE_ENGINE_IDS);

  function patch(next: StudioAdjustmentStack) {
    const error = studioSmartFilterMutationError(next, maxEntries, validateStack);
    setMutationError(error);
    if (error) return;
    const receipt = admitStudioAdjustmentStack(next, current);
    onChange(receipt.stack);
  }

  function addEngine(engine: StudioAdjustmentEngineId) {
    if (!STUDIO_ADJUSTMENT_ENGINE_IDS.includes(engine)
      || (maxEntries !== undefined && current.entries.length >= maxEntries)) return;
    patch(appendStudioAdjustmentEntry(current, {
      engine,
      params: studioAdjustmentDefaultParams(engine),
    }));
  }

  function patchEntryParams(entryId: string, params: SmartFilterParams) {
    patch({
      ...current,
      entries: current.entries.map((entry) => entry.id === entryId ? { ...entry, params } : entry),
    });
  }

  return (
    <div className="space-y-3" data-studio-filter-manager="true">
      {mutationError ? <p role="alert" className="text-sm text-fg-2">{mutationError}</p> : null}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">{bt("필터 관리", "Filters")}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {bt("원본은 그대로 남아요. 필터를 검색해 추가하고 각 항목의 값을 언제든 다시 조절하세요. 적용 순서와 불투명도도 원본을 바꾸지 않고 조절할 수 있어요.", "Your original stays as it is. Search for a filter to add it, then adjust it any time. You can also change the order and opacity.")}
          </p>
        </div>
        <span className="shrink-0 rounded-lg border border-line bg-card px-2 py-1 text-xs tabular-nums text-fg-3">
          {maxEntries === undefined ? say("{count}개", "{count}", { count: current.entries.length }) : say("{count} / {max}개", "{count} / {max}", { count: current.entries.length, max: maxEntries })}
        </span>
      </div>

      <StudioEffectsWorkspacePanel stack={current} onChange={patch} />

      <div className="rounded-xl border border-line/70 bg-card/40 p-2.5">
        <label htmlFor={searchId} className="sr-only">{bt("필터 검색", "Search filters")}</label>
        <div className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-canvas px-2.5 focus-within:border-accent">
          <Search className="size-3.5 shrink-0 text-fg-3" aria-hidden />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={bt("필터 이름·효과 검색", "Search filter names or effects")}
            className="min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-fg-3"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={bt("필터 검색어 지우기", "Clear search")}
              className="grid size-9 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg pointer-coarse:size-11"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>

        <p className="mt-2 text-xs text-fg-3" role="status" aria-live="polite">
          {query ? say("검색 결과 {count}개", "Filters found: {count}", { count: visibleCatalog.length }) : say("사용 가능한 필터 {count}개", "Filters available: {count}", { count: visibleCatalog.length })}
        </p>

        <div className="mt-2 max-h-72 space-y-2.5 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:thin]">
          {STUDIO_FILTER_GROUP_ORDER.map((group) => {
            const items = visibleCatalog.filter((entry) => entry.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} aria-labelledby={`${searchId}-${group}`}>
                <h3 id={`${searchId}-${group}`} className="mb-1 text-xs font-bold uppercase tracking-wider text-fg-3">
                  {studioFilterGroupDisplayLabel(group)} · {items.length}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {items.map((entry) => (
                    <StudioToolHintTarget
                      key={entry.engine}
                      hint={{
                        id: `smart-filter-${entry.engine}`,
                        title: studioFilterTitle(bt, entry.engine, entry.title),
                        description: studioFilterDescription(bt, entry.engine, entry.description),
                        preview: "filter",
                        tip: bt("모든 계산은 먼저 브라우저의 로컬 Worker에서 실행돼요. 원본은 그대로 둔 채 스택에 추가되고, 나중에 값을 다시 바꿀 수 있어요.", "Filters run on this device. Your original stays as it is, and you can change the settings later."),
                      }}
                    >
                      <button
                        type="button"
                        disabled={maxEntries !== undefined && current.entries.length >= maxEntries}
                        onClick={() => addEngine(entry.engine as StudioAdjustmentEngineId)}
                        className={cn(
                          "inline-flex min-h-10 items-center gap-1 rounded-lg border border-line/70 bg-canvas/50 px-2.5 text-xs font-bold text-fg-2 pointer-coarse:min-h-11",
                          "hover:border-accent/45 hover:bg-accent-soft/40 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                          "disabled:cursor-not-allowed disabled:opacity-45",
                        )}
                      >
                        <Plus className="size-3" aria-hidden />
                        {studioFilterTitle(bt, entry.engine, entry.title)}
                      </button>
                    </StudioToolHintTarget>
                  ))}
                </div>
              </section>
            );
          })}
          {visibleCatalog.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line px-3 py-4 text-center">
              <p className="text-xs font-semibold text-fg-2">{bt("일치하는 필터가 없어요", "No matching filters")}</p>
              <p className="mt-1 text-xs text-fg-3">{bt("‘선명’, ‘구름’, ‘감마’처럼 효과 이름으로 찾아보세요.", "Try an effect name, such as “sharp”, “cloud”, or “gamma”.")}</p>
            </div>
          ) : null}
        </div>
      </div>

      {current.entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-card/40 px-3 py-4 text-center text-xs text-fg-3">
          {bt("스택이 비어 있어요. 위 카탈로그에서 필터를 추가하면 여기에 조절값이 나타나요.", "No filters yet. Add one from the list above and its settings appear here.")}
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line" aria-label={bt("스마트 필터 목록", "Smart filters")}>
          {current.entries.map((entry, index) => {
            const catalog = studioFilterCatalogEntry(entry.engine);
            const entryTitle = studioFilterTitle(bt, entry.engine, studioAdjustmentEngineLabel(entry.engine));
            const rowActionClass = buttonClass({ size: "sm", variant: "quiet", className: "min-h-10 min-w-10 pointer-coarse:min-h-11 pointer-coarse:min-w-11" });
            return (
              <li key={entry.id} className={cn("space-y-2 bg-card/50 px-2 py-2", !entry.enabled && "opacity-55")}>
                <div className="flex items-center gap-1.5">
                  <span className="w-5 shrink-0 text-right font-display text-xs tabular-nums text-fg-3">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-fg">{entryTitle}</p>
                    <p className="line-clamp-2 text-xs leading-relaxed text-fg-3">{studioFilterDescription(bt, entry.engine, catalog?.description ?? entry.engine)}</p>
                  </div>
                  <button type="button" aria-label={entry.enabled ? say("{name} 끄기", "Turn off {name}", { name: entryTitle }) : say("{name} 켜기", "Turn on {name}", { name: entryTitle })} aria-pressed={entry.enabled} title={entry.enabled ? bt("미리보기 끄기", "Turn off preview") : bt("미리보기 켜기", "Turn on preview")} className={rowActionClass} onClick={() => patch(setStudioAdjustmentEntryEnabled(current, entry.id, !entry.enabled))}>
                    {entry.enabled ? <Eye className="size-3.5" aria-hidden /> : <EyeOff className="size-3.5" aria-hidden />}
                  </button>
                  <button type="button" aria-label={say("{name} 위로 이동", "Move {name} up", { name: entryTitle })} disabled={index === 0} className={rowActionClass} onClick={() => patch(reorderStudioAdjustmentEntry(current, index, index - 1))}>
                    <ArrowUp className="size-3.5" aria-hidden />
                  </button>
                  <button type="button" aria-label={say("{name} 아래로 이동", "Move {name} down", { name: entryTitle })} disabled={index >= current.entries.length - 1} className={rowActionClass} onClick={() => patch(reorderStudioAdjustmentEntry(current, index, index + 1))}>
                    <ArrowDown className="size-3.5" aria-hidden />
                  </button>
                  <button type="button" aria-label={say("{name} 복제", "Copy {name}", { name: entryTitle })} className={rowActionClass} disabled={maxEntries !== undefined && current.entries.length >= maxEntries} onClick={() => patch(duplicateStudioEffectEntry(current, entry.id))}>
                    <Copy className="size-3.5" aria-hidden />
                  </button>
                  <button type="button" aria-label={say("{name} 삭제", "Delete {name}", { name: entryTitle })} className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-10 min-w-10 text-bad pointer-coarse:min-h-11 pointer-coarse:min-w-11" })} onClick={() => patch(removeStudioAdjustmentEntry(current, entry.id))}>
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </div>
                <label className="flex min-h-11 items-center justify-between gap-2 text-xs text-fg-2">
                  {bt("불투명도", "Opacity")}
                  <span className="flex items-center gap-1">
                    <input type="number" min={0} max={100} step={1} value={Number(((entry.opacity ?? 1) * 100).toFixed(2))} aria-label={say("{name} 필터 {index} 불투명도", "Opacity of {name}, filter {index}", { name: entryTitle, index: index + 1 })} className="min-h-11 w-20 rounded border border-line bg-card px-2 text-right tabular-nums text-fg"
                      onChange={(event) => patch({ ...current, entries: current.entries.map((candidate) => candidate.id === entry.id ? { ...candidate, opacity: Number(event.target.value) / 100 } : candidate) })}
                    />
                    %
                  </span>
                </label>
                <div className="flex justify-end">
                  <button type="button" aria-label={say("{name} 초기값으로 재설정", "Reset {name}", { name: entryTitle })} title={bt("파라미터와 불투명도를 기본값으로 재설정", "Reset the settings and opacity")} className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-10 gap-1 px-2 text-xs pointer-coarse:min-h-11" })} onClick={() => patch(resetStudioEffectEntry(current, entry.id))}>
                    <RotateCcw className="size-3.5" aria-hidden />
                    {bt("초기값", "Reset")}
                  </button>
                </div>
                {entry.enabled ? (
                  <StudioSmartFilterControls
                    entry={entry}
                    onChange={(params) => patchEntryParams(entry.id, params)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
