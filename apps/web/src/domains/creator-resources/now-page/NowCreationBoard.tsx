import {
  ArrowRight,
  Building2,
  CloudSun,
  Copy,
  PackageSearch,
  Volume2,
  type LucideIcon,
} from "lucide-react";

import { SiteRail } from "@/domains/legal/public/site-rail";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { cn } from "@/shared/lib/utils";

import {
  NOW_PROGRESS_STEPS,
  withObjectParticle,
  type DailyTheme,
  type DirectingMode,
  type KstDay,
  type NowProgressStepId,
  type StoryBeat,
} from "../now";
import { ACTION_BUTTON, type SessionPreset } from "./config";

function IngredientCard({
  icon: Icon,
  title,
  body,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
}) {
  return (
    <article className="w-full rounded-2xl border border-line bg-panel p-5 sm:min-h-40 sm:p-6">
      <h3 className="flex items-center gap-2 text-lg font-bold text-fg">
        <Icon size={18} className="shrink-0 text-fg-2" aria-hidden="true" />
        {title}
      </h3>
      <p className="mt-2 break-keep text-sm leading-6 text-fg-2">{body}</p>
    </article>
  );
}

function SceneIngredients({ theme }: { theme: DailyTheme }) {
  return (
    <section id="scene-ingredients" className="scroll-mt-28 space-y-4" aria-labelledby="scene-ingredients-title">
      <h2 id="scene-ingredients-title" className="text-xl font-bold text-fg">장면 재료</h2>
      <PageExtra><p className="m-0 max-w-[60ch] break-keep text-sm leading-6 text-fg-2">
        사물·공간·빛·소리를 따로 읽은 뒤, 5컷 안에서 하나씩 공개해 정보의 순서를 설계하세요.
      </p></PageExtra>
      <SiteRail label="오늘의 장면 재료" columns="sm:grid-cols-2 xl:grid-cols-4" itemClassName="w-[min(72vw,17rem)]">
        <IngredientCard icon={PackageSearch} title="사물" body={theme.object} />
        <IngredientCard icon={Building2} title="공간" body={theme.place} />
        <IngredientCard icon={CloudSun} title="빛" body={theme.light} />
        <IngredientCard icon={Volume2} title="소리" body={theme.sound.join(" · ")} />
      </SiteRail>
    </section>
  );
}

function MissionAndProgress({
  day,
  theme,
  mode,
  sessionPreset,
  selectedProgress,
  progressPercent,
  onToggleProgress,
}: {
  day: KstDay;
  theme: DailyTheme;
  mode: DirectingMode;
  sessionPreset: SessionPreset;
  selectedProgress: readonly NowProgressStepId[];
  progressPercent: number;
  onToggleProgress: (stepId: NowProgressStepId) => void;
}) {
  // 지금 할 단계 하나만 크게 보이고, 끝내면 같은 자리에 다음 단계가 온다. 전체는 아래에 접어 둔다.
  const current = NOW_PROGRESS_STEPS.find((step) => !selectedProgress.includes(step.id));
  return (
    <section className="grid gap-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(22rem,0.92fr)]">
      <article
        id="creation-loop"
        className="min-w-0 scroll-mt-28"
        aria-labelledby="progress-title"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="progress-title" className="m-0 text-xl font-bold text-fg">진행률</h2>
          <strong className="text-xl tabular-nums text-fg">{progressPercent}%</strong>
        </div>
        <div
          className="mt-4 h-2 overflow-hidden rounded-full bg-canvas"
          role="progressbar"
          aria-label={`${day.iso} 창작 진행률`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
        >
          <span
            className="block h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        {current ? (
          <label
            aria-label={`${current.label}: ${current.detail}`}
            className="mt-4 flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border border-line bg-canvas/50 p-4 transition-colors hover:border-accent/35 motion-reduce:transition-none sm:mt-5"
          >
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-accent"
              checked={false}
              onChange={() => onToggleProgress(current.id)}
            />
            <span className="min-w-0">
              <strong className="block text-base text-fg">{current.label}</strong>
              <span className="mt-1 block break-keep text-sm leading-6 text-fg-2">{current.detail}</span>
            </span>
          </label>
        ) : null}
        {progressPercent === 100 && (
          <p
            className="mt-4 rounded-xl border border-good/30 bg-good/10 p-4 text-sm font-semibold leading-6 text-good"
            role="status"
          >
            오늘의 루프를 완주했어요. 첫 컷과 마지막 컷의 변화만 다시 확인하고 Studio에서 다음 장면으로 이어가세요.
          </p>
        )}
      </article>

      <section aria-labelledby="five-panel-mission-title" className="self-start lg:row-span-2">
        <h2 id="five-panel-mission-title" className="m-0 text-xl font-bold text-fg">5컷 미션</h2>
        <p className="m-0 mt-3 max-w-[60ch] break-keep text-base leading-8 text-fg-2">{theme.mission}</p>
        <dl className="m-0 mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-bold text-fg-3">시간</dt>
            <dd className="m-0 mt-1 text-sm font-semibold text-fg">{sessionPreset.minutes}분</dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-fg-3">연출</dt>
            <dd className="m-0 mt-1 text-sm font-semibold text-fg">{mode.label}</dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-xs font-bold text-fg-3">핵심 제약</dt>
            <dd className="m-0 mt-1 text-sm font-semibold leading-6 text-fg">#{withObjectParticle(theme.moods[0] ?? "분위기")} 직접 설명하지 않기</dd>
          </div>
        </dl>
      </section>

      <SiteDisclosure
        title="전체 단계"
        badge={<span className="text-sm tabular-nums text-fg-2">{selectedProgress.length}/{NOW_PROGRESS_STEPS.length}</span>}
        className="self-start"
        bodyClassName="space-y-2"
      >
        {NOW_PROGRESS_STEPS.map((step) => {
          const checked = selectedProgress.includes(step.id);
          return (
            <label
              aria-label={`${step.label}: ${step.detail}`}
              key={step.id}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors motion-reduce:transition-none",
                checked ? "border-good/35 bg-good/10" : "border-line bg-canvas/50 hover:border-accent/35",
              )}
            >
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-accent"
                checked={checked}
                onChange={() => onToggleProgress(step.id)}
              />
              <strong className="min-w-0 text-sm text-fg">{step.label}</strong>
            </label>
          );
        })}
      </SiteDisclosure>
    </section>
  );
}

