/**
 * 모션 웹툰 회차 마스터 타임라인 스트립 · 일괄 연출 프리셋 · 출고 프리플라이트 QA · 대사 오디오 명료도 보정 · 5-Lens 역전송 바.
 */

import { ArrowUpRight, CheckCircle2, Download, RotateCcw, ShieldCheck, Sparkles, Volume2, Wand2 } from "lucide-react";
import type { JSX } from "react";
import { useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { stageMotionEpisodeToFreshIdeas } from "../fresh-ideas/fresh-ideas-channel-motion-bridge";

import {
  auditEpisodeDialogueAudioClarity,
  autoFixEpisodeDialogueAudioClarity,
} from "./episode-dialogue-audio-clarity";
import {
  auditEpisodeProvenanceAndRights,
  serializeEpisodeRightsBomJson,
} from "./episode-provenance-rights-audit";
import {
  applyEpisodeBatchPreset,
  auditEpisodePreflightQa,
  autoFixEpisodePreflightQa,
  syncSelectedCutStyleAcrossEpisode,
  type EpisodeBatchPresetId,
} from "./motion-webtoon-episode-ops";
import type { MotionEpisode } from "./motion-webtoon-model";

export interface MotionWebtoonEpisodeMasterQaBarProps {
  readonly episode: MotionEpisode;
  readonly selectedCutId: string | null;
  readonly onSelectCut: (cutId: string) => void;
  readonly onEpisodeChange: (next: MotionEpisode) => void;
}

const BATCH_PRESETS: readonly {
  readonly id: EpisodeBatchPresetId;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "shorts-snappy", ko: "숏폼 쾌속 (3.5초)", en: "Shorts Snappy (3.5s)" },
  { id: "cinematic-webtoon", ko: "시네마틱 (6초)", en: "Cinematic (6s)" },
  { id: "action-climax", ko: "액션 클라이맥스 (4초)", en: "Action Climax (4s)" },
];

