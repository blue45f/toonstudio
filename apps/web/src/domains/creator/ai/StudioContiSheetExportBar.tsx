/**
 * StudioContiSheetExportBar.tsx
 *
 * AI 슈퍼 스위트 탭 4(콘티 자동 디렉터)에서 산출된 컷별 샷 스케일·카메라 앵글·스크롤 여백(px)·
 * 대사·화풍 프롬프트를 실무 촬영/연출 보드 마크다운(.md)으로 저장하거나 일괄 복사하는 바.
 */
import { Download, FileSpreadsheet } from "lucide-react";
import { useMemo, type ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";
import type { StudioCopyFeedbackStatus } from "../workspace/use-studio-copy-feedback";

import type { StoryboardDirectingResult } from "./studio-ai-storyboard-director";
import { formatStoryboardDirectionMarkdown } from "./studio-ai-super-suite-chain";
import { StudioCopyTextButton } from "./StudioAiSuperSuiteControls";
import { CONTI_TRANSLATION_LANGUAGES, type ContiTranslation } from "./use-conti-translation";

import { cn } from "@/shared/lib/utils";

export interface StudioContiSheetExportBarProps {
  readonly storyboardResult: StoryboardDirectingResult;
  readonly storyGenre: string;
  /** 받아 둔 번역문. 번역해 둔 줄만 연출표에 함께 적는다. */
  readonly translation: ContiTranslation;
  readonly statusForCopy: (id: string) => StudioCopyFeedbackStatus | null;
  readonly onCopy: (id: string, text: string) => void;
}

export function StudioContiSheetExportBar({
  storyboardResult,
  storyGenre,
  translation,
  statusForCopy,
  onCopy,
}: StudioContiSheetExportBarProps): ReactElement | null {
  const { locale, translated } = translation;
  const markdown = useMemo(
    () => formatStoryboardDirectionMarkdown(storyboardResult, storyGenre, { language: CONTI_TRANSLATION_LANGUAGES[locale][0], translated }),
    [storyboardResult, storyGenre, locale, translated],
  );

  if (storyboardResult.totalCuts === 0) return null;

  function handleDownloadMarkdown() {
    if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-conti-sheet-${storyboardResult.totalCuts}cuts.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      data-testid="studio-conti-sheet-export-bar"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-raised/60 px-3 py-2 text-xs"
    >
      <span className="inline-flex items-center gap-1.5 font-bold text-fg [word-break:keep-all]">
        <FileSpreadsheet size={14} className="shrink-0 text-accent" aria-hidden="true" />
        실무 콘티 연출표 내보내기 ({storyboardResult.totalCuts}컷 샷·여백·프롬프트 통합)
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <StudioCopyTextButton
          copyKey="conti-full-markdown"
          label="전체 콘티 연출표"
          text={markdown}
          statusFor={statusForCopy}
          onCopy={onCopy}
          variant="quiet"
        />
        <button
          type="button"
          data-testid="download-conti-markdown-btn"
          onClick={handleDownloadMarkdown}
          className={cn(
            "inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-bold text-fg-2 hover:border-accent/50 hover:bg-raised hover:text-fg",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
            STUDIO_TOUCH_TARGET,
          )}
        >
          <Download size={12} aria-hidden="true" />
          <span>연출표 .md 저장</span>
        </button>
      </div>
    </div>
  );
}
