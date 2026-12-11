import { ArrowRight } from "lucide-react";

import { buttonClass } from "./ui/button-utils";
import { Carousel } from "./ui/carousel";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export { Container } from "./container";

export function Section({
  eyebrow,
  title,
  desc,
  action,
  children,
  className,
  tick = false,
  live = false,
}: {
  /** 선택 머리말 — 분류·상태처럼 제목에 없는 사실일 때만 넘긴다. 제목과 같은 말이면 넘기지 않는다. */
  eyebrow?: string;
  title: React.ReactNode;
  desc?: React.ReactNode;
  action?: { label: string; href: string };
  children: React.ReactNode;
  className?: string;
  /** 머리말 앞 짧은 세로 틱(정지한 표식, 움직이지 않는다). */
  tick?: boolean;
  /**
   * 실시간 신호 점(fx.css `pulse-dot`). 실제로 실시간 갱신되는 데이터를 보여 줄 때만 켠다 —
   * 정적 목록이나 장식 목적으로 켜지 않는다.
   */
  live?: boolean;
}) {
  return (
    <section data-content-section="" className={cn(className)}>
      <header data-section-heading="" className="mb-4 flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div className="min-w-0">
          {eyebrow && (
            <p className="eyebrow mb-1.5 flex items-center gap-2 text-fg-2">
              {/* 실시간 라이브 점은 틱보다 우선(둘 다 켜져도 라이브 신호가 의미상 강함). */}
              {live ? (
                <span aria-hidden className="pulse-dot shrink-0" />
              ) : (
                tick && (
                  <span
                    aria-hidden
                    className="h-2.5 w-0.5 shrink-0 rounded-full bg-fg-3"
                  />
                )
              )}
              {eyebrow}
            </p>
          )}
          <h2 data-section-title="" className="text-pretty text-xl font-bold tracking-tight text-fg sm:text-2xl">
            {title}
          </h2>
          {desc && <p data-section-description="" className="mt-1.5 text-sm leading-relaxed text-fg-2">{desc}</p>}
        </div>
        {action && (
          <Link
            href={action.href}
            data-section-action=""
            className={buttonClass({ size: "sm", variant: "quiet", className: "group gap-1" })}
            // 링크 접근명과 본문 텍스트(.sr-only 포함) 양쪽에 섹션 제목을 포함해 스크린리더와 검색 크롤러 모두 목적지를 알 수 있게 한다.
            aria-label={typeof title === "string" ? `${title} ${action.label}` : `${action.label} 바로가기`}
          >
            {typeof title === "string" ? <span className="sr-only">{title} </span> : null}
            {action.label}
            <ArrowRight size={14} aria-hidden="true" className="transition-transform duration-150 group-hover:translate-x-0.5" />
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

// 가로 스크롤 레일 — embla 캐러셀(공유 <Carousel>) 위의 얇은 어댑터.
// 기존 호출부(홈 레일 전반: 이어보기·최근 본·추천·신작·에디터 픽·평점·무료·비슷한 작품)는 그대로
// 두면서 스냅·관성 드래그·다음 카드 peek·데스크톱 화살표·닷·키보드·aria 를 한 번에 얻는다.
export function Rail({
  children,
  className,
  itemClassName = "w-[150px] sm:w-[172px]",
  ariaLabel,
}: {
  children: React.ReactNode[];
  className?: string;
  itemClassName?: string;
  ariaLabel?: string;
}) {
  return (
    <Carousel className={className} itemClassName={itemClassName} ariaLabel={ariaLabel}>
      {children}
    </Carousel>
  );
}
