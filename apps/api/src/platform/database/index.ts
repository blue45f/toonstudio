import { Logger } from "@nestjs/common";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  normalizePgConnectionStringForTls,
  observePgPoolIdleErrors,
  resolvePgPoolOptions,
} from "./pg-connection";
import * as schema from "./schema/index";

// PostgreSQL — node-postgres 드라이버. 로컬 검증은 docker postgres(:55432). 운영 원장은 Supabase PostgreSQL 이 현재 권위이고
// Neon 은 legacy 로 보존한다(docs/operations/canonical-database-topology.md).
// pg v9의 sslmode=require 의미 변경에 기대지 않고 원격은 verify-full로 정규화한다.
const rawConnectionString = process.env.DATABASE_URL;
if (!rawConnectionString) {
  throw new Error("DATABASE_URL environment variable is required. Please define it in .env.local");
}
const connectionString = normalizePgConnectionStringForTls(rawConnectionString);

export { resolvePgPoolOptions } from "./pg-connection";

const pool = new Pool({
  connectionString,
  ...resolvePgPoolOptions(),
});
observePgPoolIdleErrors(pool, {
  connectionString,
  logger: new Logger("PostgresPool"),
});

export const db = drizzle(pool, { schema });

// 기존 libSQL `dbClient.execute()` 호출부 호환 shim.
//  - execute(sqlString) 또는 execute({ sql, args })
//  - libSQL '?' 플레이스홀더 → pg '$1,$2,…' 변환(문자열 리터럴 내 '?'는 없다는 전제; 현 사용처 충족)
//  - 반환 형태도 libSQL과 유사하게 { rows, rowsAffected, columns }
type ExecuteInput = string | { sql: string; args?: unknown[] };

export const dbClient = {
  async execute(input: ExecuteInput) {
    const text = typeof input === "string" ? input : input.sql;
    const args = typeof input === "string" ? [] : (input.args ?? []);
    let i = 0;
    const pgText = text.replace(/\?/g, () => `$${(i += 1)}`);
    const res = await pool.query(pgText, args as unknown[]);
    return {
      rows: res.rows as Record<string, unknown>[],
      rowsAffected: res.rowCount ?? 0,
      columns: res.fields?.map((f) => f.name) ?? [],
    };
  },
};

