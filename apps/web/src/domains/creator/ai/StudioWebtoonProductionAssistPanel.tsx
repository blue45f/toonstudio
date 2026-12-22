/**
 * 대본을 읽는 AI 도구 묶음.
 *
 * 한 줄 연출 메모, 연재 점검, 이 화로 만들기, 작화 지시를 차례로 놓고 같은 대본과 작가의 설정을 넘긴다.
 */
import { Film } from "lucide-react";
import { useMemo, type ReactElement } from "react";

import { SCENE_DIRECTION_GROUP } from "./studio-one-click-directions";
import { StudioCompetitorFullSuitePanel } from "./StudioCompetitorFullSuitePanel";
import { StudioEpisodeMaterialsPanel } from "./StudioEpisodeMaterialsPanel";
import { StudioOneClickDirectionBar } from "./StudioOneClickDirectionBar";
import { StudioWebtoonEpisodicDoctorPanel } from "./StudioWebtoonEpisodicDoctorPanel";
import { useAppendScriptNote } from "./use-append-script-line";

import type { WebtoonProductionAssistInput } from "./assist/assist-webtoon-production-schemas";
import type { CharacterRelationshipDynamicId, GenvasPosePresetId } from "./studio-webtoon-storyboard-pipeline";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioWebtoonProductionAssistPanelProps {
  readonly scriptInput: string;
  readonly storyGenre: string;
  readonly coreConflict: string;
  /** 작가가 고른 관계와 포즈. 고르지 않았으면 비운다. */
  readonly relationshipDynamic?: CharacterRelationshipDynamicId;
  readonly posePresetId?: GenvasPosePresetId;
  readonly targetLocale: "ko" | "en" | "ja" | "es";
  readonly artistLabel?: string;
  readonly triggerWord?: string;
  readonly onApplyScript: (nextScript: string) => void;
}

export function StudioWebtoonProductionAssistPanel({
  scriptInput,
  storyGenre,
  coreConflict,
  relationshipDynamic,
  posePresetId,
  targetLocale,
  artistLabel,
  triggerWord,
  onApplyScript,
}: StudioWebtoonProductionAssistPanelProps): ReactElement {
  const bt = useBilingual("StudioWebtoonProductionAssistPanel");
  const appendScriptNote = useAppendScriptNote(scriptInput, onApplyScript);
  const assistInput: WebtoonProductionAssistInput = useMemo(
    () => ({
      scriptText: scriptInput,
      genre: storyGenre,
      coreConflict,
      relationshipDynamic,
      posePresetId,
      targetLocale,
      artistLabel,
      triggerWord,
    }),
    [scriptInput, storyGenre, coreConflict, relationshipDynamic, posePresetId, targetLocale, artistLabel, triggerWord],
  );

  return (
    <div
      data-testid="studio-webtoon-production-assist-panel"
      className="flex flex-col gap-2 rounded-lg border border-accent bg-card p-2.5 text-xs"
    >
      <div data-testid="production-assist-header" className="[word-break:keep-all]">
        <p className="inline-flex items-center gap-1.5 font-bold text-fg">
          <Film size={13} className="shrink-0 text-accent" aria-hidden="true" />
          {bt("대본을 읽는 AI 도구", "AI tools that read your script")}
        </p>
        <p className="text-fg-3">
          {bt("대본 글만 읽고 제안해요. 그림은 보지 않아요.", "These read only your script text. They do not look at your drawings.")}
        </p>
      </div>

      <StudioOneClickDirectionBar group={SCENE_DIRECTION_GROUP} assistInput={assistInput} onAppendLine={appendScriptNote} />

      <StudioWebtoonEpisodicDoctorPanel
        assistInput={assistInput}
        onAppendDirectionLine={appendScriptNote}
        onChangeScript={onApplyScript}
      />

      <StudioEpisodeMaterialsPanel assistInput={assistInput} onAppendDirectionLine={appendScriptNote} />

      <StudioCompetitorFullSuitePanel assistInput={assistInput} onAppendDirectionLine={appendScriptNote} />
    </div>
  );
}
