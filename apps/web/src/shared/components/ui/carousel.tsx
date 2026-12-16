import { useCarousel } from "@/shared/hooks/use-carousel";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/shared/lib/utils";

/**
 * 공유 가로 캐러셀(웹) — embla 헤드리스 로직(@/shared/hooks/use-carousel)을 Tailwind 로 입힌 뷰.
 * 렌더링은 이 컴포넌트가 맡고, 동작은 공용 헤드리스 훅을 재사용합니다.
 *
 * 제공: 스냅 · 관성 드래그(dragFree) · free-scroll · 다음 카드 peek · 데스크톱 화살표 · 닷 인디케이터
 *       · 키보드(←/→/Home/End) · aria(roledescription="carousel"/"slide", 닷 aria-current).
 *
 * peek 은 트랙 좌우 패딩(edgePadding) + 아이템 폭(itemClassName)으로 만든다 — 마지막 카드까지
 * containScroll:"trimSnaps" 로 끝이 깔끔하게 맞는다. 트랙 자체는 음수 마진 없이 패딩만 준다.
 */
export function Carousel({
  children,
  className,
  itemClassName = "w-[150px] sm:w-[172px]",
  ariaLabel,
  /** 좌우 가장자리 패딩 — Container(px-4 sm:px-6 xl:px-8) 내부 이중 거터를 막기 위해 기본은 px-0, 풀블리드 호출처만 opt-in한다. */
  edgePaddingClassName = "px-0",
  gapClassName = "gap-3.5",
}: {
  children: React.ReactNode[];
  className?: string;
  itemClassName?: string;
  ariaLabel?: string;
  edgePaddingClassName?: string;
  gapClassName?: string;
}) {
  const items = children.filter((child) => child !== null && child !== false && child !== undefined);
  const { emblaRef, selectedIndex, snapCount, canPrev, canNext, scrollPrev, scrollNext, scrollTo, hasPagination, onKeyDown } =
    useCarousel({ active: items.length > 1 });
  const edgeFadeMask =
    canPrev && canNext
      ? "linear-gradient(to right, transparent 0, black 24px, black calc(100% - 24px), transparent 100%)"
      : canPrev
        ? "linear-gradient(to right, transparent 0, black 24px, black 100%)"
        : canNext
          ? "linear-gradient(to right, black 0, black calc(100% - 24px), transparent 100%)"
          : undefined;

  return (
    // 화살표/Home/End 키보드 내비는 W3C 캐러셀 패턴(role=group + aria-roledescription=carousel)의
    // 표준 동작이라 컨테이너에 onKeyDown 을 둔다. 포커스 가능한 화살표 버튼·닷이 별도로 있어 키보드
    // 사용자는 그쪽으로도 조작 가능하므로 컨테이너에 tabIndex 는 두지 않는다(비상호작용 tabIndex 회피).
    // 컨테이너 onKeyDown 만 표준 ARIA 캐러셀 패턴이라 비상호작용 요소 핸들러 규칙을 의도적으로 끈다.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- 표준 ARIA 캐러셀 키보드 내비(화살표/Home/End)
    <div
      className={cn("group/carousel relative", className)}
      role="group"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {/* viewport — py-2 -my-2 여유로 Card3D 호버 틸트·그림자 클리핑 방지 + 좌우 24px 페이드 마스크. */}
      <div
        data-carousel-viewport=""
        data-can-prev={canPrev ? "true" : "false"}
        data-can-next={canNext ? "true" : "false"}
        data-edge-fade={canPrev && canNext ? "both" : canPrev ? "prev" : canNext ? "next" : "none"}
        className={cn("overflow-hidden rounded-xl py-2 -my-2", edgePaddingClassName)}
        style={
          edgeFadeMask
            ? { maskImage: edgeFadeMask, WebkitMaskImage: edgeFadeMask }
            : undefined
        }
        ref={emblaRef}
      >
        <div className={cn("flex", gapClassName)}>
          {items.map((child, i) => (
            <div key={i} className={cn("min-w-0 shrink-0", itemClassName)} aria-roledescription="slide">
              {child}
            </div>
          ))}
        </div>
      </div>

      {hasPagination && (
        <>
          {/* 데스크톱 화살표 — 끝에 닿으면 비활성(opacity/pointer-none). 모바일은 드래그가 주 인터랙션이라 숨김. */}
          <button
            type="button"
            aria-label="이전"
            disabled={!canPrev}
            onClick={scrollPrev}
            className="absolute left-1 top-[42%] z-10 hidden size-11 -translate-y-1/2 place-items-center rounded-full border border-line-strong bg-panel/95 text-fg-2 shadow-[0_8px_24px_-12px_oklch(0_0_0/0.5)] backdrop-blur-sm [-webkit-backdrop-filter:blur(4px)] transition-[opacity,background,color] duration-150 hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-0 sm:-left-2 sm:grid"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            aria-label="다음"
            disabled={!canNext}
            onClick={scrollNext}
            className="absolute right-1 top-[42%] z-10 hidden size-11 -translate-y-1/2 place-items-center rounded-full border border-line-strong bg-panel/95 text-fg-2 shadow-[0_8px_24px_-12px_oklch(0_0_0/0.5)] backdrop-blur-sm [-webkit-backdrop-filter:blur(4px)] transition-[opacity,background,color] duration-150 hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-0 sm:-right-2 sm:grid"
          >
            <ChevronRight size={18} />
          </button>

          {/* 닷 인디케이터 — 스냅(페이지)당 한 점. aria-current 로 현재 페이지 표시. */}
          <div className="mt-2 flex items-center justify-center" role="tablist" aria-label="페이지">
            {Array.from({ length: snapCount }).map((_, i) => (
              <button
                key={i}
                type="button"
                role="tab"
                aria-label={`${i + 1}페이지로 이동`}
                aria-current={i === selectedIndex}
                aria-selected={i === selectedIndex}
                onClick={() => scrollTo(i)}
                // 탭 영역은 44px 이상(터치 타겟), 보이는 점은 내부 span 으로 작게 유지.
                className="group/dot grid min-h-11 min-w-11 place-items-center"
              >
                <span
                  aria-hidden
                  className={cn(
                    "block h-1.5 rounded-full transition-[width,background-color] duration-200 motion-reduce:transition-none",
                    i === selectedIndex ? "w-5 bg-accent" : "w-1.5 bg-line group-hover/dot:bg-line-strong"
                  )}
                />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
