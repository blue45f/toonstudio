import { ArrowRight } from "lucide-react";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";

import type { LEARN_CURRICULUM_ROADMAP_TRACKS } from "@/shared/navigation/webtoon-platform-router-ux-model";

type LearnCurriculumRoadmapTrack = (typeof LEARN_CURRICULUM_ROADMAP_TRACKS)[number];

type LearnDomainPigment = "character" | "draw" | "3d" | "market";

const SKILL_TREE_VISUALS: readonly {
  readonly domain: LearnDomainPigment;
  readonly imageSrc: string;
  readonly imageAlt: string;
}[] = [
  {
    domain: "character",
    imageSrc: "/assets/site-experience/site-art-v1/cards/nb-learn-academy-640.webp",
    imageAlt: "스토리 각색·콘티 학습 아틀리에 일러스트",
  },
  {
    domain: "draw",
    imageSrc: "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp",
    imageAlt: "선화·채색 작화 캔버스 실습 일러스트",
  },
  {
    domain: "3d",
    imageSrc: "/assets/site-experience/site-art-v1/cards/nb-spatial-stage-640.webp",
    imageAlt: "3D 공간 연출·포즈 스테이지 일러스트",
  },
  {
    domain: "market",
    imageSrc: "/assets/site-experience/site-art-v1/cards/nb-production-control-640.webp",
    imageAlt: "연재 출고·마감 관리 보드 일러스트",
  },
];

function learnDomainTokens(domain: LearnDomainPigment | "collab") {
  const main = `var(--spectrum-pigment-${domain})`;
  const soft = `var(--spectrum-pigment-${domain}-soft)`;
  const border = `var(--spectrum-pigment-${domain}-border)`;
  return {
    main,
    soft,
    border,
    style: {
      "--spectrum-domain-pigment": main,
      "--spectrum-domain-pigment-soft": soft,
      "--spectrum-domain-pigment-border": border,
    } as CSSProperties,
  };
}

const RING_RADIUS = 34;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface LearningVisualProgressHeaderProps {
  readonly overallPercent: number;
  readonly completedCount: number;
  readonly totalLessons: number;
  readonly bookmarkCount: number;
  readonly sessionMinutes: number;
  readonly roadmapTracks: readonly LearnCurriculumRoadmapTrack[];
}

