/**
 * 대사 일괄 패널 상단에서 회차 전체 스토리 에디터(StudioStoryEditorSurface),
 * 식자 전 말풍선 핏 사전 점검(StudioDialogueBubbleFitSection),
 * 다국어 번역 길이 예산(StudioDialogueLengthBudgetSection),
 * 캐릭터 말투 지문 점검(StudioDialogueVoiceSection)을 접이식으로 여는 런처 바.
 */
import { AudioLines, BookOpenText, Gauge, Globe, ScanText } from "lucide-react";
import { useMemo, useRef, useState, type ReactElement } from "react";

import type { StudioStoryBibleNarrative } from "../planning/studio-character-profile";
import type { StudioStoryBible } from "../planning/story-bible";
import { StudioDialogueBubbleFitSection } from "./StudioDialogueBubbleFitSection";
import { StudioDialogueHealthSection } from "./StudioDialogueHealthSection";
import { StudioDialogueLengthBudgetSection } from "./StudioDialogueLengthBudgetSection";
import { StudioDialogueVoiceSection } from "./StudioDialogueVoiceSection";
import { StudioStoryEditorSurface } from "./StudioStoryEditorSurface";
import { collectDialogueItems, type DialoguePageLike } from "./studio-dialogue-batch";
import { previewDialogueBubbleFit } from "./studio-dialogue-bubble-fit";
import { analyzeDialogueHealth } from "./studio-dialogue-health";
import { previewDialogueLengthBudget } from "./studio-dialogue-length-budget";
import {
  applyStoryEditorDrafts,
  type StoryEditorApplyResult,
  type StoryEditorDraft,
} from "./studio-story-editor";

export interface StudioStoryEditorLauncherBarProps {
  readonly pages: readonly DialoguePageLike[];
  readonly currentPageId: string;
  readonly selectedId: string | null;
  readonly characterSheets?: {
    readonly bible: StudioStoryBible;
    readonly narrative: StudioStoryBibleNarrative;
  } | null;
  readonly onSelectElement: (pageId: string, elId: string) => void;
  readonly onPatchText: (pageId: string, elId: string, text: string) => void;
  readonly onSplitText?: (pageId: string, elId: string, text: string, offset: number) => void;
  readonly onMergeWithNext?: (pageId: string, elId: string, text: string) => void;
  readonly onTransferElement?: (
    pageId: string,
    elId: string,
    targetPageId: string,
    mode: "move" | "copy",
    text: string,
  ) => void;
}

