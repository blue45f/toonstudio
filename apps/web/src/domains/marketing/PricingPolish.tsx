import { useEffect, useState, type ReactNode } from "react";

import { useReducedMotion } from "motion/react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cx } from "@/shared/lib/cx";
import Link from "@/shared/navigation/router-link";

/**
 * 요금제 페이지 표현 컴포넌트 — 등급 카드, 숫자 카운트업, 시작 단추.
 *
 * 카드는 기울이거나 빛나지 않는다(목적 없는 움직임·색 그림자 금지). 숫자 카운트업만
 * `useReducedMotion()`으로 분기해 모션 감소 환경에서는 즉시 최종 값을 보인다.
 */

export interface TiltCardProps {
  children: ReactNode;
  className?: string;
  /** 추천 플랜 표시. 테두리는 카드 클래스가 맡고, 여기서는 데이터 속성만 남긴다(색 그림자 없음). */
  glow?: boolean;
  /** 스크린리더용 카드 라벨. */
  label?: string;
}

/** 등급 카드 — 상단 안료 헤어라인을 갖춘 평평한 면 하나. 이름은 기존 사용처와의 호환을 위해 유지한다. */
export function TiltCard({ children, className, glow = false, label }: TiltCardProps) {
  return (
    <article
      aria-label={label}
      data-tilt="static"
      data-emphasis={glow ? "true" : undefined}
      className={cx("relative overflow-visible", className)}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      >
        <span
          className={cx(
            "absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[var(--spectrum-pigment-draw)] via-[var(--spectrum-pigment-character)] to-[var(--spectrum-pigment-3d)]",
            glow ? "opacity-95" : "opacity-55",
          )}
        />
      </span>
      {children}
    </article>
  );
}

function easeOutCubic(progress: number): number {
  return 1 - Math.pow(1 - progress, 3);
}

function nextFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === "function") {
    const id = requestAnimationFrame(() => callback());
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(callback, 16);
  return () => clearTimeout(id);
}

export interface CountUpProps {
  /** 목표 숫자. */
  value: number;
  /** 표시 포맷 — 기본값은 ko-KR 자릿수 구분. */
  format?: (n: number) => string;
  /** 애니메이션 길이(ms). 기본 1000. */
  duration?: number;
  className?: string;
}

/**
 * 마운트 시 0부터 목표 숫자까지 카운트업한다.
 * reduced-motion이면 즉시 최종 값을 표시한다.
 *
 * 화면 진입(IntersectionObserver)을 기다리지 않는다. 이 숫자는 장식용
 * 카운터가 아니라 등급 한도 데이터라서, 스크롤하지 않은 읽기(자동화 검사·
 * 인쇄·빠른 확인)에서도 0으로 보이면 안 된다.
 */
export function CountUp({ value, format, duration = 1000, className }: CountUpProps) {
  const reduceMotion = useReducedMotion();
  const [display, setDisplay] = useState(0);
  const render = format ?? ((n: number) => new Intl.NumberFormat("ko-KR").format(Math.round(n)));

  useEffect(() => {
    if (reduceMotion) {
      setDisplay(value);
      return;
    }
    let cancelled = false;
    let cancelFrame: (() => void) | null = null;
    const startAt = performance.now();
    const tick = () => {
      if (cancelled) return;
      const progress = Math.min(1, (performance.now() - startAt) / duration);
      setDisplay(value * easeOutCubic(progress));
      if (progress < 1) {
        cancelFrame = nextFrame(tick);
      }
    };
    cancelFrame = nextFrame(tick);
    return () => {
      cancelled = true;
      cancelFrame?.();
    };
  }, [value, duration, reduceMotion]);

  return (
    <span className={className}>
      {render(display)}
    </span>
  );
}

export interface PulseCtaProps {
  href: string;
  children: ReactNode;
  className?: string;
}

/**
 * 등급 카드의 시작 단추 — 사이트 공통 채움 주 행동과 같은 모양. 반복하는 펄스 링이나
 * 호버 떠오름은 두지 않는다(입력 없이 반복하는 움직임 금지).
 */
export function PulseCta({ href, children, className }: PulseCtaProps) {
  return (
    <Link href={href} className={buttonClass({ size: "lg", className: cx("min-h-12 gap-2", className) })}>
      {children}
    </Link>
  );
}
