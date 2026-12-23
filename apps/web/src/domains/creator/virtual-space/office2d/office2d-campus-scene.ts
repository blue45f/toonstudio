import {
  CAMPUS_BOARDWALKS,
  CAMPUS_COMMONS_RECT,
  CAMPUS_DRESSING,
  CAMPUS_OBJECTS,
  CAMPUS_PATHS,
  CAMPUS_SHORE,
  CAMPUS_TILE,
  CAMPUS_WATER,
  CAMPUS_ZONES,
  type StudioCampusObjectKind,
  type StudioCampusZoneBlueprint,
} from "../studio-virtual-space-campus-blueprint";
import {
  STUDIO_VIRTUAL_CAMPUS_WORLD_ID,
  studioCampusWallSegments,
  studioVirtualCampusZoneMeta,
} from "../studio-virtual-space-campus-world";
import {
  studioWorldCollisionRects,
  studioWorldInteractions,
  studioWorldPortals,
  type StudioVirtualSpaceWorldManifest,
} from "../studio-virtual-space-world-manifest";
import type { StudioSpaceThemeKey } from "../studio-virtual-space-theme";
import type { ToonHqFloor } from "./hq/toon-hq-blueprint";
import type { Office2dCanvas2D } from "./office2d-procedural-art";
import type { Office2dDrawable } from "./office2d-renderer";
import { office2dThemeRoomAccent } from "./office2d-theme-tint";
import type {
  Office2dFloorRegion,
  Office2dLight,
  Office2dRoomLabel,
  Office2dScene,
  Office2dSceneObject,
  Office2dWall,
  Office2dWallDecor,
} from "./office2d-scene";
import { OFFICE2D_SPRITE_SPECS, type Office2dSpriteKey } from "./office2d-sprite-catalog";

export const CAMPUS_SPACE_ART_V16_SLOTS = Object.freeze({
  skyport: "/assets/virtual-studio/studio-art-v16/spaces/space-skyport-atrium.webp",
  creatorPlaza: "/assets/virtual-studio/studio-art-v16/spaces/space-creator-plaza.webp",
  campusCommons: "/assets/virtual-studio/studio-art-v16/spaces/space-campus-walkway.webp",
  soundproofMeeting: "/assets/virtual-studio/studio-art-v16/spaces/space-soundproof-meeting.webp",
});

export const CAMPUS_MURAL_SLOTS: Readonly<Record<string, { readonly url: string; readonly accent: string; readonly labelKo: string }>> = {
  skyport: { url: CAMPUS_SPACE_ART_V16_SLOTS.skyport, accent: "#1f4435", labelKo: "스카이포트 아트리움" },
  "team-meeting": { url: CAMPUS_SPACE_ART_V16_SLOTS.soundproofMeeting, accent: "#0284c7", labelKo: "방음 리뷰 회의실" },
  "creator-plaza": { url: CAMPUS_SPACE_ART_V16_SLOTS.creatorPlaza, accent: "#b45309", labelKo: "크리에이터 광장" },
  "campus-commons": { url: CAMPUS_SPACE_ART_V16_SLOTS.campusCommons, accent: "#15803d", labelKo: "캠퍼스 산책로" },
};

