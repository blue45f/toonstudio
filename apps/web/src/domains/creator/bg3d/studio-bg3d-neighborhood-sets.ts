import type { SetPoint, StudioBg3dLocationDrawing } from "./studio-bg3d-location-drawing";

// 앞쪽은 출연진과 선택 소품의 자리다. 뒷줄은 가장 얕은 장소에서도 북쪽 경계로부터 2.1m 안에 둔다.
const steel = "#495660";
const brass = "#bf9258";
const warm = "#ffe3a7";

function facade(draw: StudioBg3dLocationDrawing, name: string, x: number, width: number,
  height: number, face: number, color: string) {
  const depth = face - draw.back;
  draw.box(name, [x, height / 2, draw.back + depth / 2], [width, height, depth], color);
}

// 포장과 줄눈, 최상단 표시를 3mm씩 구분한다. 교차점에서도 윗면이 겹치지 않고 발밑은 1cm 이내다.
function paving(draw: StudioBg3dLocationDrawing, name: string, x: number, z: number,
  width: number, depth: number, color: string, top: 0.003 | 0.006 | 0.009 = 0.003) {
  draw.box(name, [x, top / 2, z], [width, top, depth], color);
}

function drainGrate(draw: StudioBg3dLocationDrawing, x: number, z: number) {
  paving(draw, "빗물받이 테두리", x, z, 0.62, 0.32, "#394956", 0.006);
  for (let i = -2; i <= 2; i++) {
    paving(draw, "배수구 덮개 살", x + i * 0.11, z, 0.066, 0.25, "#89999d", 0.009);
  }
}

/** 전선과 전구 줄은 같은 곡선의 분할점에 매달아, 건물 사이가 넓어져도 연결을 유지한다. */
function cable(draw: StudioBg3dLocationDrawing, name: string, start: SetPoint, end: SetPoint, sag: number, spans: number) {
  const points: SetPoint[] = [];
  let previous = start;
  for (let i = 1; i <= spans; i++) {
    const t = i / spans;
    const point: SetPoint = [
      start[0] + (end[0] - start[0]) * t,
      start[1] + (end[1] - start[1]) * t - 4 * sag * t * (1 - t),
      start[2] + (end[2] - start[2]) * t,
    ];
    draw.pole(name, previous, point, 0.024, "#323642");
    if (i < spans) points.push(point);
    previous = point;
  }
  return points;
}

