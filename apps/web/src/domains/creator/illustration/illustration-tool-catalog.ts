/** 작화 도구의 공통 계약. 이전 작업 파일의 복사본이 아닌 현재 API에 맞춘 재구현이다. */
export const ILLUSTRATION_TOOL_IDS = [
  "assistant", "rough-color", "image-edit", "text-image", "lineart", "inking",
  "flat-color", "coloring", "shading", "camera-angle", "pose-transfer",
  "photo-lineart", "remove-background", "separate-layers", "upscale",
] as const;

export type IllustrationToolId = (typeof ILLUSTRATION_TOOL_IDS)[number];
export type IllustrationLocalToolId = "shading" | "remove-background" | "separate-layers" | "upscale";
export type IllustrationGenerationToolId = Exclude<IllustrationToolId, IllustrationLocalToolId>;
export type IllustrationLocalizedText = Readonly<{ ko: string; en: string }>;

export const ILLUSTRATION_PROMPT_MAX_LENGTH = 2_000;
export const ILLUSTRATION_SEED_MAX = 2_147_483_647;

export const ILLUSTRATION_STYLES = [
  { id: "original", label: { ko: "원본 스타일", en: "Original style" } },
  { id: "webtoon", label: { ko: "웹툰", en: "Webtoon" } },
  { id: "anime", label: { ko: "애니메이션", en: "Anime" } },
  { id: "manga", label: { ko: "흑백 만화", en: "Monochrome manga" } },
  { id: "watercolor", label: { ko: "수채화", en: "Watercolor" } },
  { id: "oil-painting", label: { ko: "유화", en: "Oil painting" } },
  { id: "realistic", label: { ko: "사실적 표현", en: "Realistic" } },
] as const;

export type IllustrationStyleId = (typeof ILLUSTRATION_STYLES)[number]["id"];

export interface IllustrationToolOptions {
  readonly prompt: string;
  readonly style: IllustrationStyleId;
  readonly fidelity: number;
  readonly detail: number;
  readonly lineWidth: number;
  readonly taper: number;
  readonly seed: number | null;
  readonly horizontalAngle: number;
  readonly verticalAngle: number;
  readonly zoom: number;
  readonly poseStrength: number;
  readonly preserveColors: boolean;
  readonly transparentOutput: boolean;
  readonly separateBackground: boolean;
  readonly lightAzimuth: number;
  readonly lightElevation: number;
  readonly lightStrength: number;
  readonly shadowStyle: "soft" | "cel";
  readonly upscaleFactor: 2 | 4;
}

export type IllustrationOptions = IllustrationToolOptions;

export const DEFAULT_ILLUSTRATION_OPTIONS: Readonly<IllustrationToolOptions> = Object.freeze({
  prompt: "",
  style: "original",
  fidelity: 0.8,
  detail: 0.6,
  lineWidth: 0,
  taper: 0.5,
  seed: null,
  horizontalAngle: 0,
  verticalAngle: 0,
  zoom: 1,
  poseStrength: 0.8,
  preserveColors: true,
  transparentOutput: false,
  separateBackground: true,
  lightAzimuth: 315,
  lightElevation: 45,
  lightStrength: 0.6,
  shadowStyle: "soft",
  upscaleFactor: 2,
});

export interface IllustrationToolDefinition {
  readonly id: IllustrationToolId;
  readonly label: IllustrationLocalizedText;
  readonly description: IllustrationLocalizedText;
  readonly execution: "generation" | "local";
  readonly source: "none" | "optional" | "required";
  readonly secondary: "none" | "required";
  readonly secondaryLabel?: IllustrationLocalizedText;
  readonly promptRequired: boolean;
  readonly controls: readonly (keyof IllustrationToolOptions)[];
  readonly executionNote: IllustrationLocalizedText;
}

const GENERATION_NOTE: IllustrationLocalizedText = {
  ko: "강도·각도·선 굵기는 이미지 모델에 전달하는 지시문입니다. 공급자의 전용 수치 제어나 동일한 결과를 보장하지 않습니다.",
  en: "Strength, angle and line width are prompt instructions. They are not provider-native numeric controls and do not guarantee identical results.",
};
const LINE_NOTE: IllustrationLocalizedText = {
  ko: `${GENERATION_NOTE.ko} 투명 출력은 흰 배경으로 받은 선화에 별도 추출 후처리가 필요합니다.`,
  en: `${GENERATION_NOTE.en} Transparent output requires a separate extraction step on the generated line art's white background.`,
};

