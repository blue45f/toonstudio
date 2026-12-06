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
  Clock,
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

/**
 * `/studio` 내 작업 첫 화면의 전 공정 직관적 제작 마법사 & 숙련도 모드 바.
 *
 * - 처음 시작·빠른 제작·전문가 3가지 렌즈로 5단계 제작 공정의 우선순위와 밀도를 조절한다.
 * - 평어 제작 의도 검색·칩으로 원하는 다음 단계를 1클릭으로 바로 연다.
 * - 브라우저 저장소(localStorage)에 임의 키를 기록하지 않고 순수 세션 상태로 동작한다.
 */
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
    ? bi("Rust WASM64 64-bit 활성", "Rust WASM64 64-bit Active")
    : wasmReadyActive
      ? bi("WASM32 가속", "WASM32 Accelerated")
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
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  "inline-grid size-6 shrink-0 place-items-center rounded-md border text-xs font-semibold tabular-nums",
                  isTopIntent
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg-2",
                )}
              >
                {stage.stepNumber}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-fg-3 tabular-nums">
                <Clock size={12} strokeWidth={1.7} aria-hidden="true" />
                <span>{bi(stage.estimatedTimeKo, stage.estimatedTimeEn)}</span>
              </span>
            </span>
            <span
              className="grid size-7 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-2"
              aria-hidden="true"
            >
              <Icon size={15} strokeWidth={1.7} />
            </span>
          </div>

          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-snug text-fg [word-break:keep-all]">
              {bi(stage.titleKo, stage.titleEn)}
            </h3>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {bi(stage.goalKo, stage.goalEn)}
            </p>
            <p className="mt-1 text-xs leading-5 text-fg-3 [word-break:keep-all]">
              {bi(lensCopy.ko, lensCopy.en)}
            </p>
          </div>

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
              {bi("전 공정 한눈에 시작하기", "Start any production step")}
            </h2>
            <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
              {bi(result.lens.summaryKo, result.lens.summaryEn)}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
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
                "지금 하고 싶은 일 (예: 그림 없이 시작, 포즈 잡기, 말풍선, 무료 AI, 예고편)",
                "What do you want to make? (e.g. pose, bubbles, free AI, trailer)",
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
              const selected = normalizedInput === normalizeWorkflowIntentQuery(chip.query);
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={selected}
                  data-workflow-intent-chip={chip.id}
                  onClick={() => handleToggleIntentChip(chip.query)}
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
                {formatI18nTemplate(
                  String(bi("{value0}단계 바로 추천", "Step {value0} recommended")),
                  { value0: result.topMatch.stage.stepNumber },
                )}
              </span>
              {" · "}
              <span className="font-semibold">
                {bi(result.topMatch.stage.titleKo, result.topMatch.stage.titleEn)}
              </span>
              <span className="ml-1.5 text-fg-2 tabular-nums">
                ({bi(result.topMatch.stage.estimatedTimeKo, result.topMatch.stage.estimatedTimeEn)})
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
        <ol
          aria-label={bi("전 공정 단계 바로가기", "End-to-end production workflow steps")}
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
        </ol>
      ) : (
        <div
          aria-live="polite"
          data-workflow-empty-intent="true"
          className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-card px-4 py-3.5"
        >
          <p className="min-w-0 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {bi(
              "입력한 표현과 바로 연결되는 공정을 찾지 못했어요. 필터를 초기화해 전체 5단계를 확인해 보세요.",
              "No workflow step matched that query. Clear the filter to browse all five steps.",
            )}
          </p>
          <button
            type="button"
            onClick={() => setIntentQuery("")}
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "min-h-11 shrink-0 rounded-lg px-3.5 text-xs font-semibold",
            })}
          >
            {bi("전체 5단계 보기", "Show all 5 steps")}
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
                  {formatI18nTemplate(
                    String(bi("핵심 {value0}단계만 보기", "Show top {value0} steps")),
                    { value0: result.lens.defaultVisibleCount },
                  )}
                </span>
                <ChevronUp size={14} strokeWidth={1.8} aria-hidden="true" />
              </>
            ) : (
              <>
                <span>
                  {formatI18nTemplate(
                    String(bi("나머지 {value0}단계 더 보기 (총 {value1}단계)", "Show {value0} more steps ({value1} total)")),
                    { value0: hiddenCount, value1: result.matches.length },
                  )}
                </span>
                <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      ) : null}

      <StudioStageHandoffBar currentStageId="main-studio" compact className="mt-4" />
    </section>
  );
}
