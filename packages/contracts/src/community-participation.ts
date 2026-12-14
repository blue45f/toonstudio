import { z } from "zod";

export const COMMUNITY_PARTICIPATION_PRIVACY_VERSION = "2026-12-09" as const;
export const COMMUNITY_PARTICIPATION_MAX_BYTES = 16_384;
export const COMMUNITY_PARTICIPATION_RETENTION_DAYS = 180;
export const COMMUNITY_PARTICIPATION_AGE_GROUPS = ["under14", "14-17", "18-29", "30-44", "45-plus", "undisclosed"] as const;
export const COMMUNITY_PARTICIPATION_NEED_OPTIONS = ["essential", "useful", "neutral", "unneeded", "unsure"] as const;
export const COMMUNITY_PARTICIPATION_INTENT_OPTIONS = ["yes", "maybe", "no"] as const;
export const COMMUNITY_PARTICIPATION_PURCHASE_OPTIONS = ["episodes", "subscription", "support", "merchandise", "none"] as const;
export const COMMUNITY_PARTICIPATION_ACTIVITY_OPTIONS = ["professional", "independent", "student", "hobby", "other"] as const;
export const COMMUNITY_PARTICIPATION_PAIN_OPTIONS = ["income", "discovery", "schedule", "feedback", "production", "none", "other"] as const;
export const COMMUNITY_PARTICIPATION_MONTHLY_BUDGET_OPTIONS = ["none", "under10000", "10000-29999", "30000-49999", "50000-plus"] as const;
export const COMMUNITY_PARTICIPATION_AUDIENCE_OPTIONS = ["none", "under100", "100-999", "1000-9999", "10000-plus"] as const;
export const COMMUNITY_PARTICIPATION_TEAM_SIZE_OPTIONS = ["solo", "2-3", "4-6", "7-10", "11-plus", "forming"] as const;
export const COMMUNITY_PARTICIPATION_COLLABORATION_TOOL_OPTIONS = ["chat", "email", "shared-drive", "spreadsheet", "project-tool", "in-person", "none"] as const;
export const COMMUNITY_PARTICIPATION_COLLABORATION_PAIN_OPTIONS = ["version-confusion", "unclear-feedback", "approval-delay", "handoff-context", "role-ownership", "none", "unsure"] as const;
export const COMMUNITY_PARTICIPATION_HANDOFF_WAIT_OPTIONS = ["under-hour", "same-day", "one-two-days", "three-plus-days", "unknown", "not-applicable"] as const;

function hasReadableCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) return false;
  }
  return true;
}

const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum)
  .refine(hasReadableCharacters, "제어 문자는 사용할 수 없어요.");
const email = z.string().trim().toLowerCase().max(254).email();
const portfolio = z.string().trim().max(300).url().refine((value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}, "포트폴리오는 로그인 정보가 없는 HTTPS 주소로 입력해 주세요.");

const readerAnswers = z.object({
  need: z.enum(COMMUNITY_PARTICIPATION_NEED_OPTIONS).optional(),
  useIntent: z.enum(COMMUNITY_PARTICIPATION_INTENT_OPTIONS).optional(),
  purchases: z.array(z.enum(COMMUNITY_PARTICIPATION_PURCHASE_OPTIONS)).max(5)
    .transform((values) => [...new Set(values)].sort())
    .refine((values) => !values.includes("none") || values.length === 1, "구매 경험 없음은 단독으로 선택해 주세요.").optional(),
  monthlyBudget: z.enum(COMMUNITY_PARTICIPATION_MONTHLY_BUDGET_OPTIONS).optional(),
  seasonBudget: z.number().int().min(0).max(1_000_000).optional(),
  supportIntent: z.enum(COMMUNITY_PARTICIPATION_INTENT_OPTIONS).optional(),
  desiredWorks: boundedText(300).optional(),
  feedback: boundedText(1_000).optional(),
}).strict();

