import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { STUDIO_BG3D_ROOM_WALL_LABELS } from "./studio-bg3d-room-builder";
import type { StudioAsset3dDioramaPlacementPlan } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { DEFAULT_STUDIO_BG3D_RAW_DOCUMENT } from "../contracts/studio-bg3d-scene-document-defaults";
import type { StudioBg3dSetSpace } from "./studio-bg3d-workbench-insertion";
import { measureBg3dPrimitivesWorldBounds } from "./studio-bg3d-background-object-cluster";
import { createStudioBg3dLocationDrawing } from "./studio-bg3d-location-drawing";
import { drawSchoolHallway } from "./studio-bg3d-public-interiors";
import { planStudioBg3dEditableLocation } from "./studio-bg3d-editable-location";
import { planStudioBg3dSetRoom, type StudioBg3dSetDirection } from "./studio-bg3d-set-direction";
import { furnishStudioBg3dSet } from "./studio-bg3d-set-prop-placement";
import { getStudioBg3dWebtoonBackground } from "./studio-bg3d-webtoon-background-templates";
import {
  instantiateStudioBg3dWebtoonWorld, STUDIO_BG3D_MOOD_PALETTES, type StudioBg3dMoodId, type StudioBg3dWorldShaperSliders,
} from "./studio-bg3d-webtoon-world-sculpt";

/** 회전 중 카메라와 인물 사이의 벽·창틀만 가린다. 원고의 숨김 상태는 건드리지 않는다. */
export function openStudioSetPreview(parts: readonly BgPrimitive[], degrees: number, top: boolean) {
  const radians = degrees * Math.PI / 180;
  const x = Math.sin(radians);
  const z = Math.cos(radians);
  const walls = STUDIO_BG3D_ROOM_WALL_LABELS;
  const skip: string[] = ["천장"];
  if (!top) {
    if (Math.abs(x) > 0.025) skip.push(x > 0 ? walls.east : walls.west);
    if (Math.abs(z) > 0.025) skip.push(z > 0 ? walls.south : walls.north);
  }
  return parts.filter(part => part.visible !== false && !part.tags?.includes("rea-ceiling-light")
    && !skip.some(prefix => part.name?.startsWith(prefix)));
}

interface SetChoice {
  readonly selection: StudioAsset3dDioramaPlacementPlan;
  readonly sliders: StudioBg3dWorldShaperSliders;
  readonly moodId: StudioBg3dMoodId;
  readonly existingCount: number;
  readonly direction: StudioBg3dSetDirection;
  readonly space?: StudioBg3dSetSpace | undefined;
}

function assemble({ selection, sliders, moodId, existingCount, direction }: SetChoice) {
  const { diorama } = selection;
  const palette = STUDIO_BG3D_MOOD_PALETTES[moodId];
  if (selection.mappedBg3dTemplateId === "corridor") {
    const entry = getStudioBg3dWebtoonBackground("corridor");
    if (entry?.kind !== "room") return null;
    const hall = planStudioBg3dSetRoom({
      ...entry.spec, floorColor: palette.floorColor, wallColor: palette.wallColor,
    }, existingCount, diorama, direction);
    const { width, depth, wallHeight, wallThickness, openings, furniture } = hall.roomSpec;
    drawSchoolHallway(createStudioBg3dLocationDrawing({
      id: diorama.id, labelKo: diorama.labelKo, anchorX: hall.anchorX, hiddenWalls: hall.hiddenWalls,
      width: width - wallThickness, depth: depth - wallThickness, height: wallHeight, ceiling: false,
    }, hall.primitives),
    openings.filter(item => item.wall === "north" && item.type === "door").map(item => item.centerOffset),
    furniture.filter(item => item.kind === "locker"));
    return { ...hall, width, depth, height: wallHeight };
  }
  if (diorama.id !== "diorama_modern_cafe" && diorama.id !== "diorama_rofan_imperial_ballroom") {
    return planStudioBg3dEditableLocation({ diorama, sliders, moodId, existingCount, direction });
  }
  const cafe = diorama.id === "diorama_modern_cafe";
  const world = instantiateStudioBg3dWebtoonWorld({
    universeId: cafe ? "daily-cafe-street" : "romance-fantasy-palace", sliders, moodId, existingCount, direction,
  });
  const { width, depth, wallHeight } = world.roomSpec;
  return { width, depth, height: wallHeight, anchorX: world.anchorX, primitives: world.primitives };
}

export function assembleStudioBg3dSet(choice: SetChoice) {
  const set = assemble(choice);
  if (!set) return null;
  const { props, diorama } = choice.selection;
  const { space, existingCount } = choice;
  const freeNodes = space?.freeNodes ?? DEFAULT_STUDIO_BG3D_RAW_DOCUMENT.budgets.complexity.maxNodes - existingCount;
  const beside = furnishStudioBg3dSet(set, props, existingCount, diorama.id, freeNodes);
  if (!space?.occupied.length) return { ...set, beside };

  // 부품 수가 많은 배경도 수백 미터 떨어지지 않도록 실제 끝에서 한 걸음만 띄운다.
  const right = measureBg3dPrimitivesWorldBounds(space.occupied).max[0];
  const left = measureBg3dPrimitivesWorldBounds(set.primitives).min[0];
  const dx = right + 0.75 - left;
  const primitives = set.primitives.map(part => ({
    ...part, position: [part.position[0] + dx, part.position[1], part.position[2]] as [number, number, number],
  }));
  return { ...set, anchorX: set.anchorX + dx, primitives, beside };
}
