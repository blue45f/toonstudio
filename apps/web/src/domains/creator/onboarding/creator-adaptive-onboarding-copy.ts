import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { creatorRoleDefinition, creatorText, type CreatorExperienceLevel, type CreatorRoleId, type CreatorRoleLocale } from "@/shared/lib/creator-role-contract";
import type { CreatorAccountContext, CreatorRoleUsageGoal, CreatorWorkspaceMode } from "@/shared/lib/creator-role-workspace-contract";

export const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("CreatorAdaptiveOnboardingGate", ko, en);

export const GOAL_LABELS: Readonly<Record<CreatorRoleUsageGoal, { ko: string; en: string }>> = {
  learning: { ko: "웹툰 제작 배우기", en: "Learn webtoon production" },
  "first-project": { ko: "첫 작품 만들기", en: "Create my first project" },
  "personal-project": { ko: "개인 작품 제작", en: "Personal project" },
  serialization: { ko: "연재 작품 제작", en: "Serialized production" },
  "drawing-practice": { ko: "그림·작화 연습", en: "Drawing practice" },
  "story-writing": { ko: "스토리·대본 집필", en: "Story writing" },
  "character-building": { ko: "캐릭터 제작", en: "Character creation" },
  "team-production": { ko: "팀 협업", en: "Team production" },
  portfolio: { ko: "포트폴리오 제작", en: "Portfolio" },
  "studio-management": { ko: "제작팀 관리", en: "Studio management" },
  education: { ko: "학생 교육·수업", en: "Teaching & education" },
  outsourcing: { ko: "외주 작업", en: "Freelance work" },
};

export const ACCOUNT_CONTEXT_COPY: Readonly<Record<CreatorAccountContext, {
  ko: string;
  en: string;
  descriptionKo: string;
  descriptionEn: string;
}>> = {
  individual: {
    ko: "개인 창작",
    en: "Individual",
    descriptionKo: "혼자 만들거나 개인 프로젝트 중심으로 작업해요.",
    descriptionEn: "Create solo or focus on personal projects.",
  },
  education: {
    ko: "교육",
    en: "Education",
    descriptionKo: "학생, 수강생, 강사처럼 배우고 가르치는 흐름에서 써요.",
    descriptionEn: "Use learning and teaching workflows for students or educators.",
  },
  studio: {
    ko: "팀 · 스튜디오",
    en: "Team · Studio",
    descriptionKo: "여러 역할이 함께 만들고 일정, 검수, 인계를 관리해요.",
    descriptionEn: "Coordinate roles, schedules, reviews and handoffs across a team.",
  },
};

export const EXPERIENCE_COPY: Readonly<Record<CreatorExperienceLevel, {
  ko: string;
  en: string;
  descriptionKo: string;
  descriptionEn: string;
}>> = {
  beginner: {
    ko: "처음 · 입문",
    en: "Beginner",
    descriptionKo: "제작 흐름과 도구 안내가 도움이 돼요.",
    descriptionEn: "More guidance around workflow and tools is useful.",
  },
  experienced: {
    ko: "경험 있음",
    en: "Experienced",
    descriptionKo: "기본 제작 흐름을 알고 직접 선택하며 작업해요.",
    descriptionEn: "You know the core workflow and prefer choosing tools directly.",
  },
  professional: {
    ko: "현업 · 전문",
    en: "Professional",
    descriptionKo: "연재, 외주, 납품처럼 빠른 작업 동선이 중요해요.",
    descriptionEn: "Fast paths matter for serialization, client work and delivery.",
  },
};

export const MODE_COPY: Readonly<Record<CreatorWorkspaceMode, {
  ko: string;
  en: string;
  descriptionKo: string;
  descriptionEn: string;
}>> = {
  guided: {
    ko: "안내 중심",
    en: "Guided",
    descriptionKo: "큰 동선과 설명, 학습 도움을 더 많이 보여줘요.",
    descriptionEn: "Shows clearer actions, explanations and learning help.",
  },
  creator: {
    ko: "창작 중심",
    en: "Creator",
    descriptionKo: "창작 도구와 안내의 균형을 맞춘 기본 작업 환경이에요.",
    descriptionEn: "Balances creation tools with lightweight guidance.",
  },
  production: {
    ko: "제작 중심",
    en: "Production",
    descriptionKo: "현업 제작에 맞춰 한 화면에 정보를 더 보여 주고 작업 동선을 줄여요.",
    descriptionEn: "Increases information density and fast production paths.",
  },
};

// 단계 축소(first-run F2.2 잔여): 목적과 작업 방식은 둘 다 가벼운 선택이라 한 화면으로 합쳤다.
// 남은 선택은 전부 완료 후 설정에서 바꿀 수 있다.
export const STEP_LABELS = [
  { ko: "환경 · 경험", en: "Context" },
  { ko: "역할", en: "Roles" },
  { ko: "목적 · 작업 방식", en: "Goals & collaboration" },
  { ko: "화면", en: "Workspace" },
  { ko: "미리보기", en: "Preview" },
] as const;

export function localized(_locale: CreatorRoleLocale, ko: string, en: string): string {
  return bi(ko, en);
}

export function selectedRoleLabel(role: CreatorRoleId, locale: CreatorRoleLocale): string {
  const definition = creatorRoleDefinition(role);
  return definition ? creatorText(definition.shortLabel, locale) : role;
}

export function toggleDistinct<T>(values: readonly T[], value: T, maximum: number): T[] {
  if (values.includes(value)) return values.filter((entry) => entry !== value);
  if (values.length >= maximum) return [...values];
  return [...values, value];
}

/** 창 바깥에서 초점을 쥐고 있던 요소. 창을 닫으면 이 자리로 돌려준다. */
export function focusedOutside(dialog: HTMLElement | null): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body || dialog?.contains(active)) return null;
  return active;
}
