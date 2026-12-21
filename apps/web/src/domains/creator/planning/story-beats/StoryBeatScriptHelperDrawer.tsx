/**
 * Plotr 대본 도우미 드로어(작품 제목·분위기·분량·로그라인·세계관·트렌드 태그·
 * 5축 극적 전제 매트릭스 진단·8비트 서사 척추 대본 골격 생성·4화 유료 미리보기 미니 아크·기획 시놉시스 출고).
 */
import { Compass, FileText, Flame, Layers, PenTool } from "lucide-react";
import { useMemo } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { PLOTR_TREND_TAGS } from "./story-beat-genre-templates";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditLoglineFivePillarPremise,
  compileStructuredBeatScriptSkeleton,
  exportEditorialPitchSynopsisMarkdown,
  planEpisodeEightBeatArchitecture,
} from "./story-logline-beat-architecture-planner";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  alignHelperToSerialPaywallHooks,
  exportFourEpisodeMiniArcBlueprintJson,
  planFourEpisodePaidPreviewArc,
} from "./story-multi-episode-arc-cliffhanger-planner";
import {
  analyzeGenreTropeFreshness,
  exportGenreTropeFreshnessJson,
  weaveGenreExpectationTwistIntoHelper,
} from "./story-genre-trope-subversion-freshness-planner";
import {
  analyzePitchTitleAndCtrPhonetics,
  exportPlatformLaunchCtrCardJson,
  sharpenPitchTitleAndLaunchTags,
} from "./story-pitch-title-ctr-phonetics-optimizer";

