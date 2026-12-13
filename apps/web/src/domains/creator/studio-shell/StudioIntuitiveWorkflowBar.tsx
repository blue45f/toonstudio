import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Cpu,
  LayoutGrid,
  MessageSquareText,
  PersonStanding,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent, type KeyboardEvent } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  getStudioWasmDrawingToolsTelemetry,
  subscribeStudioWasmDrawingToolsTelemetry,
  type StudioWasmDrawingToolsTelemetry,
} from "../wasm64-runtime-bridge/studio-wasm64-drawing-tools-bridge";

import {
  STUDIO_QUICK_INTENT_CHIPS,
  STUDIO_WORKFLOW_LENSES,
  filterWorkflowByIntent,
  normalizeWorkflowIntentQuery,
  type StudioWorkflowLensId,
  type StudioWorkflowStage,
  type StudioWorkflowStageId,
} from "./studio-intuitive-workflow-map";
import { StudioStageHandoffBar } from "./StudioStageHandoffBar";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioIntuitiveWorkflowBar", ko, en);

const STAGE_ICONS: Readonly<Record<StudioWorkflowStageId, LucideIcon>> = {
  "easy-comic": LayoutGrid,
  "character-poser": PersonStanding,
  "free-ai-runtime": Cpu,
  "reader-growth": MessageSquareText,
  "promo-motion": Clapperboard,
};

export interface StudioIntuitiveWorkflowBarProps {
  readonly defaultLens?: StudioWorkflowLensId;
  readonly className?: string;
}

