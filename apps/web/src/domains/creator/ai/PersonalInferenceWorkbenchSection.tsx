import { Cpu, Download, Link2 } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import type { AiStageCategory } from "./personal-inference-csv";
import { AI_STAGE_CATEGORIES, type AiStageAssistantCard } from "./personal-inference-stage-cards";

export interface PersonalInferenceWorkbenchSectionProps {
  readonly stageCategory: AiStageCategory;
  readonly visibleStageCards: readonly AiStageAssistantCard[];
  readonly copiedLink: boolean;
  readonly bt: (ko: string, en: string) => string;
  readonly onSelectStageCategory: (nextStage: AiStageCategory) => void;
  readonly onCopyWorkbenchLink: () => void;
  readonly onExportWorkbenchCsv: () => void;
}

/**
 * AI 창작 허브의 공정별 스마트 AI 보조 워크벤치 섹션.
 */
export function PersonalInferenceWorkbenchSection({
  stageCategory,
  visibleStageCards,
  copiedLink,
  bt,
  onSelectStageCategory,
  onCopyWorkbenchLink,
  onExportWorkbenchCsv,
}: PersonalInferenceWorkbenchSectionProps) {
  return (
    <section
      id="ai-stage-workbench"
      aria-labelledby="ai-stage-workbench-title"
      className="scroll-mt-24 rounded-3xl border border-line bg-card/75 p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-accent">
            <Cpu size={13} aria-hidden="true" />
            {bt("단계별 AI 보조 도구", "Smart AI assist by stage")}
          </p>
          <h2 id="ai-stage-workbench-title" className="mt-1 text-2xl font-bold tracking-[-0.03em] text-fg">
            {bt("공정별 스마트 AI 창작 보조 워크벤치", "Smart AI Assist Workbench by Creation Stage")}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={bt("창작 공정 필터", "Creation stage filter")} className="flex flex-wrap gap-1.5">
            {AI_STAGE_CATEGORIES.map((cat) => {
              const active = stageCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectStageCategory(cat.id)}
                  className={cn(
                    "min-h-11 min-w-11 rounded-full px-3.5 text-xs font-bold transition-colors",
                    active
                      ? "bg-accent text-on-accent"
                      : "bg-raised/70 text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {bt(cat.label.ko, cat.label.en)}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onCopyWorkbenchLink}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
          >
            <Link2 size={14} aria-hidden="true" />
            {copiedLink ? bt("공정 링크 복사됨", "Copied link") : bt("공정 링크 복사", "Copy stage link")}
          </button>
          <button
            type="button"
            onClick={onExportWorkbenchCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
          >
            <Download size={14} aria-hidden="true" />
            {bt("AI 공정표 CSV", "Export AI stage CSV")}
          </button>
        </div>
      </div>

      <ul className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {visibleStageCards.map((card) => (
          <li key={card.id} className="min-w-0">
            <article className="flex h-full flex-col justify-between rounded-2xl bg-raised/65 p-4 transition-colors hover:bg-raised">
              <div>
                <span
                  aria-hidden="true"
                  className="mb-3 block h-28 w-full rounded-xl bg-cover bg-center"
                  style={{ backgroundImage: `url(${card.image})` }}
                />
                <p className="text-xs font-bold uppercase tracking-wide text-accent">
                  {bt(card.badge.ko, card.badge.en)}
                </p>
                <h3 className="mt-1 text-base font-bold leading-snug text-fg">
                  {bt(card.title.ko, card.title.en)}
                </h3>
                <p className="mt-1.5 text-xs leading-5 text-fg-2">
                  {bt(card.description.ko, card.description.en)}
                </p>
              </div>
              <Link
                href={card.href}
                className="mt-3.5 inline-flex min-h-11 items-center gap-1 self-start rounded-xl bg-accent-soft/70 px-3 text-xs font-bold text-accent hover:bg-accent-soft"
              >
                {bt(card.cta.ko, card.cta.en)}
                <span aria-hidden="true">→</span>
              </Link>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
