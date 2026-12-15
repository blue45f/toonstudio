/**
 * FreshIdeasReviewCommentDrawerCard.tsx
 *
 * 에피소드 검수 피드백(PD·편집부·독자 댓글)을 붙여 넣어 1클릭으로 5개 병목 유형 정적 진단 및
 * 01번 반론 렌즈·추천 컷 수(3컷/4컷) 시드로 즉시 전환하는 스튜디오 서브패널.
 */
import { useMemo, useState } from "react";
import { ArrowUpRight, MessageSquareWarning } from "lucide-react";

import { deidentifyInternalDraftText } from "./channel-drafts/distribution-quality";
import {
  convertEpisodeReviewCommentsToLensSeed,
  hasEpisodeReviewComments,
  type RecommendedContrarianMode,
  type ReviewCommentLensConversionResult,
} from "./episode-review-comment-converter";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const SAMPLE_REVIEW_COMMENTS = [
  "김PD: [4컷~5컷] 말풍선 글자가 너무 길고 빡빡해서 모바일로 읽다가 숨이 찹니다.",
  "편집팀: [9컷] 앞뒤 설정 모순이 있어서 왜 갑자기 봉인 암호를 알았는지 단서가 필요합니다.",
  "베타독자: 12컷 결심 대사 감정이 다소 급발진처럼 느껴져요.",
].join("\n");

export interface FreshIdeasReviewCommentDrawerCardProps {
  readonly disabled?: boolean;
  readonly defaultEpisodeTitleKo: string;
  readonly privacyMaskEnabled?: boolean;
  readonly onApplyConvertedSeed: (payload: {
    readonly conversion: ReviewCommentLensConversionResult;
    readonly recommendedContrarianMode: RecommendedContrarianMode;
    readonly recommendedCutCount: 3 | 4;
  }) => void;
}

export function FreshIdeasReviewCommentDrawerCard({
  disabled = false,
  defaultEpisodeTitleKo,
  privacyMaskEnabled = false,
  onApplyConvertedSeed,
}: FreshIdeasReviewCommentDrawerCardProps) {
  const [commentsText, setCommentsText] = useState("");

  const conversion = useMemo(
    () =>
      convertEpisodeReviewCommentsToLensSeed({
        episodeTitleKo: defaultEpisodeTitleKo,
        rawCommentsText: commentsText,
        transformText: privacyMaskEnabled ? deidentifyInternalDraftText : undefined,
      }),
    [commentsText, defaultEpisodeTitleKo, privacyMaskEnabled],
  );

  const hasComments = hasEpisodeReviewComments(commentsText);
  const canApply = !disabled && hasComments;
  const handleApply = () => {
    if (!canApply) return;
    onApplyConvertedSeed({
      conversion,
      recommendedContrarianMode: conversion.recommendedContrarianMode,
      recommendedCutCount: conversion.recommendedCutCount,
    });
  };

  return (
    <section
      data-testid="fresh-ideas-review-comment-converter-card"
      className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <MessageSquareWarning size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
          <span className="text-xs font-medium text-fg">
            에피소드 검수 코멘트 → 01 반론 렌즈·컷 처방 자동 변환
          </span>
        </div>
        <span
          data-testid="fresh-ideas-review-dominant-badge"
          className="rounded border border-line bg-card px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2"
        >
          {hasComments
            ? `주 병목: ${conversion.dominantCategoryLabelKo} · ${conversion.items.length}건 · 추천 ${conversion.recommendedCutCount}컷`
            : "검수 코멘트를 입력하세요"}
        </span>
      </div>

      <textarea
        rows={3}
        disabled={disabled}
        aria-label="에피소드 검수 코멘트 줄 단위 입력"
        data-testid="fresh-ideas-review-comments-textarea"
        value={commentsText}
        onChange={(e) => setCommentsText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            handleApply();
          }
        }}
        placeholder="예: 김PD: [4컷~5컷] 말풍선 글자가 너무 길어 스크롤 호흡이 끊깁니다."
        className="w-full rounded-lg border border-line bg-card p-2.5 text-xs leading-5 text-fg"
      />

      {hasComments && <ul className="space-y-1 rounded-lg border border-line bg-card p-2.5 text-xs text-fg-2">
        {conversion.items.slice(0, 4).map((item) => (
          <li key={item.index} className="flex flex-wrap items-baseline gap-1.5">
            <span className="font-mono text-xs tabular-nums text-accent">
              0{item.index}
            </span>
            <span className="font-medium text-fg">
              [{item.categoryLabelKo}{item.cutRefKo ? ` · ${item.cutRefKo}` : ""}]
            </span>
            <span>{item.cutFixActionKo}</span>
          </li>
        ))}
      </ul>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {hasComments ? (
          <span className="font-mono text-xs text-fg-3">
            적용 경계 · {conversion.synthesizedFalsifiableBoundaryKo}
          </span>
        ) : (
          <button
            type="button" disabled={disabled} onClick={() => setCommentsText(SAMPLE_REVIEW_COMMENTS)}
            className="min-h-11 rounded-lg border border-line px-3 text-xs text-fg-2 hover:bg-card"
          >
            예시 코멘트 넣기
          </button>
        )}
        <button
          type="button"
          disabled={!canApply}
          data-testid="fresh-ideas-apply-review-seed-btn"
          onClick={handleApply}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:bg-card ${MOTION_BTN}`}
        >
          <span>{hasComments ? `반론 렌즈·${conversion.recommendedCutCount}컷 처방으로 인입` : "반론 렌즈에 적용"}</span>
          <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden />
        </button>
      </div>
    </section>
  );
}