export function StudioStoryEditorLauncherBar({
  pages,
  currentPageId,
  selectedId,
  characterSheets,
  onSelectElement,
  onPatchText,
  onSplitText,
  onMergeWithNext,
  onTransferElement,
}: StudioStoryEditorLauncherBarProps): ReactElement {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [bubbleFitOpen, setBubbleFitOpen] = useState(false);
  const [lengthBudgetOpen, setLengthBudgetOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);

  const fitResult = useMemo(
    () => (bubbleFitOpen ? previewDialogueBubbleFit(pages) : null),
    [bubbleFitOpen, pages],
  );
  const budgetResult = useMemo(
    () => (lengthBudgetOpen ? previewDialogueLengthBudget(pages) : null),
    [lengthBudgetOpen, pages],
  );
  const voiceItems = useMemo(
    () => (voiceOpen ? collectDialogueItems(pages) : []),
    [voiceOpen, pages],
  );
  const healthReport = useMemo(
    () => (healthOpen ? analyzeDialogueHealth(collectDialogueItems(pages)) : null),
    [healthOpen, pages],
  );
  const voiceCharacters = useMemo(
    () =>
      (characterSheets?.bible.characters ?? []).map((character) => ({
        id: character.id,
        name: character.name,
      })),
    [characterSheets],
  );

  const handleSaveDrafts = (drafts: readonly StoryEditorDraft[]): StoryEditorApplyResult => {
    const result = applyStoryEditorDrafts(pages, drafts);
    for (const draft of result.applied) {
      onPatchText(draft.pageId, draft.elementId, draft.text);
    }
    return result;
  };

  return (
    <div className="space-y-1.5 border-b border-line/60 px-3 py-2 [word-break:keep-all]">
      <details ref={detailsRef} className="group">
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-accent/35 bg-accent-soft/35 px-2.5 text-xs font-semibold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-accent-soft/60 active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <BookOpenText size={14} className="text-accent" aria-hidden />
            <span>회차 전체 스토리 에디터 (초안 일괄 저장 · 맞춤법 검수)</span>
          </span>
          <span className="tabular-nums text-xs text-fg-3">{pages.length}페이지</span>
        </summary>
        <div className="mt-2 max-h-96 overflow-y-auto overscroll-contain rounded-xl border border-line bg-canvas p-2 shadow-sm">
          <StudioStoryEditorSurface
            pages={pages}
            currentPageId={currentPageId}
            selectedId={selectedId}
            onClose={() => {
              if (detailsRef.current) {
                detailsRef.current.open = false;
              }
            }}
            onSelectElement={onSelectElement}
            onSaveDrafts={handleSaveDrafts}
            onSplitText={onSplitText}
            onMergeWithNext={onMergeWithNext}
            onTransferElement={onTransferElement}
          />
        </div>
      </details>

      <details
        data-testid="dialogue-bubble-fit-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setBubbleFitOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <ScanText size={14} className="text-fg-3" aria-hidden />
            <span>말풍선 넘침 사전 점검 (식자 전 핏 계산)</span>
          </span>
          {fitResult ? (
            <span className="tabular-nums text-xs text-fg-3">
              경고 {fitResult.summary.warningCount}건
            </span>
          ) : null}
        </summary>
        {fitResult ? (
          <div className="mt-2 rounded-xl border border-line bg-canvas p-2">
            <StudioDialogueBubbleFitSection
              warnings={fitResult.warnings}
              summary={fitResult.summary}
              onSelectElement={onSelectElement}
            />
          </div>
        ) : null}
      </details>

      <details
        data-testid="dialogue-length-budget-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setLengthBudgetOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <Globe size={14} className="text-fg-3" aria-hidden />
            <span>다국어 번역 길이 예산 (언어별 팽창률 예측)</span>
          </span>
          {budgetResult ? (
            <span className="tabular-nums text-xs text-fg-3">
              위험 {budgetResult.summary.atRiskItemCount}개
            </span>
          ) : null}
        </summary>
        {budgetResult ? (
          <div className="mt-2 rounded-xl border border-line bg-canvas p-2">
            <StudioDialogueLengthBudgetSection
              result={budgetResult}
              onSelectElement={onSelectElement}
            />
          </div>
        ) : null}
      </details>

      <details
        data-testid="dialogue-health-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setHealthOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <Gauge size={14} className="text-fg-3" aria-hidden />
            <span>페이지 대사량 예산 · 보이지 않는 문자 점검</span>
          </span>
          {healthReport ? (
            <span className="tabular-nums text-xs text-fg-3">
              점검 {healthReport.issues.length}건
            </span>
          ) : null}
        </summary>
        {healthReport ? (
          <div className="mt-2 rounded-xl border border-line bg-canvas p-2">
            <StudioDialogueHealthSection
              report={healthReport}
              onSelectElement={onSelectElement}
            />
          </div>
        ) : null}
      </details>

      <details
        data-testid="dialogue-voice-fingerprint-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setVoiceOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <AudioLines size={14} className="text-fg-3" aria-hidden />
            <span>캐릭터 말투 지문 점검 (어미·호칭·문장 호흡)</span>
          </span>
          {voiceCharacters.length > 0 ? (
            <span className="tabular-nums text-xs text-fg-3">
              인물 {voiceCharacters.length}명
            </span>
          ) : null}
        </summary>
        {voiceOpen ? (
          <div className="mt-2 rounded-xl border border-line bg-canvas p-2">
            <StudioDialogueVoiceSection
              items={voiceItems}
              characters={voiceCharacters}
              onSelectElement={onSelectElement}
            />
          </div>
        ) : null}
      </details>
    </div>
  );
}
