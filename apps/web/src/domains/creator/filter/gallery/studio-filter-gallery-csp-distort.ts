/**
 * 필터 갤러리 · CSP 왜곡 세 가지 — 곡면(`distort.curved-surface`), 파노라마 변환(`distort.panorama`), 기하 왜곡(`distort.geometric`).
 *
 * CSP 사용 설명서 Filters › Distort(https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)의 공개 설명을 기능 설명으로
 * 삼아 새로 구현했다. 설명서의 캔버스 위 빨간 × 중심 끌기 대신 중심 X·Y(그림 크기의 %) 슬라이더로 받는다. 식과 비율은 여기서 정했다.
 *   - 곡면: 원통·구면에 비친 것처럼(Strength 양수는 앞으로 볼록, 음수는 뒤로 오목, Method 원통·구면, Angle 은 원통 축, Area 는 선택
 *     전체 또는 반지름·모양). 영역 안 정규화 거리 r 픽셀이 볼록이면 (2/π)·asin(r), 오목이면 sin(r·π/2) 쪽 원본을 세기만큼 섞어
 *     가져온다. 원통은 축에 수직인 한 방향만(지정 범위면 타원의 현 반폭으로 나눠 경계에서 이어짐), 구면은 지름 방향 전체다.
 *     영역 밖은 그대로다.
 *   - 파노라마 변환: 360° 카메라로 찍은 듯한 원통 투영(Distortion 세기, Angle 은 중심축 각도로 축과 나란한 직선은 곧게 남음, Scale ratio
 *     는 확대 배율). 축에 수직인 거리 u 를 원통 각도 θ = u·k 로 보고 원본 (tan θ ÷ k, v ÷ cos θ) 을 가져온다. 원본 밖은 투명하다.
 *   - 기하 왜곡: 안으로 오목·밖으로 볼록하게 휘는 술통·실패 왜곡(Distortion 음수 안쪽, 양수 바깥쪽, Scale ratio). 반대각선을 1 로 둔
 *     거리 r 의 원본 반지름을 r·(1 − 0.5·d·r²) 로 둔다. 원본 밖은 투명하다.
 * 표본은 쌍선형(remapImage)이다. 무작위성이 없고 매개변수가 그림 크기에 대한 비율이라 context.scale 은 쓰지 않는다.
 *
 * cost 는 2026-12-01 실측이다(문서 3절 방법, 512² 사진형 그림 기본값 × 1.15): 곡면 3.4(구면 기준, 원통 약 2.6), 파노라마 변환
 * 2.3(실측 약 2.3), 기하 왜곡 2.3(실측 약 1.8).
 */
import { remapImage } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const HALF_PI = Math.PI / 2;

/** 중심 X·Y(%) 슬라이더 한 쌍. */
function centerParams(prefix = "") {
  return [paramSlider(`${prefix}centerX`, "중심 X", 0, 100, 50, "%"), paramSlider(`${prefix}centerY`, "중심 Y", 0, 100, 50, "%")] as const;
}

// ── 곡면 ──────────────────────────────────────────────────────────────

const CURVED_METHODS = [["sphere", "구면"], ["cylinder", "원통"]] as const;
type CurvedMethod = (typeof CURVED_METHODS)[number][0];
const CURVED_AREAS = [["entire", "그림 전체"], ["radius", "반지름·모양으로 지정"]] as const;
type CurvedArea = (typeof CURVED_AREAS)[number][0];

const CS_STRENGTH = paramSlider("strength", "세기", -100, 100, 60, "%");
const CS_METHOD = paramSelect<CurvedMethod>("method", "방식", paramChoices(...CURVED_METHODS), "sphere");
const CS_ANGLE = paramSlider("angle", "원통 각도", -90, 90, 0, "°");
const CS_AREA = paramSelect<CurvedArea>("area", "범위", paramChoices(...CURVED_AREAS), "entire");
const CS_RADIUS = paramSlider("radius", "반지름", 1, 100, 40, "%");
const CS_SHAPE = paramSlider("shape", "모양", -90, 90, 0, "%");
const [CS_CENTER_X, CS_CENTER_Y] = centerParams();

/** 정규화 거리 r(0..1)에서 가져올 원본 거리. 볼록(s>0)은 가운데를 키우고, 오목(s<0)은 가운데를 줄인다. */
function curvedSourceRadius(r: number, strength: number): number {
  const target = strength >= 0 ? (2 / Math.PI) * Math.asin(r) : Math.sin(r * HALF_PI);
  return r + (target - r) * Math.abs(strength);
}

