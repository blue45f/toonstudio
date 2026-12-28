import {
  clampStudioBg3dRoomSpec,
  type StudioBg3dRoomFurnitureItem,
  type StudioBg3dRoomOpening,
  type StudioBg3dRoomSpec,
} from "./studio-bg3d-room-builder";

const CLASSROOM_SLIDING_DOOR = { style: "sliding-door" } as const;
const SCHOOL_WINDOW = { style: "window-sliding" } as const;
/** 학교 바닥 걸레받이(높이 10cm, 두께 1.5cm). 나머지 몰딩은 쓰지 않는다. */
const SCHOOL_TRIMS = {
  baseboard: { enabled: true, heightM: 0.1, depthM: 0.015 },
  crown: { style: "none", heightM: 0.1 },
  wainscot: { enabled: false, heightM: 0.9 },
  chairRail: false,
} as const;

// ── 교실 ────────────────────────────────────────────────────────────────────
// 9.0 x 7.5m, 천장 3.0m. 북쪽 벽에 칠판, 서쪽(복도 쪽) 벽에 앞뒤 문, 동쪽 벽에 창 3개, 남쪽(뒤) 벽에 사물함.
// 학생은 칠판(북쪽, -Z)을 본다: 책걸상 앞면이 +Z 이므로 yaw 180.

const CLASSROOM_WIDTH = 9;
const CLASSROOM_DEPTH = 7.5;
const CLASSROOM_WALL_THICKNESS = 0.15;

function wallInnerOffset(thickness: number, half: number): number {
  return half - thickness / 2;
}

function classroomSpec(): StudioBg3dRoomSpec {
  const halfDepth = CLASSROOM_DEPTH / 2;
  const northInner = -wallInnerOffset(CLASSROOM_WALL_THICKNESS, halfDepth);
  const southInner = wallInnerOffset(CLASSROOM_WALL_THICKNESS, halfDepth);
  const deskSets: StudioBg3dRoomFurnitureItem[] = [];
  // 열 간격 1.5m(책상 폭 0.6m + 통로 0.9m), 줄 간격 1.4m(책걸상 깊이 0.8m + 통로 0.6m).
  for (const z of [-0.6, 0.8, 2.2]) {
    for (const x of [-2.25, -0.75, 0.75, 2.25]) deskSets.push({ kind: "deskSet", x, z, yawDeg: 180 });
  }
  return clampStudioBg3dRoomSpec({
    width: CLASSROOM_WIDTH,
    depth: CLASSROOM_DEPTH,
    wallHeight: 3,
    wallThickness: CLASSROOM_WALL_THICKNESS,
    floorColor: "#cdb98f",
    wallColor: "#f2ead8",
    openings: [
      // 서쪽 벽: 안에서 볼 때 +오프셋이 북쪽(-Z). 앞문은 칠판 쪽, 뒷문은 뒤쪽. 둘 다 위가 유리인 미닫이문.
      { wall: "west", type: "door", centerOffset: 2.6, width: 1, height: 2.1, sillHeight: 0, ...CLASSROOM_SLIDING_DOOR },
      { wall: "west", type: "door", centerOffset: -2.6, width: 1, height: 2.1, sillHeight: 0, ...CLASSROOM_SLIDING_DOOR },
      // 동쪽 벽: 오프셋 = Z 좌표. 두 짝 미서기 창.
      { wall: "east", type: "window", centerOffset: -2.4, width: 1.8, height: 1.3, sillHeight: 0.9, ...SCHOOL_WINDOW },
      { wall: "east", type: "window", centerOffset: 0, width: 1.8, height: 1.3, sillHeight: 0.9, ...SCHOOL_WINDOW },
      { wall: "east", type: "window", centerOffset: 2.4, width: 1.8, height: 1.3, sillHeight: 0.9, ...SCHOOL_WINDOW },
    ],
    ceiling: "flat",
    trims: SCHOOL_TRIMS,
    furniture: [
      // 칠판 뒷면이 북쪽 벽 안쪽 면에 닿는다(틀 두께 0.05m의 절반 0.025m).
      { kind: "blackboard", x: 0, z: northInner + 0.025, yawDeg: 0 },
      { kind: "podium", x: -2.4, z: -2.8, yawDeg: 0 },
      // 사물함 뒷면(0.225m)이 남쪽 벽 안쪽 면에 닿고 앞면은 교실 안(-Z)을 본다.
      { kind: "locker", x: -3, z: southInner - 0.225, yawDeg: 180 },
      ...deskSets,
    ],
  });
}

// ── 복도 ────────────────────────────────────────────────────────────────────
// 15 x 2.6m, 천장 3.0m. 북쪽 벽에 교실 문 4개와 그 사이 사물함, 남쪽 벽에 창 4개, 동쪽 끝에 양문.

const CORRIDOR_WIDTH = 15;
const CORRIDOR_DEPTH = 2.6;
const CORRIDOR_WALL_THICKNESS = 0.15;

function corridorSpec(): StudioBg3dRoomSpec {
  const northInner = -wallInnerOffset(CORRIDOR_WALL_THICKNESS, CORRIDOR_DEPTH / 2);
  const classroomDoors: StudioBg3dRoomOpening[] = [-5.25, -1.75, 1.75, 5.25].map((centerOffset) => ({
    wall: "north",
    type: "door",
    centerOffset,
    width: 1,
    height: 2.1,
    sillHeight: 0,
    ...CLASSROOM_SLIDING_DOOR,
  }));
  const windows: StudioBg3dRoomOpening[] = [-5.25, -1.75, 1.75, 5.25].map((centerOffset) => ({
    wall: "south",
    type: "window",
    centerOffset,
    width: 1.5,
    height: 1.3,
    sillHeight: 1,
    ...SCHOOL_WINDOW,
  }));
  return clampStudioBg3dRoomSpec({
    width: CORRIDOR_WIDTH,
    depth: CORRIDOR_DEPTH,
    wallHeight: 3,
    wallThickness: CORRIDOR_WALL_THICKNESS,
    floorColor: "#d4d0c4",
    wallColor: "#eef0f2",
    openings: [
      ...classroomDoors,
      ...windows,
      // 복도 끝 양문 유리문.
      { wall: "east", type: "door", centerOffset: 0, width: 1.6, height: 2.1, sillHeight: 0, style: "glass-door" },
    ],
    ceiling: "flat",
    trims: SCHOOL_TRIMS,
    // 사물함은 문과 문 사이 빈 벽(폭 2.5m)에 한 단(폭 1.8m)씩. 복도 쪽 앞면(+Z)을 본다.
    furniture: [-3.5, 0, 3.5].map((x): StudioBg3dRoomFurnitureItem => ({
      kind: "locker",
      x,
      z: northInner + 0.225,
      yawDeg: 0,
    })),
  });
}

// 배경 목록과 편집 가능한 세트가 같은 치수와 개구부를 사용한다.
export const SCHOOL_CLASSROOM = classroomSpec();
export const SCHOOL_CORRIDOR = corridorSpec();
