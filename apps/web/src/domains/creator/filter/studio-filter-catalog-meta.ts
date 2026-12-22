import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioFilterKind } from "./studio-filter-menu";

export type StudioFilterCatalogGroup =
  | "blur"
  | "tone"
  | "color"
  | "detail"
  | "repair"
  | "stylize"
  | "light"
  | "transform"
  | "texture";

export const STUDIO_FILTER_GROUP_ORDER: readonly StudioFilterCatalogGroup[] = [
  "tone",
  "color",
  "blur",
  "detail",
  "repair",
  "light",
  "stylize",
  "texture",
  "transform",
];

export function studioFilterGroupLabel(group: StudioFilterCatalogGroup): string {
  switch (group) {
    case "blur":
      return "흐림·초점";
    case "tone":
      return "밝기·명암";
    case "color":
      return "색상 보정";
    case "detail":
      return "선명도";
    case "repair":
      return "선화·복원";
    case "stylize":
      return "그림체·스타일";
    case "light":
      return "빛·렌즈";
    case "transform":
      return "변형·왜곡";
    case "texture":
      return "질감·노이즈";
  }
}

const STUDIO_FILTER_GROUP_LABELS_EN: Readonly<Record<StudioFilterCatalogGroup, string>> = {
  tone: "Brightness and contrast", color: "Color correction", blur: "Blur and focus",
  detail: "Sharpen", repair: "Line art and repair", light: "Light and lens",
  stylize: "Style", texture: "Texture and noise", transform: "Transform and distort",
};

/** 화면 언어에 맞춘 분류 이름. 메뉴와 휴대폰 필터 선택이 함께 쓴다. */
export function studioFilterGroupDisplayLabel(group: StudioFilterCatalogGroup): string {
  return translateBilingualPair("studio.filterGroup", studioFilterGroupLabel(group), STUDIO_FILTER_GROUP_LABELS_EN[group]);
}

export const STUDIO_FILTER_ENGINE_TITLES: Readonly<Record<string, string>> = Object.freeze({
  "gaussian-blur": "가우시안 블러",
  "motion-blur": "모션 블러",
  "spin-blur": "회전 블러",
  "zoom-blur": "줌 블러",
  "lens-blur": "렌즈 블러",
  "field-iris-blur": "영역 초점 블러",
  "tilt-shift-blur": "틸트 시프트 블러",
  "selective-gaussian-blur": "선택적 가우시안 블러",
  "tileable-blur": "이음매 없는 블러",
  blur: "빠른 블러",
  curves: "색상 곡선",
  levels: "레벨",
  "brightness-contrast": "밝기 / 대비",
  "shadow-highlight": "섀도우/하이라이트",
  exposure: "노출 / 감마 / 오프셋",
  posterize: "포스터화",
  solarize: "솔라리제이션",
  "hue-saturation": "색조 / 채도",
  "color-balance": "색 균형",
  "channel-mixer": "채널 믹서",
  "gradient-map": "그라디언트 맵",
  grayscale: "그레이스케일",
  sepia: "세피아",
  "chromatic-aberration": "색수차",
  "color-to-alpha": "색상 투명화",
  sharpen: "샤픈",
  "smart-sharpen": "스마트 샤픈",
  "median-despeckle": "미디언 잡티 제거",
  "high-pass": "하이패스",
  "unsharp-mask": "언샤프 마스크",
  morphology: "팽창 / 침식",
  "ink-threshold": "흑백 이진화",
  "line-extraction": "선화 추출",
  "line-cleanup": "스케치 선화 정리",
  "screentone-removal": "스크린톤 제거",
  "jpeg-artifact-reduction": "JPEG 압축 깨짐 제거",
  "edge-aware-denoise": "윤곽 보존 노이즈 제거",
  "dust-scratches": "먼지와 스크래치 제거",
  "difference-of-gaussians": "가우시안 차분 선화",
  "edge-detect": "외곽선 검출",
  emboss: "엠보스",
  "custom-convolution": "사용자 컨볼루션",
  invert: "반전",
  offset: "픽셀 오프셋",
  pixelate: "모자이크 / 픽셀화",
  noise: "노이즈",
  clouds: "구름 텍스처",
  screentone: "흑백 스크린톤",
  "color-halftone": "컬러 하프톤",
  "oil-paint": "유화",
  "surface-blur": "표면 보존 블러",
  "crystal-mosaic": "크리스털 모자이크",
  "pencil-sketch": "연필 스케치",
  crosshatch: "교차 해칭",
  "ordered-dither": "순서 디더",
  "glowing-edges": "빛나는 외곽선",
  cutout: "종이 컷아웃",
  "retro-film": "레트로 필름",
  watercolor: "수채화",
  "diffuse-glow": "확산 글로우",
  "wave-warp": "물결 왜곡",
  "ripple-warp": "동심원 물결",
  fisheye: "어안 렌즈",
  twirl: "소용돌이",
  "pinch-bloat": "오므리기 / 부풀리기",
  "lens-distortion": "렌즈 왜곡 보정",
  "film-grain-pro": "시네마 필름 그레인",
  "salt-pepper": "소금·후추 노이즈",
  "rgb-noise": "RGB 채널 노이즈",
  "perlin-texture": "구름·종이결 무늬",
  pointillize: "점묘화",
  "stained-glass": "스테인드글라스",
  "poster-edges": "포스터 엣지",
  photocopy: "복사기 효과",
  "normal-map": "노멀 맵 변환",
  "polar-coordinates": "극좌표 변환",
  "god-rays": "빛줄기",
  "flow-based-abstraction": "일러스트풍 (붓결 추상화)",
  "pencil-art": "연필화 (해칭 스케치)",
  smoothing: "스무딩 (계단 완만화)",
  "sharp-strong": "더욱 선명하게",
  "sphere-warp": "구면화",
  "zigzag-warp": "지그재그 물결",
  "panorama-warp": "파노라마 왜곡",
  "line-width-correct": "선폭 수정",
  "film-camera-style": "필름 카메라",
});

