import { playSfx, resumeAudio, triggerParticleBurst } from "@toonstudio/core/fx";

import { cn } from "@/shared/lib/utils";

/**
 * ShimmerTitle — 공용 강조 타이틀.
 *
 * 그라디언트 텍스트 클립 대신 고대비 솔리드 액센트 잉크로 가독성을 유지하고,
 * 탭·키보드 활성화 시 해당 지점에 파티클(triggerParticleBurst)과 'pop' 효과음(playSfx)으로
 * 절제된 촉각 피드백을 제공합니다.
 *
 * - `as="h1" | "h2" | "h3"` 헤딩에는 `role="button"`을 덮어씌우지 않고 내부 `<button>`으로
 *   상호작용을 위임해 문서 아웃라인·헤딩 시맨틱을 보존합니다.
 * - `prefers-reduced-motion: reduce` 환경에서는 파티클·효과음·스케일 모션을 모두 건너뜁니다.
 * - 기본 태그는 `<span>`(히어로 `<h1>` 안의 accent 구간을 감싸기 좋게). `as` 로 교체 가능.
 *
 * 사용 예:
 *   <h1>… <ShimmerTitle>한 권의 색인</ShimmerTitle> 으로.</h1>
 */
export interface ShimmerTitleProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
  /** 렌더할 태그(기본 "span"). 예: "span" | "h1" | "strong". */
  as?: "span" | "h1" | "h2" | "h3" | "strong" | "div";
  /** 탭 파티클 개수(기본 18). */
  particleCount?: number;
  /** 탭 파티클 퍼짐(기본 1.0). */
  particleSpread?: number;
}

const INTERACTIVE_CLASS =
  "inline-block cursor-pointer select-none text-accent decoration-accent/40 underline-offset-4 "
  + "transition-[color,transform] duration-150 hover:text-fg hover:underline active:scale-[0.98] "
  + "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent "
  + "motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ShimmerTitle({
  children,
  as: Tag = "span",
  particleCount = 18,
  particleSpread = 1,
  className,
  onPointerDown,
  onKeyDown,
  ...rest
}: ShimmerTitleProps) {
  const fire = (x: number, y: number) => {
    if (prefersReducedMotion()) return;
    void resumeAudio(); // 첫 제스처에서 AudioContext 언락.
    playSfx("pop");
    triggerParticleBurst(x, y, { count: particleCount, spread: particleSpread });
  };

  // 주 포인터(좌클릭·펜)만 발화해 우클릭·터치 스크롤 오작동을 막는다.
  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button === 0 && event.pointerType !== "touch") {
      fire(event.clientX, event.clientY);
    }
    onPointerDown?.(event);
  };

  // 키보드 활성화(Enter/Space) — 자기 자신에 대한 단발 입력만 발화.
  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (
      event.target === event.currentTarget
      && !event.repeat
      && (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      fire(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
    onKeyDown?.(event);
  };

  // 헤딩 태그(h1/h2/h3)는 헤딩 시맨틱을 유지하고 내부 button 으로 상호작용을 분리한다.
  if (Tag === "h1" || Tag === "h2" || Tag === "h3") {
    return (
      <Tag className={className} {...rest}>
        <button
          type="button"
          // [data-no-sfx] — 전역 위임 클릭 'tick' 을 억제하고 여기서 'pop' 만 울린다(중복 방지).
          data-no-sfx
          className={cn(
            "m-0 border-0 bg-transparent p-0 font-[inherit] text-left leading-[inherit] tracking-[inherit]",
            INTERACTIVE_CLASS,
          )}
          onPointerDown={handlePointerDown}
          onKeyDown={handleKeyDown}
        >
          {children}
        </button>
      </Tag>
    );
  }

  return (
    <Tag
      // [data-no-sfx] — 전역 위임 클릭 'tick' 을 억제하고 여기서 'pop' 만 울린다(중복 방지).
      data-no-sfx
      role="button"
      tabIndex={0}
      className={cn(INTERACTIVE_CLASS, className)}
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export default ShimmerTitle;
