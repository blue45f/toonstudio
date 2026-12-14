import {
  CommunityParticipationReceiptSchema,
  CommunityParticipationSchema,
  CommunityParticipationStatusSchema,
  CommunityParticipationWithdrawalReceiptSchema,
  CommunityParticipationWithdrawalSchema,
  TeamCollaborationDemandSummarySchema,
  type CommunityParticipationInput,
  type CommunityParticipationWithdrawal,
} from "@toonstudio/contracts/community-participation";

import { api } from "@/platform/api";

/** 입력·응답을 함께 검증하고, HTTP 200만으로 접수 성공을 표시하지 않는다. */
export async function getParticipationStatus(signal: AbortSignal) {
  const raw = await api.get<unknown>("/community/participation/status", {
    signal, timeout: 12_000, totalTimeout: 15_000, retry: 0, referrerPolicy: "no-referrer",
  });
  return CommunityParticipationStatusSchema.parse(raw);
}

export async function getTeamCollaborationDemandSummary(signal: AbortSignal) {
  const raw = await api.get<unknown>("/community/participation/summary", {
    signal, timeout: 12_000, totalTimeout: 15_000, retry: 0, referrerPolicy: "no-referrer",
  });
  return TeamCollaborationDemandSummarySchema.parse(raw);
}

export async function submitParticipation(input: CommunityParticipationInput, signal: AbortSignal) {
  const valid = CommunityParticipationSchema.parse(input);
  const raw = await api.post<unknown>("/community/participation", valid, {
    signal, timeout: 25_000, totalTimeout: 30_000,
  });
  const receipt = CommunityParticipationReceiptSchema.parse(raw);
  if (receipt.receiptId !== input.submissionId) throw new Error("접수증의 요청 번호가 일치하지 않아요.");
  return receipt;
}

export async function withdrawParticipation(input: CommunityParticipationWithdrawal, signal: AbortSignal) {
  const valid = CommunityParticipationWithdrawalSchema.parse(input);
  const raw = await api.post<unknown>("/community/participation/withdraw", valid, {
    signal, timeout: 25_000, totalTimeout: 30_000,
  });
  const receipt = CommunityParticipationWithdrawalReceiptSchema.parse(raw);
  if (receipt.receiptId !== input.submissionId) throw new Error("철회증의 요청 번호가 일치하지 않아요.");
  return receipt;
}
