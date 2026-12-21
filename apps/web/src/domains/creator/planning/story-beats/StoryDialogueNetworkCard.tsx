/**
 * 등장인물 대사 관계망(점유율 · 연결 중심성) · 마르코프 PageRank 주도권 & Brandes 매개 브로커 소시오그램(`.svg`) ·
 * 6분류 화행 엔트로피 & 서브텍스트 갈등 줄다리기(`.svg`) · 8차원 어투 지문(Idiolect) & Heider 부호 삼각 균형(`.tsv`) ·
 * 관계 방향별(A -> B) 존댓말/반말 화계 이탈 자동 교정 ·
 * 다중 배역 Fujisaki 억양 대본 리딩(`.wav`) · 성우 더빙 큐시트(`.tsv`) & `.fountain` 시나리오 내보내기 카드.
 */
import {
  Activity,
  AudioLines,
  FileSpreadsheet,
  FileText,
  Fingerprint,
  MessageCircleWarning,
  Network,
  Users,
} from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  analyzeCharacterDialogueNetwork,
  buildEpisodeFountainScreenplay,
  harmonizePairwiseKoreanRegisterDrifts,
} from "./story-character-dialogue-network";
import {
  analyzeCharacterIdiolectAndTriads,
  differentiateCloneVoicesWithStageCues,
  exportCastIdiolectAndTriadTsv,
} from "./story-character-idiolect-triad-balance";
import {
  buildVoiceActorDubbingCueSheetTsv,
  synthesizeEpisodeTableReadWavBytes,
} from "./story-character-prosody-tableread";
import {
  analyzeDialogueInterruptionAndOverlap,
  exportDialogueCadenceOverlapSvg,
  orchestrateHighTensionOverlapCues,
} from "./story-dialogue-interruption-overlap-orchestrator";
import {
  analyzeDialoguePageRankSociogram,
  exportCharacterSociogramSvg,
} from "./story-dialogue-pagerank-sociogram";
import {
  analyzeDialogueSubtextAndConflict,
  exportDialogueConflictSpectrumSvg,
  sharpenDialogueSubtextBlocking,
} from "./story-dialogue-subtext-conflict-analyzer";
import {
  analyzeEnsemblePresenceAndColdStreaks,
  exportEnsemblePresenceTimelineMatrixSvg,
  rebalanceEnsemblePresenceAndConfrontations,
} from "./story-ensemble-presence-coldstreak-analyzer";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import { triggerStoryWavDownload } from "./story-movie-audio-wav";

