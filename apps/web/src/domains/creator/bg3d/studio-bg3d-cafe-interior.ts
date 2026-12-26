import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } from "../contracts/studio-bg3d-scene-document-constants";
import type { StudioBg3dRoomFurnitureItem, StudioBg3dRoomSpec } from "./studio-bg3d-room-builder";
import { STUDIO_BG3D_ROOM_GLASS_OVERRIDE } from "./studio-bg3d-room-openings";
import type { StudioBg3dVarcoHeroPropPart } from "./studio-bg3d-webtoon-world-sculpt";

/** 중앙의 원형 좌석과 출입구를 비우고, 창가에 마주 보는 두 자리만 둔다. */
export function studioBg3dCafeWindowSeats(
  width: number,
  depth: number,
  aisleHalfWidth: number,
): StudioBg3dRoomFurnitureItem[] {
  // 방의 테이블은 1.4 × 0.8m, 좌판은 0.42m다. 방을 줄여도 사람과 가구 크기는 유지한다.
  const aisle = Math.max(0.95, aisleHalfWidth);
  const wallLimit = width / 2 - 0.2;
  const narrow = wallLimit - aisle < 1.4;
  const halfWidth = narrow ? 0.4 : 0.7;
  if (wallLimit - aisle < 2 * halfWidth) return [];
  const chairDistance = narrow ? 0.96 : 0.76;
  const z = Math.min(depth * 0.15, depth / 2 - 0.2 - 0.21 - chairDistance);
  // 남쪽 벽의 문은 방 안에서 볼 때 오른쪽(-X)이다. 출입 공간이 좁으면 맞은편 창가로 옮긴다.
  const side = depth / 2 - z - chairDistance - 0.21 < 0.8 ? 1 : -1;
  const x = side * Math.min(wallLimit - halfWidth, Math.max(aisle + halfWidth, width * 0.27));
  return [
    { kind: "table", x, z, yawDeg: narrow ? 90 : 0 },
    { kind: "chair", x, z: z - chairDistance, yawDeg: 0 },
    { kind: "chair", x, z: z + chairDistance, yawDeg: 180 },
  ];
}

type Part = StudioBg3dVarcoHeroPropPart;
type Finish = Pick<Part, "materialOverride" | "rotation" | "ceiling">;
type Paint = Part["role"] | `#${string}`;

const cream = "#fff5df";
const enamel = "#7ee6d2";
const coffee = "#463034";
const brass = "#ffd47f";
const polished = {
  materialOverride: { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, roughness: 0.24, metalness: 0.26 },
};
const glass = {
  materialOverride: { ...STUDIO_BG3D_ROOM_GLASS_OVERRIDE, opacityMultiplier: 0.16 },
};
const glow = {
  materialOverride: {
    ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, emissiveColor: "#ffffff", emissiveIntensity: 0.5,
  },
};

function detail(
  kind: Part["kind"],
  name: string,
  offset: Part["offset"],
  scale: Part["scale"],
  paint: Paint,
  finish?: Finish,
): Part {
  const tint: Pick<Part, "role" | "color"> = paint === "primary" || paint === "accent" || paint === "trim"
    ? { role: paint }
    : { role: "trim", color: paint };
  return { kind, name, offset, scale, ...tint, ...finish };
}

/** 실측 지름을 입력받는다. makeGeometry의 원기둥은 반지름이 0.3이다. */
function round(
  name: string,
  center: Part["offset"],
  diameter: number,
  height: number,
  paint: Paint,
  finish?: Finish,
): Part {
  return detail("cylinder", name, center, [diameter / 0.6, height, diameter / 0.6], paint, finish);
}

const barWidth = 2.84;
const barDepth = 0.84;
const face = { rotation: [Math.PI / 2, 0, 0] as const };

