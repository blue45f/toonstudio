import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";

import { PictureTile } from "@/shared/components/scene/PictureTile";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { jobArt } from "@/shared/lib/job-art";

export interface AboutWorkflowStepItem {
  readonly id: "plan" | "stage3d" | "create" | "review" | "publish";
  readonly href: string;
  readonly scene: SceneId;
  readonly ko: { readonly short: string; readonly title: string; readonly output: string };
  readonly en: { readonly short: string; readonly title: string; readonly output: string };
}

export interface AboutAudienceItem {
  readonly href: string;
  /** 직무 그림 이름. 직무가 아닌 역할은 scene을 쓴다. */
  readonly job?: string;
  readonly scene?: SceneId;
  readonly ko: { readonly short: string; readonly title: string; readonly cta: string };
  readonly en: { readonly short: string; readonly title: string; readonly cta: string };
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

/** 번호와 그림, 짧은 이름만 보이는 한 줄. 순서가 있는 목록이라 타일 줄을 ol로 그린다. */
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
      className="picture-grid about-overview__strip"
      data-flow="row"
      style={{ "--picture-min": "6.5rem" } as CSSProperties}
      aria-label={locale === "en" ? "Five stages of a work" : "작품이 지나는 다섯 단계"}
    >
      {steps.map((step, index) => {
        const copy = locale === "en" ? step.en : step.ko;
        return (
          <li key={step.id} className="min-w-0">
            <PictureTile to={step.href} label={`${index + 1} ${copy.short}`} description={`${copy.title}: ${copy.output}`} scene={step.scene} />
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
  const row = useRef<HTMLUListElement>(null);
  // 폰에서는 한 줄을 옆으로 밀어 보므로, 주소로 고른 역할이 가려져 있지 않게 줄 안에서만 옮긴다.
  useEffect(() => {
    const list = row.current;
    const tile = list?.querySelector(".picture-tile__check")?.closest("li");
    if (list && tile) list.scrollLeft += tile.getBoundingClientRect().left - list.getBoundingClientRect().left;
  }, [activeRoleHref]);

  return (
    <ul
      ref={row}
      data-testid="about-audience-role-grid"
      className="about-overview__roles about-overview__strip"
      aria-label={locale === "en" ? "Starting points by role" : "역할별 시작점"}
    >
      {audiences.map((audience) => {
        const copy = locale === "en" ? audience.en : audience.ko;
        const art = audience.job ? jobArt(audience.job) : undefined;
        return (
          <li key={audience.href} className="min-w-0">
            <PictureTile
              to={audience.href}
              label={copy.short}
              description={`${copy.title}: ${copy.cta}`}
              selected={activeRoleHref === audience.href}
              {...(audience.scene ? { scene: audience.scene } : {})}
              {...(art ? { art: <img src={art} alt="" width={480} height={480} loading="lazy" decoding="async" /> } : {})}
            />
          </li>
        );
      })}
    </ul>
  );
}
