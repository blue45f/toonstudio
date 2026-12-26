import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } from "../contracts/studio-bg3d-scene-document-constants";
import { uid } from "../workspace/studio-id";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { StudioBg3dReaCompetitorProfile } from "./studio-bg3d-rea-primitives";
import {
  planStudioBg3dRoomBuild,
  STUDIO_BG3D_ROOM_WALL_LABELS,
  type StudioBg3dRoomBuildOptions,
  type StudioBg3dRoomBuildPlan,
  type StudioBg3dRoomSpec,
} from "./studio-bg3d-room-builder";
import { rotateStudioBg3dRoomYaw, studioBg3dRoomFurnitureParts } from "./studio-bg3d-room-furniture";
import { studioBg3dKelvinToHexColor } from "./studio-bg3d-sun-rig";

export interface StudioBg3dSetDirection {
  readonly style: StudioBg3dReaCompetitorProfile;
  readonly view: NonNullable<StudioBg3dRoomBuildOptions["autoCutawayCamera"]>;
  readonly autoCutaway: boolean;
}

function rgb(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255] as const;
}

/** 장면 조명이나 인물 재질을 바꾸지 않고 새 배경의 바탕색에만 색온도와 명암을 입힌다. */
export function createStudioBg3dSetTint(style: StudioBg3dReaCompetitorProfile) {
  const [r, g, b] = rgb(studioBg3dKelvinToHexColor(style.toonRenderProfile.ambientKelvin));
  const { brightness, saturation, contrast, accentProps } = style.set;
  return (hex: string, prop = false): string => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
    const [red, green, blue] = rgb(hex);
    const x = red * r / 255;
    const y = green * g / 255;
    const z = blue * b / 255;
    const gray = 0.2126 * x + 0.7152 * y + 0.0722 * z;
    const channel = (value: number, nightTone: number) => {
      const color = gray + (value - gray) * (accentProps && prop ? 1.24 : saturation);
      const lit = (128 + (color - 128) * contrast) * brightness;
      const level = style.toonRenderProfile.defaultMoodId === "night-neon" ? lit * 0.75 + nightTone * 0.25 : lit;
      return Math.min(255, Math.max(0, Math.round(level))).toString(16).padStart(2, "0");
    };
    return `#${channel(x, 27)}${channel(y, 59)}${channel(z, 122)}`;
  };
}

export function tintStudioBg3dSetParts(parts: BgPrimitive[], style: StudioBg3dReaCompetitorProfile) {
  const tint = createStudioBg3dSetTint(style);
  return parts.map((part) => {
    if (part.tags?.includes("rea-ceiling-light")) return part;
    const prop = part.tags?.some((tag) =>
      tag === "varco3d-prop" || tag === "varco3d-prop-detail" || tag === "tripo3d-bg-kit");
    return { ...part, color: tint(part.color, prop) };
  });
}

/** 대사 구도는 카메라를 돌리지 않는다. 초점과 렌즈 사이의 인물 폭을 비우되 가구는 통째로 다룬다. */
function dialogueFurniture(
  spec: StudioBg3dRoomSpec,
  view: StudioBg3dSetDirection["view"],
  anchorX: number,
) {
  const [x, y, z] = view.target;
  const dx = view.position[0] - x;
  const dy = view.position[1] - y;
  const dz = view.position[2] - z;
  const lengthSq = dx * dx + dz * dz;
  return spec.furniture.filter((item) => {
    const yaw = item.yawDeg * Math.PI / 180;
    return !studioBg3dRoomFurnitureParts(item.kind, spec.wallHeight).some((part) => {
      const [ox, oy, oz] = rotateStudioBg3dRoomYaw(part.offset, yaw);
      const px = anchorX + item.x + ox - x;
      const pz = item.z + oz - z;
      const t = lengthSq > 1e-8 ? Math.min(1, Math.max(0, (px * dx + pz * dz) / lengthSq)) : 0;
      const reach = Math.hypot(part.scale[0], part.scale[2]) / 2;
      return oy + part.scale[1] / 2 > y + dy * t - 0.65
        && Math.hypot(px - dx * t, pz - dz * t) < reach + 0.55;
    });
  });
}

function directRoom(spec: StudioBg3dRoomSpec, direction: StudioBg3dSetDirection, existingCount: number): StudioBg3dRoomSpec {
  const { set, architecturalDressingFlags: flags } = direction.style;
  const { trims, ...shell } = spec;
  const anchorX = Math.max(0, existingCount) * (spec.width / 6);
  return {
    ...shell,
    ...(trims && flags.baseboardAndCorniceMolding ? { trims } : {}),
    ceiling: flags.ceilingLightGrid ? "flat" : "none",
    openings: spec.openings.map((opening) => opening.type === "window"
      ? { ...opening, style: flags.windowMullionsAndBlinds ? set.window : "hole", openRatio: set.openRatio }
      : opening),
    furniture: set.dialogue ? dialogueFurniture(spec, direction.view, anchorX) : spec.furniture,
  };
}

