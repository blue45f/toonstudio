/**
 * 웹툰 독자 잔존율(Survival Retention) · 와이블-콕스 비례위험 & Halton 준-몬테카를로(2,048명) 4코호트 생존 퍼널 ·
 * 이산 푸리에 변환(DFT) 서사 텐션 주파수 스펙트럼 & 황금 파형 위상 리밸런서 ·
 * 반사실적 A/B 최적 유료 미리보기 절단점(Paywall Cut) 시뮬레이터 및 1클릭 오프닝/엔딩 훅 부스터 카드.
 */
import { Activity, BarChart3, Flame, TrendingUp, Waves } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  analyzeEpisodeFourierDramaturgy,
  exportFourierDramaturgySpectrumSvg,
  rebalanceEpisodeFourierPacing,
} from "./story-fourier-dramaturgy-harmonizer";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  boostEpisodeRetentionAndCliffhanger,
  simulateEpisodeRetentionAndPaywall,
} from "./story-retention-paywall-simulator";
import {
  exportWeibullRetentionFunnelSvg,
  optimizeWeibullPaywallCohortAb,
} from "./story-weibull-paywall-ab-optimizer";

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
  const weibullAb = useMemo(() => optimizeWeibullPaywallCohortAb(storyDoc), [storyDoc]);
  const fourier = useMemo(
    () => analyzeEpisodeFourierDramaturgy(storyDoc, "webtoon-3wave"),
    [storyDoc],
  );

  if (storyDoc.cuts.length === 0) return null;

  const safeBaseName = (storyDoc.title.trim() || "webtoon-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleBoostHooks = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) => boostEpisodeRetentionAndCliffhanger(prev).nextDocument,
      `오프닝 훅과 엔딩 클리프행어(#${storyDoc.cuts.length}컷 아이 클로즈업·여백)를 강화해 독자 완독·유료 전환 견인력을 높였어요.`,
    );
  };

  const handleExportFunnelSvg = () => {
    if (disabled) return;
    const svg = exportWeibullRetentionFunnelSvg(storyDoc.title, weibullAb);
    triggerStoryTextDownload(
      `${safeBaseName}-weibull-retention-funnel.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const handleRebalanceFourier = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) => rebalanceEpisodeFourierPacing(prev, "webtoon-3wave").nextDocument,
      "푸리에(DFT) 주간 연재 3파동 황금 위상에 맞춰 컷 텐션과 스크롤 숨고르기 여백을 동기화했어요.",
    );
  };

  const handleExportFourierSvg = () => {
    if (disabled) return;
    const svg = exportFourierDramaturgySpectrumSvg(storyDoc.title, storyDoc, "webtoon-3wave");
    triggerStoryTextDownload(
      `${safeBaseName}-fourier-dramaturgy.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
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
          <span>독자 완독 잔존율 · QMC 4코호트 A/B · 푸리에(DFT) 호흡</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-fourier-dramaturgy-badge"
            className="rounded border border-line bg-panel px-1.5 py-0.5 font-semibold text-fg-2"
          >
            DFT k={fourier.dominantFrequencyK} · 파형 {fourier.archetypeSimilarityPct["webtoon-3wave"]}%
          </span>
          <span
            data-testid="story-weibull-ab-badge"
            className="rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent"
          >
            기대 전환 {weibullAb.variantAExpectedConversionPct}% → {weibullAb.variantBExpectedConversionPct}%
          </span>
          <span
            data-testid="story-retention-paywall-badge"
            className={`font-semibold ${
              report.sagCutNumbers.length > 0 ? "text-warn" : "text-good"
            }`}
          >
            완독 {report.predictedCompletionPct}% · 절단 추천 #{weibullAb.optimalPaywallCutNumber}컷
          </span>
        </div>
      </div>

      <p className="text-fg-2 tabular-nums">
        {weibullAb.summaryKo} · {fourier.summaryKo}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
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
        <button
          type="button"
          data-testid="story-rebalance-fourier-pacing-btn"
          disabled={disabled}
          onClick={handleRebalanceFourier}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Waves className="size-3.5 text-accent" aria-hidden="true" />
          <span>푸리에 황금 파형 동기화</span>
        </button>
        <button
          type="button"
          data-testid="story-export-weibull-funnel-svg-btn"
          disabled={disabled}
          onClick={handleExportFunnelSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <BarChart3 className="size-3.5 text-accent" aria-hidden="true" />
          <span>4코호트 생존 퍼널(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-fourier-spectrum-svg-btn"
          disabled={disabled}
          onClick={handleExportFourierSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>DFT 스펙트럼(.svg)</span>
        </button>
      </div>
    </div>
  );
}
