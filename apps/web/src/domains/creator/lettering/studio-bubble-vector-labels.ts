import type { BubbleVariant } from "../studio-assets";
import type {
  EdArtboardPresetId, EdSpeechBubbleEmotionType, EdSpeechBubbleShapeType,
} from "./studio-smart-editor-magic-suite";

type Label = readonly [ko: string, en: string];

// SVG의 모양과 대사를 편집할 기본 말풍선은 서로 다른 명령으로 넣는다.
export const VECTOR_BUBBLES = [
  { id: "Ellipse", label: ["타원", "Oval"], variant: "speech", ink: "var(--spectrum-pigment-3d, var(--color-cool))" },
  { id: "Rectangle", label: ["사각", "Box"], variant: "box", ink: "var(--spectrum-pigment-market, var(--color-good))" },
  { id: "Shout", label: ["외침", "Shout"], variant: "shout", ink: "var(--spectrum-pigment-draw, var(--color-accent))" },
  { id: "Thought", label: ["생각", "Thought"], variant: "thought", ink: "var(--spectrum-pigment-collab, var(--color-cool))" },
  { id: "SelfTalk", label: ["독백", "Aside"], variant: "whisper", ink: "var(--spectrum-pigment-character, var(--color-warn))" },
  { id: "Squircle", label: ["둥근 사각", "Rounded"], variant: "speech", ink: "var(--color-accent-2)" },
] as const satisfies readonly {
  id: EdSpeechBubbleShapeType;
  label: Label;
  variant: BubbleVariant;
  ink: string;
}[];

export const BUBBLE_EMOTIONS = [
  { id: "General", label: ["일반", "Neutral"] },
  { id: "Daily", label: ["일상", "Everyday"] },
  { id: "Serious", label: ["진지", "Serious"] },
  { id: "Action", label: ["액션", "Action"] },
  { id: "Comedy", label: ["코미디", "Comedy"] },
  { id: "Fury", label: ["격노", "Fury"] },
  { id: "Custom", label: ["직접 조절", "Custom"] },
] as const satisfies readonly { id: EdSpeechBubbleEmotionType; label: Label }[];

export const ARTBOARD_LABELS: Record<EdArtboardPresetId, Label> = {
  Webtoon: ["웹툰", "Webtoon"],
  Naver: ["네이버 웹툰", "Naver Webtoon"],
  Kakao: ["카카오페이지", "KakaoPage"],
  A4: ["A4 인쇄", "A4 print"],
  A3: ["A3 포스터", "A3 poster"],
  A2: ["A2 인쇄", "A2 print"],
  SocialMedia: ["정사각 카드", "Square post"],
  Presentation: ["발표용 16:9", "Slides 16:9"],
  Custom: ["직접 입력", "Custom size"],
};
