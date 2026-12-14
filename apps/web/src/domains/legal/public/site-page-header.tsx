import type { LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  sitePageHeaderArtSource,
  sitePageHeaderWorkflowFor,
  type SitePageHeaderArtPlacement,
} from "./site-page-header-art";

import { cn } from "@/shared/lib/utils";
import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";

/**
 * 공개 페이지 공통 헤더 — "제목 · 한 줄 설명 · 주요 행동" 문법을 한곳에서 고정한다.
 *
 * 탐색·커뮤니티·마켓·계정·도움말처럼 서로 다른 도메인의 페이지가 같은 위계와 간격으로
 * 시작하도록 만든 표현 전용 컴포넌트다. 허브 제목의 크기·굵기·글꼴은 이 컴포넌트의
 * `TITLE_SIZE`가 유일한 출처다(전역 CSS가 DOM 모양으로 h1 크기를 덮지 않는다).
 * 도메인 사이에서는 `domains/legal/public` 경계로만 가져다 쓰며, 여러 앱 영역이 쓰게 되면
 * `shared/components/layout`으로 승격할 후보다.
 *
 * - 기본 크기: 허브·작업 화면의 간결한 제목(`--site-task-heading-size`, 24~32px).
 * - `size="hero"`: 소개 화면(기능 소개·요금·도움말처럼)만 명시적으로 고르는 큰 제목.
 * - 기본 면은 `plain`(배경 없이 아래 구분선과 여백). 카드 머리 `surface="panel"`은 소개
 *   화면이 꼭 필요할 때만 명시한다.
 * - `aside`: lg 이상에서 오른쪽에 두는 보조 요소(모바일에서는 본문 아래로 내려간다).
 * - `art`: aside가 없을 때 그 자리에 두는 장식 아트(일러스트 풀 키). 경로별 배정은
 *   `site-page-header-art`의 배정 맵이 정본이고, 페이지가 직접 키를 골라도 된다.
 * - `artPlacement="banner"`: 아트를 측면 장식이 아니라 헤더 배경으로 깔고 남색 스크림
 *   위에 제목을 얹는 배너형(시안 공통 방향). 배정 기반 opt-in이라 발견 계열처럼
 *   배너가 확정된 페이지만 켜고, 나머지 사용처의 렌더는 바뀌지 않는다. `aside`가
 *   있으면 배너보다 aside가 우선한다(기존 계약 유지).
 */
export interface SitePageHeaderProps {
  /**
   * 선택 머리말. 분류·상태처럼 제목에 없는 사실을 줄 때만 넘긴다 — 제목이나 빵부스러기와
   * 같은 말이면 넘기지 않는다(위치는 빵부스러기가 알려 준다).
   */
  readonly eyebrow?: ReactNode;
  /** 머리말 앞 아이콘(머리말이 있을 때만 그린다). */
  readonly icon?: LucideIcon;
  /** 페이지 제목(h1). */
  readonly title: ReactNode;
  /** 제목 아래 한두 줄 설명. */
  readonly description?: ReactNode;
  /** 주요 행동 1개와 선택적 보조 행동. */
  readonly actions?: ReactNode;
  /** 설명 아래에 두는 입력·상태 요소(검색 폼, 필터 요약 등). */
  readonly children?: ReactNode;
  /** 오른쪽 보조 영역. */
  readonly aside?: ReactNode;
  /**
   * 헤더 아트(일러스트 풀 키) — `aside`가 없을 때만 오른쪽 자리에 장식 이미지로 둔다.
   * 페이지 고유 보조 영역이 있는 화면은 `aside`가 항상 우선한다.
   */
  readonly art?: string;
  /**
   * 아트 배치 방식. `banner`면 아트를 헤더 배경으로 깔고 스크림 위에 밝은 텍스트를
   * 얹는다. 배정은 `site-page-header-art`의 배너 경로 집합이 정본이며, 기본값
   * `aside`(측면 장식)는 기존 사용처의 렌더를 바꾸지 않는다.
   */
  readonly artPlacement?: SitePageHeaderArtPlacement;
  /**
   * 배너 아트의 실제 소스 — 일러스트 풀 밖의 아트(워크플로 아트 등)를 배너로 쓰는
   * 페이지가 지정한다. 지정하면 풀 경로(`sitePageHeaderArtSource`) 대신 이 소스를 쓰고,
   * `art` 키는 데이터 속성 라벨로만 남는다. 측면 장식 배치에서는 쓰지 않는다.
   */
  readonly artSrc?: string;
  /** `artSrc`의 반응형 소스 집합. */
  readonly artSrcSet?: string;
  /**
   * 배너 위에 얹는 아트 캡션(예: 브랜드 아트와 실제 화면의 구분 표기). 배너 배치에서만
   * 우상단 칩으로 렌더한다.
   */
  readonly artCaption?: ReactNode;
  /** 보조 영역 래퍼 클래스(예: 모바일에서 숨기기 `hidden sm:block`). */
  readonly asideClassName?: string;
  /** 보조 영역 폭 — `wide`는 대표 작품 카드처럼 큰 아트를 둘 때(lg 이상 최대 32rem). */
  readonly asideSize?: "default" | "wide";
  readonly titleId?: string;
  readonly className?: string;
  readonly surface?: "panel" | "plain";
  readonly size?: "default" | "hero";
}