function schoolRooftop(draw: StudioBg3dLocationDrawing) {
  const { back, left, right, front, box, pole, shape } = draw;
  const width = right - left;
  const fence = back + 0.38;
  const green = "#498681";
  // 원경은 난간 뒤 좁은 공간에 따로 세운다. 펜스보다 대비를 낮춰 겹치는 윤곽을 구분한다.
  const city = [1.48, 1.18, 1.96, 1.42, 1.73, 1.26, 2.16, 1.64];
  const lot = (width - 0.16) / city.length;
  city.forEach((height, i) => {
    const x = left + 0.08 + lot * (i + 0.5);
    box("원경 아파트", [x, height / 2, back + 0.1], [lot - 0.048, height, 0.2], i % 2 ? "#b4c4d1" : "#9cb1c4");
    if (i % 2 === 0) box("원경 옥탑", [x - lot * 0.12, height + 0.11, back + 0.1], [lot * 0.45, 0.22, 0.17], "#acc0ce");
    for (const y of [height - 0.19, height - 0.46]) {
      box("원경 창띠", [x, y, back + 0.218], [lot * 0.75, 0.092, 0.036], "#d4dee3");
    }
  });

  box("옥상 난간벽", [0, 0.18, fence], [width, 0.36, 0.22], "#abc4be");
  box("옥상 두겁돌", [0, 0.39, fence], [width, 0.06, 0.27], "#dbe0db");
  const edge = right - 0.12;
  const low = 0.46;
  const high = 1.82;
  for (const y of [low, high]) box("펜스 가로대", [0, y, fence], [edge * 2, 0.052, 0.055], green);
  for (let i = 0; i <= 5; i++) {
    const x = -edge + edge * 2 * i / 5;
    box("펜스 기둥", [x, 1.15, fence], [0.072, 1.46, 0.072], green);
  }
  // 두 칸씩 엇갈린 사선은 양끝 기둥에서 잘라 붙인다.
  const cells = Math.ceil(edge * 2 / 0.56);
  const pitch = edge * 2 / cells;
  for (let i = -1; i < cells; i++) {
    const from = Math.max(i, 0);
    const to = Math.min(i + 2, cells);
    for (const sign of [-1, 1]) {
      const y = (col: number) => 1.14 + sign * (col - i - 1) * (high - low) / 2;
      pole("청록 펜스 철망", [-edge + from * pitch, y(from), fence], [-edge + to * pitch, y(to), fence],
        0.018, "#578984");
    }
  }
  for (const side of [-1, 1]) {
    const x = edge * side;
    box("측면 난간벽", [x, 0.18, fence + 0.83], [0.22, 0.36, 1.44], "#abc4be");
    box("측면 두겁돌", [x, 0.39, fence + 0.855], [0.24, 0.06, 1.44], "#dbe0db");
    box("측면 펜스 기둥", [x, 1.15, fence + 1.52], [0.072, 1.46, 0.072], green);
    for (const y of [low, high]) box("측면 펜스 가로대", [x, y, fence + 0.76], [0.055, 0.052, 1.52], green);
    for (const sign of [-1, 1]) {
      pole("측면 펜스 가새", [x, low, fence + 0.76 - sign * 0.76], [x, high, fence + 0.76 + sign * 0.76], 0.028, green);
    }
  }

  const x = left + 1.44;
  const z = back + 1.24;
  box("물탱크 기초", [x, 0.075, z], [1.44, 0.15, 1.38], "#98a6a6");
  for (const dx of [-0.51, 0.51]) {
    for (const dz of [-0.48, 0.48]) box("물탱크 철제 받침", [x + dx, 0.41, z + dz], [0.092, 0.52, 0.092], steel);
  }
  box("물탱크 상판", [x, 0.71, z], [1.36, 0.08, 1.34], steel);
  shape("cylinder", "스테인리스 물탱크", [x, 1.65, z], [1.24, 1.8, 1.24], "#b9cdd1");
  for (const y of [0.82, 1.4, 1.98, 2.5]) shape("cylinder", "물탱크 보강띠", [x, y, z], [1.3, 0.064, 1.3], "#829aa4");
  shape("cone", "물탱크 덮개", [x, 2.66, z], [1.32, 0.22, 1.32], "#d6e0df");
  shape("cylinder", "물탱크 점검구", [x, 2.77, z], [0.34, 0.1, 0.34], steel);
  pole("급수관", [x - 0.93, 0, z], [x - 0.93, 1.17, z], 0.106, "#637d88");
  pole("급수관 이음", [x - 0.93, 1.12, z], [x - 0.59, 1.12, z], 0.1, "#637d88");
  for (const dz of [-0.18, 0.18]) {
    pole("점검 사다리", [x + 0.8, 0, z + dz], [x + 0.8, 2.66, z + dz], 0.052, steel);
    pole("사다리 고정쇠", [x + 0.55, 2.33, z + dz], [x + 0.8, 2.33, z + dz], 0.04, steel);
  }
  for (let i = 1; i <= 8; i++) {
    pole("사다리 발판", [x + 0.8, i * 0.3, z - 0.18], [x + 0.8, i * 0.3, z + 0.18], 0.04, "#8fa4aa");
  }

  // 청록 방수층 둘레에는 배수 턱과 앞쪽 집수로를 남긴다.
  const start = fence + 0.11;
  const length = front - 0.48 - start;
  const mid = start + length / 2;
  const span = width - 0.62;
  paving(draw, "옥상 우레탄 방수층", 0, mid, span, length, "#78a5a0");
  for (let i = -2; i <= 2; i++) {
    paving(draw, "방수층 세로 이음", span * i / 6, mid, 0.028, length - 0.02, "#608b88", 0.006);
  }
  for (let i = 1; i < 4; i++) {
    paving(draw, "방수층 가로 이음", 0, start + length * i / 4, span - 0.02, 0.028, "#608b88", 0.009);
  }
  paving(draw, "옥상 집수로", 0, front - 0.25, width - 0.14, 0.42, "#738587");
  for (const side of [-1, 1]) {
    paving(draw, "방수층 측면 마감", side * (right - 0.24), mid, 0.12, length, "#adc6b8");
    drainGrate(draw, side * (right - 0.65), front - 0.25);
  }
  const vent = right - 0.97;
  const ventZ = start + 0.32;
  box("통기관 기초", [vent, 0.077, ventZ], [0.54, 0.154, 0.54], "#b2c3bd");
  shape("cylinder", "옥상 통기관", [vent, 0.438, ventZ], [0.22, 0.57, 0.22], "#879ba3");
  shape("cylinder", "통기관 통풍구", [vent, 0.78, ventZ], [0.19, 0.116, 0.19], steel);
  shape("cone", "통기관 빗물 갓", [vent, 0.89, ventZ], [0.43, 0.11, 0.43], "#c7d4cf");
}

function windowFrame(draw: StudioBg3dLocationDrawing, x: number, y: number, face: number, width: number, height: number, tint: string) {
  draw.box("창틀", [x, y, face + 0.035], [width, height, 0.07], steel);
  draw.box("창유리", [x, y, face + 0.085], [width - 0.12, height - 0.12, 0.03], tint, { glow: 0.15 });
  draw.box("미닫이 창살", [x, y, face + 0.115], [0.042, height, 0.03], "#dad9cf");
  draw.box("창대", [x, y - height / 2 - 0.036, face + 0.11], [width + 0.11, 0.072, 0.22], "#c7bfb2");
}

