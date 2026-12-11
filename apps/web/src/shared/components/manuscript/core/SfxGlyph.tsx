import type { CSSProperties } from "react";
import { useMemo } from "react";

import { cn } from "@/shared/lib/utils";

import type { PrintSlot } from "./print-motion-schedule";
import { printSlotStyle } from "./print-motion-schedule";
import { plateStyle } from "./print-plates";
import type { Bi, PlateId, SfxId } from "./print-types";
import { SFX_MEANINGS, SFX_WORDS } from "./sfx-glyph-paths";
import { SFX_OUTLINE, sfxLettering } from "./sfx-lettering";
import { usePrintCopy } from "./use-print-copy";
import "./ms-core.css";

export interface SfxGlyphProps {
  readonly glyph: SfxId;
  readonly plate: PlateId;
  /** 글자 줄 높이(px 숫자, 또는 clamp() 같은 CSS 길이). */
  readonly size: number | string;
  /** 영어 화면의 뜻 낱말을 바꿔 쓴다(기본은 표의 낱말). */
  readonly latin?: Bi;
  /** 글자 줄 기울기(°). 기본 −4. */
  readonly tilt?: number;
  readonly beat?: "sfx" | "none";
  readonly slot?: PrintSlot;
  /** 그림 일부로만 쓰면 true(읽는 이에게 감춤). */
  readonly decorative?: boolean;
  readonly className?: string;
}

/**
 * 효과음 — 붓 획으로 쓴 글자(판 채움 + 먹 테두리). 글꼴 없이 획 path 라 어느 기기에서나 같은 꼴이다.
 * 영어 화면에서는 곁에 뜻 낱말(draw·done …)을 먹 글자로 붙인다. 한국어 화면은 획 그림만.
 */
export function SfxGlyph({ glyph, plate, size, latin, tilt = -4, beat = "sfx", slot, decorative = false, className }: SfxGlyphProps) {
  const { text, korean } = usePrintCopy();
  const lettering = useMemo(() => sfxLettering(glyph, tilt), [glyph, tilt]);
  const meaning = latin ?? SFX_MEANINGS[glyph];
  const showMeaning = !korean && meaning !== null;
  const spoken = korean || !meaning ? SFX_WORDS[glyph] : text(meaning);
  return (
    <span
      className={cn("ms-sfx", beat === "sfx" && "pm-sfx", className)}
      style={{ ...plateStyle(plate), "--ms-sfx-size": typeof size === "number" ? `${size}px` : size, ...printSlotStyle(slot) } as CSSProperties}
      aria-hidden={decorative ? "true" : undefined}
    >
      <svg
        viewBox={lettering.viewBox.join(" ")}
        role={decorative || showMeaning ? undefined : "img"}
        aria-label={decorative || showMeaning ? undefined : spoken}
        aria-hidden={decorative || showMeaning ? "true" : undefined}
      >
        <path d={lettering.d} fill="var(--print-ink)" stroke="var(--print-ink)" strokeWidth={SFX_OUTLINE * 2} strokeLinejoin="round" />
        <path d={lettering.d} fill="var(--print-plate)" />
      </svg>
      {showMeaning && meaning ? <span className="ms-sfx__meaning">{text(meaning)}</span> : null}
    </span>
  );
}
