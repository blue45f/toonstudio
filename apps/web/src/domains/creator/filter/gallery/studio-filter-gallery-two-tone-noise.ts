/**
 * 필터 갤러리 · 렌더 · 두 색 노이즈(`render.two-tone-noise`).
 *
 * MediBang Paint 사용 설명서 [Custom Noise](https://medibangpaint.com/en/medibang-pro/manual/effects/custom_noise/)의 설정 설명만
 * 보고 새로 구현했다(색 1·2, 불투명도, X·Y, 각도, 옥타브, 지속성, 컷오프, 감마, 오프셋, 합성 방식). 범위·기본값·식은 여기서 정했다.
 *   - 노이즈: 절차적 노이즈 효과(`noise.procedural`)와 같은 기울기 노이즈(Perlin 2002)의 fBm. 옥타브마다 주파수 2배·진폭 × 지속성이고
 *     √Σa² 로 나눠 옥타브·지속성을 바꿔도 대비가 비슷하다. 옥타브마다 격자를 시드 해시로 어긋나게 둔다.
 *   - 값 t(0~1) = 0.5 + 0.72 × fBm + 오프셋/2 를 자른 뒤, 컷오프 c 로 (t − c)/(1 − c)(c 아래는 색 2 — 설명서의 "보조 색이 더 많이"),
 *     감마 γ 로 t^(1/γ)(γ > 1 이면 색 1 이 더 많이 — "주 색을 더 진하게")를 거쳐 포스터화 단계로 끊는다. 색은 색 2 에서 색 1 로 섞는다.
 *     설명서의 오프셋("주 색의 채도")은 뜻이 모호해 값 전체를 미는 치우침으로 정했다.
 *   - 설명서의 X·Y("가로·세로 기울기")는 노이즈를 가로·세로로 늘이는 비율로, 각도는 그 늘이는 방향을 화면 반시계 방향으로 돌리는
 *     각(0° 가로, 90° 세로)으로 정했다(나뭇결·빗줄기처럼 길쭉한 무늬).
 *   - 그린 색은 합성 방식으로 원본 위에 얹고 불투명도만큼 섞는다. 알파는 그대로 두고 알파가 0 인 픽셀은 건드리지 않는다(갤러리 렌더
 *     효과 공통). 설명서의 프리셋 12종·설정 저장·클립보드 공유는 없다(갤러리에 효과별 프리셋·공유가 아직 없다).
 * 좌표는 각 그림의 왼쪽 위를 원점으로 한 픽셀 중심이고, 크기는 문서 px 라 context.scale 을 곱한다. 무늬는 시드로 바뀐다.
 */
import { clamp01, hash2 } from "./studio-filter-gallery-kernel-utils";
import { paramColor, paramSlider, readColor, readSlider } from "./studio-filter-gallery-param-specs";
import { gradientNoise } from "./studio-filter-gallery-procedural-noise";
import { BLEND, blendPixel } from "./studio-filter-gallery-render";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const COLOR1 = paramColor("color1", "색 1", "#24395c");
const COLOR2 = paramColor("color2", "색 2", "#efe8da");
const SCALE = paramSlider("scale", "크기", 2, 400, 64, "px");
const OCTAVES = paramSlider("octaves", "옥타브", 1, 8, 4);
const PERSISTENCE = paramSlider("persistence", "지속성", 10, 90, 50, "%");
const CUTOFF = paramSlider("cutoff", "컷오프", 0, 95, 0, "%");
const GAMMA = paramSlider("gamma", "감마", 20, 500, 100, "%");
const OFFSET = paramSlider("offset", "오프셋", -100, 100, 0, "%");
const STRETCH_X = paramSlider("stretchX", "가로 늘이기", 25, 800, 100, "%");
const STRETCH_Y = paramSlider("stretchY", "세로 늘이기", 25, 800, 100, "%");
const ANGLE = paramSlider("angle", "각도", 0, 359, 0, "°");
/** 포스터화 단계(1 이면 끔). */
const LEVELS = paramSlider("levels", "포스터화", 1, 16, 1, "단계");
const AMOUNT = paramSlider("amount", "불투명도", 0, 100, 100, "%");

/** 효과 시드 상수(다른 효과와 무늬가 겹치지 않게 섞는다). */
const SEED_SALT = 0x74776f6e;
/** fBm 원값(표준편차 약 0.3)을 0~1 로 펴는 기울기(절차적 노이즈 구름과 같다: 1·99 백분위가 대략 0·1). */
const CONTRAST = 0.72;

/**
 * 작업량: 2026-11-30 실측(512² 사진형 그림, 보정 효과 14종과 번갈아 잼) — 픽셀 고정 약 0.85 단위 + 옥타브(기울기 노이즈 한 번)마다
 * 약 0.56, 감마가 100% 가 아니면 거듭제곱 약 1.05 를 더하고 × 1.15. 측정(옥타브 1·4·8, 감마 300%)은 모두 이 값의 0.8~0.9 배다.
 */
const twoToneNoiseCost = (params: StudioFilterGalleryParams): number => {
  const units = 0.85 + 0.56 * Math.round(readSlider(params, OCTAVES)) + (readSlider(params, GAMMA) === 100 ? 0 : 1.05);
  return Math.ceil(units * 1.15 * 10 - 1e-9) / 10;
};