function residentialAlley(draw: StudioBg3dLocationDrawing) {
  const { left, right, back, front, height, box, pole, shape } = draw;
  const brickWidth = -0.65 - left;
  const brickX = left + 0.1 + brickWidth / 2;
  const brickFace = back + 1.05;
  const gateX = left + 0.88;
  const villaWidth = right - 0.88;
  const villaX = right - 0.1 - villaWidth / 2;
  const villaFace = back + 0.88;
  const villaHeight = height * 0.5 + 2;
  facade(draw, "골목 안쪽 연립주택", 0.115, 1.33, 3.28, back + 0.18, "#978e8c");
  windowFrame(draw, 0.115, 2.4, back + 0.18, 0.92, 0.83, "#e1c191");
  facade(draw, "붉은 벽돌집", brickX, brickWidth, 2.96, brickFace, "#b6745d");
  box("벽돌집 지붕 두겁", [brickX, 3.04, back + 0.62], [brickWidth + 0.16, 0.16, 1.24], "#545f69");
  box("대문 위 비가림", [gateX, 2.43, brickFace + 0.29], [1.46, 0.1, 0.58], "#586e77");
  box("현관 디딤돌", [gateX, 0.086, brickFace + 0.32], [1.3, 0.172, 0.64], "#aea59b");
  box("청록 철대문", [gateX, 1.232, brickFace + 0.045], [1.14, 2.12, 0.09], "#426365");
  for (let i = -2; i <= 2; i++) {
    box("대문 세로살", [gateX + i * 0.21, 1.232, brickFace + 0.108], [0.036, 1.94, 0.036], "#71938a");
  }
  box("황동 문손잡이", [gateX + 0.32, 1.13, brickFace + 0.137], [0.06, 0.24, 0.094], brass);
  box("현관 센서등", [gateX, 2.34, brickFace + 0.21], [0.28, 0.08, 0.13], warm, { glow: 0.52 });
  const paneX = (left + 1.66 - 0.55) / 2;
  windowFrame(draw, paneX, 1.59, brickFace, brickWidth - 1.98, 1.14, "#ebc99e");
  for (let i = 0; i < 4; i++) {
    const x = paneX + (i - 1.5) * (brickWidth - 2.08) / 4;
    pole("방범창", [x, 1.02, brickFace + 0.14], [x, 2.16, brickFace + 0.14], 0.032, steel);
  }
  box("방범창 가로살", [paneX, 2.16, brickFace + 0.106], [brickWidth - 1.98, 0.045, 0.092], steel);
  box("우편함", [left + 1.62, 0.74, brickFace + 0.09], [0.34, 0.4, 0.18], "#a64c42");
  box("우편 투입구", [left + 1.62, 0.81, brickFace + 0.195], [0.25, 0.045, 0.03], "#533b3b");
  for (let i = 0; i < 7; i++) {
    box("벽돌 물림", [brickX + (i - 3) * (brickWidth - 0.5) / 6, 2.68 + (i % 2) * 0.11, brickFace + 0.014],
      [0.23, 0.086, 0.028], i % 2 ? "#a76650" : "#c88b6b");
  }

  facade(draw, "골목 빌라", villaX, villaWidth, villaHeight, villaFace, "#dad2bb");
  box("빌라 옥상 난간", [villaX, villaHeight + 0.084, back + 0.49], [villaWidth + 0.14, 0.168, 0.98], "#b2b4a8");
  windowFrame(draw, villaX, 3.06, villaFace, villaWidth - 0.56, 1.02, "#86a4b3");
  box("돌출 베란다", [villaX, 2.38, villaFace + 0.29], [villaWidth - 0.22, 0.14, 0.58], "#c2bcac");
  const rail = villaFace + 0.52;
  box("베란다 손스침", [villaX, 3.17, rail], [villaWidth - 0.26, 0.052, 0.05], steel);
  for (let i = -4; i <= 4; i++) {
    pole("베란다 난간", [villaX + (villaWidth - 0.36) * i / 8, 2.45, rail],
      [villaX + (villaWidth - 0.36) * i / 8, 3.17, rail], 0.036, steel);
  }
  windowFrame(draw, villaX, 1.35, villaFace, villaWidth - 0.8, 1.2, "#869997");
  pole("빗물 홈통", [right - 0.28, 0, villaFace + 0.08], [right - 0.28, 2.31, villaFace + 0.08], 0.11, "#777c7f");
  for (const dx of [-0.47, 0.22, 0.8]) {
    const x = villaX + dx;
    const z = villaFace + 0.38 + dx * 0.1;
    shape("cylinder", "토분", [x, 0.15, z], [0.36, 0.3, 0.36], "#ab6345");
    shape("cylinder", "화분 테두리", [x, 0.3, z], [0.4, 0.07, 0.4], "#d48c62");
    shape("sphere", "골목집 회양목", [x, 0.49, z], [0.49, 0.55 + dx * 0.19, 0.44], "#688464");
  }

  const px = -0.56;
  const pz = back + 1.69;
  pole("콘크리트 전신주", [px, 0, pz], [px, 4.2, pz], 0.23, "#93938e");
  pole("전신주 보호대", [px, 0.08, pz], [px, 1.04, pz], 0.268, steel);
  for (const y of [0.24, 0.52, 0.8]) shape("cylinder", "주의 띠", [px, y, pz], [0.28, 0.122, 0.28], "#e6ae48");
  box("전신주 완금", [px, 3.98, pz], [1.25, 0.085, 0.118], steel);
  shape("cylinder", "주상 변압기", [px + 0.326, 3.34, pz], [0.44, 0.7, 0.44], "#949f9f");
  shape("cylinder", "변압기 뚜껑", [px + 0.326, 3.72, pz], [0.49, 0.06, 0.49], steel);
  box("변압기 지지대", [px + 0.24, 2.95, pz], [0.66, 0.08, 0.23], steel);
  box("통신 단자함", [px, 1.62, pz + 0.15], [0.26, 0.36, 0.16], "#747d82");
  for (const side of [-1, 1]) {
    const x = px + side * 0.51;
    const target = side < 0 ? left + 0.32 : right - 0.32;
    const y = side < 0 ? 3.12 : villaHeight + 0.168;
    const z = back + (side < 0 ? 1.235 : 0.975);
    pole("전선 인입대", [target, y, z], [target, y + 0.13, z], 0.058, steel);
    pole("애자", [x, 4.01, pz], [x, 4.23, pz], 0.092, "#e2dbcb");
    cable(draw, "가공 배전선", [x, 4.2, pz], [target, y + 0.1, z], 0.34, 5);
    cable(draw, "통신선", [x, 4.04, pz], [target, y + 0.074, z], 0.6, 5);
  }

  const width = right - left - 0.08;
  const gutter = back + 2.07;
  paving(draw, "골목집 시멘트 앞마당", 0, back + 1.03, width, 1.72, "#a9afb1");
  for (let i = -3; i <= 3; i++) {
    paving(draw, "앞마당 콘크리트 줄눈", i * width / 8, back + 1.04, 0.032, 1.68, "#818990", 0.006);
  }
  paving(draw, "골목 배수로", 0, gutter, width, 0.36, "#727f8a");
  paving(draw, "빗물받이 연석", 0, gutter + 0.24, width, 0.12, "#c4c5bf");
  drainGrate(draw, right - 0.6, gutter);
  paving(draw, "황색 주차 금지선", 0, gutter + 0.51, width, 0.084, "#e5b860");

  // 반대편 거주자 주차칸은 모서리만 남기고 가운데 차로는 비운다.
  for (const side of [-1, 1]) {
    const x = side * right * 0.6;
    paving(draw, "주차칸 모서리", x, front - 0.94, 0.094, 1.72, "#deded3");
    paving(draw, "주차칸 경계", x, front - 1.85, 0.84, 0.1, "#deded3");
  }
  const hatch = right * 0.39;
  const road = front - 1.07;
  shape("cylinder", "맨홀 외곽 링", [hatch, 0.0015, road], [0.82, 0.003, 0.82], steel);
  shape("cylinder", "주철 맨홀 뚜껑", [hatch, 0.003, road], [0.7, 0.006, 0.7], "#758490");
  for (const side of [-1, 1]) {
    paving(draw, "맨홀 열쇠 구멍", hatch + side * 0.23, road, 0.05, 0.105, "#34404d", 0.009);
  }
  const meter = -0.76;
  box("벽돌집 가스 계량기", [meter, 0.57, brickFace + 0.092], [0.29, 0.29, 0.184], "#afbab7");
  box("계량기 표시창", [meter, 0.6, brickFace + 0.194], [0.19, 0.078, 0.02], steel);
  pole("가스 인입관", [meter, 0, brickFace + 0.084], [meter, 0.425, brickFace + 0.084], 0.056, "#d59857");
}