export function Storyboard({
  mode,
  storyBeats,
  onCopyBrief,
}: {
  mode: DirectingMode;
  storyBeats: readonly StoryBeat[];
  onCopyBrief: () => void;
}) {
  return (
    <section id="storyboard" className="scroll-mt-28 space-y-4" aria-labelledby="storyboard-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="storyboard-title" className="mt-1 text-2xl font-bold text-fg">
            {mode.label}용 5컷 비트 보드
          </h2>
          <p className="mt-2 max-w-3xl break-keep text-sm leading-6 text-fg-2">
            정답이 아니라 첫 썸네일을 빠르게 만들기 위한 연출 발판이에요. 각 문장을 화면 안의 정보 순서로 번역하세요.
          </p>
        </div>
        <button type="button" className={ACTION_BUTTON} onClick={onCopyBrief}>
          <Copy size={15} aria-hidden="true" /> 5컷 포함 브리프 복사
        </button>
      </div>
      {/* 모바일은 컷 순서대로 옆으로 넘기는 카드 줄, 넓은 화면은 다섯 칸 한 줄. */}
      <SiteRail label={`${mode.label} 5컷 비트`} ordered columns="sm:grid-cols-2 lg:grid-cols-5" itemClassName="w-[min(72vw,16rem)]">
        {storyBeats.map((beat, index) => (
          <article key={beat.id} className="relative w-full rounded-2xl border border-line bg-panel p-4 sm:min-h-48">
            <span className="font-display text-xs font-bold tracking-wide text-accent">{beat.label}</span>
            <h3 className="mt-3 text-base font-bold leading-6 text-fg">{beat.title}</h3>
            <p className="mt-1.5 break-keep text-sm leading-6 text-fg-2">{beat.body}</p>
            {index < storyBeats.length - 1 && (
              <ArrowRight
                size={15}
                className="absolute -right-2.5 top-1/2 hidden -translate-y-1/2 rounded-full bg-canvas text-fg-3 lg:block"
                aria-hidden="true"
              />
            )}
          </article>
        ))}
      </SiteRail>
    </section>
  );
}

/** 오늘 미션 탭 — 장면 재료와 5컷 미션·진행률. 5컷 비트 보드는 연출 방식에 따라 달라져 연출 탭의 `Storyboard`로 둔다. */
export function NowCreationBoard({
  day,
  theme,
  mode,
  sessionPreset,
  selectedProgress,
  progressPercent,
  onToggleProgress,
}: {
  day: KstDay;
  theme: DailyTheme;
  mode: DirectingMode;
  sessionPreset: SessionPreset;
  selectedProgress: readonly NowProgressStepId[];
  progressPercent: number;
  onToggleProgress: (stepId: NowProgressStepId) => void;
}) {
  return (
    <>
      <MissionAndProgress
        day={day}
        theme={theme}
        mode={mode}
        sessionPreset={sessionPreset}
        selectedProgress={selectedProgress}
        progressPercent={progressPercent}
        onToggleProgress={onToggleProgress}
      />
      <SceneIngredients theme={theme} />
    </>
  );
}
