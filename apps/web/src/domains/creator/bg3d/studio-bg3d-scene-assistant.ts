export type StudioBg3dAssistantStep = "choose" | "arrange" | "frame" | "finish";
export type StudioBg3dAssistantGoal = "background" | "character" | "props";
export type StudioBg3dAssistantSheetState = "peek" | "half" | "full";
export type StudioBg3dAssistantOutputStyle = "color" | "line" | "tone" | "reference";

export const STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS: Readonly<Record<"translate" | "rotate" | "scale", string>> = Object.freeze({
  translate: "위치 옮기기",
  rotate: "방향 바꾸기",
  scale: "크게·작게",
});

export interface StudioBg3dAssistantScenePreset {
  readonly id: string;
  readonly templateId: string;
  readonly title: string;
  readonly description: string;
  readonly image: string;
  readonly badge: string;
  readonly cameraPreset: string;
  readonly featured?: boolean;
}

export const STUDIO_BG3D_ASSISTANT_STEPS: readonly {
  readonly id: StudioBg3dAssistantStep;
  readonly number: number;
  readonly label: string;
  readonly shortLabel: string;
}[] = Object.freeze([
  { id: "choose", number: 1, label: "장면 고르기", shortLabel: "선택" },
  { id: "arrange", number: 2, label: "배치·포즈", shortLabel: "배치" },
  { id: "frame", number: 3, label: "구도 잡기", shortLabel: "구도" },
  { id: "finish", number: 4, label: "작화 적용", shortLabel: "적용" },
]);

const ART_ROOT = "/assets/studio/scene-assistant/imagegen25-v1";

export const STUDIO_BG3D_ASSISTANT_SCENES: readonly StudioBg3dAssistantScenePreset[] = Object.freeze([
  {
    id: "classroom",
    templateId: "classroom",
    title: "교실",
    description: "대화, 수업, 청춘 장면에 바로 쓰는 창가 교실",
    image: `${ART_ROOT}/classroom.webp`,
    badge: "일상",
    cameraPreset: "threeQuarter",
    featured: true,
  },
  {
    id: "cafe",
    templateId: "cafe",
    title: "카페",
    description: "2인 대화와 로맨스 컷에 맞는 따뜻한 실내",
    image: `${ART_ROOT}/cafe.webp`,
    badge: "로맨스",
    cameraPreset: "close",
    featured: true,
  },
  {
    id: "city",
    templateId: "street_avenue",
    title: "도심 거리",
    description: "야간, 액션, 현대극에 어울리는 깊이 있는 거리",
    image: `${ART_ROOT}/city.webp`,
    badge: "도시",
    cameraPreset: "wide",
    featured: true,
  },
  {
    id: "rooftop",
    templateId: "rooftop",
    title: "노을 옥상",
    description: "고백, 독백, 대치 장면에 어울리는 감성적인 옥상",
    image: `${ART_ROOT}/rooftop.webp`,
    badge: "드라마",
    cameraPreset: "low",
  },
  {
    id: "bedroom",
    templateId: "bedroom",
    title: "밤의 방",
    description: "일상, 메신저, 독백 컷에 맞는 개인 공간",
    image: `${ART_ROOT}/bedroom.webp`,
    badge: "일상",
    cameraPreset: "close",
  },
  {
    id: "palace",
    templateId: "ancient_palace",
    title: "고풍 궁궐",
    description: "사극과 로맨스 판타지에 어울리는 넓은 궁궐 마당",
    image: `${ART_ROOT}/palace.webp`,
    badge: "사극",
    cameraPreset: "wide",
  },
  {
    id: "fantasy",
    templateId: "fantasy_dungeon_hall",
    title: "판타지 유적",
    description: "전투와 모험 컷에 깊이를 더하는 거대한 공간",
    image: `${ART_ROOT}/fantasy.webp`,
    badge: "판타지",
    cameraPreset: "low",
  },
  {
    id: "sf",
    templateId: "space_station_bridge",
    title: "SF 함교",
    description: "미래 도시와 우주 장면에 어울리는 영화 같은 함교",
    image: `${ART_ROOT}/sf.webp`,
    badge: "SF",
    cameraPreset: "wide",
  },
  {
    id: "action",
    templateId: "post_apocalyptic_ruins",
    title: "폐허 거점",
    description: "추격, 전투, 재난 장면에 맞는 강한 원근 공간",
    image: `${ART_ROOT}/action.webp`,
    badge: "액션",
    cameraPreset: "threeQuarter",
  },
]);

