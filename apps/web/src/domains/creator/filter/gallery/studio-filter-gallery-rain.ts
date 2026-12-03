/**
 * 필터 갤러리 · 비 내리기(`render.rain`) — 그림 위에 떨어지는 빗줄기를 그린다. 색을 희게, 길이를 0 에 가깝게, 굵기를 굵게 하면
 * 눈송이가 된다.
 *
 * ibisPaint X 강좌 "Filter (Movie): Rain"(https://ibispaint.com/lecture/index.jsp?no=165 — 일러스트·만화에 비가 내리는 것처럼
 * 보이게 하고, 빗방울 색과 속도·양·길이·굵기·바람 등을 바꿔 눈이나 핏빛 소나기도 만들며, 6·10·30초 움직이는 영상으로 저장한다)의
 * 공개 설명을 기능 설명으로 삼아 새로 구현했다. 아래 식과 값 범위·기본값은 여기서 정했다.
 *   - 빗줄기는 문맥 시드로 뽑는다(다시 무작위가 새로 뽑는다). 바람 각도만큼 기운 낙하 방향 좌표계에서 그림을 덮는 띠(앞뒤·양옆에
 *     가장 긴 빗줄기만큼 여유)를 잡고, 문서 넓이 600px² 마다 양(%)만큼 빗줄기를 둔다. 자리는 문서 px 로 뽑아 context.scale 을
 *     곱하므로 미리보기와 실제 그림에 같은 자리로 그려진다.
 *   - 빗줄기마다 깊이 z(0 먼 쪽, 1 가까운 쪽)를 뽑아 원근(%)만큼 먼 빗줄기를 짧고(최대 65%) 가늘고(최대 50%) 옅게(최대 60%) 한다.
 *     길이는 빗줄기마다 ±20% 흔들고, 흔들림(°)은 빗줄기마다 기울기를 그 범위 안에서 바꾼다(움직임은 바람 방향 그대로).
 *   - 빗줄기는 끝이 둥근 선(캡슐)이고 픽셀이 덮인 몫을 계단 없이 알파로 쓴다. 꼬리에서 머리로 30% → 100% 진해진다. 겹친 곳은
 *     a + b(1 − a) 로 합쳐 한 색의 덮개를 만들고 원래 그림 위에 덮어 그린다(source-over, 투명한 곳에도 그린다).
 *   - 시간(%)은 빗줄기를 낙하 방향으로 옮긴다. 가까운 빗줄기일수록 한 바퀴 동안 띠를 더 여러 번(1~3번, 원근 0% 면 모두 1번)
 *     지나고 띠 끝을 넘으면 처음으로 돌아오므로 100% 는 0% 와 같은 그림이라, 시간을 옮겨 그린 장면을 이어 붙이면 끊김 없이
 *     되풀이된다. 영상으로 내보내는 기능은 없다.
 *   - 길이·굵기는 문서 px 라 context.scale 을 곱한다. 1px 보다 가는 선은 알파를 그만큼 줄인다.
 *
 * 작업량은 costFor 가 양·길이·굵기·원근으로 낸다(2026-12-03 실측, 문서 3절 방법, 512² 사진형 그림 × 1.15). 빗줄기가 지나는 픽셀
 * 수와 빗줄기를 뽑는 띠 넓이(그림 밖 빗줄기 포함)에 비례하는 몫을 더한 식이 잰 조합 10가지를 모두 덮는다. 기본값은 0.2, 가장
 * 무거운 값(양 100%·길이 400px·굵기 20px·원근 0%)은 5.5 다.
 */
