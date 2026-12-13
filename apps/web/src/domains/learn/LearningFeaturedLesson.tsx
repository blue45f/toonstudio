import { ArrowRight, Clock3, RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router-dom";

import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { directionMode } from "./direction/direction-lab-registry";
import { LessonDiagram } from "./LessonLab";
import { STATUS_LABELS } from "./learning-home-constants";
import { LAB_CONFIGS } from "./learning-lab-state";
import { learningLessonVisual } from "./learning-lesson-visual";
import type { Lesson } from "./learning-model";
import { getLessonMeta, type LessonState } from "./learning-paths";

const CUTS = [
  "polygon(0 0, 39.1% 0, 25% 100%, 0 100%)",
  "polygon(39.1% 0, 71.8% 0, 57.5% 100%, 25% 100%)",
  "polygon(71.8% 0, 100% 0, 100% 100%, 57.5% 100%)",
] as const;

/** 하나의 원화를 실제 사선 경계로 나누고, 그림의 크기는 유지한 채 칸 사이만 벌린다. */
function PacingStudy({ value }: { readonly value: number }) {
  const bt = useBilingual("LearningFeaturedLesson");
  const [missing, setMissing] = useState(false);
  if (missing) return <LessonDiagram kind="pacing" value={value} frame={100} />;
  return (
    <div
      className="learn-pacing-strip"
      role="img"
      aria-label={bt(
        "작가가 항구를 달려요. 놀란 눈을 지나, 갈매기와 원고가 하늘을 가로질러요.",
        "An artist runs down to the harbor. A startled eye, then a gull and a page against the sky.",
      )}
    >
      {CUTS.map((clipPath, index) => (
        <img
          key={clipPath}
          src="/brand/ink-tide/chase.jpg"
          srcSet="/brand/ink-tide/chase-small.jpg 768w, /brand/ink-tide/chase.jpg 1536w"
          sizes="(min-width: 768px) 44vw, 90vw"
          width={1536}
          height={1024}
          alt=""
          fetchPriority="high"
          decoding="async"
          onError={() => setMissing(true)}
          style={{ clipPath, transform: `translateX(${(index - 1) * value / 16}%)` }}
        />
      ))}
    </div>
  );
}

export function LearningFeaturedLesson({ lesson, status, href, pathHref }: {
  readonly lesson: Lesson;
  readonly status: LessonState;
  readonly href: string;
  readonly pathHref: string;
}) {
  const bt = useBilingual("LearningFeaturedLesson");
  const controlId = useId();
  const [adjustment, setAdjustment] = useState<number | null>(null);
  const config = LAB_CONFIGS[lesson.lab];
  const value = adjustment ?? config.initial;
  const label = lesson.lab === "pacing" ? bt("컷 사이 간격", "Panel spacing") : config.label;
  const customLab = directionMode(lesson.id);
  const destination = adjustment === null ? href : `${href}&lesson-step=practice&labValue=${value}&labFrame=100`;
  return (
    <article className="learn-classroom-feature">
      <div className="learn-classroom-feature-copy">
        <div className="learn-classroom-meta">
          <span className={`learn-status learn-status-${status}`}>{STATUS_LABELS[status]}</span>
          <span className="tabular-nums"><Clock3 size={14} aria-hidden="true" />{bt(`약 ${lesson.minutes}분`, `About ${lesson.minutes} min`)}</span>
        </div>
        <h2 id="learn-session-title">{lesson.title}</h2>
        <p className="learn-card-outcome">
          <strong>{bt("완성할 것", "What you will make")}</strong>
          <span>{getLessonMeta(lesson.id).outcome}</span>
        </p>
        <div className="learn-classroom-actions">
          <Link className="learn-primary ink-arrow" to={destination}>
            {adjustment !== null ? bt("이 설정으로 실습", "Practice with this setting")
              : status === "completed" ? bt("복습하기", "Review")
                : status === "in-progress" ? bt("계속하기", "Continue") : bt("시작하기", "Start")}
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link className="learn-classroom-path-link ink-arrow" to={pathHref}>
            {bt("경로 보기", "View path")}<ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
      {customLab ? (
        <WorkflowIllustration kind={learningLessonVisual(lesson.id)} decorative priority className="learn-classroom-feature-visual" sizes="(min-width: 768px) 38vw, calc(100vw - 40px)" />
      ) : (
        <figure className="learn-feature-study">
          {lesson.lab === "pacing" ? <PacingStudy value={value} />
            : <LessonDiagram kind={lesson.lab} frame={100} value={value} />}
          <figcaption>
            <label htmlFor={controlId}>{label}</label>
            <input
              id={controlId}
              type="range"
              min={config.min}
              max={config.max}
              value={value}
              aria-valuetext={`${value} ${config.unit}`}
              onChange={(event) => setAdjustment(event.currentTarget.valueAsNumber)}
            />
            <span aria-hidden="true">{value}</span>
            <button
              type="button"
              aria-label={bt("실습 예제 초기화", "Reset preview")}
              onClick={() => setAdjustment(null)}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          </figcaption>
        </figure>
      )}
    </article>
  );
}
