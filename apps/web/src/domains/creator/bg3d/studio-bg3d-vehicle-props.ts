import type { StudioAsset3dWebtoonPropEntry } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { makeReaBg3dPrim, type Bg3dPrimitiveItem, type Bg3dPrimitiveShape, type Vec3 } from "./studio-bg3d-rea-primitives";

const rubber = "#29313c";
const trim = "#405061";
const alloy = "#abbac3";
const ivory = "#fff2c6";
const red = "#c05246";
const axle: Vec3 = [Math.PI / 2, 0, 0];

// 실측 치수로 조립한 후 편집기의 기본 도형 배율로 바꾼다. 바퀴는 회전 전 축을 기준으로 한다.
function vehicleScale(kind: Bg3dPrimitiveShape, [w, h, d]: Vec3): Vec3 {
  if (kind === "torus") return [w / 1.1, h / 1.1, d / 0.3];
  const diameter = kind === "tube" ? 0.8 : kind === "cylinder" ? 0.6 : 1;
  return [w / diameter, h, d / diameter];
}

function vehicleDrawing(main: Bg3dPrimitiveItem, details: readonly string[], [cx, cz]: readonly [number, number]) {
  const result: Bg3dPrimitiveItem[] = [];
  function add(id: string, pos: Vec3, size: Vec3, color: string, kind: Bg3dPrimitiveShape = "box", rotation: Vec3 = [0, 0, 0]) {
    result.push(makeReaBg3dPrim(
      id ? `${main.id}-${id}` : main.id, kind, [cx + pos[0], pos[1], cz + pos[2]], vehicleScale(kind, size),
      color, 0.44, 0.14, id ? details : main.tags, main.componentRef, rotation,
    ));
  }
  function rod(id: string, start: Vec3, end: Vec3, width: number, color: string) {
    const x = end[0] - start[0], y = end[1] - start[1], z = end[2] - start[2];
    add(id, [start[0] + x / 2, start[1] + y / 2, start[2] + z / 2], [width, Math.hypot(x, y, z), width],
      color, "cylinder", [Math.atan2(z, y), 0, -Math.atan2(x, Math.hypot(y, z))]);
  }
  return { result, add, rod };
}

type VehicleDrawing = ReturnType<typeof vehicleDrawing>;

function bicycle({ add, rod }: VehicleDrawing) {
  const blue = "#518b9a";
  add("", [-0.145, 0.697, 0], [0.604, 0.042, 0.1], blue);
  for (const x of [-0.54, 0.54]) {
    const end = x < 0 ? "front" : "rear";
    // 원통관은 정측면에서 두께가 보이지 않는다. 앞뒤가 뚫린 타이어 옆면만 짧은 호로 잇는다.
    add(`wheel-${end}`, [x, 0.33, 0], [0.66, 0.043, 0.66], rubber, "tube", axle);
    for (let i = 0; i < 12; i++) {
      const angle = (i + 0.5) * Math.PI / 6;
      add(`tread-${end}-${i}`, [x + 0.3005 * Math.cos(angle), 0.33 + 0.3005 * Math.sin(angle), 0],
        [0.036, 0.17, 0.046], rubber, "box", [0, 0, angle]);
    }
    add(`rim-${end}`, [x, 0.33, 0], [0.578, 0.054, 0.578], alloy, "tube", axle);
    add(`hub-${end}`, [x, 0.33, 0], [0.064, 0.132, 0.064], trim, "cylinder", axle);
    for (let i = 0; i < 4; i++) {
      add(`spoke-${end}-${i}`, [x, 0.33, 0], [0.018, 0.588, 0.018], "#83949c", "cylinder",
        [0, 0, (i + 0.31) * Math.PI / 4]);
    }
  }
  for (const side of [-1, 1]) {
    const end = side < 0 ? "l" : "r";
    const z = side * 0.052;
    rod(`fork-${end}`, [-0.54, 0.33, z], [-0.429, 0.71, z], 0.035, blue);
    rod(`stay-${end}`, [0.54, 0.33, z], [0.15, 0.698, z], 0.027, blue);
    rod(`chainstay-${end}`, [0.54, 0.33, z], [0.03, 0.312, z], 0.03, trim);
    add(`grip-${end}`, [-0.36, 0.984, 0.226 * side], [0.048, 0.12, 0.048], "#664638", "cylinder", axle);
  }
  rod("seat-tube", [0.03, 0.312, 0], [0.197, 0.824, 0], 0.041, blue);
  rod("down-tube", [-0.434, 0.695, 0], [0.03, 0.312, 0], 0.05, blue);
  add("crank", [0.03, 0.312, 0], [0.146, 0.134, 0.146], trim, "cylinder", axle);
  rod("stem", [-0.429, 0.699, 0], [-0.36, 0.984, 0], 0.038, alloy);
  add("handlebar", [-0.36, 0.984, 0], [0.035, 0.52, 0.035], alloy, "cylinder", axle);
  add("saddle", [0.196, 0.839, 0], [0.276, 0.103, 0.184], "#624236", "sphere");
  add("basket-base", [-0.607, 0.732, 0], [0.38, 0.03, 0.364], "#95683f", "cylinder");
  add("basket", [-0.607, 0.831, 0], [0.38, 0.168, 0.364], "#c28e56", "tube");
  add("basket-lip", [-0.607, 0.931, 0], [0.38, 0.032, 0.364], "#835e40", "tube");
}

