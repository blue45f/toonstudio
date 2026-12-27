import type { SetPartOptions, StudioBg3dLocationDrawing } from "./studio-bg3d-location-drawing";

type Drawing = StudioBg3dLocationDrawing;
type Point = readonly [number, number];

const sides = [-1, 1] as const;
const north = { wall: "north" } as const;
const gold = "#c99a53";
const iron = "#384048";

/** 정면에서 본 두 점 사이에 실제 빗변 길이의 판을 놓는다. */
function beam(d: Drawing, name: string, [x, y]: Point, [u, v]: Point, z: number,
  thickness: number, depth: number, color: string, options?: SetPartOptions) {
  d.box(name, [(x + u) / 2, (y + v) / 2, z], [Math.hypot(u - x, v - y), thickness, depth], color,
    { ...options, rotation: [0, 0, Math.atan2(v - y, u - x)] });
}

function disc(d: Drawing, name: string, x: number, y: number, z: number, diameter: number,
  color: string, options?: SetPartOptions) {
  d.shape("cylinder", name, [x, y, z], [diameter, 0.036, diameter], color, { ...options, rotation: [Math.PI / 2, 0, 0] });
}

// 삼각기둥의 단면은 외접원 반지름의 1.5배가 높이이고 무게중심은 밑변에서 1/3 지점이다.
function triangle(d: Drawing, name: string, x: number, base: number, z: number, width: number,
  height: number, depth: number, color: string, options?: SetPartOptions) {
  d.shape("triangularPrism", name, [x, base + height / 3, z], [width * 2 / Math.sqrt(3), depth, height * 4 / 3],
    color, { ...options, rotation: [-Math.PI / 2, 0, 0] });
}