const ASIDE_COLUMNS = {
  default: "lg:grid-cols-[minmax(0,1fr)_minmax(17rem,24rem)]",
  wide: "lg:grid-cols-[minmax(0,1fr)_minmax(20rem,32rem)]",
} as const;

const TITLE_SIZE = {
  default: "text-[length:var(--site-task-heading-size)] leading-[1.2] tracking-[-0.025em]",
  hero: "text-[clamp(2rem,6vw,3.25rem)] leading-[1.1] tracking-[-0.045em]",
} as const;

/**
 * 헤더 아트 그림 — D-1 마스트헤드와 같은 문법이다: 일러스트 풀 이미지, 장식 전용
 * (alt 빈 문자열·aria-hidden), 초점 위치 50% 30%. 작품이나 실제 화면으로 읽히지 않게
 * 테두리와 패널 톤 안에 가둔다.
 */
function SitePageHeaderArtwork({ artKey, compact }: { readonly artKey: string; readonly compact: boolean }) {
  const [failed, setFailed] = useState(false);
  const workflow = sitePageHeaderWorkflowFor(artKey);
  if (workflow) return <WorkflowIllustration kind={workflow} decorative
    className={compact ? "!h-24 !w-24 sm:!h-32 sm:!w-40" : "!h-40 !w-full sm:!h-52"} />;
  if (failed) return null;
  return (
    <img
      data-site-page-header-art={artKey}
      src={sitePageHeaderArtSource(artKey)}
      alt=""
      aria-hidden="true"
      width={640}
      height={480}
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={compact
        ? "h-16 w-20 rounded-lg border border-line object-cover sm:h-20 sm:w-28 lg:h-24 lg:w-36"
        : "h-44 w-full rounded-lg border border-line object-cover sm:h-52 lg:h-full lg:min-h-60"}
      style={{ objectPosition: "50% 30%" }}
    />
  );
}

/**
 * 배너 배경 아트 — 측면 장식과 같은 풀·같은 초점(50% 30%)을 쓰되 헤더 전면을 덮는다.
 * 아래에 스크림 면(`bg-scrim`)이 항상 깔려 있어, 로드가 늦거나 실패해도 스크림 위
 * 제목의 대비가 무너지지 않는다(실패 시 이미지만 걷어 낸다). 색은 표현 토큰만 쓴다.
 */
function SitePageHeaderBannerArtwork({ artKey, artSrc, artSrcSet }: {
  readonly artKey: string;
  readonly artSrc?: string;
  readonly artSrcSet?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div aria-hidden="true" className="absolute inset-0">
      <div className="absolute inset-0 bg-scrim" />
      {failed ? null : (
        <img
          data-site-page-header-art={artKey}
          src={artSrc ?? sitePageHeaderArtSource(artKey)}
          srcSet={artSrcSet}
          alt=""
          width={1280}
          height={640}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
          style={{ objectPosition: "50% 30%" }}
        />
      )}
      {/* 스크림: 표현 토큰 --art-scrim(왼쪽·아래가 가장 진함) — 제목·설명의 대비를 확보한다. */}
      <div className="absolute inset-0 [background:var(--art-scrim)]" />
    </div>
  );
}

/** 작업형 배너는 내용 높이를 따르고, 명시적인 hero만 큰 아트 높이를 확보한다. */
const BANNER_MIN_HEIGHT = {
  default: "min-h-0",
  hero: "min-h-72 sm:min-h-80",
} as const;

