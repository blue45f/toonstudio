import { Mesh, Vector3, type Object3D } from "three";

import { WORKSHOP_STOOL } from "../contracts/studio-bg3d-attributed-props";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import type { StageBackrestFixture } from "./studio-stage-backrest-seat";
import type { StageGroundAxis } from "./studio-stage-floor-axis";
import { stageContactFootprint } from "./studio-stage-model-contact";
import type { StageSeatSupport } from "./studio-stage-seat-support";
import { stageSupportYAt, type SupportRoom } from "./studio-stage-support-surface";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { WORKSHOP_SEAT } from "./studio-stage-workshop";

export type StageStoolKind = "linden-stool" | "caster-wheel-bench";
interface RoundFixture {
  readonly kind: StageStoolKind | "linden-tea";
  /** 좌판 또는 상판의 중심을 바닥에 내린 점과 그 점에서 접촉면까지의 높이. */
  readonly position: StageSeatSupport["center"];
  readonly heightMeters: number;
  readonly radius?: number;
  /** 중심에서 각 다리 밑면까지의 월드 좌표 차이. */
  readonly feet?: readonly StageGroundAxis[];
}

export type StageCafeFixture = RoundFixture | StageBackrestFixture;

const known = new Map<string, RoundFixture["kind"]>([[WORKSHOP_STOOL.sha256, "caster-wheel-bench"]]);
for (const piece of ["linden-stool", "linden-tea"] as const) {
  for (const profile of ["desktop", "mobile"] as const) {
    known.set("sha256:" + webtoonStageModel(piece, profile).sha256, piece);
  }
}

export function stageCafeFixtureKind(hash: string | null | undefined) {
  return hash ? known.get(hash) : undefined;
}

// 작업 의자 GLB 실측값(m). 방석 가운데는 테두리보다 낮고, 세 다리 때문에 경계 중심보다 앞에 있다.
const cushionY = 0.4427;
const cushionZ = 0.02118855;
const stoolRadius = 0.19968;
const pads = [[0, -0.18449042], [0.15977035, 0.09224021], [-0.15977035, 0.09224021]] as const;

function workshopFeet(xx: number, xz: number, zx: number, zz: number) {
  return pads.map(([x, z]) => ({ x: xx * x + xz * z, z: zx * x + zz * z }));
}

/** 처음 놓을 때와 방향을 유지한 채 옮길 때 모두 세 다리가 단차를 걸치지 않아야 한다. */
export function stageSeatIsLevel<T extends Pick<StageCafeFixture, "position" | "feet">>(seat: T, rooms: readonly SupportRoom[]) {
  if (!seat.feet || !rooms.length) return true;
  const [x, y, z] = seat.position;
  const center = stageSupportYAt(rooms, seat.position);
  const levels = seat.feet.map(foot => stageSupportYAt(rooms, [x + foot.x, y, z + foot.z]));
  // 장소 바깥의 빈 무대에서는 기존 바닥 높이를 유지한다.
  if (center === null) return levels.every(level => level === null);
  return Math.abs(center - y) <= 0.01 && levels.every(level => level !== null && Math.abs(level - center) <= 0.01);
}

export function stageFixtureRadius(item: StageCafeFixture) {
  if (item.radius !== undefined) return item.radius;
  const ratio = item.kind === "caster-wheel-bench" ? stoolRadius / cushionY : item.kind === "linden-stool" ? 0.52 : 0.445;
  return item.heightMeters * ratio;
}

export function plannedWorkshopFeet(heightMeters: number, yaw: number) {
  const scale = heightMeters / cushionY;
  const cos = Math.cos(yaw) * scale, sin = Math.sin(yaw) * scale;
  return workshopFeet(cos, sin, -sin, cos);
}

/** 가져오기 도구는 전체 높이와 바닥 경계의 중심을 받는다. 좌판의 오프셋도 의자 방향으로 돌린다. */
export function workshopSeatPlacement({ position: [x, y, z], heightMeters, rotationYRadians }: {
  position: StageSeatSupport["center"]; heightMeters: number; rotationYRadians: number;
}) {
  const scale = heightMeters / cushionY;
  const dz = cushionZ * scale;
  return {
    position: [x - Math.sin(rotationYRadians) * dz, y, z - Math.cos(rotationYRadians) * dz] as const,
    heightMeters: WORKSHOP_SEAT.asset.bounds[1] * scale, rotationYRadians,
  };
}

export function measureStageCafeFixture(kind: RoundFixture["kind"], group: Object3D): RoundFixture | null {
  if (kind !== "caster-wheel-bench") {
    const bounds = readStudioBg3dObjectWorldBounds(group, { visibleOnly: true });
    if (!bounds) return null;
    const { min, max } = bounds;
    if (min.some((value, axis) => value >= max[axis])) return null;
    return { kind, heightMeters: max[1] - min[1], position: [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2] };
  }
  // 화면의 복제본과 배역 교체용 원본 모두 같은 메시에서 정규화와 원고 변환을 한 번씩만 읽는다.
  const source = stageContactFootprint(group)?.root ?? group;
  const meshes: Mesh[] = [];
  source.traverseVisible(node => {
    if (node instanceof Mesh && !node.userData.studioBg3dRendererOverlay) meshes.push(node);
  });
  if (!group.visible || meshes.length !== 1) return null;
  const mesh = meshes[0];
  mesh.updateWorldMatrix(true, false);
  const e = mesh.matrixWorld.elements;
  const sx = Math.hypot(e[0], e[2]), sz = Math.hypot(e[8], e[10]);
  if (!e.every(Number.isFinite) || Math.min(sx, e[5], sz) <= 0
    || Math.hypot(e[1], e[4], e[6], e[9]) > 1e-6) return null;
  const base = new Vector3(0, 0, cushionZ).applyMatrix4(mesh.matrixWorld);
  return {
    kind, position: base.toArray(), heightMeters: cushionY * e[5], radius: stoolRadius * Math.max(sx, sz),
    feet: workshopFeet(e[0], e[8], e[2], e[10]),
  };
}