/** 내 작업에서 찾는 제작 순서와 선택 도구. 검색어와 보기 설정은 이 화면에만 남긴다. */
export function StudioIntuitiveWorkflowBar({
  defaultLens = "beginner",
  className,
}: StudioIntuitiveWorkflowBarProps) {
  useBilingualI18nRevision();
  const [lens, setLens] = useState<StudioWorkflowLensId>(defaultLens);
  const [intentQuery, setIntentQuery] = useState("");
  const [showAllStages, setShowAllStages] = useState(defaultLens === "pro");
  const [wasmTelemetry, setWasmTelemetry] = useState<StudioWasmDrawingToolsTelemetry>(() =>
    getStudioWasmDrawingToolsTelemetry(),
  );

  useEffect(() => {
    setWasmTelemetry(getStudioWasmDrawingToolsTelemetry());
    return subscribeStudioWasmDrawingToolsTelemetry((next) => {
      setWasmTelemetry(next);
    });
  }, []);

  const wasmReadyActive = wasmTelemetry.enabled && wasmTelemetry.wasmReady;
  const wasmMemory64Active =
    wasmReadyActive && wasmTelemetry.memory64Active && wasmTelemetry.addressBits === 64;
  const wasmStatusLabel = wasmMemory64Active
    ? bi("대용량 고속 엔진 켜짐", "High-Capacity Engine Active")
    : wasmReadyActive
      ? bi("고속 엔진 켜짐", "Fast Engine Active")
      : bi("엔진 예열 중", "Warming Engine");

  const result = useMemo(() => filterWorkflowByIntent(intentQuery, lens), [intentQuery, lens]);
  const normalizedInput = result.normalizedQuery;
  const isShowingAll = result.hasIntentQuery || showAllStages || result.lens.defaultVisibleCount >= result.matches.length;
  const visibleMatches = isShowingAll
    ? result.matches
    : result.matches.slice(0, result.lens.defaultVisibleCount);
  const hiddenCount = Math.max(0, result.matches.length - visibleMatches.length);

  const handleSelectLens = (nextLens: StudioWorkflowLensId) => {
    setLens(nextLens);
    setShowAllStages(nextLens === "pro");
  };

  const handleToggleIntentChip = (chipQuery: string) => {
    const normalizedChip = normalizeWorkflowIntentQuery(chipQuery);
    setIntentQuery((current) =>
      normalizeWorkflowIntentQuery(current) === normalizedChip ? "" : chipQuery,
    );
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    setIntentQuery(event.target.value);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && intentQuery.length > 0) {
      event.stopPropagation();
      setIntentQuery("");
    }
  };

  const renderStageCard = (
    stage: StudioWorkflowStage,
    highlighted: boolean,
    isTopIntent: boolean,
  ) => {
    const Icon = STAGE_ICONS[stage.id];
    const lensCopy = stage.lensNote[lens];
    const chips = bi(stage.capabilityChipsKo, stage.capabilityChipsEn);
    return (
      <li
        key={stage.id}
        data-workflow-stage={stage.id}
        data-workflow-step={stage.stepNumber}
        data-workflow-highlighted={highlighted ? "true" : "false"}
        data-workflow-top-intent={isTopIntent ? "true" : "false"}
        data-spectrum-domain={stage.tone}
        className={cn(
          "ink-frame flex min-w-0 flex-col justify-between gap-3 rounded-xl border p-4 transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none",
          isTopIntent
            ? "border-accent bg-accent-soft/35"
            : highlighted
              ? "atelier-surface-card border-line-strong bg-card"
              : "atelier-surface-card border-line bg-card/90 hover:border-line-strong",
        )}
      >
        <div className="min-w-0 space-y-2">
          <span className={cn(
            "inline-grid size-9 place-items-center rounded-lg",
            isTopIntent ? "bg-accent text-on-accent" : "bg-accent-soft/50 text-accent",
          )} aria-hidden="true">
            <Icon size={19} strokeWidth={1.7} />
          </span>

          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-snug text-fg [word-break:keep-all]">
              {bi(stage.titleKo, stage.titleEn)}
            </h3>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {bi(stage.goalKo, stage.goalEn)}
            </p>
          </div>

          <details className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
            <summary className="min-h-11 cursor-pointer content-center font-medium focus-visible:outline-offset-2">
              {bi("사용 팁", "Tips")}
            </summary>
            <p>{bi(lensCopy.ko, lensCopy.en)}</p>
            <ul className="flex flex-wrap gap-1 pt-0.5" aria-label={bi("핵심 기능", "Key capabilities")}>
              {chips.map((chip) => (
                <li
                  key={chip}
                  className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs text-fg-2 [word-break:keep-all]"
                >
                  {chip}
                </li>
              ))}
            </ul>
          </details>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5 pt-1">
          <Link
            href={stage.primaryRoute.href}
            data-workflow-launch={stage.id}
            className={buttonClass({
              variant: isTopIntent ? "solid" : "outline",
              size: "sm",
              className:
                "min-h-11 w-full min-w-0 justify-between whitespace-normal rounded-lg px-3 text-left text-xs font-semibold [word-break:keep-all]",
            })}
          >
            <span className="min-w-0 break-words">
              {bi(stage.primaryRoute.labelKo, stage.primaryRoute.labelEn)}
            </span>
            <ArrowRight size={14} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
          </Link>
          {stage.secondaryRoute ? (
            <Link
              href={stage.secondaryRoute.href}
              data-workflow-secondary-launch={stage.id}
              className="inline-flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-[background-color,border-color,color] duration-150 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transition-none [word-break:keep-all]"
            >
              <span className="min-w-0 break-words">
                {bi(stage.secondaryRoute.labelKo, stage.secondaryRoute.labelEn)}
              </span>
              <ArrowRight size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <section
      aria-labelledby="studio-intuitive-workflow-heading"
      data-studio-intuitive-workflow-bar="true"
      data-workflow-lens={lens}
      data-spectrum-domain="draw"
      data-ink="panel"
      className={cn(
        "atelier-surface-card ink-frame min-w-0 rounded-2xl border border-line bg-card p-4 sm:p-5",
        className,
      )}
    >
      <StudioStageHandoffBar currentStageId="main-studio" compact className="mb-5 border-b border-line pb-4" />
      <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            aria-hidden="true"
            className="ink-cover ink-frame ink-sheen hidden aspect-[16/9] w-40 shrink-0 overflow-hidden rounded-xl border border-line bg-panel sm:block"
          >
            <img
              src="/images/section-studio-lobby.webp"
              alt=""
              width={160}
              height={90}
              decoding="async"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <h2
              id="studio-intuitive-workflow-heading"
              className="text-base font-semibold tracking-[-0.015em] text-fg [text-wrap:balance] [word-break:keep-all]"
            >
              {bi("어떤 도구가 필요하세요?", "Find a tool")}
            </h2>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {bi(result.lens.summaryKo, result.lens.summaryEn)}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={bi("제작 숙련도 보기", "Workflow experience lens")}
            data-workflow-lens-switcher="true"
            className="inline-flex max-w-full shrink-0 flex-wrap items-center gap-1 rounded-xl border border-line bg-panel p-1"
          >
            {STUDIO_WORKFLOW_LENSES.map((item) => {
              const active = item.id === lens;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  data-workflow-lens-option={item.id}
                  onClick={() => handleSelectLens(item.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center justify-center rounded-lg px-3.5 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transform-none motion-reduce:transition-none [word-break:keep-all]",
                    active
                      ? "bg-accent text-on-accent"
                      : "text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {bi(item.labelKo, item.labelEn)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-4 flex min-w-0 flex-col gap-2.5 border-t border-line pt-4">
        <div className="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-center">
          <label className="relative block min-w-0 flex-1 lg:max-w-sm">
            <Search
              size={15}
              strokeWidth={1.7}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3"
            />
            <span className="sr-only">{bi("지금 하고 싶은 일 찾기", "Find what you want to make")}</span>
            <input
              type="text"
              value={intentQuery}
              data-workflow-intent-input="true"
              onChange={handleInputChange}
              onKeyDown={handleInputKeyDown}
              placeholder={bi(
              "말풍선, 포즈, 더빙 검색",
              "Try bubbles, poses or dubbing",
              )}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-card pl-9 pr-10 text-xs text-fg outline-none transition-[border-color,background-color] duration-150 placeholder:text-fg-3 focus:border-accent motion-reduce:transition-none"
            />
            {intentQuery.length > 0 ? (
              <button
                type="button"
                aria-label={bi("제작 목표 검색어 지우기", "Clear workflow goal search")}
                onClick={() => setIntentQuery("")}
                className="absolute right-0 top-1/2 inline-grid size-11 -translate-y-1/2 place-items-center rounded-lg text-fg-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80"
              >
                <X size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ) : null}
          </label>

          <div
            role="group"
            aria-label={bi("지금 하고 싶은 일 빠른 선택", "Quick workflow goals")}
            className="fx-swipe-snap-rail min-w-0 flex-1 items-center gap-1.5 pr-6"
          >
            {STUDIO_QUICK_INTENT_CHIPS.map((chip) => {
            const query = bi(chip.query, chip.labelEn);
            const selected = normalizedInput === normalizeWorkflowIntentQuery(query);
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={selected}
                  data-workflow-intent-chip={chip.id}
                onClick={() => handleToggleIntentChip(query)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-medium transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transform-none motion-reduce:transition-none [word-break:keep-all]",
                    selected
                      ? "border-accent bg-accent-soft text-fg font-semibold"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
                  )}
                >
                  {bi(chip.labelKo, chip.labelEn)}
                </button>
              );
            })}
          </div>
        </div>

        {result.hasIntentQuery && result.topMatch ? (
          <div
            aria-live="polite"
            data-workflow-top-match={result.topMatch.stage.id}
            className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent-soft/25 px-3.5 py-2.5"
          >
            <p className="min-w-0 text-xs leading-5 text-fg [word-break:keep-all]">
              <span className="font-semibold text-accent">
                {bi("추천 도구", "Suggested tool")}
              </span>
              {" · "}
              <span className="font-semibold">
                {bi(result.topMatch.stage.titleKo, result.topMatch.stage.titleEn)}
              </span>
            </p>
            <Link
              href={result.topMatch.stage.primaryRoute.href}
              data-workflow-top-match-link="true"
              className={buttonClass({
                variant: "solid",
                size: "sm",
                className: "min-h-11 shrink-0 rounded-lg px-3.5 text-xs font-semibold [word-break:keep-all]",
              })}
            >
              <span>
                {bi(
                  result.topMatch.stage.primaryRoute.labelKo,
                  result.topMatch.stage.primaryRoute.labelEn,
                )}
              </span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </div>

      {visibleMatches.length > 0 ? (
        <ul
          aria-label={bi("작업 도구", "Tools")}
          data-workflow-ribbon="true"
          data-ink-stagger="panel"
          className={cn(
            "mt-4 grid min-w-0 gap-3",
            visibleMatches.length <= 3
              ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5",
          )}
        >
          {visibleMatches.map((match) =>
            renderStageCard(
              match.stage,
              match.isRecommendedForLens,
              result.hasIntentQuery && result.topMatch?.stage.id === match.stage.id,
            ),
          )}
        </ul>
      ) : (
        <div
          aria-live="polite"
          data-workflow-empty-intent="true"
          className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-card px-4 py-3.5"
        >
          <p className="min-w-0 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {bi(
              "검색어와 맞는 도구가 없어요. 말풍선이나 포즈처럼 짧은 단어로 찾아보세요.",
              "No matching tool. Try a word like bubble or pose.",
            )}
          </p>
          <button
            type="button"
            onClick={() => { setIntentQuery(""); setShowAllStages(true); }}
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "min-h-11 shrink-0 rounded-lg px-3.5 text-xs font-semibold",
            })}
          >
            {bi("도구 모두 보기", "Show all tools")}
          </button>
        </div>
      )}

      {!result.hasIntentQuery && result.lens.defaultVisibleCount < result.matches.length ? (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            aria-expanded={showAllStages}
            data-workflow-expand-toggle="true"
            onClick={() => setShowAllStages((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3.5 text-xs font-semibold text-fg-2 transition-[background-color,border-color,color] duration-150 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transition-none tabular-nums [word-break:keep-all]"
          >
            {showAllStages ? (
              <>
                <span>
                  {bi("추천 도구만 보기", "Show suggested tools only")}
                </span>
                <ChevronUp size={14} strokeWidth={1.8} aria-hidden="true" />
              </>
            ) : (
              <>
                <span>
                  {formatI18nTemplate(
                    String(bi("도구 {value0}개 더 보기", "Show {value0} more tools")),
                    { value0: hiddenCount },
                  )}
                </span>
                <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      ) : null}

      <details className="mt-3 border-t border-line text-xs text-fg-2">
        <summary className="min-h-11 cursor-pointer content-center font-medium focus-visible:outline-offset-2">
          {bi("실행 정보", "Performance details")}
        </summary>
          <div
            data-studio-wasm-telemetry-chip="true"
            data-wasm-ready={wasmReadyActive ? "true" : "false"}
            data-wasm-address-bits={String(wasmTelemetry.addressBits)}
            data-wasm-memory64={wasmMemory64Active ? "true" : "false"}
            className={cn(
              "inline-flex min-h-11 max-w-full shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold tabular-nums [word-break:keep-all]",
              wasmMemory64Active
                ? "border-accent/50 bg-accent-soft/25 text-fg"
                : wasmReadyActive
                  ? "border-line-strong bg-panel text-fg"
                  : "border-line bg-panel text-fg-2",
            )}
          >
            <Cpu
              size={14}
              strokeWidth={1.7}
              aria-hidden="true"
              className={wasmMemory64Active ? "shrink-0 text-accent" : "shrink-0 text-fg-3"}
            />
            <span>{wasmStatusLabel}</span>
            <span aria-hidden="true" className="text-fg-3">·</span>
            <span data-studio-wasm-exec-count={wasmTelemetry.wasmExecCount} className="text-fg-2 tabular-nums">
              {formatI18nTemplate(String(bi("{value0}회", "{value0} runs")), {
                value0: wasmTelemetry.wasmExecCount.toLocaleString("en-US"),
              })}
            </span>
          </div>
      </details>
    </section>
  );
}