// 바퀴 위에는 검은 휠하우스를 두고 바깥쪽으로 타이어와 은색 림을 차례로 내민다.
function wheelPairs({ add }: VehicleDrawing, offset: number, depth: number, bus: boolean) {
  const diameter = bus ? 0.912 : 0.624;
  const tireWidth = bus ? 0.278 : 0.202;
  const y = diameter / 2;
  for (const sign of [-1, 1]) {
    const x = sign * offset;
    const end = sign > 0 ? "f" : "r";
    add(`arch-${end}`, [x, y * 1.33, 0], [diameter * 1.14, depth + 0.02, diameter * 0.9], "#19212d", "cylinder", axle);
    for (const side of [-1, 1]) {
      const id = end + (side < 0 ? (bus ? "l" : "r") : bus ? "r" : "");
      const z = depth / 2;
      add(`wheel-${id}`, [x, y, side * (z + 0.032 - tireWidth / 2)], [diameter, tireWidth, diameter], rubber, "cylinder", axle);
      add(`hub-${id}`, [x, y, side * (z + 0.05)], [diameter * 0.61, 0.04, diameter * 0.61], alloy, "cylinder", axle);
      add(`axle-${id}`, [x, y, side * (z + 0.088)], [diameter * 0.28, 0.04, diameter * 0.28], trim, "cylinder", axle);
    }
  }
}