export function paintCampusFloorMedallions(
  ctx: Office2dCanvas2D,
  originX: number,
  originY: number,
  chunkSize: number,
  getImage: (url: string) => Office2dDrawable | null,
  spaceTheme?: StudioSpaceThemeKey | null,
): void {
  const medallions = [
    { x: 448, y: 468, rx: 148, ry: 72, slot: CAMPUS_MURAL_SLOTS.skyport! },
    { x: 1472, y: 1170, rx: 196, ry: 98, slot: CAMPUS_MURAL_SLOTS["creator-plaza"]! },
    { x: 448, y: 1138, rx: 138, ry: 68, slot: CAMPUS_MURAL_SLOTS["team-meeting"]! },
    { x: 1600, y: 740, rx: 152, ry: 44, slot: CAMPUS_MURAL_SLOTS["campus-commons"]! },
  ];
  for (const med of medallions) {
    if (
      med.x + med.rx < originX || med.x - med.rx > originX + chunkSize
      || med.y + med.ry < originY || med.y - med.ry > originY + chunkSize
    ) {
      continue;
    }
    const accent = office2dThemeRoomAccent(spaceTheme, med.slot.accent);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(med.x, med.y, med.rx, med.ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.08;
    ctx.fill();
    const img = getImage(med.slot.url);
    if (img) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(img, med.x - med.rx, med.y - med.ry, med.rx * 2, med.ry * 2);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.ellipse(med.x, med.y, med.rx - 10, med.ry - 6, 0, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
}

export function isCampusOffice2dManifest(manifest: StudioVirtualSpaceWorldManifest): boolean {
  return (
    manifest.id === STUDIO_VIRTUAL_CAMPUS_WORLD_ID
    || manifest.id === `${STUDIO_VIRTUAL_CAMPUS_WORLD_ID}-personal`
  );
}

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function campusZoneFloorKind(zone: StudioCampusZoneBlueprint): ToonHqFloor {
  switch (zone.roomId) {
    case "skyport":
      return "terrazzo";
    case "personal-atelier":
      return "oak";
    case "story-lab":
      return "herringbone";
    case "creator-cafe":
      return "walnut";
    case "team-meeting":
      return "carpet-navy";
    case "creator-plaza":
      return "tile-cream";
    case "event-stage":
      return "carpet-navy";
    case "arcade":
      return "cork";
    case "beach":
      return "oak";
    case "review-gallery":
      return "concrete";
    default:
      return "tile-cream";
  }
}

function toHexTone(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

function spriteForCampusObjectKind(kind: StudioCampusObjectKind): Office2dSpriteKey {
  switch (kind) {
    case "reception":
      return "reception-desk";
    case "green-screen":
    case "stage-screen":
    case "billboard":
      return "review-screen";
    case "camera":
    case "softbox":
    case "street-lamp":
      return "floor-lamp";
    case "whiteboard":
      return "storyboard-wall";
    case "cafe-counter":
      return "espresso-bar";
    case "cafe-table":
      return "table-round";
    case "meeting-table":
      return "table-conference";
    case "stage":
      return "kanban-board";
    case "speaker":
    case "arcade-cabinet":
    case "arcade-claw":
      return "dj-turntable";
    case "seat-row":
    case "lounger":
      return "sofa";
    case "frame":
    case "wall-poster":
      return "poster";
    case "gate-plate":
    case "area-sign":
      return "pinboard";
    case "boat":
    case "railing":
      return "partition";
    case "desk-monitor":
      return "desk-3d";
    case "vending-machine":
      return "vending-machine";
    case "water-cooler":
      return "water-cooler";
    case "wall-clock":
      return "wall-clock";
    case "neon-sign":
      return "neon-balloon";
    case "phone-booth":
      return "focus-booth";
  }
}

function spriteForDressingFrame(atlas: "landmarks" | "furniture", frame: number): Office2dSpriteKey | null {
  if (atlas === "furniture") {
    switch (frame) {
      case 0:
      case 1:
        return "plant-olive";
      case 2:
      case 15:
        return "sofa";
      case 3:
        return "floor-lamp";
      case 4:
        return "neon-balloon";
      case 5:
        return "coffee-machine";
      case 6:
      case 10:
        return "table-round";
      case 8:
        return "rug-rect";
      case 9:
      case 14:
        return "pinboard";
      case 12:
        return "desk-artist";
      case 13:
        return "bookshelf";
      default:
        return null;
    }
  }
  switch (frame) {
    case 7:
      return "rug-round";
    case 8:
    case 9:
      return "plant-monstera";
    case 10:
      return "sofa";
    case 14:
      return "desk-inking";
    default:
      return null;
  }
}

function nearestInteractionId(
  interactions: ReturnType<typeof studioWorldInteractions>,
  x: number,
  y: number,
  maxDist = 110,
): string | null {
  let bestId: string | null = null;
  let bestDist = maxDist;
  for (const interaction of interactions) {
    const d = Math.hypot(interaction.point.x - x, interaction.point.y - y);
    if (d <= bestDist) {
      bestDist = d;
      bestId = interaction.id;
    }
  }
  return bestId;
}

/**
 * 공중섬 캠퍼스(skyport, creator-plaza, campus-commons, team-meeting 등)를
 * 흐린 배경 확대 대신 실제 벽·문·바닥·가구·조명이 있는 물리 2D 장면으로 조립한다.
 */
export function buildCampusOffice2dScene(manifest: StudioVirtualSpaceWorldManifest): Office2dScene {
  const interactions = studioWorldInteractions(manifest);
  const floors: Office2dFloorRegion[] = [];

  floors.push(Object.freeze({
    id: "campus-commons-ground",
    x: CAMPUS_COMMONS_RECT.x,
    y: CAMPUS_COMMONS_RECT.y,
    width: CAMPUS_COMMONS_RECT.width,
    height: CAMPUS_COMMONS_RECT.height,
    floor: "carpet-sage",
    seed: hashSeed("campus-commons-ground"),
  }));

  CAMPUS_PATHS.forEach((tileRect, idx) => {
    floors.push(Object.freeze({
      id: `campus-walkway-${idx}`,
      x: tileRect.column * CAMPUS_TILE,
      y: tileRect.row * CAMPUS_TILE,
      width: tileRect.width * CAMPUS_TILE,
      height: tileRect.height * CAMPUS_TILE,
      floor: "tile-cream",
      seed: hashSeed(`campus-walkway-${idx}`),
    }));
  });

  CAMPUS_SHORE.forEach((tileRect, idx) => {
    floors.push(Object.freeze({
      id: `campus-shore-${idx}`,
      x: tileRect.column * CAMPUS_TILE,
      y: tileRect.row * CAMPUS_TILE,
      width: tileRect.width * CAMPUS_TILE,
      height: tileRect.height * CAMPUS_TILE,
      floor: "cork",
      seed: hashSeed(`campus-shore-${idx}`),
    }));
  });

  CAMPUS_WATER.forEach((tileRect, idx) => {
    floors.push(Object.freeze({
      id: `campus-water-${idx}`,
      x: tileRect.column * CAMPUS_TILE,
      y: tileRect.row * CAMPUS_TILE,
      width: tileRect.width * CAMPUS_TILE,
      height: tileRect.height * CAMPUS_TILE,
      floor: "carpet-navy",
      seed: hashSeed(`campus-water-${idx}`),
    }));
  });

  CAMPUS_BOARDWALKS.forEach((tileRect, idx) => {
    floors.push(Object.freeze({
      id: `campus-boardwalk-${idx}`,
      x: tileRect.column * CAMPUS_TILE,
      y: tileRect.row * CAMPUS_TILE,
      width: tileRect.width * CAMPUS_TILE,
      height: tileRect.height * CAMPUS_TILE,
      floor: "oak",
      seed: hashSeed(`campus-boardwalk-${idx}`),
    }));
  });

  for (const zone of CAMPUS_ZONES) {
    floors.push(Object.freeze({
      id: zone.roomId,
      x: zone.tiles.column * CAMPUS_TILE,
      y: zone.tiles.row * CAMPUS_TILE,
      width: zone.tiles.width * CAMPUS_TILE,
      height: zone.tiles.height * CAMPUS_TILE,
      floor: campusZoneFloorKind(zone),
      seed: hashSeed(zone.roomId),
    }));
  }

  const walls: Office2dWall[] = [];
  for (const zone of CAMPUS_ZONES) {
    const meta = studioVirtualCampusZoneMeta(zone.roomId);
    const segments = studioCampusWallSegments(zone);
    const northSegments = segments.filter((seg) => seg.side === "north");
    const widestNorth = northSegments.slice().sort((a, b) => b.rect.width - a.rect.width)[0] ?? null;

    for (const seg of segments) {
      const decor: Office2dWallDecor[] = [];
      const attachSign = widestNorth === seg && meta !== null;
      if (seg.side === "north" && seg.rect.width >= 200) {
        decor.push(Object.freeze({
          id: `${seg.zoneId}-win-${seg.rect.x}`,
          sprite: "window",
          x: seg.rect.x + Math.min(82, seg.rect.width * 0.25),
          width: 68,
        }));
      }
      walls.push(Object.freeze({
        id: `${seg.zoneId}-${seg.side}-${seg.rect.x}-${seg.rect.y}`,
        roomId: seg.zoneId,
        side: seg.side,
        x: seg.rect.x,
        y: seg.rect.y,
        width: seg.rect.width,
        height: seg.rect.height,
        tone: toHexTone(zone.wallTint),
        decor: Object.freeze(decor),
        ...(attachSign && meta
          ? {
              signKo: meta.labelKo,
              signEn: meta.labelEn,
              signX: seg.rect.x + seg.rect.width / 2,
            }
          : {}),
      }));
    }
  }

  const objects: Office2dSceneObject[] = [];
  for (const obj of CAMPUS_OBJECTS) {
    if (obj.wallMounted) continue;
    const sprite = spriteForCampusObjectKind(obj.kind);
    const interactionId = nearestInteractionId(interactions, obj.x, obj.y, 95);
    objects.push(Object.freeze({
      id: obj.id,
      sprite,
      x: obj.x,
      y: obj.y,
      width: obj.width,
      height: obj.height,
      layer: obj.kind === "railing" ? "floor" as const : "y-sort" as const,
      footprint: obj.collider ?? null,
      interactionId,
      glow: obj.kind === "street-lamp" ? { color: "#ffd88a", radius: 135, offsetY: 20 } : null,
      flip: false,
      tone: OFFICE2D_SPRITE_SPECS[sprite].tone,
    }));
  }

  for (const dress of CAMPUS_DRESSING) {
    if (dress.depth !== undefined && dress.depth < -100) continue;
    const sprite = spriteForDressingFrame(dress.atlas, dress.frame);
    if (!sprite) continue;
    const interactionId = dress.id === "plaza-globe-fountain"
      ? "campus-creator-fountain"
      : dress.id === "studio-drawing-desk"
        ? "campus-personal-atelier-drawing-desk"
        : null;
    const isFloor = OFFICE2D_SPRITE_SPECS[sprite].family === "rug";
    objects.push(Object.freeze({
      id: `dress-${dress.id}`,
      sprite,
      x: dress.x,
      y: dress.y,
      width: dress.width,
      height: dress.height,
      layer: isFloor ? "floor" as const : "y-sort" as const,
      footprint: null,
      interactionId,
      glow: sprite === "floor-lamp" ? { color: "#ffe09a", radius: 120, offsetY: 16 } : null,
      flip: false,
      tone: OFFICE2D_SPRITE_SPECS[sprite].tone,
    }));
  }

  const lights: Office2dLight[] = [
    { id: "light-skyport-atrium", x: 448, y: 420, radius: 260, color: "#fff2d6", kind: "window" },
    { id: "light-plaza-fountain", x: 1472, y: 1150, radius: 320, color: "#ffe7b5", kind: "lamp" },
    { id: "light-talk-room", x: 448, y: 1120, radius: 220, color: "#ffd9a8", kind: "lamp" },
    { id: "light-cafe", x: 2690, y: 440, radius: 240, color: "#ffd39c", kind: "lamp" },
    { id: "light-studio", x: 1216, y: 460, radius: 220, color: "#e6f5ff", kind: "screen" },
  ];

  const rooms: Office2dRoomLabel[] = manifest.rooms.map((room, index) => {
    const tones = ["#f4ebdc", "#e8efe3", "#eae4f2", "#f6ebdf", "#e3edf3"] as const;
    return Object.freeze({
      id: room.id,
      labelKo: room.labelKo,
      labelEn: room.labelEn,
      rect: Object.freeze({ x: room.x, y: room.y, width: room.width, height: room.height }),
      ambient: tones[index % tones.length] ?? "#f4ebdc",
      pipelineStep: null,
    });
  });

  return Object.freeze({
    kind: "campus",
    width: manifest.width,
    height: manifest.height,
    backgroundUrl: null,
    floors: Object.freeze(floors),
    walls: Object.freeze(walls),
    objects: Object.freeze(objects),
    seats: Object.freeze((manifest.interactionSlots ?? []).map((slot) => Object.freeze({
      id: slot.id,
      anchor: slot.anchorPoint,
      attach: slot.seatAttachmentPoint ?? slot.anchorPoint,
      facing: slot.facing,
      chair: slot.facing === "up" ? "chair-back" : "chair-front",
    }))),
    lights: Object.freeze(lights),
    rooms: Object.freeze(rooms),
    physicsProps: Object.freeze([]),
    staticColliders: studioWorldCollisionRects(manifest),
    portals: Object.freeze(studioWorldPortals(manifest).map((portal) => Object.freeze({
      id: portal.id,
      point: portal.point,
      radius: portal.radius,
    }))),
  });
}
