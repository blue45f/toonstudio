import { useId, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const VIEW_WIDTH = 320;
const VIEW_HEIGHT = 64;
/** 상자를 넘치지 않는 가장 굵은 획. 더 굵은 값은 캔버스 위 동그라미가 보여 준다. */
const MAX_STROKE = 48;
const STROKE_PATH = "M 34 40 C 88 8, 130 10, 164 32 S 244 56, 286 24";

/**
 * 지금 색·굵기·불투명도로 그은 획. 격자 바탕이 비침을 보여 주므로 불투명도를 글로 설명하지 않는다.
 * 지우개는 칠해진 면을 같은 굵기로 걷어 낸 모습으로 그린다.
 */
export function StudioStrokeSwatchPreview({ color, width, opacity, viewScale = 1, erase = false, className }: {
  readonly color: string;
  /** 문서 px. */
  readonly width: number;
  /** 0~1 */
  readonly opacity: number;
  /** 화면에 보이는 원고 배율. */
  readonly viewScale?: number;
  readonly erase?: boolean;
  readonly className?: string;
}): ReactElement {
  const bt = useBilingual("studio.strokePreview");
  const maskId = useId();
  const strokeWidth = Math.min(MAX_STROKE, Math.max(1, width * viewScale));
  const percent = Math.round(opacity * 100);
  const stroke = { d: STROKE_PATH, fill: "none", strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", strokeOpacity: opacity } as const;
  return (
    <div
      data-studio-stroke-preview={erase ? "erase" : "paint"}
      className={cn("overflow-hidden rounded-xl border border-line [forced-color-adjust:none]", className)}
      style={{
        backgroundColor: "var(--color-on-scrim)",
        backgroundImage: "conic-gradient(color-mix(in oklch, var(--color-on-scrim) 84%, var(--color-scrim)) 25%, transparent 0 50%, color-mix(in oklch, var(--color-on-scrim) 84%, var(--color-scrim)) 0 75%, transparent 0)",
        backgroundSize: "16px 16px",
      }}
    >
      <svg
        role="img"
        aria-label={erase
          ? bt(`지운 자국 · ${width}px · ${percent}%`, `Erased mark · ${width}px · ${percent}%`)
          : bt(`획 미리보기 · ${width}px · ${percent}%`, `Stroke preview · ${width}px · ${percent}%`)}
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        width="100%"
        height={VIEW_HEIGHT}
        preserveAspectRatio="xMidYMid meet"
        className="block"
      >
        {erase ? (
          <>
            <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={VIEW_WIDTH} height={VIEW_HEIGHT}>
              <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} rx={8} fill="var(--color-on-scrim)" />
              <path {...stroke} stroke="var(--color-scrim)" />
            </mask>
            <rect x={8} y={8} width={VIEW_WIDTH - 16} height={VIEW_HEIGHT - 16} rx={8} fill={color} mask={`url(#${maskId})`} />
          </>
        ) : <path {...stroke} stroke={color} />}
      </svg>
    </div>
  );
}
