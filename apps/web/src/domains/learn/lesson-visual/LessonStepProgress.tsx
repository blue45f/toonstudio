import { PanelProgress } from "@/shared/components/manuscript/sequence/PanelProgress";
import type { PanelCell } from "@/shared/components/manuscript/sequence/sequence-types";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { LessonStep } from "../use-lesson-step";
import "./lesson-step-progress.css";

export interface LessonStepProgressProps {
  readonly step: LessonStep;
  readonly onSelect: (step: LessonStep, trigger: HTMLElement) => void;
  /** 자가 점검 요구 진행률(0~100) — 실습 체크 + 퀴즈 정답. */
  readonly progress: number;
  readonly completed: boolean;
  /** 실습 체크를 하나라도 했거나 스튜디오 실습을 마쳤다. */
  readonly practiced: boolean;
  /** 체크를 모두 채우고 퀴즈를 맞혔다(완료할 수 있음). */
  readonly ready: boolean;
}

const ORDER: readonly LessonStep[] = ["goal", "practice", "check", "reference"];

/**
 * 수업 진행 — 진행 고리와 단계 목록을 칸 네 개 하나로. 끝냄은 이 기기 기록에서만 읽는다:
 * 실습을 시작했으면 목표, 체크를 했으면 한 과제, 체크·정답을 채웠으면 자가 확인. 참고 자료는 선택이라 기록하지 않는다.
 */
export function LessonStepProgress({ step, onSelect, progress, completed, practiced, ready }: LessonStepProgressProps) {
  const t = useBilingual("domains.learn.LearnContent");
  const labels: Readonly<Record<LessonStep, { ko: string; en: string }>> = {
    goal: { ko: "목표", en: "Goal" },
    practice: { ko: "한 과제", en: "One task" },
    check: { ko: "자가 확인", en: "Self-check" },
    reference: { ko: "참고 자료", en: "References" },
  };
  const finished: Readonly<Record<LessonStep, boolean>> = {
    goal: completed || practiced || progress > 0,
    practice: completed || practiced,
    check: completed || ready,
    reference: false,
  };
  const cells: readonly PanelCell[] = ORDER.map((id) => ({
    id,
    label: labels[id],
    state: id === step ? "current" : finished[id] ? "done" : "todo",
  }));
  const doneCount = ORDER.filter((id) => finished[id]).length;
  const tail = completed ? { ko: "수업 완료", en: "Lesson complete" } : { ko: `자가 점검 ${progress}%`, en: `Self-check ${progress}%` };
  return (
    <nav className="learn-step-progress" aria-label={t("수업 단계", "Lesson steps")}>
      <PanelProgress
        cells={cells}
        plate="green"
        valueText={{ ko: `${doneCount}개 끝냄 · ${tail.ko}`, en: `${doneCount} done · ${tail.en}` }}
        onSelect={(id, trigger) => {
          const next = ORDER.find((value) => value === id);
          if (next) onSelect(next, trigger);
        }}
      />
    </nav>
  );
}