function sectCourtyard(d: Drawing) {
  const { back, right, box, shape, pole } = d;
  const tile = "#344655", wood = "#723e34", jade = "#38665e", stone = "#9a9990";
  const half = right * 0.51, ridge = back + 1.03, eaves = 3.08;
  const run = 0.74, rise = 0.65, pitch = Math.atan2(rise, run);
  const front = ridge + run;
  for (const s of sides) {
    const x = s * (right + half) / 2;
    const span = right - half;
    box("회벽 기단", [x, 0.29, ridge], [span, 0.58, 0.35], "#767b79");
    box("문파 담장", [x, 1.21, ridge], [span - 0.08, 1.3, 0.22], "#d9cdb4");
    box("담장 기와", [x, 1.94, ridge], [span, 0.18, 0.52], tile);
    box("담장 용마루", [x, 2.07, ridge], [span, 0.1, 0.19], "#526577");
    box("담장 끝기둥", [s * (right - 0.14), 1.06, ridge], [0.24, 2.12, 0.38], wood);
  }
  for (let i = 0; i < 3; i++) {
    box("산문 돌계단", [0, 0.08 + i * 0.16, ridge + 0.16 - i * 0.12],
      [2 * half + 0.5 - i * 0.2, 0.16, 1.84 - i * 0.24], i === 1 ? "#858882" : stone);
  }
  box("산문 안쪽 그늘", [0, 1.67, ridge - 0.21], [half * 2, 2.38, 0.14], "#362b2b");
  box("산문 대들보", [0, 2.88, ridge], [half * 2, 0.19, 0.31], wood);
  for (const x of [0, half - 0.19, 0.19 - half]) {
    box("마루대 받침", [x, 3.3, ridge], [0.18, 0.76, 0.2], wood);
  }
  for (const s of sides) {
    const x = s * (half - 0.19);
    for (const z of [ridge - 0.53, ridge + 0.38]) {
      box("사각 주춧돌", [x, 0.61, z], [0.43, 0.26, 0.43], "#7c8280");
      shape("cylinder", "산문 주칠 기둥", [x, 1.71, z], [0.27, 2.02, 0.27], wood);
      box("기둥머리 받침", [x, 2.74, z], [0.48, 0.17, 0.41], jade);
    }
    box("처마 받침보", [x, 2.91, ridge], [0.38, 0.18, 1.56], wood);
    box("산문 판문", [s * half / 2, 1.58, ridge - 0.08], [half - 0.09, 2.2, 0.14], "#864935");
    for (let i = 1; i < 6; i++) {
      box("판문 살대", [s * half * i / 6, 1.56, ridge + 0.01], [0.038, 2.1, 0.05], "#62372e");
    }
    for (const y of [0.8, 2.16]) box("판문 띠쇠", [s * half / 2, y, ridge + 0.055], [half - 0.08, 0.095, 0.06], iron);
    pole("문고리 못", [s * 0.26, 1.58, ridge - 0.04], [s * 0.26, 1.58, ridge + 0.12], 0.1, iron);
    disc(d, "황동 문고리 받침", s * 0.26, 1.58, ridge + 0.075, 0.23, gold);
    shape("torus", "산문 고리", [s * 0.26, 1.5, ridge + 0.12], [0.18, 0.19, 0.045], iron);
    // 처마 끝을 치켜올리고 추녀마루를 대각으로 이어 기와의 단면을 가린다.
    const slope = Math.hypot(run, rise);
    const z = ridge + s * run / 2;
    box("청기와 지붕", [0, eaves + rise / 2, z], [half * 2, 0.16, slope], tile, { rotation: [s * pitch, 0, 0] });
    for (const end of sides) {
      const lift = 0.22;
      const edge = half + 0.68;
      box("들린 추녀", [end * (edge + half) / 2, eaves + (rise + lift) / 2, z],
        [Math.hypot(0.68, lift), 0.18, slope + 0.12], tile, { rotation: [s * pitch, 0, end * Math.atan2(lift, 0.68)] });
      pole("추녀마루", [end * half, eaves + rise + 0.06, ridge],
        [end * edge, eaves + lift + 0.07, ridge + s * run], 0.14, "#607485");
      beam(d, "추녀 단청", [end * half, eaves - 0.05], [end * edge, eaves + lift - 0.05],
        ridge + s * run, 0.15, 0.2, jade);
    }
    box("처마 단청", [0, eaves - 0.08, ridge + s * run], [half * 2, 0.17, 0.16], jade);
    pole("용마루 끝 장식", [s * half, eaves + rise + 0.05, ridge],
      [s * (half + 0.74), eaves + rise + 0.28, ridge], 0.21, tile);
  }
  for (let i = -11; i <= 11; i++) {
    const x = half * i / 11;
    pole("수키와", [x, eaves + 0.1, front], [x, eaves + rise + 0.1, ridge], 0.098, "#54697a");
  }
  box("산문 용마루", [0, eaves + rise + 0.09, ridge], [half * 2, 0.2, 0.24], tile);
  box("산문 현판 금테", [0, 2.77, front], [1.32, 0.49, 0.13], gold);
  box("산문 먹빛 현판", [0, 2.77, front + 0.07], [1.23, 0.41, 0.06], "#243739");
  for (const x of [-0.31, 0, 0.31]) {
    box("현판 문장", [x, 2.77, front + 0.115], [0.15, 0.15, 0.04], gold, { rotation: [0, 0, Math.PI / 4] });
  }
  for (const s of sides) {
    const x = s * (half - 0.54);
    pole("등롱 끈", [x, 2.99, front], [x, 2.73, front], 0.035, wood);
    shape("sphere", "홍등", [x, 2.55, front], [0.36, 0.43, 0.36], "#b04b32", { glow: 0.22 });
    for (const y of [2.34, 2.76]) shape("cylinder", "홍등 테", [x, y, front], [0.19, 0.055, 0.19], gold);
    pole("등롱 술", [x, 2.33, front], [x, 2.14, front], 0.065, "#ba7936");
    const flag = s * (right - 0.68);
    box("깃대 받침", [flag, 0.16, front], [0.47, 0.32, 0.47], stone);
    pole("문파 깃대", [flag, 0.32, front], [flag, 3.23, front], 0.075, wood);
    pole("깃발 가로대", [flag - 0.39, 3.02, front], [flag + 0.39, 3.02, front], 0.064, gold);
    box("연무장 군청 깃발", [flag, 2.33, front + 0.046], [0.63, 1.39, 0.035], "#30465f");
    disc(d, "깃발 문장", flag, 2.49, front + 0.077, 0.34, "#d0ae69");
    box("깃발 금실", [flag, 1.76, front + 0.076], [0.63, 0.066, 0.031], gold);
    box("연무장 측면 경계", [s * 1.85, 0.01, 0.29], [0.046, 0.02, 3.14], "#c8b694");
    box("연무장 정면 경계", [0, 0.01, 0.29 + s * 1.59], [3.74, 0.02, 0.04], "#c8b694");
  }
  const dummy = d.left + 0.93;
  box("목인장 주춧돌", [dummy, 0.115, -0.13], [0.66, 0.23, 0.6], stone);
  shape("cylinder", "수련용 목인장", [dummy, 1.01, -0.13], [0.28, 1.66, 0.28], "#97664a");
  for (const s of sides) {
    pole("목인장 팔", [dummy, 1.23 + s * 0.12, -0.13], [dummy + 0.48, 1.32 + s * 0.12, -0.13 + s * 0.34], 0.09, "#765139");
  }
  for (const y of [0.7, 1.58]) shape("cylinder", "목인장 밧줄", [dummy, y, -0.13], [0.31, 0.12, 0.31], "#c6a06c");
}

