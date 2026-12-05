/**
 * 가상 스튜디오 광장 월드 배경 · 4대 상호작용 명소(앰비언트 오라 VFX 포함) · 다중 탭 동시 보행 피어 레이어.
 * `visualMode === "blueprint"`일 때는 원고 도면 무늬만 그리고,
 * `"studio"`일 때는 검증된 가상 스튜디오 일러스트 배경과 중앙 광장 명소·동시 보행 아바타를 함께 그린다.
 */

import { Coffee, DoorOpen, Dices, Sparkles } from "lucide-react";
import { memo, useMemo } from "react";

import { usePlazaCopy } from "../plaza-copy";
import { PlazaFloorPatterns } from "../floor/PlazaFloorPatterns";
import type { FloorWorld } from "../floor/plaza-floor-world";
import type {
  PlazaLandmarkId,
  PlazaStageThemeId,
  PlazaVisualMode,
  PlazaZoneId,
} from "../plaza-types";

import { PlazaAvatarFigure } from "./PlazaAvatarFigure";
import {
  computeLandmarkWorldPositions,
  getStageThemeSpec,
  type LiveWalkingPeer,
} from "./plaza-avatar-catalog";

export interface PlazaVirtualWorldLayerProps {
  readonly world: FloorWorld;
  readonly scale: number;
  readonly activeZone: PlazaZoneId | null;
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly peers: readonly LiveWalkingPeer[];
  readonly speechBySpeaker: ReadonlyMap<string, { readonly text: string; readonly expiresAtMs: number }>;
  readonly onInteractLandmark: (id: PlazaLandmarkId) => void;
}

const LANDMARK_ICONS = {
  "inspiration-fountain": Sparkles,
  "campfire-coffee": Coffee,
  "fortune-capsule": Dices,
  "interview-conservatory": DoorOpen,
} as const;

function LandmarkAmbientSvg({ id }: { readonly id: PlazaLandmarkId }) {
  switch (id) {
    case "inspiration-fountain":
      return (
        <svg aria-hidden="true" focusable="false" width={116} height={76} viewBox="0 0 116 76" className="pointer-events-none absolute -top-4 left-1/2 -translate-x-1/2">
          <ellipse cx={58} cy={42} rx={48} ry={22} strokeWidth={1.2} strokeDasharray="4 4" style={{ fill: "color-mix(in oklch, var(--color-cool) 14%, transparent)", stroke: "var(--color-cool)" }} />
          <ellipse cx={58} cy={42} rx={30} ry={13} strokeWidth={1} style={{ fill: "color-mix(in oklch, var(--color-accent) 16%, transparent)", stroke: "var(--color-accent)" }} />
          <circle cx={24} cy={22} r={2.2} className="motion-safe:animate-pulse" style={{ fill: "var(--color-accent)" }} />
          <circle cx={92} cy={26} r={2} className="motion-safe:animate-pulse" style={{ fill: "var(--color-good)" }} />
          <circle cx={58} cy={12} r={2.4} className="motion-safe:animate-pulse" style={{ fill: "var(--color-warn)" }} />
        </svg>
      );
    case "campfire-coffee":
      return (
        <svg aria-hidden="true" focusable="false" width={96} height={68} viewBox="0 0 96 68" className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2">
          <ellipse cx={48} cy={40} rx={36} ry={16} strokeWidth={1.1} style={{ fill: "color-mix(in oklch, var(--color-warn) 16%, transparent)", stroke: "var(--color-warn)" }} />
          <path d="M 38 22 Q 35 12 40 6 M 56 22 Q 53 12 58 6" strokeWidth={1.3} strokeLinecap="round" className="motion-safe:animate-pulse" style={{ fill: "none", stroke: "var(--color-warn)" }} />
        </svg>
      );
    case "fortune-capsule":
      return (
        <svg aria-hidden="true" focusable="false" width={96} height={68} viewBox="0 0 96 68" className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2">
          <ellipse cx={48} cy={38} rx={34} ry={15} strokeWidth={1.1} strokeDasharray="3 3" style={{ fill: "color-mix(in oklch, var(--color-accent) 14%, transparent)", stroke: "var(--color-accent)" }} />
          <polygon points="48,6 50,12 56,12 51,15.5 53,21 48,17.5 43,21 45,15.5 40,12 46,12" className="motion-safe:animate-pulse" style={{ fill: "var(--color-warn)" }} />
        </svg>
      );
    case "interview-conservatory":
      return (
        <svg aria-hidden="true" focusable="false" width={104} height={68} viewBox="0 0 104 68" className="pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2">
          <rect x={14} y={20} width={76} height={36} rx={18} strokeWidth={1.1} style={{ fill: "color-mix(in oklch, var(--color-good) 14%, transparent)", stroke: "var(--color-good)" }} />
        </svg>
      );
    default:
      return null;
  }
}