function passengerCar(draw: VehicleDrawing, [length, width, height]: Vec3, taxi: boolean) {
  const { add } = draw;
  const paint = taxi ? "#f2b240" : "#e7eaec";
  const edge = taxi ? "#c58935" : "#b9c4cf";
  const glass = taxi ? "#4e687b" : "#57758a";
  const half = length / 2;
  const depth = width - 0.248;
  const offset = length * 0.31;
  const belt = 0.852;
  const roof = height - (taxi ? 0.13 : 0);
  const rise = roof - 0.086 - belt;
  const topFront = taxi ? 0.66 : 0.606;
  const topRear = taxi ? -0.914 : -1.166;
  const center = (topFront + topRear) / 2;
  const span = topFront - topRear;
  const sill = offset * 2 - 0.64;
  add("", [0, 0.224, 0], [sill, 0.078, depth + 0.022], edge);
  add("body", [0, 0.449, 0], [sill, 0.478, depth], paint);
  wheelPairs(draw, offset, depth, false);
  add("belt", [0, 0.765, 0], [length - 0.7, 0.174, depth + 0.012], paint);
  add("side-glass", [center, belt + rise / 2, 0], [span, rise, depth - 0.098], glass);
  add("b-pillar", [0.018, belt + rise / 2, 0], [0.112, rise, depth - 0.062], rubber);
  add("door-joint", [0.018, 0.553, 0], [0.03, 0.598, depth + 0.016], edge);
  add(taxi ? "cabin" : "hatch-cabin", [center, roof - 0.043, 0], [span + 0.1, 0.086, depth - 0.052], paint);

  for (const sign of [-1, 1]) {
    const front = sign > 0;
    const end = front ? "f" : "r";
    const inner = offset + 0.318;
    const outer = half - 0.235;
    add(`fender-${end}`, [sign * (inner + outer) / 2, 0.483, 0], [outer - inner, 0.416, depth - 0.012], paint);
    add(`bumper-${end}`, [sign * (half - 0.342), 0.334, 0], [0.582, 0.164, depth + 0.03], edge, "cylinder");
    add(`corner-${end}`, [sign * (half - 0.34), 0.589, 0], [0.592, 0.372, depth - 0.018], paint, "cylinder");
    add(front ? "hood" : "trunk", [sign * (half - 0.286), 0.776, 0], [0.352, 0.082, depth - 0.116],
      paint, "box", [0, 0, -sign * 0.2]);
    add(`plate-${end}`, [sign * (half - 0.04), 0.437, 0], [0.048, 0.124, 0.428], taxi ? "#ffda73" : "#f3f3e9");

    // 삼각기둥의 꼭짓점은 +Z 0.5, 밑변은 -Z 0.25다. 눕힌 뒤 한쪽 경사면만 밖으로 드러낸다.
    const top = front ? topFront : topRear;
    const run = front ? 0.61 : taxi ? 0.602 : 0.35;
    const base = top + sign * run;
    add(front ? "windshield" : "rear-glass", [top, belt + rise / 3, 0],
      [4 * run / Math.sqrt(3), depth - 0.116, 4 * rise / 3], glass, "triangularPrism", [-Math.PI / 2, 0, 0]);
    for (const side of [-1, 1]) {
      const id = end + (side < 0 ? "l" : "r");
      add(`pillar-${id}`, [(base + top) / 2, belt + rise / 2, side * (depth / 2 - 0.05)],
        [front ? 0.072 : 0.116, Math.hypot(run, rise), 0.082], paint, "box", [0, 0, Math.atan2(base - top, rise)]);
      add(`handle-${id}`, [front ? 0.177 : -0.788, 0.727, side * (depth / 2 + 0.022)],
        [0.158, 0.04, 0.04], trim);
      add(`${front ? "headlamp" : "taillight"}-${id}`, [sign * (half - 0.218), 0.616, side * (depth / 2 - 0.158)],
        [0.382, 0.15, 0.382], front ? ivory : red, "sphere");
    }
  }
  add("grille", [half - 0.068, 0.624, 0], [0.082, 0.144, 0.796], rubber);
  add("rear-trim", [-half + 0.067, 0.594, 0], [0.074, 0.046, 1.106], edge);
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? "l" : "r";
    add(`mirror-base-${suffix}`, [1.016, 0.893, side * (depth / 2 - 0.042)], [0.085, 0.116, 0.158], rubber);
    add(`mirror-${suffix}`, [1.014, 0.952, side * (width / 2 - 0.106)], [0.21, 0.13, 0.212], edge, "sphere");
  }
  if (taxi) {
    add("taxi-stand", [0.09, roof + 0.02, 0], [0.364, 0.04, 0.33], trim);
    add("taxi-crown", [0.09, roof + 0.085, 0], [0.29, 0.09, 0.28], ivory);
  } else {
    add("spoiler", [-1.226, roof - 0.039, 0], [0.32, 0.058, depth - 0.11], edge);
  }
}

