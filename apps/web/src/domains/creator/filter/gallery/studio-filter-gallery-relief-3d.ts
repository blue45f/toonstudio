/**
 * 필터 갤러리 · 입체 부조(`stylize.relief-3d`) — 그림의 모양(알파)을 두께 있는 입체로 올리고 금속·플라스틱 같은 재질로 비춘다.
 *
 * ibisPaint X 강좌 "Filter (Style): Relief HQ"(https://ibispaint.com/lecture/index.jsp?no=213 — 레이어를 화면에서 튀어나온 입체로
 * 만들고, 모양은 평평함·높이·매끄러움, 재질은 금속성·거칠기·반사율, 빛은 하이라이트 크기·하이라이트 색·주변광 세기·환경 색·사실적
 * 톤으로 정하며, 빛이 오는 방향은 캔버스 위 원 안을 끌어 정한다)의 공개 설명을 기능 설명으로 삼아 새로 구현했다. 아래 식과 값
 * 범위·기본값은 여기서 정했다.
 *   - 모양: 알파 ≥ 0.5 를 안으로 보고 정확한 유클리드 거리 변환으로 가장자리까지의 거리 d 를 잰다. 가장 깊은 거리 D 에 대해 테두리
 *     폭 w = D·(1 − 0.95·평평함), 높이 z = 높이·D·√(1 − (1 − t)²), t = min(1, d ÷ w) 라 평평함 0 은 두꺼운 곳일수록 높은 둥근 돔,
 *     평평함이 크면 테두리만 둥글고 윗면이 평평한 판이다. 정수 거리 계단은 반지름 1 상자 흐림 두 번으로 고르고, 매끄러움(px)만큼
 *     가우시안으로 더 흐려 모서리를 둥글린다. 그림 가장자리는 모양 밖으로 치지 않아 잘린 모양도 안쪽이 이어지고, 투명한 곳이 없는
 *     그림은 평평한 판이다.
 *   - 재질: 높이의 중앙 차분 기울기로 법선 n 을 얻고 화면을 정면에서 본다(v = (0, 0, 1)). 그린 색(선형 sRGB)을 바탕색으로, GGX 미세면
 *     분포·스미스(슐릭 근사) 가림·슐릭 프레넬의 정반사(F0 은 0.04 와 바탕색을 금속성으로 섞음)와 (1 − 금속성)·(1 − F) 램버트
 *     난반사를 더한다. 거칠기 r 은 α = r² 이다. 하이라이트 크기는 빛을 각반지름 θs(100% 에서 20°)의 원판으로 보고, 반사 꼭대기에서
 *     θs 안쪽을 모두 꼭대기 밝기로 둔다. 하이라이트 색은 빛의 색이라 난반사에도 곱한다.
 *   - 주변: 주변광 세기 × 환경 색을 난반사에 고르게 더하고, 반사 방향의 하늘(위로 갈수록 밝은 환경 색, 거칠수록 평균에 가까움)을
 *     거칠기를 반영한 프레넬 × 반사율(50% 에서 1배)로 비춘다. 사실적 톤을 켜면 선형 값 0.6 위를 1 에 다가가는 어깨 곡선으로 눌러
 *     센 빛이 흰색으로 날아가지 않고, 끄면 1 에서 자른다.
 *   - 빛: 빛 가로·세로 위치(%, 미리보기에서 눌러 옮김)를 그림 가운데를 중심으로 한 원 안의 점으로 보고 그 점을 빛 방향의 화면
 *     투영으로 삼는다(가운데면 정면, 원 둘레면 수평으로 스치는 빛, 원 밖은 둘레로 자름).
 *   - 알파는 그대로 두고 알파가 있는 픽셀의 색만 바꾼다. 무작위성은 없고, 매끄러움은 문서 px 라 context.scale 을 곱한다. 여러
 *     레이어를 한 입체로 합치는 참조와 레이트레이싱(주변이 비치는 반사 계산)은 없다.
 *
 * cost 는 2026-12-03 실측이다(문서 3절 방법, 512² 사진형 그림 × 1.15). 기본값과 무거운 값(매끄러움 0·40px, 하이라이트 크기 100%,
 * 높이 200%·평평함 0, 금속성·거칠기 100%, 불투명 그림) 중 가장 큰 값(매끄러움 40px)을 쓴다. 투명한 곳이 없는 그림은 거리 변환과
 * 흐림을 건너뛰어 그보다 가볍다.
 */
