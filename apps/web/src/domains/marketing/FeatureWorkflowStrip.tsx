import { ArrowRight } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

import { SpectrumNavIcon } from "@/shared/components/icons/SpectrumNavIcon";
import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { WORKFLOW_STAGES, type WorkflowStageId } from "./public/workflow-stages";

const STAGE_GLYPHS: Record<WorkflowStageId, string> = {
  plan: "learn", script: "comic", world: "bg3d", art: "studio",
  save: "personal", review: "community", release: "production",
};

/** 기능 이름을 모르면 한 화를 그리는 순서로 찾는다. 선택한 장면만 불러온다. */
export function FeatureWorkflowStrip() {
  const bi = useBilingualLocalizer("domains.marketing.FeatureWorkflowStrip");
  const [index, setIndex] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const stage = WORKFLOW_STAGES[index] ?? WORKFLOW_STAGES[0];
  const copy = bi(stage.ko, stage.en);
  const count = WORKFLOW_STAGES.length;

  function step(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    const next = event.key === "ArrowRight" ? (from + 1) % count
      : event.key === "ArrowLeft" ? (from + count - 1) % count
      : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : -1;
    if (next < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    setIndex(next);
    buttons.current[next]?.focus();
  }

  return (
    <section className="mt-8 min-w-0" aria-labelledby="features-workflow-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4">
        <h2 className="break-keep text-xl font-bold text-fg sm:text-2xl" id="features-workflow-title">
          {bi("기획부터 출고·독자 발견까지 다섯 단계", "Five stages from planning to reader discovery")}
        </h2>
        <Link href="/about/workflow" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-fg-2 hover:text-fg">
          {bi("제작 과정 자세히 보기", "See the full production flow")}<ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <div className="grid grid-cols-5 gap-1 sm:gap-2" role="toolbar" aria-labelledby="features-workflow-title">
        {WORKFLOW_STAGES.map((item, i) => {
          return (
            <button key={item.id} type="button"
              ref={(element) => { buttons.current[i] = element; }}
              aria-pressed={i === index}
              aria-controls="features-workflow-current"
              tabIndex={i === index ? 0 : -1}
              onClick={() => setIndex(i)}
              onKeyDown={(event) => step(event, i)}
              className={cn(
                "flex min-h-11 min-w-0 flex-col items-center justify-start gap-1 rounded-xl border px-1 py-2 text-center text-xs font-semibold leading-tight [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:gap-2 sm:px-2 sm:py-3 sm:text-sm",
                i === index ? "border-accent bg-accent/10 text-fg" : "border-line bg-panel text-fg-2 hover:border-fg hover:text-fg",
              )}
            >
              <span aria-hidden="true" className="flex flex-col items-center gap-0.5 font-mono tabular-nums sm:flex-row sm:gap-2">
                <SpectrumNavIcon id={STAGE_GLYPHS[item.id]} fallbackIcon={item.icon} size={18} badge scale="sm" />
                <span className="text-fg-2">{String(i + 1).padStart(2, "0")}</span>
              </span>
              {bi(item.ko.tab, item.en.tab)}
            </button>
          );
        })}
      </div>
      <div id="features-workflow-current" data-testid={`features-workflow-stage-${stage.id}`}
        className="mt-3 grid min-w-0 items-center gap-3 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-7 sm:p-7">
        <div className="mx-auto w-full max-w-[16rem] sm:max-w-[22rem]">
          <WorkflowIllustration key={stage.art} kind={stage.art} decorative sizes="(max-width: 639px) 16rem, 22rem" />
        </div>
        <div className="min-w-0">
          <div aria-live="polite" aria-atomic="true">
            <h3 id="features-stage-title" className="break-keep text-xl font-bold leading-tight text-fg sm:text-2xl">{copy.title}</h3>
            <p className="mt-2 break-keep text-sm leading-6 text-fg-2">{copy.summary}</p>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg" aria-label={bi("결과물", "Outputs")}>
              {copy.outputs.map((item) => (
                <li key={item} className="inline-flex items-center gap-1.5">
                  <span className="block size-1.5 rotate-45 bg-accent" aria-hidden="true" />{item}
                </li>
              ))}
            </ul>
          </div>
          <Link href={`/about/workflow?stage=${stage.id}`} aria-describedby="features-stage-title"
            className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-accent underline-offset-4 hover:underline">
            {bi("제작 과정에서 보기", "See this stage in the workflow")}<ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