export function studioFilterCatalogTitle(engine: string): string | null {
  return STUDIO_FILTER_ENGINE_TITLES[engine] ?? null;
}

export type StudioFilterDialogKindGroup = Readonly<{
  kind: Exclude<StudioFilterKind, "filter-gallery">;
  group: StudioFilterCatalogGroup;
}>;

export const STUDIO_FILTER_DIALOG_KIND_GROUPS: readonly StudioFilterDialogKindGroup[] = Object.freeze([
  { kind: "gaussian-blur", group: "blur" },
  { kind: "motion-blur", group: "blur" },
  { kind: "hue-saturation-brightness", group: "color" },
  { kind: "brightness-contrast", group: "tone" },
  { kind: "color-curves", group: "tone" },
  { kind: "mosaic", group: "stylize" },
  { kind: "radial-blur", group: "blur" },
  { kind: "zoom-blur", group: "blur" },
  { kind: "lens-blur", group: "blur" },
  { kind: "field-iris-blur", group: "blur" },
  { kind: "tilt-shift-blur", group: "blur" },
  { kind: "selective-gaussian-blur", group: "blur" },
  { kind: "tileable-blur", group: "blur" },
  { kind: "chromatic-aberration", group: "light" },
  { kind: "glitch", group: "texture" },
  { kind: "scanline", group: "texture" },
  { kind: "vignette", group: "light" },
  { kind: "lens-flare", group: "light" },
  { kind: "emboss", group: "stylize" },
  { kind: "solarize", group: "stylize" },
  { kind: "threshold", group: "repair" },
  { kind: "oil-paint", group: "stylize" },
  { kind: "surface-blur", group: "blur" },
  { kind: "line-cleanup", group: "repair" },
  { kind: "screentone-removal", group: "repair" },
  { kind: "jpeg-artifact-reduction", group: "repair" },
  { kind: "edge-aware-denoise", group: "repair" },
  { kind: "dust-scratches", group: "repair" },
  { kind: "difference-of-gaussians", group: "repair" },
  { kind: "color-to-alpha", group: "color" },
  { kind: "duotone", group: "color" },
  { kind: "noise-add", group: "texture" },
  { kind: "wave-warp", group: "transform" },
  { kind: "ripple-warp", group: "transform" },
  { kind: "fisheye", group: "transform" },
  { kind: "twirl", group: "transform" },
  { kind: "pinch-bloat", group: "transform" },
  { kind: "lens-distortion", group: "transform" },
  { kind: "film-grain-pro", group: "texture" },
  { kind: "salt-pepper", group: "texture" },
  { kind: "rgb-noise", group: "texture" },
  { kind: "perlin-texture", group: "texture" },
  { kind: "pointillize", group: "stylize" },
  { kind: "stained-glass", group: "stylize" },
  { kind: "poster-edges", group: "stylize" },
  { kind: "photocopy", group: "stylize" },
  { kind: "normal-map", group: "texture" },
  { kind: "god-rays", group: "light" },
  { kind: "polar-coordinates", group: "transform" },
  { kind: "flow-based-abstraction", group: "stylize" },
  { kind: "pencil-art", group: "stylize" },
  { kind: "smoothing", group: "repair" },
  { kind: "sharp-strong", group: "detail" },
  { kind: "sphere-warp", group: "transform" },
  { kind: "zigzag-warp", group: "transform" },
  { kind: "panorama-warp", group: "transform" },
  { kind: "line-width-correct", group: "repair" },
  { kind: "film-camera-style", group: "color" },
]);
