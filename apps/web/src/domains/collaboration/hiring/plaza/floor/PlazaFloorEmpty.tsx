/**
 * 빈 광장 아틀리에 안내 카드와 [예시로 둘러보기](나 위쪽 가운데), 예시 모드의 "예시" 표지(무대 아래 띠).
 * 가짜 사람·숫자 없이 빈 무대가 할 일(걸어서 둘러보기 · 내 상태 올리기 · 모집 올리기)을 간결하게 건넨다.
 */

import { Compass, FilePlus2, UserCheck } from "lucide-react";

import { usePlazaCopy } from "../plaza-copy";

export interface PlazaFloorEmptyProps {
  /** 무대 안 화면 좌표(나 위쪽 가운데). */
  readonly x: number;
  readonly y: number;
  readonly onExampleOn: () => void;
}

export function PlazaFloorEmpty({ x, y, onExampleOn }: PlazaFloorEmptyProps) {
  const { pc } = usePlazaCopy();
  return (
    <div
      data-plaza-floor-empty="true"
      className="pointer-events-none absolute left-0 top-0 z-[5] flex w-[min(320px,calc(100%-24px))] flex-col items-center gap-2.5 rounded-2xl border border-line-strong bg-raised p-3.5 text-center shadow-[var(--elevation-2)]"
      style={{ transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)` }}
    >
      <span
        aria-hidden="true"
        data-testid="plaza-floor-empty-banner"
        className="block h-16 w-full rounded-xl border border-line bg-card bg-cover bg-center [forced-colors:hidden]"
        style={{ backgroundImage: "url('/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp')" }}
      />
      <div className="flex flex-col gap-1">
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