export function MotionWebtoonEpisodeMasterQaBar(
  props: MotionWebtoonEpisodeMasterQaBarProps,
): JSX.Element | null {
  const { episode, selectedCutId, onSelectCut, onEpisodeChange } = props;
  const t = useBilingual("motion-webtoon");
  const [undoEpisode, setUndoEpisode] = useState<MotionEpisode | null>(null);
  const [statusNote, setStatusNote] = useState<{
    readonly ko: string;
    readonly en: string;
  } | null>(null);

  const report = useMemo(() => auditEpisodePreflightQa(episode), [episode]);
  const provenanceReport = useMemo(
    () => auditEpisodeProvenanceAndRights(episode),
    [episode],
  );
  const audioClarityReport = useMemo(
    () => auditEpisodeDialogueAudioClarity(episode),
    [episode],
  );

  if (episode.cuts.length === 0) {
    return null;
  }

  const budgetLabel =
    report.budgetStatus === "all-platforms-ok"
      ? t(
          `${report.totalDurationSeconds.toFixed(1)}초 · Shorts·Reels·TikTok 60초 적합`,
          `${report.totalDurationSeconds.toFixed(1)}s · Fits Shorts/Reels/TikTok (<=60s)`,
        )
      : report.budgetStatus === "shorts-over-60s"
        ? t(
            `${report.totalDurationSeconds.toFixed(1)}초 · Reels·TikTok 적합 (Shorts 60초 초과)`,
            `${report.totalDurationSeconds.toFixed(1)}s · Fits Reels/TikTok (>60s Shorts)`,
          )
        : t(
            `${report.totalDurationSeconds.toFixed(1)}초 · 장편 웹툰 무비 (>90초)`,
            `${report.totalDurationSeconds.toFixed(1)}s · Long-form Webtoon Movie (>90s)`,
          );

  const handleApplyBatchPreset = (preset: (typeof BATCH_PRESETS)[number]) => {
    setUndoEpisode(episode);
    const next = applyEpisodeBatchPreset(episode, preset.id);
    onEpisodeChange(next);
    setStatusNote({
      ko: `전체 ${episode.cuts.length}개 컷에 '${preset.ko}' 연출·덕킹 프리셋을 일괄 적용했어요.`,
      en: `Applied '${preset.en}' preset across all ${episode.cuts.length} cuts.`,
    });
  };

  const handleSyncSelectedCut = () => {
    const targetId = selectedCutId ?? episode.cuts[0]?.id;
    if (!targetId) return;
    setUndoEpisode(episode);
    const next = syncSelectedCutStyleAcrossEpisode(episode, targetId);
    onEpisodeChange(next);
    setStatusNote({
      ko: `선택한 컷의 이징·전환·BGM 덕킹 설정을 전체 ${episode.cuts.length}개 컷에 동기화했어요.`,
      en: `Synced selected cut easing, transition, and ducking across ${episode.cuts.length} cuts.`,
    });
  };

  const handleAutoFix = () => {
    const fixed = autoFixEpisodePreflightQa(episode);
    if (fixed.fixedCount === 0) return;
    setUndoEpisode(episode);
    onEpisodeChange(fixed.episode);
    setStatusNote({
      ko: `출고 전 점검 이슈 ${fixed.fixedCount}건(대사 타이밍·BGM 덕킹·화자 연결)을 자동 보정했어요.`,
      en: `Auto-fixed ${fixed.fixedCount} preflight issue(s) across the episode.`,
    });
  };

  const handleAutoFixAudioClarity = () => {
    const fixed = autoFixEpisodeDialogueAudioClarity(episode);
    if (fixed.fixedCutCount === 0) return;
    setUndoEpisode(episode);
    onEpisodeChange(fixed.episode);
    setStatusNote({
      ko: `대사 구간 오디오 명료도 보정 완료: 덕킹 -10dB ${fixed.duckedCutCount}컷 · 효과음 비겹침 스태거링 ${fixed.staggeredSfxCount}개.`,
      en: `Dialogue audio clarity fixed: ${fixed.duckedCutCount} ducked cut(s) · ${fixed.staggeredSfxCount} staggered SFX cue(s).`,
    });
  };

  const handleSendToFreshIdeas = () => {
    const handoff = stageMotionEpisodeToFreshIdeas(episode);
    setStatusNote({
      ko: `현재 회차(${handoff.cutCount}컷 · ${handoff.totalDurationSeconds.toFixed(1)}초 · 준비도 ${handoff.readinessScore}점)를 5-Lens 리믹스·12채널 홍보 작업대로 전송했어요.`,
      en: `Sent episode (${handoff.cutCount} cuts · ${handoff.totalDurationSeconds.toFixed(1)}s · Readiness ${handoff.readinessScore}/100) to 5-Lens Remix & Promo workbench.`,
    });
  };

  const handleUndo = () => {
    if (!undoEpisode) return;
    onEpisodeChange(undoEpisode);
    setUndoEpisode(null);
    setStatusNote({
      ko: "일괄 연출·자동 보정 이전 회차 상태로 되돌렸어요.",
      en: "Restored episode state before batch update.",
    });
  };

  const handleExportRightsBom = () => {
    const bomJson = serializeEpisodeRightsBomJson(episode, provenanceReport);
    const blob = new Blob([bomJson], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${episode.id}-rights-bom.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatusNote({
      ko: `회차 레시피·권리 무결성 명세서(Rights BOM · ${provenanceReport.lockedCutCount}/${provenanceReport.totalCutCount}컷 박제)를 내보냈어요.`,
      en: `Exported episode provenance & Rights BOM (${provenanceReport.lockedCutCount}/${provenanceReport.totalCutCount} cuts locked).`,
    });
  };

  return (
    <section
      data-testid="mw-episode-master-qa-bar"
      aria-label={t(
        "회차 마스터 타임라인 및 일괄 연출 워크벤치",
        "Episode master timeline and batch direction workbench",
      )}
      className="mw-panel mb-3 flex min-w-0 flex-col gap-2.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-sm font-semibold text-fg">
          {t(
            "회차 마스터 타임라인 · 일괄 연출 · 출고 점검",
            "Episode Master Timeline · Batch Direction · Preflight QA",
          )}
        </h2>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs tabular-nums">
          <span
            data-testid="mw-master-budget-badge"
            className="rounded-md border border-line bg-card px-2 py-1 text-fg-2"
          >
            {budgetLabel}
          </span>
          <span
            data-testid="mw-master-qa-score"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold ${
              report.issues.length === 0
                ? "border-accent text-accent"
                : "border-warn text-warn"
            }`}
          >
            <CheckCircle2 size={12} aria-hidden="true" />
            {t(`출고 준비도 ${report.readinessScore}점`, `Readiness ${report.readinessScore}/100`)}
          </span>
          <span
            data-testid="mw-provenance-lock-badge"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold ${
              provenanceReport.readyForCommercialDelivery
                ? "border-good text-good"
                : "border-bad text-bad"
            }`}
          >
            <ShieldCheck size={12} aria-hidden="true" />
            {t(
              `레시피·권리 ${provenanceReport.provenanceScore}점 (${provenanceReport.lockedCutCount}/${provenanceReport.totalCutCount}컷)`,
              `Provenance ${provenanceReport.provenanceScore}/100 (${provenanceReport.lockedCutCount}/${provenanceReport.totalCutCount})`,
            )}
          </span>
          {audioClarityReport.spokenCutCount > 0 && (
            <span
              data-testid="mw-audio-clarity-badge"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold ${
                audioClarityReport.readyForAudioBounce
                  ? "border-good text-good"
                  : "border-warn text-warn"
              }`}
            >
              <Volume2 size={12} aria-hidden="true" />
              {t(
                `대사 오디오 명료도 ${audioClarityReport.clarityScore}점`,
                `Voice clarity ${audioClarityReport.clarityScore}/100`,
              )}
            </span>
          )}
        </div>
      </div>

      {provenanceReport.issues.length > 0 && (
        <div
          data-testid="mw-provenance-issues"
          className="rounded-lg border border-bad/40 bg-panel px-2.5 py-1.5 text-xs text-fg-2"
        >
          {provenanceReport.issues.map((issue) => (
            <p key={issue.code} className="m-0 leading-5">
              <span className="font-semibold text-bad">
                {t(issue.titleKo, issue.titleEn ?? `Provenance alert (${issue.code})`)}
              </span>
              {" · "}
              <span>
                {t(
                  issue.detailKo,
                  issue.detailEn ??
                    `Review provenance consistency on cuts ${issue.cutIndices.map((i) => i + 1).join(", ")}.`,
                )}
              </span>
            </p>
          ))}
        </div>
      )}

      {audioClarityReport.issues.length > 0 && (
        <div
          data-testid="mw-audio-clarity-issues"
          className="rounded-lg border border-warn/40 bg-panel px-2.5 py-1.5 text-xs text-fg-2"
        >
          {audioClarityReport.issues.map((issue) => (
            <p key={`${issue.code}-${issue.cutId}`} className="m-0 leading-5">
              <span className="font-semibold text-warn">
                {t(issue.titleKo, issue.titleEn)}
              </span>
              {" · "}
              <span>{t(issue.detailKo, issue.detailEn)}</span>
            </p>
          ))}
        </div>
      )}

      <div
        data-testid="mw-episode-master-strip"
        role="group"
        aria-label={t("전체 회차 컷 타임라인 점프 바", "Episode cut timeline jump strip")}
        className="flex min-w-0 flex-wrap gap-1 sm:flex-nowrap"
      >
        {report.segments.map((seg) => {
          const active = seg.cutId === (selectedCutId ?? episode.cuts[0]?.id);
          return (
            <button
              key={seg.cutId}
              type="button"
              data-testid={`mw-master-segment-${seg.cutIndex}`}
              aria-pressed={active}
              onClick={() => onSelectCut(seg.cutId)}
              style={{ flexGrow: Math.max(1, Math.round(seg.durationSeconds * 10)) }}
              className={`mw-btn min-h-11! min-w-0 basis-20 px-2 py-1 font-mono text-[11px] tabular-nums ${
                active ? "mw-btn-primary" : "text-fg-2"
              }`}
            >
              <span className="truncate">
                {`C${seg.cutIndex + 1} · ${seg.startSeconds.toFixed(1)}–${seg.endSeconds.toFixed(1)}s`}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {BATCH_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`mw-batch-preset-${preset.id}`}
            onClick={() => handleApplyBatchPreset(preset)}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
          >
            <Sparkles size={12} aria-hidden="true" />
            <span>{t(preset.ko, preset.en)}</span>
          </button>
        ))}

        {episode.cuts.length > 1 && (
          <button
            type="button"
            data-testid="mw-batch-sync-selected-cut-btn"
            onClick={handleSyncSelectedCut}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
          >
            <Wand2 size={12} aria-hidden="true" />
            <span>
              {t("선택 컷 연출·덕킹 전체 동기화", "Sync selected cut style to all")}
            </span>
          </button>
        )}

        <button
          type="button"
          data-testid="mw-master-send-fresh-ideas-btn"
          onClick={handleSendToFreshIdeas}
          className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-accent border-accent"
        >
          <ArrowUpRight size={13} aria-hidden="true" />
          <span>{t("5-Lens 홍보·리믹스로 전송", "Send to 5-Lens Remix & Promo")}</span>
        </button>

        <button
          type="button"
          data-testid="mw-export-rights-bom-btn"
          onClick={handleExportRightsBom}
          className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg"
        >
          <Download size={13} aria-hidden="true" />
          <span>{t("Rights BOM 내보내기", "Export Rights BOM")}</span>
        </button>

        {!audioClarityReport.readyForAudioBounce && (
          <button
            type="button"
            data-testid="mw-audio-clarity-autofix-btn"
            onClick={handleAutoFixAudioClarity}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-accent border-accent"
          >
            <Volume2 size={13} aria-hidden="true" />
            <span>
              {t(
                `대사 덕킹·효과음 충돌 ${audioClarityReport.issues.length}건 보정`,
                `Fix ${audioClarityReport.issues.length} dialogue audio collision(s)`,
              )}
            </span>
          </button>
        )}

        {report.autoFixableCount > 0 && (
          <button
            type="button"
            data-testid="mw-master-qa-autofix-btn"
            onClick={handleAutoFix}
            className="mw-btn mw-btn-primary min-h-11! inline-flex items-center gap-1 px-3 text-xs font-semibold"
          >
            <Wand2 size={13} aria-hidden="true" />
            <span>
              {t(
                `출고 이슈 ${report.autoFixableCount}건 자동 보정`,
                `Auto-fix ${report.autoFixableCount} preflight issue(s)`,
              )}
            </span>
          </button>
        )}

        {undoEpisode && (
          <button
            type="button"
            data-testid="mw-episode-batch-undo-btn"
            onClick={handleUndo}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-3 text-xs font-semibold text-accent border-accent"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>{t("되돌리기", "Undo")}</span>
          </button>
        )}
      </div>

      {statusNote && (
        <p
          data-testid="mw-episode-master-status"
          role="status"
          className="m-0 text-xs font-semibold text-accent"
        >
          {t(statusNote.ko, statusNote.en)}
        </p>
      )}
    </section>
  );
}
