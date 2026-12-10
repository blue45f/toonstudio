import type { CSSProperties } from "react";

import { cn } from "@/shared/lib/utils";

import type { PrintSlot } from "./print-motion-schedule";
import { printSlotStyle } from "./print-motion-schedule";
import type { StampKind } from "./print-types";
import { HONEST_STAMPS, STAMP_WORDS } from "./print-words";
import { usePrintCopy } from "./use-print-copy";
import "./ms-core.css";

export interface PrintStampProps {
  readonly kind: StampKind;
  /** plate 는 판 채움만 더한다(테두리·낱말은 언제나 먹). 정직 다섯은 무시하고 먹. */
  readonly tone?: "ink" | "plate";
  /** 기울기(°). 기본 −5. */
  readonly rotate?: number;
  readonly size?: "sm" | "md";
  readonly beat?: "stamp" | "none";
  readonly slot?: PrintSlot;
  readonly className?: string;
}

/** 도장 — 이중 테두리 + 짧은 낱말. */
export function PrintStamp({ kind, tone = "ink", rotate = -5, size = "md", beat = "none", slot, className }: PrintStampProps) {
  const { text } = usePrintCopy();
  const plateFill = tone === "plate" && !HONEST_STAMPS.has(kind);
  return (
    <span
      className={cn("ms-stamp", beat === "stamp" && "pm-stamp", className)}
      data-kind={kind}
      data-size={size}
      data-tone={plateFill ? "plate" : "ink"}
      style={{ "--ms-stamp-rotate": `${rotate}deg`, ...printSlotStyle(slot) } as CSSProperties}
    >
      {text(STAMP_WORDS[kind])}
    </span>
  );
}
