import type { StudioBg3dLocationDrawing, SetPoint } from "./studio-bg3d-location-drawing";

/** 복도 표지와 게시물은 문 위에, 손잡이는 실제 사물함의 앞면에 붙인다. */
export function drawSchoolHallway(
  { back, height, left, right, front, box, shape }: StudioBg3dLocationDrawing,
  doors: readonly number[], lockers: readonly { readonly x: number; readonly z: number }[],
) {
  const wall = { wall: "north" } as const;
  const cream = "#fff5dd";
  const pine = "#265553";
  const green = "#529888";
  const iron = "#495363";
  for (const [i, x] of doors.entries()) {
    const side = i % 2 ? -1 : 1;
    box("교실 문 레일", [x, 2.15, back + 0.049], [1.18, 0.044, 0.098], iron, wall);
    box("교실 표지판", [x, 2.41, back + 0.035], [0.54, 0.225, 0.067], pine, wall);
    box("학년 띠", [x - 0.17, 2.408, back + 0.074], [0.092, 0.134, 0.015], i < 2 ? "#ffcb5b" : "#acdcea", wall);
    box("학급 이름표", [x + 0.056, 2.408, back + 0.074], [0.27, 0.045, 0.015], cream, wall);
    box("미닫이 손잡이", [x + side * 0.39, 1.04, back + 0.025], [0.043, 0.28, 0.064], iron, wall);
  }
  for (const { x, z } of lockers) {
    for (let slot = 0; slot < 4; slot++) {
      const cx = x - 0.675 + 0.45 * slot;
      box("사물함 이름표", [cx, 1.56, z + 0.233], [0.245, 0.063, 0.016], cream);
      box("사물함 손잡이", [cx - 0.126, 1.02, z + 0.245], [0.049, 0.12, 0.04], iron);
    }
  }
  for (const x of [-3.5, 3.5]) {
    box("알림판 테두리", [x, 2.26, back + 0.031], [1.67, 0.68, 0.06], iron, wall);
    box("학교 알림판", [x, 2.26, back + 0.066], [1.589, 0.598, 0.012], green, wall);
    [cream, "#ffc4a0", "#a8d8eb", cream].forEach((color, i) => {
      box("동아리 공지", [x - 0.539 + i * 0.358, 2.26 + (i % 2 ? 0.023 : -0.02), back + 0.082],
        [0.284, 0.436, 0.016], color, { ...wall, rotation: [0, 0, i % 2 ? -0.09 : 0.054] });
    });
  }
  const dial = { ...wall, rotation: [Math.PI / 2, 0, 0] } as const;
  shape("cylinder", "벽시계", [0, height - 0.665, back + 0.037], [0.531, 0.073, 0.531], pine, dial);
  shape("cylinder", "시계판", [0, height - 0.665, back + 0.086], [0.462, 0.024, 0.462], cream, dial);
  box("시침", [-0.054, height - 0.63, back + 0.106], [0.144, 0.022, 0.014], iron,
    { ...wall, rotation: [0, 0, -0.586] });
  box("분침", [0, height - 0.578, back + 0.119], [0.019, 0.19, 0.011], iron, wall);
  for (const z of [back + 0.64, front - 0.38]) {
    box("복도 바닥 띠", [0, 0.001, z], [right - left, 0.002, 0.064], "#79998e");
  }
}

