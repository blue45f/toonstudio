import { useId, type CSSProperties } from "react";

import { cn } from "@/shared/lib/utils";

import { plateStyle } from "../core/print-plates";
import type { PlateId } from "../core/print-types";
import "../core/ms-core.css";
import "./ms-states.css";

export interface BrokenPanelGlyphProps {
  readonly size?: 48 | 64 | 96;
  readonly plate: PlateId;
  readonly className?: string;
}

const INK = "var(--print-ink)";

/**
 * 끊긴 컷 — 종이 한 칸의 오른쪽 틀이 끊겨 벌어지고, 그 틈을 먹 점선이 잇는다.
 * 오류는 빨간 면이 아니라 모양으로 말한다. 판 색은 칸 안쪽 망점에만 쓴다. 장식이므로 읽히지 않는다.
 */
export function BrokenPanelGlyph({ size = 64, plate, className }: BrokenPanelGlyphProps) {
  const dots = `ms-broken-dots-${useId().replace(/:/gu, "")}`;
  return (
    <svg
      className={cn("ms-broken", className)}
      style={plateStyle(plate) as CSSProperties}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <pattern id={dots} width="4.6" height="4.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <circle cx="2.3" cy="2.3" r="1.25" fill="var(--print-plate)" />
        </pattern>
      </defs>
      {/* 종이 칸(뒤에서 비켜 찍힌 뒷장 한 겹) */}
      <path d="M10 11h44v43H10Z" fill="var(--print-paper-back)" transform="translate(3 3)" />
      <path d="M9 9h45v18l5 5-5 4v18H9Z" fill="var(--print-paper)" />
      {/* 칸 안쪽 망점 — 끊긴 쪽으로 쏠린 빛 */}
      <path d="M14 49V30l20 19Z" fill={`url(#${dots})`} />
      <path d="M33 14h16v12l-9 9Z" fill={`url(#${dots})`} opacity={0.55} />
      {/* 먹 틀: 오른쪽 변이 가운데서 끊겨 바깥으로 젖혀졌다 */}
      <path d="M54 26V9H9v45h45V39" fill="none" stroke={INK} strokeWidth={3.2} strokeLinejoin="miter" strokeLinecap="square" />
      <path d="M54 26l5.5 3.2M54 39l5-2.6" fill="none" stroke={INK} strokeWidth={3.2} strokeLinecap="round" />
      {/* 틈을 잇는 먹 점선 */}
      <path d="M59.5 29.4V36.6" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" strokeDasharray="0.1 3.4" />
      {/* 칸 안 금 한 줄 */}
      <path d="M54 32.5H44l-4 3.5-5-2" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
