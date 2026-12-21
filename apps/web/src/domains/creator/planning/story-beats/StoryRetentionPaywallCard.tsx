/**
 * 웹툰 독자 잔존율(Survival Retention) · 와이블-콕스 비례위험 & Halton 준-몬테카를로(2,048명) 4코호트 생존 퍼널 ·
 * 이산 푸리에 변환(DFT) 서사 텐션 주파수 스펙트럼 & 황금 파형 위상 리밸런서 ·
 * Ely-Frankel-Kamenica 베이지안 서스펜스/KL 반전 정보량 · 체호프 복선 회수 장부(`.md`) 카드.
 */
import { Activity, BarChart3, BookCheck, FileText, Flame, MessageCircle, TrendingUp, Waves } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditChekhovForeshadowingLedger,
  exportChekhovForeshadowLedgerMarkdown,
  weaveChekhovPayoffCallbacks,
} from "./story-chekhov-foreshadow-payoff-ledger";
import {
  analyzeZeigarnikBingeOpenLoops,
  anchorEndingZeigarnikMysteryLoop,
  exportZeigarnikOpenLoopChartSvg,
} from "./story-episode-binge-cliffhanger-entropy";
import {
  analyzeEpisodeFourierDramaturgy,
  exportFourierDramaturgySpectrumSvg,
  rebalanceEpisodeFourierPacing,
} from "./story-fourier-dramaturgy-harmonizer";
import {
  analyzeBayesianSuspenseAndSurpriseArc,
  exportBayesianSuspenseSurpriseChartSvg,
  plantForeshadowAndAmplifyBayesianSurprise,
} from "./story-information-surprise-bayesian-arc";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  exportCreatorPostscriptAndPollCardSvg,
  predictEpisodeCommentVirality,
  sharpenEndingForCommentDebate,
} from "./story-reader-engagement-comment-predictor";
import {
  boostEpisodeRetentionAndCliffhanger,
  simulateEpisodeRetentionAndPaywall,
} from "./story-retention-paywall-simulator";
import { exportCatharsisStressValveSvg, injectMicroCatharsisBreathingValve, simulateReaderCatharsisAndFatigue } from "./story-serial-binge-fatigue-catharsis-simulator";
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
  const bayesian = useMemo(
    () => analyzeBayesianSuspenseAndSurpriseArc(storyDoc),
    [storyDoc],
  );
  const chekhov = useMemo(
    () => auditChekhovForeshadowingLedger(storyDoc),
    [storyDoc],
  );
  const virality = useMemo(
    () => predictEpisodeCommentVirality(storyDoc),
    [storyDoc],
  );
  const zeigarnik = useMemo(
    () => analyzeZeigarnikBingeOpenLoops(storyDoc),
    [storyDoc],
  );
  const catharsis = useMemo(() => simulateReaderCatharsisAndFatigue(storyDoc), [storyDoc]);

  if (storyDoc.cuts.length === 0) return null;

  const safeBaseName = (storyDoc.title.trim() || "webtoon-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );
  const hasBayesianRisk =
    bayesian.deusExMachinaCutNumbers.length > 0 ||
    bayesian.predictableFlatCutNumbers.length > 0;

  const handleBoostHooks = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) => boostEpisodeRetentionAndCliffhanger(prev).nextDocument,
      `오프닝 훅과 엔딩 클리프행어(#${storyDoc.cuts.length}컷 아이 클로즈업·여백)를 강화해 독자 완독·유료 전환 견인력을 높였어요.`,
    );
  };

  const handleAmplifyBayesianSurprise = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) => plantForeshadowAndAmplifyBayesianSurprise(prev).nextDocument,
      "전반부 사전 복선 태그 식재와 평탄 구간 텐션 변주로 후반 반전의 베이지안 개연성과 카타르시스를 보강했어요.",
    );
  };

  const handleWeaveChekhovPayoffs = () => {
    if (disabled || chekhov.orphanUnpaidCount === 0) return;
    onUpdateDocument(
      (prev) => weaveChekhovPayoffCallbacks(prev).nextDocument,
      "대사 원문은 그대로 유지한 채 미회수 떡밥·소품 단서를 후반 클라이맥스·엔딩 컷의 시각 회수 지문으로 연결했어요.",
    );
  };

  const handleExportChekhovMd = () => {
    if (disabled) return;
    const md = exportChekhovForeshadowLedgerMarkdown(storyDoc.title, chekhov);
    triggerStoryTextDownload(
      `${safeBaseName}-chekhov-foreshadow-ledger.md`,
      md,
      "text/markdown;charset=utf-8",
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

  const handleExportBayesianSvg = () => {
    if (disabled) return;
    const svg = exportBayesianSuspenseSurpriseChartSvg(storyDoc.title, bayesian);
    triggerStoryTextDownload(
      `${safeBaseName}-bayesian-surprise.svg`,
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
          <span>독자 잔존율 · QMC 퍼널 · 푸리에(DFT) · 베이지안 반전 · 체호프 복선 장부</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-catharsis-valve-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              catharsis.needsCatharsisValve ? "border-warn/45 bg-warn/10 text-warn" : "border-good/45 bg-good/10 text-good"
            }`}
          >
            {catharsis.summaryKo}
          </span>
          <span
            data-testid="story-zeigarnik-openloop-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              zeigarnik.prematureClosureDetected
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            오픈루프 {zeigarnik.endingActiveOpenLoops}개 · 차화 {zeigarnik.nextEpisodeSwipeImpulsePct}%
          </span>
          <span
            data-testid="story-comment-virality-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              virality.needsEndingDebateHook
                ? "border-line bg-panel text-fg-2"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            댓글 화력 {virality.viralityScore}점 · {virality.predictedCommentRatePer1kViews}/천뷰
          </span>
          <span
            data-testid="story-chekhov-ledger-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              chekhov.orphanUnpaidCount > 0
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            복선 회수 {chekhov.closureScore}점 · 미회수 {chekhov.orphanUnpaidCount}건
          </span>
          <span
            data-testid="story-bayesian-surprise-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              bayesian.deusExMachinaCutNumbers.length > 0
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            카타르시스 {bayesian.catharsisScore}점 · {bayesian.totalSurpriseBits}bits
          </span>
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
            전환 {weibullAb.variantAExpectedConversionPct}% → {weibullAb.variantBExpectedConversionPct}%
          </span>
          <span
            data-testid="story-retention-paywall-badge"
            className={`font-semibold ${
              report.sagCutNumbers.length > 0 ? "text-warn" : "text-good"
            }`}
          >
            완독 {report.predictedCompletionPct}% · 절단 #{weibullAb.optimalPaywallCutNumber}컷
          </span>
        </div>
      </div>

      <p className="text-fg-2 tabular-nums">
        {chekhov.summaryKo} · {weibullAb.summaryKo}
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
          data-testid="story-weave-chekhov-payoff-btn"
          disabled={disabled || chekhov.orphanUnpaidCount === 0}
          onClick={handleWeaveChekhovPayoffs}
          className={`${BTN} ${
            chekhov.orphanUnpaidCount > 0
              ? "border-warn/50 bg-warn/10 text-warn"
              : "border-line bg-panel text-fg-2"
          }`}
        >
          <BookCheck className="size-3.5" aria-hidden="true" />
          <span>미회수 떡밥 회수 직조</span>
        </button>
        <button
          type="button"
          data-testid="story-amplify-bayesian-surprise-btn"
          disabled={disabled || !hasBayesianRisk}
          onClick={handleAmplifyBayesianSurprise}
          className={`${BTN} ${
            hasBayesianRisk
              ? "border-warn/50 bg-warn/10 text-warn"
              : "border-line bg-panel text-fg-2"
          }`}
        >
          <TrendingUp className="size-3.5" aria-hidden="true" />
          <span>복선 식재·개연성 보강</span>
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
          data-testid="story-export-chekhov-ledger-md-btn"
          disabled={disabled}
          onClick={handleExportChekhovMd}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>복선 회수 장부(.md)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-bayesian-surprise-svg-btn"
          disabled={disabled}
          onClick={handleExportBayesianSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <TrendingUp className="size-3.5 text-accent" aria-hidden="true" />
          <span>반전 정보량(.svg)</span>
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
          data-testid="story-sharpen-ending-debate-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            onUpdateDocument(
              (prev) => sharpenEndingForCommentDebate(prev).nextDocument,
              "대사 원문은 보존한 채 엔딩 컷에 시선 클로즈업·집중선·떡밥 회수 태그를 부여해 댓글 추리 화력을 높였어요.",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <MessageCircle className="size-3.5 text-accent" aria-hidden="true" />
          <span>베댓 유발 엔딩 각성</span>
        </button>
        <button
          type="button"
          data-testid="story-export-postscript-poll-svg-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            triggerStoryTextDownload(
              `${safeBaseName}-creator-postscript.postscript.svg`,
              exportCreatorPostscriptAndPollCardSvg(storyDoc, virality),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <MessageCircle className="size-3.5 text-accent" aria-hidden="true" />
          <span>작가의 말·투표 카드(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-anchor-zeigarnik-loop-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            onUpdateDocument(
              (prev) => anchorEndingZeigarnikMysteryLoop(prev).nextDocument,
              "대사 원문은 보존한 채 엔딩 컷에 미해결 자이가르닉 미스터리 단서를 고정해 차화 스와이프 견인력을 높였어요.",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Flame className="size-3.5 text-accent" aria-hidden="true" />
          <span>엔딩 미해결 궁금증 고정</span>
        </button>
        <button
          type="button"
          data-testid="story-export-zeigarnik-svg-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            triggerStoryTextDownload(
              `${safeBaseName}-zeigarnik-openloops.svg`,
              exportZeigarnikOpenLoopChartSvg(storyDoc.title, zeigarnik),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>오픈루프 곡선(.svg)</span>
        </button>
        {catharsis.needsCatharsisValve ? (
          <button
            type="button"
            data-testid="story-inject-catharsis-valve-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => injectMicroCatharsisBreathingValve(prev).nextDocument,
                `대사 손실 없이 압박 과부하 ${catharsis.overloadCutIds.length}컷에 주인공 주도권 반격 카타르시스 밸브를 부여했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Flame className="size-3.5" aria-hidden="true" />
            <span>카타르시스 숨통 밸브 ({catharsis.overloadCutIds.length}컷)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-catharsis-svg-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            triggerStoryTextDownload(`${safeBaseName}-catharsis-valve.catharsis.svg`, exportCatharsisStressValveSvg(storyDoc.title, storyDoc), "image/svg+xml;charset=utf-8");
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>카타르시스 곡선(.svg)</span>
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
