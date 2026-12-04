/**
 * 가상 스튜디오 광장 월드 배경 · 4대 상호작용 명소 · 다중 탭 동시 보행 피어 레이어.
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
          className="h-full w-full object-cover opacity-55"
        />
        <div
          className="absolute inset-0 bg-canvas"
          style={{ opacity: theme.scrimOpacity }}
        />
      </div>

      {/* 구역 경계·원고 가이드 무늬 합성 */}
      <PlazaFloorPatterns world={world} scale={scale} activeZone={activeZone} />

      {/* 광장 중앙 교차로 4대 상호작용 명소 */}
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
            className="group absolute left-0 top-0 inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-full border border-accent/60 bg-raised/95 px-2.5 py-1 text-[11px] font-semibold text-fg shadow-[var(--elevation-1)] transition-transform duration-150 hover:scale-[1.03] hover:border-accent motion-reduce:transition-none"
            style={{ transform: `translate(${Math.round(px - 56)}px, ${Math.round(py - 22)}px)` }}
          >
            <Icon aria-hidden="true" size={14} strokeWidth={1.75} className="shrink-0 text-accent" />
            <span className="max-w-28 truncate">{label}</span>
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
