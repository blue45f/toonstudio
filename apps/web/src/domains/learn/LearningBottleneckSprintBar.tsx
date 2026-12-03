import { ArrowRight, Clock3, PenTool } from "lucide-react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { LearningProgress } from "./learning-model";
import { learningPathTintStyle } from "./learning-path-tints";
import type { LearningProfile } from "./learning-profile";
import {
  BOTTLENECK_SPRINT_PRESETS,
  applyBottleneckSprintToProfile,
  buildBottleneckSprintSnapshot,
  computeSprintRingMetrics,
  type BottleneckSprintPreset,
} from "./learning-bottleneck-sprint";

import "./learning-bottleneck-sprint.css";

const SCOPE = "domains.learn.LearningBottleneckSprintBar";

export interface LearningBottleneckSprintBarProps {
  readonly profile: LearningProfile;
  readonly progress: LearningProgress;
  readonly onUpdateProfile: (next: LearningProfile) => void;
}

/**
 * "지금 막힌 구간" 고르기.
 *
 * 초보 웹툰 창작자가 겪는 4가지 막힘 구간을 한 번 눌러 `LearningProfile`에 반영해
 * 실제 `recommendLearningPath` · `buildSessionPlan` · `store.progress` 기반의
 * 완료율 링과 바로 실행 동선을 제시한다(임의 수치 0건).
 */
export function LearningBottleneckSprintBar({
  profile,
  progress,
  onUpdateProfile,
}: LearningBottleneckSprintBarProps) {
  const bt = useBilingual(SCOPE);
  const snapshot = buildBottleneckSprintSnapshot(profile, progress);
  const ring = computeSprintRingMetrics(snapshot.pathStats.percent, 24);
  const pathTintStyle = learningPathTintStyle(snapshot.recommendedPath.id);

  function handleSelectPreset(preset: BottleneckSprintPreset) {
    onUpdateProfile(applyBottleneckSprintToProfile(profile, preset));
  }

  return (
    <section
      aria-labelledby="learn-bottleneck-sprint-title"
      data-testid="learn-bottleneck-sprint-bar"
      className="learn-sprint-bar"
      style={pathTintStyle}
    >
      <div className="learn-sprint-bar__head">
        <h2 id="learn-bottleneck-sprint-title" className="[word-break:keep-all]">
          {bt("지금 어디에서 막혔나요?", "Where are you stuck right now?")}
        </h2>
        <p className="learn-sprint-bar__sub [word-break:keep-all]">
          {bt(
            "고르면 추천 경로와 다음 강좌가 바뀌어요",
            "Pick one and your path and next lesson change to match",
          )}
        </p>
      </div>

      <div
        role="group"
        aria-label={bt("막힌 구간 고르기", "Choose where you are stuck")}
        className="learn-sprint-grid"
      >
        {BOTTLENECK_SPRINT_PRESETS.map((preset) => {
          const pressed = snapshot.activePreset?.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={pressed}
              data-bottleneck-id={preset.id}
              data-tone={preset.tone}
              onClick={() => handleSelectPreset(preset)}
              className="learn-sprint-btn min-h-11 [word-break:keep-all]"
            >
              <span className="learn-sprint-btn__prompt">
                {bt(preset.promptKo, preset.promptEn)}
              </span>
              <span className="learn-sprint-btn__path tabular-nums">
                {bt(preset.sprintTagKo, preset.sprintTagEn)}
              </span>
            </button>
          );
        })}
      </div>

      <div
        data-testid="learn-bottleneck-prescription"
        data-path-id={snapshot.recommendedPath.id}
        className="learn-sprint-rx"
      >
        <div
          className="learn-sprint-ring"
          aria-label={bt(
            `${snapshot.recommendedPath.title} 경로 완료율 ${ring.clampedPercent}%`,
            `${snapshot.recommendedPath.title} completion ${ring.clampedPercent}%`,
          )}
        >
          <svg viewBox="0 0 60 60" aria-hidden="true">
            <circle
              cx="30"
              cy="30"
              r={ring.radius}
              className="learn-sprint-ring__track"
            />
            <circle
              cx="30"
              cy="30"
              r={ring.radius}
              className="learn-sprint-ring__fill"
              strokeDasharray={ring.circumference}
              strokeDashoffset={ring.dashOffset}
            />
          </svg>
          <span
            data-testid="learn-bottleneck-ring-percent"
            className="learn-sprint-ring__label tabular-nums"
          >
            {ring.clampedPercent}%
          </span>
        </div>

        <div className="learn-sprint-rx__body">
          <div className="learn-sprint-rx__meta tabular-nums">
            <span className="learn-sprint-rx__pill [word-break:keep-all]">
              {snapshot.recommendedPath.title}
            </span>
            <span>
              {bt(
                `완료 ${snapshot.pathStats.completed}/${snapshot.pathStats.total}강좌`,
                `${snapshot.pathStats.completed}/${snapshot.pathStats.total} lessons done`,
              )}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock3 size={13} aria-hidden="true" />
              <span>
                {bt(
                  `이번 세션 ${snapshot.sessionTotalMinutes}분`,
                  `${snapshot.sessionTotalMinutes} min session`,
                )}
              </span>
            </span>
          </div>

          <h3
            data-testid="learn-bottleneck-next-lesson"
            className="learn-sprint-rx__title [word-break:keep-all]"
          >
            {snapshot.nextLesson.title}
          </h3>
          <p className="learn-sprint-rx__desc [word-break:keep-all]">
            {snapshot.activePreset
              ? bt(
                  snapshot.activePreset.prescriptionKo,
                  snapshot.activePreset.prescriptionEn,
                )
              : snapshot.nextLessonOutcome}
          </p>
        </div>

        <div className="learn-sprint-rx__actions">
          <Link
            to={snapshot.nextLessonHref}
            data-testid="learn-bottleneck-start-lesson"
            className="learn-sprint-cta-primary min-h-11 [word-break:keep-all]"
          >
            <span>{bt("강좌 시작", "Start lesson")}</span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
          <Link
            to={snapshot.practiceStudioHref}
            data-testid="learn-bottleneck-open-studio"
            className="learn-sprint-cta-secondary min-h-11 [word-break:keep-all]"
          >
            <PenTool size={15} aria-hidden="true" />
            <span>{bt("연습 캔버스 열기", "Open practice canvas")}</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
