// 창작 생태계 작업대의 앞쪽 네 구역 — 샘플 작품, 샘플 그림, 장면 팩, 따라 하기. 그림을 눌러 고르고, 긴 설명은 접어 둔다.
import { Check, Plus } from "lucide-react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { GUIDED_LESSONS, SAMPLE_ILLUSTRATIONS, SAMPLE_WORKS, SCENE_PACKS } from "./creator-ecosystem-model";

type SampleWork = (typeof SAMPLE_WORKS)[number];

const WORK_SCENES: Readonly<Record<SampleWork["id"], SceneId>> = {
  "latte-courage": "cafe",
  "meeting-snack": "gathering",
  "last-bread": "chase",
  "empty-seat-note": "train",
};

function packTitles(ids: readonly string[]): string {
  return ids.map((id) => SCENE_PACKS.find((pack) => pack.id === id)?.title).filter(Boolean).join(" · ");
}

export function EcosystemSampleWorks({ installed, onAdd }: {
  readonly installed: readonly string[];
  readonly onAdd: (work: SampleWork) => void;
}) {
  const bt = useBilingual("EcosystemStarterPanels");
  return (
    <>
      <PictureGrid min="clamp(9rem, 20vw, 16rem)" label={bt("샘플 작품", "Sample works")}>
        {SAMPLE_WORKS.map((work) => (
          <PictureTile
            key={work.id}
            label={work.title}
            scene={WORK_SCENES[work.id]}
            selected={work.scenePackIds.every((id) => installed.includes(id))}
            description={bt("연습 구성 추가", "Add to practice")}
            onSelect={() => onAdd(work)}
          />
        ))}
      </PictureGrid>
      <SiteDisclosure className="mt-6" title={bt("줄거리와 구성", "Plots and scenes")} badge={<Count value={SAMPLE_WORKS.length} />}>
        <dl className="m-0 grid gap-4 sm:grid-cols-2">
          {SAMPLE_WORKS.map((work) => (
            <div key={work.id}>
              <dt className="font-bold text-fg">{work.title} <span className="text-sm font-medium text-fg-2">{work.genre}</span></dt>
              <dd className="m-0 mt-1 text-sm leading-6 text-fg-2">{work.summary}<br />{packTitles(work.scenePackIds)}</dd>
            </div>
          ))}
        </dl>
      </SiteDisclosure>
    </>
  );
}

export function EcosystemIllustrations() {
  const bt = useBilingual("EcosystemStarterPanels");
  return (
    <>
      <p className="m-0 mb-3 text-sm font-semibold text-fg-2">{bt("AI 생성 · 검수 완료", "AI-generated · reviewed")}</p>
      <PictureGrid min="clamp(9rem, 20vw, 16rem)" label={bt("샘플 그림", "Sample illustrations")}>
        {SAMPLE_ILLUSTRATIONS.map((work) => (
          <PictureTile
            key={work.id}
            label={work.title.split(" · ")[0] ?? work.title}
            ratio="square"
            art={<img src={work.imageSrc} alt="" loading="lazy" decoding="async" className="size-full object-cover" />}
            to={`/market/browse?kind=asset&q=${encodeURIComponent(work.marketSearch)}`}
            description={bt("마켓에서 배경으로 사용", "Use as a background from the market")}
          />
        ))}
      </PictureGrid>
      <SiteDisclosure className="mt-6" title={bt("그림마다 볼 점", "What to look for")} badge={<Count value={SAMPLE_ILLUSTRATIONS.length} />}>
        <dl className="m-0 grid gap-4 sm:grid-cols-2">
          {SAMPLE_ILLUSTRATIONS.map((work) => (
            <div key={work.id}>
              <dt className="font-bold text-fg">{work.title} <span className="text-sm font-medium text-fg-2">{work.genre}</span></dt>
              <dd className="m-0 mt-1 text-sm leading-6 text-fg-2">{work.summary}<br />{work.reviewLabel}</dd>
            </div>
          ))}
        </dl>
      </SiteDisclosure>
    </>
  );
}

export function EcosystemScenePacks({ installed, onToggle }: {
  readonly installed: readonly string[];
  readonly onToggle: (id: string) => void;
}) {
  const bt = useBilingual("EcosystemStarterPanels");
  return (
    <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
      {SCENE_PACKS.map((pack) => {
        const added = installed.includes(pack.id);
        return (
          <li key={pack.id}>
            <button
              type="button"
              aria-pressed={added}
              onClick={() => onToggle(pack.id)}
              className={cn(
                "flex min-h-16 w-full items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                added ? "border-good" : "border-line",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-fg">{pack.title}</span>
                <span className="mt-0.5 block text-sm leading-5 text-fg-2">{pack.includes.join(" · ")}</span>
              </span>
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-full border-2", added ? "border-good text-good" : "border-line-strong text-fg-2")}>
                {added ? <Check size={18} strokeWidth={3} aria-hidden /> : <Plus size={18} aria-hidden />}
              </span>
              <span className="sr-only">{added ? bt("작업대에 추가됨", "Added to the workbench") : bt("작업대에 추가", "Add to the workbench")}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function EcosystemPractice({ progress, onToggle }: {
  readonly progress: Readonly<Record<string, readonly string[]>>;
  readonly onToggle: (lessonId: string, step: string) => void;
}) {
  const bt = useBilingual("EcosystemStarterPanels");
  return (
    <div className="grid gap-3">
      {GUIDED_LESSONS.map((lesson, index) => {
        const completed = progress[lesson.id] ?? [];
        return (
          <SiteDisclosure
            key={lesson.id}
            title={lesson.title}
            defaultOpen={index === 0}
            badge={(
              <span className="flex shrink-0 gap-1" role="img" aria-label={bt(`${lesson.steps.length}개 중 ${completed.length}개 완료`, `${completed.length} of ${lesson.steps.length} done`)}>
                {lesson.steps.map((step) => (
                  <span key={step} className={cn("size-2.5 rounded-full border-2", completed.includes(step) ? "border-good bg-good" : "border-line-strong")} />
                ))}
              </span>
            )}
          >
            <div className="grid gap-1">
              {lesson.steps.map((step) => (
                <label key={step} className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-base text-fg hover:bg-raised">
                  <input type="checkbox" className="size-5 accent-[var(--color-accent)]" checked={completed.includes(step)} onChange={() => onToggle(lesson.id, step)} />
                  {step}
                </label>
              ))}
            </div>
          </SiteDisclosure>
        );
      })}
    </div>
  );
}

function Count({ value }: { readonly value: number }) {
  return <span className="text-sm font-semibold tabular-nums text-fg-2">{value}</span>;
}