/** 창틀·블라인드·몰딩은 개구부 판정과 벽 숨김을 그대로 따른다. 등도 천장과 함께 복구한다. */
export function planStudioBg3dSetRoom(
  spec: StudioBg3dRoomSpec,
  existingCount: number,
  entry: { readonly id: string; readonly labelKo: string },
  direction?: StudioBg3dSetDirection,
  idFactory: () => string = uid,
) {
  const roomSpec = direction ? directRoom(spec, direction, existingCount) : spec;
  const plan = planStudioBg3dRoomBuild(roomSpec, existingCount, idFactory, {
    autoCutawayCamera: direction?.autoCutaway && direction.style.architecturalDressingFlags.cutawayWalls ? direction.view : null,
  });
  if (!direction || direction.style.architecturalDressingFlags.ceilingLightGrid) {
    const { width, depth, wallHeight } = roomSpec;
    const narrow = width > depth * 2;
    const tint = studioBg3dKelvinToHexColor(direction?.style.toonRenderProfile.ambientKelvin ?? 5400);
    const light = direction?.style.set.saturation === 0 ? "#ffffff" : tint;
    const positions = narrow ? [-0.375, -0.125, 0.125, 0.375] : [-0.28, -0.126, 0.126, 0.28];
    for (const [i, factor] of positions.entries()) {
      plan.primitives.push({
        id: idFactory(), kind: "box", name: `천장 띠 조명 ${i + 1}`,
        position: [plan.anchorX + width * factor, wallHeight - 0.025, 0],
        rotation: [0, 0, 0],
        scale: narrow ? [width * 0.16, 0.05, 0.22] : [0.22, 0.05, depth * 0.52],
        color: light,
        materialOverride: {
          ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE,
          emissiveColor: light, emissiveIntensity: 0.35,
        },
        componentRef: { id: `rea-arch:${entry.id}:ceiling-light-${i}`, name: `${entry.labelKo} 천장등` },
        tags: ["rea-arch-detail", "rea-ceiling-light", entry.id, "ceiling-light"],
        ...(plan.hiddenCeiling ? { visible: false } : {}),
      });
    }
  }
  return { ...plan, roomSpec };
}

/**
 * 10×8m 디오라마의 장식만 새 방 안쪽 면에 맞춘다. 벽·유리·몰딩·등은 실제 방이 만든 것을
 * 한 번만 사용해야 규모를 바꾸거나 단면을 열어도 허공에 가짜 창이 남지 않는다.
 */
export function fitStudioBg3dSetDecor(
  room: StudioBg3dRoomBuildPlan & { readonly roomSpec: StudioBg3dRoomSpec },
  details: readonly BgPrimitive[],
  existingCount: number,
): BgPrimitive[] {
  const { width, depth, wallHeight, wallThickness } = room.roomSpec;
  const sx = (width - wallThickness) / 9.6;
  const sy = wallHeight / 3.5;
  const sz = (depth - wallThickness) / 7.6;
  const decor = details.filter((part) => part.id.startsWith("varco-diorama-focal-"));
  const tags = decor[0]?.tags ?? [];
  const parts = room.primitives.map((part) =>
    part.tags?.includes("rea-ceiling-light") || part.name?.endsWith(" 창틀")
      ? { ...part, tags: [...(part.tags ?? []), ...tags] }
      : part);
  for (const [index, part] of decor.entries()) {
    const [x, y, z] = part.position;
    const [w, h, d] = part.scale;
    const onCeiling = part.id.startsWith("varco-diorama-focal-chandelier-");
    if (onCeiling && room.roomSpec.ceiling === "none") continue;
    const wall = z <= -3.55 ? "north" : z >= 3.55 ? "south" : null;
    const hidden = (wall && room.hiddenWalls.includes(wall)) || (onCeiling && room.hiddenCeiling);
    // 가로로 돌린 손잡이 봉은 로컬 Y가 방의 너비 축이다.
    const horizontal = Math.abs(part.rotation[2]) === Math.PI / 2;
    parts.push({
      ...part,
      id: `${part.id}_${existingCount + index}`,
      ...(wall ? { name: `${STUDIO_BG3D_ROOM_WALL_LABELS[wall]} 장식` } : {}),
      ...(onCeiling ? { name: "천장 샹들리에" } : {}),
      scale: horizontal ? [w * sy, h * sx, d * sz] : [w * sx, h * sy, d * sz],
      position: [
        room.anchorX + x * sx, y * sy,
        wall ? Math.sign(z) * ((depth - wallThickness - d * sz) / 2 - 0.01) : z * sz,
      ],
      ...(hidden ? { visible: false } : {}),
    });
  }
  return parts;
}
