/**
 * 필터 갤러리 · 극좌표(`distort.polar-coordinates`) — 직교 좌표 그림을 원으로 감거나(직교 → 극) 원을 펴서 띠로 만든다(극 → 직교).
 *
 * ibisPaint X 강좌 "Filter (Transform): Polar Coordinates"(https://ibispaint.com/lecture/index.jsp?no=131 — 그림을 극좌표나
 * 직교 좌표로 바꾸고, 극좌표를 고른 뒤 위상·위아래 여백·좌우 여백을 정한다. 글자에 써서 만화 의성어 같은 그림을 만든다)와 같은
 * 앱의 새 기능 안내(https://ibispaint.com/newFeature.jsp — 극좌표 변환에 위상, 위·아래·왼쪽·오른쪽 여백, 위아래 뒤집기, 좌우
 * 뒤집기, 원이 더해졌다)를 기능 설명으로 삼아 새로 구현했다. 안내는 식과 여백·원의 뜻을 밝히지 않아 아래 정의는 여기서 정했다.
 *   - 원의 중심은 그림 가운데, 바깥 반지름 R 은 짧은 변의 절반이다. 원을 끄면 그림 가로·세로에 맞춘 타원으로 감는다(가로·세로를
 *     각각 R 에 맞게 늘이거나 줄인 좌표에서 같은 사상을 쓴다).
 *   - 위아래 여백 m 은 원 띠의 안팎을 줄여 R·(1 − m) 두께의 띠에 그림을 둔다. 위 여백 비율 s 만큼은 바깥(위 여백)에, 나머지는
 *     안쪽(아래 여백, 가운데 구멍)에 두어 안쪽 반지름 R·m·(1 − s), 바깥 반지름 R·(1 − m·s) 다. s 기본값 50% 는 반씩 나눈다.
 *   - 좌우 여백 g 는 원을 다 감지 않고 g 만큼의 각도를 비워 둔다. 왼쪽 여백 비율 l 만큼은 위상 바로 뒤(그림 왼쪽 가장자리 앞)에,
 *     나머지는 끝(오른쪽 가장자리 뒤)에 둔다. l 기본값 0% 는 틈을 모두 끝에 둔다(이음매가 위상 쪽에 생긴다).
 *   - 직교 → 극: 원본의 가로가 각도(시작 각에서 시계 방향으로 2π·(1 − g)), 원본의 위쪽 가장자리가 바깥 반지름, 아래쪽이 안쪽
 *     반지름이다. 좌우 뒤집기는 감는 방향을 시계 반대 방향으로, 위아래 뒤집기는 원본 아래쪽을 바깥으로 바꾼다. 원 띠 밖이나
 *     비워 둔 각도는 투명하다.
 *   - 극 → 직교: 위 사상의 역이다(출력의 가로가 각도, 위쪽이 바깥 반지름). 그래서 같은 위상·여백·뒤집기·원으로 직교 → 극 다음
 *     극 → 직교를 거치면 원래 그림으로 돌아온다(표본화 손실만큼 흐려진다).
 *   - 구면화: CSP 사용 설명서 Filters 의 Polar coordinates › Spherize(https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm
 *     — 그림을 공 겉면에 비춘 것처럼 바꾼다). 그림에 내접한 타원 안을 반구의 정사영으로 보고, 화면 반지름 r(타원을 1 로 둔 값)의
 *     픽셀은 반구 위 각도 asin(r) 에 비례한 원본 반지름 (2/π)·asin(r) 을 가져온다. 가운데는 약 1.57배 커지고 가장자리로 갈수록
 *     눌리며, 타원 밖은 그대로다. 위상·여백·뒤집기·원은 쓰지 않는다. 정사영과 타원 맞춤은 여기서 정했다.
 * 새 매개변수의 기본값(위 여백 비율 50%, 왼쪽 여백 비율 0%, 뒤집기 끔, 원 켬)은 더하기 전과 바이트까지 같은 결과다. 표본은
 * 쌍선형(remapImage)이고, 원본 밖을 가리키는 픽셀은 투명하다. 무작위성이 없고 매개변수가 그림 크기에 대한 비율이라 context.scale 은
 * 쓰지 않는다.
 *
 * cost 2.3 은 2026-11-30 실측이다(문서 3절 방법, 512² 사진형 그림 기본값). 여백을 키우면 가벼워지고 극 → 직교는 약 0.9배다. 원을
 * 끈 타원은 띠가 그림 넓이에서 차지하는 비율이 잰 정사각형 그림의 원과 같아(π/4) 그보다 무겁지 않다. 비율·뒤집기는 같은 사상이다.
 */
import { remapImage } from "./studio-filter-gallery-kernel-utils";
import {
  paramChoices, paramSelect, paramSlider, paramToggle, readSelect, readSlider, readToggle,
} from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage } from "./studio-filter-gallery-types";