/** 중앙 승하차 공간은 비우고 양쪽 입석 손잡이, 좌석과 출입문을 같은 간격으로 맞춘다. */
export function drawSubwayCar({ box, shape, pole, left, right, back, front, height }: StudioBg3dLocationDrawing) {
  const steel = "#acbfd1";
  const trim = "#345576";
  const half = (right - left) / 2;
  const railY = Math.min(height - 0.16, 2.08);
  for (const side of [-1, 1] as const) {
    const wall = side === 1 ? "north" : "south";
    const z0 = side === 1 ? back : front;
    const at = (x: number, y: number, depth: number): SetPoint => [x, y, z0 + side * depth];
    const edge = { wall } as const;
    box("노선 띠", at(0, 2.18, 0.012), [half * 2, 0.075, 0.024], "#20a19e", edge);
    box("행선 표시판", at(0, 2.03, 0.026), [1.36, 0.165, 0.05], trim, edge);
    for (let i = -3; i <= 3; i++) {
      shape("sphere", "노선도 정차역", at(i * 0.16, 2.03, 0.054), [0.06, 0.06, 0.02],
        i === 1 ? "#f99d4d" : "#b4faf7", { wall, glow: 0.45 });
    }
    for (const dir of [-1, 1] as const) {
      const x = dir * (half + 0.76) / 2;
      const width = half - 1.02;
      const count = Math.max(3, Math.floor(width / 0.52));
      box("미닫이문", at(dir * 0.36, 0.96, 0.03), [0.698, 1.92, 0.06], steel, edge);
      box("출입문 틈새", at(dir * 0.016, 0.96, 0.065), [0.024, 1.92, 0.014], trim, edge);
      box("출입문 유리", at(dir * 0.36, 1.3, 0.074), [0.49, 0.86, 0.029], "#577498", edge);
      box("유리 안전 띠", at(dir * 0.36, 0.74, 0.065), [0.68, 0.046, 0.02], "#ffcc6f", edge);
      box("차창 고무 몰딩", at(x, 1.42, 0.038), [width, 0.96, 0.075], trim, edge);
      box("차창 너머 하늘", at(x, 1.42, 0.083), [width - 0.1, 0.86, 0.025], "#8bcadf", { wall, glow: 0.34 });
      box("맞은편 방음벽", at(x, 1.14, 0.105), [width - 0.1, 0.27, 0.018], "#7094b3", edge);
      box("벤치 받침", at(x, 0.194, 0.212), [width, 0.388, 0.424], steel, edge);
      const pitch = width / count;
      for (let i = 0; i < count; i++) {
        const seatX = x + (i - (count - 1) / 2) * pitch;
        const color = i === (dir > 0 ? count - 1 : 0) ? "#ea829a" : i % 2 ? "#4885bc" : "#428eb7";
        box("벤치 좌판", at(seatX, 0.43, 0.3), [pitch - 0.018, 0.094, 0.49], color, edge);
        box("벤치 등받이", at(seatX, 0.717, 0.115), [pitch - 0.018, 0.48, 0.125], color, { wall, rotation: [-side * 0.14, 0, 0] });
        pole("입석 손잡이 끈", at(seatX, railY, 0.67), at(seatX, railY - 0.235, 0.67), 0.032, trim, edge);
        shape("torus", "입석 손잡이 고리", at(seatX, railY - 0.29, 0.67), [0.155, 0.148, 0.033], "#f4ad42", edge);
      }
      const start = x - width / 2;
      const end = x + width / 2;
      pole("손잡이 가로봉", at(start, railY, 0.67), at(end, railY, 0.67), 0.048, steel, edge);
      for (const px of [start, end]) {
        pole("손잡이 지지대", at(px, 0, 0.67), at(px, height, 0.67), 0.054, steel, edge);
        pole("팔걸이", at(px, 0.66, 0.67), at(px, 0.66, 0.02), 0.052, steel, edge);
      }
    }
    box("발빠짐 주의선", at(0, 0.003, 0.12), [1.46, 0.006, 0.15], "#e9bd52");
    const end = { wall: side === 1 ? "east" : "west" } as const;
    box("객차 연결문", [side * (half - 0.032), 1.02, 0], [0.064, 2.04, 1.04], steel, end);
    box("연결문 유리", [side * (half - 0.075), 1.35, 0], [0.03, 0.86, 0.74], "#416284", end);
  }
}