function overpassCamp(d: Drawing) {
  const { left, right, back, box, shape, pole } = d;
  const concrete = "#83857d", dust = "#aa9d86", rust = "#8b5039", road = "#42494c", warning = "#d29d42";
  const z = back + 1.06, edge = z + 0.81, span = -0.68 - left - 0.14;
  const deckX = -0.68 - span / 2;
  box("잔존 교량 슬래브", [deckX, 3.05, z], [span, 0.34, 1.7], concrete);
  box("갈라진 아스팔트", [deckX - 0.04, 3.26, z], [span - 0.08, 0.09, 1.68], road);
  for (const s of sides) {
    box("교량 하부 철골", [deckX, 2.81, z + s * 0.53], [span - 0.12, 0.16, 0.21], iron);
    box("교량 가장자리 턱", [deckX, 3.35, z + s * 0.79], [span, 0.14, 0.14], dust);
    for (let i = 0; i < 4; i++) {
      box("방호 난간 기둥", [left + 0.25 + i * (span - 0.27) / 3, 3.63, z + s * 0.79], [0.075, 0.5, 0.09], rust);
    }
    box("녹슨 방호 난간", [deckX, 3.82, z + s * 0.79], [span, 0.14, 0.08], "#706d5e");
  }
  for (const x of [left + 0.58, -1.1]) {
    box("교각 기초", [x, 0.22, z], [0.83, 0.44, 1.31], "#6c706c");
    box("지지 교각", [x, 1.4, z], [0.49, 2.16, 0.8], concrete);
    box("교량 받침", [x, 2.6, z], [0.82, 0.28, 1.56], dust);
    for (const y of [0.67, 0.95]) box("교각 경고 띠", [x, y, z], [0.51, 0.14, 0.82], warning);
  }
  for (let i = 0; i < 5; i++) {
    const depth = z - 0.65 + i * 0.32;
    const tip = -0.13 + 0.08 * Math.sin(i * 4);
    pole("파단면 노출 철근", [-0.71, 3.02, depth], [tip, 2.98 - 0.04 * i, depth], 0.045, rust);
    pole("휘어진 철근", [tip, 2.98 - 0.04 * i, depth], [tip + 0.13, 2.65 - 0.13 * i, depth + 0.07], 0.045, rust);
  }
  // 내려앉은 쪽의 받침 높이도 실제 경사에서 구한다.
  const start = 0.48, end = right - 0.21;
  const grade = 2.04 / (end - start);
  const level = (x: number) => 0.44 + grade * (x - start);
  const normal = Math.hypot(1, grade);
  const pier = end - 0.55;
  const bearing = level(pier) - 0.17 * normal;
  box("남은 교각", [pier, bearing / 2, z], [0.56, bearing, 1.05], concrete);
  beam(d, "기울어진 교좌", [pier - 0.41, level(pier - 0.41) - 0.26 * normal],
    [pier + 0.41, level(pier + 0.41) - 0.26 * normal], z, 0.19, 1.53, "#686b67");
  beam(d, "붕괴한 상판", [start, level(start)], [end, level(end)], z, 0.34, 1.7, concrete);
  beam(d, "경사 도로", [start, level(start) + 0.21 * normal], [end, level(end) + 0.21 * normal], z, 0.09, 1.68, road);
  for (const s of sides) {
    const rail = z + s * 0.76;
    for (let i = 0; i < 4; i++) {
      const x = start + 0.45 + i * (end - start - 0.54) / 3;
      box("파손 난간 지주", [x, level(x) + 0.52, rail], [0.07, 0.55, 0.08], rust);
    }
    beam(d, "끊긴 난간", [start + 0.27, level(start + 0.27) + 0.75], [end, level(end) + 0.75], rail, 0.12, 0.09, dust);
    beam(d, "퇴색한 차선", [start + 0.11, level(start + 0.11) + 0.26 * normal],
      [end, level(end) + 0.26 * normal], z + s * 0.47, 0.022, 0.066, warning);
  }
  box("파단부 콘크리트 더미", [0.53, 0.16, z], [0.64, 0.32, 1.23], "#74766d");
  for (let i = 0; i < 8; i++) {
    const h = 0.18 + (i % 3) * 0.09;
    box("콘크리트 파편", [0.39 + Math.cos(i * 2.4) * 0.56, h / 2, z - 0.68 + 0.23 * i],
      [0.51, h, 0.39], i % 2 ? dust : concrete, { rotation: [0, i * 0.34, 0] });
  }
  const tent = (left - 0.52) / 2;
  const half = Math.min(1.12, (right - 2.4) / 2);
  const entrance = z + 0.94;
  triangle(d, "피난 천막", tent, 0, z, 2 * half, 1.75, 1.86, "#737152");
  triangle(d, "천막 입구 그늘", tent, 0, entrance, half * 1.28, 1.42, 0.046, "#252e2c");
  for (const s of sides) {
    beam(d, "방수포 지붕", [tent, 1.76], [tent + s * half, 0.03], z, 0.07, 1.96, s < 0 ? "#686b4d" : "#90906a");
    pole("천막 골조", [tent + s * half, 0, entrance + 0.05], [tent, 1.77, entrance + 0.05], 0.06, "#ad9c71");
    pole("천막 고정 줄", [tent, 1.75, entrance], [tent + s * (half + 0.13), 0.06, entrance + 0.44], 0.022, "#ccb990");
    box("천막 말뚝", [tent + s * (half + 0.13), 0.085, entrance + 0.44], [0.07, 0.17, 0.07], iron);
    pole("전등 전선", [tent, 2.11, edge], [tent + s * (span / 2 - 0.46), 2.77, edge - 0.22], 0.025, iron);
    for (const t of [0.28, 0.72]) {
      shape("sphere", "비상 전구", [tent + s * (span / 2 - 0.46) * t, 2.06 + 0.66 * t, edge - 0.22 * t],
        [0.12, 0.15, 0.12], "#ffcc7e", { glow: 0.6 });
    }
  }
  const sign = left + 1.18;
  for (const s of sides) box("표지판 고정대", [sign + 0.65 * s, 3.61, edge + 0.03], [0.065, 0.54, 0.12], iron);
  box("낡은 표지판", [sign, 3.63, edge + 0.092], [1.66, 0.76, 0.08], "#446357");
  box("우회로 화살표", [sign - 0.06, 3.64, edge + 0.15], [1.04, 0.09, 0.04], "#d3d2af");
  for (const s of sides) beam(d, "우회로 화살촉", [sign + 0.47, 3.64], [sign + 0.2, 3.64 + s * 0.21],
    edge + 0.15, 0.09, 0.04, "#d3d2af");
  const drum = -0.84, fire = back + 2.27;
  shape("cylinder", "드럼통 화로", [drum, 0.29, fire], [0.48, 0.58, 0.48], "#734738");
  for (const y of [0.12, 0.46, 0.58]) shape("cylinder", "화로 철띠", [drum, y, fire], [0.51, 0.045, 0.51], iron);
  shape("cylinder", "불씨", [drum, 0.61, fire], [0.43, 0.035, 0.43], "#ea8241", { glow: 0.52 });
  for (const s of sides) shape("cone", "장작 불꽃", [drum + 0.072 * s, 0.75, fire], [0.18, s < 0 ? 0.42 : 0.32, 0.22],
    s < 0 ? "#f5944c" : "#ffcf77", { glow: 0.45, rotation: [0, 0, 0.18 * s] });
  for (let i = 0; i < 3; i++) {
    const x = right - (i === 0 ? 1.41 : 0.66), y = i === 2 ? 0.735 : 0.245;
    box("구호품 상자", [x, y, fire], [0.71, 0.49, 0.52], i === 1 ? "#6d7058" : "#99805f");
    for (const s of sides) box("결속 띠", [x + s * 0.22, y, fire], [0.052, 0.5, 0.54], "#474c43");
    box("물자 라벨", [x, y, fire + 0.272], [0.21, 0.13, 0.03], "#dccfa7");
  }
  for (const s of sides) {
    const x = s * (right - 1.04);
    box("도로 차단대 받침", [x, 0.17, -0.31], [1.68, 0.34, 0.47], concrete);
    box("경고판", [x, 0.48, -0.31], [1.62, 0.34, 0.24], "#484744");
    for (const offset of [-0.6, -0.2, 0.2, 0.6]) {
      box("경고 사선", [x + offset, 0.48, -0.18], [0.17, 0.31, 0.032], warning, { rotation: [0, 0, -0.41] });
    }
    box("낡은 도로 경계선", [s * 1.85, 0.01, 0.78], [0.082, 0.02, 2.7], dust);
  }
}