export const STUDIO_BG3D_ASSISTANT_HERO = `${ART_ROOT}/scene-assistant-hero.webp`;
export const STUDIO_BG3D_ASSISTANT_CAMERA_PRESETS = Object.freeze([
  { id: "threeQuarter", label: "3/4 시점", description: "인물과 공간이 함께 보이는 기본 구도" },
  { id: "front", label: "정면", description: "대화와 설명 컷에 안정적인 아이레벨 시점" },
  { id: "low", label: "로우앵글", description: "긴장감과 인물의 위압감·힘을 강조" },
  { id: "high", label: "하이앵글", description: "공간 관계와 압박감·고립감을 표현" },
  { id: "dutch", label: "더치앵글", description: "기울어진 구도로 불안과 충격 연출" },
  { id: "overShoulder", label: "오버더숄더", description: "어깨 너머로 대화 상대와 거리감 강조" },
  { id: "wide", label: "와이드", description: "장소 전체와 동선을 함께 보기" },
  { id: "close", label: "클로즈업", description: "표정과 소품을 가까이 보여 주기" },
] as const);

export const STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES = Object.freeze([
  {
    id: "color",
    label: "컬러 배경",
    description: "재질색과 명암을 유지해 바로 사용",
  },
  {
    id: "line",
    label: "선화 가이드",
    description: "배경선을 중심으로 직접 작화하기",
  },
  {
    id: "tone",
    label: "톤 배경",
    description: "흑백 원고에 맞는 셀 명암과 톤",
  },
  {
    id: "reference",
    label: "참고 이미지",
    description: "가볍게 깔고 위에 직접 그리기",
  },
] as const satisfies readonly {
  readonly id: StudioBg3dAssistantOutputStyle;
  readonly label: string;
  readonly description: string;
}[]);
export function studioBg3dAssistantStepIndex(step: StudioBg3dAssistantStep): number {
  return STUDIO_BG3D_ASSISTANT_STEPS.findIndex((item) => item.id === step);
}

export function nextStudioBg3dAssistantStep(
  step: StudioBg3dAssistantStep,
): StudioBg3dAssistantStep | null {
  const index = studioBg3dAssistantStepIndex(step);
  return STUDIO_BG3D_ASSISTANT_STEPS[index + 1]?.id ?? null;
}

export function previousStudioBg3dAssistantStep(
  step: StudioBg3dAssistantStep,
): StudioBg3dAssistantStep | null {
  const index = studioBg3dAssistantStepIndex(step);
  return STUDIO_BG3D_ASSISTANT_STEPS[index - 1]?.id ?? null;
}

export function studioBg3dAssistantOutputSettings(style: StudioBg3dAssistantOutputStyle) {
  if (style === "line") {
    return { lineArtPreview: true, tone: { mode: "none" as const, opacity: 0 } };
  }
  if (style === "tone") {
    return {
      lineArtPreview: true,
      tone: { mode: "cel" as const, type: "grayscale" as const, opacity: 0.92 },
    };
  }
  if (style === "reference") {
    return {
      lineArtPreview: false,
      tone: { mode: "flat" as const, type: "color" as const, opacity: 0.55 },
    };
  }
  return {
    lineArtPreview: false,
    tone: { mode: "flat" as const, type: "color" as const, opacity: 1 },
  };
}

/** 저장한 출력 설정은 편집 중 잠시 끌 수 있는 선화 미리보기와 분리한다. */
export function studioBg3dSavedOutputStyle(
  line: { readonly enabled?: boolean } | undefined,
  tone: { readonly mode?: string; readonly type?: string; readonly opacity?: number } | undefined,
): StudioBg3dAssistantOutputStyle {
  if (line?.enabled && tone?.mode === "none") return "line";
  if (line?.enabled || (tone?.mode !== "none" && tone?.type === "grayscale")) return "tone";
  if (tone?.mode === "flat" && tone.type === "color"
    && tone.opacity === studioBg3dAssistantOutputSettings("reference").tone.opacity) return "reference";
  return "color";
}

