/**
 * 커뮤니티 활동 미리보기용 팬 투표 지연 래퍼.
 *
 * 독자 기본 화면은 FanVoteCard(readerFanVoteView 전용)만 렌더링해 선택지별 득표·비율을
 * 노출하지 않으며, 작가 집계 요약(FanVoteAuthorSummary)은 명시 토글을 켠 경우에만 표시한다.
 */
import { useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";

import { castFanVote, createFanVotePoll, type FanVotePoll } from "../fan-vote";
import { FanVoteAuthorSummary } from "./fan-vote-author-summary";
import { FanVoteCard } from "./fan-vote-card";

function createCommunityBonusPoll(): FanVotePoll {
  const created = createFanVotePoll({
    id: "community-weekly-bonus-poll",
    workId: "community-plaza",
    authorId: "community-host",
    topic: "bonus-content",
    question: "이번 주 팬카페 보너스 코너로 어떤 콘텐츠를 보고 싶으신가요?",
    options: [
      { label: "캐릭터 일상 4컷" },
      { label: "배경 작업 타임랩스" },
      { label: "작가 Q&A 미니 인터뷰" },
    ],
    nowMs: Date.now(),
  });
  if (!created.ok) {
    throw new Error(`Invalid community fan vote poll: ${created.reason}`);
  }
  return created.poll;
}

export function CommunityFanVoteSection() {
  const t = useBilingual("domains.community.CommunityFanVoteSection");
  const userId = useApp((state) => state.userId);
  const readerId = useMemo(() => userId ?? "guest-reader", [userId]);
  const [poll, setPoll] = useState<FanVotePoll>(createCommunityBonusPoll);
  const [showAuthorSummary, setShowAuthorSummary] = useState(false);

  const handleVote = (optionId: string) => {
    setPoll((current) => {
      const result = castFanVote(current, readerId, optionId);
      return result.ok ? result.poll : current;
    });
  };

  return (
    <div className="space-y-4">
      <FanVoteCard poll={poll} readerId={readerId} onVote={handleVote} />
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-panel px-4 py-3">
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {t(
            "독자 화면에는 선택지별 득표율이 노출되지 않아요. 작가 운영용 집계 미리보기가 필요하면 아래 버튼으로 확인할 수 있어요.",
            "Option tallies stay hidden from readers by default. Toggle the author preview below to inspect aggregated counts.",
          )}
        </p>
        <button
          type="button"
          data-testid="community-fan-vote-author-summary-toggle"
          aria-expanded={showAuthorSummary}
          onClick={() => setShowAuthorSummary((prev) => !prev)}
          className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-line bg-card px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {showAuthorSummary
            ? t("작가용 집계 숨기기", "Hide author tally")
            : t("작가용 집계 미리보기", "Preview author tally")}
        </button>
      </div>
      {showAuthorSummary ? <FanVoteAuthorSummary poll={poll} /> : null}
    </div>
  );
}
