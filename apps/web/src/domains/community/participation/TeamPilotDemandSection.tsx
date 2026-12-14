import {
  TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
  type TeamCollaborationDemandSummary,
} from "@toonstudio/contracts/community-participation";
import { BarChart3, ChevronDown, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { getTeamCollaborationDemandSummary } from "./participation-api";
import { PARTICIPATION_BUTTON, PARTICIPATION_PRIMARY } from "./ParticipationQuestion";
import { TeamCollaborationFeedback } from "./TeamCollaborationFeedback";

const TEAM_SIZE_ORDER = [
  { key: "solo", ko: "1인 제작", en: "Solo" },
  { key: "2-3", ko: "2–3명 팀", en: "2–3 people" },
  { key: "4-6", ko: "4–6명 팀", en: "4–6 people" },
  { key: "7-10", ko: "7–10명 팀", en: "7–10 people" },
  { key: "11-plus", ko: "11명 이상 스튜디오", en: "11+ studio" },
  { key: "forming", ko: "팀 구성 준비 중", en: "Forming a team" },
] as const;

const PAIN_ORDER = [
  { key: "version-confusion", ko: "최신본·승인본 찾기", en: "Finding latest/approved version" },
  { key: "unclear-feedback", ko: "수정 위치·내용 파악", en: "Unclear revision location" },
  { key: "approval-delay", ko: "검수·승인 기다리기", en: "Waiting for review/approval" },
  { key: "handoff-context", ko: "다음 담당자에게 재설명", en: "Re-explaining at handoff" },
  { key: "role-ownership", ko: "담당·결정권 확인", en: "Unclear role ownership" },
] as const;

export interface TeamPilotDemandSectionProps {
  readonly id?: string;
  readonly defaultExpanded?: boolean;
  readonly contextNote?: string;
  readonly className?: string;
}

/**
 * 로그인 없이 제작팀 규모·협업 병목·2주 파일럿 수요를 접수하고,
 * 서버에 쌓인 익명 설문 집계를 실측 실적과 구분해 정직하게 공개하는 섹션.
 */
export function TeamPilotDemandSection({
  id = "team-pilot-demand",
  defaultExpanded = true,
  contextNote,
  className = "",
}: TeamPilotDemandSectionProps) {
  const t = useBilingual("community.participation.team-pilot-demand");
  const headingId = useId();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [summaryState, setSummaryState] = useState<
    | { readonly status: "loading" }
    | { readonly status: "ready"; readonly data: TeamCollaborationDemandSummary }
    | { readonly status: "unavailable" }
  >({ status: "loading" });
  const [reloadToken, setReloadToken] = useState(0);

  const refreshSummary = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSummaryState({ status: "loading" });
    void getTeamCollaborationDemandSummary(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setSummaryState({ status: "ready", data });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSummaryState({ status: "unavailable" });
        }
      });
    return () => controller.abort();
  }, [reloadToken]);

  const readyData = summaryState.status === "ready" ? summaryState.data : null;
  const multiPersonCount = readyData?.teamSizeCounts
    ? readyData.teamSizeCounts["2-3"]
      + readyData.teamSizeCounts["4-6"]
      + readyData.teamSizeCounts["7-10"]
      + readyData.teamSizeCounts["11-plus"]
    : 0;
  const maxTeamSizeBucket = readyData?.teamSizeCounts
    ? Math.max(1, ...TEAM_SIZE_ORDER.map((item) => readyData.teamSizeCounts![item.key]))
    : 1;
  const maxPainBucket = readyData?.collaborationPainCounts
    ? Math.max(1, ...PAIN_ORDER.map((item) => readyData.collaborationPainCounts![item.key]))
    : 1;

  return (
    <section
      id={id}
      data-testid="team-pilot-demand-section"
      aria-labelledby={headingId}
      className={`rounded-3xl border border-line bg-panel p-4 text-fg [word-break:keep-all] sm:p-6 lg:p-8 ${className}`.trim()}
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-3 py-1 text-accent">
              <Users className="size-3.5 shrink-0" aria-hidden="true" />
              {t("제작팀 규모 · 2주 파일럿 수요 조사", "Production team scale & 2-week pilot demand")}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-3 py-1 text-fg-2">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              {t("로그인 불필요 · 철회증 발급", "No sign-in · withdrawal receipt")}
            </span>
          </div>
          <h2 id={headingId} className="mt-3 text-xl font-bold leading-snug tracking-tight text-fg sm:text-2xl">
            {t(
              "실제 웹툰 제작팀의 규모와 협업 병목을 직접 확인하고 있어요",
              "Collecting real webtoon team sizes and collaboration bottlenecks directly",
            )}
          </h2>
          <p className="mt-2 text-sm leading-6 text-fg-2">
            {t(
              "함께 작업하는 인원, 현재 쓰는 전달 방식, 가장 자주 막히는 단계, 2주 내 실제 회차 적용 의향을 30초 안에 남길 수 있어요. 연락처는 원할 때만 입력하고 언제든 철회할 수 있어요.",
              "Share your team size, current tools, top bottleneck, and 2-week real-episode pilot intent in 30 seconds. Contact info is optional and can be withdrawn anytime.",
            )}
          </p>
        </div>
        {!defaultExpanded ? (
          <button
            type="button"
            data-testid="team-pilot-demand-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
            className={PARTICIPATION_PRIMARY}
          >
            <span>
              {expanded
                ? t("팀 수요 입력 접기", "Hide team demand form")
                : t("우리 팀 규모·파일럿 수요 남기기", "Share our team size & pilot demand")}
            </span>
            <ChevronDown
              className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </header>

      {/* 서버 익명 집계 패널 */}
      <div
        data-testid="team-pilot-demand-summary"
        className="mt-5 rounded-2xl border border-line bg-card p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg sm:text-base">
              {t("실시간 익명 설문 집계 현황", "Live anonymized survey summary")}
            </h3>
          </div>
          <span className="rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs font-medium text-fg-2">
            {t("직접 응답한 설문 집계 · 실측 이용 실적과 구분", "Self-reported survey · separate from usage metrics")}
          </span>
        </div>

        {summaryState.status === "loading" ? (
          <p role="status" className="mt-3 text-sm text-fg-2">
            {t("팀 수요 집계 현황을 불러오고 있어요…", "Loading anonymized team demand summary…")}
          </p>
        ) : summaryState.status === "unavailable" ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel p-3.5">
            <p role="status" className="min-w-0 flex-1 text-xs leading-5 text-fg-2 sm:text-sm">
              {t(
                "집계 서버에 잠시 연결하지 못했어요. 아래에서 팀 협업 응답을 먼저 작성하거나 잠시 후 다시 불러올 수 있어요.",
                "Could not reach the summary service right now. You can still draft your response below or retry.",
              )}
            </p>
            <button type="button" className={PARTICIPATION_BUTTON} onClick={refreshSummary}>
              <RefreshCw className="size-4" aria-hidden="true" />
              {t("집계 다시 불러오기", "Retry summary")}
            </button>
          </div>
        ) : !summaryState.data.breakdownAvailable ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
            <div className="rounded-xl border border-line bg-panel px-4 py-3 text-center sm:min-w-36">
              <p className="text-xs font-medium text-fg-3">{t("현재 접수된 팀 응답", "Team responses received")}</p>
              <p data-testid="team-pilot-total-responses" className="mt-1 text-2xl font-bold tabular-nums text-fg">
                {t(`${summaryState.data.totalResponses}건`, `${summaryState.data.totalResponses}`)}
              </p>
            </div>
            <p className="text-xs leading-6 text-fg-2 sm:text-sm">
              {t(
                `개별 제작팀이 특정되지 않도록 응답이 ${TEAM_COLLABORATION_SUMMARY_MIN_COHORT}건 이상 모이면 팀 규모·협업 병목·2주 파일럿 의향 분포를 이 자리에 공개해요. 허위 수치나 예시 숫자는 섞지 않아요.`,
                `To protect individual teams, distributions for team size, bottlenecks, and 2-week pilot intent appear once at least ${TEAM_COLLABORATION_SUMMARY_MIN_COHORT} responses are collected. No sample or synthetic counts are mixed in.`,
              )}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <dl className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-panel p-3.5">
                <dt className="text-xs font-medium text-fg-3">{t("접수된 팀 협업 응답", "Team survey responses")}</dt>
                <dd data-testid="team-pilot-total-responses" className="mt-1 text-2xl font-bold tabular-nums text-fg">
                  {t(`${summaryState.data.totalResponses}건`, `${summaryState.data.totalResponses}`)}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-panel p-3.5">
                <dt className="text-xs font-medium text-fg-3">{t("2명 이상 제작팀 응답", "Multi-person teams (2+)")}</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-fg">
                  {t(`${multiPersonCount}건`, `${multiPersonCount}`)}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-panel p-3.5">
                <dt className="text-xs font-medium text-fg-3">{t("2주 내 실제 회차 파일럿 의향", "2-week real-episode pilot intent")}</dt>
                <dd className="mt-1 text-sm font-bold leading-6 tabular-nums text-fg">
                  {t(
                    `사용 의향 ${summaryState.data.collaborationIntentCounts!.yes}건 · 팀 상의 후 결정 ${summaryState.data.collaborationIntentCounts!.maybe}건`,
                    `Yes ${summaryState.data.collaborationIntentCounts!.yes} · Discuss with team ${summaryState.data.collaborationIntentCounts!.maybe}`,
                  )}
                </dd>
              </div>
            </dl>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-line bg-panel p-4">
                <h4 className="text-xs font-bold text-fg sm:text-sm">
                  {t("응답 팀 규모 분포", "Team size distribution")}
                </h4>
                <ul className="mt-3 space-y-2">
                  {TEAM_SIZE_ORDER.map((item) => {
                    const count = summaryState.data.teamSizeCounts![item.key];
                    const widthPct = Math.round((count / maxTeamSizeBucket) * 100);
                    return (
                      <li key={item.key} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs">
                        <span className="truncate font-medium text-fg-2">{t(item.ko, item.en)}</span>
                        <span className="block h-2.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{ width: `${count > 0 ? Math.max(8, widthPct) : 0}%` }}
                          />
                        </span>
                        <span className="text-right font-bold tabular-nums text-fg">{count}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="rounded-xl border border-line bg-panel p-4">
                <h4 className="text-xs font-bold text-fg sm:text-sm">
                  {t("가장 자주 막히는 협업 병목", "Top reported collaboration bottlenecks")}
                </h4>
                <ul className="mt-3 space-y-2">
                  {PAIN_ORDER.map((item) => {
                    const count = summaryState.data.collaborationPainCounts![item.key];
                    const widthPct = Math.round((count / maxPainBucket) * 100);
                    return (
                      <li key={item.key} className="grid grid-cols-[8.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs">
                        <span className="truncate font-medium text-fg-2">{t(item.ko, item.en)}</span>
                        <span className="block h-2.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                          <span
                            className="block h-full rounded-full bg-accent"
                            style={{ width: `${count > 0 ? Math.max(8, widthPct) : 0}%` }}
                          />
                        </span>
                        <span className="text-right font-bold tabular-nums text-fg">{count}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 로그인 없는 팀 규모·파일럿 5문항 입력 폼 */}
      {expanded ? (
        <div className="mt-5 rounded-2xl border border-line bg-card p-4 sm:p-5">
          <TeamCollaborationFeedback contextNote={contextNote} onSubmitted={refreshSummary} />
        </div>
      ) : null}
    </section>
  );
}
