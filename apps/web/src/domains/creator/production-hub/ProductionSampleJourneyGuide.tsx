import { ArrowRight, ChevronDown } from "lucide-react";
import { Suspense, useState } from "react";
import { Link } from "react-router-dom";

import { PRODUCTION_SAMPLE_PROJECT_ID, PRODUCTION_SAMPLE_STEPS, type ProductionSampleLocation } from "./production-sample-journey";
import { ProductionSampleBadge } from "./production-ui";
import { productionEpisodeRoomPath } from "./production-project-surfaces";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const LazyStudioGlobalBizOsPanel = lazyRetry(
  () => import("../ip-revenue-planning/StudioGlobalBizPanel"),
  "StudioGlobalBizOsPanel",
);

/**
 * 샘플 프로젝트 체험 안내. 어느 화면에 있든 같은 자리에서
 * "지금 몇 번째 단계인지"와 "다음에 어디로 가면 되는지"를 보여 준다.
 * 진행 위치는 현재 주소에서 계산하므로 따로 저장하지 않는다.
 */
export function ProductionSampleJourneyGuide({ location, episodeId }: {
  readonly location: ProductionSampleLocation;
  readonly episodeId?: string;
}) {
  const bt = useBilingual("ProductionSampleJourneyGuide");
  const [isBizOsOpen, setIsBizOsOpen] = useState(false);
  const selectedEpisode = location === "episode-room" && episodeId && /^episode-1[123]$/u.test(episodeId)
    ? episodeId : null;
  const episodeNumber = selectedEpisode?.slice("episode-".length);
  const index = PRODUCTION_SAMPLE_STEPS.findIndex((step) => step.location === location);
  const next = PRODUCTION_SAMPLE_STEPS[index + 1] ?? (index === -1 ? PRODUCTION_SAMPLE_STEPS[0] : undefined);
  return (
    <section
      data-production-sample-journey="true"
      aria-labelledby="production-sample-journey-title"
      className="mb-4 max-w-full border-l-[3px] border-accent bg-panel px-3 py-2 [word-break:keep-all] sm:px-4 sm:py-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <ProductionSampleBadge label={bt("샘플 프로젝트", "Sample project")} />
            <h2 id="production-sample-journey-title" className="text-sm font-bold text-fg">
              {episodeNumber
                ? formatI18nTemplate(bt("밤의 우편배달부 · {v0}화", "The Midnight Postman · Episode {v0}"), { v0: episodeNumber })
                : bt("밤의 우편배달부 · 함께 만드는 순서", "The Midnight Postman · Team workflow")}
            </h2>
          </div>
          <p className="mt-1 text-xs text-fg-3 sm:hidden">
            {bt("예시 데이터 · 새로고침하면 초기화", "Example data · resets on reload")}
          </p>
          <p className="mt-1.5 hidden text-xs leading-5 text-fg-2 sm:block">
            {bt(
              "사람, 일정, 원고는 모두 예시예요. 바꾼 내용은 이 탭에서만 남고, 새로고침하면 처음 상태로 돌아가요. 내 프로젝트와 섞이지 않아요.",
              "People, dates and pages are examples. Changes last in this tab, reset on reload and never mix with your projects.",
            )}
          </p>
        </div>
        {next ? (
          <Link className={buttonClass({ size: "sm", className: "min-h-11 gap-1.5" })} to={next.href}>
            {index === -1 ? bt("체험 시작", "Start") : bt("다음", "Next")} · {bt(next.label.ko, next.label.en)}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : (
          <Link className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} to="/production">
            {bt("내 프로젝트로 이어가기", "Continue with my projects")}
          </Link>
        )}
      </div>
      <details open={location === "overview"} className="group/steps mt-2 min-w-0 max-w-full">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-1 text-xs font-bold text-fg-2 outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span>
            {bt("체험 순서 보기", "Show tour steps")}
            {index === -1 ? null : (
              <span className="ml-1.5 font-normal text-fg-3">
                {index + 1}/{PRODUCTION_SAMPLE_STEPS.length}
              </span>
            )}
          </span>
          <ChevronDown className="size-4 transition-transform group-open/steps:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <ol className="mt-1 flex max-w-full snap-x snap-mandatory gap-2 overflow-x-auto pb-1" aria-label={bt("체험 순서", "Tour steps")}>
          {PRODUCTION_SAMPLE_STEPS.map((step, stepIndex) => {
            const Icon = step.icon;
            const current = stepIndex === index;
            const room = step.location === "episode-room" && selectedEpisode;
            return (
              <li key={step.id} className="min-w-[9.5rem] shrink-0 snap-start flex-1">
                <Link
                  to={room ? productionEpisodeRoomPath(PRODUCTION_SAMPLE_PROJECT_ID, room) : step.href}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "flex h-full min-h-11 items-center gap-2 rounded-xl border px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                    current
                      ? "border-accent bg-accent-soft"
                      : "border-line bg-panel/70 hover:border-accent/40",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold",
                      current ? "bg-accent text-on-accent" : "bg-raised text-fg-2",
                    )}
                  >
                    {current ? <Icon className="size-3.5" aria-hidden="true" /> : stepIndex + 1}
                  </span>
                  <span className="min-w-0">
                    <span className={cn("block truncate text-xs font-bold", current ? "text-accent" : "text-fg")}>
                      {room && episodeNumber ? formatI18nTemplate(bt("{v0}화", "Episode {v0}"), { v0: episodeNumber }) : bt(step.label.ko, step.label.en)}
                    </span>
                    <span className="block text-xs leading-5 text-fg-3">
                      {room === "episode-11" ? bt("공개 전 점검 기록", "Release record")
                        : room === "episode-13" ? bt("대본의 첫 장면", "Opening scene")
                          : bt(step.hint.ko, step.hint.en)}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </details>
      <details
        data-testid="studio-global-biz-os-disclosure"
        className="group/biz mt-2 border-t border-line/70 pt-2"
        onToggle={(event) => {
          setIsBizOsOpen(event.currentTarget.open);
        }}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-1 text-xs font-bold text-fg-2 outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span>
            {bt(
              "제작비·정산과 소설 각색 도구",
              "Costs, royalties and novel adaptation",
            )}
          </span>
          <ChevronDown
            className="size-4 shrink-0 transition-transform group-open/biz:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>
        {isBizOsOpen ? (
          <div className="mt-2">
            <Suspense
              fallback={
                <p className="rounded-xl border border-line bg-panel px-3 py-3 text-xs text-fg-2">
                  {bt("제작 경영과 스토리보드 도구를 불러오는 중…", "Loading Studio Biz OS & Storyboard Director…")}
                </p>
              }
            >
              <LazyStudioGlobalBizOsPanel />
            </Suspense>
          </div>
        ) : null}
      </details>
    </section>
  );
}

export default ProductionSampleJourneyGuide;