/** 코트 중앙을 기준으로 양쪽 골대를 마주 보게 하고 리바운드 영역을 띄운다. */
export function drawGym({ left, right, back, front, height, pole, shape, box }: StudioBg3dLocationDrawing) {
  const chalk = "#fff5e4";
  const navy = "#324971";
  const xEnd = right - 1.08;
  const zEnd = front - 1.55;
  const length = right - left;
  const lane = Math.min(1.68, zEnd * 0.56);
  const paintY = 0.005;
  const radius = Math.min(1.6, lane);
  box("하프 라인", [0, paintY, 0], [0.065, 0.006, zEnd * 2], chalk);
  const circle = (i: number): SetPoint => [Math.cos(Math.PI * i / 12) * radius, 0.006, Math.sin(Math.PI * i / 12) * radius];
  for (let i = 0; i < 24; i++) pole("센터 서클", circle(i), circle(i + 1), 0.057, chalk);
  for (const side of [-1, 1] as const) {
    const wall = side > 0 ? "east" : "west";
    const x = side * xEnd;
    const hoopX = side * (xEnd - 0.55);
    const k = side * (xEnd - 2.65);
    box("사이드 라인", [0, paintY, side * zEnd], [xEnd * 2 + 0.07, 0.006, 0.07], chalk);
    box("엔드 라인", [x, paintY, 0], [0.07, 0.006, zEnd * 2], chalk);
    box("자유투 구역", [(x + k) / 2, 0.001, 0], [2.65, 0.002, lane * 2], "#c97853");
    box("자유투 라인", [k, paintY, 0], [0.07, 0.006, lane * 2], chalk);
    for (const z of [-lane, lane]) box("레인 라인", [(x + k) / 2, paintY, z], [2.65, 0.006, 0.07], chalk);
    const frame = { wall } as const;
    const mount = side * (right - 0.128);
    const board = side * (xEnd - 0.215);
    box("보호 매트", [mount, 0.88, 0], [0.25, 1.76, 4.6], navy, frame);
    box("백보드 테두리", [board, 3.37, 0], [0.095, 1.17, 1.83], navy, frame);
    box("백보드", [board - side * 0.056, 3.37, 0], [0.023, 1.09, 1.75], chalk, frame);
    box("골대 표적", [board - side * 0.075, 3.3, 0], [0.026, 0.48, 0.63], "#d65838", frame);
    box("골대 표적 안쪽", [board - side * 0.09, 3.3, 0], [0.018, 0.408, 0.56], chalk, frame);
    for (const z of [-0.6, 0.6]) {
      pole("벽 고정대", [side * right, 3.35, z], [board, 3.35, z], 0.081, navy, frame);
      pole("삼각 지지대", [side * right, 4.55, z], [board, 3.35, z], 0.06, navy, frame);
    }
    shape("torus", "농구 골대 림", [hoopX, 3.05, 0], [0.535, 0.535, 0.047], "#e5572a", { wall, rotation: [Math.PI / 2, 0, 0] });
    const strand = (rad: number, y: number, index: number): SetPoint =>
      [hoopX + Math.cos(index * Math.PI / 4) * rad, y, Math.sin(index * Math.PI / 4) * rad];
    for (let i = 0; i < 8; i++) {
      pole("그물", strand(0.2, 3.05, i), strand(0.124, 2.66, i + 1), 0.012, chalk, frame);
      pole("그물", strand(0.2, 3.05, i), strand(0.124, 2.66, i - 1), 0.012, chalk, frame);
    }
    for (let i = 0; i < 3; i++) {
      const width = 0.405 * (3 - i);
      box("계단식 관람석", [side * length * 0.25, 0.155 + 0.31 * i, back + width / 2],
        [length * 0.355, 0.31, width], i % 2 ? "#bf7644" : "#df9856", { wall: "north" });
    }
    const long = { wall: side === 1 ? "south" : "north" } as const;
    for (let i = -4; i <= 4; i++) {
      box("고창 유리", [i * length / 9, height * 0.725, side * (front - 0.056)],
        [length * 0.095, height * 0.31, 0.1], "#b6e5ed", { ...long, glow: 0.41 });
    }
    box("창틀", [0, height * 0.725, side * (front - 0.118)], [length, 0.065, 0.048], navy, long);
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * length / 5;
    pole("지붕 트러스", [x, height - 0.5, back], [x, height - 0.5, front], 0.115, navy, { wall: "ceiling" });
    for (const z of [back, front]) {
      pole("처마 지지대", [x, height - 0.5, z], [x, height, 0], 0.087, navy, { wall: "ceiling" });
    }
  }
}

