import { AlertTriangle, CheckCircle2, FileText, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";

import type { StoryworldProject } from "../studio-storyworld-causality";
import {
  EVIDENCE_BASIS_LABELS,
  type ReverseWorldviewReport,
} from "./reverse-analysis-types";
import {
  evaluateReverseContinuityGuardrail,
  type ContinuityGuardrailKind,
  type ContinuityGuardrailSeverity,
} from "./reverse-continuity-guardrail";
import { parseEpisodeSourcesFromStoryworld } from "./reverse-episode-parser";

export interface StudioReverseContinuityGuardPanelProps {
  readonly report: ReverseWorldviewReport;
  readonly project?: StoryworldProject;
}

type GuardSourceMode = "draft" | "storyworld";
type SeverityFilter = "all" | ContinuityGuardrailSeverity;
type KindFilter = "all" | ContinuityGuardrailKind;

const KIND_LABELS: Readonly<Record<ContinuityGuardrailKind, string>> = Object.freeze({
  "speech-style-drift": "말투·호흡",
  "timeline-or-prop-conflict": "타임라인·소품·복선",
  "absent-character-reference": "인물·오타",
});

function defaultTargetEpisode(report: ReverseWorldviewReport): number {
  const maxEp = report.timeline.reduce((max, row) => Math.max(max, row.episodeNumber), 0);
  return Math.max(1, maxEp > 0 ? maxEp + 1 : report.episodeCount + 1);
}

function buildStoryworldDraftForEpisode(
  project: StoryworldProject | undefined,
  episodeNumber: number,
): {
  readonly text: string;
  readonly matchedEpisodeCount: number;
  readonly availableEpisodes: readonly number[];
} {
  if (!project) return { text: "", matchedEpisodeCount: 0, availableEpisodes: [] };
  const episodes = parseEpisodeSourcesFromStoryworld(project);
  const exact = episodes.filter((ep) => ep.episodeNumber === episodeNumber);
  const text = exact
    .map((ep) => ep.rawText)
    .filter((body) => body.trim().length > 0)
    .join("\n\n");
  return {
    text,
    matchedEpisodeCount: exact.length,
    availableEpisodes: [...new Set(episodes.map((ep) => ep.episodeNumber))].sort((a, b) => a - b),
  };
}

export function StudioReverseContinuityGuardPanel({
  report,
  project,
}: StudioReverseContinuityGuardPanelProps) {
  const [sourceMode, setSourceMode] = useState<GuardSourceMode>("draft");
  const [draftText, setDraftText] = useState("");
  const [targetEpisode, setTargetEpisode] = useState<number>(() => defaultTargetEpisode(report));
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");

  const storyworldSnapshot = useMemo(
    () => buildStoryworldDraftForEpisode(project, targetEpisode),
    [project, targetEpisode],
  );

  const activeDraftText = sourceMode === "storyworld" ? storyworldSnapshot.text : draftText;

  const evaluation = useMemo(
    () =>
      evaluateReverseContinuityGuardrail({
        report,
        draftText: activeDraftText,
        targetEpisodeNumber: targetEpisode,
      }),
    [report, activeDraftText, targetEpisode],
  );

  const filteredIssues = useMemo(
    () =>
      evaluation.issues.filter((issue) => {
        if (severityFilter !== "all" && issue.severity !== severityFilter) return false;
        if (kindFilter !== "all" && issue.kind !== kindFilter) return false;
        return true;
      }),
    [evaluation.issues, severityFilter, kindFilter],
  );

  return (
    <div
      className="space-y-4 text-[var(--color-fg)] [word-break:keep-all]"
      data-testid="reverse-continuity-guard-panel"
    >
      <div className="space-y-2 border-b border-[var(--color-line)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck aria-hidden className="text-[var(--color-accent)]" size={16} />
            <h3 className="text-sm font-bold">실시간 설정 가드레일 (₩0 온디바이스)</h3>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--color-fg-2)]">
            <span>점검 회차</span>
            <input
              aria-label="점검 대상 회차"
              className="min-h-11 w-20 rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-canvas)] px-2.5 text-center font-mono text-sm tabular-nums text-[var(--color-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
              min={1}
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (Number.isFinite(parsed) && parsed >= 1) setTargetEpisode(parsed);
              }}
              type="number"
              value={targetEpisode}
            />
          </label>
        </div>

        <div aria-label="점검 대상 선택" className="flex flex-wrap gap-2" role="group">
          <button
            aria-pressed={sourceMode === "draft"}
            className={
              sourceMode === "draft"
                ? "storyworld-button storyworld-button--primary min-h-11 px-3 text-xs transition-colors duration-150 motion-reduce:transition-none"
                : "storyworld-button min-h-11 px-3 text-xs transition-colors duration-150 motion-reduce:transition-none"
            }
            onClick={() => setSourceMode("draft")}
            type="button"
          >
            <FileText aria-hidden size={14} /> 초고 직접 점검
          </button>
          {project ? (
            <button
              aria-pressed={sourceMode === "storyworld"}
              className={
                sourceMode === "storyworld"
                  ? "storyworld-button storyworld-button--primary min-h-11 px-3 text-xs transition-colors duration-150 motion-reduce:transition-none"
                  : "storyworld-button min-h-11 px-3 text-xs transition-colors duration-150 motion-reduce:transition-none"
              }
              onClick={() => setSourceMode("storyworld")}
              type="button"
            >
              활성 스토리월드 장면 점검 ({project.scenes.filter((scene) => !scene.disabled).length}장면)
            </button>
          ) : null}
        </div>

        {sourceMode === "draft" ? (
          <div>
            <label className="sr-only" htmlFor="reverse-guardrail-draft-input">
              실시간 설정 가드 초고 입력
            </label>
            <textarea
              className="min-h-24 w-full rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-canvas)] p-3 text-sm text-[var(--color-fg)] placeholder:text-[var(--color-fg-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
              id="reverse-guardrail-draft-input"
              onChange={(event) => setDraftText(event.target.value)}
              placeholder={"다음 화 대사나 지문을 입력하면 말투 이탈·사망 인물 발화·소품/복선 충돌·인물 오타를 바로 잡아줘요.\n예) 서진: \"선배, 지금 보고하겠습니다.\""}
              value={draftText}
            />
          </div>
        ) : (
          <p className="rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] px-3 py-2 text-xs text-[var(--color-fg-2)]">
            {storyworldSnapshot.matchedEpisodeCount > 0
              ? `현재 스토리월드 ${targetEpisode}화 활성 장면 ${storyworldSnapshot.matchedEpisodeCount}개를 역분석 세계관 기준으로 실시간 대조하고 있어요.`
              : `${targetEpisode}화와 일치하는 스토리월드 장면이 없어요. 점검 회차를 변경하거나 초고 직접 점검을 이용해 주세요.${storyworldSnapshot.availableEpisodes.length > 0 ? ` (보유 회차: ${storyworldSnapshot.availableEpisodes.join(", ")}화)` : ""}`}
          </p>
        )}

        <p aria-live="polite" className="text-xs font-medium tabular-nums text-[var(--color-fg-2)]" role="status">
          {evaluation.summaryKo}
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="심각도 필터">
        {(
          [
            { id: "all", label: `전체 (${evaluation.issues.length})` },
            { id: "error", label: `오류 (${evaluation.errorCount})` },
            { id: "warn", label: `주의 (${evaluation.warnCount})` },
          ] as const
        ).map((item) => (
          <button
            aria-pressed={severityFilter === item.id}
            className={
              severityFilter === item.id
                ? "storyworld-button storyworld-button--primary min-h-11 px-3 text-xs tabular-nums transition-colors duration-150 motion-reduce:transition-none"
                : "storyworld-button min-h-11 px-3 text-xs tabular-nums transition-colors duration-150 motion-reduce:transition-none"
            }
            key={item.id}
            onClick={() => setSeverityFilter(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="이슈 유형 필터">
        {(
          [
            { id: "all", label: "모든 유형" },
            { id: "speech-style-drift", label: KIND_LABELS["speech-style-drift"] },
            { id: "timeline-or-prop-conflict", label: KIND_LABELS["timeline-or-prop-conflict"] },
            { id: "absent-character-reference", label: KIND_LABELS["absent-character-reference"] },
          ] as const
        ).map((item) => (
          <button
            aria-pressed={kindFilter === item.id}
            className={
              kindFilter === item.id
                ? "storyworld-button storyworld-button--primary min-h-11 px-3 text-xs transition-colors duration-150 motion-reduce:transition-none"
                : "storyworld-button min-h-11 px-3 text-xs transition-colors duration-150 motion-reduce:transition-none"
            }
            key={item.id}
            onClick={() => setKindFilter(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>

      {filteredIssues.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-canvas)] px-3 py-3 text-xs text-[var(--color-fg-2)]">
          <CheckCircle2 aria-hidden size={15} />
          <span>
            {activeDraftText.trim()
              ? "선택한 필터 조건에 해당하는 설정 이탈이 없어요."
              : "위 입력창에 대사를 적거나 스토리월드 장면 점검을 켜면 바로 확인할 수 있어요."}
          </span>
        </div>
      ) : (
        <ul className="space-y-2" data-testid="reverse-guardrail-issue-list">
          {filteredIssues.map((issue) => (
            <li
              className="space-y-1.5 rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-canvas)] p-3 text-sm"
              key={issue.id}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={
                    issue.severity === "error"
                      ? "inline-flex items-center gap-1 rounded border border-bad bg-bad-soft px-2 py-0.5 text-[11px] font-bold text-bad"
                      : "inline-flex items-center gap-1 rounded border border-warn bg-warning-soft px-2 py-0.5 text-[11px] font-bold text-warn"
                  }
                >
                  <AlertTriangle aria-hidden size={12} />
                  {issue.severity === "error" ? "오류" : "주의"}
                </span>
                <span className="inline-flex items-center rounded border border-[var(--color-line-strong)] px-2 py-0.5 text-[11px] font-semibold text-[var(--color-fg-2)]">
                  {KIND_LABELS[issue.kind]}
                </span>
                {issue.speakerName ? (
                  <span className="text-xs font-medium text-[var(--color-fg-2)]">
                    화자: {issue.speakerName}
                  </span>
                ) : null}
                {typeof issue.lineIndex === "number" ? (
                  <span className="font-mono text-xs tabular-nums text-[var(--color-fg-2)]">
                    {issue.lineIndex + 1}번째 줄
                  </span>
                ) : null}
              </div>

              <p className="font-semibold text-[var(--color-fg)]">{issue.titleKo}</p>
              <p className="text-xs leading-relaxed text-[var(--color-fg-2)]">{issue.detailKo}</p>

              {issue.evidence.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {issue.evidence.map((ev, index) => (
                    <span
                      className="inline-flex max-w-full items-center gap-1 rounded border border-[var(--color-line)] px-2 py-0.5 text-[11px] text-[var(--color-fg-2)]"
                      key={`${issue.id}:ev:${index}`}
                    >
                      <strong className="shrink-0 text-[var(--color-fg)]">
                        {ev.episodeNumber}화 · {EVIDENCE_BASIS_LABELS[ev.basis]}
                      </strong>
                      <span className="truncate">“{ev.quote}”</span>
                    </span>
                  ))}
                </div>
              ) : null}

              <p className="border-t border-[var(--color-line)] pt-1.5 text-xs text-[var(--color-fg)]">
                <strong>수정 제안:</strong> {issue.suggestionKo}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