function palaceHall(d: Drawing) {
  const { box, shape, back, height, right } = d;
  const scarlet = "#923c32", lacquer = "#662b26", jade = "#2b6257", ivory = "#e3ce9c";
  const half = right * 0.62, top = height - 0.76;
  const base = 0.96, span = top - base;
  box("일월오봉도 남빛 비단", [0, (top + 0.47) / 2, back + 0.14], [half * 2, top - 0.47, 0.14], "#29475c", north);
  for (const s of sides) {
    box("병풍 세로 금테", [s * half, (top + 0.47) / 2, back + 0.24], [0.082, top - 0.47, 0.19], gold, north);
    disc(d, s < 0 ? "오봉도 달" : "오봉도 해", s * half * 0.69, top - 0.49, back + 0.23, 0.55,
      s < 0 ? "#f5e9bf" : "#dc6246", { ...north, glow: 0.12 });
  }
  for (let i = -2; i <= 2; i++) {
    const tier = 2 - Math.abs(i);
    const x = i * half * 0.35, h = span * (0.54 + tier * 0.18), z = back + 0.24 + tier * 0.055;
    triangle(d, "오봉도 청산", x, base, z, half * 0.57, h, 0.05, "#426f78", north);
    triangle(d, "오봉도 옥빛 능선", x - half * 0.045, base, z + 0.042, half * 0.42, h * 0.83, 0.05,
      tier % 2 ? "#53917b" : "#367462", north);
    shape("sphere", "물안개", [x, base + 0.05, back + 0.42], [half * 0.39, 0.21, 0.085], "#a6c3ac", north);
  }
  box("오봉도 물결", [0, 0.755, back + 0.31], [half * 2, 0.44, 0.19], "#356775", north);
  for (const s of sides) {
    const tree = s * half * 0.84;
    box("오봉도 폭포", [s * half * 0.51, base + 0.46, back + 0.37], [0.08, 0.97, 0.046], "#bbd3cc", north);
    beam(d, "오봉도 적송", [tree, base], [tree - s * 0.19, base + 1.14], back + 0.358, 0.084, 0.062, "#b36c49", north);
    for (let i = 0; i < 3; i++) {
      shape("sphere", "적송 솔잎", [tree - s * (i % 2 ? 0.29 : 0.125), base + 0.63 + i * 0.26, back + 0.414],
        [0.74 - i * 0.098, 0.23, 0.1], i === 1 ? "#496d4b" : "#608954", north);
    }
  }
  // 기둥 위에 공포와 대들보를 쌓고, 금박 문양은 대들보 앞면에 단다.
  const header = height - 0.78;
  for (const s of sides) {
    const x = s * right * 0.765, z = back + 0.82;
    box("화강석 초석", [x, 0.17, z], [0.71, 0.34, 0.71], "#908474", north);
    shape("cylinder", "주칠 원기둥", [x, header / 2, z], [0.44, header - 0.51, 0.44], scarlet, north);
    for (const y of [0.46, header - 0.44]) shape("cylinder", "기둥 금띠", [x, y, z], [0.466, 0.076, 0.466], gold, north);
    box("기둥머리 공포", [x, header - 0.19, z], [0.69, 0.18, 0.67], jade, north);
    box("공포 받침", [x, header - 0.05, z], [1.04, 0.13, 0.74], "#436782", north);
    const wall = { wall: s < 0 ? "west" : "east" } as const;
    const sideX = s * (right - 0.11);
    box("하인방", [sideX, 0.35, 0], [0.19, 0.25, -2 * back - 0.25], lacquer, wall);
    box("측면 단청", [sideX, header + 0.21, 0], [0.22, 0.39, -2 * back - 0.25], jade, wall);
    for (const depth of [back * 0.45, 0, -back * 0.45]) {
      box("측면 기둥", [sideX, header / 2, depth], [0.23, header, 0.24], scarlet, wall);
    }
  }
  box("단청 대들보", [0, header + 0.2, back + 0.82], [right * 2 - 0.48, 0.41, 0.61], jade, north);
  box("단청 붉은 도리", [0, header + 0.48, back + 0.82], [right * 2 - 0.48, 0.16, 0.68], scarlet, north);
  for (const y of [header + 0.054, header + 0.334]) box("대들보 금선", [0, y, back + 1.13], [right * 2 - 0.51, 0.038, 0.046], gold, north);
  for (let i = -6; i <= 6; i++) {
    const x = i * right * 0.137;
    box("단청 연화문", [x, header + 0.2, back + 1.15], [0.21, 0.21, 0.06],
      i % 2 ? "#7aad99" : ivory, { ...north, rotation: [0, 0, Math.PI / 4] });
    disc(d, "연화문 꽃심", x, header + 0.2, back + 1.196, 0.108, scarlet, north);
  }
  for (let i = 0; i < 3; i++) {
    const depth = 2.2 - i * 0.24, width = right * 0.97 - i * 0.34;
    box("어좌 단상", [0, 0.085 + 0.17 * i, back + 0.1 + depth / 2], [width, 0.17, depth], lacquer);
    box("단상 모서리 금박", [0, 0.135 + 0.17 * i, back + 0.11 + depth], [width, 0.042, 0.05], gold);
  }
  const seat = back + 1.12;
  for (const s of sides) {
    const x = 0.65 * s;
    for (const z of [seat - 0.31, seat + 0.31]) {
      box("어좌 다리", [x, 0.765, z], [0.16, 0.51, 0.16], lacquer);
      box("어좌 족대", [x, 0.576, z], [0.19, 0.13, 0.19], gold);
    }
    box("팔걸이 기둥", [x, 1.22, seat + 0.31], [0.115, 0.49, 0.115], gold);
    box("어좌 팔걸이", [x, 1.46, seat], [0.17, 0.13, 0.97], scarlet);
    shape("sphere", "황금 여의주", [x, 1.52, seat + 0.41], [0.2, 0.2, 0.2], gold);
    box("어좌 등받이 금장", [x, 1.59, seat - 0.36], [0.095, 1.24, 0.16], gold);
  }
  box("어좌 좌판", [0, 1.02, seat], [1.56, 0.16, 0.86], scarlet);
  box("홍색 방석", [0, 1.149, seat + 0.04], [1.16, 0.11, 0.63], "#b84b40");
  box("어좌 등받이", [0, 1.57, seat - 0.38], [1.32, 1.11, 0.14], lacquer);
  disc(d, "어좌 금박 원문", 0, 1.68, seat - 0.295, 0.68, gold);
  disc(d, "금박 원문 속칠", 0, 1.68, seat - 0.266, 0.54, scarlet);
  box("어좌 금장 문양", [0, 1.68, seat - 0.228], [0.26, 0.26, 0.05], gold, { rotation: [0, 0, Math.PI / 4] });
  for (const s of sides) beam(d, "어좌 용마루", [0, 2.14], [s * 0.75, 2.24], seat - 0.38, 0.115, 0.19, gold);
  const start = back + 2.3, end = d.front - 0.26;
  box("어도 주단", [0, 0.01, (start + end) / 2], [1.97, 0.02, end - start], "#843934");
  for (const s of sides) box("주단 금실", [s * 0.9, 0.02, (start + end) / 2], [0.05, 0.018, end - start], gold);
}

