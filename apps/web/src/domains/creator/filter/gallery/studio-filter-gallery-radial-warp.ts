/**
 * 필터 갤러리 · CSP 왜곡 네 가지 — 핀치(`distort.pinch`), 소용돌이(`distort.twirl`), 파문(`distort.ripple`), 어안 렌즈(`distort.fisheye`).
 *
 * CSP 사용 설명서 Filters › Distort(https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)의 공개 설명을 기능 설명으로
 * 삼아 새로 구현했다. 네 효과 모두 곡면과 같은 범위(그림 전체, 또는 반지름·모양으로 지정)·중심을 받고(studio-filter-gallery-warp-area.ts)
 * 범위 타원 안의 정규화 거리 r(가운데 0, 경계 1)로 원본 위치를 정한다. 식과 비율은 여기서 정했다.
 *   - 핀치: 세기 양수는 가운데로 오므리고 음수는 가운데에서 멀어지게 부풀린다(설명서). 원본 거리 배율은 1 + s·A·(1 − r)² 이다. A 는
 *     양수 2.5, 음수 0.9 라 어느 세기에서나 거리 순서가 뒤집히지 않는다.
 *   - 소용돌이: 비틀기(Twist)는 회전 각도이고 양수는 화면에서 시계 반대 방향이다. 회전각은 θ·(1 − r)² 이다. 설명서의 Tension 은 "당기는
 *     세기"라고만 해 가운데로 당기는 세기 t 로 보고, 원본 거리 배율 1 + 2.5·t·(1 − r)² 로 안쪽이 빨려 들어가게 한다.
 *   - 파문: 변형 중심을 축으로 돌되(설명서) 가운데에서 퍼지는 고리마다 번갈아 비튼다(회전 각도 θ, 물결 수 n). 회전각은
 *     θ·sin(2π·n·r)·(1 − r) 이다.
 *   - 어안 렌즈: 왜곡 d 가 클수록 렌즈 가운데가 앞으로 나와 보이고 렌즈 밖은 투명하다(설명서). 원본 거리는 tan(r·φ) ÷ tan φ
 *     (φ = 1.45·d 라디안)이다.
 * 핀치·소용돌이·파문은 범위 밖 픽셀을 그대로 두며, 경계(r = 1)에서 사상이 항등이라 이음매가 없다. 원본 위치가 그림 밖이면(범위 타원이
 * 그림을 넘을 때) 투명하다. 표본은 알파 곱 쌍선형이라 투명 픽셀의 숨은 RGB 가 섞이지 않는다. 무작위성이 없고 매개변수가 그림 크기에
 * 대한 비율이라 context.scale 은 쓰지 않는다.
 *
 * cost 는 2026-12-03 실측이다(문서 3절 방법, 512² 사진형 그림 × 1.15). 기본값, 범위 반지름 100%, 거기에 세기·회전 끝값을 더한 조합 중
 * 가장 큰 값을 쓴다(투명한 곳을 샘플하면 빨라져 조합마다 조금씩 다르다).
 */
import { WARP_AREA_PARAMS, readWarpAreaEllipse } from "./studio-filter-gallery-warp-area";
import { sampleBilinearPremultiplied } from "./studio-filter-gallery-kernel-utils";
import { paramSlider, readSlider } from "./studio-filter-gallery-param-specs";

import type { WarpAreaEllipse } from "./studio-filter-gallery-warp-area";
import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const DEGREES = Math.PI / 180;
/** 핀치(양수)·소용돌이 당기기가 가운데에서 원본 거리를 늘리는 최대 배율 − 1. 경계까지 거리 순서가 유지되는 한계(3) 안이다. */
const PULL_IN = 2.5;
/** 핀치 음수(부풀리기)가 가운데에서 원본 거리를 줄이는 최대 비율. 1 미만이라 가운데가 한 점으로 모이지 않는다. */
const PUSH_OUT = 0.9;
/** 어안 렌즈 왜곡 100% 에서 범위 경계의 시야 반각(라디안, 약 83°). */
const FISHEYE_MAX_ANGLE = 1.45;