import { boxBlurPlane, gaussianPlane } from "./studio-filter-gallery-kernel-utils";
import { euclideanDistance } from "./studio-filter-gallery-map-edge";
import { paramColor, paramSlider, paramToggle, readColor, readSlider, readToggle } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const RELIEF_FLATNESS = paramSlider("flatness", "평평함", 0, 100, 40, "%");
const RELIEF_HEIGHT = paramSlider("height", "높이", 0, 200, 40, "%");
const RELIEF_SMOOTHNESS = paramSlider("smoothness", "매끄러움", 0, 40, 3, "px");
const RELIEF_METALLIC = paramSlider("metallic", "금속성", 0, 100, 0, "%");
const RELIEF_ROUGHNESS = paramSlider("roughness", "거칠기", 0, 100, 45, "%");
const RELIEF_REFLECTANCE = paramSlider("reflectance", "반사율", 0, 100, 50, "%");
const RELIEF_HIGHLIGHT_SIZE = paramSlider("highlightSize", "하이라이트 크기", 0, 100, 20, "%");
const RELIEF_HIGHLIGHT_COLOR = paramColor("highlightColor", "하이라이트 색", "#ffffff");
const RELIEF_AMBIENT = paramSlider("ambient", "주변광 세기", 0, 100, 35, "%");
const RELIEF_ENVIRONMENT_COLOR = paramColor("environmentColor", "환경 색", "#ffffff");
const RELIEF_REALISTIC_TONE = paramToggle("realisticTone", "사실적 톤", true);
const RELIEF_LIGHT_X = paramSlider("positionX", "빛 가로 위치", 0, 100, 25, "%");
const RELIEF_LIGHT_Y = paramSlider("positionY", "빛 세로 위치", 0, 100, 25, "%");

/** 하이라이트 크기 100% 일 때 빛 원판의 각반지름. */
const MAX_LIGHT_RADIUS = (20 * Math.PI) / 180;
/** 금속이 아닌 재질의 정면 반사율. */
const DIELECTRIC_F0 = 0.04;
/** 사실적 톤 어깨 곡선이 시작하는 선형 값. */
const TONE_KNEE = 0.6;

/** sRGB 8비트 → 선형. */
const DECODE = new Float32Array(256);
for (let code = 0; code < 256; code += 1) {
  const value = code / 255;
  DECODE[code] = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** 선형 [0, 1] → sRGB 8비트 표(ENCODE_STEPS 칸). */
const ENCODE_STEPS = 16384;
const ENCODE = new Uint8Array(ENCODE_STEPS + 1);
for (let step = 0; step <= ENCODE_STEPS; step += 1) {
  const value = step / ENCODE_STEPS;
  ENCODE[step] = Math.round(255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055));
}

function encode(linear: number, realistic: boolean): number {
  let value = linear;
  if (realistic && value > TONE_KNEE) value = TONE_KNEE + (1 - TONE_KNEE) * (1 - Math.exp(-(value - TONE_KNEE) / (1 - TONE_KNEE)));
  return ENCODE[Math.round(Math.min(1, Math.max(0, value)) * ENCODE_STEPS)]!;
}

