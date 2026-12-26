import type { SetPartOptions, StudioBg3dLocationDrawing } from "./studio-bg3d-location-drawing";

type Drawing = StudioBg3dLocationDrawing;
const north = { wall: "north" } as const;
const west = { wall: "west" } as const;
const ceiling = { wall: "ceiling" } as const;
const ink = "#23304a";
const milk = "#fff7e7";
const steel = "#aec4d6";
const honey = "#fac371";
const oak = "#c7835a";
const berry = "#ef5672";
const teal = "#42c5bb";
const lilac = "#a797ed";

/** +Z를 향하는 원판. z는 뒤쪽 부착면이다. */
function disc(
  d: Drawing, name: string, x: number, y: number, z: number,
  diameter: number, depth: number, color: string, options?: SetPartOptions,
) {
  d.pole(name, [x, y, z], [x, y, z + depth], diameter, color, options);
}

/** 서쪽 창 뒤의 얕은 도시 부조. 창을 비스듬히 볼 때도 하늘이 끊기지 않도록 양옆에 여백을 둔다. */
function city(d: Drawing, sky: string, far: string, near: string, light: string) {
  const x = d.left - 0.3;
  const span = (d.front - d.back) * 0.55 + 1.16;
  const h = 0.78 + Math.min(1.9, d.height - 1) + 0.09;
  d.box("창밖 하늘", [x + 0.01, h / 2, 0], [0.02, h, span], sky, { ...west, glow: 0.26 });
  d.pole("창밖 달빛", [x + 0.02, h - 0.49, -0.16 * span], [x + 0.04, h - 0.49, -0.16 * span],
    0.42, light, { ...west, glow: 0.45 });
  const roofs = [1.72, 2.2, 1.47, 1.88, 1.28, 2.06, 1.61];
  const step = span / roofs.length;
  roofs.forEach((roof, i) => {
    const z = -span / 2 + (i + 0.5) * step;
    const front = x + (i % 2 === 0 ? 0.092 : 0.062);
    d.box("창밖 빌딩 " + (i + 1), [(x + 0.02 + front) / 2, roof / 2, z],
      [front - x - 0.02, roof, step], i % 2 === 0 ? near : far, west);
    for (const y of [roof - 0.16, roof - 0.35]) {
      d.box("건너편 사무실 창", [front + 0.005, y, z], [0.01, 0.054, step * 0.72], light, { ...west, glow: 0.14 });
    }
  });
}

function clock(d: Drawing, x: number, y: number, rim: string) {
  const z = d.back;
  disc(d, "벽시계 테두리", x, y, z, 0.45, 0.05, rim, north);
  disc(d, "벽시계 문자판", x, y, z + 0.05, 0.395, 0.012, milk, north);
  d.pole("시침", [x, y, z + 0.07], [x - 0.091, y + 0.055, z + 0.07], 0.021, ink, north);
  d.pole("분침", [x, y, z + 0.07], [x + 0.078, y + 0.13, z + 0.07], 0.017, ink, north);
  disc(d, "시계 중심축", x, y, z + 0.062, 0.043, 0.023, berry, north);
}

function plant(d: Drawing, x: number, y: number, z: number, size: number) {
  const pot = 0.24 * size;
  d.shape("cylinder", "도자기 화분", [x, y + pot / 2, z], [pot, pot, pot], milk);
  d.shape("cylinder", "화분 테두리", [x, y + pot, z], [pot * 1.12, pot * 0.17, pot * 1.12], oak);
  for (const side of [-1, 0, 1]) {
    const dx = side * 0.15 * size;
    const tip = y + (side === 0 ? 0.65 : 0.48) * size;
    d.pole("고무나무 줄기", [x, y + pot, z], [x + dx, tip, z], 0.022 * size, "#246754");
    d.shape("sphere", "고무나무 잎", [x + dx, tip, z], [0.17 * size, 0.34 * size, 0.14 * size],
      side === 0 ? "#369b78" : "#89cf83", { rotation: [0, 0, -side * 0.8] });
  }
}

