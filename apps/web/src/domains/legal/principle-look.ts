import type { SceneId } from "@/shared/components/scene/scene-media";

/** 원칙마다 장면 하나와 여섯 글자 이하 이름. 자세한 글은 타일을 펼치면 나온다. */
export const PRINCIPLE_LOOK: Readonly<Record<string, { scene: SceneId; ko: string; en: string }>> = {
  "one-studio": { scene: "desk", ko: "한 작업실", en: "One studio" },
  "workflow-first": { scene: "signpost", ko: "할 일 먼저", en: "Task first" },
  "professional-and-clear": { scene: "brushes", ko: "깊고 쉽게", en: "Deep & clear" },
  "creator-control": { scene: "key", ko: "내 작품", en: "Your work" },
  "ai-assistance": { scene: "wand", ko: "AI는 보조", en: "AI assists" },
  "open-portability": { scene: "basket", ko: "내 파일", en: "Your files" },
  "coordination-not-surveillance": { scene: "pinboard", ko: "감시 없이", en: "No watching" },
  "sustainable-production": { scene: "sunset", ko: "오래 그리기", en: "Sustainable" },
  "platform-neutral": { scene: "harbor", ko: "어디든 연재", en: "Any platform" },
  "transparent-revenue": { scene: "stall", ko: "투명한 요금", en: "Clear fees" },
  "safe-community": { scene: "together", ko: "안전한 모임", en: "Safe space" },
  "accessible-by-default": { scene: "door", ko: "모두 쓰게", en: "For all" },
};
