import type { BilingualText } from "@/shared/lib/i18n-bilingual-copy";

export type ParticipationRole = "reader" | "creator" | "updates";
export type ParticipationAge = "under14" | "14-17" | "18-29" | "30-44" | "45-plus" | "undisclosed";
export interface ParticipationOption extends BilingualText { readonly value: string }
export interface ParticipationQuestion extends BilingualText {
  readonly id: string;
  readonly kind: "age" | "single" | "multi" | "number" | "text" | "review";
  readonly options?: readonly ParticipationOption[];
  readonly limit?: number;
  readonly other?: { readonly id: string; readonly limit: number; readonly label: BilingualText };
  readonly note?: { readonly id: string; readonly limit: number; readonly label: BilingualText };
  readonly hint?: BilingualText;
}

export const AGE_OPTIONS: readonly ParticipationOption[] = [
  { value: "under14", ko: "만 14세 미만", en: "Under 14" },
  { value: "14-17", ko: "만 14–17세", en: "14–17" },
  { value: "18-29", ko: "만 18–29세", en: "18–29" },
  { value: "30-44", ko: "만 30–44세", en: "30–44" },
  { value: "45-plus", ko: "만 45세 이상", en: "45 or older" },
  { value: "undisclosed", ko: "밝히지 않을게요", en: "Prefer not to say" },
];

const NEED: readonly ParticipationOption[] = [
  { value: "essential", ko: "꼭 필요해요", en: "Essential" },
  { value: "useful", ko: "도움이 될 것 같아요", en: "Could be useful" },
  { value: "neutral", ko: "어느 쪽도 아니에요", en: "Neutral" },
  { value: "unneeded", ko: "지금은 필요하지 않아요", en: "Not needed right now" },
  { value: "unsure", ko: "아직 잘 모르겠어요", en: "Not sure yet" },
];
const INTENT: readonly ParticipationOption[] = [
  { value: "yes", ko: "참여하고 싶어요", en: "Yes, I am interested" },
  { value: "maybe", ko: "조건을 보고 결정할게요", en: "I would consider it" },
  { value: "no", ko: "계획이 없어요", en: "Not planning to" },
];
const AGE: ParticipationQuestion = {
  id: "ageGroup", kind: "age", ko: "어느 연령대에 속하나요?", en: "What is your age group?", options: AGE_OPTIONS,
  hint: { ko: "건너뛰면 연령 미공개로 기록해요. 만 14세 미만이거나 연령을 밝히지 않으면 연락처를 받지 않아요.", en: "Skipping records “prefer not to say.” Contact details are unavailable for anyone under 14 or who does not disclose an age group." },
};
const REVIEW: ParticipationQuestion = {
  id: "review", kind: "review", ko: "보내기 전에 확인해 주세요", en: "Review before sending",
};
const BUDGET_HINT: BilingualText = {
  ko: "원 단위의 예상 금액이에요. 결제나 후원 약정이 아니며 0원 또는 건너뛰기도 가능해요.",
  en: "Enter an estimated amount in Korean won. This is not a payment or funding commitment. Zero or skip is welcome.",
};
const PRIVATE_HINT: BilingualText = {
  ko: "이름·이메일·전화번호 등 개인 연락처는 답변에 적지 마세요.",
  en: "Do not include names, email addresses, phone numbers, or other personal contact details in your answers.",
};

/** 공개 설문의 단계와 입력 방식을 참고해 툰스튜디오 목적에 맞게 독자 작성한 질문이다. */
export const READER_QUESTIONS: readonly ParticipationQuestion[] = [
  AGE,
  { id: "need", kind: "single", ko: "독자와 창작자가 다음 작품을 함께 준비하는 공간이 필요한가요?", en: "Would a place for readers and creators to plan future work be useful?", options: NEED },
  { id: "useIntent", kind: "single", ko: "작품의 다음 시즌을 준비하는 과정에 참여하고 싶나요?", en: "Would you like to take part in preparing a work’s next season?", options: INTENT },
  { id: "purchases", kind: "multi", ko: "최근 작품을 즐기며 이용한 방식을 골라 주세요", en: "How have you enjoyed or supported creative work recently?", options: [
    { value: "episodes", ko: "회차 구매", en: "Purchased episodes" }, { value: "subscription", ko: "구독", en: "Subscriptions" },
    { value: "support", ko: "창작자 후원", en: "Creator support" }, { value: "merchandise", ko: "굿즈 구매", en: "Merchandise" },
    { value: "none", ko: "이용한 적 없어요", en: "None of these" },
  ] },
  { id: "monthlyBudget", kind: "single", ko: "한 달에 작품을 즐기는 데 어느 정도 쓰나요?", en: "About how much do you spend on creative work each month?", options: [
    { value: "none", ko: "0원", en: "₩0" }, { value: "under10000", ko: "1만 원 미만", en: "Under ₩10,000" },
    { value: "10000-29999", ko: "1만–3만 원 미만", en: "₩10,000–29,999" }, { value: "30000-49999", ko: "3만–5만 원 미만", en: "₩30,000–49,999" },
    { value: "50000-plus", ko: "5만 원 이상", en: "₩50,000 or more" },
  ] },
  { id: "seasonBudget", kind: "number", ko: "새 시즌을 함께 준비한다면 얼마를 생각하나요?", en: "What amount would you consider for helping prepare a new season?", limit: 1_000_000, hint: BUDGET_HINT },
  { id: "supportIntent", kind: "single", ko: "진행 소식을 보며 창작자를 계속 응원하고 싶나요?", en: "Would you like to keep supporting a creator through progress updates?", options: INTENT },
  { id: "desiredWorks", kind: "text", ko: "어떤 작품이나 이야기를 더 만나고 싶나요?", en: "What kinds of work or stories would you like to see?", limit: 300, hint: PRIVATE_HINT },
  { id: "feedback", kind: "text", ko: "독자 입장에서 바라는 점을 남겨 주세요", en: "What would make this better for you as a reader?", limit: 1_000, hint: PRIVATE_HINT },
  REVIEW,
];

