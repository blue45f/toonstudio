/**
 * 드로잉 스튜디오 도구 아이콘(선 글리프).
 *
 * 아이콘 종류 키(`spriteId`)마다 짝지은 lucide 선 글리프를 굵기 1.75, 글자색으로 그린다.
 * 그림 파일을 받지 않는다. `icon`을 주면 종류 키 대신 그 글리프를 그린다.
 */

import { createElement, type ReactElement, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import {
  getVibrantLineIcon,
  type StudioVibrantAccentKind,
  type StudioVibrantSpriteId,
} from "./studio-vibrant-sprite-catalog";
import "./studio-vibrant-chrome.css";

import type { LucideIcon } from "lucide-react";

export interface StudioVibrantToolArtworkProps {
  readonly spriteId: StudioVibrantSpriteId;
  /** 도구별 선 글리프(종류 키 글리프 대신). */
  readonly icon?: LucideIcon;
  readonly accent?: StudioVibrantAccentKind;
  readonly size?: number;
  readonly active?: boolean;
  /** 기본값 true — 이미 aria-label이 있는 버튼 내부에서 접근성 이름을 오염시키지 않는다. */
  readonly decorative?: boolean;
  readonly ariaLabel?: string;
  readonly className?: string;
  /** 호출부 호환용(예전 그림 실패 대체). 선 글리프는 실패하지 않아 쓰지 않는다. */
  readonly fallback?: ReactNode;
}

export function StudioVibrantToolArtwork({
  spriteId,
  icon,
  accent = "neutral",
  size = 22,
  active = false,
  decorative = true,
  ariaLabel,
  className,
}: StudioVibrantToolArtworkProps): ReactElement {
  const glyph = icon ?? getVibrantLineIcon(spriteId);
  return (
    <span
      data-studio-vibrant-artwork={spriteId}
      data-vibrant-accent={accent}
      data-vibrant-active={active ? "true" : "false"}
      aria-hidden={decorative ? "true" : undefined}
      aria-label={decorative ? undefined : ariaLabel}
      role={decorative ? undefined : "img"}
      style={{ width: `${size}px`, height: `${size}px` }}
      className={cn("studio-vibrant-artwork", className)}
    >
      {createElement(glyph, { size, strokeWidth: 1.75, "aria-hidden": "true", focusable: "false" })}
    </span>
  );
}
