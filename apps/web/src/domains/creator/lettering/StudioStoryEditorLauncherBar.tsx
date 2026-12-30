/**
 * 대사 일괄 패널 상단에서 회차 전체 스토리 에디터(StudioStoryEditorSurface),
 * 식자 전 말풍선 핏 사전 점검(StudioDialogueBubbleFitSection),
 * 다국어 번역 길이 예산(StudioDialogueLengthBudgetSection),
 * 말투 점검(StudioDialogueRegisterSection)을 접이식으로 여는 런처 바.
 */
import { AudioLines, BookOpenText, Gauge, Globe, ScanText } from "lucide-react";
import { useMemo, useRef, useState, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioDialogueBubbleFitSection } from "./StudioDialogueBubbleFitSection";
import { StudioDialogueHealthSection } from "./StudioDialogueHealthSection";
import { StudioDialogueLengthBudgetSection } from "./StudioDialogueLengthBudgetSection";
import { StudioDialogueRegisterSection } from "./StudioDialogueRegisterSection";
import { StudioStoryEditorSurface } from "./StudioStoryEditorSurface";
import { collectDialogueItems, type DialoguePageLike, type DialogueReplacePlan } from "./studio-dialogue-batch";
import { previewDialogueBubbleFit } from "./studio-dialogue-bubble-fit";
import { analyzeDialogueHealth } from "./studio-dialogue-health";
import { previewDialogueLengthBudget } from "./studio-dialogue-length-budget";
import {
  applyStoryEditorDrafts,
  buildStoryEditorReplacePlan,
  type StoryEditorApplyResult,
  type StoryEditorDraft,
} from "./studio-story-editor";

export interface StudioStoryEditorLauncherBarProps {
  readonly pages: readonly DialoguePageLike[];
  readonly currentPageId: string;
  readonly selectedId: string | null;
  readonly onSelectElement: (pageId: string, elId: string) => void;
  readonly onApplyReplace: (plan: DialogueReplacePlan) => boolean | void;
  readonly onDraftChange?: (pending: boolean) => void;
  readonly section?: "edit" | "review" | "hidden";
  readonly pending?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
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
  onSelectElement,
  onApplyReplace,
  onDraftChange,
  section,
  pending,
  onOpenChange,
  onSplitText,
  onMergeWithNext,
  onTransferElement,
}: StudioStoryEditorLauncherBarProps): ReactElement {
  const bt = useBilingual("StudioStoryEditorLauncherBar");
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [bubbleFitOpen, setBubbleFitOpen] = useState(false);
  const [lengthBudgetOpen, setLengthBudgetOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);

  const fitResult = useMemo(
    () => (bubbleFitOpen ? previewDialogueBubbleFit(pages) : null),
    [bubbleFitOpen, pages],
  );
  const budgetResult = useMemo(
    () => (lengthBudgetOpen ? previewDialogueLengthBudget(pages) : null),
    [lengthBudgetOpen, pages],
  );
  const registerItems = useMemo(
    () => (registerOpen ? collectDialogueItems(pages) : null),
    [registerOpen, pages],
  );
  const healthReport = useMemo(
    () => (healthOpen ? analyzeDialogueHealth(collectDialogueItems(pages)) : null),
    [healthOpen, pages],
  );

  const handleSaveDrafts = (drafts: readonly StoryEditorDraft[]): StoryEditorApplyResult | false => {
    const result = applyStoryEditorDrafts(pages, drafts);
    if (result.applied.length && onApplyReplace(buildStoryEditorReplacePlan(result.applied)) === false) return false;
    return result;
  };

  return (
    <div hidden={section === "hidden"} className="space-y-1.5 border-b border-line/60 px-3 py-2 [word-break:keep-all]">
      <details hidden={section === "review"} onToggle={(event) => onOpenChange?.(event.currentTarget.open)} ref={detailsRef} className="group">
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-accent/35 bg-accent-soft/35 px-2.5 text-xs font-semibold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-accent-soft/60 active:scale-[0.99] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <BookOpenText size={14} className="text-accent" aria-hidden />
            <span>{bt("회차 전체 편집", "Edit full episode")}</span>
          </span>
          <span className="tabular-nums text-xs text-fg-2">
            {pending ? bt("저장 전", "Unsaved") : bt(`${pages.length}페이지`, `${pages.length} ${pages.length === 1 ? "page" : "pages"}`)}
          </span>
        </summary>
        <div className="mt-2 rounded-xl border border-line bg-canvas">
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
            onDraftChange={onDraftChange}
            onSplitText={onSplitText}
            onMergeWithNext={onMergeWithNext}
            onTransferElement={onTransferElement}
          />
        </div>
      </details>

      <details
        hidden={section === "edit"}
        data-testid="dialogue-bubble-fit-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setBubbleFitOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <ScanText size={14} className="text-fg-3" aria-hidden />
            <span>{bt("말풍선 밖으로 넘친 글자", "Text outside balloons")}</span>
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
        hidden={section === "edit"}
        data-testid="dialogue-length-budget-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setLengthBudgetOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <Globe size={14} className="text-fg-3" aria-hidden />
            <span>{bt("번역 후 글자 길이", "Translated text length")}</span>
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
        hidden={section === "edit"}
        data-testid="dialogue-health-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setHealthOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <Gauge size={14} className="text-fg-3" aria-hidden />
            <span>{bt("페이지별 대사량과 숨은 문자", "Text length and hidden characters")}</span>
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
        hidden={section === "edit"}
        data-testid="dialogue-register-disclosure"
        onToggle={(event) => {
          if (event.currentTarget.open) setRegisterOpen(true);
        }}
      >
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-1.5">
            <AudioLines size={14} className="text-fg-3" aria-hidden />
            <span>{bt("말투 점검 (존댓말·반말)", "Speech style (polite or casual)")}</span>
          </span>
        </summary>
        {registerItems ? (
          <div className="mt-2 rounded-xl border border-line bg-canvas p-2">
            <StudioDialogueRegisterSection items={registerItems} onSelectElement={onSelectElement} />
          </div>
        ) : null}
      </details>
    </div>
  );
}