export const CREATOR_QUESTIONS: readonly ParticipationQuestion[] = [
  AGE,
  { id: "need", kind: "single", ko: "창작 과정과 다음 작품 계획을 독자와 나눌 공간이 필요한가요?", en: "Would a place to share your process and future plans with readers be useful?", options: NEED },
  { id: "activity", kind: "multi", ko: "현재 어떤 형태로 창작하고 있나요?", en: "How are you currently creating?", options: [
    { value: "professional", ko: "직업 창작자", en: "Professional" }, { value: "independent", ko: "독립·자율 연재", en: "Independent publishing" },
    { value: "student", ko: "학습·진로 준비", en: "Studying or preparing a career" }, { value: "hobby", ko: "취미 창작", en: "Creating as a hobby" },
    { value: "other", ko: "다른 형태", en: "Another way" },
  ], other: { id: "activityOther", limit: 200, label: { ko: "다른 창작 형태 (선택)", en: "Another way of creating (optional)" } } },
  { id: "painPoints", kind: "multi", ko: "창작을 이어갈 때 무엇이 가장 어렵나요?", en: "What makes it difficult to keep creating?", options: [
    { value: "income", ko: "수입의 불안정", en: "Unpredictable income" }, { value: "discovery", ko: "독자에게 알려지기", en: "Reaching readers" },
    { value: "schedule", ko: "연재 일정", en: "Publishing schedule" }, { value: "feedback", ko: "구체적인 피드백", en: "Useful feedback" },
    { value: "production", ko: "제작 과정", en: "Production process" }, { value: "none", ko: "현재 큰 어려움은 없어요", en: "No major difficulty right now" },
    { value: "other", ko: "다른 어려움", en: "Another difficulty" },
  ], other: { id: "painPointsOther", limit: 200, label: { ko: "다른 어려움 (선택)", en: "Another difficulty (optional)" } } },
  { id: "seasonIntent", kind: "single", ko: "다음 시즌의 계획을 독자에게 제안해 보고 싶나요?", en: "Would you like to propose your next season to readers?", options: INTENT,
    note: { id: "seasonNote", limit: 200, label: { ko: "참여에 필요한 조건 (선택)", en: "Conditions that would help you participate (optional)" } } },
  { id: "audienceSize", kind: "single", ko: "꾸준히 소식을 전할 수 있는 독자가 어느 정도 있나요?", en: "About how many readers can you regularly reach?", options: [
    { value: "none", ko: "아직 없어요", en: "None yet" }, { value: "under100", ko: "100명 미만", en: "Fewer than 100" },
    { value: "100-999", ko: "100–999명", en: "100–999" }, { value: "1000-9999", ko: "1천–1만 명 미만", en: "1,000–9,999" },
    { value: "10000-plus", ko: "1만 명 이상", en: "10,000 or more" },
  ] },
  { id: "episodeTarget", kind: "number", ko: "회차 제작을 이어가기 위한 목표 금액은 얼마인가요?", en: "What amount would help you continue producing an episode?", limit: 10_000_000, hint: BUDGET_HINT },
  { id: "feedback", kind: "text", ko: "작가 입장에서 필요한 지원을 남겨 주세요", en: "What support would help you as a creator?", limit: 1_000, hint: PRIVATE_HINT },
  REVIEW,
];

export function questionsFor(role: ParticipationRole): readonly ParticipationQuestion[] {
  return role === "reader" ? READER_QUESTIONS : role === "creator" ? CREATOR_QUESTIONS : [AGE, REVIEW];
}

export function isParticipationAge(value: string): value is ParticipationAge {
  return AGE_OPTIONS.some((option) => option.value === value);
}
