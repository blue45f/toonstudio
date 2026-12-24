/**
 * 회차 C1 스플라인 텐션 디렉터 · 서사 페이싱 프리셋 · 컬러 스크립트 조명 그레이딩 ·
 * 모바일 스크롤 여백/인지 피로도 시뮬레이터 · 작품 공통 화풍 패널.
 */
import { Download, Palette, Smartphone, SlidersHorizontal, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { PLOTR_ART_STYLE_PRESETS } from "./story-beat-consistency-and-batch";
import type { PlotrArtStyleDna, PlotrDocumentState } from "./story-beat-types";
import {
  STORY_PACING_RHYTHM_PRESETS,
  analyzeEpisodeColorScript,
  applyColorScriptMoodArc,
  applyPacingRhythmPreset,
  buildSmoothTensionChartGeometry,
  updateCutTensionScoreWithStaging,
  type StoryPacingRhythmPresetId,
} from "./story-color-script-and-pacing";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditOklchColorScriptHarmony,
  exportColorScriptBibleTapestrySvg,
  exportEpisodeColorScriptDtcgTokensJson,
} from "./story-oklch-color-script-bible-exporter";
import {
  analyzeEpisodeScrollTempo,
  equalizeEpisodeScrollTempo,
} from "./story-scroll-tempo-equalizer";
import { StoryContinuityAuditCard } from "./StoryContinuityAuditCard";
import { StoryDialogueNetworkCard } from "./StoryDialogueNetworkCard";
import { StoryProductionScheduleCard } from "./StoryProductionScheduleCard";
import { StoryRetentionPaywallCard } from "./StoryRetentionPaywallCard";
import { StorySaccadeHeatmapCard } from "./StorySaccadeHeatmapCard";
import { ArtStyleVisualCards } from "./StoryVisualControlCards";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface PlotrTensionAndStylePanelProps {
  readonly document: PlotrDocumentState;
  readonly expertMode: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function PlotrTensionAndStylePanel({
  document,
  expertMode,
  onUpdateDocument,
}: PlotrTensionAndStylePanelProps) {
  const [customStyleName, setCustomStyleName] = useState("");
  const [activeCutIndex, setActiveCutIndex] = useState(0);

  const chart = useMemo(() => buildSmoothTensionChartGeometry(document.cuts), [document.cuts]);
  const colorScript = useMemo(() => analyzeEpisodeColorScript(document), [document]);
  const hkHarmony = useMemo(() => auditOklchColorScriptHarmony(document), [document]);
  const scrollTempo = useMemo(() => analyzeEpisodeScrollTempo(document), [document]);
  const safeName = (document.title.trim() || "story-episode").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
  const clampedIndex =
    document.cuts.length > 0 ? Math.min(activeCutIndex, document.cuts.length - 1) : 0;
  const activeCut = document.cuts[clampedIndex] ?? null;

  const handleApplyPacingPreset = (presetId: StoryPacingRhythmPresetId, labelKo: string) => {
    onUpdateDocument(
      (prev) => applyPacingRhythmPreset(prev, presetId),
      `회차 전체 호흡을 '${labelKo}' 리듬 곡선으로 조율했어요.`,
    );
  };

  const handleChangeActiveCutTension = (score: number) => {
    if (!activeCut) return;
    onUpdateDocument(
      (prev) => updateCutTensionScoreWithStaging(prev, activeCut.id, score),
      `${clampedIndex + 1}번 컷(${activeCut.sceneTitle})의 텐션을 ${Math.round(score)}점으로 맞췄어요.`,
    );
  };

  const handleApplyColorScriptArc = () => {
    onUpdateDocument(
      (prev) => applyColorScriptMoodArc(prev),
      "회차 감정 곡선에 맞춰 컷별 컬러 스크립트 조명 톤을 입체적으로 배분했어요.",
    );
  };

  const handleEqualizeScrollTempo = () => {
    onUpdateDocument(
      (prev) => equalizeEpisodeScrollTempo(prev).nextDocument,
      "모바일 엄지 스크롤 호흡에 맞춰 과밀 대사·여백 리듬·엔딩 임팩트를 자동 조율했어요.",
    );
  };

  const handleSaveCustomStyle = () => {
    const labelKo = customStyleName.trim();
    if (!labelKo) return;
    const custom: PlotrArtStyleDna = {
      ...document.artStyle,
      presetId: "custom",
      labelKo,
    };
    onUpdateDocument(
      (prev) => ({
        ...prev,
        artStyle: custom,
        customStylePresets: [
          custom,
          ...prev.customStylePresets.filter((p) => p.labelKo !== labelKo),
        ],
      }),
      resolveJosa(`내 커스텀 그림체 '${labelKo}'을(를) 저장해 작품 전체에 적용했어요.`),
    );
    setCustomStyleName("");
  };

  return (
    <details
      open={expertMode}
      data-testid="story-tension-and-style-panel"
      className="rounded-xl border border-line bg-panel p-3 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-xs font-bold text-fg">
        <span>텐션 곡선 · 컬러 스크립트 · 스크롤 호흡 · 프로젝트 그림체 ({document.artStyle.labelKo})</span>
        <span className="text-fg-3 tabular-nums">
          평균 {chart.averageTension}점 · 조명 {colorScript.distinctMoodCount}톤 · 리듬 {scrollTempo.tempoHealthScore}점
        </span>
      </summary>

      <div className="mt-3 grid gap-3 border-t border-line pt-3 md:grid-cols-2">
        <div className="plotr-tension-surface space-y-2.5 rounded-xl p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
              <TrendingUp className="size-3.5 text-accent" aria-hidden="true" />
              <span>회차 텐션 곡선 · 서사 리듬 디렉터</span>
            </h4>
            <span className="text-xs text-fg-2 tabular-nums">
              평균 {chart.averageTension}점 · 최고 {chart.peakTension}점 · 진폭 {chart.dynamicRange}
            </span>
          </div>

          {chart.linePathD ? (
            <svg
              role="img"
              aria-label="회차 컷별 텐션 곡선"
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              className="h-24 w-full overflow-visible"
            >
              <path d={chart.areaPathD} fill="var(--color-accent-soft)" opacity={0.45} />
              <path
                d={chart.linePathD}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {chart.points.map((pt) => {
                const selected = pt.cutIndex === clampedIndex;
                return (
                  <g
                    key={pt.cutId}
                    data-testid={`story-tension-node-${pt.cutIndex}`}
                    onClick={() => setActiveCutIndex(pt.cutIndex)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={selected ? 6 : 4}
                      fill={selected ? "var(--color-accent)" : "var(--color-card)"}
                      stroke="var(--color-accent)"
                      strokeWidth={2}
                    />
                  </g>
                );
              })}
            </svg>
          ) : (
            <p className="text-xs text-fg-3">컷이 생기면 텐션 흐름이 그려져요.</p>
          )}

          {activeCut ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs">
              <span className="font-semibold text-fg tabular-nums">
                컷 #{clampedIndex + 1} ({activeCut.sceneTitle}) · {activeCut.tensionScore}점
              </span>
              <label className="inline-flex items-center gap-2 text-fg-2">
                <span>텐션 조절</span>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  data-testid="story-active-cut-tension-slider"
                  aria-label="선택 컷 텐션 점수"
                  value={activeCut.tensionScore}
                  onChange={(e) => handleChangeActiveCutTension(Number(e.target.value))}
                  className="w-24 accent-accent"
                />
              </label>
            </div>
          ) : null}

          <div role="group" aria-label="서사 페이싱 리듬 프리셋" className="flex flex-wrap gap-1.5">
            {STORY_PACING_RHYTHM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`story-pacing-preset-${preset.id}`}
                disabled={document.cuts.length === 0}
                title={preset.descriptionKo}
                onClick={() => handleApplyPacingPreset(preset.id, preset.labelKo)}
                className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
              >
                {preset.labelKo}
              </button>
            ))}
          </div>

          <div
            data-testid="story-color-script-ribbon"
            className="space-y-2 rounded-lg border border-line bg-card p-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 font-bold text-fg">
                <Palette className="size-3.5 text-accent" aria-hidden="true" />
                <span>회차 컬러 스크립트 조명 띠</span>
              </span>
              <span
                data-testid="story-color-script-monotony-badge"
                className={`font-semibold tabular-nums ${
                  colorScript.monotonyWarningCount > 0 ? "text-warn" : "text-good"
                }`}
              >
                {colorScript.monotonyWarningCount > 0
                  ? `단조 구간 ${colorScript.monotonyWarningCount}곳`
                  : "조명 리듬 양호"}
              </span>
            </div>

            {colorScript.swatches.length > 0 ? (
              <div className="flex h-6 w-full overflow-hidden rounded-md border border-line">
                {colorScript.swatches.map((sw) => (
                  <button
                    key={sw.cutId}
                    type="button"
                    onClick={() => setActiveCutIndex(sw.cutIndex)}
                    title={`#${sw.cutIndex + 1} ${sw.sceneTitle} · ${sw.moodLabelKo}`}
                    aria-label={`${sw.cutIndex + 1}번 컷 조명 ${sw.moodLabelKo}`}
                    style={{
                      background: `linear-gradient(180deg, ${sw.skyTopOklch} 0%, ${sw.accentOklch} 100%)`,
                    }}
                    className={`min-w-3 flex-1 border-r border-line/40 last:border-r-0 ${
                      sw.cutIndex === clampedIndex ? "ring-2 ring-inset ring-accent" : ""
                    }`}
                  />
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <p className="text-fg-2">{colorScript.summaryKo}</p>
              <span data-testid="story-color-script-hk-badge" className="font-semibold text-fg tabular-nums">
                {hkHarmony.summaryKo}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="story-apply-color-script-arc-btn"
                disabled={document.cuts.length === 0}
                onClick={handleApplyColorScriptArc}
                className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>감정 조명 자동 배분</span>
              </button>
              <button
                type="button"
                data-testid="story-export-color-bible-svg-btn"
                disabled={document.cuts.length === 0}
                onClick={() =>
                  triggerStoryTextDownload(
                    `${safeName}-color-script-bible.svg`,
                    exportColorScriptBibleTapestrySvg(document.title, hkHarmony),
                    "image/svg+xml;charset=utf-8",
                  )
                }
                className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
              >
                <Download className="size-3.5 text-accent" aria-hidden="true" />
                <span>컬러 바이블(.svg)</span>
              </button>
              <button
                type="button"
                data-testid="story-export-dtcg-tokens-btn"
                disabled={document.cuts.length === 0}
                onClick={() =>
                  triggerStoryTextDownload(
                    `${safeName}-color-script.tokens.json`,
                    exportEpisodeColorScriptDtcgTokensJson(document),
                    "application/json;charset=utf-8",
                  )
                }
                className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
              >
                <Download className="size-3.5 text-accent" aria-hidden="true" />
                <span>컬러 토큰(.tokens.json)</span>
              </button>
            </div>
          </div>

          <div
            data-testid="story-scroll-tempo-card"
            className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-bold text-fg">
                <Smartphone className="size-3.5 text-accent" aria-hidden="true" />
                <span>모바일 스크롤 여백 · 체류 호흡 시뮬레이터</span>
              </span>
              <span
                data-testid="story-scroll-tempo-score-badge"
                className={`font-semibold tabular-nums ${
                  scrollTempo.fatigueHotspots.length > 0 ? "text-warn" : "text-good"
                }`}
              >
                리듬 {scrollTempo.tempoHealthScore}점 · 엔딩 {scrollTempo.cliffhangerPayoffScore}점
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-fg-2 tabular-nums">{scrollTempo.summaryKo}</p>
              <button
                type="button"
                data-testid="story-equalize-scroll-tempo-btn"
                disabled={document.cuts.length === 0}
                onClick={handleEqualizeScrollTempo}
                className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
              >
                <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
                <span>스크롤 호흡·여백 자동 조율</span>
              </button>
            </div>
          </div>

          <StorySaccadeHeatmapCard
            document={document}
            onUpdateDocument={onUpdateDocument}
          />

          <StoryRetentionPaywallCard
            document={document}
            onUpdateDocument={onUpdateDocument}
          />

          <StoryDialogueNetworkCard
            document={document}
            onUpdateDocument={onUpdateDocument}
          />

          <StoryContinuityAuditCard
            document={document}
            onUpdateDocument={onUpdateDocument}
          />

          <StoryProductionScheduleCard
            document={document}
            onUpdateDocument={onUpdateDocument}
          />
        </div>

        <div className="space-y-2.5 rounded-xl border border-line bg-card p-3">
          <h4 className="text-xs font-bold text-fg">작품 공통 그림체 (8종 비주얼 DNA + 내 프리셋)</h4>
          <ArtStyleVisualCards
            presets={[...PLOTR_ART_STYLE_PRESETS, ...document.customStylePresets]}
            activeLabelKo={document.artStyle.labelKo}
            onSelect={(preset) =>
              onUpdateDocument(
                (prev) => ({ ...prev, artStyle: preset }),
                resolveJosa(`작품 전체 그림체를 '${preset.labelKo}'(으)로 설정했어요.`),
              )
            }
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={customStyleName}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && customStyleName.trim()) {
                  e.preventDefault();
                  handleSaveCustomStyle();
                }
              }}
              onChange={(e) => setCustomStyleName(e.target.value)}
              placeholder="내 커스텀 그림체 이름"
              aria-label="커스텀 그림체 이름"
              className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
            />
            <button
              type="button"
              disabled={!customStyleName.trim()}
              title={!customStyleName.trim() ? "저장할 그림체 이름을 적어 주세요" : undefined}
              onClick={handleSaveCustomStyle}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              프리셋 저장
            </button>
          </div>
        </div>
      </div>
    </details>
  );
}

export default PlotrTensionAndStylePanel;
