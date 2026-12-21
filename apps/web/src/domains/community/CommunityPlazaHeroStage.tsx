import { ArrowRight, ChevronRight, Megaphone, MessageCircle, UsersRound } from "lucide-react";
import { Fragment, useState } from "react";

import { COMMUNITY_PAGE_COPY as COPY, type SpectrumDomainId } from "./community-page-copy";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useT } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";

export interface CommunityPlazaHeroStageProps {
  readonly summaryKey: string;
}

const HERO_ART_SRC = "/brand/atelier-scenes/scene-hero-living-atelier.webp";
const EMBLEM_SRC = "/assets/studio/vibrant-sprites/emblem-community.webp";

const FLOW_STEPS: ReadonlyArray<{
  readonly step: string;
  readonly href: string;
  readonly domain: SpectrumDomainId;
  readonly labelKey: string;
  readonly detailKey: string;
  readonly icon: typeof MessageCircle;
}> = [
  {
    step: "01",
    href: "/community/cafes",
    domain: "collab",
    labelKey: COPY.plazaStepThreads,
    detailKey: COPY.plazaStepThreadsDetail,
    icon: MessageCircle,
  },
  {
    step: "02",
    href: "/community/promote/new",
    domain: "draw",
    labelKey: COPY.plazaStepPromote,
    detailKey: COPY.plazaStepPromoteDetail,
    icon: Megaphone,
  },
  {
    step: "03",
    href: "/collaborate",
    domain: "market",
    labelKey: COPY.plazaStepCollab,
    detailKey: COPY.plazaStepCollabDetail,
    icon: UsersRound,
  },
];

/**
 * 커뮤니티 상단 비주얼 히어로 무대.
 * 좌측에 핵심 1줄 헤드라인과 3단계 활동 도식 칩(대화방→신작 홍보→팀 협업)을 두고,
 * 우측에 16:9 3D 틸트 무대와 커뮤니티 엠블럼 배지를 배치한다.
 */
export function CommunityPlazaHeroStage({ summaryKey }: CommunityPlazaHeroStageProps) {
  const t = useT();
  const stageTilt = usePointerTilt<HTMLDivElement>({ maxTilt: 4, perspectivePx: 900 });
  const [heroArtFailed, setHeroArtFailed] = useState(false);
  const [emblemFailed, setEmblemFailed] = useState(false);

  return (
    <header
      data-testid="community-plaza-hero-stage"
      className="grid min-w-0 gap-5 border-b border-line pb-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:gap-7"
    >
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className="inline-flex w-fit items-center gap-2 rounded-full bg-panel px-3 py-1 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-[var(--spectrum-domain-pigment,var(--color-accent))]"
          />
          <span>{t(COPY.plazaRoleBadge)}</span>
        </div>

        <div className="min-w-0">
          <h1 className="m-0 text-[clamp(1.75rem,3.2vw,2.625rem)] font-bold leading-[1.15] tracking-tight text-fg [word-break:keep-all]">
            {t(COPY.heroTitle)}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-fg-2 [word-break:keep-all] sm:text-base">
            {t(summaryKey)}
          </p>
        </div>

        <nav
          aria-label={t(COPY.plazaFlowAria)}
          className="atelier-visual-strip"
          data-testid="community-plaza-flow-strip"
        >
          {FLOW_STEPS.map((item, index) => {
            const Icon = item.icon;
            return (
              <Fragment key={item.step}>
                <Link
                  href={item.href}
                  data-spectrum-domain={item.domain}
                  className="atelier-visual-strip__step group min-h-11 [word-break:keep-all]"
                >
                  <span className="atelier-visual-strip__index" aria-hidden="true">
                    {item.step}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1 text-xs font-semibold text-fg">
                      <Icon size={13} aria-hidden="true" className="shrink-0 text-[var(--spectrum-domain-pigment,var(--color-accent))]" />
                      <span className="truncate">{t(item.labelKey)}</span>
                    </span>
                    <span className="truncate text-xs text-fg-2">{t(item.detailKey)}</span>
                  </span>
                  {index < FLOW_STEPS.length - 1 ? (
                    <ChevronRight
                      size={14}
                      aria-hidden="true"
                      className="hidden shrink-0 text-fg-3 transition-transform duration-150 group-hover:translate-x-0.5 sm:inline-block motion-reduce:transition-none"
                    />
                  ) : null}
                </Link>
              </Fragment>
            );
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
          <Link
            href="/community/cafes"
            className={buttonClass({
              variant: "solid",
              size: "md",
              className: "min-h-11 gap-1.5 rounded-lg px-4 text-sm font-semibold [word-break:keep-all]",
            })}
          >
            <UsersRound size={15} aria-hidden="true" />
            {t(COPY.headerPrimaryCta)}
          </Link>
          <Link
            href="/community/promote/new"
            data-spectrum-domain="draw"
            className="atelier-kinetic-pill ink-arrow min-h-11 text-sm font-semibold [word-break:keep-all]"
          >
            <span>{t(COPY.headerSecondaryCta)}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div
        ref={stageTilt.ref}
        {...stageTilt.handlers}
        data-testid="community-plaza-stage-media"
        className="atelier-emblem-stage group relative aspect-[16/9] w-full overflow-hidden rounded-xl"
      >
        {heroArtFailed ? (
          <div
            data-testid="community-plaza-stage-fallback"
            className="flex h-full w-full flex-col items-center justify-center gap-2 bg-panel px-6 text-center"
          >
            <UsersRound size={28} aria-hidden="true" className="text-[var(--spectrum-domain-pigment,var(--color-accent))]" />
            <p className="text-sm font-semibold text-fg [word-break:keep-all]">{t(COPY.plazaStageCaption)}</p>
          </div>
        ) : (
          <img
            src={HERO_ART_SRC}
            alt={t(COPY.plazaArtAlt)}
            width={1280}
            height={720}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            onError={() => setHeroArtFailed(true)}
            className="h-full w-full object-cover"
          />
        )}

        {!heroArtFailed ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-canvas/80 via-canvas/25 to-transparent"
          />
        ) : null}

        <div
          data-testid="community-plaza-emblem"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center gap-2.5 border-t border-line/60 bg-canvas/90 px-3.5 py-2.5"
        >
          {emblemFailed ? (
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center rounded-lg bg-panel text-[var(--spectrum-domain-pigment,var(--color-accent))]"
            >
              <MessageCircle size={18} aria-hidden="true" />
            </span>
          ) : (
            <img
              src={EMBLEM_SRC}
              alt=""
              aria-hidden="true"
              width={256}
              height={256}
              loading="lazy"
              decoding="async"
              onError={() => setEmblemFailed(true)}
              className="size-10 shrink-0 rounded-lg object-cover sm:size-11"
            />
          )}
          <div className="min-w-0">
            <p className="m-0 text-xs font-bold leading-snug text-fg [word-break:keep-all]">
              {t(COPY.plazaRoleBadge)}
            </p>
            <p className="m-0 text-xs leading-snug text-fg-2 [word-break:keep-all]">
              {t(COPY.plazaStageCaption)}
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}