export interface PlotrScriptHelperDrawerProps {
  readonly document: PlotrDocumentState;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    feedback?: string,
  ) => void;
  readonly onGenerateDraft: () => void;
  readonly onExtractCharacters: () => void;
  readonly busy?: boolean;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrScriptHelperDrawer({
  document: doc,
  onUpdateDocument,
  onGenerateDraft,
  onExtractCharacters,
  busy = false,
}: PlotrScriptHelperDrawerProps) {
  const t = useBilingual("studio.storyScript.helper");
  const premiseAudit = useMemo(() => auditLoglineFivePillarPremise(doc), [doc]);
  const beatPlan = useMemo(() => planEpisodeEightBeatArchitecture(doc), [doc]);
  const miniArc = useMemo(() => planFourEpisodePaidPreviewArc(doc), [doc]);
  const launchCtr = useMemo(() => analyzePitchTitleAndCtrPhonetics(doc), [doc]);
  const tropeFreshness = useMemo(() => analyzeGenreTropeFreshness(doc), [doc]);
  const safeName = (doc.title.trim() || "story-episode").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");

  const handleCompileBeatSkeleton = () => {
    const compiled = compileStructuredBeatScriptSkeleton(doc);
    onUpdateDocument(
      () => compiled.nextDocument,
      `5축 로그라인 전제를 보강하고 ${compiled.beatPlan.targetCutCount}컷 8비트 대본 골격을 설계했어요.`,
    );
  };

  const handleAlignMiniArcHooks = () => {
    const aligned = alignHelperToSerialPaywallHooks(doc);
    onUpdateDocument(
      () => aligned.nextDocument,
      "4화 유료 미리보기 재결제 흐름에 맞춰 연재 범위와 마지막 컷 절단 클리프행어 후크를 강화했어요.",
    );
  };

  const handleExportMiniArcJson = () => {
    const json = exportFourEpisodeMiniArcBlueprintJson(doc);
    triggerStoryTextDownload(`${safeName}-four-episode-arc.season.json`, json, "application/json;charset=utf-8");
  };

  const handleExportPitchSynopsis = () => {
    const md = exportEditorialPitchSynopsisMarkdown(doc);
    triggerStoryTextDownload(`${safeName}-pitch-synopsis.md`, md, "text/markdown;charset=utf-8");
  };

  return (
    <div
      data-testid="plotr-script-helper-drawer"
      className="space-y-3 rounded-xl border border-line bg-panel p-3"
    >
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs font-semibold text-fg-2">
          {t("장르", "Genre")}
          <input
            type="text"
            value={doc.helper.genre}
            onChange={(event) => onUpdateDocument((prev) => ({
              ...prev, helper: { ...prev.helper, genre: event.target.value },
            }))}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
          />
        </label>
        <label className="text-xs font-semibold text-fg-2">
          {t("대상 독자", "Audience")}
          <input
            type="text"
            value={doc.helper.targetReader}
            onChange={(event) => onUpdateDocument((prev) => ({
              ...prev, helper: { ...prev.helper, targetReader: event.target.value },
            }))}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
          />
        </label>
        <label className="text-xs font-semibold text-fg-2">
          {t("이야기 범위", "Story scope")}
          <select
            value={doc.helper.scope}
            onChange={(event) => {
              const scope = event.target.value;
              if (scope === "oneshot" || scope === "series-ep1") {
                onUpdateDocument((prev) => ({ ...prev, helper: { ...prev.helper, scope } }));
              }
            }}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
          >
            <option value="oneshot">{t("단편", "One-shot")}</option>
            <option value="series-ep1">{t("연재 첫 회", "Series premiere")}</option>
          </select>
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-xs font-semibold text-fg-2">
          작품 제목
          <input
            type="text"
            value={doc.title}
            onChange={(e) =>
              onUpdateDocument((prev) => ({ ...prev, title: e.target.value }))
            }
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
          />
        </label>
        <label className="text-xs font-semibold text-fg-2">
          분위기
          <input
            type="text"
            value={doc.helper.mood}
            onChange={(e) =>
              onUpdateDocument((prev) => ({
                ...prev,
                helper: { ...prev.helper, mood: e.target.value },
              }))
            }
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
          />
        </label>
        <label className="text-xs font-semibold text-fg-2">
          분량
          <select
            value={doc.helper.length}
            onChange={(e) =>
              onUpdateDocument((prev) => ({
                ...prev,
                helper: {
                  ...prev.helper,
                  length: e.target.value as PlotrDocumentState["helper"]["length"],
                },
              }))
            }
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
          >
            <option value="short">{t("짧게 (4컷)", "Short (4 panels)")}</option>
            <option value="medium">{t("보통 (8컷)", "Medium (8 panels)")}</option>
            <option value="long">{t("길게 (16컷)", "Long (16 panels)")}</option>
          </select>
        </label>
      </div>
      <label className="block text-xs font-semibold text-fg-2">
        한 줄 소재 (로그라인)
        <input
          type="text"
          value={doc.helper.logline}
          onChange={(e) =>
            onUpdateDocument((prev) => ({
              ...prev,
              helper: { ...prev.helper, logline: e.target.value },
            }))
          }
          placeholder="예: 파혼 직전으로 돌아온 영애가 북부 공작에게 역제안한다"
          className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
        />
      </label>

      <div
        data-testid="story-logline-premise-audit-card"
        className="space-y-1.5 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
          <span className="font-bold text-fg">로그라인 5축 극적 전제 &amp; {beatPlan.targetCutCount}컷 8비트 설계</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              data-testid="story-trope-freshness-badge"
              className={`rounded border px-1.5 py-0.5 font-semibold ${
                tropeFreshness.needsSubversionTwist
                  ? "border-warn/45 bg-warn/10 text-warn"
                  : "border-good/45 bg-good/10 text-good"
              }`}
            >
              {tropeFreshness.summaryKo}
            </span>
            <span
              data-testid="story-launch-ctr-badge"
              className={`rounded border px-1.5 py-0.5 font-semibold ${
                launchCtr.needsLaunchTitlePolish
                  ? "border-warn/45 bg-warn/10 text-warn"
                  : "border-good/45 bg-good/10 text-good"
              }`}
            >
              {launchCtr.summaryKo}
            </span>
            <span
              data-testid="story-mini-arc-momentum-badge"
              className={`rounded border px-1.5 py-0.5 font-semibold ${
                miniArc.needsPaywallHookBoost
                  ? "border-warn/45 bg-warn/10 text-warn"
                  : "border-good/45 bg-good/10 text-good"
              }`}
            >
              4화 미리보기 탄력 {miniArc.repurchaseMomentumScore}점
            </span>
            <span
              data-testid="story-logline-premise-score-badge"
              className={`font-semibold ${
                premiseAudit.missingPillarIds.length === 0 ? "text-good" : "text-accent"
              }`}
            >
              전제 {premiseAudit.completenessScore}점 ({premiseAudit.presentCount}/5축) · 엔딩 텐션 {beatPlan.endingHookTension}점
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {premiseAudit.pillars.map((pillar) => (
            <span
              key={pillar.id}
              className={`rounded border px-1.5 py-0.5 font-medium ${
                pillar.present
                  ? "border-accent/40 bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-3"
              }`}
            >
              {pillar.present ? "✓ " : "+ "}
              {pillar.labelKo}
            </span>
          ))}
        </div>
      </div>

      <label className="block text-xs font-semibold text-fg-2">
        작품 설정 (시대·세계관: 웹소설 원고 분석 시 먼저 반영)
        <input
          type="text"
          value={doc.helper.worldSettingNote}
          onChange={(e) =>
            onUpdateDocument((prev) => ({
              ...prev,
              helper: { ...prev.helper, worldSettingNote: e.target.value },
            }))
          }
          placeholder="예: 19세기 유리온실 제국, 시간 마력이 깃든 회중시계"
          className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
        />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {PLOTR_TREND_TAGS.map((tag) => {
          const active = doc.helper.trendTags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={active}
              onClick={() =>
                onUpdateDocument((prev) => {
                  const exists = prev.helper.trendTags.includes(tag);
                  return {
                    ...prev,
                    helper: {
                      ...prev.helper,
                      trendTags: exists
                        ? prev.helper.trendTags.filter((t) => t !== tag)
                        : [...prev.helper.trendTags, tag],
                    },
                  };
                })
              }
              className={`${BTN} ${
                active
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2"
              }`}
            >
              #{tag}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="plotr-generate-draft-btn"
          disabled={busy}
          aria-busy={busy}
          onClick={onGenerateDraft}
          className={`${BTN} border-accent bg-accent text-on-accent`}
        >
          <Compass className="size-3.5" aria-hidden="true" />
          <span>{busy ? t("대본 초안 작성 중", "Writing a script draft") : t("대본 초안 쓰기", "Write a script draft")}</span>
        </button>
        <button
          type="button"
          data-testid="story-compile-beat-skeleton-btn"
          disabled={busy}
          onClick={handleCompileBeatSkeleton}
          className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
        >
          <PenTool className="size-3.5" aria-hidden="true" />
          <span>5축 전제 보강 &amp; {beatPlan.targetCutCount}컷 비트 골격</span>
        </button>
        <button
          type="button"
          onClick={onExtractCharacters}
          disabled={!doc.rawScript.trim()}
          title={!doc.rawScript.trim() ? "먼저 대본을 적어 주세요" : undefined}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
        >
          대본에서 인물·배경 뽑기
        </button>
        <button
          type="button"
          data-testid="story-align-mini-arc-hooks-btn"
          disabled={busy}
          onClick={handleAlignMiniArcHooks}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Flame className="size-3.5 text-accent" aria-hidden="true" />
          <span>4화 미리보기 절단 후크 정렬</span>
        </button>
        <button
          type="button"
          data-testid="story-export-mini-arc-json-btn"
          onClick={handleExportMiniArcJson}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Layers className="size-3.5 text-accent" aria-hidden="true" />
          <span>4화 미니 아크(.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-sharpen-launch-ctr-btn"
          disabled={busy}
          onClick={() => {
            const sharpened = sharpenPitchTitleAndLaunchTags(doc);
            onUpdateDocument(
              () => sharpened.nextDocument,
              `모바일 2줄 썸네일 음절과 초성·역설 후크에 맞춰 런칭 타이틀(CTR ${sharpened.afterReport.ctrReadinessScore}점)과 태그를 다듬었어요.`,
            );
          }}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Flame className="size-3.5 text-accent" aria-hidden="true" />
          <span>런칭 타이틀 CTR 다듬기</span>
        </button>
        <button
          type="button"
          data-testid="story-export-launch-ctr-json-btn"
          onClick={() =>
            triggerStoryTextDownload(
              `${safeName}-launch-ctr-card.json`,
              exportPlatformLaunchCtrCardJson(doc),
              "application/json;charset=utf-8",
            )
          }
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>런칭 CTR 카드(.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-weave-trope-twist-btn"
          disabled={busy}
          onClick={() => {
            const woven = weaveGenreExpectationTwistIntoHelper(doc);
            onUpdateDocument(
              () => woven.nextDocument,
              `장르 왕도 쾌감은 유지한 채 클리셰 피로를 뒤집는 전복 제약 규칙을 보강했어요(참신성 ${woven.afterReport.hedonicFreshnessScore}점).`,
            );
          }}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Flame className="size-3.5 text-accent" aria-hidden="true" />
          <span>클리셰 전복 규칙 보강</span>
        </button>
        <button
          type="button"
          data-testid="story-export-trope-matrix-json-btn"
          onClick={() =>
            triggerStoryTextDownload(
              `${safeName}-trope-freshness.trope-matrix.json`,
              exportGenreTropeFreshnessJson(doc),
              "application/json;charset=utf-8",
            )
          }
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>참신성 매트릭스(.json)</span>
        </button>
        <button
          type="button"
          data-testid="story-export-pitch-synopsis-md-btn"
          onClick={handleExportPitchSynopsis}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>기획 시놉시스(.md)</span>
        </button>
      </div>
    </div>
  );
}

export default PlotrScriptHelperDrawer;
