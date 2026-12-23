import { randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";

import {
  CreatorMarketplaceOrphanReportDismissReceiptSchema,
  CreatorMarketplaceOwnedHistoryPageSchema,
  CreatorMarketplaceResourceHistoryPageSchema,
  CreatorMarketplaceResourceIdentitySchema,
  CreatorMarketplaceResourceModerationQueuePageSchema,
  CreatorMarketplaceResourceModerationReceiptSchema,
  CreatorMarketplaceResourceManifestSchema,
  CreatorMarketplaceResourceRelistReceiptSchema,
  CreatorMarketplaceResourceReportReceiptSchema,
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";
import { findStarterMarketplaceResourceById } from "@toonstudio/contracts/creator-marketplace-starter-catalog";

import {
  creatorMarketplaceFailureReasonCode,
  findEntryHashMismatch,
  projectModerationQueueItem,
  projectOwnedRelease,
  projectRecord,
  sha256,
} from "./creator-marketplace-list-helpers";
import { listCreatorMarketplaceResources, listOwnedCreatorMarketplaceResources } from "./creator-marketplace-list";

import {
  CREATOR_MARKETPLACE_PUBLISH_GATE,
  creatorMarketplacePublisherGateKey,
} from "./creator-marketplace-publish-gate";
import { creatorMarketplaceReporterKey } from "./creator-marketplace-report-gate";
import {
  CREATOR_MARKETPLACE_RESOURCE_REPOSITORY,
  CreatorMarketplaceModerationRejectedError,
  CreatorMarketplaceOrphanReportDismissRejectedError,
  CreatorMarketplaceResourceDuplicateError,
  CreatorMarketplaceResourceReleaseRejectedError,
  CreatorMarketplaceResourceRelistRejectedError,
  CreatorMarketplaceResourceReportRejectedError,
} from "./creator-marketplace.repository-contract";

import type {
  CreatorMarketplacePublishGate,
  CreatorMarketplacePublishLease,
} from "./creator-marketplace-publish-gate";
import type {
  CreatorMarketplaceResourceListQueryDto,
  DismissCreatorMarketplaceOrphanReportDto,
  CreatorMarketplaceOwnedHistoryQueryDto,
  CreatorMarketplaceResourceHistoryQueryDto,
  CreatorMarketplaceModerationQueryDto,
  ModerateCreatorMarketplaceResourceDto,
  PublishCreatorMarketplaceResourceDto,
  ReportCreatorMarketplaceResourceDto,
} from "./creator-marketplace.dto";
import type {
  CreatorMarketplaceResourceRepository,
  CreatorMarketplaceResourceStoredRow,
} from "./creator-marketplace.repository-contract";
import type {
  CreatorMarketplaceResourceListPage,
  CreatorMarketplaceOrphanReportDismissReceipt,
  CreatorMarketplaceOwnedHeadPage,
  CreatorMarketplaceOwnedHistoryPage,
  CreatorMarketplaceResourceHistoryPage,
  CreatorMarketplaceResourceIdentity,
  CreatorMarketplaceResourceModerationQueuePage,
  CreatorMarketplaceResourceModerationReceipt,
  CreatorMarketplaceResourceRecord,
  CreatorMarketplaceResourceRelistReceipt,
  CreatorMarketplaceResourceReportReceipt,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";

type CreatorMarketplaceFailureOperation =
  | "delete"
  | "detail"
  | "history"
  | "identity"
  | "list"
  | "list-owned-heads"
  | "list-owned-history"
  | "orphan-dismiss"
  | "list-moderation"
  | "moderate"
  | "publish"
  | "publish-gate-acquire"
  | "publish-gate-release"
  | "relist"
  | "report";

@Injectable()
export class CreatorMarketplaceService {
  private readonly logger = new Logger(CreatorMarketplaceService.name);

  constructor(
    @Inject(CREATOR_MARKETPLACE_RESOURCE_REPOSITORY)
    private readonly repository: CreatorMarketplaceResourceRepository,
    @Inject(CREATOR_MARKETPLACE_PUBLISH_GATE)
    private readonly publishGate: CreatorMarketplacePublishGate
  ) {}

  private logFailure(
    operation: CreatorMarketplaceFailureOperation,
    error: unknown
  ): void {
    this.logger.error({
      event: "creator-marketplace.operation.failed",
      operation,
      reasonCode: creatorMarketplaceFailureReasonCode(error),
    });
  }

  async list(
    query: CreatorMarketplaceResourceListQueryDto,
    options: { publisherId?: string; viewerId?: string } = {}
  ): Promise<CreatorMarketplaceResourceListPage> {
    try {
      return await listCreatorMarketplaceResources(this.repository, query, options);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("list", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_unavailable",
        message: "공유 리소스 마켓을 불러올 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async listOwnedHeads(
    publisherId: string,
    query: CreatorMarketplaceResourceListQueryDto
  ): Promise<CreatorMarketplaceOwnedHeadPage> {
    try {
      return await listOwnedCreatorMarketplaceResources(this.repository, publisherId, query);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("list-owned-heads", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_owned_heads_unavailable",
        message: "내 마켓 패키지 상태를 불러올 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async history(
    id: string,
    query: CreatorMarketplaceResourceHistoryQueryDto
  ): Promise<CreatorMarketplaceResourceHistoryPage> {
    try {
      const anchor = await this.repository.findHistoryAnchor(id);
      if (!anchor) {
        const starter = findStarterMarketplaceResourceById(id);
        if (starter) {
          return CreatorMarketplaceResourceHistoryPageSchema.parse({
            packageId: starter.packageId,
            anchor: {
              id: starter.id,
              resourceVersion: starter.resourceVersion,
              listed: true,
            },
            items: [{
              id: starter.id,
              releaseOrdinal: 1,
              name: starter.name,
              resourceVersion: starter.resourceVersion,
              minimumStudioVersion: starter.minimumStudioVersion,
              ...(starter.releaseNotes === undefined ? {} : { releaseNotes: starter.releaseNotes }),
              manifestHash: starter.manifestHash,
              createdAt: starter.createdAt,
              selected: true,
            }],
            limit: query.limit,
            hasMore: false,
            nextCursor: null,
          });
        }
        throw new NotFoundException({
          code: "creator_marketplace_history_anchor_not_found",
          message: "릴리스 이력을 확인할 마켓 리소스를 찾지 못했어요.",
        });
      }
      const anchorRecord = projectRecord(anchor);
      const rows = await this.repository.listPublicHistory({
        publisherId: anchor.publisherId,
        packageId: anchorRecord.packageId,
        limit: query.limit,
        cursor: query.cursor ?? null,
      });
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      if (pageRows.some((row) => row.hidden || row.delistedAt !== null)) {
        throw new Error("creator_marketplace_public_history_visibility_mismatch");
      }
      return CreatorMarketplaceResourceHistoryPageSchema.parse({
        packageId: anchorRecord.packageId,
        anchor: {
          id: anchor.id,
          resourceVersion: anchorRecord.resourceVersion,
          listed: anchor.delistedAt === null,
        },
        items: pageRows.map((row) => {
          const record = projectRecord(row);
          return {
            id: record.id,
            releaseOrdinal: row.releaseOrdinal,
            name: record.name,
            resourceVersion: record.resourceVersion,
            minimumStudioVersion: record.minimumStudioVersion,
            ...(record.releaseNotes === undefined
              ? {}
              : { releaseNotes: record.releaseNotes }),
            manifestHash: record.manifestHash,
            createdAt: record.createdAt,
            selected: record.id === anchor.id,
          };
        }),
        limit: query.limit,
        hasMore,
        nextCursor: hasMore && pageRows.length > 0
          ? pageRows[pageRows.length - 1]!.releaseOrdinal
          : null,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("history", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_history_unavailable",
        message: "마켓 릴리스 이력을 불러올 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async getIdentity(id: string): Promise<CreatorMarketplaceResourceIdentity> {
    try {
      const row = await this.repository.findIdentityById(id);
      if (!row) {
        const starter = findStarterMarketplaceResourceById(id);
        if (starter) {
          return CreatorMarketplaceResourceIdentitySchema.parse({
            id: starter.id,
            publisherId: starter.publisher.id,
            packageId: starter.packageId,
            kind: starter.kind,
            availability: "listed",
          });
        }
        throw new NotFoundException({
          code: "creator_marketplace_identity_not_found",
          message: "확인할 마켓 릴리스 식별자를 찾지 못했어요.",
        });
      }
      return CreatorMarketplaceResourceIdentitySchema.parse({
        id: row.id,
        publisherId: row.publisherId,
        packageId: row.packageId,
        kind: row.kind,
        availability: row.packageState === "hidden"
          ? "moderator-hidden"
          : row.publisherStatus !== "active"
            ? "publisher-unavailable"
            : row.releaseDelistedAt === null && row.currentHeadDelistedAt === null
              ? "listed"
              : "owner-delisted",
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("identity", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_identity_unavailable",
        message: "마켓 릴리스 식별자를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async listOwnedHistory(
    publisherId: string,
    query: CreatorMarketplaceOwnedHistoryQueryDto
  ): Promise<CreatorMarketplaceOwnedHistoryPage> {
    try {
      const head = await this.repository.findOwnedPackageHead(
        publisherId,
        query.packageId
      );
      if (!head) {
        throw new NotFoundException({
          code: "creator_marketplace_owned_history_not_found",
          message: "내 마켓 패키지 이력을 찾지 못했어요.",
        });
      }
      const rows = await this.repository.listOwnedPackageHistory({
        publisherId,
        packageId: query.packageId,
        limit: query.limit,
        cursor: query.cursor ?? null,
      });
      const hasMore = rows.length > query.limit;
      const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
      return CreatorMarketplaceOwnedHistoryPageSchema.parse({
        packageId: query.packageId,
        items: pageRows.map(projectOwnedRelease),
        limit: query.limit,
        hasMore,
        nextCursor: hasMore && pageRows.length > 0
          ? pageRows[pageRows.length - 1]!.releaseOrdinal
          : null,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("list-owned-history", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_owned_history_unavailable",
        message: "내 마켓 패키지 이력을 불러올 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async getById(
    id: string,
    options: { viewerId?: string } = {}
  ): Promise<CreatorMarketplaceResourceRecord> {
    let row: CreatorMarketplaceResourceStoredRow | null = null;
    let repoFailed = false;
    try {
      row = await this.repository.findById(id);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("detail", error);
      repoFailed = true;
    }

    if (row) {
      try {
        return projectRecord(row, options.viewerId);
      } catch (error) {
        if (error instanceof HttpException) throw error;
        this.logFailure("detail", error);
        throw new ServiceUnavailableException({
          code: "creator_marketplace_unavailable",
          message: "공유 리소스를 불러올 수 없어요. 잠시 후 다시 시도해 주세요.",
        });
      }
    }

    const starter = findStarterMarketplaceResourceById(id);
    if (starter) return starter;

    if (repoFailed) {
      throw new ServiceUnavailableException({
        code: "creator_marketplace_unavailable",
        message: "공유 리소스를 불러올 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
    throw new NotFoundException();
  }

  async publish(
    publisherId: string,
    body: PublishCreatorMarketplaceResourceDto
  ): Promise<CreatorMarketplaceResourceRecord> {
    const parsedManifest = CreatorMarketplaceResourceManifestSchema.safeParse(body);
    if (!parsedManifest.success) {
      throw new BadRequestException({
        code: "creator_marketplace_manifest_invalid",
        message: "공유 리소스 manifest가 올바르지 않아요.",
      });
    }
    const manifest = parsedManifest.data;
    const entryHashMismatch = findEntryHashMismatch(manifest);
    if (entryHashMismatch !== null) {
      throw new BadRequestException({
        code: "creator_marketplace_entry_hash_mismatch",
        message: `${entryHashMismatch + 1}번째 리소스의 콘텐츠 해시가 일치하지 않아요.`,
      });
    }
    const canonicalManifest = canonicalizeCreatorMarketplaceJson(manifest);
    const manifestByteSize = creatorMarketplaceJsonByteSize(manifest);
    const manifestHash = sha256(canonicalManifest);

    let publishLease: CreatorMarketplacePublishLease;
    try {
      const admission = await this.publishGate.acquire(
        creatorMarketplacePublisherGateKey(publisherId)
      );
      if (admission.status === "rate_limited") {
        throw new HttpException(
          {
            code: "creator_marketplace_publish_rate_limited",
            message:
              "공유 패키지를 너무 자주 게시하고 있어요. 잠시 후 다시 시도해 주세요.",
          },
          HttpStatus.TOO_MANY_REQUESTS
        );
      }
      publishLease = admission.lease;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("publish-gate-acquire", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_publish_gate_unavailable",
        message:
          "게시 요청을 안전하게 확인할 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }

    try {
      const row = await this.repository.publish({
        id: randomUUID(),
        publisherId,
        manifest,
        manifestHash,
        manifestByteSize,
      });
      return projectRecord(row, publisherId);
    } catch (error) {
      if (error instanceof CreatorMarketplaceResourceReleaseRejectedError) {
        if (error.reason === "moderated") {
          throw new ConflictException({
            code: "creator_marketplace_package_moderated",
            message: `관리자 숨김 상태인 최신 버전 ${error.latestVersion}을 먼저 검토해 주세요.`,
          });
        }
        throw new ConflictException({
          code: error.reason === "downgrade"
            ? "creator_marketplace_resource_version_downgrade"
            : "creator_marketplace_resource_version_equivocation",
          message: error.reason === "downgrade"
            ? `현재 최신 버전 ${error.latestVersion}보다 높은 SemVer로 게시해 주세요.`
            : `현재 최신 버전 ${error.latestVersion}과 SemVer 우선순위가 같은 릴리스는 다시 게시할 수 없어요.`,
        });
      }
      if (error instanceof CreatorMarketplaceResourceDuplicateError) {
        throw new ConflictException({
          code: "creator_marketplace_resource_duplicate",
          message: "같은 패키지 버전 또는 동일한 manifest를 이미 공유했어요.",
        });
      }
      if (error instanceof HttpException) throw error;
      this.logFailure("publish", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_publish_unavailable",
        message: "공유 패키지를 게시할 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    } finally {
      try {
        await this.publishGate.release(publishLease);
      } catch (error) {
        this.logFailure("publish-gate-release", error);
        // The short database lease expires automatically. A release outage must not turn a
        // committed resource into an ambiguous client retry, and cannot increase admission.
      }
    }
  }

  async deleteOwned(publisherId: string, id: string): Promise<{ delisted: true }> {
    try {
      if (!(await this.repository.deleteOwned(publisherId, id))) {
        throw new NotFoundException("목록에서 내릴 공유 리소스를 찾을 수 없어요.");
      }
      return { delisted: true };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("delete", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_delete_unavailable",
        message: "공유 리소스를 목록에서 내릴 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async relistOwned(
    publisherId: string,
    id: string
  ): Promise<CreatorMarketplaceResourceRelistReceipt> {
    try {
      const result = await this.repository.relistOwned(publisherId, id);
      if (!result) {
        throw new NotFoundException({
          code: "creator_marketplace_relist_target_not_found",
          message: "다시 등록할 내 마켓 리소스를 찾지 못했어요.",
        });
      }
      return CreatorMarketplaceResourceRelistReceiptSchema.parse({
        relisted: true,
        changed: result.changed,
        id: result.id,
        delistedAt: null,
      });
    } catch (error) {
      if (error instanceof CreatorMarketplaceResourceRelistRejectedError) {
        throw new ConflictException({
          code: error.reason === "non-head"
            ? "creator_marketplace_relist_non_head"
            : "creator_marketplace_relist_moderated",
          message: error.reason === "non-head"
            ? "최신 패키지 릴리스만 다시 등록할 수 있어요."
            : "관리자가 숨긴 릴리스는 소유자가 다시 등록할 수 없어요.",
        });
      }
      if (error instanceof HttpException) throw error;
      this.logFailure("relist", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_relist_unavailable",
        message: "마켓 리소스를 다시 등록할 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async report(
    reporterId: string,
    resourceId: string,
    body: ReportCreatorMarketplaceResourceDto
  ): Promise<CreatorMarketplaceResourceReportReceipt> {
    try {
      const result = await this.repository.report({
        id: randomUUID(),
        resourceId,
        reporterId,
        reporterKeyHash: creatorMarketplaceReporterKey(reporterId),
        reason: body.reason,
        details: body.details,
      });
      return CreatorMarketplaceResourceReportReceiptSchema.parse({
        reported: true,
        reportId: result.reportId,
        status: "open",
      });
    } catch (error) {
      if (error instanceof CreatorMarketplaceResourceReportRejectedError) {
        if (error.reason === "not-found") {
          throw new NotFoundException({
            code: "creator_marketplace_report_target_not_found",
            message: "신고할 수 있는 공개 마켓 리소스를 찾지 못했어요.",
          });
        }
        if (error.reason === "self-report") {
          throw new BadRequestException({
            code: "creator_marketplace_self_report_forbidden",
            message: "자신이 배포한 마켓 리소스는 신고할 수 없어요.",
          });
        }
        if (error.reason === "duplicate") {
          throw new ConflictException({
            code: "creator_marketplace_report_duplicate",
            message: "현재 패키지 릴리스 주기에서 이미 신고했어요.",
          });
        }
        throw new HttpException(
          {
            code: "creator_marketplace_report_rate_limited",
            message: "오늘 제출할 수 있는 마켓 신고 수를 초과했어요.",
          },
          HttpStatus.TOO_MANY_REQUESTS
        );
      }
      if (error instanceof HttpException) throw error;
      this.logFailure("report", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_report_unavailable",
        message: "마켓 리소스를 신고할 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async listModeration(
    query: CreatorMarketplaceModerationQueryDto
  ): Promise<CreatorMarketplaceResourceModerationQueuePage> {
    try {
      const rows = await this.repository.listModeration(query);
      const requestedNextOffset = query.offset + query.limit;
      const hasMore =
        rows.length > query.limit && requestedNextOffset <= 1_000_000;
      const pageRows = rows.slice(0, query.limit);
      return CreatorMarketplaceResourceModerationQueuePageSchema.parse({
        items: pageRows.map(projectModerationQueueItem),
        status: query.status,
        limit: query.limit,
        offset: query.offset,
        hasMore,
        nextOffset: hasMore ? requestedNextOffset : null,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logFailure("list-moderation", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_moderation_unavailable",
        message: "마켓 신고 검수 목록을 불러올 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async dismissOrphanReport(
    reviewerId: string,
    reportId: string,
    body: DismissCreatorMarketplaceOrphanReportDto
  ): Promise<CreatorMarketplaceOrphanReportDismissReceipt> {
    try {
      const result = await this.repository.dismissOrphanReport({
        reportId,
        reviewerId,
        note: body.note,
      });
      if (!result) {
        throw new NotFoundException({
          code: "creator_marketplace_orphan_report_not_found",
          message: "종결할 마켓 신고를 찾지 못했어요.",
        });
      }
      return CreatorMarketplaceOrphanReportDismissReceiptSchema.parse({
        dismissed: true,
        reportId: result.reportId,
        dismissedReportCount: result.dismissedReportCount,
      });
    } catch (error) {
      if (error instanceof CreatorMarketplaceOrphanReportDismissRejectedError) {
        throw new ConflictException({
          code: error.reason === "attached"
            ? "creator_marketplace_orphan_report_still_attached"
            : "creator_marketplace_orphan_report_already_closed",
          message: error.reason === "attached"
            ? "리소스가 남아 있는 신고는 리소스 중재 경로에서 처리해야 해요."
            : "이미 종결된 신고는 다시 변경할 수 없어요.",
        });
      }
      if (error instanceof HttpException) throw error;
      this.logFailure("orphan-dismiss", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_orphan_report_unavailable",
        message: "고아 마켓 신고를 종결할 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }

  async moderate(
    reviewerId: string,
    resourceId: string,
    body: ModerateCreatorMarketplaceResourceDto
  ): Promise<CreatorMarketplaceResourceModerationReceipt> {
    try {
      const result = await this.repository.moderate({
        resourceId,
        reviewerId,
        action: body.action,
        note: body.note,
        ...(body.sourceReportId ? { sourceReportId: body.sourceReportId } : {}),
      });
      if (!result) {
        throw new NotFoundException({
          code: "creator_marketplace_moderation_target_not_found",
          message: "검수할 마켓 리소스를 찾지 못했어요.",
        });
      }
      return CreatorMarketplaceResourceModerationReceiptSchema.parse({
        moderated: true,
        scope: "package",
        action: body.action,
        changed: result.changed,
        hidden: result.hidden,
        delisted: result.delisted,
        reviewedReportCount: result.reviewedReportCount,
        decisionId: result.decisionId,
        package: {
          publisherId: result.publisherId,
          packageId: result.packageId,
          moderation: {
            state: result.packageState,
            revision: result.packageRevision,
            hiddenAt: result.packageHiddenAt?.toISOString() ?? null,
          },
        },
      });
    } catch (error) {
      if (error instanceof CreatorMarketplaceModerationRejectedError) {
        throw new ConflictException({
          code: "creator_marketplace_moderation_source_report_invalid",
          message: "검수 기준 신고가 이 패키지의 열린 신고와 일치하지 않아요.",
        });
      }
      if (error instanceof HttpException) throw error;
      this.logFailure("moderate", error);
      throw new ServiceUnavailableException({
        code: "creator_marketplace_moderation_unavailable",
        message: "마켓 리소스를 검수할 수 없어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  }
}