const twoToneNoise: StudioFilterGalleryEffectDef = {
  id: "render.two-tone-noise",
  category: "render",
  label: "두 색 노이즈",
  description: "층층이 쌓은 기울기 노이즈로 두 색 사이를 칠합니다. 지속성은 잔무늬의 세기, 컷오프는 색 2, 감마는 색 1 의 몫을 늘리고, 가로·세로 늘이기와 각도로 나뭇결·빗줄기처럼 길게 늘입니다.",
  references: [
    "MediBang Paint · 커스텀 노이즈(Custom Noise: 색 1·2, 불투명도, X·Y, 각도, 옥타브, 지속성, 컷오프, 감마, 오프셋, 합성 방식)",
    "https://medibangpaint.com/en/medibang-pro/manual/effects/custom_noise/",
  ],
  params: [COLOR1, COLOR2, SCALE, OCTAVES, PERSISTENCE, CUTOFF, GAMMA, OFFSET, STRETCH_X, STRETCH_Y, ANGLE, LEVELS, BLEND.spec, AMOUNT],
  cost: twoToneNoiseCost({}),
  costFor: twoToneNoiseCost,
  apply(image, params, context) {
    const { width, height, data } = image;
    if (width <= 0 || height <= 0) return;
    const amount = readSlider(params, AMOUNT) / 100;
    if (amount <= 0) return;
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const size = readSlider(params, SCALE) * scale;
    const angle = (readSlider(params, ANGLE) * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const spanU = size * (readSlider(params, STRETCH_X) / 100), spanV = size * (readSlider(params, STRETCH_Y) / 100);
    const cutoff = readSlider(params, CUTOFF) / 100, gamma = readSlider(params, GAMMA) / 100;
    const bias = readSlider(params, OFFSET) / 200, levels = Math.round(readSlider(params, LEVELS));
    const primary = readColor(params, COLOR1), secondary = readColor(params, COLOR2);
    const mode = BLEND.read(params);
    // 옥타브 묶음: 주파수 2^i, 진폭 지속성^i, 격자 어긋남(17~130 칸)과 해시 시드.
    const octaves = Math.round(readSlider(params, OCTAVES)), persistence = readSlider(params, PERSISTENCE) / 100;
    const seed = ((context.seed | 0) ^ SEED_SALT) | 0;
    const frequency = new Float64Array(octaves), weight = new Float64Array(octaves);
    const shiftU = new Float64Array(octaves), shiftV = new Float64Array(octaves), seeds = new Int32Array(octaves);
    let power = 0;
    for (let octave = 0, f = 1, a = 1; octave < octaves; octave += 1, f *= 2, a *= persistence) {
      frequency[octave] = f;
      weight[octave] = a;
      shiftU[octave] = 17 + hash2(octave, 1, seed) * 113;
      shiftV[octave] = 17 + hash2(octave, 2, seed) * 113;
      seeds[octave] = Math.imul(seed + octave * 0x632be5ab, 0x9e3779b1);
      power += a * a;
    }
    const norm = CONTRAST / Math.sqrt(power);
    for (let octave = 0; octave < octaves; octave += 1) weight[octave] = weight[octave]! * norm;
    for (let y = 0, offset = 0; y < height; y += 1) {
      const py = y + 0.5;
      for (let x = 0; x < width; x += 1, offset += 4) {
        if (data[offset + 3] === 0) continue;
        const px = x + 0.5;
        // 늘이는 방향을 화면 반시계 방향으로 각도만큼 돌린 좌표(y 가 아래로 자라므로 u 축은 (cos, −sin))에서 가로·세로를 따로 늘인다.
        const u = (px * cos - py * sin) / spanU, v = (px * sin + py * cos) / spanV;
        let t = 0.5 + bias;
        for (let octave = 0; octave < octaves; octave += 1) {
          const f = frequency[octave]!;
          t += weight[octave]! * gradientNoise(u * f + shiftU[octave]!, v * f + shiftV[octave]!, seeds[octave]!);
        }
        t = clamp01(t);
        if (cutoff > 0) t = t <= cutoff ? 0 : (t - cutoff) / (1 - cutoff);
        if (gamma !== 1 && t > 0) t = t ** (1 / gamma);
        if (levels >= 2) t = Math.round(t * (levels - 1)) / (levels - 1);
        const r0 = data[offset]!, g0 = data[offset + 1]!, b0 = data[offset + 2]!;
        blendPixel(
          data, offset, mode,
          secondary[0] + (primary[0] - secondary[0]) * t,
          secondary[1] + (primary[1] - secondary[1]) * t,
          secondary[2] + (primary[2] - secondary[2]) * t,
        );
        if (amount < 1) {
          data[offset] = r0 + (data[offset]! - r0) * amount;
          data[offset + 1] = g0 + (data[offset + 1]! - g0) * amount;
          data[offset + 2] = b0 + (data[offset + 2]! - b0) * amount;
        }
      }
    }
  },
};

/** 두 색 노이즈 효과(분류 render). 등록부가 렌더 분류 끝(전통 문양 뒤)에 둔다. */
export const STUDIO_FILTER_GALLERY_TWO_TONE_NOISE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [twoToneNoise];