export const PlazaVirtualWorldLayer = memo(function PlazaVirtualWorldLayer({
  world,
  scale,
  activeZone,
  visualMode,
  themeId,
  peers,
  speechBySpeaker,
  onInteractLandmark,
}: PlazaVirtualWorldLayerProps) {
  const { pc } = usePlazaCopy();
  const theme = useMemo(() => getStageThemeSpec(themeId), [themeId]);
  const landmarks = useMemo(() => computeLandmarkWorldPositions(world), [world]);

  if (visualMode === "blueprint") {
    return <PlazaFloorPatterns world={world} scale={scale} activeZone={activeZone} />;
  }

  return (
    <>
      {/* 가상 스튜디오 일러스트 배경 + 가독성 대비 보호 스크림 */}
      <div
        aria-hidden="true"
        data-plaza-studio-backdrop={theme.id}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <img
          src={theme.assetUrl}
          alt=""
          loading="eager"
          decoding="async"
          className="h-full w-full object-cover opacity-58"
        />
        <div
          className="absolute inset-0 bg-canvas"
          style={{ opacity: theme.scrimOpacity }}
        />
      </div>

      {/* 구역 경계·원고 가이드 무늬 합성 */}
      <PlazaFloorPatterns world={world} scale={scale} activeZone={activeZone} />

      {/* 광장 중앙 교차로 4대 상호작용 명소 + 앰비언트 오라 */}
      {landmarks.map((landmark) => {
        const Icon = LANDMARK_ICONS[landmark.id];
        const px = landmark.x * scale;
        const py = landmark.y * scale;
        const label = pc(landmark.labelKey);
        const hint = pc(landmark.hintKey);
        return (
          <button
            key={landmark.id}
            type="button"
            tabIndex={-1}
            data-plaza-landmark={landmark.id}
            aria-label={`${label} · ${hint}`}
            title={`${label} · ${hint}`}
            onClick={(event) => {
              event.stopPropagation();
              onInteractLandmark(landmark.id);
            }}
            className="group absolute left-0 top-0 inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-full border border-accent/65 bg-raised/95 px-3 py-1 text-[11px] font-semibold text-fg shadow-[var(--elevation-1)] transition-transform duration-150 hover:scale-[1.04] hover:border-accent motion-reduce:transition-none"
            style={{ transform: `translate(${Math.round(px - 58)}px, ${Math.round(py - 22)}px)` }}
          >
            <LandmarkAmbientSvg id={landmark.id} />
            <Icon aria-hidden="true" size={14} strokeWidth={1.75} className="relative shrink-0 text-accent" />
            <span className="relative max-w-28 truncate">{label}</span>
          </button>
        );
      })}

      {/* 다중 탭 실시간 동시 보행 피어 아바타 */}
      {peers.map((peer) => {
        const px = peer.x * scale;
        const py = peer.y * scale;
        const bubble = speechBySpeaker.get(peer.peerId) ?? speechBySpeaker.get(peer.name.trim().toLowerCase());
        return (
          <div
            key={peer.peerId}
            aria-hidden="true"
            data-plaza-live-peer={peer.peerId}
            className="pointer-events-none absolute left-0 top-0 z-[4] flex flex-col items-center"
            style={{ transform: `translate(${Math.round(px - 24)}px, ${Math.round(py - 28)}px)` }}
          >
            {bubble ? (
              <span
                data-plaza-speech-bubble="peer"
                data-user-content="true"
                className="mb-1 max-w-44 truncate rounded-xl border border-accent bg-raised px-2.5 py-1 text-[11px] font-medium text-fg shadow-[var(--elevation-1)]"
              >
                {bubble.text}
              </span>
            ) : peer.headline ? (
              <span
                data-user-content="true"
                className="mb-0.5 max-w-36 truncate rounded-md border border-line-strong bg-canvas/95 px-1.5 py-0.5 text-[10px] font-medium text-fg-2"
              >
                {peer.headline}
              </span>
            ) : null}
            <PlazaAvatarFigure
              archetypeId={peer.archetypeId}
              facing={peer.facing}
              moving
              emoteId={peer.emoteId ?? null}
              kind="peer"
              size={46}
            />
            <span
              data-user-content="true"
              className="mt-0.5 max-w-24 truncate rounded bg-canvas/90 px-1.5 text-[11px] font-medium text-fg"
            >
              {peer.name}
            </span>
          </div>
        );
      })}
    </>
  );
});