/** 세탁기와 가스레인지가 한 상판 아래에 들어가는 자취방 주방. */
function oneRoom(d: Drawing) {
  const b = d.back;
  const fridge = d.left + 0.58;
  const start = fridge + 0.46;
  const end = 0.66;
  const span = end - start;
  const mid = (start + end) / 2;
  const mint = "#87ded1";
  d.box("냉장고 받침", [fridge, 0.045, b + 0.46], [0.7, 0.09, 0.61], ink);
  d.box("민트 냉장고", [fridge, 0.92, b + 0.46], [0.8, 1.66, 0.68], "#4e979a");
  for (const [y, h] of [[0.63, 1.08], [1.47, 0.56]] as const) {
    d.box("냉장고 문", [fridge, y, b + 0.835], [0.79, h, 0.07], mint);
    d.box("냉장고 손잡이", [fridge + 0.29, y, b + 0.897], [0.045, 0.32, 0.054], milk);
  }
  d.box("냉장고에 붙인 사진", [fridge - 0.11, 1.43, b + 0.875], [0.25, 0.31, 0.01], milk, { rotation: [0, 0, -0.12] });
  d.box("사진 속 바다", [fridge - 0.11, 1.45, b + 0.885], [0.21, 0.2, 0.01], "#699cd9", { rotation: [0, 0, -0.12] });
  disc(d, "딸기 자석", fridge - 0.12, 1.56, b + 0.88, 0.075, 0.034, berry);

  d.box("주방 걸레받이", [mid, 0.05, b + 0.42], [span - 0.1, 0.1, 0.53], ink);
  d.box("싱크대 하부장", [mid, 0.49, b + 0.42], [span, 0.78, 0.62], oak);
  d.box("주방 인조석 상판", [mid, 0.91, b + 0.42], [span + 0.04, 0.06, 0.76], milk);
  d.box("유광 타일 벽", [mid, 1.31, b + 0.022], [span, 0.74, 0.044], "#a9dadd", north);
  for (let i = 1; i < 8; i++) {
    d.box("타일 줄눈", [start + span * i / 8, 1.31, b + 0.047], [0.012, 0.74, 0.006], milk, north);
  }
  for (const y of [1.18, 1.43]) d.box("가로 줄눈", [mid, y, b + 0.047], [span, 0.012, 0.006], milk, north);
  for (const i of [0, 1, 2, 3]) {
    const x = start + span * (i + 0.5) / 4;
    d.box("크림색 상부장", [x, 1.995, b + 0.19], [span / 4 - 0.018, 0.63, 0.38], milk, north);
    d.box("상부장 손잡이", [x, 1.76, b + 0.395], [0.21, 0.03, 0.03], oak, north);
  }
  const doorWidth = (span - 0.74) / 3;
  for (const i of [0, 1, 2]) {
    const x = start + doorWidth * (0.5 + i);
    d.box("미닫이 수납장", [x, 0.49, b + 0.745], [doorWidth - 0.02, 0.75, 0.03], "#f4bc87");
    disc(d, "서랍 꼭지", x, 0.775, b + 0.76, 0.052, 0.035, ink);
  }
  const washer = end - 0.365;
  d.box("드럼 세탁기", [washer, 0.49, b + 0.765], [0.705, 0.78, 0.07], milk);
  disc(d, "세탁기 문", washer, 0.435, b + 0.8, 0.51, 0.04, ink);
  disc(d, "세탁통 유리", washer, 0.435, b + 0.84, 0.39, 0.012, "#5f87a3");
  disc(d, "세탁기 다이얼", washer + 0.21, 0.772, b + 0.8, 0.095, 0.03, steel);
  d.box("예약 표시", [washer - 0.12, 0.77, b + 0.809], [0.24, 0.078, 0.018], ink);
  plant(d, washer, 0.94, b + 0.43, 0.86);
  const sink = start + 0.445;
  d.box("스테인리스 개수대", [sink, 0.951, b + 0.46], [0.66, 0.022, 0.46], steel);
  d.box("싱크볼 안쪽", [sink, 0.965, b + 0.46], [0.57, 0.006, 0.37], "#537492");
  d.pole("수전", [sink, 0.94, b + 0.16], [sink, 1.235, b + 0.16], 0.04, ink);
  d.pole("수도꼭지", [sink, 1.22, b + 0.16], [sink, 1.22, b + 0.395], 0.036, ink);
  const pan = mid - 0.02;
  d.box("인덕션", [pan, 0.959, b + 0.46], [0.64, 0.038, 0.51], ink);
  d.shape("cylinder", "달걀 프라이 팬", [pan, 1.012, b + 0.46], [0.39, 0.068, 0.39], berry);
  d.pole("팬 손잡이", [pan + 0.14, 1.016, b + 0.51], [pan + 0.38, 1.04, b + 0.72], 0.048, ink);
  d.shape("sphere", "흰자", [pan, 1.055, b + 0.46], [0.302, 0.03, 0.24], milk);
  d.shape("sphere", "노른자", [pan, 1.08, b + 0.46], [0.117, 0.064, 0.117], "#ffa424");

  const rack = d.right - 0.92;
  const z = b + 0.56;
  for (const s of [-1, 1]) {
    d.box("옷걸이 받침", [rack + s * 0.655, 0.037, z], [0.095, 0.074, 0.69], oak);
    d.pole("옷걸이 기둥", [rack + s * 0.655, 0.074, z], [rack + s * 0.655, 1.9, z], 0.054, ink);
  }
  d.pole("옷걸이 봉", [rack - 0.68, 1.88, z], [rack + 0.68, 1.88, z], 0.048, ink);
  d.box("옷걸이 선반", [rack, 0.21, z], [1.28, 0.045, 0.53], oak);
  for (const s of [-1, 1]) {
    const x = rack + s * 0.302;
    const cloth = s < 0 ? "#ff9b8b" : lilac;
    d.pole("옷걸이 고리", [x, 1.735, z], [x, 1.89, z], 0.022, honey);
    for (const arm of [-1, 1]) {
      d.pole("옷걸이 어깨", [x, 1.75, z], [x + arm * 0.21, 1.61, z], 0.024, honey);
      d.box("니트 소매", [x + arm * 0.214, 1.39, z], [0.104, 0.46, 0.15], cloth, { rotation: [0, 0, 0.12 * arm] });
    }
    d.box("니트", [x, 1.317, z], [0.365, 0.645, 0.17], cloth);
    d.box("니트 밑단", [x, 1.02, z + 0.089], [0.364, 0.047, 0.008], milk);
  }
  for (const [i, color] of [ink, steel, milk].entries()) {
    d.box("개어 둔 수건", [rack, 0.2685 + i * 0.072, z], [0.49, 0.072, 0.37], color);
  }
  clock(d, (end + rack - 0.72) / 2, 2.14, berry);
}

