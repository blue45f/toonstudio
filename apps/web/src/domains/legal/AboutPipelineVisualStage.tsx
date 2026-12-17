import { ArrowRight } from "lucide-react";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import Link from "@/shared/navigation/router-link";

export type AboutSpectrumDomain = "draw" | "3d" | "character" | "market" | "collab";

export interface AboutWorkflowStepItem {
  readonly id: "plan" | "stage3d" | "create" | "review" | "publish";
  readonly href: string;
  readonly domain: AboutSpectrumDomain;
  readonly iconSrc: string;
  readonly ko: { readonly title: string; readonly output: string };
  readonly en: { readonly title: string; readonly output: string };
}

export interface AboutAudienceItem {
  readonly href: string;
  readonly domain: AboutSpectrumDomain;
  readonly iconSrc: string;
  readonly ko: { readonly title: string; readonly cta: string };
  readonly en: { readonly title: string; readonly cta: string };
}

const WORLD_STAGE_STEPS = [
  { index: "01", domain: "character" as const, ko: "기획·콘티", en: "Plan & board" },
  { index: "02", domain: "3d" as const, ko: "3D·소재·리서치", en: "3D, materials & research" },
  { index: "03", domain: "draw" as const, ko: "작화·채색·식자", en: "Art, color & lettering" },
  { index: "04", domain: "collab" as const, ko: "검수·연재 협업", en: "Review & collaborate" },
  { index: "05", domain: "market" as const, ko: "출고·독자 발견", en: "Ship & discovery" },
] as const;

export function AboutCreationWorldBanner({ locale }: { readonly locale: "ko" | "en" }) {
  const stageTilt = usePointerTilt<HTMLElement>({
    maxTilt: 4,
    perspectivePx: 960,
    enableSpecularRim: true,
  });

  return (
    <div data-testid="about-creation-world-stage" className="mt-5">
      <figure
        ref={stageTilt.ref}
        {...stageTilt.handlers}
        data-spectrum-domain="draw"
        className="atelier-chromatic-card atelier-stage-3d grid overflow-hidden rounded-2xl lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]"
      >
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-panel">
          <img
            src="/brand/atelier-20260927/creation-world.webp"
            srcSet="/brand/atelier-20260927/creation-world-960.webp 960w, /brand/atelier-20260927/creation-world.webp 1600w"
            sizes="(min-width: 1024px) 55vw, 100vw"
            alt={
              locale === "en"
                ? "ToonStudio connected creation world uniting story planning, 2D drawing, 3D sets, and team publishing"
                : "스토리 기획·2D 작화·3D 배경·팀 출고가 하나로 이어지는 ToonStudio 창작 세계 일러스트"
            }
            width={1600}
            height={1000}
            decoding="async"
            className="atelier-depth-back size-full object-cover"
          />
        </div>

        <figcaption className="flex flex-col justify-between gap-4 border-t border-line/60 bg-panel p-4 sm:p-5 lg:border-l lg:border-t-0">
          <div>
            <p className="font-display text-xs font-bold text-fg-3">CONNECTED ATELIER</p>
            <p className="mt-1 text-base font-bold text-fg [word-break:keep-all] sm:text-lg">
              {locale === "en"
                ? "One connected desk from planning and review to reader discovery"
                : "기획·콘티부터 검수·연재 협업, 출고·독자 발견까지 하나의 작업실"}
            </p>
            <p className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
              {locale === "en"
                ? "Switch stages without exporting between apps—every panel, 3D set, asset, and review note stays on the same manuscript."
                : "프로그램을 옮겨 다니며 파일을 내보낼 필요 없이, 컷·3D 구도·소재·검수 메모가 같은 원고 위에 그대로 이어져요."}
            </p>
          </div>

          <div className="atelier-visual-strip" data-spectrum-domain="draw">
            {WORLD_STAGE_STEPS.map((item) => (
              <div key={item.index} className="atelier-visual-strip__step" data-spectrum-domain={item.domain}>
                <span className="atelier-visual-strip__index">{item.index}</span>
                <span className="text-xs font-bold text-fg [word-break:keep-all]">
                  {locale === "en" ? item.en : item.ko}
                </span>
              </div>
            ))}
          </div>
        </figcaption>
      </figure>
    </div>
  );
}

export function AboutWorkflowPipelineList({
  locale,
  steps,
}: {
  readonly locale: "ko" | "en";
  readonly steps: readonly AboutWorkflowStepItem[];
}) {
  return (
    <ol
      data-testid="about-workflow-pipeline"
      className="about-overview__steps mt-5"
      aria-label={locale === "en" ? "Five stages of a work" : "작품이 지나는 다섯 단계"}
    >
      {steps.map((step, index) => {
        const copy = locale === "en" ? step.en : step.ko;
        const stepNumber = String(index + 1).padStart(2, "0");
        return (
          <li key={step.id} className="relative min-w-0">
            <Link
              href={step.href}
              data-spectrum-domain={step.domain}
              className="about-overview__step atelier-chromatic-card min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <span className="atelier-visual-strip__index">{stepNumber}</span>
                  <span
                    aria-hidden="true"
                    data-spectrum-domain={step.domain}
                    className="atelier-emblem-stage size-10 p-1"
                  >
                    <img
                      src={step.iconSrc}
                      alt=""
                      width={256}
                      height={256}
                      loading="lazy"
                      decoding="async"
                      className="size-full object-contain"
                    />
                  </span>
                </span>
                {index < steps.length - 1 ? (
                  <ArrowRight size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
                ) : null}
              </span>

              <span className="mt-4 flex items-center justify-between gap-2 font-bold text-fg [word-break:keep-all]">
                {copy.title}
                <ArrowRight size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
              </span>
              <span className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
                {copy.output}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function AboutAudienceRoleGrid({
  locale,
  activeRoleHref,
  audiences,
}: {
  readonly locale: "ko" | "en";
  readonly activeRoleHref: string;
  readonly audiences: readonly AboutAudienceItem[];
}) {
  return (
    <ul
      data-testid="about-audience-role-grid"
      className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
      aria-label={locale === "en" ? "Starting points by role" : "역할별 시작점"}
    >
      {audiences.map((audience) => {
        const copy = locale === "en" ? audience.en : audience.ko;
        const isHighlighted = activeRoleHref === audience.href;
        return (
          <li key={audience.href} className="min-w-0">
            <Link
              href={audience.href}
              data-spectrum-domain={audience.domain}
              className={`about-overview__audience atelier-chromatic-card group flex h-full min-h-16 flex-col items-start gap-3 rounded-xl p-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 sm:p-4 ${isHighlighted ? "ring-2 ring-accent/60" : ""}`}
            >
              <span
                aria-hidden="true"
                data-spectrum-domain={audience.domain}
                className="atelier-emblem-stage size-13 shrink-0 p-1.5"
              >
                <img
                  src={audience.iconSrc}
                  alt=""
                  width={256}
                  height={256}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-contain"
                />
              </span>
              <span className="min-w-0">
                <span className="block break-keep text-sm font-bold text-fg sm:text-base">{copy.title}</span>
                <span className="mt-0.5 flex items-center gap-1 break-keep text-sm font-semibold text-fg-2">
                  {copy.cta}
                  <ArrowRight size={13} className="shrink-0" aria-hidden="true" />
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