const curvedSurface: StudioFilterGalleryEffectDef = {
  id: "distort.curved-surface",
  category: "distort",
  label: "곡면",
  description:
    "그림을 원통이나 공 겉면에 비친 것처럼 휘게 해요. 세기가 양수면 앞으로 볼록, 음수면 뒤로 오목해지고, 범위를 반지름·모양으로 좁힐 수 있어요.",
  references: ["CLIP STUDIO PAINT · 곡면(Curved surface: 세기·방식·각도·범위·반지름·모양)"],
  params: [CS_STRENGTH, CS_METHOD, CS_ANGLE, CS_AREA, CS_RADIUS, CS_SHAPE, CS_CENTER_X, CS_CENTER_Y],
  cost: 3.4,
  apply(image, params) {
    const { width, height } = image;
    const strength = readSlider(params, CS_STRENGTH) / 100;
    if (strength === 0 || width < 2 || height < 2) return;
    const cylinder = readSelect(params, CS_METHOD) === "cylinder";
    const entire = readSelect(params, CS_AREA) === "entire";
    const centerX = (readSlider(params, CS_CENTER_X) / 100) * width, centerY = (readSlider(params, CS_CENTER_Y) / 100) * height;
    let radiusX: number, radiusY: number;
    if (entire) {
      radiusX = width / 2;
      radiusY = height / 2;
    } else {
      // 모양 양수는 가로를, 음수는 세로를 좁힌다(설명서: 양수면 가로로 좁은 범위).
      const base = (readSlider(params, CS_RADIUS) / 100) * Math.min(width, height);
      const shape = readSlider(params, CS_SHAPE) / 100;
      radiusX = Math.max(0.5, base * (1 - Math.max(0, shape)));
      radiusY = Math.max(0.5, base * (1 + Math.min(0, shape)));
    }
    const radians = (readSlider(params, CS_ANGLE) * Math.PI) / 180, cos = Math.cos(radians), sin = Math.sin(radians);
    remapImage(image, (x, y, out) => {
      const nx = (x - centerX) / radiusX, ny = (y - centerY) / radiusY;
      if (cylinder) {
        // 원통 축에 수직인 성분(across)만 휜다. 그림 전체면 띠 |across| < 1 전체를, 지정 범위면 타원 안에서 그 높이의 현
        // 반폭으로 나눈 값을 휘어 경계(±1)에서 그대로 이어지게 한다(경계에서 곡면 사상은 1 → 1).
        const across = nx * cos + ny * sin, along = -nx * sin + ny * cos;
        const chord = entire ? 1 : Math.sqrt(Math.max(0, 1 - along * along));
        if (chord <= 1e-9 || Math.abs(across) >= chord) {
          out.x = x;
          out.y = y;
          return true;
        }
        const bent = Math.sign(across) * curvedSourceRadius(Math.abs(across) / chord, strength) * chord;
        const sx = bent * cos - along * sin, sy = bent * sin + along * cos;
        out.x = centerX + sx * radiusX;
        out.y = centerY + sy * radiusY;
        return true;
      }
      const r = Math.hypot(nx, ny);
      if (r >= 1) {
        out.x = x;
        out.y = y;
        return true;
      }
      const scale = r < 1e-9 ? curvedSourceRadius(1e-9, strength) / 1e-9 : curvedSourceRadius(r, strength) / r;
      out.x = centerX + nx * scale * radiusX;
      out.y = centerY + ny * scale * radiusY;
      return true;
    });
  },
};

// ── 파노라마 변환 ───────────────────────────────────────────────────────

const PN_DISTORTION = paramSlider("distortion", "왜곡", 0, 100, 50, "%");
const PN_ANGLE = paramSlider("angle", "중심축 각도", -90, 90, 0, "°");
const PN_SCALE = paramSlider("scale", "확대 배율", 50, 300, 100, "%");
const [PN_CENTER_X, PN_CENTER_Y] = centerParams();

/** 왜곡 100% 에서 그림 반폭이 원통 각도로 이만큼(라디안)이 된다(약 81°). */
const PANORAMA_MAX_HALF_ANGLE = 1.42;

