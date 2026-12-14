import { useId } from "react";
import { ArrowRight } from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioQuickStartBlockedNotice } from "./StudioQuickStartBlockedNotice";
import { useStudioQuickStartLink } from "./use-studio-quick-start-link";

export const CREATE_START_CHOICE_CARD_CLASS =
  "atelier-chromatic-card ink-frame group flex h-full scroll-my-24 flex-col p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:p-5";
export const CREATE_START_CHOICE_ICON_CLASS =
  "atelier-emblem-stage size-12 p-1.5";

type LaneId = "idea" | "storyboard" | "blank" | "templates" | "import";
type LaneDomain = "character" | "3d" | "draw" | "collab" | "market";

interface LaneSpec {
  readonly id: LaneId;
  readonly domain: LaneDomain;
  readonly href: string;
  readonly iconSrc: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly chipKo: string;
  readonly chipEn: string;
  readonly ctaKo: string;
  readonly ctaEn: string;
}

const LANE_SPECS: readonly LaneSpec[] = [
  {
    id: "idea",
    domain: "character",
    href: "/studio/new?lane=idea&start=idea",
    iconSrc: "/brand/toonstudio-premium-icons/story.webp",
    titleKo: "이야기부터 시작하기",
    titleEn: "Start from the story",
    chipKo: "줄거리 · 캐릭터 정리",
    chipEn: "Plot · Character outline",
    ctaKo: "이야기로 시작",
    ctaEn: "Start with the story",
  },
  {
    id: "storyboard",
    domain: "3d",
    href: "/studio/new?lane=storyboard&start=storyboard",
    iconSrc: "/brand/toonstudio-premium-icons/projects.webp",
    titleKo: "콘티부터 시작하기",
    titleEn: "Start from a storyboard",
    chipKo: "장면 · 컷 흐름 배치",
    chipEn: "Scenes · Panel rhythm",
    ctaKo: "콘티로 시작",
    ctaEn: "Start with boards",
  },
  {
    id: "templates",
    domain: "collab",
    href: "/studio/templates",
    iconSrc: "/brand/toonstudio-premium-icons/materials.webp",
    titleKo: "템플릿으로 시작하기",
    titleEn: "Start from a template",
    chipKo: "규격 컷 · 빠른 채우기",
    chipEn: "Preset panels · Quick fill",
    ctaKo: "규격 템플릿 보기",
    ctaEn: "Browse templates",
  },
  {
    id: "import",
    domain: "market",
    href: "/studio/import",
    iconSrc: "/brand/toonstudio-premium-icons/assets.webp",
    titleKo: "가져와서 시작하기",
    titleEn: "Start from an import",
    chipKo: "PSD · ORA · 이미지 원고",
    chipEn: "PSD · ORA · Images",
    ctaKo: "원고 파일 열기",
    ctaEn: "Open manuscript file",
  },
] as const;