export const dbPool = pool;
export {
  ADMIN_SCHEMA_COLUMNS_SQL, ADMIN_SCHEMA_INDEXES_SQL, COMMUNITY_ATTACHMENT_STATES,
  MARKETPLACE_REVIEW_ATTACHMENT_STATES, accountMerges, accounts, adminAiOperationsAudit,
  adminAiOperationsBoard, adminAiOperationsReceipt, adminAnnouncements, adminAuditLogs,
  adminBannedWords, adminBusinessPlan, adminBusinessPlanAccessAudit, adminBusinessPlanAudit,
  adminBusinessPlanGrants, adminBusinessPlanReceipts, adminBusinessPlanRevisions,
  adminCloudWorkboard, adminCloudWorkboardAudit, adminCloudWorkboardReceipts,
  adminContentReports, adminMemberTestAccounts, adminNestjsQualityBoard,
  adminNestjsQualityHistory, adminProductionChangeAudit, adminProductionChangeCaptures,
  adminProductionChangeRequests, adminPromos, adminSecurityPolicies, adminWorkspace,
  adminWorkspaceAccessAudit, adminWorkspaceAudit, adminWorkspaceBusinessGrant,
  adminWorkspaceReceipt, appSettings, businessInquiries, bytea, collaborationApplications,
  collaborationBookmarks, collaborationPosts, collaborationReports, collectionItems, collections,
  commerceEntitlements, commerceOrders, commercePaymentEvents, commerceProductPrices,
  communityCafeBans, communityCafeInvites, communityCafeJoinRequests, communityCafeMembers,
  communityCafeModerationLogs, communityCafes, communityPostAttachments, corporatePayments,
  corporateQuotationItems, corporateQuotations, corporateTaxInvoices, creatorAssetReports,
  creatorAssets, creatorBusinessProfiles, creatorCampaigns, creatorChallenges,
  creatorCollaborationPreferences, creatorCollectionItems, creatorDraftCollaborationRooms,
  creatorExternalPublications, creatorFollows, creatorIpProposals,
  creatorMarketplacePublishGates, creatorMarketplaceReviewAttachments, creatorPortfolioEntries,
  creatorProfiles, creatorSeries, creatorStudioPersonalKits, creatorSupportApplications,
  creatorSupportOffers, creatorWorkAssetTombstones, creatorWorkAssets, creatorWorkBookmarks,
  creatorWorkCollaborationEvents, creatorWorkCollaborators, creatorWorkCommentLikes,
  creatorWorkComments, creatorWorkCrdtNodeLoad, creatorWorkCrdtSnapshots,
  creatorWorkCrdtUpdateReceipts, creatorWorkCrdtUpdates, creatorWorkLikes,
  creatorWorkLiveLockClocks, creatorWorkLiveLocks, creatorWorkOpLogs, creatorWorkOpSnapshots,
  creatorWorkProductionWorkspaces, creatorWorkPublications, creatorWorkReleaseApprovals,
  creatorWorkReleases, creatorWorkReports, creatorWorkReviewFeedback, creatorWorkReviewLinks,
  creatorWorkRevisions, creatorWorkScopedWritePolicies, creatorWorkScopedWriteReceipts,
  creatorWorkTeamCommentActivities, creatorWorkTeamCommentMessages,
  creatorWorkTeamCommentMutations, creatorWorkTeamCommentReads, creatorWorkTeamCommentThreads,
  creatorWorks, educationAssignments, educationCanvasConnections,
  educationCanvasFeedbackDeliveries, educationCanvasRubricMappings, educationClassInvites,
  educationClassMembers, educationClasses, educationConversationShares, educationGrades,
  educationInstitutions, educationLessonPlans, educationLicenseLedger, educationLtiContexts,
  educationLtiLaunches, educationLtiPlatforms, educationLtiResourceLinks,
  educationPortfolioExports, educationSubmissions, fanPostLikes, fanPostReplies, fanPostReports,
  fanPosts, feedbackPosts, feedbackReplies, feedbackVotes, marketplaceSellerSettlementItems,
  marketplaceSellerSettlements, memberLevels, memberMessageBlocks, memberMessageParticipants,
  memberMessagePreferences, memberMessageReports, memberMessageThreads, memberMessages,
  membershipGrants, membershipPolicyOverrides, monetizationPlans, orgWorldviewChanges,
  orgWorldviewCharacters, orgWorldviewWorkLinks, orgWorldviews, organizationSsoProviders,
  personalCloudConnections, productionBinaryLock, productionCutSlice,
  productionEpisodeVoiceCommentaries, productionIntegrationConnections,
  productionIntegrationOauthStates, productionIntegrationReceipts, productionOperationPolicy,
  productionOperationPolicyAudit, productionOperationPolicyReceipts, productionOrganizationAudit,
  productionOrganizationInvites, productionOrganizationLinks, productionOrganizationMembers,
  productionOrganizationNotices, productionOrganizationReceipts, productionOrganizations,
  productionProjectEvents, productionProjectMutationReceipts, productionProjects,
  productionPushSubscriptions, productionQaInspection, productionRoyaltyLedger,
  productionStageGateAudit, productionStageGateDecisions, productionStageGateReceipts,
  productionStageGateRounds, productionStageGates, productionTeamAudit, productionTeamInvites,
  productionTeamMembers, productionTeamProjects, productionTeamReceipts,
  productionTeamWorkspaces, promotionBookmarks, promotionCommentLikes, promotionComments,
  promotionPosts, promotionReports, ratings, reads, revenueLedger, reviewLikes, reviewReplies,
  reviews, serviceIncidents, sessions, sharedLibraryPlacements, socketIoAttachments,
  studioAiComicDirectorApprovals, studioAiComicDirectorArtifacts, studioAiComicDirectorJobEvents,
  studioAiComicDirectorJobs, studioAiComicDirectorSessions, studioAiDailyQuotas,
  studioAiGlobalDailyQuotas, studioAiRequestGates, studioAiRequestReceipts, studioAiUsageLedger,
  studioAiVisualBibleRevisions, studioArtifacts, studioBlobs, studioCapabilityLedger,
  studioCompatibilityReports, studioExternalFileBindings, studioMutationReceipts,
  studioOperations, studioPinnedReviewFeedback, studioPinnedReviewShares, studioProjectGraphs,
  studioProjectLibraryEntries, studioReviewCommentAssignees, studioReviewComments,
  studioReviewDeliveries, studioReviewDeliveryEvents, studioReviewPolicies,
  studioReviewPolicyEvents, studioReviewReviewers, studioReviewVoiceNotes, studioRevisionBlobs,
  studioRevisionParents, studioRevisions, studioReviews, studioSpacePollVotes, studioSpacePolls,
  studioUploadSessionChunks, studioUploadSessions, studioVirtualSpaceBookings,
  studioVirtualSpaceCustomFurniture, studioVirtualSpaceDecorationLayouts,
  studioVirtualSpaceGalleryLikes, studioVirtualSpaceWaitlistEntries, subscriptions,
  supporterFundingSettings, supporterPayments, teamSubscriptionCharges, teamSubscriptions,
  toonstudioSchemaMigrations, users, verificationTokens, walletAccounts, walletLedgerEntries,
  walletLots, walletReservationAllocations, walletReservations,
} from "./schema/index";
export type {
  CommunityAttachmentRow, CommunityAttachmentState, CorporatePaymentMethod,
  CorporatePaymentStatus, CorporateQuotationConversionTargetType,
  CorporateQuotationEffectiveStatus, CorporateQuotationItemKind, CorporateQuotationStatus,
  CorporateTaxInvoiceSourceType, CorporateTaxInvoiceStatus, EducationAssignmentStatus,
  EducationCanvasConnectionStatus, EducationCanvasFeedbackDeliveryStatus,
  EducationClassMemberStatus, EducationClassRole, EducationClassStatus,
  EducationClassroomTemplateId, EducationInstitutionKind, EducationInstitutionStatus,
  EducationLessonPlanAssignment, EducationLessonPlanDocument, EducationLessonPlanWeek,
  EducationLicenseStatus, EducationLtiMessageType, EducationLtiPlatformStatus,
  EducationPortfolioExportKind, EducationPortfolioExportStatus, EducationRubricAxis,
  EducationRubricGrade, EducationRubricScoreMap, EducationSubmissionStatus,
  MarketplaceReviewAttachmentRow, MarketplaceReviewAttachmentState, MarketplaceSettlementStatus,
  NewProductionBinaryLockRow, NewProductionCutSliceRow, NewProductionQaInspectionRow,
  NewProductionRoyaltyLedgerRow, ProductionBinaryLockRow, ProductionCutSliceRow,
  ProductionQaInspectionRow, ProductionQaRedlinePoint, ProductionQaRedlineStroke,
  ProductionRoyaltyLedgerRow, ServiceIncidentSeverity, ServiceIncidentStatus,
  StudioMutationReceiptResponse, StudioOperationRecord, StudioProjectLibraryEntryRow,
  StudioUploadSessionState, StudioVirtualSpaceCustomFurnitureRow, TeamSubscriptionChargeStatus,
  TeamSubscriptionStatus,
} from "./schema/index";
export {
  creatorAssetStorageObjects, creatorAssetStorageReplicas, creatorWorkAssetStorageReferences,
  creatorWorkPublicationMedia, studioRecordingBoothAssets,
} from "./creator-asset-object-storage.schema";
export {
  creatorAssetArtifactSets, creatorAssetArtifacts, creatorAssetLicenseSnapshots,
  creatorAssetProcessingRuns, creatorAssetUploadSessions, creatorMarketplaceDraftRevisions,
  creatorMarketplaceDrafts, creatorMarketplaceEntitlementGrants,
  creatorMarketplaceReleaseArtifactBindings, creatorMarketplaceReleaseAvailability,
  creatorWorkCatalogAssetBindings,
} from "./creator-asset-platform.schema";
export {
  creatorAssetProcessingSteps, creatorAssetQaReports,
} from "./creator-asset-processing.schema";
export { creatorAssetRightsEvidence } from "./creator-asset-rights-evidence.schema";

export { studioBg3dBundleRevisions, studioBg3dBundleArtifacts } from "./studio-raster-asset.schema";