const panorama: StudioFilterGalleryEffectDef = {
  id: "distort.panorama",
  category: "distort",
  label: "파노라마 변환",
  description:
    "360° 카메라로 찍은 파노라마처럼 원통에 펼쳐 휘게 해요. 중심축과 나란한 직선은 곧게 남고, 가장자리 빈틈은 확대 배율로 가려요.",
  references: ["CLIP STUDIO PAINT · 파노라마 변환(Convert to Panorama: 왜곡·각도·확대 배율)"],
  params: [PN_DISTORTION, PN_ANGLE, PN_SCALE, PN_CENTER_X, PN_CENTER_Y],
  cost: 2.3,
  apply(image, params) {
    const { width, height } = image;
    const distortion = readSlider(params, PN_DISTORTION) / 100;
    const scale = readSlider(params, PN_SCALE) / 100;
    if ((distortion <= 0 && scale === 1) || width < 2 || height < 2 || scale <= 0) return;
    const centerX = (readSlider(params, PN_CENTER_X) / 100) * width, centerY = (readSlider(params, PN_CENTER_Y) / 100) * height;
    const radians = (readSlider(params, PN_ANGLE) * Math.PI) / 180, cos = Math.cos(radians), sin = Math.sin(radians);
    // 축에 수직인 방향의 반폭을 원통 각도 θmax 에 맞춘다(왜곡 0 이면 투영 없이 확대만).
    const halfAcross = (Math.abs(cos) * width + Math.abs(sin) * height) / 2;
    const k = (distortion * PANORAMA_MAX_HALF_ANGLE) / halfAcross;
    remapImage(image, (x, y, out) => {
      const dx = (x - centerX) / scale, dy = (y - centerY) / scale;
      const across = dx * cos + dy * sin, along = -dx * sin + dy * cos;
      let sourceAcross = across, sourceAlong = along;
      if (k > 0) {
        const theta = across * k;
        if (Math.abs(theta) >= HALF_PI - 1e-3) return false;
        sourceAcross = Math.tan(theta) / k;
        sourceAlong = along / Math.cos(theta);
      }
      out.x = centerX + sourceAcross * cos - sourceAlong * sin;
      out.y = centerY + sourceAcross * sin + sourceAlong * cos;
      return out.x >= 0 && out.x <= width && out.y >= 0 && out.y <= height;
    });
  },
};

// ── 기하 왜곡 ───────────────────────────────────────────────────────────

const GD_DISTORTION = paramSlider("distortion", "왜곡", -100, 100, 40, "%");
const GD_SCALE = paramSlider("scale", "확대 배율", 50, 300, 100, "%");
const [GD_CENTER_X, GD_CENTER_Y] = centerParams();

const geometric: StudioFilterGalleryEffectDef = {
  id: "distort.geometric",
  category: "distort",
  label: "기하 왜곡",
  description:
    "그림을 렌즈처럼 휘게 해요. 왜곡이 양수면 가운데가 밖으로 볼록(술통), 음수면 안으로 오목(실패)해지고, 가장자리 빈틈은 확대 배율로 가려요.",
  references: ["CLIP STUDIO PAINT · 기하 왜곡(Geometric Distortion: 왜곡·확대 배율)"],
  params: [GD_DISTORTION, GD_SCALE, GD_CENTER_X, GD_CENTER_Y],
  cost: 2.3,
  apply(image, params) {
    const { width, height } = image;
    const distortion = readSlider(params, GD_DISTORTION) / 100;
    const scale = readSlider(params, GD_SCALE) / 100;
    if ((distortion === 0 && scale === 1) || width < 2 || height < 2 || scale <= 0) return;
    const centerX = (readSlider(params, GD_CENTER_X) / 100) * width, centerY = (readSlider(params, GD_CENTER_Y) / 100) * height;
    const halfDiagonal = Math.hypot(width, height) / 2;
    remapImage(image, (x, y, out) => {
      const dx = (x - centerX) / scale, dy = (y - centerY) / scale;
      const r2 = (dx * dx + dy * dy) / (halfDiagonal * halfDiagonal);
      const factor = 1 - 0.5 * distortion * r2;
      out.x = centerX + dx * factor;
      out.y = centerY + dy * factor;
      return factor > 0 && out.x >= 0 && out.x <= width && out.y >= 0 && out.y <= height;
    });
  },
};

/** CSP 왜곡 세 가지(분류 distort). 등록부가 극좌표 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_CSP_DISTORT_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [curvedSurface, panorama, geometric];
