import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { ArrowRight, ChevronDown, ChevronUp, Cpu, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { StudioToolArtwork, type StudioArtworkTool } from "../tool-artwork/StudioToolArtwork";
import {
  getStudioWasmDrawingToolsTelemetry,
  subscribeStudioWasmDrawingToolsTelemetry,
  type StudioWasmDrawingToolsTelemetry,
} from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";

import {
  STUDIO_QUICK_INTENT_CHIPS,
  STUDIO_WORKFLOW_LENSES,
  filterWorkflowByIntent,
  normalizeWorkflowIntentQuery,
  type StudioWorkflowLensId,
  type StudioWorkflowMatch,
  type StudioWorkflowStageId,
} from "./studio-intuitive-workflow-map";
import { StudioStageHandoffBar } from "./StudioStageHandoffBar";
import "./studio-intuitive-workflow.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioIntuitiveWorkflowBar", ko, en);

const STAGE_ART: Readonly<Record<StudioWorkflowStageId, StudioArtworkTool>> = {
  "easy-comic": "storyboard",
  "character-poser": "mannequin",
  "free-ai-runtime": "tools",
  "reader-growth": "bubble",
  "promo-motion": "animation",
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
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const firstTool = useRef<HTMLAnchorElement>(null);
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
  const visibleMatches = result.hasIntentQuery || showAllStages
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

  const clearSearch = () => {
    setIntentQuery("");
    input.current?.focus();
  };

  const handleSearchKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (event.key === "Escape" && intentQuery) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      return;
    }
    if (event.target !== input.current || !firstTool.current || event.repeat) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      firstTool.current.focus();
    } else if (event.key === "Enter" && result.hasIntentQuery) {
      event.preventDefault();
      firstTool.current.click();
    }
  };

  const renderTool = ({ stage, isRecommendedForLens }: StudioWorkflowMatch, index: number) => {
    const top = result.hasIntentQuery && index === 0;
    const titleId = `${id}-${stage.id}`;
    const lensCopy = stage.lensNote[lens];
    return (
      <li
        key={stage.id}
        data-workflow-stage={stage.id}
        data-workflow-step={stage.stepNumber}
        data-workflow-highlighted={isRecommendedForLens}
        data-workflow-top-intent={top}
        data-workflow-top-match={top ? stage.id : undefined}
        data-spectrum-domain={stage.tone}
        className="min-w-0 border-t border-line pt-1"
      >
        <Link
          ref={index === 0 ? firstTool : undefined}
          href={stage.primaryRoute.href}
          onKeyDown={handleSearchKey}
          data-workflow-launch={stage.id}
          data-workflow-top-match-link={top || undefined}
          aria-labelledby={titleId}
          aria-describedby={`${titleId}-goal`}
          className="studio-tool-finder__link min-h-11"
        >
          <StudioToolArtwork tool={STAGE_ART[stage.id]} variant="art" />
          <div className="min-w-0">
            <h3 id={titleId} className="flex flex-wrap items-center gap-x-2 text-base font-semibold leading-snug">
              {bi(stage.titleKo, stage.titleEn)}
              {top ? <span className="text-xs text-fg-2">{bi("추천", "Suggested")}</span> : null}
            </h3>
            <p id={`${titleId}-goal`} className="mt-1 text-sm leading-5 text-fg-2">
              {bi(stage.goalKo, stage.goalEn)}
            </p>
          </div>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
        <div className="flex flex-wrap items-start gap-x-4 px-2 text-sm text-fg-2">
          <details className="min-w-0">
            <summary onKeyDown={handleSearchKey} className="min-h-11 cursor-pointer content-center font-medium">
              {bi("사용 팁", "Tips")}
              <span className="sr-only"> · {bi(stage.titleKo, stage.titleEn)}</span>
            </summary>
            <p>{bi(lensCopy.ko, lensCopy.en)}</p>
            <ul className="flex flex-wrap gap-x-3 py-2 text-xs" aria-label={bi("핵심 기능", "Key capabilities")}>
              {bi(stage.capabilityChipsKo, stage.capabilityChipsEn).map((chip) => <li key={chip}>{chip}</li>)}
            </ul>
          </details>
          {stage.secondaryRoute ? (
            <Link
              href={stage.secondaryRoute.href}
              onKeyDown={handleSearchKey}
              data-workflow-secondary-launch={stage.id}
              className="inline-flex min-h-11 items-center gap-1 font-semibold hover:underline"
            >
              {bi(stage.secondaryRoute.labelKo, stage.secondaryRoute.labelEn)}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <section
      aria-labelledby={`${id}-heading`}
      data-studio-intuitive-workflow-bar="true"
      data-workflow-lens={lens}
      data-spectrum-domain="draw"
      data-ink="panel"
      className={cn(
        "studio-tool-finder atelier-surface-card ink-frame min-w-0 rounded-2xl border border-line bg-card p-4 [word-break:keep-all]",
        className,
      )}
    >
      <StudioStageHandoffBar currentStageId="main-studio" compact className="mb-4 border-b border-line pb-1" />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src="/images/section-studio-lobby.webp"
            alt=""
            width={160}
            height={90}
            loading="lazy"
            decoding="async"
            onError={(event) => { event.currentTarget.style.display = "none"; }}
            className="hidden aspect-video w-24 shrink-0 rounded-lg object-cover md:block"
          />
          <div className="min-w-0">
            <h2 id={`${id}-heading`} className="text-lg font-semibold text-fg">
              {bi("어떤 도구가 필요하세요?", "Find a tool")}
            </h2>
            <p className="mt-1 text-sm leading-5 text-fg-2">{bi(result.lens.summaryKo, result.lens.summaryEn)}</p>
          </div>
        </div>

        <div
          role="group"
          aria-label={bi("제작 숙련도 보기", "Workflow experience lens")}
          data-workflow-lens-switcher="true"
          className="inline-flex min-w-0 flex-wrap gap-1 rounded-xl bg-panel p-1"
        >
          {STUDIO_WORKFLOW_LENSES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === lens}
              data-workflow-lens-option={item.id}
              onClick={() => handleSelectLens(item.id)}
              className={cn(
                "min-h-11 min-w-11 rounded-lg px-2.5 text-sm font-semibold",
                item.id === lens ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              {bi(item.labelKo, item.labelEn)}
            </button>
          ))}
        </div>
      </div>

      <div role="search" aria-labelledby={`${id}-heading`}>
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-[1_1_17rem]">
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-2" />
            <input
              ref={input}
              type="text"
              enterKeyHint="go"
              onKeyDown={handleSearchKey}
              value={intentQuery}
              aria-label={bi("지금 하고 싶은 일 찾기", "Find what you want to make")}
              aria-controls={`${id}-results`}
              aria-keyshortcuts="ArrowDown Enter Escape"
              data-workflow-intent-input="true"
              onChange={(event) => setIntentQuery(event.target.value)}
              placeholder={bi("말풍선, 포즈, 더빙 검색", "Try bubbles, poses or dubbing")}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-card pl-10 pr-11 text-base text-fg placeholder:text-fg-2"
            />
            {intentQuery ? (
              <button
                type="button"
                aria-label={bi("제작 목표 검색어 지우기", "Clear workflow goal search")}
                onClick={clearSearch}
                onKeyDown={handleSearchKey}
                className="absolute right-0 top-1/2 inline-grid size-11 -translate-y-1/2 place-items-center rounded-lg text-fg-2 hover:text-fg"
              >
                <X size={17} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <div
            role="group"
            aria-label={bi("지금 하고 싶은 일 빠른 선택", "Quick workflow goals")}
            className="fx-swipe-snap-rail min-w-0 max-w-full items-center gap-1.5 pr-6"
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
                  onKeyDown={handleSearchKey}
                  className={cn(
                    "min-h-11 min-w-11 rounded-lg border px-2.5 text-sm font-medium",
                    selected ? "border-accent bg-accent-soft text-fg" : "border-line text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {bi(chip.labelKo, chip.labelEn)}
                </button>
              );
            })}
          </div>
        </div>

        <div id={`${id}-results`} className="mt-3">
          <p aria-live="polite" aria-atomic="true" className="text-sm font-semibold tabular-nums text-fg-2">
            {result.hasIntentQuery ? formatI18nTemplate(
              bi("검색 결과 {count}개", "Results · {count}"), { count: result.matches.length },
            ) : null}
            {result.hasIntentQuery && result.topMatch ? (
              <span className="sr-only"> · {bi("추천 도구", "Suggested tool")} · {bi(result.topMatch.stage.titleKo, result.topMatch.stage.titleEn)}</span>
            ) : null}
          </p>
          {visibleMatches.length > 0 ? (
            <ul aria-label={bi("작업 도구", "Tools")} data-workflow-ribbon="true" className="studio-tool-finder__results">
              {visibleMatches.map(renderTool)}
            </ul>
          ) : (
            <div
              data-workflow-empty-intent="true"
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-2"
            >
              <p className="min-w-0 text-sm leading-5 text-fg-2">
                {bi("검색어와 맞는 도구가 없어요. 말풍선이나 포즈처럼 짧은 단어로 찾아보세요.", "No matching tool. Try a word like bubble or pose.")}
              </p>
              <button
                type="button"
                onClick={() => { clearSearch(); setShowAllStages(true); }}
                onKeyDown={handleSearchKey}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
              >
                {bi("도구 모두 보기", "Show all tools")}
              </button>
            </div>
          )}
        </div>

        {!result.hasIntentQuery && result.lens.defaultVisibleCount < result.matches.length ? (
          <div className="flex justify-end">
            <button
              type="button"
              aria-controls={`${id}-results`}
              aria-expanded={showAllStages}
              data-workflow-expand-toggle="true"
              onClick={() => setShowAllStages((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold tabular-nums text-fg-2 hover:bg-raised hover:text-fg"
            >
              {showAllStages ? (
                <>{bi("추천 도구만 보기", "Show suggested tools only")}<ChevronUp size={14} aria-hidden="true" /></>
              ) : (
                <>
                  {formatI18nTemplate(bi("도구 {value0}개 더 보기", "Show {value0} more tools"), { value0: hiddenCount })}
                  <ChevronDown size={14} aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        ) : null}
      </div>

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