function cityBus(draw: VehicleDrawing, [length, width, height]: Vec3) {
  const { add, rod } = draw;
  const depth = width - 0.248;
  const blue = "#366ca1";
  const glass = "#455e74";
  const z = depth / 2;
  add("", [0, 1.24, 0], [length - 0.54, 0.136, depth + 0.048], "#ebeadc");
  add("body", [0, 0.744, 0], [length - 0.6, 0.986, depth], blue);
  wheelPairs(draw, 2.914, depth, true);
  add("window-band", [0, 1.94, 0], [length - 0.58, 1.286, depth + 0.02], glass);
  add("roof", [0, 2.712, 0], [length - 0.62, 0.296, depth + 0.018], blue);
  add("roof-ac", [-0.442, height - 0.12, 0], [4.64, 0.24, 1.62], "#dfe6e7");
  for (const [i, x] of [-3.24, -1.92, -0.972, 0.24, 1.73, 3.32].entries()) {
    add(`window-post-${i}`, [x, 1.94, 0], [0.106, 1.27, depth + 0.048], rubber);
  }

  // 차 진행 방향은 +X, 승하차문은 인도 쪽인 +Z다. 앞문은 앞바퀴보다 앞에 둔다.
  for (const sign of [-1, 1]) {
    const front = sign > 0;
    const end = front ? "f" : "r";
    const x = front ? 3.82 : -0.365;
    const span = front ? 0.84 : 1.18;
    add(`door-${end}`, [x, 1.337, z + 0.042], [span, 2.158, 0.092], rubber);
    add(`door-glass-${end}`, [x, 1.58, z + 0.099], [span - 0.144, 1.472, 0.038], "#67899d");
    add(`door-frame-${end}`, [x, 1.34, z + 0.104], [0.058, 2.09, 0.04], trim);
    add(`handle-${end}`, [x + span * 0.22, 0.686, z + 0.102], [0.046, 0.24, 0.036], alloy);
    add(`step-${end}`, [x, 0.312, z + 0.095], [span, 0.068, 0.05], "#f1b552");
    add(`corner-${end}`, [sign * 4.241, 1.53, 0], [0.388, 2.46, depth], blue, "cylinder");
    add(`bumper-${end}`, [sign * 4.345, 0.414, 0], [0.46, 0.316, depth + 0.034], trim, "cylinder");
    add(`plate-${end}`, [sign * 4.538, 0.556, 0], [0.104, 0.176, 0.518], "#eab74e");
    for (const side of [-1, 1]) {
      add(`${front ? "headlamp" : "taillight"}-${side < 0 ? "l" : "r"}`, [sign * 4.373, 0.826, side * 0.797],
        [0.408, front ? 0.208 : 0.37, 0.524], front ? ivory : red, "sphere");
    }
    rod(`mirror-arm-${sign < 0 ? "l" : "r"}`, [4.15, 2.56, sign * 1.06], [4.432, 2.47, sign * 1.16], 0.054, trim);
    add(`mirror-${sign < 0 ? "l" : "r"}`, [4.413, 2.3, sign * 1.166], [0.123, 0.378, 0.108], rubber);
  }
  add("windshield", [4.427, 1.8, 0], [0.176, 1.46, 1.954], glass, "box", [0, 0, 0.08]);
  add("destination-board", [4.468, 2.67, 0], [0.13, 0.242, 1.836], rubber);
  add("led-dest", [4.545, 2.67, 0], [0.042, 0.106, 1.254], "#ffb75f");
  add("grille", [4.438, 0.882, 0], [0.104, 0.152, 0.916], rubber);
  add("rear-glass", [-4.421, 2.016, 0], [0.158, 1.074, 1.836], glass);
  for (let i = 0; i < 2; i++) {
    add(`vent-${i}`, [-4.423, 1.056 + i * 0.132, 0], [0.098, 0.064, 1.342], trim);
  }
}