/** 머리맡은 왼쪽에 둔다. 발치에서 보아도 베개와 심전도 파형이 서로 가리지 않는다. */
function hospital(d: Drawing) {
  const b = d.back;
  const bed = -0.27;
  const z = b + 0.67;
  const blue = "#78bee3";
  const white = "#eefaff";
  for (const side of [-1, 1]) {
    const rail = z + side * 0.395;
    for (const end of [-1, 1]) {
      const axle = bed + end * 0.825;
      disc(d, "병상 바퀴", axle, 0.084, rail - 0.035, 0.168, 0.07, ink);
      disc(d, "바퀴 축", axle, 0.084, rail + 0.035, 0.075, 0.015, steel);
      d.pole("침상 승강 지지대", [bed - end * 0.66, 0.196, rail], [bed + end * 0.66, 0.493, rail], 0.064, steel);
    }
    d.box("병상 하부 레일", [bed, 0.199, rail], [1.83, 0.062, 0.102], blue);
    const x = bed + side * 1.06;
    d.box("병상 끝판", [x, 0.75, z], [0.076, 0.58, 1], white);
    d.box("병상 손잡이", [x, 1.075, z], [0.092, 0.07, 1.01], blue);
  }
  d.box("병상 프레임", [bed, 0.517, z], [2.08, 0.096, 0.998], steel);
  d.box("병상 매트리스", [bed, 0.645, z], [2.04, 0.16, 0.94], white);
  d.shape("sphere", "구스 베개", [bed - 0.724, 0.794, z], [0.54, 0.173, 0.745], milk);
  d.box("환자 이불", [bed + 0.277, 0.785, z], [1.46, 0.12, 0.961], blue);
  d.box("이불 접힌 단", [bed - 0.38, 0.862, z], [0.208, 0.034, 0.968], white);
  for (const x of [bed - 0.91, bed - 0.35, bed + 0.21]) {
    d.pole("안전 난간 세로대", [x, 0.52, z + 0.494], [x, 1.02, z + 0.494], 0.041, steel);
  }
  for (const y of [0.91, 1.017]) {
    d.pole("침상 안전 난간", [bed - 0.95, y, z + 0.494], [bed + 0.25, y, z + 0.494], 0.048, white);
  }

  const iv = -1.683;
  const line = b + 0.85;
  d.shape("cylinder", "수액대 받침", [iv, 0.032, line], [0.42, 0.064, 0.42], ink);
  d.pole("수액 기둥", [iv, 0.064, line], [iv, 2.05, line], 0.038, steel);
  d.pole("수액 걸이", [iv - 0.215, 2.04, line], [iv + 0.12, 2.04, line], 0.029, steel);
  d.pole("수액 고리", [iv - 0.165, 2.04, line], [iv - 0.165, 1.938, line], 0.018, ink);
  d.box("수액 팩", [iv - 0.165, 1.795, line], [0.171, 0.286, 0.082], "#b8f5f2");
  d.box("수액 라벨", [iv - 0.165, 1.8, line + 0.046], [0.122, 0.085, 0.01], milk);
  d.pole("수액관", [iv - 0.165, 1.652, line], [iv - 0.142, 1.18, line], 0.016, teal);
  d.pole("수액관 마개", [iv - 0.142, 1.18, line], [iv, 1.06, line], 0.02, teal);

  d.box("의료 가스 공급대", [0, 1.24, b + 0.043], [3.07, 0.178, 0.086], steel, north);
  for (const [i, color] of [teal, honey, berry].entries()) {
    disc(d, "의료 가스 단자", 0.496 + i * 0.23, 1.24, b + 0.086, 0.114, 0.045, color, north);
  }
  d.box("환자 감시 장치", [-0.75, 1.804, b + 0.115], [1.07, 0.648, 0.23], white, north);
  d.box("생체 신호 화면", [-0.78, 1.808, b + 0.241], [0.923, 0.54, 0.022], "#112937", north);
  const trace = [0, 0, 0.033, 0, -0.06, 0.198, -0.147, 0, 0.051, 0, 0];
  for (const [i, value] of trace.entries()) {
    const next = trace[i + 1];
    if (next === undefined) break;
    const x = -1.184 + i * 0.08;
    d.pole("심전도 파형", [x, 1.82 + value, b + 0.259], [x + 0.08, 1.82 + next, b + 0.259],
      0.018, "#6dffb3", { ...north, glow: 0.62 });
  }
  d.box("산소 포화도 눈금", [-0.99, 1.596, b + 0.256], [0.39, 0.031, 0.008], "#55d4ff", { ...north, glow: 0.46 });
  clock(d, 0.94, 2.042, teal);

  const dresser = d.left + 0.594;
  d.box("침상 옆 수납장", [dresser, 0.391, b + 0.493], [0.736, 0.782, 0.62], blue);
  d.box("수납장 상판", [dresser, 0.809, b + 0.493], [0.792, 0.054, 0.68], white);
  for (const y of [0.22, 0.58]) {
    d.box("환자용 서랍", [dresser, y, b + 0.82], [0.682, 0.326, 0.034], white);
    d.box("서랍 손잡이", [dresser, y + 0.061, b + 0.852], [0.25, 0.032, 0.03], steel);
  }
  d.shape("cylinder", "문병 꽃병", [dresser, 0.978, b + 0.48], [0.208, 0.284, 0.208], "#81b9ad");
  for (const s of [-1, 0, 1]) {
    const x = dresser + 0.134 * s;
    const y = s === 0 ? 1.448 : 1.343;
    d.pole("꽃대", [dresser, 1.12, b + 0.48], [x, y, b + 0.48], 0.018, "#468556");
    d.shape("sphere", "문병 꽃송이", [x, y, b + 0.48], [0.16, 0.153, 0.15], s === 0 ? honey : berry);
  }

  const cart = d.right * 0.664;
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      const x = cart + s * 0.413, wheel = b + 0.69 + t * 0.238;
      disc(d, "투약 카트 바퀴", x, 0.062, wheel - 0.032, 0.124, 0.064, ink);
      d.pole("투약 카트 기둥", [x, 0.124, wheel], [x, 1.038, wheel], 0.041, steel);
    }
  }
  for (const y of [0.182, 0.575, 0.96]) d.box("투약 카트 선반", [cart, y, b + 0.69], [0.91, 0.054, 0.58], teal);
  d.box("린넨 보관함", [cart, 0.339, b + 0.69], [0.625, 0.26, 0.46], white);
  d.box("처치 도구 상자", [cart, 0.73, b + 0.69], [0.7, 0.256, 0.46], "#9cd6ec");
  for (const [i, color] of [white, "#ce8546", white].entries()) {
    const x = cart + (i - 1) * 0.209, h = i === 1 ? 0.2 : 0.255;
    d.shape("cylinder", "약병", [x, 0.987 + h / 2, b + 0.674], [0.145, h, 0.145], color);
    d.shape("cylinder", "약병 뚜껑", [x, 1.009 + h, b + 0.674], [0.12, 0.044, 0.12], i === 1 ? milk : blue);
  }
}