function traditionalMarket(draw: StudioBg3dLocationDrawing) {
  const { back, right, box, pole, shape } = draw;
  const width = right - 0.98;
  const face = back + 0.56;
  const canopyLength = 1.26;
  const front = face + canopyLength;
  const post = right - 0.16;
  const lane = back + 0.26;
  facade(draw, "시장 안쪽 가게", 0, 1.8, 3.32, lane, "#856457");
  windowFrame(draw, 0, 2.64, lane, 1.22, 0.68, "#ffd79c");
  box("시장 골목 입구", [0, 1.05, lane + 0.03], [1.44, 2.1, 0.06], "#514652");

  for (const side of [-1, 1]) {
    const x = side * (0.9 + width / 2);
    const fruit = side < 0;
    const stripe = fruit ? "#b94c3d" : "#347a71";
    const name = fruit ? "과일 가게" : "채소 가게";
    facade(draw, name + " 외벽", x, width, 3.04, face, fruit ? "#c39872" : "#9d8466");
    box(name + " 나무 간판", [x, 2.87, face + 0.052], [width, 0.28, 0.104], "#795040");
    box(name + " 진열장", [x, 1.26, face + 0.048], [width - 0.32, 2.38, 0.096], "#69483c");
    for (const y of [1.23, 1.84]) {
      box(name + " 선반", [x, y, face + 0.23], [width - 0.38, 0.06, 0.27], "#ddac71");
      for (let item = -1; item <= 1; item++) {
        const tone = item === 0 ? "#d09452" : "#b77549";
        box(name + " 상자", [x + item * (width - 0.43) / 3, y + 0.175, face + 0.23],
          [(width - 0.6) / 3, 0.29, 0.24], tone);
      }
    }
    // 천막은 뒤쪽 간판에서 앞쪽 장대까지 내려오고 끝단에 짧은 천이 드리워진다.
    const awning = (width + 0.08) / 5;
    for (let i = -2; i <= 2; i++) {
      const color = i % 2 ? "#f6dca9" : stripe;
      box(name + " 줄무늬 차양", [x + i * awning, 2.575, face + canopyLength / 2],
        [awning, 0.066, Math.hypot(canopyLength, 0.35)], color,
        { rotation: [Math.atan2(0.35, canopyLength), 0, 0] });
      box(name + " 차양 끝단", [x + i * awning, 2.275, front], [awning, 0.21, 0.052], color);
    }
    for (const px of [side * post, side * 0.98]) {
      pole(name + " 차양 장대", [px, 0, front - 0.08], [px, 2.38, front - 0.08], 0.068, "#674a40");
    }
    pole("전등 기둥", [side * post, 0, front + 0.1], [side * post, 4.01, front + 0.1], 0.084, steel);
    box(name + " 차양 가로대", [x, 2.36, front - 0.08], [width, 0.068, 0.08], "#69483c");
    box(name + " 판매대", [x, 0.39, back + 1.34], [width - 0.28, 0.78, 0.64], "#815541");
    box(name + " 판매대 상판", [x, 0.82, back + 1.34], [width - 0.22, 0.08, 0.7], "#d6985d");
    for (const tray of [-1, 0, 1]) {
      const trayWidth = (width - 0.46) / 3;
      const tx = x + (trayWidth + 0.052) * tray;
      box(name + " 나무 소쿠리", [tx, 0.94, back + 1.34], [trayWidth, 0.16, 0.56], "#ddad71");
      const color = fruit ? (tray === 0 ? "#d65b3f" : "#ed9a36") : (tray === 0 ? "#48734c" : "#91ad54");
      for (let j = -1; j <= 1; j++) {
        const size = Math.min(trayWidth / 3 - 0.01, 0.29);
        const txItem = tx + j * trayWidth / 3;
        shape("sphere", fruit ? "제철 과일" : "배추와 호박", [txItem, 1.065, back + 1.3 + Math.abs(j) * 0.09],
          [size, fruit ? 0.23 : 0.31, fruit ? 0.26 : 0.37], color);
      }
    }
  }

  const lights = cable(draw, "시장 전등 줄", [-post, 3.98, front + 0.1], [post, 3.98, front + 0.1], 0.41, 8);
  lights.forEach(([x, y, z], i) => {
    pole("등롱 걸이", [x, y, z], [x, y - 0.13, z], 0.024, steel);
    shape("cylinder", "등롱 갓", [x, y - 0.145, z], [0.2, 0.05, 0.2], "#654435");
    shape("cylinder", "시장 등롱", [x, y - 0.33, z], [0.27, 0.32, 0.27], i % 2 ? "#ffd083" : "#ec7250", { glow: 0.5 });
    shape("cylinder", "등롱 밑단", [x, y - 0.51, z], [0.18, 0.04, 0.18], "#754533");
  });

  // 가운데 가게까지 이어지는 돌길과 양쪽 점포의 적갈색 포장을 서로 다른 폭으로 나눈다.
  const end = draw.front - 0.06;
  const start = lane + 0.06;
  const run = end - start;
  const mid = (start + end) / 2;
  const path = right * 0.42;
  const apron = right - path - 0.08;
  paving(draw, "시장 화강석 보행로", 0, mid, path * 2, run, "#b6b2a9");
  for (let i = 1; i < 8; i++) {
    paving(draw, "시장 돌길 줄눈", 0, start + run * i / 8, path * 2 - 0.06, 0.03, "#918e89", 0.006);
  }
  for (const side of [-1, 1]) {
    const center = side * (path + apron / 2);
    paving(draw, "돌길 세로 줄눈", side * path / 3, mid, 0.03, run - 0.04, "#918e89", 0.009);
    paving(draw, "점포 앞 적벽돌 포장", center, mid, apron, run, "#a9806c");
    paving(draw, "점포 한계선", side * (path + 0.08), mid, 0.125, run - 0.02, "#ecd398", 0.006);
    for (let i = 1; i < 6; i++) {
      paving(draw, "점포 포장 경계", center + side * 0.08, start + run * i / 6,
        apron - 0.2, 0.034, "#886757", 0.006);
    }
    // 낮은 목상자는 판매대 앞쪽 두 귀퉁이에 맞춰 쌓는다.
    const crate = side * (right - 0.71);
    for (const y of [0.11, 0.33]) {
      box("시장 빈 과일 궤짝", [crate, y, front + 0.064], [0.71, 0.22, 0.394], y < 0.2 ? "#a87346" : "#c9935d");
      box("궤짝 손잡이 홈", [crate, y + 0.024, front + 0.27], [0.26, 0.056, 0.018], "#704932");
    }
    box("빈 궤짝 안쪽", [crate, 0.447, front + 0.064], [0.622, 0.014, 0.316], "#795033");
  }
}

