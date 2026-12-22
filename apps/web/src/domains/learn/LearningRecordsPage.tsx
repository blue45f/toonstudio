import { BookOpen, DatabaseBackup, Download, Flame } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { summarizeLearningProgress } from "./learning-backup";
import {
  buildLearningRecordsSummaryCsv,
  downloadLearningRecordsCsv,
  parseLearningRecordMetricParam,
  type LearningRecordMetricFilter,
} from "./learning-records-csv";
import { LearnSceneHead } from "./LearnSceneHead";
import { LearningRecordTools } from "./LearningRecordTools";
import { learnStatusText } from "./learn-status-i18n";
import { StreakRecoveryPanel } from "./StreakRecoveryPanel";
import { useLearningProgress } from "./use-learning-progress";

export function LearningRecordsPage() {
  const bt = useBilingual("LearningRecordsPage");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const store = useLearningProgress();
  const [searchParams, setSearchParams] = useSearchParams();
  const [metricFilter, setMetricFilter] = useState<LearningRecordMetricFilter>(() =>
    parseLearningRecordMetricParam(searchParams.get("metric")),
  );

  const [toolsOpen, setToolsOpen] = useState(false);

  useEffect(() => { document.title = "내 학습 기록 · 툰스튜디오"; }, []);

  const selectMetricFilter = (nextMetric: LearningRecordMetricFilter) => {
    setMetricFilter(nextMetric);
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

  const handleExportRecordsCsv = () => {
    const csv = buildLearningRecordsSummaryCsv(store.progress);
    downloadLearningRecordsCsv("toonstudio-learning-records.csv", csv);
  };

  const summary = summarizeLearningProgress(store.progress);
  const hasRecords = summary.activeLessons > 0 || summary.notes > 0 || summary.bookmarks > 0;
  const inProgress = Math.max(summary.activeLessons - summary.completedLessons, 0);
  const stats = [
    { id: "completed" as const, value: summary.completedLessons, label: bt("끝냄", "Done") },
    { id: "in-progress" as const, value: inProgress, label: bt("하는 중", "In progress") },
    { id: "notes" as const, value: summary.notes, label: bt("메모", "Notes") },
    { id: "bookmarks" as const, value: summary.bookmarks, label: bt("북마크", "Saved") },
  ] as const;

  return (
    <div className="learn-page" lang="ko">
      <LearnSceneHead
        scene="calendar"
        title={bt("학습 기록", "My records")}
        action={{ label: bt("강좌 보기", "Browse lessons"), icon: BookOpen, to: "/learn" }}
        more={[
          { id: "records-csv", label: bt("학습 진도 요약 CSV", "Progress summary CSV"), icon: Download, onSelect: handleExportRecordsCsv },
        ]}
      />
      <PageExtra><p className="learn-intro">{bt("진행률·메모·북마크를 파일로 백업해 다른 브라우저에서도 이어 가세요(계정 동기화 없음). 레슨을 시작하면 진행률과 메모가 이 기기에 자동 저장돼요.", "Back up your progress, notes and bookmarks to a file to continue in another browser (no account sync). Once you start a lesson, progress and notes save on this device automatically.")}</p></PageExtra>
      <SurfaceTelemetryAudioHud
        testId="learning-records-telemetry-hud"
        title={bt("내 학습 진도·노트 분포", "Progress and notes breakdown")}
        summaryBadge={hasRecords ? bt(`활성 레슨 ${summary.activeLessons}개`, `Active lessons: ${summary.activeLessons}`) : bt("기록 대기 중", "No records yet")}
        locale={isKo ? "ko" : "en"}
        segments={[
          { id: "completed", label: bt("완료한 레슨", "Lessons completed"), value: summary.completedLessons, unit: isKo ? "개" : undefined, tone: "good" },
          { id: "in-progress", label: bt("학습 중인 레슨", "Lessons in progress"), value: inProgress, unit: isKo ? "개" : undefined, tone: "accent" },
          { id: "notes", label: bt("작성한 메모", "Notes written"), value: summary.notes, unit: isKo ? "건" : undefined, tone: "cool" },
          { id: "bookmarks", label: bt("북마크", "Saved"), value: summary.bookmarks, unit: isKo ? "개" : undefined, tone: "muted" },
        ]}
      />
      <section className="learn-mini-panels" role="group" aria-label={bt("학습 지표 보기 필터", "Filter learning stats")}>
        {stats.map((stat) => (
          <button
            key={stat.id}
            type="button"
            aria-pressed={metricFilter === stat.id}
            data-dimmed={metricFilter !== "all" && metricFilter !== stat.id ? "" : undefined}
            className="learn-record-stat"
            onClick={() => selectMetricFilter(metricFilter === stat.id ? "all" : stat.id)}
          >
            <b className="numeral">{stat.value}</b>
            {stat.label}
          </button>
        ))}
      </section>
      {store.warning && <p className="learn-caution" role="status">{store.warning}</p>}
      {hasRecords ? null : <p className="learn-record-empty">{learnStatusText("learn.status.records.empty", "아직 기록된 학습이 없어요")}</p>}
      <SiteDisclosure title={bt("연속 기록", "Streak")} icon={Flame} className="mt-4">
        <StreakRecoveryPanel hasAccount={getAuthUserId() != null} />
      </SiteDisclosure>
      <SiteDisclosure title={bt("기록 보관", "Backup")} icon={DatabaseBackup} className="mt-3" open={toolsOpen || store.dirty} onToggle={setToolsOpen}>
        <LearningRecordTools store={store} />
        <div className="mt-4 space-y-2 text-sm text-fg-2">
          <p>{bt("백업 파일에는 실습 메모가 포함되니 신뢰하는 기기에만 보관하세요(공유 링크에는 기록 미포함).", "Backup files include your practice notes, so keep them only on devices you trust (share links never include records).")}</p>
          <p>{learnStatusText("learn.status.records.multiTabNotice", "여러 탭에서 같은 메모를 동시에 편집하는 공동 작업 기능은 아니에요. 저장 실패 중 다른 탭의 변경이 감지되면 덮어쓰지 않고 확인을 요청해요.")}</p>
        </div>
      </SiteDisclosure>
    </div>
  );
}