/** 학습 홈 상단 원형 SVG 진척 링 + 4대 스킬트리 4색 썸네일 시각 요약 헤더. */
export function LearningVisualProgressHeader({
  overallPercent,
  completedCount,
  totalLessons,
  bookmarkCount,
  sessionMinutes,
  roadmapTracks,
}: LearningVisualProgressHeaderProps) {
  const safePercent = Math.max(0, Math.min(100, overallPercent));
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - safePercent / 100);
  const collab = learnDomainTokens("collab");

  return (
    <aside
      data-testid="learn-visual-progress-header"
      data-spectrum-domain="collab"
      className="learn-dashboard-card learn-dashboard-overview atelier-chromatic-card"
      aria-label="내 학습 현황"
      style={collab.style}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="relative grid size-[84px] shrink-0 place-items-center" data-testid="learn-progress-svg-ring">
            <svg viewBox="0 0 84 84" className="size-[84px] -rotate-90" aria-hidden="true">
              <circle cx="42" cy="42" r={RING_RADIUS} fill="none" stroke="var(--color-line)" strokeWidth="7" />
              <circle
                cx="42"
                cy="42"
                r={RING_RADIUS}
                fill="none"
                stroke="var(--spectrum-pigment-collab, var(--color-accent))"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={strokeDashoffset}
              />
            </svg>
            <span aria-hidden="true" className="absolute font-display text-base font-bold tabular-nums text-fg">
              {safePercent}%
            </span>
          </div>

          <div className="min-w-0 space-y-1.5">
            <div className="learn-dashboard-heading">
              <span className="learn-kicker">내 학습 현황</span>
              <strong className="tabular-nums">
                <span className="sr-only">전체 강좌 </span>{safePercent}%<span className="sr-only"> 완료</span>
              </strong>
            </div>
            <progress className="sr-only" value={completedCount} max={Math.max(totalLessons, 1)} aria-label="전체 강좌 완료율" />
            <div className="learn-overview-meter" aria-hidden="true">
              <span className="learn-overview-meter__fill ink-bar-fill" style={{ width: `${safePercent}%` }} />
            </div>
          </div>
        </div>

        <dl className="learn-dashboard-stats">
          <div><dt>완료 강좌</dt><dd className="tabular-nums">{completedCount}/{totalLessons}</dd></div>
          <div><dt>저장한 용어</dt><dd className="tabular-nums">{bookmarkCount}</dd></div>
          <div><dt>다음 세션</dt><dd className="tabular-nums">{sessionMinutes}분</dd></div>
        </dl>
      </div>

      {roadmapTracks.length > 0 ? (
        <div
          data-testid="learn-skilltree-visual-strip"
          aria-label="4대 실전 스킬트리 바로가기"
          className="mt-4 grid gap-2.5 border-t border-line/70 pt-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {roadmapTracks.slice(0, 4).map((trackItem, index) => {
            const visual = SKILL_TREE_VISUALS[index % SKILL_TREE_VISUALS.length]!;
            const pigment = learnDomainTokens(visual.domain);
            return (
              <Link
                key={trackItem.id}
                to={trackItem.practiceHref}
                data-learn-domain={visual.domain}
                style={pigment.style}
                className="atelier-chromatic-card group flex min-h-11 flex-col overflow-hidden p-2.5 text-left no-underline"
              >
                <div className="relative mb-2 overflow-hidden rounded-lg border border-line/70 bg-panel">
                  <img
                    src={visual.imageSrc}
                    alt={visual.imageAlt}
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    className="aspect-video w-full object-cover"
                  />
                  <span
                    className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-[11px] font-semibold text-fg"
                    style={{ borderColor: pigment.border }}
                  >
                    <span aria-hidden="true" className="size-1.5 rounded-full" style={{ backgroundColor: pigment.main }} />
                    {trackItem.badge}
                  </span>
                </div>
                <span className="flex items-center justify-between gap-1 text-xs font-semibold text-fg [word-break:keep-all]">
                  <span className="truncate">{trackItem.label}</span>
                  <ArrowRight size={13} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            );
          })}
        </div>
      ) : null}
    </aside>
  );
}

/** 접이식 로드맵 내부 4대 실전 스킬트리 카드 그리드 — 4색 리마스터 썸네일과 1줄 핵심 요약. */
export function LearningRoadmapVisualGrid({ tracks }: { readonly tracks: readonly LearnCurriculumRoadmapTrack[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {tracks.map((trackItem, index) => {
        const visual = SKILL_TREE_VISUALS[index % SKILL_TREE_VISUALS.length]!;
        const pigment = learnDomainTokens(visual.domain);
        return (
          <div key={trackItem.id} data-learn-domain={visual.domain} style={pigment.style} className="learn-roadmap-card atelier-chromatic-card flex flex-col justify-between p-3.5">
            <div>
              <img
                src={visual.imageSrc}
                alt={visual.imageAlt}
                width={640}
                height={360}
                loading="lazy"
                decoding="async"
                className="mb-3 aspect-video w-full rounded-lg border border-line/70 object-cover"
              />
              <span
                className="learn-roadmap-card__badge inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold text-fg"
                style={{ borderColor: pigment.border, backgroundColor: pigment.soft }}
              >
                <span aria-hidden="true" className="size-1.5 rounded-full" style={{ backgroundColor: pigment.main }} />
                {trackItem.badge}
              </span>
              <h3 className="mt-2 text-sm font-semibold text-fg [word-break:keep-all]">{trackItem.label}</h3>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{trackItem.description}</p>
            </div>
            <div className="mt-3 border-t border-line pt-2">
              <Link to={trackItem.practiceHref} className="learn-roadmap-card__link ink-arrow inline-flex min-h-11 items-center gap-1 text-xs font-semibold [word-break:keep-all] hover:underline">
                {trackItem.practiceLabel}
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>
          </div>
        );
      })}
    </div>
  );
}
