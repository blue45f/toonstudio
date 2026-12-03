/**
 * 빈 광장 문장과 [예시로 둘러보기](나 위쪽 가운데), 예시 모드의 "예시" 표지(무대 왼쪽 위, 점선 테두리 글자).
 * 가짜 사람·숫자 없이 빈 무대가 할 일을 건넨다.
 */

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
      className="pointer-events-none absolute left-0 top-0 z-[5] flex w-[min(280px,calc(100%-16px))] flex-col items-center gap-2 text-center"
      style={{ transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)` }}
    >
      <p className="rounded-lg bg-canvas px-2 py-1 text-[13px] leading-5 text-fg-2 [word-break:keep-all]">{pc("stage.empty")}</p>
      <button
        type="button"
        onClick={onExampleOn}
        className="pointer-events-auto inline-flex min-h-11 items-center justify-center rounded-lg border border-line-strong bg-canvas px-3 text-[13px] font-medium text-fg hover:border-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
      className="pointer-events-none absolute left-2 top-2 z-[5] rounded-md border border-dashed border-fg-3 bg-canvas px-1.5 py-0.5 text-[12px] leading-4 text-fg-2"
    >
      {pc("ex.marker")}
    </span>
  );
}