/** 원본 정규화 좌표를 받는 자리. */
interface Point {
  x: number;
  y: number;
}

/**
 * 범위 타원 안 픽셀을 다시 샘플한다. warp 는 정규화 좌표(nx, ny)와 거리 r(0 ≤ r < 1)을 받아 원본 정규화 좌표를 out 에 쓴다.
 * 범위 밖 픽셀은 clearOutside 면 투명하게, 아니면 그대로 둔다.
 */
function warpArea(
  image: StudioFilterGalleryImage,
  area: WarpAreaEllipse,
  clearOutside: boolean,
  warp: (nx: number, ny: number, r: number, out: Point) => void,
): void {
  const { width, height, data } = image;
  const { centerX, centerY, radiusX, radiusY } = area;
  const source = data.slice();
  const sample = new Float32Array(4);
  const point: Point = { x: 0, y: 0 };
  for (let y = 0; y < height; y += 1) {
    const ny = (y + 0.5 - centerY) / radiusY;
    if (Math.abs(ny) >= 1) {
      if (clearOutside) data.fill(0, y * width * 4, (y + 1) * width * 4);
      continue;
    }
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5 - centerX) / radiusX;
      const r = Math.sqrt(nx * nx + ny * ny);
      const offset = (y * width + x) * 4;
      if (r >= 1) {
        if (clearOutside) data.fill(0, offset, offset + 4);
        continue;
      }
      warp(nx, ny, r, point);
      const sx = centerX + point.x * radiusX, sy = centerY + point.y * radiusY;
      if (sx < 0 || sx > width || sy < 0 || sy > height) {
        data.fill(0, offset, offset + 4);
        continue;
      }
      sampleBilinearPremultiplied(source, width, height, sx - 0.5, sy - 0.5, sample);
      data[offset] = sample[0]!; data[offset + 1] = sample[1]!; data[offset + 2] = sample[2]!; data[offset + 3] = sample[3]!;
    }
  }
}

/** 화면에서 시계 반대 방향으로 angle 만큼 돌아 보이도록 원본 자리(표준 회전 행렬 × 배율)를 out 에 쓴다. */
function rotateScaled(nx: number, ny: number, angle: number, scale: number, out: Point): void {
  const cos = Math.cos(angle) * scale, sin = Math.sin(angle) * scale;
  out.x = nx * cos - ny * sin;
  out.y = nx * sin + ny * cos;
}

// ── 핀치 ──────────────────────────────────────────────────────────────

const PINCH_STRENGTH = paramSlider("strength", "세기", -100, 100, 50, "%");

const pinch: StudioFilterGalleryEffectDef = {
  id: "distort.pinch",
  category: "distort",
  label: "핀치",
  description: "가운데를 향해 그림을 오므리거나 부풀려요. 세기가 양수면 안으로 오므라들고, 음수면 밖으로 부풀어요. 범위를 반지름·모양으로 좁힐 수 있어요.",
  references: ["CLIP STUDIO PAINT · 핀치(Pinch: 세기·범위·반지름·모양)"],
  params: [PINCH_STRENGTH, ...WARP_AREA_PARAMS],
  cost: 2,
  apply(image, params) {
    const { width, height } = image;
    const strength = readSlider(params, PINCH_STRENGTH) / 100;
    if (strength === 0 || width < 2 || height < 2) return;
    const gain = strength * (strength > 0 ? PULL_IN : PUSH_OUT);
    warpArea(image, readWarpAreaEllipse(params, width, height), false, (nx, ny, r, out) => {
      const scale = 1 + gain * (1 - r) * (1 - r);
      out.x = nx * scale;
      out.y = ny * scale;
    });
  },
};

// ── 소용돌이 ───────────────────────────────────────────────────────────

const TWIRL_TWIST = paramSlider("twist", "비틀기", -720, 720, 180, "°");
const TWIRL_TENSION = paramSlider("tension", "가운데로 당기기", 0, 100, 0, "%");