/** 알파 모양의 높이(px). 안이 없으면 모두 0, 투명한 곳이 없으면 평평한 판(모두 0)이다. */
function reliefHeights(
  data: Uint8ClampedArray, width: number, height: number, flatness: number, lift: number, smoothness: number,
): Float32Array {
  const count = width * height;
  const heights = new Float32Array(count);
  if (lift <= 0) return heights;
  const inside = new Uint8Array(count);
  let insideCount = 0;
  for (let index = 0; index < count; index += 1) {
    if (data[index * 4 + 3]! >= 128) {
      inside[index] = 1;
      insideCount += 1;
    }
  }
  if (insideCount === 0 || insideCount === count) return heights;
  const distance = euclideanDistance(inside, width, height);
  let deepest = 0;
  for (let index = 0; index < count; index += 1) if (inside[index] === 1) deepest = Math.max(deepest, distance[index]! - 0.5);
  const depth = Math.max(0.5, deepest);
  const rim = Math.max(0.5, depth * (1 - 0.95 * flatness));
  const top = lift * depth;
  for (let index = 0; index < count; index += 1) {
    if (inside[index] !== 1) continue;
    const t = Math.min(1, Math.max(0, distance[index]! - 0.5) / rim);
    heights[index] = top * Math.sqrt(1 - (1 - t) * (1 - t));
  }
  // 정수 거리 계단이 법선에 톱니 무늬를 남기지 않도록 반지름 1 상자 흐림을 두 번 건 뒤 매끄러움만큼 더 흐린다.
  for (let pass = 0; pass < 2; pass += 1) boxBlurPlane(heights, width, height, 1);
  gaussianPlane(heights, width, height, smoothness);
  return heights;
}

