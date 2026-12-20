/**
 * 웹툰 스튜디오 5개 공정별 예상 공수(M/H), 병목 컷 번호, 주간 연재 마감 여유도 실시간 게이지 및
 * 클라이맥스 보존형 1클릭 주간 마감 공수 밸런싱 카드.
 */
import { Clock, CalendarClock } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  balanceEpisodeWorkloadForDeadline,
  estimateEpisodeProductionWorkload,
} from "./story-production-workload-estimator";

export interface StoryProductionScheduleCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryProductionScheduleCard({
  document,
  disabled = false,
  onUpdateDocument,
}: StoryProductionScheduleCardProps) {
  const report = useMemo(() => estimateEpisodeProductionWorkload(document), [document]);

  const handleBalanceWorkload = () => {
    if (disabled || document.cuts.length === 0) return;
    onUpdateDocument(
      (prev) => balanceEpisodeWorkloadForDeadline(prev).nextDocument,
      "클라이맥스·엔딩 임팩트는 유지한 채 중간 설명 컷 구도와 3D 룸 배치를 최적화해 주간 제작 공수를 절감했어요.",
    );
  };

  const badgeTone =
    report.scheduleRisk === "overloaded"
      ? "text-warn"
      : report.scheduleRisk === "tight"
        ? "text-accent"
        : "text-good";

  return (
    <div
      data-testid="story-production-schedule-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <Clock className="size-3.5 text-accent" aria-hidden="true" />
          <span>스튜디오 5파트 제작 공수(M/H) · 주간 마감 시뮬레이터</span>
        </span>
        <span
          data-testid="story-workload-hours-badge"
          className={`font-semibold tabular-nums ${badgeTone}`}
        >
          잔여 {report.remainingManHours}h / 기준 {report.weeklyDeadlineBudgetHours}h
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-fg-2 tabular-nums">
          {report.summaryKo}
          {report.bottleneckCutNumbers.length > 0
            ? ` · 고부하 컷 #${report.bottleneckCutNumbers.join(", #")}`
            : ""}
        </p>
        <button
          type="button"
          data-testid="story-balance-workload-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={handleBalanceWorkload}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <CalendarClock className="size-3.5 text-accent" aria-hidden="true" />
          <span>주간 마감 공수 밸런싱</span>
        </button>
      </div>
    </div>
  );
}
