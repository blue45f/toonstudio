/**
 * 웹툰 독자 잔존율(Survival Retention) · 초반 3컷 훅 견인력 ·
 * 최적 유료 미리보기 절단점(Paywall Teaser Cut) 시뮬레이터 및 1클릭 오프닝/엔딩 훅 부스터 카드.
 */
import { Flame, TrendingUp } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  boostEpisodeRetentionAndCliffhanger,
  simulateEpisodeRetentionAndPaywall,
} from "./story-retention-paywall-simulator";

export interface StoryRetentionPaywallCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryRetentionPaywallCard({
  document: storyDoc,
  disabled = false,
  onUpdateDocument,
}: StoryRetentionPaywallCardProps) {
  const report = useMemo(() => simulateEpisodeRetentionAndPaywall(storyDoc), [storyDoc]);

  if (storyDoc.cuts.length === 0) return null;

  const handleBoostHooks = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) => boostEpisodeRetentionAndCliffhanger(prev).nextDocument,
      `오프닝 훅과 엔딩 클리프행어(#${storyDoc.cuts.length}컷 아이 클로즈업·여백)를 강화해 독자 완독·유료 전환 견인력을 높였어요.`,
    );
  };

  return (
    <div
      data-testid="story-retention-paywall-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <Flame className="size-3.5 text-accent" aria-hidden="true" />
          <span>독자 완독 잔존율 · 유료 미리보기 전환 시뮬레이터</span>
        </span>
        <span
          data-testid="story-retention-paywall-badge"
          className={`font-semibold tabular-nums ${
            report.sagCutNumbers.length > 0 ? "text-warn" : "text-good"
          }`}
        >
          완독 {report.predictedCompletionPct}% · 절단 추천 #{report.recommendedPaywallCutNumber}컷
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-fg-2 tabular-nums">{report.summaryKo}</p>
        <button
          type="button"
          data-testid="story-boost-retention-hook-btn"
          disabled={disabled}
          onClick={handleBoostHooks}
          className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
        >
          <TrendingUp className="size-3.5" aria-hidden="true" />
          <span>오프닝·클리프행어 훅 강화</span>
        </button>
      </div>
    </div>
  );
}
