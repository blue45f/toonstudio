import { ArrowRight, ImageOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { PictureTile } from "@/shared/components/scene/PictureTile";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { jobArt } from "@/shared/lib/job-art";
import Link from "@/shared/navigation/router-link";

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

const ATELIER_STORY_CARDS = [
  {
    src: "/brand/atelier-editorial/about-manuscript-start.webp",
    width: 1280,
    height: 720,
    href: "/create",
    ko: {
      title: "첫 획을 가볍게",
      line: "설치 없이 브라우저에서 바로 원고를 펼쳐요.",
      alt: "햇살이 드는 나무 제도판 위 빈 원고지와 펜, 차 한 잔",
    },
    en: {
      title: "Start your first stroke",
      line: "Open a manuscript straight in your browser.",
      alt: "Sunlit wooden drafting board with a blank sheet, dip pen, and cup of tea",
    },
  },
  {
    src: "/brand/atelier-editorial/about-manuscript-story.webp",
    width: 1280,
    height: 720,
    href: "/story-lab",
    ko: {
      title: "이야기와 구도를 한곳에",
      line: "콘티 메모와 3D 구도·포즈가 같은 화에 이어져요.",
      alt: "따뜻한 스탠드 아래 투시 스케치북과 포즈를 잡는 목각 인형들",
    },
    en: {
      title: "Story and staging together",
      line: "Keep beats, 3D sets, and poses on one episode.",
      alt: "Brass desk lamp above a perspective sketchbook and posed wooden mannequins",
    },
  },
  {
    src: "/brand/atelier-editorial/about-manuscript-together.webp",
    width: 1280,
    height: 720,
    href: "/production",
    ko: {
      title: "함께 다듬고 연재해요",
      line: "컷 위 검수 핀과 마감 기록이 한 작업실에 모여요.",
      alt: "큰 창으로 햇빛이 드는 공용 화실 책상에서 함께 작업하는 창작자들",
    },
    en: {
      title: "Polish and ship together",
      line: "Pin review notes and track deadlines in one studio.",
      alt: "Creators working together around sunlit wooden tables in a shared atelier",
    },
  },
] as const;

function AtelierEditorialFrame({
  src,
  srcSet,
  sizes,
  alt,
  width,
  height,
  className = "",
  fallbackLabel,
}: {
  readonly src: string;
  readonly srcSet?: string;
  readonly sizes?: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly className?: string;
  readonly fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="flex size-full flex-col items-center justify-center gap-1.5 bg-raised px-4 text-center text-xs font-medium text-fg-2"
      >
        <ImageOff size={20} aria-hidden="true" className="text-fg-3" />
        <span>{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      {...(srcSet ? { srcSet } : {})}
      {...(sizes ? { sizes } : {})}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`size-full object-cover ${className}`}
    />
  );
}

/** 소개 첫 화면의 3장 아틀리에 시각 카드(첫 화면 3카드 이하 예산 준수). */
export function AboutAtelierStoryTrio({ locale }: { readonly locale: "ko" | "en" }) {
  return (
    <div
      data-testid="about-atelier-story-trio"
      className="grid grid-cols-1 gap-3 sm:grid-cols-3"
    >
      {ATELIER_STORY_CARDS.map((card) => {
        const copy = locale === "en" ? card.en : card.ko;
        return (
          <Link
            key={card.href}
            href={card.href}
            className="group flex min-h-11 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-card text-fg no-underline transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-accent active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <div className="relative aspect-video w-full overflow-hidden bg-raised">
              <AtelierEditorialFrame
                src={card.src}
                alt={copy.alt}
                width={card.width}
                height={card.height}
                fallbackLabel={copy.title}
                className="transition-transform duration-150 group-hover:scale-[1.02] motion-reduce:transition-none"
              />
            </div>
            <div className="flex flex-1 flex-col justify-between gap-1.5 p-3.5">
              <span className="flex items-center justify-between gap-2 text-sm font-bold text-fg">
                <span>{copy.title}</span>
                <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-accent" />
              </span>
              <span className="text-xs leading-5 text-fg-2">{copy.line}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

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
          <AtelierEditorialFrame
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
            className="atelier-depth-back"
            fallbackLabel={locale === "en" ? "Connected studio view" : "이어지는 작업실"}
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
                ? "Every panel, 3D set, asset, and review note stays on the same manuscript."
                : "컷·3D 구도·소재·검수 메모가 같은 원고 위에 그대로 이어져요."}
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

/** 3단계 변환 시각 띠와 번호·그림·짧은 이름만 보이는 한 줄. 순서가 있는 목록이라 타일 줄을 ol로 그린다. */
export function AboutWorkflowPipelineList({
  locale,
  steps,
}: {
  readonly locale: "ko" | "en";
  readonly steps: readonly AboutWorkflowStepItem[];
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <figure
        data-testid="about-pipeline-transform-visual"
        className="m-0 overflow-hidden rounded-2xl border border-line bg-card"
      >
        <div className="relative aspect-[960/536] max-h-56 w-full overflow-hidden bg-raised">
          <AtelierEditorialFrame
            src="/brand/atelier-editorial/pipeline-three-stage-transform.webp"
            alt={
              locale === "en"
                ? "Three-stage visual transformation from 3D blocking to clean ink line art and finished webtoon color"
                : "3D 밑그림에서 깔끔한 선화, 완성 채색 컷으로 이어지는 3단계 변환 장면"
            }
            width={960}
            height={536}
            fallbackLabel={locale === "en" ? "3D -> Ink -> Color" : "3D → 선화 → 채색"}
          />
        </div>
        <figcaption className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-fg-2 [word-break:keep-all]">
          <span className="font-semibold text-fg">
            {locale === "en"
              ? "From 3D staging to ink and color on one canvas."
              : "3D 구도에서 선화·채색까지 한 화면에서 자연스럽게 이어져요."}
          </span>
          <span className="font-display text-xs text-fg-3 tabular-nums">01 → 03 → 05</span>
        </figcaption>
      </figure>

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
    </div>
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