const creatorAnswers = z.object({
  need: z.enum(COMMUNITY_PARTICIPATION_NEED_OPTIONS).optional(),
  activity: z.array(z.enum(COMMUNITY_PARTICIPATION_ACTIVITY_OPTIONS)).max(5)
    .transform((values) => [...new Set(values)].sort()).optional(),
  activityOther: boundedText(200).optional(),
  painPoints: z.array(z.enum(COMMUNITY_PARTICIPATION_PAIN_OPTIONS)).max(7)
    .transform((values) => [...new Set(values)].sort())
    .refine((values) => !values.includes("none") || values.length === 1, "어려움 없음은 단독으로 선택해 주세요.").optional(),
  painPointsOther: boundedText(200).optional(),
  seasonIntent: z.enum(COMMUNITY_PARTICIPATION_INTENT_OPTIONS).optional(),
  seasonNote: boundedText(200).optional(),
  audienceSize: z.enum(COMMUNITY_PARTICIPATION_AUDIENCE_OPTIONS).optional(),
  episodeTarget: z.number().int().min(0).max(10_000_000).optional(),
  teamSize: z.enum(COMMUNITY_PARTICIPATION_TEAM_SIZE_OPTIONS).optional(),
  collaborationTools: z.array(z.enum(COMMUNITY_PARTICIPATION_COLLABORATION_TOOL_OPTIONS)).max(7)
    .transform((values) => [...new Set(values)].sort())
    .refine((values) => !values.includes("none") || values.length === 1, "전달 방식 없음은 단독으로 선택해 주세요.").optional(),
  collaborationPain: z.enum(COMMUNITY_PARTICIPATION_COLLABORATION_PAIN_OPTIONS).optional(),
  handoffWait: z.enum(COMMUNITY_PARTICIPATION_HANDOFF_WAIT_OPTIONS).optional(),
  collaborationIntent: z.enum(COMMUNITY_PARTICIPATION_INTENT_OPTIONS).optional(),
  feedback: boundedText(1_000).optional(),
}).strict();

const commonPayload = {
  ageGroup: z.enum(COMMUNITY_PARTICIPATION_AGE_GROUPS),
  consent: z.object({ storage: z.literal(true), contact: z.boolean(), version: z.literal(COMMUNITY_PARTICIPATION_PRIVACY_VERSION) }).strict(),
};
const readerPayload = z.object({
  ...commonPayload,
  role: z.literal("reader"),
  answers: readerAnswers,
  contact: z.object({ email }).strict().optional(),
}).strict();
const creatorPayload = z.object({
  ...commonPayload,
  role: z.literal("creator"),
  answers: creatorAnswers,
  contact: z.object({
    email: email.optional(), penName: boundedText(80).optional(), portfolio: portfolio.optional(), workDescription: boundedText(1_000).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0, "연락 정보를 입력하거나 이 항목을 건너뛰어 주세요.").optional(),
}).strict();
const updatesPayload = z.object({
  ...commonPayload,
  role: z.literal("updates"),
  answers: z.object({}).strict(),
  contact: z.object({ email }).strict(),
}).strict();
const credentials = {
  submissionId: z.string().uuid(),
  withdrawalToken: z.string().regex(/^[0-9a-f]{64}$/u),
};

function validateContact(value: { ageGroup: string; consent: { contact: boolean }; contact?: unknown }, ctx: z.RefinementCtx): void {
  if (value.contact !== undefined && !value.consent.contact) {
    ctx.addIssue({ code: "custom", path: ["consent", "contact"], message: "연락 정보를 저장하려면 별도 연락 동의가 필요해요." });
  }
  if (value.contact !== undefined && (value.ageGroup === "under14" || value.ageGroup === "undisclosed")) {
    ctx.addIssue({ code: "custom", path: ["contact"], message: "만 14세 이상임을 확인한 경우에만 연락 정보를 남길 수 있어요." });
  }
}

export const CommunityParticipationPayloadSchema = z.discriminatedUnion("role", [readerPayload, creatorPayload, updatesPayload]).superRefine(validateContact);
export const CommunityParticipationSchema = z.discriminatedUnion("role", [
  readerPayload.extend(credentials), creatorPayload.extend(credentials), updatesPayload.extend(credentials),
]).superRefine(validateContact);
export const CommunityParticipationWithdrawalSchema = z.object(credentials).strict();
export const CommunityParticipationReceiptSchema = z.object({ accepted: z.literal(true), receiptId: z.string().uuid() }).strict();
export const CommunityParticipationWithdrawalReceiptSchema = z.object({ withdrawn: z.literal(true), receiptId: z.string().uuid() }).strict();
export const CommunityParticipationStatusSchema = z.object({
  available: z.literal(true), privacyVersion: z.literal(COMMUNITY_PARTICIPATION_PRIVACY_VERSION), retentionDays: z.literal(COMMUNITY_PARTICIPATION_RETENTION_DAYS),
}).strict();

export type CommunityParticipationInput = z.infer<typeof CommunityParticipationSchema>;
export type CommunityParticipationPayload = z.infer<typeof CommunityParticipationPayloadSchema>;
export type CommunityParticipationWithdrawal = z.infer<typeof CommunityParticipationWithdrawalSchema>;
export type CommunityParticipationReceipt = z.infer<typeof CommunityParticipationReceiptSchema>;
export type CommunityParticipationWithdrawalReceipt = z.infer<typeof CommunityParticipationWithdrawalReceiptSchema>;
export type CommunityParticipationStatus = z.infer<typeof CommunityParticipationStatusSchema>;
