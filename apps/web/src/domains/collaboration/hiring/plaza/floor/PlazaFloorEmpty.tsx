/**
 * 빈 광장 아틀리에 안내 카드와 [예시로 둘러보기](나 위쪽 가운데), 예시 모드의 "예시" 표지(무대 아래 띠).
 * 가짜 사람·숫자 없이 빈 무대가 할 일(걸어서 둘러보기 · 내 상태 올리기 · 모집 올리기)을 간결하게 건넨다.
 */

import { Compass, FilePlus2, UserCheck } from "lucide-react";
import { useLayoutEffect, useState } from "react";

import { usePlazaCopy } from "../plaza-copy";

const FALLBACK_CARD_H = 204;
const COMPACT_STAGE_H_THRESHOLD = 440;
const DESKTOP_MIN_TOP_PX = 10;

export interface PlazaFloorEmptyProps {
  /** 무대 안 화면 좌표(나 위쪽 가운데). */
  readonly x: number;
  readonly y: number;
  readonly portrait?: boolean;
  readonly stageH?: number;
  readonly onExampleOn: () => void;
}

export function PlazaFloorEmpty({ x, y, portrait, stageH, onExampleOn }: PlazaFloorEmptyProps) {
  const { pc } = usePlazaCopy();
  const compact = Boolean(portrait || (stageH !== undefined && stageH < COMPACT_STAGE_H_THRESHOLD));
  const [cardEl, setCardEl] = useState<HTMLDivElement | null>(null);
  const [cardH, setCardH] = useState<number>(FALLBACK_CARD_H);

  useLayoutEffect(() => {
    if (compact || !cardEl) {
      setCardH(FALLBACK_CARD_H);
      return undefined;
    }
    const measure = () => {
      const h = cardEl.offsetHeight ?? 0;
      setCardH(h > 0 ? h : FALLBACK_CARD_H);
    };
    measure();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(cardEl);
    return () => observer.disconnect();
  }, [compact, cardEl]);

  if (compact) {
    const horizontalInset = portrait ? "inset-x-2" : "left-2 right-16";
    return (
      <div
        data-plaza-floor-empty="true"
        data-plaza-floor-empty-layout="compact"
        className={`pointer-events-none absolute ${horizontalInset} bottom-2 z-[5] flex items-center gap-2.5 rounded-xl border border-line-strong bg-raised p-2.5 shadow-[var(--elevation-2)]`}
      >
        <span
          aria-hidden="true"
          data-testid="plaza-floor-empty-banner"
          className="block size-11 shrink-0 rounded-lg border border-line bg-card bg-cover bg-center [forced-colors:hidden]"
          style={{ backgroundImage: "url('/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp')" }}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
          <p className="line-clamp-2 text-[13px] font-semibold leading-4 text-fg [word-break:keep-all]">{pc("stage.empty")}</p>
          <p className="truncate text-xs leading-4 text-fg-2 [word-break:keep-all]">{pc("stage.emptyHint")}</p>
        </div>
        <button
          type="button"
          onClick={onExampleOn}
          className="pointer-events-auto inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-accent bg-accent-soft px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-fg hover:bg-card motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {pc("ex.on")}
        </button>
      </div>
    );
  }

  const clampedTop = Math.max(DESKTOP_MIN_TOP_PX, Math.round(y - cardH));

  return (
    <div
      ref={setCardEl}
      data-plaza-floor-empty="true"
      data-plaza-floor-empty-layout="float"
      className="pointer-events-none absolute left-0 top-0 z-[5] flex w-[min(320px,calc(100%-24px))] flex-col items-center gap-2 rounded-2xl border border-line-strong bg-raised p-3 text-center shadow-[var(--elevation-2)]"
      style={{ transform: `translate3d(${Math.round(x)}px, ${clampedTop}px, 0) translateX(-50%)` }}
    >
      <span
        aria-hidden="true"
        data-testid="plaza-floor-empty-banner"
        className="block h-12 w-full rounded-lg border border-line bg-card bg-cover bg-center [forced-colors:hidden]"
        style={{ backgroundImage: "url('/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp')" }}
      />
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-semibold leading-5 text-fg [word-break:keep-all]">{pc("stage.empty")}</p>
        <p className="text-xs leading-4 text-fg-2 [word-break:keep-all]">{pc("stage.emptyHint")}</p>
      </div>
      <div aria-hidden="true" className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-medium text-fg-2">
        <span className="inline-flex items-center gap-1 rounded-md border border-line bg-canvas px-2 py-0.5">
          <Compass size={12} className="shrink-0 text-accent" />
          <span>{pc("stage.stepWalk")}</span>
        </span>
        <span className="inline-flex items-center gap-1 rounded-md border border-line bg-canvas px-2 py-0.5">
          <UserCheck size={12} className="shrink-0 text-good" />
          <span>{pc("stage.stepStatus")}</span>
        </span>
        <span className="inline-flex items-center gap-1 rounded-md border border-line bg-canvas px-2 py-0.5">
          <FilePlus2 size={12} className="shrink-0 text-cool" />
          <span>{pc("stage.stepPost")}</span>
        </span>
      </div>
      <button
        type="button"
        onClick={onExampleOn}
        className="pointer-events-auto inline-flex min-h-11 items-center justify-center rounded-lg border border-accent bg-accent-soft px-3.5 text-[13px] font-semibold text-fg transition-colors duration-150 hover:border-fg hover:bg-card motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {pc("ex.on")}
      </button>
    </div>
  );
}

export function PlazaFloorExampleMarker() {
  const { pc } = usePlazaCopy();
  return (
    <span
      data-plaza-example-marker="true"
      className="shrink-0 rounded-md border border-dashed border-fg-3 bg-canvas px-1.5 py-0.5 text-xs leading-4 text-fg-2"
    >
      {pc("ex.marker")}
    </span>
  );
}
