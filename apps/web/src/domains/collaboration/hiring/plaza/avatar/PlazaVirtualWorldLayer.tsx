/**
 * 광장 세계 바닥 아래층: 캐릭터 보기의 바탕 무늬(손으로 그린 원고 재료 SVG) · 명소 넷 · 내 다른 탭 표지.
 * 원고 도면 보기에서는 바탕 무늬 없이 칸 무늬와 명소만 그린다.
 * 명소는 칸 사이 세로 길 위(자리 격자·간판·출발점과 겹치지 않는 곳)에 테두리 단추 + 선 아이콘으로 놓는다.
 * 키보드는 상태 줄 [⋯] 메뉴의 같은 항목으로 닿는다(바닥 단추는 탭 정지점이 아니다).
 */

import { memo, useId, useMemo } from "react";

import { usePlazaCopy } from "../plaza-copy";
import { PlazaFloorPatterns } from "../floor/PlazaFloorPatterns";
import type { FloorWorld } from "../floor/plaza-floor-world";
import type { PlazaLandmarkId, PlazaStageThemeId, PlazaVisualMode, PlazaZoneId } from "../plaza-types";

import { PlazaStageLink } from "./PlazaLandmarkMenuItems";
import {
  LANDMARK_BOX_PX,
  PLAZA_LANDMARK_ICONS,
  computeLandmarkWorldPositions,
  getStageThemeSpec,
  type PlazaOtherTab,
  type PlazaStagePattern,
} from "./plaza-avatar-catalog";
import { PLAZA_INTERVIEW_ROOM_HREF } from "./plaza-stage-store";

