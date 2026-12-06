import { Download, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { copyText } from "@/shared/lib/copy-text";

import { summarizeLearningProgress } from "./learning-backup";
import {
  buildLearningRecordsSummaryCsv,
  downloadLearningRecordsCsv,
  parseLearningRecordMetricParam,
  type LearningRecordMetricFilter,
} from "./learning-records-csv";
import { LearningRecordTools } from "./LearningRecordTools";
import { learnStatusText } from "./learn-status-i18n";
import { StreakRecoveryPanel } from "./StreakRecoveryPanel";
import { useLearningProgress } from "./use-learning-progress";

export function LearningRecordsPage() {
  const store = useLearningProgress();
  const [searchParams, setSearchParams] = useSearchParams();
  const [metricFilter, setMetricFilter] = useState<LearningRecordMetricFilter>(() =>
    parseLearningRecordMetricParam(searchParams.get("metric")),
  );
  const [copiedRecordsUrl, setCopiedRecordsUrl] = useState(false);

  useEffect(() => { document.title = "내 학습 기록 · 툰스튜디오"; }, []);

  const selectMetricFilter = (nextMetric: LearningRecordMetricFilter) => {
    setMetricFilter(nextMetric);
    setCopiedRecordsUrl(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextMetric === "all") next.delete("metric");
        else next.set("metric", nextMetric);
        return next;
      },
      { replace: true },
    );
  };

  const handleCopyRecordsUrl = async () => {
    const query = searchParams.toString();
    const ok = await copyText(`${window.location.origin}/learn/records${query ? `?${query}` : ""}`);
    setCopiedRecordsUrl(ok);
  };

  const handleExportRecordsCsv = () => {
    const csv = buildLearningRecordsSummaryCsv(store.progress);
    downloadLearningRecordsCsv("toonstudio-learning-records.csv", csv);
  };

  const summary = summarizeLearningProgress(store.progress);
  const hasRecords = summary.activeLessons > 0 || summary.notes > 0 || summary.bookmarks > 0;
  const inProgress = Math.max(summary.activeLessons - summary.completedLessons, 0);
  const stats = [
    { id: "completed" as const, value: summary.completedLessons, label: "완료한 레슨" },
    { id: "in-progress" as const, value: inProgress, label: "학습 중인 레슨" },
    { id: "notes" as const, value: summary.notes, label: "작성한 메모" },
    { id: "bookmarks" as const, value: summary.bookmarks, label: "북마크" },
  ] as const;
  const visibleStats = metricFilter === "all" ? stats : stats.filter((s) => s.id === metricFilter);

  return (
    <div className="learn-page" lang="ko">
      <header className="learn-lesson-header">
        <h1>배운 과정도,<br />내 기록으로 남기세요.</h1>
        <p className="learn-intro">진행률·메모·북마크를 직접 백업하고 다른 브라우저에서도 이어 가세요. 계정 동기화가 아닌 파일 기반 복원이에요.</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div role="group" aria-label="학습 지표 보기 필터" className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all" as const, label: "전체 지표" },
                ...stats.map((s) => ({ id: s.id, label: s.label })),
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={metricFilter === opt.id}
                onClick={() => selectMetricFilter(opt.id)}
                className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  metricFilter === opt.id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void handleCopyRecordsUrl()} className="learn-secondary inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold">
              <Link2 className="size-4" aria-hidden="true" />
              {copiedRecordsUrl ? "화면 주소 복사됨" : "학습 기록 화면 주소 복사"}
            </button>
            <button type="button" onClick={handleExportRecordsCsv} className="learn-secondary inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold">
              <Download className="size-4" aria-hidden="true" />
              학습 진도 요약 CSV
            </button>
          </div>
        </div>
      </header>
      <section className="learn-mini-panels" aria-label="학습 현황 요약">
        {visibleStats.map((stat) => (
          <span key={stat.label}>
            <b className="numeral">{stat.value}</b>
            {stat.label}
          </span>
        ))}
      </section>
      {store.warning && <p className="learn-caution" role="status">{store.warning}</p>}
      {!hasRecords && (
        <section className="learn-hero-note" aria-labelledby="learning-records-empty-title">
          <h2 id="learning-records-empty-title">{learnStatusText("learn.status.records.empty", "아직 기록된 학습이 없어요")}</h2>
          <p>레슨을 하나라도 시작하면 진행률과 메모가 이 기기에 자동 저장돼요. 먼저 배울 강좌를 골라보세요. 아래 백업 도구로 기록을 파일로 내보낼 수도 있어요.</p>
          <p className="learn-actions"><Link className="learn-primary inline-flex min-h-11 items-center" to="/learn">강좌 보러 가기</Link></p>
        </section>
      )}
      <StreakRecoveryPanel hasAccount={getAuthUserId() != null} />
      <LearningRecordTools store={store} />
      <section className="learn-caution">
        <h2>백업 전 알아두세요</h2>
        <p>파일에는 실습 메모가 포함돼요. 공유 링크에는 기록을 넣지 않으며, 백업 파일은 신뢰하는 기기에만 보관하세요. 브라우저 기록 삭제와 비공개 창 종료 전에 직접 백업해야 해요.</p>
        <p>{learnStatusText("learn.status.records.multiTabNotice", "여러 탭에서 같은 메모를 동시에 편집하는 공동 작업 기능은 아니에요. 저장 실패 중 다른 탭의 변경이 감지되면 덮어쓰지 않고 확인을 요청해요.")}</p>
      </section>
      <Link className="learn-back inline-flex min-h-11 items-center" to="/learn">← 강좌로 돌아가기</Link>
    </div>
  );
}