function bookcase(d: Drawing, creator: boolean) {
  const x = d.left + 0.789;
  const b = d.back;
  const wood = creator ? "#b86e4c" : "#455971";
  d.box("책장 뒤판", [x, 1.128, b + 0.119], [1.16, 2.256, 0.046], wood);
  for (const s of [-1, 1]) {
    d.box("책장 측판", [x + s * 0.555, 1.128, b + 0.362], [0.05, 2.256, 0.44], wood);
    d.box("책장 수납문", [x + s * 0.265, 0.3775, b + 0.53], [0.53, 0.655, 0.045], creator ? "#edaa7b" : steel);
    disc(d, "책장 손잡이", x + s * 0.086, 0.531, b + 0.5525, 0.049, 0.027, ink);
  }
  for (const y of [0.025, 0.73, 1.19, 1.65, 2.231]) {
    d.box("책장 선반", [x, y, b + 0.362], [1.06, 0.05, 0.44], wood);
  }
  for (const row of [0, 1]) {
    const colors = creator ? [lilac, berry, milk, honey, teal, "#6e78c2"] : [teal, "#4198be", steel, ink, honey, ink];
    for (const [i, color] of colors.entries()) {
      const bx = x - 0.42 + i * 0.163;
      const h = creator ? 0.326 + 0.038 * ((i + row) % 3) : 0.379;
      d.box(creator ? "만화 전집" : "문서철", [bx, 0.755 + 0.46 * row + h / 2, b + 0.353],
        [0.146, h, 0.35], color);
      if (row === 1) d.box("책등 분류 띠", [bx, 1.31, b + 0.534], [0.128, 0.047, 0.012], milk);
    }
  }
  if (!creator) {
    d.box("보관 문서 상자", [x, 1.834, b + 0.349], [0.803, 0.318, 0.384], "#d7ba8d");
    d.box("문서 상자 뚜껑", [x, 2.018, b + 0.349], [0.85, 0.05, 0.405], milk);
    d.box("문서 상자 라벨", [x, 1.835, b + 0.546], [0.31, 0.093, 0.01], milk);
    return;
  }
  d.shape("sphere", "토끼 인형 몸", [x, 1.782, b + 0.35], [0.24, 0.214, 0.19], berry);
  d.shape("sphere", "토끼 인형 얼굴", [x, 1.927, b + 0.35], [0.324, 0.245, 0.239], milk);
  for (const s of [-1, 1]) {
    d.shape("sphere", "토끼 귀", [x + s * 0.079, 2.087, b + 0.35], [0.091, 0.216, 0.098], milk,
      { rotation: [0, 0, -s * 0.23] });
    d.shape("sphere", "토끼 눈", [x + s * 0.065, 1.935, b + 0.458], [0.036, 0.046, 0.033], ink);
  }
}