export interface PlazaVirtualWorldLayerProps {
  readonly world: FloorWorld;
  readonly scale: number;
  readonly activeZone: PlazaZoneId | null;
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  /** 같은 브라우저의 내 다른 탭(사람이 아니다). */
  readonly peers: readonly PlazaOtherTab[];
  /** 받기만 한다. 다른 탭은 말을 주고받지 않는다. */
  readonly speechBySpeaker?: ReadonlyMap<string, { readonly text: string; readonly expiresAtMs: number }>;
  readonly onInteractLandmark: (id: PlazaLandmarkId, origin?: Element | null) => void;
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const ICON_BOX = "inline-flex size-11 shrink-0 items-center justify-center rounded-[var(--site-control-radius,0.625rem)] border border-line-strong bg-canvas text-fg-2 transition-colors duration-150 group-hover:border-fg-3 group-hover:text-fg motion-reduce:transition-none";
const CAPTION = "max-w-20 truncate text-xs leading-4 text-fg-2 [paint-order:stroke_fill] [-webkit-text-stroke:2px_var(--color-canvas)] group-hover:text-fg";

/** 바탕 무늬 한 장. 선·점 색은 글자 색을 아주 옅게(테마를 따라간다). */
function StageBackdrop({ pattern, width, height }: { readonly pattern: PlazaStagePattern; readonly width: number; readonly height: number }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tile = (() => {
    switch (pattern) {
      case "halftone":
        return (
          <pattern id={id} width={12} height={12} patternUnits="userSpaceOnUse">
            <circle cx={6} cy={6} r={1.3} fill="currentColor" />
          </pattern>
        );
      case "grid":
        return (
          <pattern id={id} width={16} height={16} patternUnits="userSpaceOnUse">
            <path d="M 16 0 L 0 0 0 16" fill="none" stroke="currentColor" strokeWidth={0.6} />
          </pattern>
        );
      case "hatch":
        return (
          <pattern id={id} width={9} height={9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={9} stroke="currentColor" strokeWidth={0.7} />
          </pattern>
        );
      case "cross":
        return (
          <pattern id={id} width={10} height={10} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M 0 0 L 0 10 M 0 0 L 10 0" fill="none" stroke="currentColor" strokeWidth={0.6} />
          </pattern>
        );
      default:
        return null;
    }
  })();

  if (pattern === "speed") {
    // 집중선: 가운데를 비우고 바깥으로 뻗는 선. 무대 크기에 맞춰 각도만 고르게 나눈다.
    const cx = width / 2;
    const cy = height / 2;
    const reach = Math.hypot(cx, cy);
    const inner = Math.min(width, height) * 0.32;
    const lines = Array.from({ length: 96 }, (_, i) => {
      const a = (i / 96) * Math.PI * 2;
      const start = inner + (i % 3) * 14;
      return `M ${(cx + Math.cos(a) * start).toFixed(1)} ${(cy + Math.sin(a) * start).toFixed(1)} L ${(cx + Math.cos(a) * reach).toFixed(1)} ${(cy + Math.sin(a) * reach).toFixed(1)}`;
    }).join(" ");
    return (
      <svg aria-hidden="true" focusable="false" width={width} height={height} className="absolute inset-0 text-fg opacity-[0.09]">
        <path d={lines} fill="none" stroke="currentColor" strokeWidth={0.8} />
      </svg>
    );
  }

  if (pattern === "gradient") {
    // 그러데이션 톤: 위에서 아래로 망점이 커지는 세 띠.
    const bands = [0.7, 1.2, 1.8];
    return (
      <svg aria-hidden="true" focusable="false" width={width} height={height} className="absolute inset-0 text-fg opacity-[0.1]">
        <defs>
          {bands.map((r, i) => (
            <pattern key={r} id={`${id}-${i}`} width={10} height={10} patternUnits="userSpaceOnUse">
              <circle cx={5} cy={5} r={r} fill="currentColor" />
            </pattern>
          ))}
        </defs>
        {bands.map((r, i) => (
          <rect key={r} x={0} y={(height / bands.length) * i} width={width} height={height / bands.length + 1} fill={`url(#${id}-${i})`} />
        ))}
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" focusable="false" width={width} height={height} className="absolute inset-0 text-fg opacity-[0.1]">
      <defs>{tile}</defs>
      <rect width={width} height={height} fill={`url(#${id})`} />
    </svg>
  );
}

export const PlazaVirtualWorldLayer = memo(function PlazaVirtualWorldLayer({
  world,
  scale,
  activeZone,
  visualMode,
  themeId,
  peers,
  onInteractLandmark,
}: PlazaVirtualWorldLayerProps) {
  const { pc } = usePlazaCopy();
  const theme = useMemo(() => getStageThemeSpec(themeId), [themeId]);
  const landmarks = useMemo(() => computeLandmarkWorldPositions(world, scale), [world, scale]);
  const box = LANDMARK_BOX_PX[world.layout];
  const portrait = world.layout === "portrait";
  const width = world.width * scale;
  const height = world.height * scale;

  return (
    <>
      {visualMode === "studio" ? (
        <div aria-hidden="true" data-plaza-studio-backdrop={theme.id} data-plaza-pattern={theme.pattern} className="pointer-events-none absolute inset-0 overflow-hidden">
          <StageBackdrop pattern={theme.pattern} width={width} height={height} />
        </div>
      ) : null}

      <PlazaFloorPatterns world={world} scale={scale} activeZone={activeZone} />

      {landmarks.map((landmark) => {
        const Icon = PLAZA_LANDMARK_ICONS[landmark.id];
        const label = pc(landmark.labelKey);
        const hint = pc(landmark.hintKey);
        const className = `group absolute left-0 top-0 flex flex-col items-center gap-0.5 ${FOCUS}`;
        const style = {
          width: box.w,
          height: box.h,
          transform: `translate(${Math.round(landmark.x * scale - box.w / 2)}px, ${Math.round(landmark.y * scale - box.h / 2)}px)`,
        };
        const body = (
          <>
            <span aria-hidden="true" className={ICON_BOX}>
              <Icon size={18} strokeWidth={1.5} />
            </span>
            {portrait ? null : (
              <span aria-hidden="true" className={CAPTION}>
                {label}
              </span>
            )}
          </>
        );
        if (landmark.id === "interview-conservatory") {
          return (
            <PlazaStageLink key={landmark.id} href={PLAZA_INTERVIEW_ROOM_HREF} tabIndex={-1} dataLandmark={landmark.id} ariaLabel={`${label} · ${hint}`} title={hint} className={className} style={style}>
              {body}
            </PlazaStageLink>
          );
        }
        return (
          <button
            key={landmark.id}
            type="button"
            tabIndex={-1}
            data-plaza-landmark={landmark.id}
            aria-label={`${label} · ${hint}`}
            title={hint}
            onClick={(event) => {
              event.stopPropagation();
              onInteractLandmark(landmark.id, event.currentTarget);
            }}
            className={className}
            style={style}
          >
            {body}
          </button>
        );
      })}

      {/* 같은 브라우저의 내 다른 탭: 흐린 점선 표지 + "내 다른 탭". 사람으로 그리지 않고 세지 않는다. */}
      {peers.map((tab) => (
        <div
          key={tab.tabId}
          aria-hidden="true"
          data-plaza-other-tab={tab.tabId}
          className="pointer-events-none absolute left-0 top-0 flex flex-col items-center opacity-60"
          style={{ transform: `translate(${Math.round(tab.x * scale - 40)}px, ${Math.round(tab.y * scale - 16)}px)`, width: 80 }}
        >
          <span className="size-8 rounded-full border border-dashed border-fg-3" />
          <span className="mt-0.5 whitespace-nowrap text-xs leading-4 text-fg-3 [paint-order:stroke_fill] [-webkit-text-stroke:2px_var(--color-canvas)]">{pc("hud.otherTab")}</span>
        </div>
      ))}
    </>
  );
});