function convenienceStore(draw: StudioBg3dLocationDrawing) {
  const { left, right, back, front, box, shape, pole } = draw;
  const width = right - left - 0.16;
  const face = back + 0.4;
  const mint = "#289a86";
  const blue = "#3e577b";
  facade(draw, "편의점 외벽", 0, width, 3.35, face, "#e6e4da");
  box("편의점 조명 간판", [0, 2.87, face + 0.12], [width + 0.12, 0.82, 0.24], "#f8f5de", { glow: 0.38 });
  box("간판 윗띠", [0, 3.19, face + 0.26], [width + 0.12, 0.18, 0.04], mint, { glow: 0.18 });
  box("간판 아랫띠", [0, 2.54, face + 0.26], [width + 0.12, 0.16, 0.04], blue);
  box("간판 포인트", [0, 2.675, face + 0.26], [width + 0.12, 0.064, 0.04], "#f2a950");
  // 문자 대신 간판 중앙에 컵과 손잡이를 그린다.
  shape("torus", "간판 찻잔 손잡이", [0.142, 2.913, face + 0.268], [0.158, 0.158, 0.056], mint);
  box("간판 찻잔", [-0.016, 2.912, face + 0.284], [0.284, 0.18, 0.088], mint);
  box("간판 받침", [0, 2.802, face + 0.274], [0.432, 0.04, 0.068], blue);
  box("자동문 문턱", [0, 0.034, face + 0.14], [2, 0.068, 0.28], steel);
  box("출입구 발판", [0, 0.022, face + 0.56], [1.74, 0.044, 0.56], "#536a70");
  for (const side of [-1, 1]) {
    const door = side * 0.48;
    box("자동문 틀", [door, 1.25, face + 0.034], [0.96, 2.364, 0.068], steel);
    box("자동문 유리", [door, 1.25, face + 0.086], [0.85, 2.19, 0.036], "#80a9b0");
    box("자동문 주의 띠", [door, 1.12, face + 0.12], [0.85, 0.105, 0.032], "#f3ead4");
    box("자동문 손잡이", [side * 0.138, 1.145, face + 0.153], [0.048, 0.56, 0.098], steel);
    const span = width / 2 - 1.14;
    const x = side * (1.02 + span / 2);
    box("매장 통유리", [x, 1.304, face + 0.025], [span, 2.18, 0.05], "#527b83");
    for (const y of [0.59, 1.24, 1.89]) {
      box("매장 진열 선반", [x, y, face + 0.085], [span, 0.056, 0.07], "#e2dbb8", { glow: 0.2 });
      for (let i = -1; i <= 1; i++) {
        const tone = i === 0 ? "#d8aa65" : side * i < 0 ? "#93bf9e" : "#d28365";
        box("유리 너머 상품", [x + i * (span - 0.18) / 3, y + 0.146, face + 0.075],
          [(span - 0.34) / 3, 0.236, 0.05], tone);
      }
    }
    for (const i of [-1, 0, 1]) {
      box("통유리 세로틀", [x + i * span / 2, 1.304, face + 0.094], [0.054, 2.18, 0.104], "#e1e7dc");
    }
  }

  const clock = right - 0.75;
  const dial = back + 1.36;
  box("시계 받침", [clock, 3.02, back + 0.98], [0.11, 0.11, 0.68], blue);
  pole("시계 지지대", [clock, 3.02, back + 1.27], [clock, 3.28, back + 1.27], 0.09, blue);
  const facing = { rotation: [Math.PI / 2, 0, 0] as const };
  shape("cylinder", "편의점 돌출 시계", [clock, 3.59, dial], [0.98, 0.2, 0.98], blue, facing);
  shape("cylinder", "시계 문자판", [clock, 3.59, dial + 0.12], [0.835, 0.04, 0.835], "#fff0d2", { ...facing, glow: 0.36 });
  const pin: SetPoint = [clock, 3.59, dial + 0.154];
  pole("시침", pin, [clock + 0.17, 3.705, pin[2]], 0.052, blue);
  pole("분침", pin, [clock - 0.285, 3.496, pin[2]], 0.038, blue);
  shape("sphere", "시계 중심축", pin, [0.087, 0.087, 0.087], "#e4714c");

  const freezer = right - 0.98;
  box("아이스크림 냉동고", [freezer, 0.414, back + 1.01], [1.46, 0.828, 0.72], "#e6ede4");
  box("냉동고 뚜껑 틀", [freezer, 0.874, back + 1.01], [1.5, 0.092, 0.76], blue);
  for (const side of [-1, 1]) {
    box("냉동고 유리 덮개", [freezer + side * 0.357, 0.937, back + 1.01], [0.67, 0.034, 0.646], "#88c0cb");
  }
  box("냉동고 장식 띠", [freezer, 0.42, back + 1.39], [1.34, 0.58, 0.04], "#53a8b7");
  for (const i of [-1, 0, 1]) {
    const x = freezer + i * 0.32;
    box("아이스바 손잡이", [x, 0.288, back + 1.43], [0.062, 0.18, 0.04], "#e7c993");
    box("아이스바 그림", [x, 0.47, back + 1.45], [0.17, 0.286, 0.08], i === 0 ? "#f5a68e" : "#fff2ce");
  }

  // 파라솔은 이동 가능한 독립 받침에 고정한다. 추천 원탁을 지워도 공중에 남지 않는다.
  const x = left + 1.09;
  const z = back + 1.32;
  const shade = "#e4714c";
  shape("cylinder", "파라솔 받침", [x, 0.06, z], [0.54, 0.12, 0.54], "#6a777e");
  pole("파라솔 기둥", [x, 0.12, z], [x, 2.47, z], 0.054, "#d5cabc");
  shape("cone", "주황 파라솔", [x, 2.24, z], [1.5, 0.42, 1.5], shade);
  shape("cylinder", "파라솔 끝단", [x, 1.98, z], [1.5, 0.1, 1.5], "#f5cf91");
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const ex = x + Math.sin(angle) * 0.75;
    const ez = z + Math.cos(angle) * 0.75;
    pole("파라솔 봉제선", [x, 2.45, z], [ex, 2.03, ez], 0.026, "#ffe5b2");
    if (i % 2 === 0) pole("파라솔 받침살", [x, 1.72, z], [ex, 1.98, ez], 0.034, steel);
  }
  shape("sphere", "파라솔 꼭지", [x, 2.48, z], [0.12, 0.12, 0.12], shade);

  const curb = front - 1.94;
  const depth = curb - face;
  const mid = face + depth / 2;
  const grout = "#969e9f";
  paving(draw, "편의점 테라스 타일", 0, mid, width, depth, "#c1c8c3");
  for (let i = 1; i < 9; i++) {
    paving(draw, "테라스 세로 줄눈", width * (i / 9 - 0.5), mid, 0.032, depth - 0.02, grout, 0.006);
  }
  for (let i = 0; i < 5; i++) {
    paving(draw, "테라스 가로 줄눈", 0, face + 1.45 + (depth - 1.45) * i / 5, width - 0.02, 0.032, grout, 0.009);
  }
  paving(draw, "테라스 연석", 0, curb + 0.092, width, 0.18, "#dee1d8");
  paving(draw, "테라스 측구", 0, curb + 0.27, width, 0.16, "#667988");
  // 출입구의 미끄럼 방지 띠와 맞은편 횡단 표시를 같은 축에 놓는다.
  for (let i = -2; i <= 2; i++) {
    paving(draw, "출입구 미끄럼 방지 띠", i * 0.3, face + 1.1, 0.23, 0.42, "#dab962", 0.009);
    paving(draw, "편의점 앞 보행 표시", i * 0.51, front - 0.78, 0.31, 1.28, "#ecebdc");
  }
  for (const side of [-1, 1]) {
    const line = side * right * 0.7;
    paving(draw, "하역 공간 구획선", line, front - 0.68, 0.094, 1.24, "#dfdfcf");
    paving(draw, "하역 공간 마감선", line, front - 1.36, 0.75, 0.1, "#dfdfcf");
  }
  for (const dx of [-0.62, 0.62]) {
    const px = freezer + dx;
    pole("냉동고 보호대 다리", [px, 0, back + 1.66], [px, 0.38, back + 1.66], 0.076, steel);
  }
  pole("냉동고 보호대", [freezer - 0.658, 0.374, back + 1.66],
    [freezer + 0.658, 0.374, back + 1.66], 0.08, "#e4b768");
}

