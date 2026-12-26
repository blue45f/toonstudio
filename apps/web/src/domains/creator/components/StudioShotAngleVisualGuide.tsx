import { X } from "lucide-react";
import { type ReactElement, useEffect } from "react";

import { cn } from "@/shared/lib/utils";

import {
  CAMERA_ANGLES,
  SHOT_TYPES,
  type ShotTagPatch,
} from "../canvas/panel-shot-tags";

export type LensFocalKind = "wide" | "standard" | "telephoto";

const SHOT_BADGE_MAP: Readonly<Record<string, string>> = {
  ecu: "ECU",
  cu: "CU",
  mcu: "MCU",
  ms: "MS",
  mws: "MWS",
  ws: "WS",
  ews: "EWS",
  "two-shot": "2S",
  ots: "OTS",
  insert: "INS",
  "birds-eye": "TOP",
};

/** 4:3 프레임 비율 안에서 인물 실루엣과 점선 크롭 영역으로 샷 크기를 한눈에 보여주는 44×32 SVG. */
export function ShotTypeFrameSvg({
  shotId,
  className = "h-8 w-11 shrink-0",
}: {
  readonly shotId?: string | null;
  readonly className?: string;
}): ReactElement {
  const id = typeof shotId === "string" ? shotId.trim().toLowerCase() : "";
  const badge = SHOT_BADGE_MAP[id] ?? (id ? id.slice(0, 3).toUpperCase() : "?");

  return (
    <svg
      viewBox="0 0 44 32"
      fill="none"
      aria-hidden="true"
      className={cn("text-fg", className)}
    >
      <rect
        x="1"
        y="1"
        width="42"
        height="30"
        rx="4"
        fill="currentColor"
        fillOpacity="0.04"
        stroke="currentColor"
        strokeOpacity="0.28"
        strokeWidth="1.2"
      />
      {id === "ecu" ? (
        <>
          <path
            d="M8 14.5C13 9.5 23 9.5 28 14.5C23 19.5 13 19.5 8 14.5Z"
            fill="var(--color-accent)"
            fillOpacity="0.16"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <circle cx="18" cy="14.5" r="3" fill="currentColor" fillOpacity="0.72" />
          <path d="M9 10.5C14 8 22 8 27 10.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <rect x="4" y="6" width="28" height="17" rx="2" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1.2" />
        </>
      ) : id === "cu" ? (
        <>
          <circle cx="20" cy="13.5" r="7" fill="var(--color-accent)" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.4" />
          <path d="M10 29c1.5-5 5-7 10-7s8.5 2 10 7" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="6" y="4" width="28" height="23" rx="2" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1.2" />
        </>
      ) : id === "mcu" ? (
        <>
          <circle cx="20" cy="11" r="5" fill="var(--color-accent)" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.4" />
          <path d="M10 28.5c1.5-6.5 4.5-9.5 10-9.5s8.5 3 10 9.5" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <line x1="6" y1="24" x2="34" y2="24" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1.2" />
        </>
      ) : id === "ms" ? (
        <>
          <circle cx="20" cy="9" r="3.8" fill="var(--color-accent)" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.3" />
          <path d="M13 28V17.5c0-2.4 2.8-4 7-4s7 1.6 7 4V28" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <line x1="5" y1="27" x2="36" y2="27" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1.2" />
        </>
      ) : id === "mws" ? (
        <>
          <circle cx="20" cy="7.5" r="3.2" fill="var(--color-accent)" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.3" />
          <path d="M15 22v-7.5c0-1.8 2-3 5-3s5 1.2 5 3V22M17 22l-.5 7M23 22l.5 7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <line x1="6" y1="28.5" x2="35" y2="28.5" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1.1" />
        </>
      ) : id === "ws" ? (
        <>
          <line x1="4" y1="26" x2="40" y2="26" stroke="currentColor" strokeOpacity="0.32" strokeWidth="1" />
          <rect x="5" y="13" width="8" height="13" rx="1" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1" />
          <circle cx="22" cy="9.5" r="2.6" fill="var(--color-accent)" fillOpacity="0.22" stroke="currentColor" strokeWidth="1.3" />
          <path d="M19.5 19v-4.8c0-1.2 1-2 2.5-2s2.5.8 2.5 2V19M20.5 19l-.5 7M23.5 19l.5 7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <rect x="4" y="4" width="36" height="24" rx="2" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1" />
        </>
      ) : id === "ews" ? (
        <>
          <path d="M3 22l9-7 7 5 9-9 13 11" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="3" y1="25" x2="41" y2="25" stroke="currentColor" strokeOpacity="0.32" strokeWidth="1" />
          <circle cx="22" cy="20.5" r="1.4" fill="var(--color-accent)" />
          <line x1="22" y1="22" x2="22" y2="25" stroke="var(--color-accent)" strokeWidth="1.3" strokeLinecap="round" />
          <rect x="4" y="4" width="36" height="24" rx="2" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1" />
        </>
      ) : id === "two-shot" ? (
        <>
          <circle cx="15" cy="12" r="3.6" fill="var(--color-accent)" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.3" />
          <path d="M9.5 27c1-4.5 2.5-6.8 5.5-6.8s4.5 2.3 5.5 6.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="29" cy="12" r="3.6" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.3" />
          <path d="M23.5 27c1-4.5 2.5-6.8 5.5-6.8s4.5 2.3 5.5 6.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <rect x="4" y="5" width="36" height="23" rx="2" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1" />
        </>
      ) : id === "ots" ? (
        <>
          <path
            d="M3 30c1.5-8 5-12 9.5-12 3.5 0 5.5 3.5 6.5 12H3Z"
            fill="currentColor"
            fillOpacity="0.42"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <circle cx="9.5" cy="13" r="4" fill="currentColor" fillOpacity="0.38" />
          <circle cx="28.5" cy="12.5" r="3.8" fill="var(--color-accent)" fillOpacity="0.22" stroke="var(--color-accent)" strokeWidth="1.4" />
          <path d="M23.5 28c1-4.5 2.5-6.8 5-6.8s4 2.3 5 6.8" stroke="var(--color-accent)" strokeWidth="1.3" strokeLinecap="round" />
        </>
      ) : id === "insert" ? (
        <>
          <rect x="14" y="7" width="13" height="17" rx="2.5" fill="var(--color-accent)" fillOpacity="0.18" stroke="var(--color-accent)" strokeWidth="1.4" />
          <path d="M12 24c0-3 2-5 4-5h4c2 0 3 2 3 5v5H12v-5Z" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.3" />
          <rect x="9" y="5" width="23" height="22" rx="2" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1.1" />
        </>
      ) : id === "birds-eye" ? (
        <>
          <line x1="6" y1="9" x2="38" y2="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.9" />
          <line x1="6" y1="23" x2="38" y2="23" stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.9" />
          <line x1="14" y1="4" x2="14" y2="28" stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.9" />
          <line x1="30" y1="4" x2="30" y2="28" stroke="currentColor" strokeOpacity="0.2" strokeWidth="0.9" />
          <ellipse cx="22" cy="16" rx="9" ry="4.5" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="22" cy="16" r="4" fill="var(--color-accent)" fillOpacity="0.28" stroke="var(--color-accent)" strokeWidth="1.4" />
        </>
      ) : (
        <>
          <rect x="10" y="6" width="24" height="20" rx="2" stroke="var(--color-accent)" strokeDasharray="2.5 2" strokeWidth="1.2" />
          <circle cx="22" cy="16" r="3.5" fill="var(--color-accent)" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      <rect x="27" y="21.5" width="14.5" height="8" rx="2" fill="currentColor" fillOpacity="0.78" />
      <text
        x="34.25"
        y="27.3"
        textAnchor="middle"
        fontSize="5.2"
        fontWeight="700"
        fill="var(--color-canvas)"
      >
        {badge}
      </text>
    </svg>
  );
}

/** 측면 카메라 위치·시선 화살표·기울어진 수평선으로 카메라 앵글을 직관적으로 보여주는 44×32 SVG. */
export function CameraAngleDiagramSvg({
  angleId,
  className = "h-8 w-11 shrink-0",
}: {
  readonly angleId?: string | null;
  readonly className?: string;
}): ReactElement {
  const raw = typeof angleId === "string" ? angleId.trim().toLowerCase() : "";
  const id = raw === "eye" ? "eye-level" : raw;

  return (
    <svg
      viewBox="0 0 44 32"
      fill="none"
      aria-hidden="true"
      className={cn("text-fg", className)}
    >
      <rect
        x="1"
        y="1"
        width="42"
        height="30"
        rx="4"
        fill="currentColor"
        fillOpacity="0.04"
        stroke="currentColor"
        strokeOpacity="0.28"
        strokeWidth="1.2"
      />
      {id === "eye-level" ? (
        <>
          <line x1="4" y1="26" x2="40" y2="26" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
          <circle cx="32" cy="11" r="3" stroke="currentColor" strokeWidth="1.3" />
          <path d="M32 14v12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="6" y="8.5" width="7" height="5" rx="1.2" fill="var(--color-accent)" fillOpacity="0.25" stroke="var(--color-accent)" strokeWidth="1.3" />
          <path d="M14 11h12m-2.5-2L26 11l-2.5 2" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : id === "low" ? (
        <>
          <line x1="4" y1="27" x2="40" y2="27" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
          <circle cx="33" cy="9" r="3" stroke="currentColor" strokeWidth="1.3" />
          <path d="M33 12v15" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="6" y="20" width="7" height="5" rx="1.2" fill="var(--color-accent)" fillOpacity="0.25" stroke="var(--color-accent)" strokeWidth="1.3" />
          <path d="M14 21.5L28 11m-3.2-.3L28 11l-.8 3.1" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : id === "high" ? (
        <>
          <line x1="4" y1="27" x2="40" y2="27" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
          <circle cx="33" cy="17" r="2.6" stroke="currentColor" strokeWidth="1.3" />
          <path d="M33 19.6V27" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="6" y="6" width="7" height="5" rx="1.2" fill="var(--color-accent)" fillOpacity="0.25" stroke="var(--color-accent)" strokeWidth="1.3" />
          <path d="M14 9.5L28 18.5m-3 .4l3-.4-.8-2.9" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : id === "worms-eye" ? (
        <>
          <line x1="4" y1="27" x2="40" y2="27" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
          <path d="M29 27V7l7 2v18" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          <rect x="6" y="22.5" width="7" height="4.5" rx="1" fill="var(--color-accent)" fillOpacity="0.3" stroke="var(--color-accent)" strokeWidth="1.3" />
          <path d="M14 23.5L26 8m-3 .5L26 8l-.2 3.1" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : id === "dutch" ? (
        <>
          <line x1="5" y1="16" x2="39" y2="16" stroke="currentColor" strokeOpacity="0.24" strokeDasharray="2 2" strokeWidth="1" />
          <g transform="rotate(-16 22 16)">
            <rect x="9" y="7" width="26" height="18" rx="2" fill="var(--color-accent)" fillOpacity="0.14" stroke="var(--color-accent)" strokeWidth="1.4" />
            <circle cx="22" cy="13" r="2.6" stroke="currentColor" strokeWidth="1.2" />
            <path d="M18 22c.8-3 2-4.2 4-4.2s3.2 1.2 4 4.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        </>
      ) : id === "over-shoulder" ? (
        <>
          <path d="M5 28c1.5-6.5 4-9.5 7.5-9.5 2.8 0 4.5 3 5.5 9.5H5Z" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="10.5" cy="14" r="3" fill="currentColor" fillOpacity="0.38" />
          <circle cx="32" cy="12" r="3" stroke="currentColor" strokeWidth="1.3" />
          <path d="M32 15v12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M14.5 12.5H27m-2.5-2l2.5 2-2.5 2" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : id === "pov" ? (
        <>
          <path d="M6 10V6h5M38 10V6h-5M6 22v4h5M38 22v4h-5" stroke="var(--color-accent)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <ellipse cx="14" cy="16" rx="4" ry="2.5" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="14" cy="16" r="1.2" fill="var(--color-accent)" />
          <path d="M19 16h14m-4-4l4 4-4 4" stroke="var(--color-accent)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <line x1="6" y1="24" x2="38" y2="24" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
          <circle cx="22" cy="15" r="4" stroke="var(--color-accent)" strokeWidth="1.3" />
        </>
      )}
    </svg>
  );
}

const EIGHT_WAY_COMPASS_POINTS: readonly {
  readonly deg: number;
  readonly shortLabel: string;
  readonly fullLabel: string;
}[] = [
  { deg: 0, shortLabel: "앞", fullLabel: "정면 0°" },
  { deg: 45, shortLabel: "앞오", fullLabel: "앞오른쪽 45°" },
  { deg: 90, shortLabel: "오른", fullLabel: "오른쪽 옆면 90°" },
  { deg: 135, shortLabel: "뒤오", fullLabel: "뒤오른쪽 135°" },
  { deg: 180, shortLabel: "뒤", fullLabel: "뒷면 180°" },
  { deg: 225, shortLabel: "뒤왼", fullLabel: "뒤왼쪽 225°" },
  { deg: 270, shortLabel: "왼", fullLabel: "왼쪽 옆면 270°" },
  { deg: 315, shortLabel: "앞왼", fullLabel: "앞왼쪽 315°" },
];

function polarPoint(cx: number, cy: number, radius: number, degFromTop: number): { x: number; y: number } {
  const rad = ((degFromTop - 90) * Math.PI) / 180;
  return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
}

function wedgePath(cx: number, cy: number, innerR: number, outerR: number, centerDeg: number): string {
  const start = centerDeg - 22.5;
  const end = centerDeg + 22.5;
  const p1 = polarPoint(cx, cy, outerR, start);
  const p2 = polarPoint(cx, cy, outerR, end);
  const p3 = polarPoint(cx, cy, innerR, end);
  const p4 = polarPoint(cx, cy, innerR, start);
  return `M${p1.x.toFixed(1)},${p1.y.toFixed(1)} A${outerR},${outerR} 0 0,1 ${p2.x.toFixed(1)},${p2.y.toFixed(1)} L${p3.x.toFixed(1)},${p3.y.toFixed(1)} A${innerR},${innerR} 0 0,0 ${p4.x.toFixed(1)},${p4.y.toFixed(1)} Z`;
}

/** 중앙 인물 아이콘을 둘러싼 8방향 원형 카메라 방위각 선택기(104×104 SVG). */
export function EightWayCompassSvg({
  activeAzimuthDeg,
  onSelectAzimuthDeg,
  className = "size-[104px] shrink-0",
  label = "8방향 카메라 위치 선택",
}: {
  readonly activeAzimuthDeg?: number | null;
  readonly onSelectAzimuthDeg?: (deg: number) => void;
  readonly className?: string;
  readonly label?: string;
}): ReactElement {
  const normalized = typeof activeAzimuthDeg === "number" && Number.isFinite(activeAzimuthDeg)
    ? ((Math.round(activeAzimuthDeg / 45) * 45) % 360 + 360) % 360
    : null;

  return (
    <svg
      viewBox="0 0 104 104"
      role={onSelectAzimuthDeg ? "group" : "img"}
      aria-label={label}
      className={cn("select-none text-fg", className)}
    >
      <circle cx="52" cy="52" r="46" fill="currentColor" fillOpacity="0.04" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.2" />
      <circle cx="52" cy="52" r="16" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
      {EIGHT_WAY_COMPASS_POINTS.map((point) => {
        const isActive = normalized === point.deg;
        const dotPos = polarPoint(52, 52, 34, point.deg);
        const labelPos = polarPoint(52, 52, 43, point.deg);
        const isCardinal = point.deg % 90 === 0;
        const handleSelect = () => {
          onSelectAzimuthDeg?.(point.deg);
        };

        return (
          <g
            key={point.deg}
            role={onSelectAzimuthDeg ? "button" : undefined}
            tabIndex={onSelectAzimuthDeg ? 0 : undefined}
            aria-label={onSelectAzimuthDeg ? `${point.fullLabel} 방향에서 촬영` : undefined}
            aria-pressed={onSelectAzimuthDeg ? isActive : undefined}
            className={onSelectAzimuthDeg ? "cursor-pointer outline-none focus-visible:opacity-90" : undefined}
            onClick={onSelectAzimuthDeg ? handleSelect : undefined}
            onKeyDown={
              onSelectAzimuthDeg
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleSelect();
                    }
                  }
                : undefined
            }
          >
            <path
              d={wedgePath(52, 52, 17, 46, point.deg)}
              fill={isActive ? "var(--color-accent)" : "transparent"}
              fillOpacity={isActive ? 0.22 : 0}
              stroke="currentColor"
              strokeOpacity="0.1"
              strokeWidth="0.7"
            />
            {isActive ? (
              <line
                x1={dotPos.x}
                y1={dotPos.y}
                x2="52"
                y2="52"
                stroke="var(--color-accent)"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            ) : null}
            <circle
              cx={dotPos.x}
              cy={dotPos.y}
              r={isActive ? 4.5 : 3}
              fill={isActive ? "var(--color-accent)" : "currentColor"}
              fillOpacity={isActive ? 1 : 0.32}
            />
            {isCardinal ? (
              <text
                x={labelPos.x}
                y={labelPos.y + 2}
                textAnchor="middle"
                fontSize="6.8"
                fontWeight={isActive ? "700" : "500"}
                fill="currentColor"
                fillOpacity={isActive ? 1 : 0.72}
              >
                {point.shortLabel}
              </text>
            ) : null}
          </g>
        );
      })}
      {/* 중앙 피사체 아이콘 */}
      <circle cx="52" cy="49.5" r="3.4" fill="currentColor" fillOpacity="0.78" />
      <path d="M46.5 58c1-3.2 2.8-4.5 5.5-4.5s4.5 1.3 5.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** 초점 거리에 따라 넓게(18mm) vs 자연스럽게(35mm) vs 인물을 크게(85mm) 담는 렌즈 화각 콘 SVG. */
export function LensFovConeSvg({
  focalKind,
  focalMm,
  className = "h-7 w-11 shrink-0",
}: {
  readonly focalKind?: LensFocalKind;
  readonly focalMm?: number;
  readonly className?: string;
}): ReactElement {
  const resolvedKind: LensFocalKind =
    focalKind ??
    (typeof focalMm === "number"
      ? focalMm <= 24
        ? "wide"
        : focalMm >= 60
          ? "telephoto"
          : "standard"
      : "standard");

  const mmLabel =
    typeof focalMm === "number" && Number.isFinite(focalMm)
      ? `${Math.round(focalMm)}`
      : resolvedKind === "wide"
        ? "18"
        : resolvedKind === "telephoto"
          ? "85"
          : "35";

  const spreadY = resolvedKind === "wide" ? 2.5 : resolvedKind === "telephoto" ? 10.5 : 6.5;
  const bottomY = 32 - spreadY;

  return (
    <svg viewBox="0 0 44 32" fill="none" aria-hidden="true" className={cn("text-fg", className)}>
      <rect x="1" y="1" width="42" height="30" rx="4" fill="currentColor" fillOpacity="0.04" stroke="currentColor" strokeOpacity="0.24" strokeWidth="1" />
      <polygon
        points={`12,16 39,${spreadY} 39,${bottomY}`}
        fill="var(--color-accent)"
        fillOpacity="0.2"
        stroke="var(--color-accent)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <rect x="4" y="12.5" width="7" height="7" rx="1.5" fill="currentColor" fillOpacity="0.72" />
      <circle cx="32" cy="14" r="2.2" fill="currentColor" fillOpacity="0.72" />
      <path d="M29.5 21c.6-2 1.4-2.8 2.5-2.8s1.9.8 2.5 2.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <text x="10.5" y="28.5" textAnchor="middle" fontSize="5.8" fontWeight="700" fill="currentColor" fillOpacity="0.82">
        {mmLabel}mm
      </text>
    </svg>
  );
}

/** 조리개 값(f/1.4 ~ f/11)에 따라 앞·뒤 흐림과 선명한 초점 구간의 폭을 보여주는 180×44 SVG. */
export function DoFFocusDiagramSvg({
  fStop = 2.8,
  className = "h-11 w-[180px] shrink-0",
}: {
  readonly fStop?: number;
  readonly className?: string;
}): ReactElement {
  const safeF = Number.isFinite(fStop) ? Math.max(1.2, Math.min(16, fStop)) : 2.8;
  const norm = Math.max(0.16, Math.min(0.88, (safeF - 1.2) / 10));
  const zoneHalf = Math.round(14 + norm * 42);
  const centerX = 96;
  const zoneX = Math.max(40, centerX - zoneHalf);
  const zoneW = Math.min(130, zoneHalf * 2);
  const blurBgOpacity = safeF <= 2.8 ? 0.25 : 0.72;

  return (
    <svg viewBox="0 0 180 44" fill="none" aria-hidden="true" className={cn("text-fg", className)}>
      <rect x="1" y="1" width="178" height="42" rx="6" fill="currentColor" fillOpacity="0.04" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
      {/* 선명한 초점 구간 배경 */}
      <rect x={zoneX} y="5" width={zoneW} height="34" rx="4" fill="var(--color-accent)" fillOpacity="0.14" stroke="var(--color-accent)" strokeDasharray="3 2" strokeWidth="1" />
      {/* 왼쪽 카메라 */}
      <rect x="8" y="17" width="14" height="10" rx="2" fill="currentColor" fillOpacity="0.72" />
      <path d="M22 19l5-2v10l-5-2Z" fill="var(--color-accent)" fillOpacity="0.65" />
      {/* 앞쪽 소품(초점 앞) */}
      <circle cx="44" cy="24" r="4.5" fill="currentColor" fillOpacity={blurBgOpacity} stroke="currentColor" strokeOpacity={blurBgOpacity} strokeDasharray={safeF <= 2.8 ? "2 1.5" : undefined} strokeWidth="1" />
      {/* 주인공 피사체(초점 면) */}
      <line x1={centerX} y1="6" x2={centerX} y2="38" stroke="var(--color-accent)" strokeWidth="1.2" />
      <circle cx={centerX} cy="16" r="3.5" fill="var(--color-accent)" />
      <path d={`M${centerX - 5} 30c1-4 2.5-6 5-6s4 2 5 6`} stroke="var(--color-accent)" strokeWidth="1.6" strokeLinecap="round" />
      {/* 뒤쪽 배경(초점 뒤) */}
      <path d="M148 31l7-14 7 14h-14Z" fill="currentColor" fillOpacity={blurBgOpacity} stroke="currentColor" strokeOpacity={blurBgOpacity} strokeDasharray={safeF <= 3.5 ? "2 1.5" : undefined} strokeWidth="1" />
      <circle cx="166" cy="25" r="4" fill="currentColor" fillOpacity={blurBgOpacity} stroke="currentColor" strokeOpacity={blurBgOpacity} strokeDasharray={safeF <= 3.5 ? "2 1.5" : undefined} strokeWidth="1" />
      <text x="18" y="39" fontSize="6.5" fontWeight="600" fill="currentColor" fillOpacity="0.72">
        f/{safeF.toFixed(1)}
      </text>
    </svg>
  );
}

export interface StudioShotAngleGuideModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly currentShotType?: string | null;
  readonly currentCameraAngle?: string | null;
  readonly onApplyShotTag?: (patch: ShotTagPatch) => void;
  readonly onSelectShotType?: (shotId: string) => void;
  readonly onSelectCameraAngle?: (angleId: string) => void;
}

/** 샷 크기 11종·카메라 앵글 7종·렌즈 화각/흐림 가이드를 그림과 쉬운 한글 설명으로 열어 바로 적용하는 시각 가이드 모달. */
export function StudioShotAngleGuideModal({
  open,
  onClose,
  currentShotType,
  currentCameraAngle,
  onApplyShotTag,
  onSelectShotType,
  onSelectCameraAngle,
}: StudioShotAngleGuideModalProps): ReactElement | null {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const canPickShot = Boolean(onApplyShotTag || onSelectShotType);
  const canPickAngle = Boolean(onApplyShotTag || onSelectCameraAngle);

  const handlePickShot = (shotId: string) => {
    if (onSelectShotType) onSelectShotType(shotId);
    else if (onApplyShotTag) onApplyShotTag({ shotType: shotId });
  };

  const handlePickAngle = (angleId: string) => {
    if (onSelectCameraAngle) onSelectCameraAngle(angleId);
    else if (onApplyShotTag) onApplyShotTag({ cameraAngle: angleId });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-shot-angle-guide-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/55 p-4 [word-break:keep-all]"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="시각 가이드 닫기"
        onClick={onClose}
        className="fixed inset-0 cursor-default border-0 bg-transparent p-0"
      />
      <div className="relative z-10 flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-card text-fg shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h3 id="studio-shot-angle-guide-title" className="text-base font-bold text-fg [text-wrap:balance]">
              구도(샷 크기) · 각도(앵글) 시각 가이드
            </h3>
            <p className="mt-0.5 text-xs text-fg-3">
              {canPickShot || canPickAngle
                ? "그림을 보고 카드를 누르면 현재 컷에 바로 적용해요."
                : "장면 분위기에 어울리는 카메라 거리와 시선 높이를 그림으로 비교해 보세요."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="시각 가이드 닫기"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 px-3 text-xs font-bold text-fg-2 transition-colors duration-150 hover:text-fg enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
          >
            <X size={16} aria-hidden="true" />
            <span className="ml-1">닫기</span>
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto overscroll-contain p-4">
          <section aria-labelledby="guide-shot-types-heading">
            <h4 id="guide-shot-types-heading" className="mb-2 text-xs font-bold text-fg-2">
              1. 인물을 얼마나 크게 담을까? (샷 크기 11종)
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {SHOT_TYPES.map((shot) => {
                const isSelected = currentShotType === shot.id;
                return (
                  <button
                    key={shot.id}
                    type="button"
                    disabled={!canPickShot}
                    onClick={() => handlePickShot(shot.id)}
                    aria-pressed={canPickShot ? isSelected : undefined}
                    className={cn(
                      "flex min-h-11 items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors duration-150 motion-reduce:transition-none motion-reduce:transform-none",
                      isSelected
                        ? "border-accent bg-accent/10 text-fg"
                        : "border-line bg-surface-2/60 text-fg hover:border-accent/50",
                      canPickShot ? "cursor-pointer enabled:active:scale-[0.98]" : "cursor-default"
                    )}
                  >
                    <ShotTypeFrameSvg shotId={shot.id} className="mt-0.5 h-8 w-11 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-fg">{shot.plainKo}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-fg-3">{shot.hintKo}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section aria-labelledby="guide-camera-angles-heading">
            <h4 id="guide-camera-angles-heading" className="mb-2 text-xs font-bold text-fg-2">
              2. 어느 높이에서 바라볼까? (카메라 앵글 7종)
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {CAMERA_ANGLES.map((angle) => {
                const isSelected = currentCameraAngle === angle.id;
                return (
                  <button
                    key={angle.id}
                    type="button"
                    disabled={!canPickAngle}
                    onClick={() => handlePickAngle(angle.id)}
                    aria-pressed={canPickAngle ? isSelected : undefined}
                    className={cn(
                      "flex min-h-11 items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors duration-150 motion-reduce:transition-none motion-reduce:transform-none",
                      isSelected
                        ? "border-accent bg-accent/10 text-fg"
                        : "border-line bg-surface-2/60 text-fg hover:border-accent/50",
                      canPickAngle ? "cursor-pointer enabled:active:scale-[0.98]" : "cursor-default"
                    )}
                  >
                    <CameraAngleDiagramSvg angleId={angle.id} className="mt-0.5 h-8 w-11 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-fg">{angle.plainKo}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-fg-3">{angle.hintKo}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section aria-labelledby="guide-lens-dof-heading" className="rounded-xl border border-line bg-surface-2/50 p-3">
            <h4 id="guide-lens-dof-heading" className="mb-2 text-xs font-bold text-fg-2">
              3. 렌즈 화각과 배경 흐림 한눈에 보기
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-wrap items-center gap-2">
                <LensFovConeSvg focalKind="wide" focalMm={18} />
                <LensFovConeSvg focalKind="standard" focalMm={35} />
                <LensFovConeSvg focalKind="telephoto" focalMm={85} />
                <p className="text-xs leading-snug tabular-nums text-fg-3">
                  18mm는 배경을 넓게, 35mm는 눈과 비슷하게, 85mm는 인물을 크게 당겨요.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <DoFFocusDiagramSvg fStop={1.8} />
                <p className="text-xs leading-snug tabular-nums text-fg-3">
                  조리개 숫자가 작을수록(f/1.8) 배경이 흐려져 인물이 또렷해져요.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
