/**
 * 필터 갤러리 · 극좌표(`distort.polar-coordinates`) — 직교 좌표 그림을 원으로 감거나(직교 → 극) 원을 펴서 띠로 만든다(극 → 직교).
 *
 * ibisPaint X 강좌 "Filter (Transform): Polar Coordinates"(https://ibispaint.com/lecture/index.jsp?no=131 — 그림을 극좌표나
 * 직교 좌표로 바꾸고, 극좌표를 고른 뒤 위상·위아래 여백·좌우 여백을 정한다. 글자에 써서 만화 의성어 같은 그림을 만든다)를 기능
 * 설명으로 삼아 새로 구현했다. 강좌는 식과 여백의 뜻을 밝히지 않아 아래 정의는 여기서 정했다.
 *   - 원의 중심은 그림 가운데, 바깥 반지름 R 은 짧은 변의 절반이다. 위아래 여백 m 은 원 띠의 안팎을 함께 줄여 안쪽 반지름
 *     R·m/2, 바깥 반지름 R·(1 − m/2) 사이에 그림을 둔다(가운데 구멍과 바깥 여백). 좌우 여백 g 는 원을 다 감지 않고 g 만큼의 각도를
 *     비워 둔다(이음매가 위상 쪽에 생긴다).
 *   - 직교 → 극: 원본의 가로가 각도(위상에서 시계 방향으로 2π·(1 − g)), 원본의 위쪽 가장자리가 바깥 반지름, 아래쪽이 안쪽 반지름이다.
 *     원 띠 밖이나 비워 둔 각도는 투명하다.
 *   - 극 → 직교: 위 사상의 역이다(출력의 가로가 각도, 위쪽이 바깥 반지름). 그래서 같은 위상·여백으로 직교 → 극 다음 극 → 직교를
 *     거치면 원래 그림으로 돌아온다(표본화 손실만큼 흐려진다).
 *   - 구면화: CSP 사용 설명서 Filters 의 Polar coordinates › Spherize(https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm
 *     — 그림을 공 겉면에 비춘 것처럼 바꾼다). 그림에 내접한 타원 안을 반구의 정사영으로 보고, 화면 반지름 r(타원을 1 로 둔 값)의
 *     픽셀은 반구 위 각도 asin(r) 에 비례한 원본 반지름 (2/π)·asin(r) 을 가져온다. 가운데는 약 1.57배 커지고 가장자리로 갈수록
 *     눌리며, 타원 밖은 그대로다. 위상·여백은 쓰지 않는다. 정사영과 타원 맞춤은 여기서 정했다.
 * 표본은 쌍선형(remapImage)이고, 원본 밖을 가리키는 픽셀은 투명하다. 무작위성이 없고 매개변수가 그림 크기에 대한 비율이라
 * context.scale 은 쓰지 않는다.
 *
 * cost 2.3 은 2026-11-30 실측이다(문서 3절 방법, 512² 사진형 그림 기본값). 여백을 키우면 가벼워지고 극 → 직교는 약 0.9배다.
 */
import { remapImage } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const POLAR_DIRECTIONS = [["toPolar", "직교 → 극좌표"], ["toRect", "극좌표 → 직교"], ["spherize", "구면화"]] as const;
type PolarDirection = (typeof POLAR_DIRECTIONS)[number][0];

const PC_DIRECTION = paramSelect<PolarDirection>("direction", "변환", paramChoices(...POLAR_DIRECTIONS), "toPolar");
const PC_PHASE = paramSlider("phase", "위상", 0, 360, 0, "°");
const PC_RADIAL_MARGIN = paramSlider("radialMargin", "위아래 여백", 0, 90, 0, "%");
const PC_ANGULAR_MARGIN = paramSlider("angularMargin", "좌우 여백", 0, 90, 0, "%");

const TAU = Math.PI * 2;

/** 내접 타원 안을 반구 정사영으로 부풀린다(타원 밖은 그대로). */
function spherize(image: StudioFilterGalleryImage): void {
  const halfWidth = image.width / 2, halfHeight = image.height / 2;
  remapImage(image, (x, y, out) => {
    const u = (x - halfWidth) / halfWidth, v = (y - halfHeight) / halfHeight, r = Math.hypot(u, v);
    if (r >= 1) {
      out.x = x;
      out.y = y;
      return true;
    }
    const scale = r < 1e-9 ? 2 / Math.PI : (2 / Math.PI) * (Math.asin(r) / r);
    out.x = halfWidth + u * scale * halfWidth;
    out.y = halfHeight + v * scale * halfHeight;
    return true;
  });
}

const polarCoordinates: StudioFilterGalleryEffectDef = {
  id: "distort.polar-coordinates",
  category: "distort",
  label: "극좌표",
  description:
    "직교 → 극좌표는 그림을 가운데를 감싸는 원으로 감고(위쪽이 바깥), 극좌표 → 직교는 그 원을 띠로 펴요. 위상으로 이음매를 돌리고 여백으로 구멍·틈을 둬요. 구면화는 공 겉면에 비춘 듯 가운데를 부풀려요.",
  references: [
    "ibisPaint X · 극좌표(Polar Coordinates: 위상·위아래 여백·좌우 여백)",
    "CLIP STUDIO PAINT · 극좌표(Polar coordinates: 직교 → 극·극 → 직교·구면화)",
    "Photoshop · 극좌표",
  ],
  params: [PC_DIRECTION, PC_PHASE, PC_RADIAL_MARGIN, PC_ANGULAR_MARGIN],
  cost: 2.3,
  apply(image, params) {
    const { width, height } = image;
    const direction = readSelect(params, PC_DIRECTION);
    if (direction === "spherize") {
      spherize(image);
      return;
    }
    const toPolar = direction === "toPolar";
    const phase = (readSlider(params, PC_PHASE) * Math.PI) / 180;
    const radialMargin = readSlider(params, PC_RADIAL_MARGIN) / 100;
    const span = TAU * (1 - readSlider(params, PC_ANGULAR_MARGIN) / 100);
    const centerX = width / 2, centerY = height / 2, radius = Math.min(width, height) / 2;
    const inner = (radius * radialMargin) / 2, outer = radius * (1 - radialMargin / 2), band = outer - inner;
    if (band <= 0 || span <= 0) return;
    remapImage(image, (x, y, out) => {
      if (toPolar) {
        const vx = x - centerX, vy = y - centerY, rho = Math.hypot(vx, vy);
        if (rho < inner || rho > outer) return false;
        let theta = Math.atan2(vy, vx) - phase;
        theta -= TAU * Math.floor(theta / TAU);
        if (theta > span) return false;
        out.x = (theta / span) * width;
        out.y = ((outer - rho) / band) * height;
        return true;
      }
      const theta = phase + (x / width) * span, rho = outer - (y / height) * band;
      out.x = centerX + rho * Math.cos(theta);
      out.y = centerY + rho * Math.sin(theta);
      return out.x >= 0 && out.x <= width && out.y >= 0 && out.y <= height;
    });
  },
};

/** 극좌표 효과(분류 distort). 등록부가 왜곡 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_POLAR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [polarCoordinates];
