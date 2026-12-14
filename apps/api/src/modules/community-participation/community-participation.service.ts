import { createHash, createHmac } from "node:crypto";

import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable,
  NotFoundException, Optional, PayloadTooLargeException, ServiceUnavailableException,
} from "@nestjs/common";
import {
  COMMUNITY_PARTICIPATION_MAX_BYTES,
  COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
  COMMUNITY_PARTICIPATION_RETENTION_DAYS,
  CommunityParticipationPayloadSchema,
  CommunityParticipationSchema,
  CommunityParticipationWithdrawalSchema,
  TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
  TeamCollaborationDemandSummarySchema,
  type CommunityParticipationReceipt,
  type CommunityParticipationStatus,
  type CommunityParticipationWithdrawalReceipt,
  type TeamCollaborationDemandSummary,
} from "@toonstudio/contracts/community-participation";
import { z } from "zod";

import { isAdminUser } from "../../server/app-config";

import {
  dbCommunityParticipationStore,
  type CommunityParticipationStore,
} from "./community-participation.store";

export const COMMUNITY_PARTICIPATION_STORE = Symbol("COMMUNITY_PARTICIPATION_STORE");
export const COMMUNITY_PARTICIPATION_ADMIN_ACCESS = Symbol("COMMUNITY_PARTICIPATION_ADMIN_ACCESS");
export interface ParticipationAdminAccess { isAdmin(userId: string): Promise<boolean> }

function invalidInput(): BadRequestException {
  return new BadRequestException({ code: "invalid_participation", message: "응답 항목과 동의 내용을 다시 확인해 주세요." });
}

function assertBoundedBody(body: unknown): void {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(body);
  } catch {
    throw invalidInput();
  }
  if (serialized === undefined) throw invalidInput();
  if (Buffer.byteLength(serialized, "utf8") > COMMUNITY_PARTICIPATION_MAX_BYTES) {
    throw new PayloadTooLargeException({ code: "participation_too_large", message: "응답 내용이 너무 길어요." });
  }
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: "community_participation_unavailable",
    message: "참여 응답 저장소를 준비 중이에요. 잠시 후 다시 시도해 주세요.",
    retryable: true,
    retryAfterSeconds: 30,
  });
}

const adminQuerySchema = z.object({
  limit: z.string().regex(/^(?:[1-9]|[1-9][0-9]|100)$/u).optional(),
  before: z.string().uuid().optional(),
}).strict();

@Injectable()
export class CommunityParticipationService {
  private readonly store: CommunityParticipationStore;
  private readonly adminAccess: ParticipationAdminAccess;

  constructor(
    @Optional() @Inject(COMMUNITY_PARTICIPATION_STORE) store?: CommunityParticipationStore,
    @Optional() @Inject(COMMUNITY_PARTICIPATION_ADMIN_ACCESS) adminAccess?: ParticipationAdminAccess,
  ) {
    this.store = store ?? dbCommunityParticipationStore;
    this.adminAccess = adminAccess ?? { isAdmin: isAdminUser };
  }

  async status(): Promise<CommunityParticipationStatus> {
    await this.storage(() => this.store.ready());
    return { available: true, privacyVersion: COMMUNITY_PARTICIPATION_PRIVACY_VERSION,
      retentionDays: COMMUNITY_PARTICIPATION_RETENTION_DAYS };
  }

  async collaborationSummary(): Promise<TeamCollaborationDemandSummary> {
    const raw = await this.storage(() => this.store.summarizeCollaboration());
    const breakdownAvailable = raw.totalResponses >= TEAM_COLLABORATION_SUMMARY_MIN_COHORT;
    return TeamCollaborationDemandSummarySchema.parse({
      source: "self-reported-survey",
      totalResponses: raw.totalResponses,
      minCohortForBreakdown: TEAM_COLLABORATION_SUMMARY_MIN_COHORT,
      breakdownAvailable,
      teamSizeCounts: breakdownAvailable ? raw.teamSizeCounts : null,
      collaborationToolCounts: breakdownAvailable ? raw.collaborationToolCounts : null,
      collaborationPainCounts: breakdownAvailable ? raw.collaborationPainCounts : null,
      handoffWaitCounts: breakdownAvailable ? raw.handoffWaitCounts : null,
      collaborationIntentCounts: breakdownAvailable ? raw.collaborationIntentCounts : null,
      updatedAt: new Date().toISOString(),
    });
  }

  async create(body: unknown): Promise<CommunityParticipationReceipt> {
    assertBoundedBody(body);
    const parsed = CommunityParticipationSchema.safeParse(body);
    if (!parsed.success) throw invalidInput();
    const { submissionId, withdrawalToken, ...fields } = parsed.data;
    // 스키마가 고정한 필드 순서와 정규화된 배열로 재시도의 동일성을 판단한다.
    const payload = CommunityParticipationPayloadSchema.parse(fields);
    const requestHash = createHmac("sha256", withdrawalToken).update(JSON.stringify(payload)).digest("hex");
    const withdrawalHash = createHash("sha256").update(withdrawalToken).digest("hex");
    const accepted = await this.storage(() => this.store.accept({ submissionId, payload, requestHash, withdrawalHash }));
    if (!accepted) {
      throw new ConflictException({
        code: "participation_conflict", message: "이미 사용했거나 철회된 접수 번호예요. 새 응답으로 다시 시작해 주세요.",
      });
    }
    return { accepted: true, receiptId: submissionId };
  }

  async withdraw(body: unknown): Promise<CommunityParticipationWithdrawalReceipt> {
    assertBoundedBody(body);
    const parsed = CommunityParticipationWithdrawalSchema.safeParse(body);
    if (!parsed.success) throw invalidInput();
    const { submissionId, withdrawalToken } = parsed.data;
    const withdrawalHash = createHash("sha256").update(withdrawalToken).digest("hex");
    const withdrawn = await this.storage(() => this.store.withdraw(submissionId, withdrawalHash));
    if (!withdrawn) {
      throw new NotFoundException({ code: "participation_receipt_not_found", message: "접수 번호와 철회 키를 확인해 주세요." });
    }
    return { withdrawn: true, receiptId: submissionId };
  }

  async listForAdmin(userId: string, query: unknown) {
    if (!userId || !await this.adminAccess.isAdmin(userId)) {
      throw new ForbiddenException("관리자만 참여 응답을 조회할 수 있어요.");
    }
    const parsed = adminQuerySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException("조회 범위를 확인해 주세요.");
    const limit = Number(parsed.data.limit ?? "50");
    const items = await this.storage(() => this.store.list(limit, parsed.data.before));
    return { items };
  }

  async expire(): Promise<void> {
    await this.storage(() => this.store.expire());
  }

  private async storage<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      // SQL 오류의 detail이나 사용자 입력을 로그와 응답으로 내보내지 않는다.
      throw unavailable();
    }
  }
}
