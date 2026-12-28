import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } from "../contracts/studio-bg3d-scene-document-constants";
import type { BgPrimitive, BgPrimitiveKind } from "../workspace/background-3d-metadata";
import { uid } from "../workspace/studio-id";
import { STUDIO_BG3D_ROOM_WALL_LABELS, type StudioBg3dRoomWallId } from "./studio-bg3d-room-builder";

export type SetPoint = readonly [number, number, number];
export interface SetPartOptions {
  readonly rotation?: SetPoint;
  readonly wall?: StudioBg3dRoomWallId | "ceiling";
  readonly glow?: number;
  readonly group?: string;
}

/** 벽 안쪽 경계 기준 미터 단위. 화면 앞쪽은 +Z, 북쪽 벽은 -Z다. */
export interface StudioBg3dLocationDrawing {
  readonly id: string;
  readonly left: number;
  readonly right: number;
  readonly back: number;
  readonly front: number;
  readonly height: number;
  readonly ceiling: boolean;
  readonly box: (name: string, center: SetPoint, size: SetPoint, color: string, options?: SetPartOptions) => void;
  readonly shape: (kind: BgPrimitiveKind, name: string, center: SetPoint, size: SetPoint, color: string, options?: SetPartOptions) => void;
  readonly pole: (name: string, from: SetPoint, to: SetPoint, diameter: number, color: string, options?: SetPartOptions) => void;
}

interface LocationShell {
  readonly id: string;
  readonly labelKo: string;
  readonly anchorX: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly ceiling: boolean;
  readonly hiddenWalls: readonly StudioBg3dRoomWallId[];
  readonly hiddenCeiling?: boolean;
}

/** 세트가 달라도 물체의 지름, 양 끝점, 조명과 자동 단면 처리 기준은 같다. */
export function createStudioBg3dLocationDrawing(shell: LocationShell, parts: BgPrimitive[], idFactory: () => string = uid): StudioBg3dLocationDrawing {
  const { id, labelKo, anchorX, width, depth, height, ceiling } = shell;
  const shape: StudioBg3dLocationDrawing["shape"] = (kind, name, center, size, color, options = {}) => {
    const { rotation = [0, 0, 0], wall, glow } = options;
    if (wall === "ceiling" && !ceiling) return;
    const hidden = wall === "ceiling" ? shell.hiddenCeiling : wall && shell.hiddenWalls.includes(wall);
    const prefix = wall === "ceiling" ? "천장" : wall ? STUDIO_BG3D_ROOM_WALL_LABELS[wall] : "";
    // 편집기의 기본 원통은 지름 0.6, 원뿔과 원통관은 0.8, 도넛은 바깥 지름 1.1이다.
    const diameter = kind === "cylinder" ? 0.6 : kind === "cone" || kind === "tube" ? 0.8 : 1;
    const scale: BgPrimitive["scale"] = kind === "torus"
      ? [size[0] / 1.1, size[1] / 1.1, size[2] / 0.3]
      : [size[0] / diameter, size[1], size[2] / diameter];
    parts.push({
      id: options.group ? options.group + "-" + idFactory() : idFactory(), kind, name: prefix ? prefix + " " + name : name,
      position: [anchorX + center[0], center[1], center[2]], rotation: [...rotation], scale, color,
      tags: ["varco3d-diorama-detail", id],
      componentRef: { id: "varco3d-diorama:" + id, name: labelKo },
      ...(hidden ? { visible: false } : {}),
      ...(glow ? { materialOverride: { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, emissiveColor: color, emissiveIntensity: glow } } : {}),
    });
  };
  return {
    id, left: -width / 2, right: width / 2, back: -depth / 2, front: depth / 2, height, ceiling,
    shape,
    box: (name, center, size, color, options) => shape("box", name, center, size, color, options),
    pole(name, from, to, diameter, color, options) {
      const x = to[0] - from[0], y = to[1] - from[1], z = to[2] - from[2];
      const length = Math.hypot(x, y, z);
      if (length < 0.001) return;
      const rotation: SetPoint = [Math.atan2(z, y), 0, -Math.atan2(x, Math.hypot(y, z))];
      shape("cylinder", name, [from[0] + x / 2, from[1] + y / 2, from[2] + z / 2],
        [diameter, length, diameter], color, { ...options, rotation });
    },
  };
}