function office(d: Drawing) {
  bookcase(d, false);
  const b = d.back;
  const w = d.right - d.left - 3.48;
  const panel = { ...north, glow: 0.068 };
  d.box("회의 보드 알루미늄 테두리", [0, 1.73, b + 0.042], [w, 1.435, 0.084], ink, north);
  d.box("회의 화이트보드", [0, 1.73, b + 0.093], [w - 0.074, 1.36, 0.018], "#eefaff", panel);
  d.box("회의 보드 구분선", [0, 1.73, b + 0.106], [0.017, 1.245, 0.008], steel, north);
  for (const [col, color] of [honey, berry, teal].entries()) {
    const x = w * (-0.405 + col * 0.15);
    d.box("업무 분류 자석", [x, 2.21, b + 0.12], [w * 0.106, 0.07, 0.036], color, north);
    for (let row = 0; row < 3 - col; row++) {
      d.box("진행표 메모", [x, 1.949 - row * 0.284, b + 0.107], [Math.min(w * 0.096, 0.309), 0.208, 0.01],
        color, { ...north, rotation: [0, 0, (row - col) * 0.083] });
    }
  }
  const chart = [0.3, 0.56, 0.445, 0.765, 0.93];
  chart.forEach((h, i) => {
    const x = w * (0.077 + i * 0.085);
    d.box("월간 실적 막대", [x, 1.204 + h / 2, b + 0.113], [w * 0.058, h, 0.022], i === 4 ? teal : "#5783c9", north);
    const next = chart[i + 1];
    if (next !== undefined) d.pole("실적 추이", [x, 1.336 + h, b + 0.114],
      [x + w * 0.085, 1.336 + next, b + 0.114], 0.028, berry, north);
  });
  d.box("보드마카 받침", [0, 1.009, b + 0.117], [w * 0.81, 0.045, 0.135], steel, north);
  d.pole("보드마카", [0.14, 1.05, b + 0.127], [0.32, 1.05, b + 0.127], 0.037, ink, north);

  d.box("서류함 받침", [0, 0.05, b + 0.421], [w - 0.15, 0.1, 0.51], ink);
  d.box("서류함", [0, 0.423, b + 0.421], [w, 0.646, 0.61], "#536e8b");
  d.box("서류함 원목 상판", [0, 0.773, b + 0.421], [w + 0.044, 0.054, 0.683], "#f3c894");
  for (const i of [-1, 0, 1]) {
    const x = i * w / 3;
    d.box("서류함 슬라이딩 문", [x, 0.421, b + 0.744], [w / 3 - 0.023, 0.611, 0.036], "#adc7d5");
    d.box("슬라이딩 홈", [x, 0.665, b + 0.766], [0.24, 0.04, 0.008], ink);
  }
  plant(d, w / 2 - 0.298, 0.8, b + 0.474, 0.835);
  for (const [i, color] of [ink, milk, honey].entries()) {
    d.box("결재 서류", [-w * 0.28, 0.826 + i * 0.052, b + 0.456], [0.41, 0.052, 0.305], color,
      { rotation: [0, 0.082 * i, 0] });
  }

  const x = d.right - 0.902;
  d.box("복합기 받침", [x, 0.059, b + 0.609], [0.846, 0.118, 0.693], ink);
  d.box("사무용 복합기", [x, 0.549, b + 0.609], [0.943, 0.862, 0.783], "#eef4f5");
  for (const y of [0.24, 0.467, 0.694]) {
    d.box("급지함", [x, y, b + 1.016], [0.825, 0.198, 0.031], steel);
    d.box("급지함 손잡이", [x, y + 0.046, b + 1.044], [0.28, 0.042, 0.025], ink);
  }
  d.box("출력구 뒷면", [x, 1.101, b + 0.339], [0.93, 0.242, 0.224], ink);
  d.box("출력구 지지대", [x + 0.351, 1.101, b + 0.72], [0.228, 0.242, 0.538], "#eef4f5");
  d.box("막 출력된 문서", [x - 0.106, 0.987, b + 0.857], [0.382, 0.014, 0.526], milk);
  d.box("스캐너", [x, 1.285, b + 0.609], [0.998, 0.126, 0.836], ink);
  d.box("스캐너 덮개", [x, 1.388, b + 0.574], [0.932, 0.08, 0.728], "#eef4f5");
  d.box("복합기 조작 화면", [x + 0.257, 1.285, b + 1.036], [0.269, 0.09, 0.018], teal, { glow: 0.3 });
  clock(d, x, 2.1, ink);
}

function creatorStudio(d: Drawing) {
  bookcase(d, true);
  const b = d.back;
  const w = d.right - d.left - 3.45;
  const count = w > 3.25 ? 4 : 3;
  const sheet = Math.min(0.984, w / count * 0.81);
  d.box("콘티 보드 테두리", [0, 1.802, b + 0.042], [w, 1.326, 0.084], "#623b52", north);
  d.box("콘티 코르크판", [0, 1.802, b + 0.102], [w - 0.088, 1.238, 0.036], "#cf8961", north);
  for (let i = 0; i < count; i++) {
    const x = w * ((i + 0.5) / count - 0.5);
    const s = i % 2 ? -1 : 1;
    d.box("콘티 원고 " + (i + 1), [x, 1.797, b + 0.126], [sheet, 0.984, 0.012], milk, north);
    d.box("콘티 인물 컷", [x, 1.972, b + 0.136], [sheet * 0.884, 0.458, 0.008], i === 2 ? "#565383" : "#93b9d9", north);
    d.shape("sphere", "스케치 인물", [x - s * sheet * 0.196, 1.921, b + 0.141], [0.212, 0.292, 0.031], ink, north);
    d.shape("sphere", "대사 말풍선", [x + s * sheet * 0.157, 2.059, b + 0.144], [sheet * 0.36, 0.181, 0.021], milk, north);
    d.box("콘티 클로즈업 컷", [x, 1.533, b + 0.138], [sheet * 0.884, 0.281, 0.012], ink, north);
    d.pole("효과선", [x - sheet * 0.33, 1.533 - s * 0.089, b + 0.152],
      [x + sheet * 0.33, 1.533 + s * 0.089, b + 0.152], 0.028, milk, north);
    disc(d, "원고 압정", x, 2.253, b + 0.132, 0.051, 0.034, i % 2 ? berry : honey, north);
  }

  const table = Math.min(2.304, w - 0.13);
  for (const side of [-1, 1]) {
    const x = side * (table / 2 - 0.157);
    d.box("투사대 다리 받침", [x, 0.037, b + 0.591], [0.112, 0.074, 0.8], ink);
    for (const s of [-1, 1]) d.pole("투사대 절첩 다리", [x, 0.063, b + 0.59 + s * 0.304],
      [x, 0.786, b + 0.59 - s * 0.304], 0.052, honey);
  }
  d.box("작화 투사대", [0, 0.828, b + 0.59], [table, 0.104, 0.821], "#93546a");
  d.box("라이트박스", [-0.23, 0.904, b + 0.59], [1.103, 0.048, 0.702], ink);
  d.box("라이트박스 발광판", [-0.23, 0.936, b + 0.59], [1.034, 0.016, 0.637], "#c1ffff", { glow: 0.55 });
  d.box("밑그림 원고", [-0.22, 0.948, b + 0.59], [0.365, 0.008, 0.495], milk, { rotation: [0, -0.162, 0] });
  d.pole("펜촉 홀더", [0.081, 0.956, b + 0.485], [0.204, 0.956, b + 0.699], 0.024, ink);
  d.shape("cylinder", "펜 꽂이", [0.814, 0.994, b + 0.49], [0.18, 0.228, 0.18], lilac);
  for (const [i, color] of [berry, honey, teal].entries()) d.pole("원화용 색연필",
    [0.814 + 0.042 * (i - 1), 1.096, b + 0.49], [0.814 + 0.107 * (i - 1), 1.266 + 0.035 * i, b + 0.49], 0.028, color);

  const art = d.right - 0.884;
  for (const s of [-1, 1]) {
    d.box("이젤 받침", [art + 0.418 * s, 0.039, b + 0.543], [0.134, 0.078, 0.828], oak);
    d.box("이젤 세로대", [art + 0.418 * s, 1.164, b + 0.662], [0.068, 2.172, 0.078], oak);
    d.pole("이젤 버팀대", [art + s * 0.418, 0.078, b + 0.189],
      [art + s * 0.418, 1.675, b + 0.63], 0.054, honey);
  }
  d.box("이젤 그림받이", [art, 0.722, b + 0.742], [1.26, 0.082, 0.252], oak);
  d.box("표지화 캔버스", [art, 1.463, b + 0.74], [1.153, 1.4, 0.078], milk);
  d.box("표지화 노을", [art, 1.665, b + 0.786], [1.052, 0.895, 0.014], "#fb907b");
  d.box("표지화 바다", [art, 1.0175, b + 0.786], [1.052, 0.4, 0.014], "#4857a4");
  disc(d, "표지화 해", art + 0.212, 1.713, b + 0.793, 0.438, 0.021, "#ffdc96");
  d.shape("cone", "표지화 먼 산", [art - 0.186, 1.4375, b + 0.797], [0.658, 0.44, 0.046], "#67497f");
  for (const i of [0, 1, 2]) d.box("표지화 윤슬", [art + 0.212, 1.133 - i * 0.102, b + 0.797],
    [0.338 - 0.094 * i, 0.042, 0.008], "#ffb98a");
}

