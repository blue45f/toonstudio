export type CharacterExpressionId =
  | "neutral"
  | "happy"
  | "shy"
  | "surprised"
  | "angry"
  | "sad"
  | "flustered"
  | "smug"
  | "tired"
  | "sparkle"
  | "suspicious"
  | "blank";

export type CharacterPoseId =
  | "standing"
  | "wave"
  | "arms-crossed"
  | "pointing"
  | "cheer"
  | "thinking"
  | "running"
  | "sitting"
  | "bow"
  | "look-back";

export interface CharacterOutfitOption {
  readonly id: string;
  readonly labelKo: string;
  readonly categoryKo: string;
}

export const CHARACTER_EXPRESSION_OPTIONS: readonly {
  readonly id: CharacterExpressionId;
  readonly labelKo: string;
  readonly nuanceKo: string;
}[] = Object.freeze([
  { id: "neutral", labelKo: "기본", nuanceKo: "담담한 일상 톤" },
  { id: "happy", labelKo: "활짝 웃음", nuanceKo: "밝은 긍정 리액션" },
  { id: "shy", labelKo: "수줍은 미소", nuanceKo: "볼 붉힘·설렘" },
  { id: "surprised", labelKo: "깜짝 놀람", nuanceKo: "눈 크게·충격" },
  { id: "angry", labelKo: "버럭 분노", nuanceKo: "눈썹 찡그림·강조" },
  { id: "sad", labelKo: "눈물 슬픔", nuanceKo: "울먹임·상심" },
  { id: "flustered", labelKo: "식은땀 당황", nuanceKo: "어쩔 줄 모름" },
  { id: "smug", labelKo: "의기양양", nuanceKo: "자신만만·장난기" },
  { id: "tired", labelKo: "지침 피곤", nuanceKo: "다크서클·탈진" },
  { id: "sparkle", labelKo: "반짝 설렘", nuanceKo: "기대감·동경" },
  { id: "suspicious", labelKo: "의심 째려봄", nuanceKo: "반신반의 시선" },
  { id: "blank", labelKo: "멍함", nuanceKo: "정적·무표정 개그" },
]);

export const CHARACTER_POSE_OPTIONS: readonly {
  readonly id: CharacterPoseId;
  readonly labelKo: string;
  readonly tagKo: string;
}[] = Object.freeze([
  { id: "standing", labelKo: "기본 서기", tagKo: "정면" },
  { id: "wave", labelKo: "손 흔들기", tagKo: "인사" },
  { id: "arms-crossed", labelKo: "팔짱 끼기", tagKo: "단호" },
  { id: "pointing", labelKo: "손가락 가리키기", tagKo: "설명" },
  { id: "cheer", labelKo: "양손 번쩍", tagKo: "환호" },
  { id: "thinking", labelKo: "턱 괴고 고민", tagKo: "추리" },
  { id: "running", labelKo: "달리기", tagKo: "역동" },
  { id: "sitting", labelKo: "의자 앉기", tagKo: "대화" },
  { id: "bow", labelKo: "고개 숙여 인사", tagKo: "예의" },
  { id: "look-back", labelKo: "뒤돌아보기", tagKo: "여운" },
]);

export const CHARACTER_OUTFIT_OPTIONS: readonly CharacterOutfitOption[] = Object.freeze([
  { id: "casual-daily", labelKo: "일상 캐주얼", categoryKo: "데일리" },
  { id: "school-summer", labelKo: "교복 하복", categoryKo: "학원" },
  { id: "office-suit", labelKo: "오피스 정장", categoryKo: "직장" },
  { id: "tracksuit", labelKo: "트레이닝복", categoryKo: "홈웨어" },
  { id: "fantasy-dress", labelKo: "로판 드레스", categoryKo: "판타지" },
  { id: "winter-coat", labelKo: "겨울 코트", categoryKo: "계절" },
]);

/** 사용자가 결과를 확인하고 적용한 캐릭터 수정 지시. 미지정 항목은 추정하지 않는다. */
export interface CharacterImagePreset {
  readonly expressionId?: CharacterExpressionId;
  readonly poseId?: CharacterPoseId;
  readonly outfitId?: string;
}

export const DEFAULT_CHARACTER_IMAGE_PRESET = {
  expressionId: "neutral", poseId: "standing", outfitId: "casual-daily",
} as const;

/** 가져온 원고의 선택값도 실제 지원하는 항목만 사용한다. */
export function readCharacterImagePreset(value: unknown): CharacterImagePreset {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const expression = "expressionId" in value
    ? CHARACTER_EXPRESSION_OPTIONS.find((item) => item.id === value.expressionId) : undefined;
  const pose = "poseId" in value
    ? CHARACTER_POSE_OPTIONS.find((item) => item.id === value.poseId) : undefined;
  const outfit = "outfitId" in value
    ? CHARACTER_OUTFIT_OPTIONS.find((item) => item.id === value.outfitId) : undefined;
  return {
    ...(expression ? { expressionId: expression.id } : {}),
    ...(pose ? { poseId: pose.id } : {}),
    ...(outfit ? { outfitId: outfit.id } : {}),
  };
}
