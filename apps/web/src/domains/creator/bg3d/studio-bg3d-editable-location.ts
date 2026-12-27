import type { StudioAsset3dIsometricDioramaEntry } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { uid } from "../workspace/studio-id";
import { createStudioBg3dLocationDrawing, type StudioBg3dLocationDrawing } from "./studio-bg3d-location-drawing";
import { drawStudioBg3dNeighborhood } from "./studio-bg3d-neighborhood-sets";
import { drawConcert, drawGym, drawSubwayCar } from "./studio-bg3d-public-interiors";
import { studioBg3dRoomAnchorX, type StudioBg3dRoomBuildPlan } from "./studio-bg3d-room-builder";
import { planStudioBg3dSetRoom, type StudioBg3dSetDirection } from "./studio-bg3d-set-direction";
import { drawStudioBg3dStorySet } from "./studio-bg3d-story-sets";
import { STUDIO_BG3D_MOOD_PALETTES, type StudioBg3dMoodId, type StudioBg3dWorldShaperSliders } from "./studio-bg3d-webtoon-world-sculpt";
import { drawStudioBg3dWorkplace } from "./studio-bg3d-workplace-interiors";

interface LocationSpec {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly floor?: string;
  readonly wall?: string;
  readonly outside?: boolean;
  readonly windows?: boolean;
  readonly draw: (drawing: StudioBg3dLocationDrawing) => void;
}

const street = { width: 8.8, depth: 7.2, height: 3.5, draw: drawStudioBg3dNeighborhood, outside: true, floor: "#8793a0" };
const story = { width: 9.6, depth: 8, height: 4.8, draw: drawStudioBg3dStorySet };
const workplace = { width: 7.2, depth: 6, height: 3, draw: drawStudioBg3dWorkplace, windows: true };

const spaces: Readonly<Partial<Record<string, LocationSpec>>> = {
  diorama_school_rooftop: street,
  diorama_residential_alley: street,
  diorama_traditional_market: street,
  diorama_convenience_store_patio: street,
  diorama_cyberpunk_neon_alley: street,
  diorama_studio_oneroom: workplace,
  diorama_hospital_room: workplace,
  diorama_open_office: workplace,
  diorama_webtoon_creator_studio: workplace,
  diorama_chaebol_penthouse: workplace,
  diorama_pc_bang: workplace,
  diorama_murim_sect_courtyard: { ...story, outside: true, floor: "#b4b1a5" },
  diorama_apocalypse_overpass_camp: { ...story, outside: true, floor: "#767580" },
  diorama_hunter_boss_dungeon: { ...story, floor: "#444762", wall: "#292c4b" },
  diorama_magic_academy_library: { ...story, floor: "#996954", wall: "#4a3548" },
  diorama_joseon_palace_hall: { ...story, floor: "#a46c51", wall: "#7c453f" },
  diorama_school_gymnasium: { width: 16, depth: 10.4, height: 6.4, draw: drawGym, floor: "#e4b373", wall: "#c9dce7" },
  diorama_subway_car: { width: 9.6, depth: 3, height: 2.55, draw: drawSubwayCar, floor: "#8fabc2", wall: "#e9f1f8" },
  diorama_kpop_concert_stage: { width: 11, depth: 8, height: 5.2, draw: drawConcert, floor: "#272e50", wall: "#15182e" },
};

function outsideFloor(name: string, width: number, depth: number, color: string, anchorX: number, id: () => string): StudioBg3dRoomBuildPlan {
  return { anchorX, hiddenWalls: [], primitives: [{
    id: id(), kind: "box", name: name + " 바닥", position: [anchorX, -0.05, 0], scale: [width, 0.1, depth], rotation: [0, 0, 0], color,
  }] };
}

/** 실내는 벽의 안쪽 면과 바닥 윗면, 실외는 열린 바닥 윗면을 모든 소품의 기준으로 쓴다. */
export function planStudioBg3dEditableLocation({ diorama, sliders, moodId, existingCount, direction }: {
  readonly diorama: StudioAsset3dIsometricDioramaEntry;
  readonly sliders: StudioBg3dWorldShaperSliders;
  readonly moodId: StudioBg3dMoodId;
  readonly existingCount: number;
  readonly direction: StudioBg3dSetDirection;
}, idFactory: () => string = uid) {
  const spec = spaces[diorama.id];
  if (!spec) return null;
  const palette = STUDIO_BG3D_MOOD_PALETTES[moodId];
  const width = spec.width * Math.max(0.85, Math.min(1.35, sliders.widthScale));
  const depth = spec.depth * Math.max(0.85, Math.min(1.35, sliders.depthScale));
  const height = spec.height * Math.max(0.95, Math.min(1.25, sliders.ceilingScale));
  const wallThickness = 0.12;
  const floorColor = spec.floor ?? palette.floorColor;
  const plan = spec.outside
    ? outsideFloor(diorama.labelKo, width, depth, floorColor, studioBg3dRoomAnchorX(width, existingCount, direction.anchorX), idFactory)
    : planStudioBg3dSetRoom({
      width: width + wallThickness, depth: depth + wallThickness, wallThickness, wallHeight: height,
      floorColor, wallColor: spec.wall ?? palette.wallColor, furniture: [],
      openings: spec.windows ? [
        { type: "door", wall: "south", centerOffset: -width * 0.28, width: 0.94, height: 2.12, sillHeight: 0 },
        { type: "window", wall: "west", centerOffset: 0, width: depth * 0.55, height: Math.min(1.9, height - 1), sillHeight: 0.78 },
      ] : [],
      ...(spec.windows ? { trims: {
        baseboard: { enabled: true, heightM: 0.08, depthM: 0.018 },
        crown: { style: "flat" as const, heightM: 0.078 },
        wainscot: { enabled: false, heightM: 0.9 }, chairRail: false,
      } } : {}),
    }, existingCount, diorama, direction, idFactory);
  const ceiling = !spec.outside && direction.style.architecturalDressingFlags.ceilingLightGrid;
  spec.draw(createStudioBg3dLocationDrawing({
    id: diorama.id, labelKo: diorama.labelKo, width, depth, height, ceiling, anchorX: plan.anchorX,
    hiddenWalls: plan.hiddenWalls, ...(plan.hiddenCeiling ? { hiddenCeiling: true } : {}),
  }, plan.primitives, idFactory));
  return { ...plan, width, depth, height: spec.outside ? Infinity : height };
}