const POLAR_DIRECTIONS = [["toPolar", "직교 → 극좌표"], ["toRect", "극좌표 → 직교"], ["spherize", "구면화"]] as const;
type PolarDirection = (typeof POLAR_DIRECTIONS)[number][0];

const PC_DIRECTION = paramSelect<PolarDirection>("direction", "변환", paramChoices(...POLAR_DIRECTIONS), "toPolar");
const PC_PHASE = paramSlider("phase", "위상", 0, 360, 0, "°");
const PC_RADIAL_MARGIN = paramSlider("radialMargin", "위아래 여백", 0, 90, 0, "%");
const PC_RADIAL_TOP_SHARE = paramSlider("radialMarginTop", "위 여백 비율", 0, 100, 50, "%");
const PC_ANGULAR_MARGIN = paramSlider("angularMargin", "좌우 여백", 0, 90, 0, "%");
const PC_ANGULAR_LEFT_SHARE = paramSlider("angularMarginLeft", "왼쪽 여백 비율", 0, 100, 0, "%");
const PC_FLIP_VERTICAL = paramToggle("flipVertical", "위아래 뒤집기", false);
const PC_FLIP_HORIZONTAL = paramToggle("flipHorizontal", "좌우 뒤집기", false);
const PC_CIRCLE = paramToggle("circle", "원", true);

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
    "직교 → 극좌표는 그림을 가운데를 감싸는 원으로 감고(위쪽이 바깥), 극좌표 → 직교는 그 원을 띠로 펴요. 위상으로 이음매를 돌리고 여백으로 구멍·틈을 두며, 비율로 여백을 위·아래, 왼쪽·오른쪽에 나눠요. 뒤집기로 감는 방향을 바꾸고, 원을 끄면 그림에 맞춘 타원으로 감아요. 구면화는 공 겉면에 비춘 듯 가운데를 부풀려요.",
  references: [
    "ibisPaint X · 극좌표(Polar Coordinates: 위상·위/아래/왼쪽/오른쪽 여백·위아래 뒤집기·좌우 뒤집기·원)",
    "CLIP STUDIO PAINT · 극좌표(Polar coordinates: 직교 → 극·극 → 직교·구면화)",
    "Photoshop · 극좌표",
  ],
  params: [
    PC_DIRECTION, PC_PHASE, PC_RADIAL_MARGIN, PC_RADIAL_TOP_SHARE, PC_ANGULAR_MARGIN, PC_ANGULAR_LEFT_SHARE,
    PC_FLIP_VERTICAL, PC_FLIP_HORIZONTAL, PC_CIRCLE,
  ],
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
    const radialMargin = readSlider(params, PC_RADIAL_MARGIN) / 100, topShare = readSlider(params, PC_RADIAL_TOP_SHARE) / 100;
    const angularMargin = readSlider(params, PC_ANGULAR_MARGIN) / 100;
    const start = phase + TAU * angularMargin * (readSlider(params, PC_ANGULAR_LEFT_SHARE) / 100);
    const span = TAU * (1 - angularMargin);
    const flipVertical = readToggle(params, PC_FLIP_VERTICAL), flipHorizontal = readToggle(params, PC_FLIP_HORIZONTAL);
    const centerX = width / 2, centerY = height / 2, radius = Math.min(width, height) / 2;
    // 원을 끄면 가로·세로를 각각 R 에 맞춘 좌표(타원 → 원)에서 같은 사상을 쓴다. 원이면 배율이 정확히 1 이라 예전과 같은 바이트다.
    const circle = readToggle(params, PC_CIRCLE);
    const scaleX = circle ? 1 : radius / centerX, scaleY = circle ? 1 : radius / centerY;
    const inner = radius * radialMargin * (1 - topShare), outer = radius * (1 - radialMargin * topShare), band = outer - inner;
    if (band <= 0 || span <= 0) return;
    remapImage(image, (x, y, out) => {
      if (toPolar) {
        const vx = (x - centerX) * scaleX, vy = (y - centerY) * scaleY, rho = Math.hypot(vx, vy);
        if (rho < inner || rho > outer) return false;
        let theta = Math.atan2(vy, vx) - start;
        theta -= TAU * Math.floor(theta / TAU);
        if (theta > span) return false;
        const across = theta / span, down = (outer - rho) / band;
        out.x = (flipHorizontal ? 1 - across : across) * width;
        out.y = (flipVertical ? 1 - down : down) * height;
        return true;
      }
      const across = flipHorizontal ? 1 - x / width : x / width, down = flipVertical ? 1 - y / height : y / height;
      const theta = start + across * span, rho = outer - down * band;
      out.x = centerX + (rho * Math.cos(theta)) / scaleX;
      out.y = centerY + (rho * Math.sin(theta)) / scaleY;
      return out.x >= 0 && out.x <= width && out.y >= 0 && out.y <= height;
    });
  },
};

/** 극좌표 효과(분류 distort). 등록부가 왜곡 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_POLAR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [polarCoordinates];
