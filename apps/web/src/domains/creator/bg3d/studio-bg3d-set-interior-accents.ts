import { createStudioBg3dLocationDrawing, type StudioBg3dLocationDrawing } from "./studio-bg3d-location-drawing";
import type { StudioBg3dRoomBuildPlan, StudioBg3dRoomSpec } from "./studio-bg3d-room-builder";

function coffeeHouse({ box, shape, pole, back, height, right }: StudioBg3dLocationDrawing) {
  const wall = { wall: "north" } as const;
  const walnut = "#684039";
  const ivory = "#fff1d8";
  const brass = "#db9653";
  const y = Math.min(2.13, height - 0.52);
  const z = back + 0.087;
  const span = Math.min(right * 0.32, 1.02);
  box("메뉴판 밤나무 틀", [0, y, z], [span * 3.28, 0.83, 0.096], walnut, wall);
  for (const i of [-1, 0, 1]) {
    const x = i * span * 1.067;
    box("칠판", [x, y, z + 0.061], [span, 0.738, 0.036], "#334843", wall);
    if (i === 0) {
      shape("cylinder", "커피잔 문양", [0, y - 0.01, z + 0.116], [0.315, 0.188, 0.056], ivory, wall);
      box("커피잔 접시 문양", [0, y - 0.135, z + 0.104], [0.422, 0.024, 0.046], ivory, wall);
      shape("torus", "커피잔 손잡이 문양", [0.168, y - 0.01, z + 0.105], [0.148, 0.136, 0.041], ivory, wall);
      for (const dx of [-0.05, 0.05]) {
        pole("김 문양", [dx - 0.03, y + 0.134, z + 0.109], [dx, y + 0.231, z + 0.109], 0.025, brass, wall);
      }
    } else {
      box("메뉴 제목", [x, y + 0.215, z + 0.093], [span * 0.56, 0.067, 0.024], brass, wall);
      for (let j = 0; j < 3; j++) {
        const lineY = y + 0.07 - 0.146 * j;
        const width = span * (0.398 + 0.09 * ((j + i + 1) % 3));
        box("메뉴 항목", [x - 0.378 * span + width / 2, lineY, z + 0.094], [width, 0.028, 0.024], ivory, wall);
        box("메뉴 가격", [x + span * 0.31, lineY, z + 0.094], [span * 0.13, 0.026, 0.024], ivory, wall);
      }
    }
  }
  for (const side of [-1, 1]) {
    const x = (span * 1.64 + right) / 2 * side;
    box("컵 선반", [x, 1.68, back + 0.155], [Math.min(0.97, right - span * 1.64 - 0.13), 0.088, 0.31], walnut, wall);
    for (const j of [-1, 0, 1]) {
      shape("cylinder", "원두 통", [x + j * 0.182, 1.845, back + 0.145], [0.127, 0.242, 0.127], j ? ivory : "#b5d8cc", wall);
      shape("cylinder", "원두 통 뚜껑", [x + j * 0.182, 1.985, back + 0.145], [0.139, 0.038, 0.139], brass, wall);
    }
  }
}