export function SitePageHeader({
  eyebrow,
  icon: Icon,
  title,
  description,
  actions,
  children,
  aside,
  art,
  artPlacement = "aside",
  artSrc,
  artSrcSet,
  artCaption,
  asideClassName,
  asideSize = "default",
  titleId,
  className,
  surface = "plain",
  size = "default",
}: SitePageHeaderProps) {
  const panel = surface === "panel";
  const compact = size === "default";
  const workflowArt = sitePageHeaderWorkflowFor(art);
  const decorativeAside = aside == null && art != null;
  const asideNode = aside ?? (art ? <SitePageHeaderArtwork artKey={art} compact={compact} /> : null);

  const hasEyebrow = eyebrow != null && eyebrow !== "";
  // 전경(머리말·제목·설명·자식·행동)은 배너 여부에 따라 글자색만 갈린다.
  // 배너에서는 테마 토큰 대신 스크림 위 고정 명암(밝은 글자)을 쓴다 — 작품 상세 히어로와 같은 문법이다.
  // 머리말은 강조색을 쓰지 않는다(강조색은 화면의 주 행동 몫).
  const foreground = (onArt: boolean) => (
    <>
      {hasEyebrow ? (
        <p className={cn("eyebrow flex items-center gap-1.5", onArt ? "text-on-scrim/90" : "text-fg-2")}>
          {Icon ? <Icon size={14} aria-hidden="true" /> : null}
          {eyebrow}
        </p>
      ) : null}
      <h1
        id={titleId}
        className={cn(
          "text-balance break-keep font-semibold",
          hasEyebrow && (compact ? "mt-1.5" : "mt-2.5"),
          onArt ? "max-w-3xl text-on-scrim" : "text-fg",
          TITLE_SIZE[size],
        )}
      >
        {title}
      </h1>
      {description != null ? (
        <p
          className={cn(
            "max-w-2xl text-balance break-keep text-sm leading-relaxed sm:text-base",
            compact ? "mt-2" : "mt-3",
            onArt ? "text-on-scrim/80" : "text-fg-2",
          )}
        >
          {description}
        </p>
      ) : null}
      {children != null ? <div className={compact ? "mt-4" : "mt-5"}>{children}</div> : null}
      {actions != null ? (
        <div className={cn("flex flex-wrap items-center gap-2", compact ? "mt-3" : "mt-5")}>{actions}</div>
      ) : null}
    </>
  );

  // 배너는 아트가 실제로 그려지는 자리(aside 없음)에서만 켜진다 — aside 우선 계약을
  // 그대로 두어, 보조 영역이 있는 화면(예: 탐색 스포트라이트)은 렌더가 바뀌지 않는다.
  if (artPlacement === "banner" && aside == null && ((art != null && !workflowArt) || artSrc != null)) {
    return (
      <header
        data-site-page-header={surface}
        data-site-page-header-variant="banner"
        data-site-page-header-size={size}
        className={cn(
          "relative isolate overflow-hidden rounded-lg border border-line",
          className,
        )}
      >
        <SitePageHeaderBannerArtwork artKey={art ?? "editorial"} artSrc={artSrc} artSrcSet={artSrcSet} />
        {artCaption != null ? (
          <p className={compact
            ? "relative z-10 m-0 px-4 pt-3 text-xs text-on-scrim/80"
            : "absolute right-4 top-4 z-10 m-0 rounded-md bg-scrim/80 px-2.5 py-1 text-xs font-semibold text-on-scrim/90"}>
            {artCaption}
          </p>
        ) : null}
        <div
          className={cn(
            "relative flex flex-col justify-end",
            compact ? "p-4 sm:p-5" : "p-5 sm:p-7 lg:p-8",
            BANNER_MIN_HEIGHT[size],
          )}
        >
          <div className="min-w-0">{foreground(true)}</div>
        </div>
      </header>
    );
  }

  return (
    <header
      data-site-page-header={surface}
      data-site-page-header-size={size}
      className={cn(
        "relative isolate",
        panel
          ? compact
            ? "rounded-lg border border-line bg-panel p-4 sm:p-5"
            : "overflow-hidden rounded-lg border border-line bg-panel p-5 sm:p-7 lg:p-8"
          : compact ? "border-b border-line pb-4 sm:pb-5" : "border-b border-line pb-6 sm:pb-8",
        className,
      )}
    >
      <div
        className={cn(
          "grid",
          compact ? "gap-4" : "gap-6",
          asideNode != null && cn(
            compact && decorativeAside
              ? workflowArt
                ? "grid-cols-[minmax(0,1fr)_6rem] sm:grid-cols-[minmax(0,1fr)_10rem] items-center"
                : "grid-cols-[minmax(0,1fr)_5rem] sm:grid-cols-[minmax(0,1fr)_7rem] lg:grid-cols-[minmax(0,1fr)_9rem] items-center"
              : cn(ASIDE_COLUMNS[asideSize], "lg:items-center"),
          ),
        )}
      >
        <div className="min-w-0">{foreground(false)}</div>
        {asideNode != null ? <div className={cn("min-w-0", asideClassName)}>{asideNode}</div> : null}
      </div>
    </header>
  );
}
