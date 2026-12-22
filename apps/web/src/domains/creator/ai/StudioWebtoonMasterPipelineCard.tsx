/**
 * 콘티 탭의 제작 보조 도구를 한 자리에 모은 카드.
 *
 * 대본이 없을 때 쓰는 초안 만들기를 맨 앞에 두고, 예시와 참고 자료, 대본을 읽는 AI 도구, 이야기 편집기를 차례로 둔다.
 * 작가가 직접 고른 인물 관계는 AI 도구에도 넘긴다. 고르기 전에 보여 주는 첫 예시는 넘기지 않는다.
 */
import { BookOpen, Wand2 } from "lucide-react";
import { useId, useState, type ReactElement } from "react";

import { stripScriptNotes } from "./assist/script-cut-lines";
import { PANEL_CARD_CLASS } from "./studio-ai-super-suite-options";
import { StudioContiReferenceSection } from "./StudioContiReferenceSection";
import { StudioSerialScriptDraftSection } from "./StudioSerialScriptDraftSection";
import { StudioStoryWorkspace, type StudioStoryWorkspaceProps } from "./StudioStoryWorkspace";
import { StudioWebtoonProductionAssistPanel } from "./StudioWebtoonProductionAssistPanel";
import { useAppendScriptLine } from "./use-append-script-line";

import type { StoryboardArtistStyleBinding } from "./studio-ai-storyboard-director";
import type { CharacterRelationshipDynamicId, GenvasPosePresetId } from "./studio-webtoon-storyboard-pipeline";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface StudioWebtoonMasterPipelineCardProps extends Pick<StudioStoryWorkspaceProps, "workspaceId" | "onOpenScenes" | "onGenerateStory"> {
  readonly scriptInput: string;
  readonly storyGenre: string;
  readonly coreConflict: string;
  readonly creatorLevel: "aspiring" | "pro";
  readonly targetLocale: "ko" | "en" | "ja" | "es";
  readonly activeArtistStyle: StoryboardArtistStyleBinding | null;
  readonly onApplyScript: (nextScript: string) => void;
}

export function StudioWebtoonMasterPipelineCard({
  scriptInput,
  storyGenre,
  coreConflict,
  creatorLevel,
  targetLocale,
  activeArtistStyle,
  onApplyScript,
  workspaceId,
  onOpenScenes,
  onGenerateStory,
}: StudioWebtoonMasterPipelineCardProps): ReactElement {
  const bt = useBilingual("StudioWebtoonMasterPipelineCard");
  const [relationship, setRelationship] = useState<CharacterRelationshipDynamicId>();
  const [pose, setPose] = useState<GenvasPosePresetId>();
  const appendScriptLine = useAppendScriptLine(scriptInput, onApplyScript);
  const title = bt("웹툰 제작 보조 도구", "Webtoon production tools");
  const storyTitleId = useId();

  return (
    <section
      aria-label={title}
      data-testid="studio-webtoon-master-pipeline-card"
      className={cn(PANEL_CARD_CLASS, "gap-2.5 border-accent bg-panel")}
    >
      <p className="flex items-center gap-1.5 border-b border-line pb-2 text-xs font-bold text-fg [word-break:keep-all]">
        <Wand2 size={14} className="text-accent" aria-hidden="true" />
        {title}
      </p>

      <StudioSerialScriptDraftSection scriptInput={scriptInput} onApplyScript={onApplyScript} />

      <StudioContiReferenceSection
        scriptInput={scriptInput}
        storyGenre={storyGenre}
        coreConflict={coreConflict}
        creatorLevel={creatorLevel}
        targetLocale={targetLocale}
        activeArtistStyle={activeArtistStyle}
        relationship={relationship}
        onRelationshipChange={setRelationship}
        pose={pose}
        onPoseChange={setPose}
        onAppendLines={appendScriptLine}
      />

      <StudioWebtoonProductionAssistPanel
        scriptInput={scriptInput}
        storyGenre={storyGenre}
        coreConflict={coreConflict}
        relationshipDynamic={relationship}
        posePresetId={pose}
        targetLocale={targetLocale}
        artistLabel={activeArtistStyle?.artistLabel}
        triggerWord={activeArtistStyle?.triggerWord}
        onApplyScript={onApplyScript}
      />

      <section aria-labelledby={storyTitleId} className="flex flex-col gap-2 rounded-xl border border-line bg-card px-[12px] py-3 text-xs text-fg">
        <h4 id={storyTitleId} className="flex items-center gap-1.5 font-bold">
          <BookOpen size={14} className="shrink-0 text-accent" aria-hidden />
          {bt("이야기 쓰기", "Write the story")}
        </h4>
        <p className="leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt(
            "줄거리나 소설을 쓰고 컷으로 나눠 콘티 대본에 넣어요. PDF, DOCX, HTML, TXT 파일로 내려받을 수도 있어요.",
            "Write a synopsis or a novel, split it into cuts, and use them as the storyboard script. You can also download it as a PDF, DOCX, HTML, or TXT file.",
          )}
        </p>
        <StudioStoryWorkspace
          scriptInput={stripScriptNotes(scriptInput)}
          onApplyScript={onApplyScript}
          workspaceId={workspaceId}
          onOpenScenes={onOpenScenes}
          onGenerateStory={onGenerateStory}
        />
      </section>
    </section>
  );
}
