/**
 * 상황 인지 4방향 방사형 퀵 링 순수 OKLCH SVG 미리보기 컴포넌트.
 *
 * - Calm Atelier 순수 OKLCH 토큰만 사용한다(원시 hex/rgb/hsl · 바이올렛 270~320° 0건).
 */

import type { ReactElement } from "react";

import type { ContextRadialQuickRing, RadialSlotDirection } from "./effortless-ux-types";

export interface StudioRadialQuickRingSvgProps {
  readonly ring: ContextRadialQuickRing;
  readonly selectedSlotId: string;
  readonly onSelectAction: (actionId: string) => void;
}

const SVG_OKLCH = Object.freeze({
  surface: "var(--color-canvas, oklch(0.97 0.008 82))",
  ringOuter: "oklch(0.68 0.018 80 / 0.45)",
  ringInner: "oklch(0.92 0.012 82)",
  hubFill: "oklch(0.46 0.09 156)",
  hubText: "oklch(0.98 0.005 85)",
  spoke: "oklch(0.56 0.016 76 / 0.4)",
  nodeFill: "oklch(0.99 0.004 85)",
  nodeText: "var(--color-fg, oklch(0.24 0.016 74))",
  mutedText: "var(--color-fg-2, oklch(0.46 0.014 74))",
});

export function StudioRadialQuickRingSvg(
  svgProps: StudioRadialQuickRingSvgProps,
): ReactElement {
  const { ring, selectedSlotId, onSelectAction } = svgProps;
  const cx = 210;
  const cy = 128;
  const orbitR = 76;

  const slotCoords: Record<RadialSlotDirection, { readonly x: number; readonly y: number }> = {
    north: { x: cx, y: cy - orbitR },
    east: { x: cx + orbitR + 28, y: cy },
    south: { x: cx, y: cy + orbitR },
    west: { x: cx - orbitR - 28, y: cy },
  };

  return (
    <svg
      role="group"
      data-testid="radial-quick-ring-svg"
      aria-label={`${ring.targetLabelKo} 상황 인지 4방향 방사형 퀵 링: ${ring.actions.map((a) => a.plainLabelKo).join(", ")}`}
      viewBox="0 0 420 256"
      className="h-auto w-full rounded-xl border border-line bg-panel text-fg"
    >
      <rect x={0} y={0} width={420} height={256} rx={12} fill={SVG_OKLCH.surface} />
      <circle
        cx={cx}
        cy={cy}
        r={orbitR + 12}
        fill="none"
        stroke={SVG_OKLCH.ringOuter}
        strokeWidth={1.5}
        strokeDasharray="4 4"
      />
      <circle
        cx={cx}
        cy={cy}
        r={34}
        fill={SVG_OKLCH.ringInner}
        stroke={SVG_OKLCH.ringOuter}
        strokeWidth={1.2}
      />
      <circle cx={cx} cy={cy} r={26} fill={SVG_OKLCH.hubFill} />
      <text x={cx} y={cy - 2} textAnchor="middle" fontSize={10} fontWeight={700} fill={SVG_OKLCH.hubText}>
        {ring.targetLabelKo}
      </text>
      <text x={cx} y={cy + 11} textAnchor="middle" fontSize={8.5} fill={SVG_OKLCH.hubText}>
        {ring.openDurationMs}ms
      </text>

      {ring.actions.map((action) => {
        const pt = slotCoords[action.slot];
        const isSelected = action.id === selectedSlotId;
        return (
          <g
            key={action.id}
            role="button"
            tabIndex={0}
            aria-label={`${action.plainLabelKo} (${action.shortcut})`}
            onClick={() => onSelectAction(action.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectAction(action.id);
              }
            }}
            style={{ cursor: "pointer" }}
          >
            <line
              x1={cx}
              y1={cy}
              x2={pt.x}
              y2={pt.y}
              stroke={isSelected ? action.accentOklch : SVG_OKLCH.spoke}
              strokeWidth={isSelected ? 2.2 : 1.2}
            />
            <rect
              x={pt.x - 56}
              y={pt.y - 18}
              width={112}
              height={36}
              rx={10}
              fill={SVG_OKLCH.nodeFill}
              stroke={action.accentOklch}
              strokeWidth={isSelected ? 2.4 : 1.4}
            />
            <text
              x={pt.x}
              y={pt.y - 1}
              textAnchor="middle"
              fontSize={10.5}
              fontWeight={700}
              fill={SVG_OKLCH.nodeText}
            >
              {action.plainLabelKo}
            </text>
            <text x={pt.x} y={pt.y + 12} textAnchor="middle" fontSize={8.5} fill={SVG_OKLCH.mutedText}>
              단축키 {action.shortcut}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
