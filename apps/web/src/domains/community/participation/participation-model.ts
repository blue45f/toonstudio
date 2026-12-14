import {
  COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
  CommunityParticipationSchema,
  type CommunityParticipationInput,
} from "@toonstudio/contracts/community-participation";

import { questionsFor, type ParticipationAge, type ParticipationQuestion, type ParticipationRole } from "./participation-questions";

export interface ParticipationDraft {
  readonly step: number;
  readonly ageGroup: ParticipationAge;
  readonly answers: Readonly<Record<string, string | readonly string[]>>;
  readonly storageConsent: boolean;
  readonly contactConsent: boolean;
  readonly contact: { readonly email: string; readonly penName: string; readonly portfolio: string; readonly workDescription: string };
}

export type ParticipationProblem = "storage" | "age" | "contact" | "email" | "portfolio" | "number" | "invalid" | "crypto";
export class ParticipationDraftError extends Error {
  constructor(readonly problem: ParticipationProblem) {
    super(`Participation draft: ${problem}`);
    this.name = "ParticipationDraftError";
  }
}

export function emptyParticipationDraft(): ParticipationDraft {
  return { step: 0, ageGroup: "undisclosed", answers: {}, storageConsent: false, contactConsent: false,
    contact: { email: "", penName: "", portfolio: "", workDescription: "" } };
}

export function canCollectContact(ageGroup: ParticipationAge): boolean {
  return ageGroup !== "under14" && ageGroup !== "undisclosed";
}

export function selectParticipationAge(draft: ParticipationDraft, ageGroup: ParticipationAge): ParticipationDraft {
  return { ...draft, ageGroup, ...(canCollectContact(ageGroup) ? {} : { contactConsent: false, contact: emptyParticipationDraft().contact }) };
}

export function toggleParticipationChoice(current: readonly string[], choice: string): readonly string[] {
  if (current.includes(choice)) return current.filter((value) => value !== choice);
  return choice === "none" ? [choice] : [...current.filter((value) => value !== "none"), choice];
}

export function skipParticipationQuestion(role: ParticipationRole, draft: ParticipationDraft): ParticipationDraft {
  const question = questionsFor(role)[draft.step];
  if (!question || question.kind === "review") return draft;
  if (question.kind === "age") return { ...selectParticipationAge(draft, "undisclosed"), step: draft.step + 1 };
  const answers = { ...draft.answers };
  delete answers[question.id];
  if (question.other) delete answers[question.other.id];
  if (question.note) delete answers[question.note.id];
  return { ...draft, answers, step: draft.step + 1 };
}

export function numericAnswerValid(raw: string, maximum: number): boolean {
  return raw.trim() === "" || (/^\d+$/u.test(raw.trim()) && Number.isSafeInteger(Number(raw)) && Number(raw) <= maximum);
}

export function participationDraftProblem(
  role: ParticipationRole,
  draft: ParticipationDraft,
  questions: readonly ParticipationQuestion[] = questionsFor(role),
): ParticipationProblem | null {
  if (!draft.storageConsent) return "storage";
  if (role === "updates" && !canCollectContact(draft.ageGroup)) return "age";
  if (role === "updates" && !draft.contactConsent) return "contact";
  if (canCollectContact(draft.ageGroup) && draft.contactConsent) {
    const email = draft.contact.email.trim();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) return "email";
    if (role === "creator" && draft.contact.portfolio.trim()) {
      try {
        const url = new URL(draft.contact.portfolio.trim());
        if (url.protocol !== "https:" || url.username || url.password || url.href.length > 300) return "portfolio";
      } catch { return "portfolio"; }
    }
  }
  for (const question of questions) {
    const value = draft.answers[question.id];
    if (question.kind === "number" && typeof value === "string" && !numericAnswerValid(value, question.limit ?? 0)) return "number";
  }
  return null;
}

export function createParticipationCredential(): { readonly submissionId: string; readonly withdrawalToken: string } {
  if (typeof globalThis.crypto?.randomUUID !== "function" || typeof globalThis.crypto?.getRandomValues !== "function") {
    throw new ParticipationDraftError("crypto");
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return { submissionId: globalThis.crypto.randomUUID(), withdrawalToken: Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("") };
}

/** 전송 직전에만 만들며, 재시도 동안에는 이 스냅샷을 교체하거나 수정하지 않는다. */
export function buildParticipationInput(
  role: ParticipationRole,
  draft: ParticipationDraft,
  credential = createParticipationCredential(),
  questions: readonly ParticipationQuestion[] = questionsFor(role),
): CommunityParticipationInput {
  const problem = participationDraftProblem(role, draft, questions);
  if (problem) throw new ParticipationDraftError(problem);
  const answers: Record<string, string | number | readonly string[]> = {};
  for (const question of questions) {
    const value = draft.answers[question.id];
    if (question.kind === "age" || question.kind === "review") continue;
    if (typeof value === "string" && value.trim()) answers[question.id] = question.kind === "number" ? Number(value) : value.trim();
    else if (Array.isArray(value) && value.length > 0) answers[question.id] = [...value];
    const other = question.other && Array.isArray(value) && value.includes("other") ? question.other : undefined;
    for (const extra of [other, question.note]) {
      const text = extra ? draft.answers[extra.id] : undefined;
      if (extra && typeof text === "string" && text.trim()) answers[extra.id] = text.trim();
    }
  }
  const includeContact = canCollectContact(draft.ageGroup) && draft.contactConsent;
  const contact = includeContact ? {
    email: draft.contact.email.trim(),
    ...(role === "creator" ? {
      ...(draft.contact.penName.trim() ? { penName: draft.contact.penName.trim() } : {}),
      ...(draft.contact.portfolio.trim() ? { portfolio: draft.contact.portfolio.trim() } : {}),
      ...(draft.contact.workDescription.trim() ? { workDescription: draft.contact.workDescription.trim() } : {}),
    } : {}),
  } : undefined;
  const parsed = CommunityParticipationSchema.safeParse({
    ...credential, role, ageGroup: draft.ageGroup,
    consent: { storage: true, contact: includeContact, version: COMMUNITY_PARTICIPATION_PRIVACY_VERSION },
    answers, ...(contact ? { contact } : {}),
  });
  if (!parsed.success) throw new ParticipationDraftError("invalid");
  return parsed.data;
}
