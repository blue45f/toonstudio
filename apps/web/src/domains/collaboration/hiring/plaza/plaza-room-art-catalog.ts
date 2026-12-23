/**
 * 구인 광장 6대 직군 아틀리에 룸 원화 및 핵심 무대 테마 카탈로그.
 * 순수 데이터 모듈로 분리해 React Fast Refresh 경계를 지키며, 모든 문구는 `PLAZA_COPY` 키를 참조한다.
 */

import type { PlazaCopyKey } from "./plaza-copy";
import type { PlazaLandmarkId, PlazaStageThemeId, PlazaZoneId } from "./plaza-types";

export interface PlazaZoneRoomArtSpec {
  readonly zoneId: PlazaZoneId;
  readonly src: string;
  readonly fallbackSrc: string;
  readonly altKey: PlazaCopyKey;
  readonly craftSummaryKey: PlazaCopyKey;
}

export interface PlazaQuickThemePreset {
  readonly id: PlazaStageThemeId;
  readonly copyKey: PlazaCopyKey;
}

const FALLBACK_STAGE_ART = "/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp";

export const PLAZA_ZONE_ROOM_ART: Readonly<Record<PlazaZoneId, PlazaZoneRoomArtSpec>> = Object.freeze({
  "story-directing": {
    zoneId: "story-directing",
    src: "/brand/atelier-plaza-rooms/room-story-directing.webp",
    fallbackSrc: FALLBACK_STAGE_ART,
    altKey: "room.storyAlt",
    craftSummaryKey: "room.storyCraft",
  },
  "character-art": {
    zoneId: "character-art",
    src: "/brand/atelier-plaza-rooms/room-character-art.webp",
    fallbackSrc: FALLBACK_STAGE_ART,
    altKey: "room.characterAlt",
    craftSummaryKey: "room.characterCraft",
  },
  "coloring-vfx": {
    zoneId: "coloring-vfx",
    src: "/brand/atelier-plaza-rooms/room-coloring-vfx.webp",
    fallbackSrc: FALLBACK_STAGE_ART,
    altKey: "room.coloringAlt",
    craftSummaryKey: "room.coloringCraft",
  },
  "bg3d-rigging": {
    zoneId: "bg3d-rigging",
    src: "/brand/atelier-plaza-rooms/room-bg3d-rigging.webp",
    fallbackSrc: FALLBACK_STAGE_ART,
    altKey: "room.bg3dAlt",
    craftSummaryKey: "room.bg3dCraft",
  },
  "lettering-global": {
    zoneId: "lettering-global",
    src: "/brand/atelier-plaza-rooms/room-lettering-global.webp",
    fallbackSrc: FALLBACK_STAGE_ART,
    altKey: "room.letteringAlt",
    craftSummaryKey: "room.letteringCraft",
  },
  "production-ip": {
    zoneId: "production-ip",
    src: "/brand/atelier-plaza-rooms/room-production-ip.webp",
    fallbackSrc: FALLBACK_STAGE_ART,
    altKey: "room.productionAlt",
    craftSummaryKey: "room.productionCraft",
  },
});

/** 상단 무대 분위기 바에 노출하는 4대 핵심 아틀리에 배경 프리셋. */
export const PLAZA_CURATED_STAGE_THEMES: readonly PlazaQuickThemePreset[] = Object.freeze([
  { id: "creator-plaza", copyKey: "topbar.themeCourtyard" },
  { id: "hanok-atelier", copyKey: "topbar.themeHanok" },
  { id: "sunset-rooftop", copyKey: "topbar.themeSunset" },
  { id: "seoul-editorial", copyKey: "topbar.themeEditorial" },
]);

/** 광장 중앙 회랑 4대 건축 명소 미니어처 원화(CSS background-image 전용). */
export const PLAZA_LANDMARK_ART_URLS: Readonly<Record<PlazaLandmarkId, string>> = Object.freeze({
  "inspiration-fountain": "/brand/atelier-plaza-landmarks/landmark-recruit-fountain.webp",
  "campfire-coffee": "/brand/atelier-plaza-landmarks/landmark-talk-cafe.webp",
  "fortune-capsule": "/brand/atelier-plaza-landmarks/landmark-brief-kiosk.webp",
  "interview-conservatory": "/brand/atelier-plaza-landmarks/landmark-interview-conservatory.webp",
});