export interface StoryDialogueNetworkCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryDialogueNetworkCard({
  document: storyDoc,
  disabled = false,
  onUpdateDocument,
}: StoryDialogueNetworkCardProps) {
  const report = useMemo(() => analyzeCharacterDialogueNetwork(storyDoc), [storyDoc]);
  const sociogram = useMemo(() => analyzeDialoguePageRankSociogram(storyDoc), [storyDoc]);
  const subtext = useMemo(() => analyzeDialogueSubtextAndConflict(storyDoc), [storyDoc]);
  const idiolect = useMemo(() => analyzeCharacterIdiolectAndTriads(storyDoc), [storyDoc]);
  const ensemble = useMemo(() => analyzeEnsemblePresenceAndColdStreaks(storyDoc), [storyDoc]);
  const overlap = useMemo(() => analyzeDialogueInterruptionAndOverlap(storyDoc), [storyDoc]);

  if (storyDoc.cuts.length === 0) return null;

  const driftCount = report.registerDriftFindings.length;
  const flatSubtextCount = subtext.flatAgreementCutNumbers.length;
  const clonePairCount = idiolect.voiceClonePairs.length;
  const safeName = (storyDoc.title.trim() || "story-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleHarmonizeRegisters = () => {
    if (disabled || driftCount === 0) return;
    onUpdateDocument(
      (prev) => harmonizePairwiseKoreanRegisterDrifts(prev).nextDocument,
      `등장인물 관계 방향별 말투(존댓말↔반말) 이탈 ${driftCount}건을 평소 화계에 맞춰 정돈했어요.`,
    );
  };

  const handleSharpenSubtext = () => {
    if (disabled || flatSubtextCount === 0) return;
    onUpdateDocument(
      (prev) => sharpenDialogueSubtextBlocking(prev).nextDocument,
      `대사 원문은 그대로 보존하고 평면 대사 ${flatSubtextCount}컷에 시선·침묵·소품 서브텍스트 지문을 보강했어요.`,
    );
  };

  const handleDifferentiateVoices = () => {
    if (disabled || clonePairCount === 0) return;
    onUpdateDocument(
      (prev) => differentiateCloneVoicesWithStageCues(prev).nextDocument,
      `대사 원문은 그대로 보존하고 말투 리듬이 겹치던 ${clonePairCount}쌍의 충돌 컷에 고유 연기 호흡 지문을 보강했어요.`,
    );
  };

  const handleExportIdiolectTsv = () => {
    if (disabled) return;
    const tsv = exportCastIdiolectAndTriadTsv(idiolect);
    triggerStoryTextDownload(
      `${safeName}-idiolect-triads.tsv`,
      tsv,
      "text/tab-separated-values;charset=utf-8",
    );
  };

  const handleExportSubtextSvg = () => {
    if (disabled) return;
    const svg = exportDialogueConflictSpectrumSvg(storyDoc.title, subtext);
    triggerStoryTextDownload(
      `${safeName}-dialogue-conflict-spectrum.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const handleExportFountain = () => {
    if (disabled) return;
    const fountain = buildEpisodeFountainScreenplay(
      storyDoc.title,
      storyDoc.cuts,
      storyDoc.scenes,
    );
    triggerStoryTextDownload(
      `${safeName}-screenplay.fountain`,
      fountain,
      "text/plain;charset=utf-8",
    );
  };

  const handleExportTableReadWav = () => {
    if (disabled) return;
    const synthesized = synthesizeEpisodeTableReadWavBytes(storyDoc);
    triggerStoryWavDownload(`${safeName}-cast-tableread.wav`, synthesized.wavBytes);
  };

  const handleExportDubbingCueSheet = () => {
    if (disabled) return;
    const tsv = buildVoiceActorDubbingCueSheetTsv(storyDoc);
    triggerStoryTextDownload(
      `${safeName}-dubbing-cuesheet.tsv`,
      tsv,
      "text/tab-separated-values;charset=utf-8",
    );
  };

  const handleExportSociogramSvg = () => {
    if (disabled) return;
    const svg = exportCharacterSociogramSvg(storyDoc.title, sociogram);
    triggerStoryTextDownload(
      `${safeName}-pagerank-sociogram.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  return (
    <div
      data-testid="story-dialogue-network-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <Users className="size-3.5 text-accent" aria-hidden="true" />
          <span>인물 PageRank 관계망 · 어투 지문 &amp; 삼각 갈등 · 화행 서브텍스트</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-dialogue-overlap-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              overlap.needsOverlapActingCues
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            {overlap.summaryKo}
          </span>
          <span
            data-testid="story-ensemble-coldstreak-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              ensemble.needsEnsembleRebalance
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            {ensemble.needsEnsembleRebalance
              ? `공기화 최대 ${ensemble.worstColdStreakCuts}컷 · 미조우 ${ensemble.missingLeadPairings.length}쌍`
              : `등장 밸런스 ${ensemble.ensembleBalanceScore}점`}
          </span>
          <span
            data-testid="story-dialogue-idiolect-triad-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              clonePairCount > 0
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-good/45 bg-good/10 text-good"
            }`}
          >
            어투 변별 {idiolect.voiceSeparationScore}점 · 삼각 긴장 {idiolect.unbalancedTensionTriadCount}개
          </span>
          <span
            data-testid="story-dialogue-pagerank-badge"
            className="rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent"
          >
            주도권 {sociogram.nodes[0]?.pageRankPct ?? 0}% · 지니 {sociogram.agencyGiniCoefficient}
          </span>
          <span
            data-testid="story-dialogue-subtext-badge"
            className={`rounded border border-line bg-panel px-1.5 py-0.5 font-semibold ${
              flatSubtextCount > 0 ? "text-warn" : "text-fg"
            }`}
          >
            화행 {subtext.speechActEntropyBits}bit · 서브텍스트 {subtext.meanSubtextFrictionScore}점
          </span>
          <span
            data-testid="story-dialogue-register-badge"
            className={`font-semibold ${driftCount > 0 ? "text-warn" : "text-good"}`}
          >
            {driftCount > 0 ? `화계 이탈 ${driftCount}건` : "관계별 화계 일관"}
          </span>
        </div>
      </div>

      <p className="text-fg-2 tabular-nums">
        {idiolect.summaryKo} · {report.summaryKo}
      </p>

      {report.characters.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 tabular-nums">
          {report.characters.slice(0, 4).map((ch) => (
            <span
              key={ch.name}
              className="rounded border border-line bg-panel px-2 py-0.5 text-fg-2"
            >
              <strong className="text-fg">{ch.name}</strong> {ch.sharePct}% ({ch.utteranceCount}회)
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {clonePairCount > 0 ? (
          <button
            type="button"
            data-testid="story-differentiate-clone-voices-btn"
            disabled={disabled}
            onClick={handleDifferentiateVoices}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Fingerprint className="size-3.5" aria-hidden="true" />
            <span>유사 화법 연기 지문 차별화 ({clonePairCount}쌍)</span>
          </button>
        ) : null}
        {flatSubtextCount > 0 ? (
          <button
            type="button"
            data-testid="story-sharpen-subtext-blocking-btn"
            disabled={disabled}
            onClick={handleSharpenSubtext}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <Network className="size-3.5" aria-hidden="true" />
            <span>서브텍스트 행동 지문 보강 ({flatSubtextCount}컷)</span>
          </button>
        ) : null}
        {driftCount > 0 ? (
          <button
            type="button"
            data-testid="story-harmonize-register-drift-btn"
            disabled={disabled}
            onClick={handleHarmonizeRegisters}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <MessageCircleWarning className="size-3.5" aria-hidden="true" />
            <span>관계별 존댓말·반말 자동 정합 ({driftCount}건)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-idiolect-triad-tsv-btn"
          disabled={disabled}
          onClick={handleExportIdiolectTsv}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Fingerprint className="size-3.5 text-accent" aria-hidden="true" />
          <span>어투·삼각역학(.tsv)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-subtext-conflict-svg-btn"
          disabled={disabled}
          onClick={handleExportSubtextSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>대사 갈등 파형(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-sociogram-svg-btn"
          disabled={disabled}
          onClick={handleExportSociogramSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Network className="size-3.5 text-accent" aria-hidden="true" />
          <span>소시오그램(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-tableread-wav-btn"
          disabled={disabled}
          onClick={handleExportTableReadWav}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <AudioLines className="size-3.5 text-accent" aria-hidden="true" />
          <span>다중 배역 대본 리딩(.wav)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-dubbing-cuesheet-tsv-btn"
          disabled={disabled}
          onClick={handleExportDubbingCueSheet}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileSpreadsheet className="size-3.5 text-accent" aria-hidden="true" />
          <span>성우 더빙 큐시트(.tsv)</span>
        </button>
        {ensemble.needsEnsembleRebalance ? (
          <button
            type="button"
            data-testid="story-rebalance-ensemble-presence-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => rebalanceEnsemblePresenceAndConfrontations(prev).nextDocument,
                "대사 원문은 보존한 채 장기 미등장 주연의 시선 리액션과 핵심 미조우 쌍 동석 구도를 연결했어요.",
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <Users className="size-3.5" aria-hidden="true" />
            <span>주연 공기화·미조우 보강</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-ensemble-matrix-svg-btn"
          disabled={disabled || ensemble.tracks.length === 0}
          onClick={() => {
            if (disabled || ensemble.tracks.length === 0) return;
            triggerStoryTextDownload(
              `${safeName}-ensemble-presence.ensemble.svg`,
              exportEnsemblePresenceTimelineMatrixSvg(storyDoc.title, ensemble),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Users className="size-3.5 text-accent" aria-hidden="true" />
          <span>등장 타임바코드(.svg)</span>
        </button>
        {overlap.needsOverlapActingCues ? (
          <button
            type="button"
            data-testid="story-orchestrate-overlap-cues-btn"
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onUpdateDocument(
                (prev) => orchestrateHighTensionOverlapCues(prev).nextDocument,
                `대사 원문은 그대로 보존하고 고긴장 평면 호흡 ${overlap.flatHighTensionCutIds.length}컷에 말 끊기·오버랩 연기 호흡을 보강했어요.`,
              );
            }}
            className={`${BTN} border-warn/50 bg-warn/10 text-warn`}
          >
            <AudioLines className="size-3.5" aria-hidden="true" />
            <span>고긴장 오버랩 호흡 보강 ({overlap.flatHighTensionCutIds.length}컷)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="story-export-overlap-svg-btn"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            triggerStoryTextDownload(
              `${safeName}-dialogue-overlap.overlap.svg`,
              exportDialogueCadenceOverlapSvg(storyDoc.title, storyDoc),
              "image/svg+xml;charset=utf-8",
            );
          }}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Activity className="size-3.5 text-accent" aria-hidden="true" />
          <span>대사 호흡 텐션(.svg)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-fountain-screenplay-btn"
          disabled={disabled}
          onClick={handleExportFountain}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>시나리오(.fountain)</span>
        </button>
      </div>
    </div>
  );
}