/** 앞 무대는 인물의 발바닥 기준 0m를 유지하고 뒤쪽에만 2단 단상을 만든다. */
export function drawConcert({ left, right, back, front, height, pole, box, shape }: StudioBg3dLocationDrawing) {
  const dark = "#191f39";
  const silver = "#7181a0";
  const mint = "#4ce7e9";
  const rose = "#fa66b2";
  const violet = "#7953d6";
  const led = { wall: "north", glow: 0.62 } as const;
  const width = right - left;
  const span = width * 0.34;
  const y = height * 0.568;
  const screen = back + 0.17;
  box("무대 후면", [0, height / 2, back + 0.03], [width, height, 0.06], dark, { wall: "north" });
  box("중앙 LED 화면", [0, y, screen], [span * 2, height * 0.78, 0.19], "#483187", { wall: "north", glow: 0.2 });
  for (let i = -9; i <= 9; i++) {
    const bar = (0.12 + 0.15 * Math.sin(0.85 * i) ** 2) * height;
    box("음파 조명", [i * span / 10, height * 0.185 + bar / 2, screen + 0.111],
      [span / 14, bar, 0.028], i % 2 ? rose : violet, led);
  }
  for (let i = 0; i < 3; i++) {
    const r = height * (0.118 + i * 0.093);
    const points: SetPoint[] = [[0, y + r, screen + 0.165], [r, y, screen + 0.165], [0, y - r, screen + 0.165], [-r, y, screen + 0.165]];
    for (const [j, point] of points.entries()) {
      pole("다이아몬드 네온", point, points[(j + 1) % 4]!, i === 1 ? 0.16 : 0.065, i === 1 ? rose : mint, led);
    }
  }
  for (const dir of [-1, 1]) {
    for (const [i, tone] of [mint, violet, rose, mint].entries()) {
      const x = dir * width * (0.366 + 0.033 * i);
      const size = height * (0.73 - i * 0.085);
      box("사이드 전광판", [x, y, screen + i * 0.245], [width * 0.019, size, 0.23], tone, led);
    }
    for (const dx of [0.18, 0.55]) {
      pole("무대 조명탑", [dir * (right - dx), 0, back + 1.32], [dir * (right - dx), height - 0.235, back + 1.32], 0.085, silver);
    }
    for (let i = 0; i < 8; i++) {
      const a = dir * (right - (i % 2 ? 0.55 : 0.18));
      const b = dir * (right - (i % 2 ? 0.18 : 0.55));
      const pitch = (height - 0.235) / 8;
      pole("무대 교차 트러스", [a, i * pitch, back + 1.32], [b, (i + 1) * pitch, back + 1.32], 0.05, silver);
    }
    for (let i = 0; i < 3; i++) {
      const x = dir * width * 0.405;
      box("스피커", [x, i * 0.7 + 0.35, back + 1.92], [0.66, 0.68, 0.55], dark);
      shape("cylinder", "스피커 콘", [x, i * 0.7 + 0.35, back + 2.204], [0.49, 0.03, 0.49], "#465377", { rotation: [Math.PI / 2, 0, 0] });
    }
    box("런웨이 유도등", [dir * 1.45, 0.005, 0.95], [0.07, 0.01, front * 2 - 2.06], rose, { glow: 0.65 });
  }
  for (let i = 0; i < 2; i++) {
    const d = 1.95 - i * 0.5;
    const w = width * (0.68 - i * 0.06);
    box("후면 단상", [0, 0.12 + 0.24 * i, back + d / 2], [w, 0.24, d], dark);
    box("계단 조명", [0, 0.2 + 0.24 * i, back + d + 0.008], [w, 0.04, 0.016], mint, { glow: 0.5 });
  }
  pole("조명 가로대", [left + 0.18, height - 0.25, back + 1.32], [right - 0.18, height - 0.25, back + 1.32], 0.15, silver);
  for (let i = -4; i <= 4; i++) {
    const x = width * i / 12;
    const rotation: SetPoint = [-0.62, 0, 0];
    shape("cylinder", "스포트라이트", [x, height - 0.43, back + 1.45], [0.33, 0.44, 0.33], dark, { rotation });
    shape("cylinder", "조명 렌즈", [x, height - 0.62, back + 1.583], [0.284, 0.035, 0.284],
      i % 2 ? mint : rose, { rotation, glow: 0.9 });
  }
}