export interface StudioBg3dAssistantStyleInput {
  readonly operation?: string;
  readonly ltLineSettings?: {
    readonly enabled?: boolean;
    readonly depthEnabled?: boolean;
    readonly depthOutlineOnly?: boolean;
    readonly textureLineEnabled?: boolean;
    readonly interiorSuppressionEnabled?: boolean;
    readonly interiorSuppressionStrength?: number;
  };
  readonly ltToneSettings?: { readonly mode?: string; readonly type?: string; readonly opacity?: number };
}

/** 새 컷의 기본 재질선은 첫 삽입에서 끈다. 표시도 실제 삽입 결과에 맞춘다. */
export function studioBg3dAssistantSceneStyle(host: StudioBg3dAssistantStyleInput): StudioBg3dAssistantOutputStyle {
  const { ltLineSettings: line, ltToneSettings: tone } = host;
  if (host.operation !== "update" && line?.textureLineEnabled && line.depthEnabled === false
    && (!tone || (tone.mode === "flat" && tone.type === "color" && tone.opacity === 1))) return "color";
  return studioBg3dSavedOutputStyle(line, tone);
}

export function studioBg3dAssistantLineSettings(style: StudioBg3dAssistantOutputStyle) {
  if (style === "line") {
    return {
      enabled: true,
      depthEnabled: true,
      depthOutlineOnly: true,
      textureLineEnabled: false,
      interiorSuppressionEnabled: true,
      interiorSuppressionStrength: 0.6,
    };
  }
  if (style === "tone") {
    return {
      enabled: true,
      depthEnabled: true,
      depthOutlineOnly: true,
      textureLineEnabled: false,
    };
  }
  // 컬러 배경·참고 이미지는 기본 선화·재질선(Sobel/Laplacian)이 텍스처를 검게 뭉개지 않도록 선화를 끈다.
  return {
    enabled: false,
    textureLineEnabled: false,
  };
}

export function resolveStudioBg3dAssistantInsertLineOverride(
  style: StudioBg3dAssistantOutputStyle,
  currentLine:
    | {
        readonly enabled?: boolean;
        readonly depthEnabled?: boolean;
        readonly textureLineEnabled?: boolean;
      }
    | undefined,
) {
  const suppressDefaultLineCrush =
    (style === "color" || style === "reference") && currentLine?.enabled !== false;
  const refineDefaultLineContour =
    (style === "line" || style === "tone")
    && currentLine?.textureLineEnabled === true
    && currentLine?.depthEnabled === false;
  return suppressDefaultLineCrush || refineDefaultLineContour
    ? studioBg3dAssistantLineSettings(style)
    : null;
}

/** 카드가 바꾸는 값만 대조한다. 숨은 톤 설정과 그대로 유지하는 펜 두께는 비교 대상이 아니다. */
export function studioBg3dMatchedOutputStyle(
  host: StudioBg3dAssistantStyleInput,
  style = studioBg3dAssistantSceneStyle(host),
): StudioBg3dAssistantOutputStyle | null {
  const { ltLineSettings: line, ltToneSettings: tone } = host;
  const preset = studioBg3dAssistantOutputSettings(style).tone;
  if (tone && (tone.mode !== preset.mode || (preset.mode !== "none"
    && (tone.type !== preset.type || tone.opacity !== preset.opacity)))) return null;
  const override = host.operation === "update" ? null : resolveStudioBg3dAssistantInsertLineOverride(style, line);
  const active = override ?? line;
  const desired = studioBg3dAssistantLineSettings(style);
  if (!desired.enabled) return active?.enabled ? null : style;
  if (!active?.enabled || active.depthEnabled !== desired.depthEnabled || active.depthOutlineOnly !== desired.depthOutlineOnly
    || active.textureLineEnabled !== desired.textureLineEnabled) return null;
  if (desired.interiorSuppressionEnabled && (!active.interiorSuppressionEnabled
    || active.interiorSuppressionStrength !== desired.interiorSuppressionStrength)) return null;
  return style;
}

/** 단계마다 하나뿐인 큰 단추의 이름. */
export function studioBg3dAssistantStepAction(step: StudioBg3dAssistantStep): string {
  if (step === "choose") return "다음: 배치하기";
  if (step === "arrange") return "다음: 구도 잡기";
  if (step === "frame") return "다음: 작화 스타일";
  return "현재 컷에 적용";
}