function deliveryScooter({ add, rod }: VehicleDrawing) {
  const paint = "#e4e6db";
  const aqua = "#36858e";
  add("", [0.182, 0.296, 0], [0.524, 0.084, 0.422], trim);
  add("foot-mat", [0.181, 0.356, 0], [0.39, 0.036, 0.38], rubber);
  for (const x of [0.676, -0.632]) {
    const end = x > 0 ? "f" : "r";
    add(`wheel-${end}`, [x, 0.231, 0], [0.462, 0.462, 0.146], rubber, "torus");
    add(`rim-${end}`, [x, 0.231, 0], [0.254, 0.126, 0.254], alloy, "cylinder", axle);
    add(`hub-${end}`, [x, 0.231, 0], [0.138, 0.168, 0.138], trim, "cylinder", axle);
    add(`fender-${end}`, [x, 0.512, 0], [0.256, 0.07, 0.216], paint);
    for (const sign of [-1, 1]) {
      add(`fender-${end}-${sign < 0 ? "back" : "front"}`, [x + sign * 0.18, 0.446, 0],
        [0.198, 0.064, 0.21], paint, "box", [0, 0, -sign * 0.803]);
    }
  }
  add("fairing", [-0.323, 0.515, 0], [0.936, 0.44, 0.518], paint, "sphere");
  add("seat", [-0.144, 0.72, 0], [0.654, 0.163, 0.42], "#423936", "sphere");
  add("rack", [-0.641, 0.641, 0], [0.604, 0.066, 0.458], trim);
  add("delivery-box", [-0.641, 0.87, 0], [0.548, 0.392, 0.532], aqua);
  add("lid", [-0.641, 1.101, 0], [0.594, 0.07, 0.566], "#255c66");
  add("latch", [-0.92, 1.022, 0], [0.064, 0.14, 0.094], alloy);
  add("taillight", [-0.867, 0.584, 0], [0.14, 0.108, 0.324], red);
  add("plate", [-0.919, 0.478, 0], [0.04, 0.147, 0.206], "#f1efdc", "box", [0, 0, -0.17]);
  add("front-shield", [0.411, 0.598, 0], [0.116, 0.662, 0.426], paint, "box", [0, 0, -0.196]);
  add("head-shell", [0.463, 0.898, 0], [0.34, 0.228, 0.472], paint, "sphere");
  add("headlamp", [0.592, 0.896, 0], [0.154, 0.152, 0.268], ivory, "sphere");
  add("handlebar", [0.347, 0.943, 0], [0.04, 0.676, 0.04], trim, "cylinder", axle);
  for (const side of [-1, 1]) {
    const id = side < 0 ? "l" : "r";
    const z = side * 0.096;
    rod(`fork-${id}`, [0.676, 0.231, z], [0.455, 0.881, z], 0.05, alloy);
    rod(`swingarm-${id}`, [-0.632, 0.231, z], [-0.195, 0.438, z], 0.077, trim);
    rod(`spring-${id}`, [-0.632, 0.231, z], [-0.729, 0.641, z], 0.04, "#a06443");
    rod(`mirror-arm-${id}`, [0.363, 0.943, side * 0.208], [0.422, 1.087, side * 0.292], 0.024, trim);
    add(`mirror-${id}`, [0.429, 1.091, side * 0.292], [0.092, 0.106, 0.128], trim, "sphere");
    add(`grip-${id}`, [0.347, 0.943, side * 0.271], [0.064, 0.15, 0.064], rubber, "cylinder", axle);
    add(`indicator-${id}`, [0.526, 0.886, side * 0.192], [0.118, 0.076, 0.1], "#e8a049", "sphere");
    add(`reflector-${id}`, [-0.641, 0.839, side * 0.281], [0.452, 0.064, 0.03], "#e2dad1");
  }
}

/** 장면 예산에 여유가 있을 때만 호출한다. 기존 대표 도형의 ID와 부품 묶음을 유지한다. */
export function detailStudioVehicleProp(
  prop: StudioAsset3dWebtoonPropEntry,
  parts: readonly Bg3dPrimitiveItem[],
  anchor: readonly [number, number],
  idPrefix: string,
): readonly Bg3dPrimitiveItem[] {
  const main = parts.find((item) => item.id === `${idPrefix}-${prop.id}` && item.tags.includes("varco3d-prop"));
  const details = parts.find((item) => item.tags.includes("varco3d-prop-detail"));
  if (!main || !details || prop.category !== "vehicle") return parts;
  // 원고의 componentRef.id에는 콜론이 허용되지 않는다. 배치 화면의 대표 소품과 같은 ID로 묶는다.
  const componentRef = { id: prop.id, name: prop.labelKo };
  const draw = vehicleDrawing({ ...main, componentRef }, details.tags, anchor);
  switch (prop.id) {
    case "prop_commuter_bicycle": bicycle(draw); break;
    case "prop_city_bus": cityBus(draw, prop.footprintMeters); break;
    case "prop_yellow_sedan_taxi": passengerCar(draw, prop.footprintMeters, true); break;
    case "prop_white_hatchback_car": passengerCar(draw, prop.footprintMeters, false); break;
    case "prop_delivery_scooter": deliveryScooter(draw); break;
    default: return parts;
  }
  return draw.result;
}