function academyLibrary(d: Drawing) {
  const { box, shape, pole } = d;
  const walnut = "#553a32", oak = "#8f603f", midnight = "#253347";
  const bindings = ["#813e45", "#365762", "#946545", "#4b526e", "#4d695c", "#693e4d", "#b58b56"];
  const top = 3.18 + (d.height - 4.56) * 0.21, step = (top - 0.18) / 4;
  const radiusX = d.right - 0.37, radiusZ = -d.back * 0.79;
  // 뒷벽 중앙에 붙인 하나의 곡면 책장이다. 각 칸의 양 끝은 같은 타원 위 이웃 기둥을 공유한다.
  const end = (i: number): Point => {
    const angle = (i - 3.5) * 0.38;
    return [radiusX * Math.sin(angle), d.back + 0.06 + radiusZ * (1 - Math.cos(angle))];
  };
  for (let i = 0; i <= 7; i++) {
    const [x, z] = end(i);
    const angle = (i - 3.5) * 0.38;
    const dx = -radiusZ * Math.sin(angle), dz = radiusX * Math.cos(angle);
    const shift = 0.28 / Math.hypot(dx, dz);
    shape("cylinder", "서가 조각 기둥", [x + shift * dx, (top + 0.3) / 2, z + shift * dz],
      [0.25, top + 0.3, 0.25], oak, north);
  }
  for (let i = 0; i < 7; i++) {
    const [x, z] = end(i), [u, v] = end(i + 1);
    const width = Math.hypot(u - x, v - z), yaw = Math.atan2(z - v, u - x);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (across: number, y: number, depth: number): [number, number, number] =>
      [(x + u) / 2 + across * c + depth * s, y, (z + v) / 2 - across * s + depth * c];
    const options = { ...north, rotation: [0, yaw, 0] } as const;
    box("원형 서가 뒤판", at(0, (top + 0.16) / 2, 0.055), [width, top + 0.16, 0.11], i === 3 ? midnight : "#352b2c", options);
    box("서가 돌림띠", at(0, top + 0.15, 0.22), [width, 0.21, 0.55], oak, options);
    if (i === 3) {
      const diameter = Math.min(1.74, width * 0.84);
      const y = top - 1.1, face = at(0, y, 0.12)[2];
      box("천문 시계 하단", at(0, 0.29, 0.22), [width, 0.58, 0.44], walnut, north);
      disc(d, "천문 시계 황동 테", 0, y, face, diameter, gold, north);
      disc(d, "천구 별자리판", 0, y, face + 0.032, diameter - 0.102, "#233e53", north);
      for (const sign of sides) {
        shape("torus", "천구 황도", [0, y, face + 0.064], [diameter * 0.79, diameter * 0.39, 0.039],
          sign < 0 ? "#5eacac" : "#b29365", { ...north, rotation: [0, 0, sign * 0.68] });
        for (const axis of [0, 1]) {
          const offset = sign * (diameter / 2 - 0.078);
          box("천구 방위표", [axis ? offset : 0, y + (axis ? 0 : offset), face + 0.063], [0.095, 0.095, 0.042],
            "#efd79b", { ...north, rotation: [0, 0, Math.PI / 4] });
        }
      }
      shape("sphere", "천문 시계 태양", [0, y, face + 0.096], [0.26, 0.26, 0.17], "#f0bd72", { ...north, glow: 0.34 });
      pole("시계추 봉", [0, y - diameter / 2, face], [0, 0.81, face], 0.032, gold, north);
      disc(d, "시계추", 0, 0.84, face + 0.027, 0.25, gold, north);
      continue;
    }
    for (let row = 0; row <= 4; row++) {
      const level = 0.18 + row * step;
      box("원형 서가 선반", at(0, level, 0.24), [width - 0.09, 0.095, 0.48], walnut, options);
      if (row === 4) continue;
      const start = level + 0.047;
      const usable = width - 0.29;
      const divider = 0.32 + ((i + row) % 3) * 0.08;
      const edges = [0, divider, divider + 0.16, 1];
      for (let k = 0; k < 3; k++) {
        const offset = (edges[k] + edges[k + 1] - 1) * usable / 2;
        const w = (edges[k + 1] - edges[k]) * usable - 0.014;
        const h = step * (0.61 + ((i + k * 3 + row * 2) % 5) * 0.05);
        box("가죽 장정 마도서", at(offset, start + h / 2, 0.277), [w, h, 0.31],
          bindings[(i * 4 + row * 3 + k) % bindings.length], options);
        if (k === 1 && row === i % 4) {
          box("책등 금박", at(offset, start + h * 0.78, 0.443), [w, 0.052, 0.03], "#d0aa6c", options);
        }
      }
    }
    if (i === 1) {
      const rail = 0.24;
      const reach = (y: number) => 1.24 - 0.73 * y / top;
      for (const side of sides) {
        pole("서가 사다리", at(rail * side, 0.01, reach(0)), at(rail * side, top, reach(top)), 0.089, "#b28655", north);
      }
      for (let rung = 1; rung <= 8; rung++) {
        const y = rung * top / 9;
        pole("사다리 발판", at(-rail, y, reach(y)), at(rail, y, reach(y)), 0.064, "#a4815a", north);
      }
    }
  }
}