function ballroom({ box, shape, pole, back, height, right, front }: StudioBg3dLocationDrawing) {
  const wall = { wall: "north" } as const;
  const wine = "#922e50";
  const gilt = "#ddaa57";
  const silk = "#f2ce86";
  const blue = "#324975";
  const radius = Math.min(right * 0.338, 2.04, height * 0.35);
  const archY = height - radius - 0.18;
  const z = back + 0.135;
  box("청금석 배벽", [0, archY / 2, z], [radius * 2, archY, 0.061], blue, wall);
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * i / 10;
    const b = Math.PI * (i + 1) / 10;
    const ax = radius * Math.cos(a);
    const bx = radius * Math.cos(b);
    const dy = Math.sin((a + b) / 2) * radius;
    box("청금석 아치", [(ax + bx) / 2, archY + dy / 2, z], [ax - bx, dy, 0.061], blue, wall);
    pole("아치 금선", [ax, archY + Math.sin(a) * radius, z + 0.056],
      [bx, archY + Math.sin(b) * radius, z + 0.056], 0.154, gilt, wall);
  }
  const center = archY + radius * 0.21;
  shape("torus", "황실 문장", [0, center, z + 0.054], [radius * 0.73, radius * 0.73, 0.059], gilt, wall);
  box("황실 보석", [0, center, z + 0.057], [radius * 0.193, radius * 0.193, 0.048], "#efb4a1",
    { wall: "north", rotation: [0, 0, Math.PI / 4], glow: 0.28 });
  for (const side of [-1, 1]) {
    pole("아치 기둥", [side * radius, 0, z + 0.056], [side * radius, archY, z + 0.056], 0.154, gilt, wall);
    for (let i = 0; i < 4; i++) {
      const x = side * (radius + 0.26 + i * 0.175);
      const h = height - (i + 1) * 0.116;
      shape("cylinder", "벨벳 휘장", [x, height - h / 2, z + 0.128],
        [0.254, h, i % 2 ? 0.191 : 0.317], i % 2 ? "#742541" : wine, wall);
      shape("cylinder", "휘장 금술", [x, height - h + 0.067, z + 0.128],
        [0.27, 0.063, i % 2 ? 0.207 : 0.338], silk, wall);
    }
    box("카펫 금사", [side * 0.941, 0.005, 0], [0.041, 0.005, 2 * front - 0.3], silk);
  }
  box("황실 레드카펫", [0, 0.001, 0], [2.04, 0.002, 2 * front - 0.22], wine);
  const y = height - 0.88;
  const ceiling = { wall: "ceiling", group: "focal-chandelier" } as const;
  pole("샹들리에 고리", [0, height, 0], [0, y - 0.164, 0], 0.061, gilt, ceiling);
  shape("torus", "샹들리에 틀", [0, y, 0], [1.56, 1.56, 0.128], gilt, { ...ceiling, rotation: [Math.PI / 2, 0, 0] });
  shape("sphere", "샹들리에 중심", [0, y - 0.22, 0], [0.31, 0.43, 0.31], silk, { ...ceiling, glow: 0.31 });
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 3 * i;
    const x = Math.cos(a) * 0.647;
    const dz = Math.sin(a) * 0.647;
    pole("샹들리에 사슬", [0, y + 0.555, 0], [x, y, dz], 0.037, gilt, ceiling);
    shape("sphere", "샹들리에 등", [x, y + 0.14, dz], [0.175, 0.25, 0.175], "#fff4bd", { ...ceiling, glow: 0.72 });
    shape("sphere", "크리스털", [x, y - 0.166, dz], [0.1, 0.251, 0.1], "#fffde7", { ...ceiling, glow: 0.29 });
  }
}

export function dressStudioBg3dSet(
  plan: StudioBg3dRoomBuildPlan & { readonly roomSpec: StudioBg3dRoomSpec },
  venue: "daily-cafe-street" | "romance-fantasy-palace",
  idFactory: () => string,
) {
  const { width, depth, wallHeight, wallThickness, ceiling } = plan.roomSpec;
  const cafe = venue === "daily-cafe-street";
  const draw = createStudioBg3dLocationDrawing({
    id: cafe ? "diorama_modern_cafe" : "diorama_rofan_imperial_ballroom",
    labelKo: cafe ? "카페 메뉴판" : "황궁 대연회장",
    width: width - wallThickness, depth: depth - wallThickness, height: wallHeight,
    ceiling: Boolean(ceiling && ceiling !== "none"), anchorX: plan.anchorX, hiddenWalls: plan.hiddenWalls,
    ...(plan.hiddenCeiling ? { hiddenCeiling: true } : {}),
  }, plan.primitives, idFactory);
  if (cafe) return coffeeHouse(draw);
  ballroom(draw);
  // 방 크기와 중앙 통로 폭을 반영한 기둥 중심에 받침과 기둥머리를 맞춘다.
  for (const { kind, x, z } of plan.roomSpec.furniture) {
    if (kind !== "column") continue;
    draw.box("열주 초석", [x, 0.105, z], [0.61, 0.21, 0.61], "#b49876");
    draw.shape("cylinder", "열주 금빛 기둥머리", [x, wallHeight - 0.086, z], [0.565, 0.18, 0.565], "#ddaa57");
  }
}