const relief: StudioFilterGalleryEffectDef = {
  id: "stylize.relief-3d",
  category: "stylize",
  label: "입체 부조",
  description:
    "그림 모양을 두께 있는 입체로 올리고 금속·플라스틱 같은 재질로 비춰요. 평평함·높이·매끄러움으로 모양을, 금속성·거칠기·반사율로 재질을 정하고, 미리보기를 눌러 빛이 오는 쪽을 옮겨요.",
  references: [
    "ibisPaint X · Relief HQ(평평함·높이·매끄러움, 금속성·거칠기·반사율, 하이라이트 크기·색, 주변광 세기·환경 색, 사실적 톤)",
  ],
  params: [
    RELIEF_FLATNESS, RELIEF_HEIGHT, RELIEF_SMOOTHNESS, RELIEF_METALLIC, RELIEF_ROUGHNESS, RELIEF_REFLECTANCE,
    RELIEF_HIGHLIGHT_SIZE, RELIEF_HIGHLIGHT_COLOR, RELIEF_AMBIENT, RELIEF_ENVIRONMENT_COLOR, RELIEF_REALISTIC_TONE,
    RELIEF_LIGHT_X, RELIEF_LIGHT_Y,
  ],
  cost: 6.2,
  apply(image, params, context) {
    const { width, height, data } = image;
    if (width * height === 0) return;
    const documentScale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const heights = reliefHeights(
      data, width, height, readSlider(params, RELIEF_FLATNESS) / 100, readSlider(params, RELIEF_HEIGHT) / 100,
      readSlider(params, RELIEF_SMOOTHNESS) * documentScale,
    );

    // 빛 방향 l: 원 안의 점이 화면 투영, 남는 몫이 화면 앞쪽(z).
    let lx = (readSlider(params, RELIEF_LIGHT_X) - 50) / 50, ly = (readSlider(params, RELIEF_LIGHT_Y) - 50) / 50;
    const planar = Math.hypot(lx, ly);
    if (planar > 1) {
      lx /= planar;
      ly /= planar;
    }
    const lz = Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly));
    // 반사 꼭대기 방향 h = (l + v) / |l + v|, v = (0, 0, 1). v·h 는 픽셀마다 같다.
    const halfLength = Math.hypot(lx, ly, lz + 1);
    const hx = lx / halfLength, hy = ly / halfLength, hz = (lz + 1) / halfLength;
    const directFresnel = (1 - hz) ** 5;

    const metallic = readSlider(params, RELIEF_METALLIC) / 100;
    const roughness = readSlider(params, RELIEF_ROUGHNESS) / 100;
    const alpha = Math.max(0.002, roughness * roughness), alpha2 = alpha * alpha;
    const shadowK = ((roughness + 1) * (roughness + 1)) / 8;
    const lightRadius = (readSlider(params, RELIEF_HIGHLIGHT_SIZE) / 100) * MAX_LIGHT_RADIUS;
    const diskCos = Math.cos(lightRadius), diskSin = Math.sin(lightRadius);
    const reflect = 2 * (readSlider(params, RELIEF_REFLECTANCE) / 100);
    const ambient = readSlider(params, RELIEF_AMBIENT) / 100;
    const realistic = readToggle(params, RELIEF_REALISTIC_TONE);
    const lightColor = readColor(params, RELIEF_HIGHLIGHT_COLOR).map((code) => DECODE[code]!);
    const environment = readColor(params, RELIEF_ENVIRONMENT_COLOR).map((code) => DECODE[code]! * ambient);
    const base = [0, 0, 0];

    for (let y = 0, index = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1, index += 1) {
        const offset = index * 4;
        if (data[offset + 3] === 0) continue;
        const left = x > 0 ? heights[index - 1]! : heights[index]!, right = x + 1 < width ? heights[index + 1]! : heights[index]!;
        const up = y > 0 ? heights[index - width]! : heights[index]!, down = y + 1 < height ? heights[index + width]! : heights[index]!;
        const nx0 = -(right - left) / 2, ny0 = -(down - up) / 2, length = Math.hypot(nx0, ny0, 1);
        const nx = nx0 / length, ny = ny0 / length, nz = 1 / length;
        const nl = nx * lx + ny * ly + nz * lz;

        // 정반사 분포 D·가림 G(빛이 닿는 면만). 빛 원판 안쪽은 꼭대기 밝기다.
        let specular = 0;
        if (nl > 0) {
          // 꼭대기와 이루는 각 θ 를 θs 만큼 줄인 cos(max(0, θ − θs)).
          let nh = Math.min(1, nx * hx + ny * hy + nz * hz);
          if (lightRadius > 0) nh = nh >= diskCos ? 1 : nh * diskCos + Math.sqrt(Math.max(0, 1 - nh * nh)) * diskSin;
          const spread = nh * nh * (alpha2 - 1) + 1;
          const distribution = alpha2 / (Math.PI * spread * spread);
          const visibility = 1 / ((nl * (1 - shadowK) + shadowK) * (nz * (1 - shadowK) + shadowK));
          // π·D·G·F / (4·n·l·n·v) × n·l, G = n·l·n·v·visibility 라 n·l 이 남는다.
          specular = (Math.PI * distribution * visibility * nl) / 4;
        }
        // 반사 방향 r = 2(n·v)n − v 의 하늘 밝기(위가 밝음, 거칠수록 평균 0.625).
        const sky = 0.5 - nz * ny;
        const skyLevel = 0.25 + 0.75 * sky + (0.625 - 0.25 - 0.75 * sky) * roughness;
        const facing = 1 - nz, facing2 = facing * facing, ambientFresnel = facing2 * facing2 * facing;
        base[0] = DECODE[data[offset]!]!;
        base[1] = DECODE[data[offset + 1]!]!;
        base[2] = DECODE[data[offset + 2]!]!;
        for (let channel = 0; channel < 3; channel += 1) {
          const color = base[channel]!;
          const f0 = DIELECTRIC_F0 + (color - DIELECTRIC_F0) * metallic;
          const fresnel = f0 + (1 - f0) * directFresnel;
          const direct = nl > 0 ? ((1 - fresnel) * (1 - metallic) * color * nl + fresnel * specular) * lightColor[channel]! : 0;
          const rimFresnel = f0 + (Math.max(1 - roughness, f0) - f0) * ambientFresnel;
          const surround = environment[channel]! * ((1 - metallic) * color + reflect * skyLevel * rimFresnel);
          data[offset + channel] = encode(direct + surround, realistic);
        }
      }
    }
  },
};

/** 입체 부조(분류 stylize). 등록부가 물방울(둥글게) 바로 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_RELIEF_3D_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [relief];
