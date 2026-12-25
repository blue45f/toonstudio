/**
 * 광장 세계 바닥 아래층: 캐릭터 보기의 2.5D 아틀리에 원화 바탕(CSS background-image) · 원고 재료 패턴 · 6구역 건축·가구·채광 SVG · 4대 건축 미니어처 명소 · 내 다른 탭 표지.
 * - 원고 도면 보기에서는 건축 장식과 원화 없이 순수 원고 칸 무늬와 단색 아이콘 명소만 그린다.
 * - `<img>` 태그를 두지 않고 순수 CSS 배경과 인라인 SVG로만 그려 무대 DOM 경량성과 정직성 계약을 지킨다.
 * - 명소는 칸 사이 세로 길 위(자리 격자·간판·출발점과 겹치지 않는 곳)에 놓으며 키보드는 상태 줄 [⋯] 메뉴로 닿는다.
 */

import { memo, useId, useMemo } from "react";

import { usePlazaCopy } from "../plaza-copy";
import { PLAZA_LANDMARK_ART_URLS, PLAZA_ZONE_ROOM_ART } from "../plaza-room-art-catalog";
import { PlazaFloorPatterns } from "../floor/PlazaFloorPatterns";
import { PlazaZoneArchitectureSvg } from "../floor/PlazaZoneArchitectureSvg";
import type { PlazaArchitectureSeatPoint } from "../floor/PlazaZoneArchitectureSvg";
import type { FloorWorld } from "../floor/plaza-floor-world";
import type { PlazaLandmarkId, PlazaLightingId, PlazaStageThemeId, PlazaVisualMode, PlazaZoneId } from "../plaza-types";

import { PlazaLandmarkMiniatureSvg } from "./PlazaLandmarkMiniatureSvg";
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
  readonly lightingId?: PlazaLightingId;
  readonly seats?: readonly PlazaArchitectureSeatPoint[];
  /** 같은 브라우저의 내 다른 탭(사람이 아니다). */
  readonly peers: readonly PlazaOtherTab[];
  /** 받기만 한다. 다른 탭은 말을 주고받지 않는다. */
  readonly speechBySpeaker?: ReadonlyMap<string, { readonly text: string; readonly expiresAtMs: number }>;
  readonly onInteractLandmark: (id: PlazaLandmarkId, origin?: Element | null) => void;
}

/** 테마별 2.5D 아틀리에 원화 배경 매핑(CSS background-image 전용 · `PLAZA_STAGE_THEMES` 순수 패턴 카탈로그와 분리). */
const STAGE_THEME_BACKDROP_URLS: Readonly<Record<PlazaStageThemeId, string>> = Object.freeze({
  "creator-plaza": "/brand/atelier-plaza-stage/plaza-courtyard-day.webp",
  "seoul-editorial": "/brand/atelier-plaza-stage/plaza-seoul-editorial.webp",
  "cyber-neon": "/brand/atelier-plaza-stage/plaza-sky-atrium.webp",
  "hanok-atelier": "/brand/atelier-plaza-stage/plaza-hanok-garden.webp",
  "romance-conservatory": "/brand/atelier-plaza-stage/plaza-romance-conservatory.webp",
  "sunset-rooftop": "/brand/atelier-plaza-stage/plaza-sunset-terrace.webp",
});

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const ICON_BOX = "relative inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-[var(--site-control-radius,0.625rem)] border border-line-strong bg-canvas text-fg-2 transition-colors duration-150 group-hover:border-accent group-hover:bg-card group-hover:text-fg group-hover:ring-2 group-hover:ring-accent/30 motion-reduce:transition-none";
const CAPTION = "shrink-0 max-w-[92px] truncate rounded-md border border-line-strong bg-raised px-2 py-0.5 text-[11px] font-semibold leading-4 text-fg transition-colors duration-150 group-hover:border-accent group-hover:bg-accent-soft group-hover:text-fg motion-reduce:transition-none";

const LIGHTING_MURAL_FILTER: Readonly<Record<PlazaLightingId, string>> = Object.freeze({
  daylight: "brightness(1.02) saturate(1.04)",
  golden: "sepia(0.18) saturate(1.18) brightness(0.98)",
  night: "brightness(0.76) contrast(1.08) saturate(0.94)",
});

