/**
 * 구인 광장 6대 직군 아틀리에 룸 원화 및 중앙 회랑 명소 원화 카탈로그.
 * 순수 데이터 모듈로 분리해 React Fast Refresh 경계를 지키며, 모든 문구는 `PLAZA_COPY` 키를 참조한다.
 */

import type { PlazaCopyKey } from "./plaza-copy";
import type { PlazaLandmarkId, PlazaZoneId } from "./plaza-types";

export interface PlazaZoneRoomArtSpec {
  readonly zoneId: PlazaZoneId;
  readonly src: string;
  readonly fallbackSrc: string;
  readonly altKey: PlazaCopyKey;
  readonly craftSummaryKey: PlazaCopyKey;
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

/** 광장 중앙 회랑 4대 건축 명소 미니어처 원화(CSS background-image 전용). */
export const PLAZA_LANDMARK_ART_URLS: Readonly<Record<PlazaLandmarkId, string>> = Object.freeze({
  "inspiration-fountain": "/brand/atelier-plaza-landmarks/landmark-recruit-fountain.webp",
  "campfire-coffee": "/brand/atelier-plaza-landmarks/landmark-talk-cafe.webp",
  "fortune-capsule": "/brand/atelier-plaza-landmarks/landmark-brief-kiosk.webp",
  "interview-conservatory": "/brand/atelier-plaza-landmarks/landmark-interview-conservatory.webp",
});