export const ILLUSTRATION_TOOLS: readonly IllustrationToolDefinition[] = [
  {
    id: "assistant", label: { ko: "작화 도우미", en: "Drawing assistant" },
    description: { ko: "설명과 최대 네 장의 참고 이미지로 그림을 만들어요.", en: "Create a drawing from instructions and up to four references." },
    execution: "generation", source: "optional", secondary: "none", promptRequired: true,
    controls: ["prompt", "style", "fidelity", "detail", "preserveColors", "seed"], executionNote: GENERATION_NOTE,
  },
  {
    id: "rough-color", label: { ko: "러프 채색", en: "Color a rough sketch" },
    description: { ko: "러프의 구도와 형태를 참고해 색을 정리해요.", en: "Develop colors while following a rough sketch's shapes and composition." },
    execution: "generation", source: "required", secondary: "none", promptRequired: false,
    controls: ["prompt", "style", "fidelity", "detail", "preserveColors", "seed"], executionNote: GENERATION_NOTE,
  },
  {
    id: "image-edit", label: { ko: "이미지 편집", en: "Edit an image" },
    description: { ko: "원본에서 바꿀 부분을 설명해 새 결과를 만들어요.", en: "Describe the changes you want to make to the source image." },
    execution: "generation", source: "required", secondary: "none", promptRequired: true,
    controls: ["prompt", "style", "fidelity", "detail", "preserveColors", "seed"], executionNote: GENERATION_NOTE,
  },
  {
    id: "text-image", label: { ko: "텍스트로 그리기", en: "Draw from text" },
    description: { ko: "장면 설명만으로 새 그림을 만들어요.", en: "Create a new image from a scene description." },
    execution: "generation", source: "none", secondary: "none", promptRequired: true,
    controls: ["prompt", "style", "detail", "seed"], executionNote: GENERATION_NOTE,
  },
  {
    id: "lineart", label: { ko: "선화 만들기", en: "Create line art" },
    description: { ko: "그림의 형태를 따라 선화로 다시 그려요.", en: "Redraw the source image as clean line art." },
    execution: "generation", source: "required", secondary: "none", promptRequired: false,
    controls: ["prompt", "fidelity", "detail", "lineWidth", "taper", "transparentOutput", "seed"], executionNote: LINE_NOTE,
  },
  {
    id: "inking", label: { ko: "펜선 정리", en: "Refine ink lines" },
    description: { ko: "거친 스케치의 펜선과 선 끝을 정리해요.", en: "Refine a sketch's ink lines and tapered strokes." },
    execution: "generation", source: "required", secondary: "none", promptRequired: false,
    controls: ["prompt", "fidelity", "detail", "lineWidth", "taper", "transparentOutput", "seed"], executionNote: LINE_NOTE,
  },
  {
    id: "flat-color", label: { ko: "밑색 칠하기", en: "Apply flat colors" },
    description: { ko: "선화에 참고 이미지의 밑색을 입히고 색상별 편집 레이어로 나눠요.", en: "Fill line art from a color reference, then separate the result into editable color layers." },
    execution: "generation", source: "required", secondary: "required",
    secondaryLabel: { ko: "색 참고 이미지", en: "Color reference" }, promptRequired: false,
    controls: ["prompt", "fidelity", "preserveColors", "seed"], executionNote: {
      ko: `${GENERATION_NOTE.ko} 생성한 그림의 색과 투명도를 보존해 최대 8개 색상군으로 나눠요. 큰 이미지는 레이어 수가 줄어들며, 인물 부위나 가려진 배경을 복원하지 않아요.`,
      en: `${GENERATION_NOTE.en} Preserve generated colors and transparency in up to eight color groups. Larger images use fewer layers; body parts and hidden backgrounds are not reconstructed.`,
    },
  },
  {
    id: "coloring", label: { ko: "채색 완성", en: "Finish coloring" },
    description: { ko: "선화와 채색 참고를 함께 사용해 색과 질감을 완성해요.", en: "Finish color and texture using line art and a coloring reference." },
    execution: "generation", source: "required", secondary: "required",
    secondaryLabel: { ko: "채색 참고 이미지", en: "Coloring reference" }, promptRequired: false,
    controls: ["prompt", "style", "fidelity", "detail", "preserveColors", "seed"], executionNote: GENERATION_NOTE,
  },
  {
    id: "shading", label: { ko: "명암 넣기", en: "Add shading" },
    description: { ko: "빛의 방향과 높이에 맞춰 명암 레이어를 만들어요.", en: "Create a shading layer from the light direction and elevation." },
    execution: "local", source: "required", secondary: "none", promptRequired: false,
    controls: ["lightAzimuth", "lightElevation", "lightStrength", "shadowStyle", "transparentOutput"],
    executionNote: {
      ko: "이 기기에서 윤곽을 바탕으로 명암을 계산합니다. 실제 3D 깊이나 재질을 추정하는 AI는 아닙니다.",
      en: "Shading is calculated from the silhouette on this device. It does not infer true 3D depth or material with AI.",
    },
  },
  {
    id: "camera-angle", label: { ko: "시점 바꾸기", en: "Change the viewpoint" },
    description: { ko: "원본을 참고해 수평·수직 시점과 화면 거리를 바꿔 그려요.", en: "Redraw the source from a requested horizontal and vertical viewpoint and framing." },
    execution: "generation", source: "required", secondary: "none", promptRequired: false,
    controls: ["prompt", "fidelity", "horizontalAngle", "verticalAngle", "zoom", "preserveColors", "seed"], executionNote: GENERATION_NOTE,
  },
  {
    id: "pose-transfer", label: { ko: "포즈 옮기기", en: "Transfer a pose" },
    description: { ko: "원본 인물에 두 번째 이미지의 자세를 참고해 적용해요.", en: "Redraw the source character using the second image's pose." },
    execution: "generation", source: "required", secondary: "required",
    secondaryLabel: { ko: "포즈 참고 이미지", en: "Pose reference" }, promptRequired: false,
    controls: ["prompt", "fidelity", "poseStrength", "preserveColors", "seed"], executionNote: GENERATION_NOTE,
  },
  {
    id: "photo-lineart", label: { ko: "사진을 선화로", en: "Photo to line art" },
    description: { ko: "사진의 공간과 물체를 선으로 다시 그려요.", en: "Redraw a photograph's spaces and objects as line art." },
    execution: "generation", source: "required", secondary: "none", promptRequired: false,
    controls: ["prompt", "fidelity", "detail", "lineWidth", "taper", "transparentOutput", "seed"], executionNote: LINE_NOTE,
  },
  {
    id: "remove-background", label: { ko: "배경 지우기", en: "Remove the background" },
    description: { ko: "피사체를 남기고 배경을 투명하게 만들어요.", en: "Keep the subject and make the background transparent." },
    execution: "local", source: "required", secondary: "none", promptRequired: false, controls: [],
    executionNote: {
      ko: "이 기기에서 배경 제거 모델을 실행합니다. 실행한 모델과 대체 처리 여부는 결과에 표시합니다.",
      en: "A background-removal model runs on this device. The result identifies the model and any fallback used.",
    },
  },
  {
    id: "separate-layers", label: { ko: "레이어 나누기", en: "Separate layers" },
    description: { ko: "한 장의 그림을 색과 밝기에 따라 편집할 레이어로 나눠요.", en: "Split an image into editable layers by color and luminance." },
    execution: "local", source: "required", secondary: "none", promptRequired: false,
    controls: ["separateBackground"],
    executionNote: {
      ko: "원본 픽셀을 나누어 레이어로 만듭니다. 가려진 부분을 복원하거나 인물·물체의 의미를 판단하지 않습니다.",
      en: "The source pixels are partitioned into layers. This does not reconstruct hidden regions or identify semantic objects.",
    },
  },
  {
    id: "upscale", label: { ko: "해상도 높이기", en: "Upscale an image" },
    description: { ko: "그림의 가로·세로 크기를 두 배 또는 네 배로 키워요.", en: "Increase the image's width and height by two or four times." },
    execution: "local", source: "required", secondary: "none", promptRequired: false,
    controls: ["upscaleFactor"],
    executionNote: {
      ko: "이 기기의 확대 처리를 사용합니다. 실행한 모델 또는 보간 방식과 대체 처리 여부는 결과에 표시합니다.",
      en: "Upscaling runs on this device. The result identifies the model or interpolation method and any fallback used.",
    },
  },
];

export function getIllustrationTool(id: IllustrationToolId): IllustrationToolDefinition {
  const tool = ILLUSTRATION_TOOLS.find((candidate) => candidate.id === id);
  if (!tool) throw new Error("알 수 없는 작화 도구예요.");
  return tool;
}

export function isIllustrationToolId(value: unknown): value is IllustrationToolId {
  return typeof value === "string" && ILLUSTRATION_TOOL_IDS.some((id) => id === value);
}