const twirl: StudioFilterGalleryEffectDef = {
  id: "distort.twirl",
  category: "distort",
  label: "소용돌이",
  description: "가운데를 축으로 그림을 비틀어 소용돌이를 만들어요. 비틀기가 양수면 시계 반대 방향으로 돌고, 가운데로 당기기를 올리면 안쪽으로 빨려 들어가요.",
  references: ["CLIP STUDIO PAINT · 소용돌이(Twirl: 비틀기·당기기·범위·반지름·모양)"],
  params: [TWIRL_TWIST, TWIRL_TENSION, ...WARP_AREA_PARAMS],
  cost: 2.5,
  apply(image, params) {
    const { width, height } = image;
    const twist = readSlider(params, TWIRL_TWIST) * DEGREES;
    const pull = (readSlider(params, TWIRL_TENSION) / 100) * PULL_IN;
    if ((twist === 0 && pull === 0) || width < 2 || height < 2) return;
    warpArea(image, readWarpAreaEllipse(params, width, height), false, (nx, ny, r, out) => {
      const fall = (1 - r) * (1 - r);
      rotateScaled(nx, ny, twist * fall, 1 + pull * fall, out);
    });
  },
};

// ── 파문 ──────────────────────────────────────────────────────────────

const RIPPLE_ROTATION = paramSlider("rotation", "회전", -90, 90, 15, "°");
const RIPPLE_WAVES = paramSlider("waves", "물결 수", 1, 30, 6);

const ripple: StudioFilterGalleryEffectDef = {
  id: "distort.ripple",
  category: "distort",
  label: "파문",
  description: "수면에 돌을 던진 것처럼 가운데에서 퍼지는 고리마다 번갈아 비틀어요. 회전 각도와 물결 수로 물결 모양을 정해요.",
  references: ["CLIP STUDIO PAINT · 파문(Ripple: 회전·물결 수·범위·반지름·모양)"],
  params: [RIPPLE_ROTATION, RIPPLE_WAVES, ...WARP_AREA_PARAMS],
  cost: 3.5,
  apply(image, params) {
    const { width, height } = image;
    const rotation = readSlider(params, RIPPLE_ROTATION) * DEGREES;
    if (rotation === 0 || width < 2 || height < 2) return;
    const frequency = 2 * Math.PI * readSlider(params, RIPPLE_WAVES);
    warpArea(image, readWarpAreaEllipse(params, width, height), false, (nx, ny, r, out) => {
      rotateScaled(nx, ny, rotation * Math.sin(frequency * r) * (1 - r), 1, out);
    });
  },
};

// ── 어안 렌즈 ──────────────────────────────────────────────────────────

const FISHEYE_DISTORTION = paramSlider("distortion", "왜곡", 0, 100, 50, "%");

const fisheye: StudioFilterGalleryEffectDef = {
  id: "distort.fisheye",
  category: "distort",
  label: "어안 렌즈",
  description: "어안 렌즈로 들여다본 것처럼 가운데를 볼록하게 키워요. 렌즈가 되는 범위 밖은 투명해져요.",
  references: ["CLIP STUDIO PAINT · 어안 렌즈(Fish-eye lens: 왜곡·범위·반지름·모양)"],
  params: [FISHEYE_DISTORTION, ...WARP_AREA_PARAMS],
  cost: 2.8,
  apply(image, params) {
    const { width, height } = image;
    if (width < 2 || height < 2) return;
    const angle = (readSlider(params, FISHEYE_DISTORTION) / 100) * FISHEYE_MAX_ANGLE;
    const edge = Math.tan(angle);
    warpArea(image, readWarpAreaEllipse(params, width, height), true, (nx, ny, r, out) => {
      // 가운데(r → 0)의 배율 극한은 φ ÷ tan φ 다. 왜곡 0 이면 렌즈 안은 그대로다.
      const scale = angle < 1e-6 ? 1 : r < 1e-9 ? angle / edge : Math.tan(r * angle) / (r * edge);
      out.x = nx * scale;
      out.y = ny * scale;
    });
  },
};

/** CSP 왜곡 네 가지(분류 distort). 등록부가 곡면·파노라마 변환·기하 왜곡 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_RADIAL_WARP_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [pinch, twirl, ripple, fisheye];
