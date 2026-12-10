import { cn } from "@/shared/lib/utils";

import type { Bi } from "../core/print-types";
import { usePrintCopy } from "../core/use-print-copy";
import { SPOT_GLYPHS, type SpotGlyphId, type SpotTone } from "./spot-glyphs";
import "./ms-states.css";

export interface SpotGlyphProps {
  readonly id: SpotGlyphId;
  readonly size?: 20 | 24 | 32 | 40 | 48;
  /** 이름표. 없으면 표의 이름을 그림의 접근 이름으로 읽힌다. */
  readonly label?: Bi;
  /** visible = 그림 옆에 글자, sr-only = 화면 읽기 프로그램에만. 기본 visible. */
  readonly labelMode?: "visible" | "sr-only";
  readonly className?: string;
}

const TONE_PROPS: Readonly<Record<SpotTone, Readonly<Record<string, string>>>> = {
  line: { fill: "none", stroke: "currentColor" },
  ink: { fill: "currentColor", stroke: "none" },
  soft: { fill: "var(--ms-spot-soft)", stroke: "currentColor" },
  dash: { fill: "none", stroke: "currentColor", strokeDasharray: "2.2 2" },
};

/**
 * 작은 점 그림(20–48px). 선은 글자색을 따라가므로 테마가 바뀌어도 그대로 읽히고,
 * 색을 빼도 모양만으로 서로 갈린다. 상태 일곱(반·주의·막힘 …)은 핵의 `StatusMark`를 쓴다.
 */
export function SpotGlyph({ id, size = 24, label, labelMode = "visible", className }: SpotGlyphProps) {
  const { text } = usePrintCopy();
  const spec = SPOT_GLYPHS[id];
  const name = text(label ?? spec.label);
  const stroke = size >= 40 ? 1.25 : size >= 32 ? 1.4 : 1.6;
  const named = label !== undefined;
  return (
    <span className={cn("ms-spot", className)} data-spot={id} data-spot-group={spec.group}>
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        role={named ? undefined : "img"}
        aria-label={named ? undefined : name}
        aria-hidden={named ? "true" : undefined}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        {spec.parts.map((part) => (
          <path key={part.d} d={part.d} {...TONE_PROPS[part.tone ?? "line"]} />
        ))}
      </svg>
      {named ? <span className={labelMode === "sr-only" ? "sr-only" : "ms-spot__label"}>{name}</span> : null}
    </span>
  );
}