// +Z가 손님 쪽이다. 들어간 발판과 돌출 상판이 만드는 그림자로 원목 패널의 윤곽을 나눈다.
const counter: readonly Part[] = [
  detail("box", "카운터 발판", [0, 0.05, 0], [2.56, 0.1, 0.62], coffee),
  detail("box", "원목 바 카운터", [0, 0.46, 0], [2.7, 0.72, 0.7], "trim"),
  ...[-0.88, 0, 0.88].map((x, index) =>
    detail("box", `원목 문짝 ${index + 1}`, [x, 0.46, 0.365], [0.84, 0.64, 0.03], "primary")),
  round("황동 간판", [0, 0.46, 0.395], 0.37, 0.03, brass, { ...polished, ...face }),
  detail("sphere", "간판 원두", [0, 0.46, 0.41], [0.15, 0.25, 0.054], coffee, { rotation: [0, 0, -0.55] }),
  detail("box", "상판 황동 띠", [0, 0.84, 0], [2.76, 0.04, 0.76], "accent", polished),
  detail("box", "크림색 석재 상판", [0, 0.9, 0], [barWidth, 0.08, barDepth], cream),

  // 둥근 보일러와 추출구 아래의 잔 사이를 비워 옆에서도 머신 안쪽이 보인다.
  detail("box", "머신 물받이", [-0.78, 0.97, 0], [0.84, 0.06, 0.54], coffee, polished),
  detail("box", "머신 뒷판", [-0.78, 1.18, -0.14], [0.6, 0.36, 0.15], enamel),
  round("머신 왼쪽 기둥", [-1.1, 1.18, 0.04], 0.08, 0.36, brass, polished),
  round("머신 오른쪽 기둥", [-0.46, 1.18, 0.04], 0.08, 0.36, brass, polished),
  detail("capsule", "에스프레소 머신", [-0.78, 1.38, 0], [0.48, 0.64, 0.8], enamel, {
    ...polished, rotation: [0, 0, Math.PI / 2],
  }),
  round("머신 압력계", [-0.78, 1.38, 0.24], 0.15, 0.04, cream, face),
  detail("box", "압력계 바늘", [-0.77, 1.39, 0.267], [0.018, 0.09, 0.014], coffee, { rotation: [0, 0, -0.68] }),
  round("추출 버튼", [-0.56, 1.38, 0.24], 0.08, 0.045, "accent", { ...polished, ...face }),
  round("황동 추출구", [-0.78, 1.235, 0.115], 0.12, 0.11, brass, polished),
  round("에스프레소 잔", [-0.78, 1.06, 0.115], 0.15, 0.12, cream),
  detail("torus", "잔 손잡이", [-0.7, 1.06, 0.115], [0.08, 0.09, 0.07], cream),
  round("잔에 담긴 커피", [-0.78, 1.125, 0.115], 0.125, 0.01, coffee),

  round("그라인더 받침", [-0.07, 0.965, 0], 0.31, 0.05, coffee),
  round("원두 그라인더", [-0.07, 1.1, 0], 0.19, 0.22, "accent", polished),
  detail("box", "분쇄 원두 토출구", [-0.07, 1.16, 0.13], [0.1, 0.075, 0.13], coffee),
  round("볶은 원두 통", [-0.07, 1.31, 0], 0.255, 0.2, "#82513c", polished),
  round("원두 통 뚜껑", [-0.07, 1.43, 0], 0.28, 0.04, enamel, polished),

  // 얇은 전면 유리 뒤로 케이크 단면을 남기고 진열장 뒤판으로 바깥 벽색과 분리한다.
  detail("box", "쇼케이스 받침", [0.77, 0.97, 0], [1.03, 0.06, 0.68], "primary"),
  detail("box", "쇼케이스 뒤판", [0.77, 1.21, -0.295], [0.96, 0.42, 0.05], "#31686d"),
  detail("box", "쇼케이스 왼쪽 기둥", [0.31, 1.21, 0.265], [0.04, 0.42, 0.04], brass, polished),
  detail("box", "쇼케이스 오른쪽 기둥", [1.23, 1.21, 0.265], [0.04, 0.42, 0.04], brass, polished),
  detail("box", "디저트 유리 쇼케이스", [0.77, 1.21, 0.295], [0.96, 0.42, 0.02], "#caefff", glass),
  detail("box", "쇼케이스 조명", [0.77, 1.44, 0], [1.03, 0.04, 0.68], cream, glow),
  round("케이크 접시", [0.77, 1.02, 0], 0.53, 0.04, brass, polished),
  round("카스텔라 시트", [0.77, 1.1, 0], 0.43, 0.12, "#ffbd70"),
  round("딸기잼 층", [0.77, 1.18, 0], 0.43, 0.04, "#ee526a"),
  round("생크림 케이크", [0.77, 1.235, 0], 0.45, 0.07, cream),
  ...[-0.12, 0, 0.12].map((dx, index) => detail(
    "sphere", `딸기 ${index + 1}`, [0.77 + dx, 1.32, dx === 0 ? 0.08 : -0.01],
    [0.105, 0.11, 0.105], "#ed2446",
  )),
];

function pendant(side: "좌" | "우", x: number, ceiling: number): Part[] {
  // 반구의 원점은 갓의 아래 테두리다. 천장이 낮아도 유리갓이 보일러에 닿지 않게 한다.
  const rim = Math.max(1.74, ceiling * 0.74);
  const top = rim + 0.17;
  const cordEnd = ceiling - 0.04;
  const name = `천장 펜던트 조명 ${side}`;
  const mount = { ceiling: true } as const;
  return [
    round(`${name} 고정판`, [x, ceiling - 0.02, 0], 0.15, 0.04, brass, mount),
    round(`${name} 전선`, [x, (cordEnd + top) / 2, 0], 0.026, cordEnd - top, coffee, mount),
    detail("hemisphere", name, [x, rim, 0], [0.44, 0.34, 0.44], "accent", { ...mount, ...polished }),
    detail("sphere", `${name} 유리갓`, [x, rim, 0], [0.42, 0.15, 0.42], cream, { ...mount, ...glow }),
  ];
}

function barParts(ceiling: number | null): readonly Part[] {
  return ceiling === null ? counter : [...counter, ...pendant("좌", -0.78, ceiling), ...pendant("우", 0.77, ceiling)];
}

const defaultHeight = 2.9;
export const STUDIO_BG3D_CAFE_BAR = {
  boundingBoxMeters: [barWidth, defaultHeight, barDepth],
  parts: barParts(defaultHeight),
} as const;

/** 북쪽 벽의 메뉴판과 몰딩, 바 앞쪽 동선을 남기고 집기를 한 비율로만 줄인다. */
export function fitStudioBg3dCafeBar(
  room: StudioBg3dRoomSpec,
  anchorZ: number,
  requestedScale: number,
) {
  const backSpace = (room.depth - room.wallThickness) / 2 + anchorZ - 0.1;
  const scale = Math.min(
    requestedScale,
    (room.width - room.wallThickness - 0.4) / barWidth,
    (2 * backSpace) / barDepth,
    room.wallHeight / 2.06,
  );
  return { scale, parts: barParts(room.ceiling === "none" ? null : room.wallHeight / scale) };
}
