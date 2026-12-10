import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import { plateStyle } from "./print-plates";
import type { PlateId } from "./print-types";
import "./ms-core.css";

export interface PrintSheetProps {
  /** sheet = 그림 원고(뒷장·기울기 허용) · plate = 도표 판(모서리 재단선만, 0°) · frame = 녹화 액자(0°). */
  readonly variant: "sheet" | "plate" | "frame";
  readonly plate: PlateId;
  /** 기울기: 진입 그림 −1.7°, 404 −1.2°. 도식·도표·영상 액자는 0. */
  readonly tilt?: 0 | -1.2 | -1.7;
  /** 뒷장 한 장(기본: sheet 만). */
  readonly back?: boolean;
  /** 재단선(기본 crop), 맞춤 표적은 진입 그림·404 만(crop+register). */
  readonly marks?: "crop" | "crop+register" | "none";
  readonly as?: "figure" | "div";
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly "aria-label"?: string;
  readonly children: ReactNode;
}

const CORNERS = ["tl", "tr", "bl", "br"] as const;

/** 맞춤 표적: 먹 판과 별색 판이 거의 같은 자리에 찍힌다. 별색은 채운 고리(면)라 선 색 규칙을 지킨다. */
function RegisterTarget({ edge }: { readonly edge: "top" | "bottom" }) {
  return (
    <span className="ms-target" data-edge={edge} aria-hidden="true">
      <svg viewBox="-11 -11 22 22">
        <path d="M-5.6 0a5.6 5.6 0 1 0 11.2 0a5.6 5.6 0 1 0 -11.2 0ZM-4.4 0a4.4 4.4 0 1 1 8.8 0a4.4 4.4 0 1 1 -8.8 0Z" transform="translate(0.8 -0.6)" fill="var(--print-plate)" fillRule="evenodd" />
        <path d="M-10.6 -0.3h21.2v0.6h-21.2ZM-0.3 -10.6h0.6v21.2h-0.6Z" transform="translate(0.8 -0.6)" fill="var(--print-plate)" />
        <circle r={5} fill="none" stroke="var(--print-ink)" strokeOpacity={0.75} strokeWidth={1.1} />
        <path d="M-10 0h20M0 -10v20" fill="none" stroke="var(--print-ink)" strokeOpacity={0.75} strokeWidth={1.1} />
      </svg>
    </span>
  );
}

/**
 * 종이 판 틀 — 모든 그림·도식·도표 판·영상 액자의 바탕. 종이는 두 테마에서 같은 종이색이고,
 * 먹 50% 가장자리 선과 뒷장이 밝은 테마에서도 경계를 맡는다.
 */
export function PrintSheet({
  variant, plate, tilt = 0, back = variant === "sheet", marks = "crop", as: Tag = "figure", className, style, children, ...aria
}: PrintSheetProps) {
  const tiltValue = variant === "sheet" ? tilt : 0;
  return (
    <Tag
      className={cn("ms-sheet", className)}
      data-variant={variant}
      data-tilt={tiltValue !== 0 ? "" : undefined}
      style={{ ...plateStyle(plate), "--ms-tilt": `${tiltValue}deg`, ...style } as CSSProperties}
      {...aria}
    >
      {back ? <span className="ms-sheet__back" aria-hidden="true" /> : null}
      <div className="ms-sheet__paper">
        {marks === "none" ? null : (
          <span className="ms-crop" aria-hidden="true">
            {CORNERS.map((corner) => <i key={corner} data-corner={corner} />)}
          </span>
        )}
        {marks === "crop+register" ? <><RegisterTarget edge="top" /><RegisterTarget edge="bottom" /></> : null}
        {children}
      </div>
    </Tag>
  );
}