const LIGHTING_OVERLAY_GRADIENT: Readonly<Record<PlazaLightingId, string | null>> = Object.freeze({
  daylight: null,
  golden:
    "linear-gradient(135deg, color-mix(in oklch, var(--color-warn) 24%, transparent) 0%, color-mix(in oklch, var(--color-accent) 12%, transparent) 48%, transparent 100%)",
  night:
    "linear-gradient(180deg, color-mix(in oklch, var(--color-cool) 24%, var(--color-scrim) 22%) 0%, color-mix(in oklch, var(--color-cool) 18%, var(--color-scrim) 32%) 100%)",
});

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
  lightingId = "daylight",
  seats,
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
  const isStudio = visualMode === "studio";
  const backdropUrl = STAGE_THEME_BACKDROP_URLS[theme.id];
  const lightingOverlay = LIGHTING_OVERLAY_GRADIENT[lightingId];
  const roomEdgeScrim =
    lightingId === "night"
      ? "radial-gradient(ellipse at center, transparent 52%, color-mix(in oklch, var(--color-cool) 20%, var(--color-scrim) 44%) 100%), linear-gradient(180deg, color-mix(in oklch, var(--color-cool) 24%, var(--color-scrim) 36%) 0%, transparent 30%, transparent 72%, color-mix(in oklch, var(--color-cool) 18%, var(--color-scrim) 44%) 100%)"
      : "radial-gradient(ellipse at center, transparent 54%, color-mix(in oklch, var(--color-canvas) 56%, var(--color-warn) 10%) 100%), linear-gradient(180deg, color-mix(in oklch, var(--color-canvas) 62%, transparent) 0%, transparent 28%, transparent 74%, color-mix(in oklch, var(--color-canvas) 52%, transparent) 100%)";

  return (
    <>
      {isStudio ? (
        <div
          aria-hidden="true"
          data-plaza-studio-backdrop={theme.id}
          data-plaza-pattern={theme.pattern}
          data-plaza-lighting={lightingId}
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div
            className="absolute inset-0 bg-cover bg-center opacity-[0.58] [forced-colors:hidden]"
            style={{ backgroundImage: `url('${backdropUrl}')`, filter: LIGHTING_MURAL_FILTER[lightingId] }}
          />
          {world.zones.map((zone) => {
            const roomArt = PLAZA_ZONE_ROOM_ART[zone.id];
            const active = zone.id === activeZone;
            return (
              <div
                key={`room-mural-${zone.id}`}
                data-plaza-room-mural={zone.id}
                className={`absolute overflow-hidden rounded-[10px] bg-cover bg-center transition-opacity duration-200 motion-reduce:transition-none [forced-colors:hidden] ${
                  active ? "opacity-[0.90]" : "opacity-[0.72]"
                }`}
                style={{
                  left: Math.round(zone.rect.x * scale) + 2,
                  top: Math.round(zone.rect.y * scale) + 2,
                  width: Math.max(0, Math.round(zone.rect.w * scale) - 4),
                  height: Math.max(0, Math.round(zone.rect.h * scale) - 4),
                  backgroundImage: `url('${roomArt.src}')`,
                  filter: LIGHTING_MURAL_FILTER[lightingId],
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{ backgroundImage: roomEdgeScrim }}
                />
              </div>
            );
          })}
          {lightingOverlay ? (
            <div
              data-plaza-lighting-overlay={lightingId}
              className="pointer-events-none absolute inset-0 [forced-colors:hidden]"
              style={{ backgroundImage: lightingOverlay }}
            />
          ) : null}
          <StageBackdrop pattern={theme.pattern} width={width} height={height} />
        </div>
      ) : null}

      <PlazaFloorPatterns world={world} scale={scale} activeZone={activeZone} translucent={isStudio} />

      <PlazaZoneArchitectureSvg
        world={world}
        scale={scale}
        activeZone={activeZone}
        visualMode={visualMode}
        themeId={theme.id}
        lightingId={lightingId}
        seats={seats}
        landmarkPoints={landmarks}
      />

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
        const landmarkArtUrl = PLAZA_LANDMARK_ART_URLS[landmark.id];
        const body = (
          <>
            <span aria-hidden="true" className={ICON_BOX}>
              {isStudio ? (
                <>
                  <span
                    data-plaza-landmark-art={landmark.id}
                    className="absolute inset-0 bg-cover bg-center [forced-colors:hidden]"
                    style={{ backgroundImage: `url('${landmarkArtUrl}')` }}
                  />
                  <span className="hidden [forced-colors:inline]">
                    <PlazaLandmarkMiniatureSvg id={landmark.id} />
                  </span>
                </>
              ) : (
                <Icon size={18} strokeWidth={1.5} />
              )}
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

      {/* 같은 브라우저의 내 다른 탭: 흐린 점선 표지 + 불투명 고대비 "내 다른 탭" 배지. 사람으로 그리지 않고 세지 않는다. */}
      {peers.map((tab) => (
        <div
          key={tab.tabId}
          aria-hidden="true"
          data-plaza-other-tab={tab.tabId}
          className="pointer-events-none absolute left-0 top-0 flex flex-col items-center"
          style={{ transform: `translate(${Math.round(tab.x * scale - 40)}px, ${Math.round(tab.y * scale - 16)}px)`, width: 80 }}
        >
          <span className="size-8 rounded-full border border-dashed border-fg-3 opacity-60" />
          <span className="mt-0.5 whitespace-nowrap rounded-md border border-line-strong bg-canvas px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-fg">{pc("hud.otherTab")}</span>
        </div>
      ))}
    </>
  );
});
