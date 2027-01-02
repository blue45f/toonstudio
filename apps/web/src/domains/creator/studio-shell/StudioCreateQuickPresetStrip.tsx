import { ArrowRight, Check, ChevronDown, SlidersHorizontal } from "lucide-react";
import { Suspense, useCallback, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import { studioFormatPigmentDomain } from "../project/project-format-catalog";
import {
  STUDIO_GUIDED_GENRE_STARTERS,
  type GuidedGenreStarterSpec,
} from "./guided-flow/studio-guided-flow-catalog";
import { GuidedGenreStarterDiagram } from "./guided-flow/GuidedGenreStarterCards";
import { normalizeStudioProjectTitleDraft } from "./studio-project-title";
import {
  persistStudioFormatStarterBundle,
  resolveStudioFormatStarterBundle,
} from "./studio-workflow-stage-desk";

const StudioSmartAutofillAssistantCard = lazyRetry(
  () => import("../smart-form-autofill/StudioSmartAutofillAssistantCard"),
  "StudioSmartAutofillAssistantCard",
);

export type StudioCreateQuickPreset = GuidedGenreStarterSpec;

/**
 * 빠른 채우기 도우미가 넘기는 값의 구조(도우미 모듈을 정적으로 불러오지 않으려고 구조 타입으로 받는다).
 * 새 작품에는 사용자가 적은 한 줄(제목)과 장르·규격으로 고른 시작 구성만 쓴다. 나머지 칸은 저장하지 않는다.
 */
interface SmartAutofillAppliedPayload {
  readonly requiredValues: Readonly<Record<string, string>>;
  readonly genre: string | null;
  readonly targetPlatformSpec: string | null;
}

function resolveStarterForSmartAutofill(payload: {
  readonly genre: string | null;
  readonly targetPlatformSpec: string | null;
}): GuidedGenreStarterSpec {
  const spec = payload.targetPlatformSpec ?? "";
  const genre = payload.genre ?? "";
  if (spec.includes("컷툰") || genre.includes("일상")) {
    return STUDIO_GUIDED_GENRE_STARTERS[2] ?? STUDIO_GUIDED_GENRE_STARTERS[0];
  }
  if (spec.includes("단행본") || genre.includes("미스터리")) {
    return STUDIO_GUIDED_GENRE_STARTERS[3] ?? STUDIO_GUIDED_GENRE_STARTERS[0];
  }
  if (genre.includes("액션") || genre.includes("SF")) {
    return STUDIO_GUIDED_GENRE_STARTERS[1] ?? STUDIO_GUIDED_GENRE_STARTERS[0];
  }
  return STUDIO_GUIDED_GENRE_STARTERS[0];
}

export function StudioCreateQuickPresetStrip({
  activePresetId,
  onSelectPreset,
  onQuickStart,
  quickStartSummary,
  creating = false,
  quickStartLabel,
}: {
  readonly activePresetId: string | null;
  /** `titleOverride`가 있으면 예시 제목 대신 그 제목을 쓴다(빠른 채우기에서 사용자가 적은 한 줄). */
  readonly onSelectPreset: (preset: StudioCreateQuickPreset, titleOverride?: string) => void;
  readonly onQuickStart?: () => void;
  readonly quickStartSummary?: string;
  readonly creating?: boolean;
  readonly quickStartLabel?: string;
}) {
  const bt = useBilingual("StudioCreateQuickPresetStrip");
  const [autofillOpen, setAutofillOpen] = useState(false);
  const [autofillPresetId, setAutofillPresetId] = useState<string | null>(null);
  const activePreset = STUDIO_GUIDED_GENRE_STARTERS.find(
    (item) => item.quickPresetId === activePresetId,
  ) ?? null;
  const activeStarterBundle = activePreset
    ? resolveStudioFormatStarterBundle(activePreset.formatId)
    : null;

  // 호스트가 고른 시작 구성을 props(activePresetId)로 돌려줬을 때만 상태 줄을 보인다. 제목은 여기서 볼 수 없어
  // "넣었어요"라고 단정하지 않고 확인할 곳을 안내한다.
  const autofillStarter =
    autofillPresetId !== null && autofillPresetId === activePresetId ? activePreset : null;

  const handleSmartAutofillApply = useCallback(
    (payload: SmartAutofillAppliedPayload) => {
      const starter = resolveStarterForSmartAutofill(payload);
      const title = normalizeStudioProjectTitleDraft(payload.requiredValues.workPrompt);
      setAutofillPresetId(starter.quickPresetId);
      persistStudioFormatStarterBundle(starter.formatId);
      if (title) onSelectPreset(starter, title);
      else onSelectPreset(starter);
    },
    [onSelectPreset],
  );

  return (
    <section
      aria-label={bt("장르 예시", "Genre examples")}
      data-testid="studio-create-quick-presets"
      className="mt-2 px-4 pb-4 sm:px-5 sm:pb-5"
    >
      <p className="text-sm text-fg-2 [word-break:keep-all]">
        {bt(
          "예시를 고르면 판형·시작 단계·가제가 채워져요. 아래에서 언제든 바꿀 수 있어요.",
          "Pick an example to fill in the format, starting step, and working title. You can change them below anytime.",
        )}
      </p>

      <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {STUDIO_GUIDED_GENRE_STARTERS.map((preset) => {
          const active = activePresetId === preset.quickPresetId;
          return (
            <button
              key={preset.quickPresetId}
              type="button"
              aria-pressed={active}
              data-testid={`studio-quick-preset-${preset.quickPresetId}`}
              data-format-pigment={studioFormatPigmentDomain(preset.formatId)}
              onClick={() => {
                setAutofillPresetId(null);
                persistStudioFormatStarterBundle(preset.formatId);
                onSelectPreset(preset);
              }}
              className={cn(
                "studio-create-preset-tile flex min-h-11 flex-col overflow-hidden rounded-xl border text-left transition-[border-color,background-color] duration-150 motion-reduce:transition-none",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                active ? "is-active border-fg-2 bg-raised" : "border-line bg-card hover:border-line-strong hover:bg-raised",
              )}
            >
              <GuidedGenreStarterDiagram formatId={preset.formatId} className="w-full border-b border-line" />
              <span className="flex flex-1 flex-col justify-between p-3">
                <span>
                  <span className="block text-xs font-medium text-fg-3">{bt(preset.badgeKo, preset.badgeEn)}</span>
                  <strong className="mt-1 block text-sm font-semibold text-fg [word-break:keep-all]">
                    {bt(preset.titleKo, preset.titleEn)}
                  </strong>
                  <span className="mt-1 line-clamp-2 block text-xs leading-5 text-fg-2 [word-break:keep-all]">
                    {bt(preset.descKo, preset.descEn)}
                  </span>
                </span>
                {active ? (
                  <span className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-fg">
                    <Check size={14} aria-hidden="true" />
                    {bt("이 구성으로 채움", "Preset applied")}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {activePreset && onQuickStart ? (
        <div
          data-testid="studio-quick-preset-launch-bar"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3"
        >
          <div className="min-w-0">
            <strong className="block text-sm font-semibold text-fg [word-break:keep-all]">
              {bt(
                `${activePreset.titleKo} 구성이 준비됐어요`,
                `${activePreset.titleEn} preset is ready`,
              )}
            </strong>
            {activeStarterBundle ? (
              <span
                data-testid="studio-quick-preset-starter-summary"
                title={quickStartSummary}
                className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]"
              >
                {bt(activeStarterBundle.summaryKo, activeStarterBundle.summaryEn)}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            disabled={creating}
            data-testid="studio-quick-preset-start-now"
            onClick={onQuickStart}
            className={buttonClass({ variant: "outline", className: "min-h-11 shrink-0 gap-2" })}
          >
            {quickStartLabel ?? bt("이 프리셋으로 바로 시작", "Start right away with preset")}
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div
        data-testid="studio-smart-autofill-disclosure"
        className="mt-3 border-t border-line pt-3"
      >
        <button
          type="button"
          data-testid="studio-smart-autofill-summary"
          aria-expanded={autofillOpen}
          onClick={() => setAutofillOpen((current) => !current)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
            <span>
              {bt("작품 설명 한 줄로 채우기", "Fill in from a one-line description")}
            </span>
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className={cn("shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none", autofillOpen && "rotate-180")}
          />
        </button>
        {autofillOpen ? (
          <div className="mt-3">
            <Suspense
              fallback={
                <div
                  role="status"
                  className="rounded-lg border border-line bg-panel p-4 text-xs font-semibold text-fg-2"
                >
                  {bt(
                    "채우기 도우미를 불러오는 중이에요…",
                    "Loading the fill-in helper…",
                  )}
                </div>
              }
            >
              <StudioSmartAutofillAssistantCard
                initialWorkflowId="project-create"
                availableWorkflowIds={["project-create"]}
                onApplyRecommendation={handleSmartAutofillApply}
              />
            </Suspense>
            <p
              role="status"
              data-testid="studio-smart-autofill-applied"
              className="mt-2 text-xs font-semibold text-fg-2 empty:hidden [word-break:keep-all]"
            >
              {autofillStarter
                ? bt(
                    `‘${autofillStarter.titleKo}’ 시작 구성을 골랐어요. 2단계 프로젝트 이름 칸에서 확인하세요.`,
                    `Picked the "${autofillStarter.titleEn}" starter. Check the project name in step 2.`,
                  )
                : null}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