function bossDungeon(d: Drawing) {
  const { box, shape, pole, back, right, height } = d;
  const basalt = "#383b50", slate = "#53586b", bronze = "#99764e", seal = "#76c7ca";
  const spring = height * 0.45;
  const radius = Math.min(right * 0.39, height * 0.36);
  const gate = back + 0.34;
  const glow = { ...north, glow: 0.38 };
  box("현무암 내벽", [0, height / 2, back + 0.142], [right * 2 - 0.19, height - 0.04, 0.17], "#292e41", north);
  box("보스 문 하부", [0, spring / 2, gate - 0.08], [2 * radius, spring, 0.106], "#181c2c", north);
  disc(d, "보스 문 상부", 0, spring, gate - 0.056, 2 * radius, "#181c2c", north);
  for (const sign of sides) {
    const x = sign * (radius + 0.21);
    box("관문 문설주", [x, spring / 2, gate], [0.44, spring, 0.51], slate, north);
    for (const y of [0.14, spring - 0.13]) box("문설주 받침", [x, y, gate], [0.67, 0.28, 0.66], basalt, north);
    box("봉인선", [sign * radius, spring / 2, gate + 0.27], [0.049, spring, 0.048], seal, glow);
    for (let i = 0; i < 5; i++) {
      const across = (i + 0.5) * radius / 5;
      const h = spring + Math.sqrt(radius ** 2 - (across + radius * 0.097) ** 2) - 0.03;
      box("관문 세로 철판", [sign * across, h / 2, gate], [radius * 0.188, h, 0.106],
        i % 2 ? "#272b3b" : "#32364a", north);
    }
    for (const y of [0.45, spring * 0.79, spring + 0.38]) {
      box("관문 경첩", [sign * radius * 0.76, y, gate + 0.096], [radius * 0.56, 0.16, 0.115], "#555266", north);
      disc(d, "경첩 대못", sign * radius * 0.56, y, gate + 0.168, 0.11, bronze, north);
    }
    const buttress = sign * (right - 0.84);
    box("외곽 석주", [buttress, height * 0.41, back + 0.43], [0.62, height * 0.82, 0.62], basalt, north);
    box("석주 관석", [buttress, height * 0.82, back + 0.43], [0.88, 0.24, 0.77], slate, north);
    box("석주 음각", [buttress, height * 0.45, back + 0.758], [0.25, height * 0.62, 0.054], "#1a2033", north);
    box("수호 각인", [buttress, height * 0.66, back + 0.812], [0.27, 0.27, 0.09],
      seal, { ...glow, rotation: [0, 0, Math.PI / 4] });
    beam(d, "아치 버팀돌", [x, spring + 0.18], [buttress, height * 0.76], gate + 0.04, 0.32, 0.25, slate, north);
    for (const i of [0, 1, 2]) {
      const h = 1.25 + i * 0.55;
      box("쐐기 석재", [sign * (right - 0.24), h / 2, back + 0.58 + i * 0.43], [0.44, h, 0.41], slate, north);
    }
    const wall = { wall: sign < 0 ? "west" : "east" } as const;
    for (let k = 0; k < 3; k++) {
      const z = (k - 1) * d.front * 0.45 + 0.48;
      box("회랑 부벽", [sign * (right - 0.16), height / 2, z], [0.32, height, 0.54], basalt, wall);
      box("회랑 청동 띠", [sign * (right - 0.18), height * 0.72, z], [0.36, 0.12, 0.62], bronze, wall);
    }
    // 문을 지키는 수정은 벽이 아닌 바닥의 독립된 육각 제단 위에 세운다.
    const altar = sign * (radius + 0.75), z = back + 1.53;
    shape("hexPrism", "수호석 기단", [altar, 0.21, z], [0.86, 0.42, 0.86], basalt);
    shape("hexPrism", "수호석 받침", [altar, 0.69, z], [0.57, 0.62, 0.57], slate);
    shape("hexPrism", "청동 화반", [altar, 1.01, z], [0.77, 0.15, 0.77], bronze);
    shape("pyramid", "봉인 수정 하단", [altar, 1.21, z], [0.57, 0.36, 0.57],
      "#428597", { rotation: [Math.PI, 0, 0], glow: 0.18 });
    shape("pyramid", "봉인 수정", [altar, 1.78, z], [0.57, 0.78, 0.57], seal, { glow: 0.32 });
    for (const dx of sides) {
      pole("수정 고정쇠", [altar + dx * 0.28, 1.02, z], [altar + dx * 0.185, 1.34, z], 0.089, bronze);
    }
  }
  const arc = (i: number, r: number): Point => [r * Math.cos(i * Math.PI / 13), spring + r * Math.sin(i * Math.PI / 13)];
  for (let i = 0; i < 13; i++) {
    beam(d, "홍예돌", arc(i, radius + 0.21), arc(i + 1, radius + 0.21), gate, 0.46, 0.51,
      i === 6 ? bronze : i % 2 ? "#62677a" : slate, north);
    beam(d, "아치 봉인선", arc(i, radius), arc(i + 1, radius), gate + 0.27, 0.052, 0.048, seal, glow);
  }
  box("문틈의 빛", [0, (spring + radius) / 2, gate + 0.07], [0.042, spring + radius, 0.042], seal, glow);
  const eye = spring * 0.96;
  for (const sign of sides) {
    for (const up of sides) {
      beam(d, "봉인 문장", [sign * 0.78, eye], [0, eye + up * 0.95], gate + 0.17, 0.11, 0.13, bronze, north);
    }
  }
  disc(d, "봉인 원판", 0, eye, gate + 0.24, 1.02, bronze, north);
  disc(d, "봉인 원판 음각", 0, eye, gate + 0.272, 0.89, "#181d33", north);
  shape("sphere", "감시자의 눈", [0, eye, gate + 0.31], [0.72, 0.31, 0.118], seal, glow);
  shape("sphere", "감시자의 동공", [0, eye, gate + 0.36], [0.105, 0.27, 0.07], "#2e3344", north);

  // 마법진은 문 앞 석판에 새긴다. 배우가 서는 자리까지 높아지는 별도 단상은 두지 않는다.
  const r = Math.min(1.68, (-back - 1.4) / 2), center = back + 0.6 + r;
  shape("cylinder", "마법진 석판", [0, 0.014, center], [2 * r, 0.028, 2 * r], basalt);
  const mark = (i: number, scale: number): [number, number, number] => {
    const a = i * Math.PI / 6;
    return [Math.sin(a) * r * scale, 0.032, center + Math.cos(a) * r * scale];
  };
  for (let i = 0; i < 12; i++) {
    pole("마법진 테두리", mark(i, 0.92), mark(i + 1, 0.92), 0.036, bronze);
    if (i % 2 === 0) {
      pole("봉인 육망성", mark(i, 0.75), mark(i + 4, 0.75), 0.033, seal, { glow: 0.32 });
      shape("cylinder", "마법진 빛의 매듭", mark(i, 0.92), [0.13, 0.038, 0.13], seal, { glow: 0.28 });
    }
  }
}

export function drawStudioBg3dStorySet(draw: StudioBg3dLocationDrawing): boolean {
  switch (draw.id) {
    case "diorama_murim_sect_courtyard": sectCourtyard(draw); break;
    case "diorama_apocalypse_overpass_camp": overpassCamp(draw); break;
    case "diorama_joseon_palace_hall": palaceHall(draw); break;
    case "diorama_magic_academy_library": academyLibrary(draw); break;
    case "diorama_hunter_boss_dungeon": bossDungeon(draw); break;
    default: return false;
  }
  return true;
}
