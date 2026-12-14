/**
 * 드로잉 스튜디오 도구 아이콘(다층 컬러 듀오톤 SVG · 선 굵기 1.75).
 *
 * 그림 파일을 받지 않고, 핵심 도구 키는 3계층(wash · secondary · primary) 컬러 SVG로,
 * `icon`이 명시된 적응형 도구는 고유 Lucide 글리프 + 도메인 안료 듀오톤 칩으로 그린다.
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

type TriLayerPaths = readonly [wash: string, secondary: string, primary: string];

/** 핵심 도구·엠블럼 스프라이트 키 전용 3계층 컬러 SVG (44종 간 100% 고유 윤곽 유지). */
const CORE_SPRITE_GLYPHS: Readonly<Partial<Record<StudioVibrantSpriteId, TriLayerPaths>>> = {
  "tool-gpen": [
    "M12 19l7-7-3-3-7 7-1.8 4.8Z",
    "M14.2 7.2l2.6 2.6 2.7-2.7-2.6-2.6Z",
    "M12 19l7-7-3-3-7 7-1.8 4.8Zm2-11.5L17 4.5 19.5 7l-3 3M3 20.5l4.2-1.2M11 13l1.2-1.2",
  ],
  "tool-eraser": [
    "M7.5 19.5l-4-4a2 2 0 0 1 0-2.8l8.8-8.8a2 2 0 0 1 2.8 0l5.4 5.4a2 2 0 0 1 0 2.8l-7.4 7.4Z",
    "M11.6 4.6l7.8 7.8-3.8 3.8-7.8-7.8Z",
    "M7.5 19.5l-4-4a2 2 0 0 1 0-2.8l8.8-8.8a2 2 0 0 1 2.8 0l5.4 5.4a2 2 0 0 1 0 2.8l-7.4 7.4Zm-1 0h14M10.4 7.2l6.4 6.4",
  ],
  "tool-fill": [
    "M4.5 11.5l6.8-6.8 7.2 7.2-6.8 6.8a1.8 1.8 0 0 1-2.6 0l-4.6-4.6a1.8 1.8 0 0 1 0-2.6Z",
    "M19 14c1.3 1.7 2 2.9 2 3.9a2 2 0 0 1-4 0c0-1 .7-2.2 2-3.9ZM5.5 11.5h12l-5.8 5.8a1.5 1.5 0 0 1-2.2 0Z",
    "M4.5 11.5l6.8-6.8 7.2 7.2-6.8 6.8a1.8 1.8 0 0 1-2.6 0l-4.6-4.6a1.8 1.8 0 0 1 0-2.6ZM10 3.5l2.5 2.5M4.8 11.8h12.8M19 14c1.3 1.7 2 2.9 2 3.9a2 2 0 0 1-4 0c0-1 .7-2.2 2-3.9Z",
  ],
  "tool-layers": [
    "M3.5 12L12 16.4 20.5 12 12 7.6Z",
    "M3.5 7.8L12 3.4l8.5 4.4L12 12.2Z",
    "M3.5 7.8L12 3.4l8.5 4.4L12 12.2Zm0 4.2L12 16.4 20.5 12M3.5 16.2L12 20.6l8.5-4.4",
  ],
  "tool-bubble-sfx": [
    "M12 4.2c4.8 0 8.5 3.1 8.5 7s-3.7 7-8.5 7c-1.3 0-2.5-.2-3.6-.7L4 19.6l1.1-3.5A6.7 6.7 0 0 1 3.5 11.2c0-3.9 3.7-7 8.5-7Z",
    "M8 9.8h8v1.8H8Zm0 3.2h5.2v1.8H8Z",
    "M12 4.2c4.8 0 8.5 3.1 8.5 7s-3.7 7-8.5 7c-1.3 0-2.5-.2-3.6-.7L4 19.6l1.1-3.5A6.7 6.7 0 0 1 3.5 11.2c0-3.9 3.7-7 8.5-7Z",
  ],
  "tool-bg3d": [
    "M4 7.8L12 12v8.4L4 16.2Zm16 0L12 12v8.4l8-4.2Z",
    "M12 3.6l8 4.2-8 4.2-8-4.2Z",
    "M4 7.8L12 3.6l8 4.2v8.4L12 20.4 4 16.2Zm0 0L12 12l8-4.2M12 12v8.4",
  ],
  "tool-vrm": [
    "M12 3.5a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2ZM9.4 9.5h5.2l-.9 5.5h-3.4Z",
    "M12 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8ZM6.2 9.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm11.6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z",
    "M12 7.7a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2ZM5.5 9.8l6.5 1.4 6.5-1.4M12 11.2v4.3m0 0L8.8 20.4M12 15.5l3.2 4.9",
  ],
  "tool-ai-compass": [
    "M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Z",
    "M15.8 8.2l-2.1 5.5-5.5 2.1 2.1-5.5Z",
    "M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Zm3.8 5-2.1 5.5-5.5 2.1 2.1-5.5Z",
  ],
  "tool-watercolor": [
    "M12 4.2c3.8 4.4 6 7.4 6 10.2a6 6 0 1 1-12 0c0-2.8 2.2-5.8 6-10.2Z",
    "M9.4 14.2a2.6 2.6 0 0 0 4.2 2.1 3.6 3.6 0 0 1-4.2-2.1Z",
    "M12 4.2c3.8 4.4 6 7.4 6 10.2a6 6 0 1 1-12 0c0-2.8 2.2-5.8 6-10.2Z",
  ],
  "emblem-character": [
    "M12 4.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6ZM4.8 19.8a7.2 7.2 0 0 1 14.4 0Z",
    "M12 5.4a2.6 2.6 0 0 1 2.4 3.5 3.6 3.6 0 0 1-4.8 0A2.6 2.6 0 0 1 12 5.4Z",
    "M12 11.8a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 19.8a7.2 7.2 0 0 1 14.4 0",
  ],
  "emblem-bg3d-stage": [
    "M3.5 18.8L9.6 7.4l4.2 6.8 2.9-3.9 3.8 8.5Z",
    "M9.6 7.4l4.2 6.8-3.8 4.6H3.5Z",
    "M3.5 18.8L9.6 7.4l4.2 6.8 2.9-3.9 3.8 8.5Z",
  ],
  "emblem-library": [
    "M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Z",
    "M14.5 5.2l3.4-.7 2.3 14.4-3.4.7Z",
    "M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Zm5 .7 3.4-.7 2.3 14.4-3.4.7Z",
  ],
  "emblem-studio": [
    "M4.2 4.2h15.6v15.6H4.2Z",
    "M10.8 7.5h2.4v9h-2.4Zm-3.3 3.3h9v2.4h-9Z",
    "M4.2 5.7A1.5 1.5 0 0 1 5.7 4.2h12.6a1.5 1.5 0 0 1 1.5 1.5v12.6a1.5 1.5 0 0 1-1.5 1.5H5.7a1.5 1.5 0 0 1-1.5-1.5ZM12 8v8m-4-4h8",
  ],
};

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
  const triLayer = icon ? undefined : CORE_SPRITE_GLYPHS[spriteId];
  const glyph = icon ?? getVibrantLineIcon(spriteId);

  return (
    <span
      data-studio-vibrant-artwork={spriteId}
      data-vibrant-accent={accent}
      data-vibrant-active={active ? "true" : "false"}
      data-vibrant-layer={triLayer ? "tri" : "chip"}
      aria-hidden={decorative ? "true" : undefined}
      aria-label={decorative ? undefined : ariaLabel}
      role={decorative ? undefined : "img"}
      style={{ width: `${size}px`, height: `${size}px` }}
      className={cn("studio-vibrant-artwork", className)}
    >
      {triLayer ? (
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          fill="none"
          stroke="var(--studio-vibrant-icon-primary, currentColor)"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path data-vibrant-part="wash" d={triLayer[0]} fill="var(--studio-vibrant-icon-wash)" stroke="none" />
          <path data-vibrant-part="secondary" d={triLayer[1]} fill="var(--studio-vibrant-icon-secondary)" stroke="none" />
          <path data-vibrant-part="primary" d={triLayer[2]} stroke="var(--studio-vibrant-icon-primary)" fill="none" />
        </svg>
      ) : (
        createElement(glyph, { size, strokeWidth: 1.75, "aria-hidden": "true", focusable: "false" })
      )}
    </span>
  );
}