import { createRandom } from "./studio-filter-gallery-kernel-utils";
import { paramColor, paramSlider, readColor, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const RAIN_AMOUNT = paramSlider("amount", "양", 0, 100, 35, "%");
const RAIN_LENGTH = paramSlider("length", "길이", 0, 400, 60, "px");
const RAIN_THICKNESS = paramSlider("thickness", "굵기", 1, 20, 2, "px");
const RAIN_WIND = paramSlider("wind", "바람", -60, 60, 15, "°");
const RAIN_SWAY = paramSlider("sway", "흔들림", 0, 30, 4, "°");
const RAIN_DEPTH = paramSlider("depth", "원근", 0, 100, 60, "%");
const RAIN_OPACITY = paramSlider("opacity", "불투명도", 0, 100, 70, "%");
const RAIN_COLOR = paramColor("color", "빗방울 색", "#e6eef8");
const RAIN_TIME = paramSlider("time", "시간", 0, 100, 0, "%");

const DEGREES = Math.PI / 180;
/** 양 100% 에서 빗줄기 하나가 차지하는 문서 넓이(px²). */
const AREA_PER_STREAK = 600;
/** 한 번에 그리는 빗줄기 수 상한(아주 큰 그림에서 멈추지 않게). */
const MAX_STREAKS = 500_000;
/** 다른 효과와 무작위 수열이 겹치지 않게 시드에 더하는 값. */
const RAIN_SALT = 0x7a1e;

/** 덮개 평면에 꼬리 (tx, ty) → 머리 (hx, hy) 캡슐(반지름 radius, 픽셀)을 세기 strength 로 더한다. */
function drawStreak(
  cover: Float32Array, width: number, height: number, tx: number, ty: number, hx: number, hy: number, radius: number,
  strength: number,
): void {
  const reach = radius + 0.5;
  const xLow = Math.min(tx, hx) - reach, xHigh = Math.max(tx, hx) + reach;
  if (xHigh < 0 || xLow >= width) return;
  const yStart = Math.max(0, Math.floor(Math.min(ty, hy) - reach)), yEnd = Math.min(height - 1, Math.ceil(Math.max(ty, hy) + reach));
  const ex = hx - tx, ey = hy - ty, length = Math.sqrt(ex * ex + ey * ey), reachSquared = reach * reach;
  const ux = length > 1e-6 ? ex / length : 0, uy = length > 1e-6 ? ey / length : 1;
  for (let y = yStart; y <= yEnd; y += 1) {
    const py = y + 0.5;
    // 무한 직선에서 reach 안인 띠와 선분 가로 범위가 겹치는 곳만 본다(캡슐은 그 안에 들어간다).
    let from = xLow, to = xHigh;
    if (length > 1e-6 && Math.abs(uy) > 1e-6) {
      const lineX = tx + ((py - ty) * ux) / uy, half = reach / Math.abs(uy);
      from = Math.max(from, lineX - half);
      to = Math.min(to, lineX + half);
    }
    const xStart = Math.max(0, Math.floor(from)), xEnd = Math.min(width - 1, Math.ceil(to));
    for (let x = xStart; x <= xEnd; x += 1) {
      const px = x + 0.5;
      // 꼬리 0 · 머리 1 의 선분 위 위치와 거기까지의 거리.
      const along = length > 1e-6 ? Math.min(1, Math.max(0, ((px - tx) * ux + (py - ty) * uy) / length)) : 1;
      const dx = px - (tx + ex * along), dy = py - (ty + ey * along), distanceSquared = dx * dx + dy * dy;
      if (distanceSquared >= reachSquared) continue;
      const covered = Math.min(1, reach - Math.sqrt(distanceSquared));
      const amount = covered * (0.3 + 0.7 * along) * strength, index = y * width + x;
      cover[index] = cover[index]! + amount * (1 - cover[index]!);
    }
  }
}

/** 덮개 평면을 만들고 원래 그림에 합치는 몫. */
const RAIN_BASE_UNITS = 0.11;
/** 빗줄기가 지나는 픽셀 하나당 몫. */
const RAIN_PIXEL_UNITS = 0.27;
/** 빗줄기를 뽑고 자리를 잡는 몫(띠 넓이에 비례, 그림 밖 빗줄기 포함). */
const RAIN_STREAK_UNITS = 0.042;
/** 띠 여유를 그림과 견주는 기준 폭(512² 실측 그림의 바람 15° 띠 폭 약 627px). */
const RAIN_REFERENCE_SPAN = 640;

/** 양·길이·굵기가 클수록, 원근이 작을수록 빗줄기를 그리는 일이 늘어난다(2026-12-03 실측, 문서 3절 방법). */
function rainCost(params: StudioFilterGalleryParams): number {
  const amount = readSlider(params, RAIN_AMOUNT) / 100, length = readSlider(params, RAIN_LENGTH);
  const thickness = readSlider(params, RAIN_THICKNESS), depth = readSlider(params, RAIN_DEPTH) / 100;
  // 원근이 먼 빗줄기를 줄이는 평균 몫(먼 정도의 평균은 원근 ÷ 2)을 넣은 길이·굵기로 빗줄기 하나가 지나는 픽셀 수를 센다.
  const meanLength = length * (1 - 0.325 * depth), meanThickness = thickness * (1 - 0.25 * depth);
  const pixels = (amount * (meanLength + meanThickness + 3) * (meanThickness + 3)) / AREA_PER_STREAK;
  const band = (1 + (2 * (1.2 * length + thickness)) / RAIN_REFERENCE_SPAN) ** 2;
  const units = RAIN_BASE_UNITS + RAIN_PIXEL_UNITS * pixels + RAIN_STREAK_UNITS * amount * band;
  return Math.ceil(units * 1.15 * 10 - 1e-9) / 10;
}

const rain: StudioFilterGalleryEffectDef = {
  id: "render.rain",
  category: "render",
  label: "비 내리기",
  description:
    "그림 위에 떨어지는 빗줄기를 그려요. 양·길이·굵기·바람으로 비를 맞추고, 빗방울 색을 희게 하고 길이를 줄이면 눈처럼 돼요. 시간을 옮기면 빗줄기가 떨어지고 100% 에서 처음과 같아져요.",
  references: ["ibisPaint X · 비(Filter (Movie): Rain — 속도·양·길이·굵기·바람·빗방울 색)"],
  params: [
    RAIN_AMOUNT, RAIN_LENGTH, RAIN_THICKNESS, RAIN_WIND, RAIN_SWAY, RAIN_DEPTH, RAIN_OPACITY, RAIN_COLOR, RAIN_TIME,
  ],
  cost: 0.2,
  costFor: rainCost,
  apply(image, params, context) {
    const { width, height, data } = image;
    const amount = readSlider(params, RAIN_AMOUNT) / 100, opacity = readSlider(params, RAIN_OPACITY) / 100;
    if (width * height === 0 || amount <= 0 || opacity <= 0) return;
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const length = readSlider(params, RAIN_LENGTH), thickness = readSlider(params, RAIN_THICKNESS);
    const wind = readSlider(params, RAIN_WIND) * DEGREES, sway = readSlider(params, RAIN_SWAY) * DEGREES;
    const depth = readSlider(params, RAIN_DEPTH) / 100, time = readSlider(params, RAIN_TIME) / 100;
    const [red, green, blue] = readColor(params, RAIN_COLOR);

    // 낙하 방향 d = (sin θ, cos θ), 옆 방향 p = (cos θ, −sin θ). 그림 가운데를 원점으로 문서 px 띠를 잡는다.
    const docWidth = width / scale, docHeight = height / scale;
    const sin = Math.sin(wind), cos = Math.cos(wind);
    const margin = 1.2 * length + thickness;
    const spanAcross = docWidth * Math.abs(cos) + docHeight * Math.abs(sin) + 2 * margin;
    const spanAlong = docWidth * Math.abs(sin) + docHeight * Math.abs(cos) + 2 * margin;
    const count = Math.min(MAX_STREAKS, Math.round((amount * spanAcross * spanAlong) / AREA_PER_STREAK));
    const centerX = docWidth / 2, centerY = docHeight / 2;

    const cover = new Float32Array(width * height);
    const random = createRandom(context.seed + RAIN_SALT);
    for (let streak = 0; streak < count; streak += 1) {
      const across = (random() - 0.5) * spanAcross, phase = random(), near = random();
      const tilt = wind + (random() * 2 - 1) * sway, stretch = 0.8 + 0.4 * random();
      const far = depth * (1 - near), laps = 1 + Math.round(2 * depth * near);
      const along = (((phase + laps * time) % 1) - 0.5) * spanAlong;
      const headX = centerX + across * cos + along * sin, headY = centerY - across * sin + along * cos;
      const streakLength = length * stretch * (1 - 0.65 * far), streakThickness = thickness * (1 - 0.5 * far) * scale;
      const tailX = headX - streakLength * Math.sin(tilt), tailY = headY - streakLength * Math.cos(tilt);
      drawStreak(
        cover, width, height, tailX * scale, tailY * scale, headX * scale, headY * scale, Math.max(0.5, streakThickness / 2),
        opacity * (1 - 0.6 * far) * Math.min(1, streakThickness),
      );
    }

    for (let index = 0, offset = 0; index < cover.length; index += 1, offset += 4) {
      const alpha = cover[index]!;
      const below = data[offset + 3]! / 255, total = alpha + below * (1 - alpha);
      // 덮인 몫이 아주 작아 투명 픽셀의 알파가 0 으로 남으면 숨은 RGB 도 그대로 둔다.
      if (alpha <= 0 || total * 255 < 0.5) continue;
      const mix = alpha / total;
      data[offset] = red + (data[offset]! - red) * (1 - mix);
      data[offset + 1] = green + (data[offset + 1]! - green) * (1 - mix);
      data[offset + 2] = blue + (data[offset + 2]! - blue) * (1 - mix);
      data[offset + 3] = total * 255;
    }
  },
};

/** 비 내리기(분류 render). 등록부가 수미나가시(먹 흘리기) 바로 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_RAIN_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [rain];