function neonAlley(draw: StudioBg3dLocationDrawing) {
  const { back, left, right, front, shape, box, pole } = draw;
  const midnight = "#252941";
  const plum = "#604867";
  const cyan = "#68e1e1";
  const pink = "#f37baa";
  const amber = "#ffab5c";
  const neon = { glow: 0.92 };
  const width = right - 1.08;
  const lane = back + 0.2;
  facade(draw, "야시장 안쪽 건물", 0, 2, 3.88, lane, "#363453");
  box("지하상가 입구", [0, 1.26, lane + 0.06], [1.7, 2.52, 0.12], "#161a30");
  for (const y of [0.055, 0.165, 0.275]) {
    const depth = 0.94 - y * 2;
    box("골목 안쪽 계단", [0, y, lane + 0.12 + depth / 2], [1.7, 0.11, depth], "#474966");
  }
  for (const side of [-1, 1]) {
    box("입구 유도등", [side * 0.878, 1.28, lane + 0.086], [0.056, 2.56, 0.172], cyan, neon);
  }
  box("입구 상단 등", [0, 2.575, lane + 0.11], [1.82, 0.07, 0.22], cyan, neon);
  for (let i = -2; i <= 2; i++) {
    box("옥상 배기구", [0, 3.21 + i * 0.132, lane + 0.038], [1.57, 0.074, 0.076], midnight);
  }

  for (const side of [-1, 1]) {
    const shop = side < 0;
    const x = side * (1 + width / 2);
    const face = back + (shop ? 0.86 : 0.64);
    const accent = shop ? pink : cyan;
    const high = shop ? 4.27 : 4.04;
    facade(draw, shop ? "심야 국수집" : "야간 상가", x, width, high, face, shop ? "#493850" : "#324356");
    box("상가 옥상 두겁", [x, high + 0.06, face - 0.17], [width + 0.084, 0.12, 0.58], midnight);
    for (const i of [-1, 1]) {
      const paneX = x + i * width * 0.18;
      windowFrame(draw, paneX, 3.53, face, width * 0.31, 0.64, i === side ? "#745f96" : "#cc827c");
    }
    const pipe = x + side * (width / 2 - 0.22);
    pole("노출 배관", [pipe, 0, face + 0.105], [pipe, high, face + 0.105], 0.18, "#53627b");
    for (const y of [0.29, 1.73, 2.77]) {
      shape("cylinder", "배관 이음", [pipe, y, face + 0.105], [0.232, 0.092, 0.232], plum);
    }
    box("가게 철제 차양", [x, 2.4, face + 0.36], [width - 0.09, 0.17, 0.72], midnight);
    box("차양 네온 띠", [x, 2.408, face + 0.747], [width - 0.16, 0.075, 0.054], accent, neon);
    box("차양 아래 조명", [x, 2.29, face + 0.53], [width - 0.55, 0.05, 0.084], warm, { glow: 0.46 });
    const signX = side * 1.27;
    for (const y of [2.81, 3.66]) {
      box("돌출 간판 지지대", [signX, y, face + 0.37], [0.072, 0.072, 0.74], steel);
    }
    const signZ = face + 0.84;
    box("세로 간판", [signX, 3.24, signZ], [0.57, 1.36, 0.2], midnight);
    for (const offset of [-0.25, 0.25]) {
      box("세로 간판 테두리", [signX + offset, 3.24, signZ + 0.12], [0.038, 1.28, 0.04], accent, neon);
    }
    for (const i of [-1, 0, 1]) {
      shape("torus", "원형 네온관", [signX, 3.24 + i * 0.39, signZ + 0.13],
        [0.283, 0.283, 0.06], i === 0 ? amber : accent, neon);
    }

    const center = x - side * 0.13;
    const span = width - 0.68;
    if (shop) {
      box("국수집 주방", [center, 1.51, face + 0.04], [span, 1.48, 0.08], "#804c50");
      box("국수집 조리대", [center, 0.504, face + 0.72], [span, 1.008, 0.64], "#6c4652");
      box("국수집 상판", [center, 1.05, face + 0.72], [span + 0.08, 0.084, 0.72], "#bd865e");
      box("국수집 발밑 조명", [center, 0.115, face + 1.058], [span - 0.15, 0.054, 0.036], amber, { glow: 0.56 });
      for (let i = -2; i <= 2; i++) {
        const px = center + i * span / 5;
        box("국수집 가림천", [px, 2.065, face + 0.27], [span / 5 - 0.026, 0.5, 0.048], i % 2 ? "#a34562" : "#862c52");
      }
      for (const i of [-1, 0, 1]) {
        const px = center + i * span * 0.27;
        shape("cylinder", "국수 그릇", [px, 1.158, face + 0.73], [0.25, 0.132, 0.25], "#f2ced0");
        shape("cylinder", "온국수", [px, 1.216, face + 0.73], [0.21, 0.024, 0.21], "#d4a066");
      }
    } else {
      box("철제 셔터", [center, 1.12, face + 0.043], [span, 2.24, 0.086], midnight);
      for (let i = 0; i < 9; i++) {
        box("셔터 가로살", [center, 0.135 + i * 0.246, face + 0.106], [span, 0.12, 0.04], "#404e68");
      }
      const machine = center + span / 2 - 0.52;
      box("야간 자판기", [machine, 0.94, face + 0.71], [0.96, 1.88, 0.74], "#3c5371");
      box("자판기 조명창", [machine, 1.414, face + 1.101], [0.826, 0.72, 0.042], "#7cacc5", { glow: 0.42 });
      for (const i of [-1, 0, 1]) {
        box("자판기 진열등", [machine, 1.414 + i * 0.213, face + 1.142], [0.76, 0.058, 0.04], cyan, neon);
      }
      box("자판기 배출구", [machine, 0.39, face + 1.11], [0.72, 0.224, 0.06], midnight);
    }
    box("골목 경계 조명", [x, 0.021, back + 2], [width - 0.12, 0.042, 0.064], accent, { glow: 0.36 });
  }

  // 가게 앞쪽 전선은 간판의 지지대에 걸고 배기구 앞을 지난다.
  for (const y of [2.81, 3.66]) {
    cable(draw, "골목 횡단 전선", [-1.27, y, back + 1.25], [1.27, y, back + 1.08], 0.29, 5);
  }

  const depth = front - lane - 0.05;
  const mid = lane + depth / 2;
  const channel = right - 0.57;
  const laneEdge = channel - 1.35;
  paving(draw, "심야 골목 젖은 노면", 0, mid, right - left - 0.1, depth, "#414660");
  for (let i = 1; i < 6; i++) {
    paving(draw, "노면 패널 이음새", 0, lane + depth * i / 6, laneEdge * 2 - 0.08, 0.042, "#2a324c", 0.006);
  }
  for (const side of [-1, 1]) {
    const shop = side < 0;
    const tint = shop ? "#874966" : "#38717e";
    const light = shop ? "#c6658b" : "#54aeb7";
    const track = side * channel;
    paving(draw, "노면 패널 측면 경계", side * laneEdge, mid, 0.068, depth - 0.06, "#2a324c", 0.006);
    paving(draw, "노면 배선 덮개", track, mid, 0.24, depth - 0.06, midnight, 0.006);
    for (let i = 0; i < 3; i++) {
      paving(draw, "매입 유도등", track, back + 2.4 + (front - back - 2.4) * (i + 0.5) / 3,
        0.064, 0.49, light, 0.009);
    }

    // 차양과 자판기 아래에 간판 빛을 짧게 끊어 넣어 중앙 인물의 발밑은 어둡게 둔다.
    const x = side * (channel - (shop ? 1.08 : 0.82));
    const z = back + (shop ? 2.25 : 2.35);
    paving(draw, "차양 빛 번짐", x, z, 1.38, 0.19, tint, 0.009);
    paving(draw, "차양 빛 물결", x + 0.15, z + 0.2, 0.94, 0.071, light, 0.009);
    paving(draw, "간판 반사", x - 0.05, z + 0.46, 0.82, 0.14, tint, 0.009);
    paving(draw, "간판 반사 잔광", x + 0.08, z + 0.61, 0.46, 0.044, light, 0.009);
    paving(draw, "물웅덩이 잔광", x, z + 1.18, 0.54, 0.078, tint, 0.009);
    const hatch = side * (channel - 0.78);
    const near = front - (shop ? 0.8 : 1.28);
    paving(draw, "통신구 점검판", hatch, near, 0.98, 0.74, "#2d3850", 0.006);
    for (let i = -1; i <= 1; i++) {
      paving(draw, "점검판 통풍 슬롯", hatch + i * 0.18, near, 0.096, 0.41, "#51607a", 0.009);
    }
  }
}

export function drawStudioBg3dNeighborhood(draw: StudioBg3dLocationDrawing): boolean {
  switch (draw.id) {
    case "diorama_school_rooftop": schoolRooftop(draw); break;
    case "diorama_residential_alley": residentialAlley(draw); break;
    case "diorama_traditional_market": traditionalMarket(draw); break;
    case "diorama_convenience_store_patio": convenienceStore(draw); break;
    case "diorama_cyberpunk_neon_alley": neonAlley(draw); break;
    default: return false;
  }
  return true;
}
