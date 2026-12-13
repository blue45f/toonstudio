import type { ProductionProjectAggregate } from "@toonstudio/core/production";
import { ArrowRight, CheckCircle2, ChevronDown, CircleDashed } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { productionEpisodeRoomPath } from "./production-project-surfaces";
import { PRODUCTION_SAMPLE_EPISODE_ID, PRODUCTION_SAMPLE_PROJECT_ID } from "./production-sample-journey";
import { sampleEpisodeScene } from "./sample-episode-lesson";

import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSaveData } from "@/shared/lib/use-save-data";
import { cn } from "@/shared/lib/utils";

interface SampleEpisodeBriefProps {
  readonly episode: ProductionProjectAggregate["episodes"][number];
  readonly plan: ProductionProjectAggregate["episodePlans"][number] | null;
  readonly compare: boolean;
}

export function SampleEpisodeBrief({ episode, plan, compare }: SampleEpisodeBriefProps) {
  const bt = useBilingual("SampleEpisodeBrief");
  const episodeId = episode.episodeId;
  const script = episodeId === "episode-13";
  const scene = sampleEpisodeScene(episodeId);
  const saveData = useSaveData();
  const [failedScene, setFailedScene] = useState<string>();
  const checks = [
    [bt("원고 검수", "Final proof"), episode.jointProofApproved],
    [bt("참여자 이름", "Credits"), episode.creditPreflightPassed],
    [bt("공개 전 점검", "Release checks"), episode.publicationPreflightPassed],
  ] as const;
  const room = productionEpisodeRoomPath(PRODUCTION_SAMPLE_PROJECT_ID, PRODUCTION_SAMPLE_EPISODE_ID);
  return (
    <section
      data-sample-episode={episodeId}
      aria-labelledby="sample-episode-brief-title"
      className="grid min-w-0 items-center gap-5 border-y border-line py-5 sm:grid-cols-[minmax(10rem,1fr)_2fr] sm:gap-8"
    >
      <div className="aspect-[43/20] w-full overflow-hidden rounded-sm [&_.workflow-illustration]:h-full [&_.workflow-illustration]:w-full">
        {!saveData && scene && scene !== failedScene ? (
          <img
            src={scene}
            alt={script
              ? bt("뜯어 본 편지에 푸른 잉크가 번지며 밤의 서울이 나타난다.", "Blue ink spreads across the open letter, revealing Seoul at night.")
              : bt("비가 갠 골목, 우편함에 꽂힌 편지의 초승달 봉인이 빛난다.", "In a rain-washed alley, a crescent seal glows on the letter in the mailbox.")}
            width={946}
            height={440}
            className="block size-full object-cover"
            loading="lazy"
            decoding="async"
            onError={() => setFailedScene(scene)}
          />
        ) : (
          <WorkflowIllustration kind={script ? "storyboard" : "publish"} decorative />
        )}
      </div>
      <div className="min-w-0 [word-break:keep-all]">
        <h2 id="sample-episode-brief-title" className="text-xl font-bold tracking-tight text-fg">
          {script ? bt("13화의 첫 장면", "Opening of episode 13") : bt("11화 공개 기록", "Episode 11 release record")}
        </h2>
        {script ? (
          plan ? (
            <>
              <p className="mt-3 text-base leading-relaxed text-fg">
                {bt(plan.openingHook, "Ink that has yet to be written spreads inside the envelope.")}
              </p>
              <details className="group mt-1">
                <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-accent [&::-webkit-details-marker]:hidden">
                  {bt("이어지는 사건", "What happens next")}
                  <ChevronDown className="size-4 group-open:rotate-180 motion-safe:transition-transform" aria-hidden="true" />
                </summary>
                <p className="mb-2 border-l-2 border-accent pl-3 text-sm leading-6 text-fg">
                  {bt(plan.logline, "Haeon refuses to believe the letter came from a future self.")}
                </p>
              </details>
            </>
          ) : <p className="mt-2 text-sm text-fg-2">{bt("아직 첫 장면을 쓰기 전이에요.", "The opening has not been written yet.")}</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-3">
            {checks.map(([name, done]) => {
              const Icon = done ? CheckCircle2 : CircleDashed;
              return (
                <li key={name} className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
                  <Icon aria-hidden="true" className={cn("size-4", done ? "text-good" : "text-warn")} />
                  {name} <span className="font-normal text-fg-2">{done ? bt("완료", "Done") : bt("확인 필요", "Check")}</span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-sm leading-6 text-fg-2">
          {compare
            ? bt("비교할 원고 두 장은 12화에 있어요.", "The two sample versions belong to episode 12.")
            : bt("수정 의견을 남기는 연습은 12화 원고에서 할 수 있어요.", "Practice leaving a note on the artwork for episode 12.")}
        </p>
        <Link className="inline-flex min-h-11 items-center gap-2 font-semibold text-accent" to={compare ? room + "?roomView=compare" : room}>
          {compare ? bt("12화 버전 비교", "Compare episode 12 versions") : bt("12화 검수하기", "Review episode 12")}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
