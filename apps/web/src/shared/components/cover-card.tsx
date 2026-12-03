import type { CSSProperties, ReactNode, Ref } from "react";

import type { Title } from "@/shared/lib/types";

import { cx } from "@/shared/lib/cx";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { coverGridPriority } from "./cover-image-sizing";
import { TitlePoster } from "./title-poster";

import "./spectacle.css";

export interface CoverCardProps {
  /** 표지 데이터 — 타이포 폴백·그라디언트·메타는 TitlePoster 계약을 그대로 승격한다. */
  title: Title;
  size?: "sm" | "md" | "lg" | "hero";
  /** portrait=3:4(기본 단위), wide=16:10(마켓 소재 변형, §6.3). */
  ratio?: "portrait" | "wide";
  /** 첫 페인트 행 표지 — 단독 사용(히어로 등) 전용. 그리드 안에서는 index가 우선한다. */
  priority?: boolean;
  /** 그리드 안에서의 0-base 위치 — 주면 priority를 coverGridPriority로 도출한다(S3-16: 첫 행 판정은 그리드 책임, 호출자는 priority를 임의로 정하지 않는다). */
  index?: number;
  /** 선반·목록 순번(01, 02…)을 Space Grotesk tabular-nums로 표시할지 여부. */
  showIndex?: boolean;
  rank?: number;
  /** 가격·라이선스 등 표지 위 배지 슬롯 (마켓). */
  badge?: ReactNode;
  /** 표지 아래 메타 슬롯 (가격·상태 등 표면 정보). */
  meta?: ReactNode;
  /** 이 카드의 틴트 — 지정하면 --domain-tint를 카드 범위에서만 덮어쓴다 (장르·카테고리). */
  tint?: string;
  /** 상위 <article>·<Link> 안에서 중첩될 때 시맨틱 충돌을 막기 위해 div 래퍼를 허용한다. */
  as?: "article" | "div";
  /** 상위 카드가 별도 제목을 가질 때 표지 오버레이 제목 태그를 div로 낮춘다. */
  titleAs?: "h2" | "h3" | "div";
  /** 표지 이미지 위의 암막·배지·중복 제목 오버레이를 숨기고 표지 원화를 선명하게 노출한다. */
  hideOverlayText?: boolean;
  /** 반응형 표지 크기 힌트. */
  sizes?: string;
  /** 포디움·대표 표지용 통합 3D 원근 틸트 + 방향성 스페큘러 광택 활성화. */
  interactiveTilt?: boolean;
  className?: string;
}

/**
 * 표지 카드 (BLUEPRINT §6.2 (2)·(4), S3-15) — 표지를 콘텐츠의 기본 단위로 승격한 부품.
 * 렌더링 본체는 TitlePoster(즉시 보이는 타이포 폴백 포함)이고, 이 래퍼는
 * elevation·틴트·배지/메타 슬롯과 잉크 프레임·광택 모션만 책임진다.
 */
export function CoverCard({
  title,
  size = "md",
  ratio = "portrait",
  priority,
  index,
  showIndex = false,
  rank,
  badge,
  meta,
  tint,
  as: RootTag = "article",
  titleAs,
  hideOverlayText = false,
  sizes,
  interactiveTilt = false,
  className,
}: CoverCardProps) {
  const tilt = usePointerTilt<HTMLElement>({ maxTilt: 6, disabled: !interactiveTilt });
  const style: CSSProperties | undefined =
    tint || index != null
      ? ({
          ...(tint ? { "--domain-tint": tint } : {}),
          ...(index != null ? { "--ink-i": Math.min(index, 7), "--ink-radius": "12px" } : {}),
        } as CSSProperties)
      : undefined;
  const effectivePriority = index != null ? coverGridPriority(index) : priority;
  const formattedIndex =
    showIndex && index != null ? String(index + 1).padStart(2, "0") : null;

  return (
    <RootTag
      ref={interactiveTilt ? (tilt.ref as Ref<HTMLDivElement>) : undefined}
      {...(interactiveTilt ? tilt.handlers : undefined)}
      className={cx(
        "cover-card ink-frame rounded-xl",
        interactiveTilt && "atelier-tilt-surface fx-press",
        className,
      )}
      data-cover-card="true"
      data-cover-ratio={ratio}
      style={style}
    >
      {interactiveTilt ? <span className="atelier-tilt-sheen" aria-hidden="true" /> : null}
      {badge != null && <span className="cover-card-badge">{badge}</span>}
      {formattedIndex != null && rank == null && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-2 z-10 rounded-md border border-line/70 bg-canvas/75 px-1.5 py-0.5 font-display text-xs font-medium tabular-nums text-fg backdrop-blur-sm [-webkit-backdrop-filter:blur(4px)]"
        >
          {formattedIndex}
        </span>
      )}
      <div className="ink-cover ink-sheen rounded-xl">
        <TitlePoster
          title={title}
          size={size}
          rank={rank}
          priority={effectivePriority}
          titleAs={titleAs}
          hideOverlayText={hideOverlayText}
          sizes={sizes}
          className="cover-card-poster"
        />
      </div>
      {meta != null && <div className="cover-card-meta">{meta}</div>}
    </RootTag>
  );
}
