import type { WebtoonStageId } from "@/shared/navigation/webtoon-stages";

/** 한 컷이 완성되는 일곱 단계. 이름표는 두 글자, 갈 곳은 그 단계의 실제 도구다. */
export const STAGE_CUT_STEPS: readonly { readonly id: WebtoonStageId; readonly ko: string; readonly en: string }[] = [
  { id: "plan", ko: "기획", en: "Plan" },
  { id: "world", ko: "인물", en: "Cast" },
  { id: "script", ko: "콘티", en: "Board" },
  { id: "art", ko: "작화", en: "Ink" },
  { id: "review", ko: "검수", en: "Review" },
  { id: "save", ko: "저장", en: "Save" },
  { id: "release", ko: "연재", en: "Series" },
];
