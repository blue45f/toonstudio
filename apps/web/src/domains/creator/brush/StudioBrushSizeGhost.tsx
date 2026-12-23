import { createPortal } from "react-dom";

import type { ReactElement } from "react";

/** 굵기를 끄는 동안 원고 위에 실제 화면 크기의 붓 자국을 비춘다. 손을 떼면 부르는 쪽이 치운다. */
export function StudioBrushSizeGhost({ centerY, diameter, color, opacity, erase = false }: {
  /** 화면 세로 좌표(px). 시트 위쪽, 원고가 보이는 자리의 가운데다. */
  readonly centerY: number;
  /** 배율을 곱한 화면 px. */
  readonly diameter: number;
  readonly color: string;
  readonly opacity: number;
  readonly erase?: boolean;
}): ReactElement {
  const size = Math.max(1, diameter);
  return createPortal(
    <div
      aria-hidden="true"
      data-studio-brush-size-ghost={erase ? "erase" : "paint"}
      className="pointer-events-none fixed left-1/2 z-[90] -translate-x-1/2 -translate-y-1/2"
      style={{ top: centerY }}
    >
      <span
        className="block rounded-full outline-1 outline-offset-1 outline-fg-3"
        style={{ width: size, height: size, backgroundColor: erase ? "transparent" : color, opacity: erase ? 1 : opacity }}
      />
    </div>,
    document.body,
  );
}