/** 레인별 미니 판형 SVG 다이어그램(원시 색상 0건, OKLCH 의미 토큰만 사용). */
function LaneMiniFormatSvg({ id }: { readonly id: LaneId }) {
  if (id === "idea") {
    return (
      <svg viewBox="0 0 44 36" className="h-8 w-10 shrink-0" aria-hidden="true">
        <rect x="4" y="4" width="36" height="28" rx="4" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.4" />
        <line x1="10" y1="12" x2="26" y2="12" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="2" strokeLinecap="round" />
        <line x1="10" y1="18" x2="34" y2="18" stroke="var(--color-line-strong)" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="10" y1="24" x2="29" y2="24" stroke="var(--color-line-strong)" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "storyboard") {
    return (
      <svg viewBox="0 0 44 36" className="h-8 w-10 shrink-0" aria-hidden="true">
        <rect x="4" y="4" width="16" height="12" rx="2.5" fill="var(--spectrum-domain-pigment, var(--color-cool))" opacity="0.82" />
        <rect x="24" y="4" width="16" height="12" rx="2.5" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" stroke="var(--spectrum-domain-pigment, var(--color-cool))" strokeWidth="1.2" />
        <rect x="4" y="20" width="36" height="12" rx="2.5" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-cool))" strokeWidth="1.2" />
      </svg>
    );
  }
  if (id === "blank") {
    return (
      <svg viewBox="0 0 44 36" className="h-8 w-10 shrink-0" aria-hidden="true">
        <rect x="13" y="3" width="18" height="30" rx="3.5" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.5" />
        <rect x="16" y="7" width="12" height="6" rx="1.5" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" />
        <rect x="16" y="15" width="12" height="9" rx="1.5" fill="var(--spectrum-domain-pigment, var(--color-accent))" opacity="0.82" />
        <rect x="16" y="26" width="12" height="4" rx="1" fill="var(--color-raised)" />
      </svg>
    );
  }
  if (id === "templates") {
    return (
      <svg viewBox="0 0 44 36" className="h-8 w-10 shrink-0" aria-hidden="true">
        <rect x="6" y="4" width="14" height="13" rx="2.5" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.2" />
        <rect x="24" y="4" width="14" height="13" rx="2.5" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
        <rect x="6" y="20" width="14" height="12" rx="2.5" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
        <rect x="24" y="20" width="14" height="12" rx="2.5" fill="var(--spectrum-domain-pigment, var(--color-accent))" opacity="0.78" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 44 36" className="h-8 w-10 shrink-0" aria-hidden="true">
      <rect x="12" y="12" width="24" height="19" rx="3.5" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
      <rect x="6" y="6" width="24" height="19" rx="3.5" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-good))" strokeWidth="1.4" />
      <path d="M18 20V11m0 0l-3.5 3.5M18 11l3.5 3.5" fill="none" stroke="var(--spectrum-domain-pigment, var(--color-good))" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function StandardLaneCard({ lane }: { readonly lane: LaneSpec }) {
  const bt = useBilingual("CreateStartPage");
  const tilt = usePointerTilt<HTMLAnchorElement>({ maxTilt: 4.5, perspectivePx: 880, enableSpecularRim: true });
  return (
    <Link
      ref={tilt.ref}
      href={lane.href}
      data-spectrum-domain={lane.domain}
      {...tilt.handlers}
      className={`${CREATE_START_CHOICE_CARD_CLASS} ink-arrow min-h-11`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={CREATE_START_CHOICE_ICON_CLASS} aria-hidden="true">
          <img src={lane.iconSrc} alt="" width={40} height={40} loading="lazy" decoding="async" className="size-full object-contain" />
        </span>
        <LaneMiniFormatSvg id={lane.id} />
      </div>
      <strong className="mt-3.5 text-base font-semibold text-fg [word-break:keep-all]">
        {bt(lane.titleKo, lane.titleEn)}
      </strong>
      <span className="mt-2 inline-flex w-fit items-center rounded-full border border-line bg-raised/75 px-2.5 py-1 text-xs font-medium text-fg-2 [word-break:keep-all]">
        {bt(lane.chipKo, lane.chipEn)}
      </span>
      <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-medium text-accent [word-break:keep-all]">
        {bt(lane.ctaKo, lane.ctaEn)}
        <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
      </span>
    </Link>
  );
}

/**
 * "다른 방법으로 시작"의 빈 원고 카드. 홈·시작 카드의 "바로 그리기"와 같은 일(새 웹툰 원고를 마법사 없이 열기)을 한다.
 * href(`?lane=blank` 마법사)는 새 탭·스크립트 실패 때의 폴백이다.
 */
function QuickDrawLaneCard() {
  const bt = useBilingual("CreateStartPage");
  const quickDraw = useStudioQuickStartLink("webtoon");
  const tilt = usePointerTilt<HTMLAnchorElement>({ maxTilt: 4.5, perspectivePx: 880, enableSpecularRim: true });
  const noticeId = useId();
  return (
    <div className="flex h-full flex-col">
      <Link
        ref={tilt.ref}
        href="/studio/new?lane=blank"
        prefetch={false}
        data-spectrum-domain="draw"
        aria-busy={quickDraw.state === "starting" ? true : undefined}
        aria-describedby={quickDraw.state === "blocked" ? noticeId : undefined}
        onClick={quickDraw.onClick}
        onMouseEnter={quickDraw.warm}
        onFocus={quickDraw.warm}
        onTouchStart={quickDraw.warm}
        {...tilt.handlers}
        className={`${CREATE_START_CHOICE_CARD_CLASS} ink-arrow min-h-11 flex-1`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className={CREATE_START_CHOICE_ICON_CLASS} aria-hidden="true">
            <img src="/brand/toonstudio-premium-icons/canvas.webp" alt="" width={40} height={40} loading="lazy" decoding="async" className="size-full object-contain" />
          </span>
          <LaneMiniFormatSvg id="blank" />
        </div>
        <strong className="mt-3.5 text-base font-semibold text-fg [word-break:keep-all]">
          {bt("바로 그리기", "Start drawing")}
        </strong>
        <span className="mt-2 inline-flex w-fit items-center rounded-full border border-line bg-raised/75 px-2.5 py-1 text-xs font-medium text-fg-2 [word-break:keep-all]">
          {bt("세로 웹툰 · 바로 열기", "Vertical webtoon · Instant")}
        </span>
        <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-medium text-accent [word-break:keep-all]">
          {quickDraw.state === "starting" ? bt("새 웹툰 여는 중…", "Opening a new webtoon…") : bt("새 웹툰 열기", "Open a new webtoon")}
          <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
        </span>
      </Link>
      {quickDraw.state === "blocked" ? <StudioQuickStartBlockedNotice id={noticeId} /> : null}
    </div>
  );
}

/**
 * 작품 시작(/create?section=lanes) 전용 5종 레인 선택 섹션.
 */
export function CreateStartLanesSection() {
  const bt = useBilingual("CreateStartPage");
  return (
    <section
      aria-label={bt("다른 방법으로 시작 · 기획, 콘티, 템플릿, 파일", "Other ways to start: plans, boards, templates and files")}
      className="mt-4"
    >
      <StaggerReveal className="ink-cascade mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-5" aria-label={bt("시작 방법 고르기", "Choose how to start")}>
        <StandardLaneCard lane={LANE_SPECS[0]} />
        <StandardLaneCard lane={LANE_SPECS[1]} />
        <QuickDrawLaneCard />
        <StandardLaneCard lane={LANE_SPECS[2]} />
        <StandardLaneCard lane={LANE_SPECS[3]} />
      </StaggerReveal>
    </section>
  );
}