/** 통유리 너머의 야경은 북벽에 붙여 만든다. 벽이 열리면 창틀과 야경도 함께 가려진다. */
function penthouse(d: Drawing) {
  const b = d.back;
  const gold = "#e9b86c";
  const dark = "#293047";
  const start = d.left + 2.018;
  const span = d.right - 0.156 - start;
  const h = d.height - 0.375;
  const mid = start + span / 2;
  d.box("파노라마 야경", [mid, 0.144 + h / 2, b + 0.034], [span, h, 0.068], "#373874", { ...north, glow: 0.19 });
  d.box("도시의 보랏빛 잔광", [mid, 0.144 + h * 0.31, b + 0.079], [span, h * 0.62, 0.022], "#a779ba", north);
  disc(d, "창가의 보름달", start + span * 0.614, 0.144 + h * 0.802, b + 0.068, 0.532, 0.022, milk,
    { ...north, glow: 0.39 });
  const roofs = [0.47, 0.612, 0.386, 0.534, 0.733, 0.487, 0.326, 0.583, 0.471];
  const step = span / roofs.length;
  roofs.forEach((factor, i) => {
    const x = start + (i + 0.5) * step;
    const face = b + (i % 2 === 0 ? 0.153 : 0.127);
    const roof = h * factor;
    d.box("야경 고층 빌딩", [x, 0.144 + roof / 2, (face + b + 0.07) / 2],
      [step, roof, face - b - 0.07], i % 2 === 0 ? "#21334f" : "#495795", north);
    for (const y of [roof, roof - 0.219]) {
      d.box("빌딩 불빛", [x, y, face + 0.006], [step * 0.74, 0.046, 0.012], i % 3 ? gold : "#8ad1ff", { ...north, glow: 0.43 });
    }
    if (i === 4) d.pole("옥상 안테나", [x, 0.144 + roof, b + 0.122], [x, 0.43 + roof, b + 0.122], 0.031, dark, north);
  });
  for (const i of [0, 1, 2, 3]) {
    d.box("파노라마 창틀", [start + i * span / 3, 0.144 + h / 2, b + 0.132], [0.064, h, 0.19], ink, north);
  }
  for (const y of [0.154, 0.124 + h]) d.box("황동 창틀", [mid, y, b + 0.137], [span, 0.057, 0.245], gold, north);

  const hearth = d.left + 1.036;
  d.box("대리석 벽난로 외장", [hearth, d.height / 2, b + 0.173], [1.73, d.height, 0.346], "#e3cdb9", north);
  d.box("벽난로 화구", [hearth, 0.554, b + 0.397], [1.36, 0.788, 0.102], dark, north);
  d.box("벽난로 받침 돌", [hearth, 0.095, b + 0.379], [1.804, 0.19, 0.758], "#906a62", north);
  d.box("벽난로 선반", [hearth, 1.007, b + 0.311], [1.843, 0.092, 0.622], "#fff1dd", north);
  d.box("불꽃 받침", [hearth, 0.248, b + 0.537], [1.214, 0.116, 0.171], gold, north);
  for (const [i, fire] of [0.226, 0.38, 0.244, 0.475, 0.294].entries()) {
    d.shape("cone", "가스 벽난로 불꽃", [hearth + (i - 2) * 0.212, 0.306 + fire / 2, b + 0.54],
      [0.216, fire, 0.127], i % 2 ? "#ff8742" : "#ffe892", { ...north, glow: 0.82 });
  }
  disc(d, "황동 원형 거울 테두리", hearth, 1.847, b + 0.346, 1.214, 0.061, gold, north);
  disc(d, "원형 거울", hearth, 1.847, b + 0.407, 1.086, 0.019, "#9ec0cb", north);
  for (const s of [-1, 1]) {
    d.box("대리석 세로 금장", [hearth + s * 0.772, 1.881, b + 0.358], [0.036, 1.651, 0.024], gold, north);
  }

  const consoleWidth = Math.min(2.94, span - 1.71);
  const x = mid - 0.685;
  const z = b + 0.69;
  d.box("오디오장 받침", [x, 0.082, z], [consoleWidth - 0.16, 0.164, 0.425], gold);
  d.box("호두나무 오디오장", [x, 0.379, z], [consoleWidth, 0.43, 0.592], "#633e43");
  for (const s of [-1, 1]) {
    const speaker = x + (consoleWidth / 2 - 0.244) * s;
    disc(d, "스피커 우퍼", speaker, 0.38, z + 0.296, 0.304, 0.052, dark);
    disc(d, "스피커 진동판", speaker, 0.38, z + 0.348, 0.119, 0.025, gold);
  }
  d.box("턴테이블", [x, 0.646, z], [0.649, 0.104, 0.483], dark);
  d.shape("cylinder", "레코드판", [x - 0.072, 0.709, z], [0.419, 0.022, 0.419], "#171b29");
  d.shape("cylinder", "레코드 라벨", [x - 0.072, 0.724, z], [0.131, 0.008, 0.131], berry);
  d.pole("톤암 받침", [x + 0.226, 0.698, z - 0.147], [x + 0.226, 0.779, z - 0.147], 0.041, steel);
  d.pole("레코드 톤암", [x + 0.226, 0.769, z - 0.147], [x + 0.074, 0.731, z + 0.103], 0.022, gold);

  const sculpture = d.right - 0.736;
  d.box("조각상 대리석 좌대", [sculpture, 0.393, z], [0.613, 0.786, 0.606], milk);
  d.pole("조각상 지지축", [sculpture, 0.786, z], [sculpture, 1.121, z], 0.101, gold);
  d.shape("torus", "황동 타원 조각", [sculpture, 1.471, z], [0.811, 1.126, 0.166], gold, { rotation: [0, 0.416, -0.344] });
  d.shape("sphere", "조각상 흑진주", [sculpture, 1.304, z], [0.401, 0.401, 0.401], dark);

  if (!d.ceiling) return;
  const drop = d.height - 0.59;
  d.shape("cylinder", "샹들리에 고정판", [0, d.height - 0.026, z], [0.362, 0.052, 0.362], gold, ceiling);
  for (const angle of [0, 2 * Math.PI / 3, 4 * Math.PI / 3]) {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    d.pole("샹들리에 현수선", [dx * 0.098, d.height - 0.052, z + dz * 0.098],
      [dx * 0.366, drop, z + dz * 0.366], 0.016, gold, ceiling);
  }
  d.shape("torus", "황동 고리 샹들리에", [0, drop, z], [0.996, 0.996, 0.079], gold,
    { ...ceiling, rotation: [Math.PI / 2, 0, 0] });
  d.shape("torus", "샹들리에 유백색 확산등", [0, drop - 0.043, z], [0.92, 0.92, 0.046], milk,
    { ...ceiling, rotation: [Math.PI / 2, 0, 0], glow: 0.72 });
}

