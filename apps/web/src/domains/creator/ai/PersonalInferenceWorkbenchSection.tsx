import { Download, Link2 } from "lucide-react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureTile } from "@/shared/components/scene/PictureTile";

import type { AiStageCategory } from "./personal-inference-csv";
import { AI_STAGE_CARDS, AI_STAGE_CATEGORIES, type AiStageAssistantCard } from "./personal-inference-stage-cards";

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
  const current = AI_STAGE_CATEGORIES.find((item) => item.id === stageCategory);
  return (
    <section id="ai-stage-workbench" aria-labelledby="ai-stage-workbench-title" className="scroll-mt-24">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 id="ai-stage-workbench-title" className="mr-auto text-xl font-bold text-fg">
          {bt("단계별 AI 도구", "AI tools by stage")}
        </h2>
        <MoreMenu
          label={bt(`${current?.label.ko ?? "전체"}, 창작 공정 필터`, `${current?.label.en ?? "All"}, creation stage filter`)}
          text={current ? bt(current.label.ko, current.label.en) : bt("전체", "All")}
          items={AI_STAGE_CATEGORIES.map((item) => ({
            id: item.id,
            label: bt(item.label.ko, item.label.en),
            active: item.id === stageCategory,
            onSelect: () => onSelectStageCategory(item.id),
          }))}
        />
        <MoreMenu
          label={bt("공정 더보기", "More for stages")}
          items={[
            { id: "copy", label: copiedLink ? bt("공정 링크 복사됨", "Copied link") : bt("공정 링크 복사", "Copy stage link"), icon: Link2, onSelect: onCopyWorkbenchLink },
            { id: "csv", label: bt("AI 공정표 CSV", "Export AI stage CSV"), icon: Download, onSelect: onExportWorkbenchCsv },
          ]}
        />
        <span role="status" className="sr-only">{copiedLink ? bt("공정 링크를 복사했어요.", "Stage link copied.") : ""}</span>
      </div>

      <ul className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-3">
        {visibleStageCards.map((card) => (
          <li key={card.id} className="min-w-0">
            <PictureTile
              label={bt(card.short.ko, card.short.en)}
              art={<img src={card.image} alt="" width={480} height={480} loading="lazy" decoding="async" />}
              to={card.href}
              description={`${bt(card.description.ko, card.description.en)} ${bt(card.cta.ko, card.cta.en)}`}
            />
          </li>
        ))}
      </ul>
      <PageExtra>
        <dl className="m-0 grid gap-2">
          {AI_STAGE_CARDS.map((card) => (
            <div key={card.id}>
              <dt className="font-bold text-fg">{bt(card.short.ko, card.short.en)}</dt>
              <dd className="m-0">{bt(card.title.ko, card.title.en)}. {bt(card.description.ko, card.description.en)}</dd>
            </div>
          ))}
        </dl>
      </PageExtra>
    </section>
  );
}