function pcRoom(d: Drawing) {
  const b = d.back;
  const violet = "#ae63ff";
  const cyan = "#41efff";
  const navy = "#191932";
  const lane = (d.right - d.left - 3.44) / 2;
  d.box("게임 존 흡음벽", [0, 1.323, b + 0.063], [lane * 2, 2.646, 0.126], navy, north);
  d.box("상단 간접등", [0, 2.542, b + 0.147], [lane * 1.874, 0.052, 0.042], violet, { ...north, glow: 0.68 });
  const flash = [[0.224, 2.392], [-0.216, 2.053], [0.135, 2.053], [-0.194, 1.682]] as const;
  flash.forEach(([x, y], i) => {
    const next = flash[i + 1];
    if (next) d.pole("번개 네온사인", [x, y, b + 0.158], [next[0], next[1], b + 0.158],
      0.078, honey, { ...north, glow: 0.81 });
  });
  for (const s of [-1, 1]) {
    for (const i of [0, 1]) {
      d.pole("속도선 네온", [s * (0.421 + i * 0.198), 1.855 - i * 0.132, b + 0.141],
        [s * (lane - 0.088), 2.283 - i * 0.237, b + 0.141], 0.048, s < 0 ? cyan : violet, { ...north, glow: 0.58 });
    }
  }
  d.box("게이밍 좌석 상판", [0, 0.734, b + 0.586], [lane * 2 + 0.084, 0.062, 0.878], "#3d4166");
  for (const i of [-1, 0, 1]) {
    d.box("좌석 아래 지지판", [i * lane, 0.3515, b + 0.586], [0.066, 0.703, 0.826], ink);
    d.box("좌석 칸막이", [i * lane, 1.141, b + 0.586], [0.058, 0.752, 0.826], navy);
    d.box("좌석 번호등", [i * lane, 1.141, b + 1.014], [0.048, 0.752, 0.03], i < 0 ? cyan : violet, { glow: 0.5 });
  }
  for (const side of [-1, 1]) {
    const x = lane * (0.5 * side - 0.122);
    const light = side < 0 ? cyan : violet;
    const tower = lane * (0.5 * side + 0.338);
    d.box("본체", [tower, 1.059, b + 0.491], [0.254, 0.588, 0.575], "#29283e");
    for (const y of [0.927, 1.181]) {
      d.shape("torus", "본체 냉각팬", [tower, y, b + 0.786], [0.204, 0.204, 0.036], light, { glow: 0.66 });
    }
    d.box("모니터 받침", [x, 0.784, b + 0.398], [0.38, 0.038, 0.244], steel);
    d.pole("모니터 지지대", [x, 0.803, b + 0.39], [x, 1.21, b + 0.39], 0.083, ink);
    d.box("게이밍 모니터", [x, 1.166, b + 0.457], [0.788, 0.478, 0.078], ink);
    d.box("게임 화면", [x, 1.166, b + 0.503], [0.738, 0.423, 0.014], "#324572", { glow: 0.27 });
    d.box("체력 게이지", [x - 0.132, 1.322, b + 0.516], [0.38, 0.027, 0.012], light, { glow: 0.41 });
    d.box("상대 게이지", [x + 0.221, 1.322, b + 0.516], [0.19, 0.027, 0.012], berry, { glow: 0.41 });
    d.shape("torus", "게임 조준선", [x + 0.084 * side, 1.157, b + 0.516], [0.144, 0.144, 0.015], milk, { glow: 0.31 });
    d.box("기계식 키보드", [x - 0.049, 0.786, b + 0.844], [0.451, 0.042, 0.181], light, { glow: 0.22 });
    d.shape("sphere", "게이밍 마우스", [x + 0.296, 0.798, b + 0.836], [0.102, 0.066, 0.155], milk);
    d.shape("cylinder", "보조 의자 받침", [x, 0.027, b + 0.988], [0.386, 0.054, 0.386], navy);
    d.pole("보조 의자 다리", [x, 0.054, b + 0.988], [x, 0.376, b + 0.988], 0.07, steel);
    d.shape("cylinder", "쿠션 좌판", [x, 0.421, b + 0.988], [0.439, 0.09, 0.439], "#8454ac");
  }

  const fridge = d.left + 0.836;
  d.box("음료 냉장고", [fridge, 1.003, b + 0.417], [1.173, 2.006, 0.59], "#4154ab");
  d.box("냉장고 진열대 뒤판", [fridge, 1.002, b + 0.731], [1.047, 1.622, 0.038], "#203059");
  d.box("냉장고 조명", [fridge, 1.87, b + 0.841], [1.058, 0.098, 0.258], cyan, { glow: 0.66 });
  for (const y of [0.364, 0.852, 1.34]) {
    d.box("음료 선반", [fridge, y, b + 0.853], [1.043, 0.042, 0.28], steel);
    for (const [i, color] of [berry, honey, teal, lilac].entries()) {
      const x = fridge + (i - 1.5) * 0.238;
      const h = i % 2 ? 0.274 : 0.337;
      d.shape("cylinder", "냉장 음료", [x, y + 0.021 + h / 2, b + 0.86], [0.164, h, 0.164], color);
      if (i % 2 === 0) d.shape("cylinder", "음료 캔 테두리", [x, y + 0.369, b + 0.86], [0.16, 0.022, 0.16], milk);
    }
  }
  const ramen = d.right - 0.817;
  d.box("간식 코너 하부장", [ramen, 0.438, b + 0.486], [1.147, 0.876, 0.716], "#52547f");
  d.box("간식 코너 조리대", [ramen, 0.911, b + 0.486], [1.244, 0.07, 0.858], milk);
  d.box("라면 조리기 받침", [ramen, 0.999, b + 0.524], [0.84, 0.106, 0.68], navy);
  d.box("라면 조리기 본체", [ramen, 1.337, b + 0.299], [0.84, 0.57, 0.23], berry);
  d.box("라면 조리기 윗판", [ramen, 1.712, b + 0.448], [0.84, 0.18, 0.54], berry);
  d.box("조리 시간 표시", [ramen, 1.712, b + 0.729], [0.304, 0.116, 0.022], ink);
  d.shape("cylinder", "조리기 급수구", [ramen, 1.58, b + 0.584], [0.086, 0.084, 0.086], steel);
  d.shape("cylinder", "라면 용기", [ramen, 1.127, b + 0.581], [0.404, 0.15, 0.404], honey);
  d.shape("cylinder", "라면 국물", [ramen, 1.208, b + 0.581], [0.369, 0.012, 0.369], "#e6552c");
  for (const s of [-1, 1]) d.pole("나무젓가락", [ramen + 0.108, 1.208, b + 0.599 + s * 0.024],
    [ramen + 0.261, 1.438, b + 0.599 + s * 0.024], 0.016, milk);
  clock(d, ramen, 2.215, violet);
}

export function drawStudioBg3dWorkplace(draw: StudioBg3dLocationDrawing): boolean {
  switch (draw.id) {
    case "diorama_studio_oneroom":
      city(draw, "#f6bec6", "#b49bc6", "#827caa", "#ffe6aa");
      oneRoom(draw);
      break;
    case "diorama_hospital_room":
      city(draw, "#bfe7f9", "#8eb7d1", "#6598aa", "#fff7e4");
      hospital(draw);
      break;
    case "diorama_open_office":
      city(draw, "#a9dbff", "#8daccb", "#617b99", "#e1faff");
      office(draw);
      break;
    case "diorama_webtoon_creator_studio":
      city(draw, "#ffc192", "#ca8499", "#765588", "#ffe190");
      creatorStudio(draw);
      break;
    case "diorama_chaebol_penthouse":
      city(draw, "#4a4882", "#434477", "#263154", "#ffe8af");
      penthouse(draw);
      break;
    case "diorama_pc_bang":
      city(draw, "#2b1d58", "#42357e", "#18173a", "#56e6ff");
      pcRoom(draw);
      break;
    default:
      return false;
  }
  return true;
}
