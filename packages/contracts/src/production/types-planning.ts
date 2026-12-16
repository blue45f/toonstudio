import type { ProductionRisk, ProductionRiskAssessment, ProductionRiskPolicy, ProductionRiskResponse, ProductionRiskSignal } from "./risk-types";
import type { ChangeRequest, ClarificationThread, CollaborationModel, CollaborationParty, CompensationPlan, ContributionRecord, CreativeBranch, CreativeCharter, CreativeMergeRequest, CreditManifest, DecisionAuthorityRule, DecisionDomain, Deliverable, EpisodeCollaboration, PRODUCTION_MODEL_VERSION, ProductionStudioRevisionLink, ProductionTask, ProductionTaskStatus, ProductionWorkflowProfile, ReviewDecision, ReviewPolicy, RevisionRef, RightsInterest, RoleAssignment, ScopePackage, ScopePackageAddendum, ScopeRef, StoryToArtHandoffPackage, Submission } from "./types-workflow";

export type { ProductionRiskCategory, ProductionRiskSeverity, ProductionRiskResponseStatus, ProductionRiskStatus, ProductionRiskSource, ProductionRiskSignalState, ProductionRiskConfidence, ProductionRiskPolicy, ProductionRiskEvidence, ProductionRiskSignal, ProductionRiskResponse, ProductionRiskAssessment, ProductionRisk } from "./risk-types";

export type PlanningDocumentStatus =
  | "draft"
  | "review"
  | "approved"
  | "locked"
  | "superseded"
  | "archived";

export interface ProjectBrief {
  readonly id: string;
  readonly projectId: string;
  readonly revision: number;
  readonly status: PlanningDocumentStatus;
  readonly title: string;
  readonly logline: string;
  readonly synopsis: string;
  readonly themes: readonly string[];
  readonly genreKeys: readonly string[];
  readonly audience: readonly string[];
  readonly platformProfileRefs: readonly string[];
  readonly businessGoals: readonly string[];
  readonly constraints: readonly string[];
  readonly rightsBaselineRef: string | null;
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
}

export interface SeriesMaster {
  readonly id: string;
  readonly projectId: string;
  readonly revision: number;
  readonly status: PlanningDocumentStatus;
  readonly premise: string;
  readonly genreRules: readonly string[];
  readonly characterBibleRevisionRefs: readonly string[];
  readonly locationBibleRevisionRefs: readonly string[];
  readonly worldRules: readonly string[];
  readonly terminology: Readonly<Record<string, string>>;
  readonly styleRules: readonly string[];
  readonly forbiddenElements: readonly string[];
  readonly sourceEvidenceRefs: readonly string[];
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
}

export interface SeasonPlan {
  readonly id: string;
  readonly projectId: string;
  readonly seasonId: string;
  readonly revision: number;
  readonly status: PlanningDocumentStatus;
  readonly title: string;
  readonly goal: string;
  readonly plotArc: readonly string[];
  readonly characterArcRefs: readonly string[];
  readonly episodeOrder: readonly string[];
  readonly targetEpisodeCount: number;
  readonly releaseStartsAt: string | null;
  readonly releaseCadenceDays: number | null;
  readonly budgetCapMinor: number | null;
  readonly currency: string | null;
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
}

export interface EpisodePlan {
  readonly id: string;
  readonly projectId: string;
  readonly seasonId: string | null;
  readonly episodeId: string;
  readonly episodeNumber: number;
  readonly revision: number;
  readonly status: PlanningDocumentStatus;
  readonly title: string;
  readonly logline: string;
  readonly openingHook: string;
  readonly coreConflict: string;
  readonly turningPoints: readonly string[];
  readonly cliffhanger: string;
  /** 이번 회차의 목표 한 문장. 없으면 표면에서는 logline으로 폴백한다. */
  readonly goal?: string;
  /** 줄거리 본문 3~5문장. logline(한 줄 요약)과 별개로 회차 전체 흐름을 적는 자리다. */
  readonly synopsis?: string;
  /** 감정 변화 — 회차가 시작할 때와 끝날 때의 감정. 공정 템플릿 완료 기준 "회차 목표와 감정 변화 확정"의 후반부다. */
  readonly emotionalArc?: {
    readonly from: string;
    readonly to: string;
  };
  /**
   * 다음 화 훅 설계 (P-5) — cliffhanger(마무리 장면 자체)와 별개로, 그 장면이
   * 독자에게 남기는 질문과 다음 화 첫 장면이 받을 것을 기획 단계에서 고정한다.
   * 비어 있어도 저장은 되지만 게시 전 QC가 빈 칸을 warning으로 표시한다(강제 아님).
   */
  readonly hookDesign?: {
    readonly lastSceneQuestion: string;
    readonly nextOpening: string;
  };
  readonly characterRefs: readonly string[];
  readonly locationRefs: readonly string[];
  readonly targetCutCount: number;
  readonly targetScrollHeightPx: number;
  readonly dialogueDensity: "low" | "medium" | "high";
  readonly difficulty: 1 | 2 | 3 | 4 | 5;
  readonly riskIds: readonly string[];
  readonly narrativeRevisionRef: RevisionRef | null;
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
}

export interface ScenePlan {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly sceneId: string;
  readonly order: number;
  readonly revision: number;
  readonly status: PlanningDocumentStatus;
  readonly purpose: string;
  readonly locationRef: string | null;
  readonly timeLabel: string;
  readonly characterRefs: readonly string[];
  readonly emotionalBeat: string;
  readonly continuityRefs: readonly string[];
  readonly instructionRefs: readonly string[];
  readonly estimatedMinutes: number;
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
}

export interface CutPlan {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly sceneId: string;
  readonly cutId: string;
  readonly order: number;
  readonly revision: number;
  readonly status: PlanningDocumentStatus;
  readonly framing: string;
  readonly camera: string;
  readonly characterRefs: readonly string[];
  readonly dialogueRefs: readonly string[];
  readonly assetRequirementIds: readonly string[];
  readonly layerRequirements: readonly string[];
  readonly estimatedHours: number;
  readonly complexity: 1 | 2 | 3 | 4 | 5;
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
}

export type PlanningSnapshotType =
  | "brief-approval"
  | "series-master-lock"
  | "season-baseline"
  | "story-lock"
  | "thumbnail-lock"
  | "joint-proof"
  | "publication";

export interface PlanningSnapshot {
  readonly id: string;
  readonly projectId: string;
  readonly scope: ScopeRef;
  readonly type: PlanningSnapshotType;
  readonly sourceRevisionRefs: readonly RevisionRef[];
  readonly documentRefs: readonly string[];
  readonly approvedByAssignmentIds: readonly string[];
  readonly digest: string;
  readonly createdAt: string;
}

export interface AssetRequirement {
  readonly id: string;
  readonly projectId: string;
  readonly scope: ScopeRef;
  readonly category:
    | "character"
    | "costume"
    | "location"
    | "prop"
    | "3d"
    | "brush"
    | "font"
    | "audio"
    | "reference"
    | "other";
  readonly title: string;
  readonly specification: string;
  readonly sourcePlanRefs: readonly string[];
  readonly sourcing: "internal" | "external" | "marketplace" | "existing";
  readonly rightsRequirements: readonly string[];
  readonly requiredByAt: string | null;
  readonly status: "identified" | "sourcing" | "ready" | "blocked" | "cancelled";
}

export interface DecisionRecord {
  readonly id: string;
  readonly projectId: string;
  readonly scope: ScopeRef;
  readonly domain: DecisionDomain;
  readonly question: string;
  readonly decision: string;
  readonly rationale: string;
  readonly alternatives: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly decidedByAssignmentId: string;
  readonly consultedAssignmentIds: readonly string[];
  readonly supersedesDecisionId: string | null;
  readonly createdAt: string;
}

export type ProposalStatus =
  | "draft"
  | "submitted"
  | "clarification"
  | "shortlisted"
  | "selected"
  | "rejected"
  | "withdrawn"
  | "expired";

export interface ProcurementProposal {
  readonly id: string;
  readonly projectId: string;
  readonly scopePackageId: string;
  readonly scopePackageRevision: number;
  readonly proposerPartyId: string;
  readonly status: ProposalStatus;
  readonly understanding: string;
  readonly approach: string;
  readonly experienceRefs: readonly string[];
  readonly scheduleSummary: string;
  readonly milestoneDrafts: readonly {
    readonly title: string;
    readonly dueAt: string | null;
    readonly amountMinor: number;
  }[];
  readonly totalAmountMinor: number;
  readonly currency: string;
  readonly includedRevisionRounds: number;
  readonly assumptions: readonly string[];
  readonly exclusions: readonly string[];
  readonly risks: readonly string[];
  readonly submittedAt: string | null;
}

export interface ProductionAgreement {
  readonly id: string;
  readonly projectId: string;
  readonly revision: number;
  readonly status:
    | "draft"
    | "party-review"
    | "signed"
    | "active"
    | "paused"
    | "completed"
    | "terminated"
    | "superseded";
  readonly scopePackageId: string;
  readonly scopePackageRevision: number;
  readonly selectedProposalId: string | null;
  readonly partyIds: readonly string[];
  readonly totalAmountMinor: number;
  readonly currency: string;
  readonly rightsPolicyRef: string;
  readonly creditPolicyRef: string;
  readonly compensationPlanRef: string;
  readonly confidentialityPolicyRef: string | null;
  readonly signedEvidenceRefs: readonly string[];
  readonly effectiveAt: string | null;
  readonly endsAt: string | null;
  readonly createdAt: string;
}

export interface ContractChangeOrder {
  readonly id: string;
  readonly projectId: string;
  readonly agreementId: string;
  readonly revision: number;
  readonly status: "draft" | "party-review" | "approved" | "rejected" | "implemented" | "cancelled";
  readonly sourceChangeRequestId: string;
  readonly scopePackageAddendumId: string;
  readonly scheduleDeltaDays: number;
  readonly amountDeltaMinor: number;
  readonly currency: string;
  readonly revisedMilestoneIds: readonly string[];
  readonly approvedByAssignmentIds: readonly string[];
  readonly createdAt: string;
}

export interface ContractMilestone {
  readonly id: string;
  readonly projectId: string;
  readonly agreementId: string;
  readonly title: string;
  readonly sequence: number;
  readonly scopeRefs: readonly ScopeRef[];
  readonly deliverableIds: readonly string[];
  readonly acceptanceCriteria: readonly string[];
  readonly amountMinor: number;
  readonly currency: string;
  readonly dueAt: string | null;
  readonly status:
    | "pending-input"
    | "ready"
    | "in-progress"
    | "submitted"
    | "changes-requested"
    | "accepted"
    | "invoiced"
    | "paid"
    | "cancelled";
  readonly acceptedSubmissionIds: readonly string[];
}

export interface DeliveryRevision {
  readonly id: string;
  readonly projectId: string;
  readonly agreementId: string;
  readonly milestoneId: string;
  readonly revision: number;
  readonly submissionIds: readonly string[];
  readonly sourceObjectRefs: readonly string[];
  readonly licenseEvidenceRefs: readonly string[];
  readonly aiUseReceiptRefs: readonly string[];
  readonly checksum: string;
  readonly knownLimitations: readonly string[];
  readonly status: "draft" | "submitted" | "changes-requested" | "accepted" | "superseded";
  readonly submittedByAssignmentId: string;
  readonly submittedAt: string | null;
  readonly acceptedAt: string | null;
}

export interface ProductionInvoice {
  readonly id: string;
  readonly projectId: string;
  readonly agreementId: string;
  readonly milestoneId: string | null;
  readonly issuerPartyId: string;
  readonly recipientPartyId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: "draft" | "issued" | "verified" | "disputed" | "void" | "settled";
  readonly externalInvoiceRef: string | null;
  readonly issuedAt: string | null;
  readonly dueAt: string | null;
}

export interface PaymentRecord {
  readonly id: string;
  readonly projectId: string;
  readonly agreementId: string;
  readonly invoiceId: string;
  readonly payerPartyId: string;
  readonly payeePartyId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly status:
    | "recorded-pending-verification"
    | "verified-paid"
    | "failed"
    | "refunded"
    | "cancelled";
  readonly provider: string | null;
  readonly externalPaymentRef: string | null;
  readonly evidenceRefs: readonly string[];
  readonly verifiedByAssignmentId: string | null;
  readonly paidAt: string | null;
  readonly createdAt: string;
}

export interface ProductionDispute {
  readonly id: string;
  readonly projectId: string;
  readonly agreementId: string;
  readonly scope: ScopeRef;
  readonly category:
    | "scope"
    | "quality"
    | "schedule"
    | "payment"
    | "rights"
    | "credit"
    | "conduct"
    | "other";
  readonly openedByPartyId: string;
  readonly respondentPartyIds: readonly string[];
  readonly statement: string;
  readonly evidenceRefs: readonly string[];
  readonly status: "open" | "response" | "mediation" | "resolved" | "closed";
  readonly resolution: string | null;
  readonly openedAt: string;
  readonly resolvedAt: string | null;
}

export type ResourceCalendarExceptionType =
  | "time-off"
  | "holiday"
  | "overtime"
  | "capacity-override";

export interface ResourceCalendarException {
  readonly id: string;
  readonly type: ResourceCalendarExceptionType;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly availableHours: number;
  readonly reason: string;
}

export interface ResourceCalendar {
  readonly id: string;
  readonly projectId: string;
  readonly assignmentId: string;
  readonly timezone: string;
  readonly weeklyHours: number;
  readonly dailyHours: number;
  readonly workingWeekdays: readonly number[];
  readonly exceptions: readonly ResourceCalendarException[];
  readonly revision: number;
  readonly updatedAt: string;
}

export interface ScheduleBaselineItem {
  readonly taskId: string;
  readonly dueAt: string | null;
  readonly assignmentIds: readonly string[];
  readonly estimateLikelyHours: number | null;
}

export interface ScheduleBaseline {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly createdByAssignmentId: string;
  readonly releaseAt: string | null;
  readonly items: readonly ScheduleBaselineItem[];
  readonly active: boolean;
  readonly createdAt: string;
}

export type ReleasePlanStatus =
  | "draft"
  | "preflight"
  | "ready"
  | "scheduled"
  | "published"
  | "failed"
  | "withdrawn";

export interface EpisodeReleasePlan {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly platformKey: string;
  readonly locale: string;
  readonly timezone: string;
  readonly scheduledAt: string | null;
  readonly status: ReleasePlanStatus;
  readonly title: string;
  readonly description: string;
  readonly thumbnailRevisionRef: string | null;
  readonly sourceSubmissionIds: readonly string[];
  readonly requiredCheckKeys: readonly string[];
  readonly passedCheckKeys: readonly string[];
  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
  readonly externalReleaseId: string | null;
  readonly externalUrl: string | null;
  readonly revision: number;
  readonly updatedAt: string;
}

export type ExternalReviewPermission = "view" | "comment" | "approve" | "download";
export type ExternalReviewDecision = "comment" | "approve" | "request-changes";

export interface ExternalReviewResponse {
  readonly id: string;
  readonly reviewerName: string;
  readonly decision: ExternalReviewDecision;
  readonly note: string;
  readonly createdAt: string;
  /**
   * 외부 검수자가 비교 검수 화면에 남긴 핀의 직렬화 JSON
   * (웹 compare-review-snapshot 모델의 CompareSnapshotPin[] 포맷, 코어는 불투명 문자열로 보관).
   * 비교 스냅샷이 없는 검수본의 응답에서는 생략된다.
   */
  readonly comparePinsJson?: string | null;
}

export interface ExternalReviewAccess {
  readonly id: string;
  readonly projectId: string;
  readonly scope: ScopeRef;
  readonly label: string;
  readonly tokenDigest: string;
  readonly submissionIds: readonly string[];
  readonly permissions: readonly ExternalReviewPermission[];
  readonly watermark: boolean;
  readonly expiresAt: string;
  readonly status: "active" | "revoked" | "expired";
  readonly createdByAssignmentId: string;
  readonly createdAt: string;
  readonly lastAccessedAt: string | null;
  /**
   * 고정 검수본에 함께 고정된 비교 검수 스냅샷의 직렬화 JSON
   * (웹 compare-review-snapshot 모델의 CompareReviewSnapshot 포맷, 코어는 불투명 문자열로 보관).
   * 생성 시점의 비교 구성(소스·모드·핀) 복사본이라 이후 비교 구성이 바뀌어도
   * 이 링크의 화면은 바뀌지 않는다. 비교 구성이 없는 검수본에서는 null/생략.
   */
  readonly compareSnapshotJson?: string | null;
  readonly responses: readonly ExternalReviewResponse[];
}

export type ProductionAutomationTrigger =
  | "task-status-changed"
  | "due-soon"
  | "due-passed"
  | "capacity-exceeded"
  | "release-preflight-failed"
  | "review-opened"
  | "manual";

export interface ProductionAutomationCondition {
  readonly field:
    | "task-status"
    | "process-key"
    | "days-to-due"
    | "episode-state"
    | "load-percent"
    | "release-status";
  readonly operator: "equals" | "not-equals" | "contains" | "gte" | "lte";
  readonly value: string | number;
}

export type ProductionAutomationAction =
  | {
      readonly type: "notify";
      readonly assignmentIds: readonly string[];
      readonly urgency: "info" | "warning" | "critical";
      readonly message: string;
    }
  | {
      readonly type: "create-task";
      readonly title: string;
      readonly processKey: string;
      readonly assignmentIds: readonly string[];
      readonly dueInHours: number;
    }
  | {
      readonly type: "request-status-transition";
      readonly taskStatus: ProductionTaskStatus;
    };

export interface ProductionAutomationRule {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly trigger: ProductionAutomationTrigger;
  readonly conditions: readonly ProductionAutomationCondition[];
  readonly actions: readonly ProductionAutomationAction[];
  readonly failurePolicy: "continue" | "stop" | "require-review";
  readonly enabled: boolean;
  readonly revision: number;
  readonly lastEvaluatedAt: string | null;
  readonly createdByAssignmentId: string;
  readonly updatedAt: string;
}

/** 연재 운영 알림 유형 — 정책의 유형별 on/off(mutedTypes)가 이 집합을 기준으로 한다. */
export type ProductionNotificationType =
  | "assignment"
  | "mention"
  | "review"
  | "due-soon"
  | "overdue"
  | "blocker"
  | "release"
  | "automation";

export interface ProductionNotificationPolicy {
  readonly id: string;
  readonly projectId: string;
  readonly assignmentId: string;
  readonly timezone?: string;
  readonly channels: readonly ("in-app" | "email" | "push" | "webhook")[];
  readonly digest: "immediate" | "daily" | "weekly";
  readonly quietHoursStart: string | null;
  readonly quietHoursEnd: string | null;
  readonly dueSoonHours: number;
  readonly escalationHours: number;
  readonly enabled: boolean;
  /**
   * 유형별 끄기 (G1 알림 도달 설계). 여기에 든 유형은 다이제스트·통합 작업함
   * 투영에서 제외된다. 필드가 없으면 전 유형 켜짐으로 본다 (기존 저장 정책 호환).
   * 긴급(critical) 알림도 예외 없이 적용되므로, 편집 화면은 그 사실을 고지한다.
   */
  readonly mutedTypes?: readonly ProductionNotificationType[];
  readonly updatedAt: string;
}

export interface ProductionNotification {
  readonly id: string;
  readonly projectId: string;
  readonly assignmentId: string | null;
  readonly type: ProductionNotificationType;
  readonly title: string;
  readonly body: string;
  readonly href: string;
  readonly urgency: "info" | "warning" | "critical";
  readonly sourceType: string;
  readonly sourceId: string;
  readonly status: "unread" | "read" | "dismissed";
  readonly createdAt: string;
  readonly readAt: string | null;
}

export interface ProductionSavedViewSort {
  readonly field: string;
  readonly direction: "asc" | "desc";
}

export interface ProductionSavedView {
  readonly id: string;
  readonly projectId: string;
  readonly ownerAssignmentId: string | null;
  readonly name: string;
  readonly resource: "tasks" | "episodes" | "reviews" | "schedule" | "portfolio";
  readonly filters: Readonly<Record<string, string>>;
  readonly sort: readonly ProductionSavedViewSort[];
  readonly columns: readonly string[];
  readonly density: "comfortable" | "compact";
  readonly shared: boolean;
  readonly dashboardWidgets: readonly string[];
  readonly updatedAt: string;
}

/**
 * 보드 열별 카드 순서 문서 (PM-UX-3에서 서버 정본으로 승격).
 *
 * 열 id → 위에서 아래 순서의 카드(작업) id 목록이다. 순서는 표시 전용 메타데이터로
 * 작업 상태·승인 규칙에 영향을 주지 않으며, aggregate에 내장돼 프로젝트와 함께
 * revision·감사 이벤트 규약을 그대로 탄다. 필드가 없으면(undefined) 아직 서버에
 * 순서가 없는 프로젝트다 — 클라이언트 로컬 순서의 1회 이전 대상 판정에 쓴다.
 */
export interface ProductionBoardOrder {
  readonly columns: Readonly<Record<string, readonly string[]>>;
}

export interface ProductionAuditEvent {
  readonly id: string;
  readonly projectId: string;
  readonly aggregateRevision: number;
  readonly actorPartyId: string | null;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly beforeDigest: string | null;
  readonly afterDigest: string | null;
  readonly reason: string | null;
  readonly occurredAt: string;
}

export interface ProductionProjectAggregate {
  readonly modelVersion: typeof PRODUCTION_MODEL_VERSION;
  readonly projectId: string;
  readonly workId: string;
  readonly organizationId: string | null;
  readonly title: string;
  readonly collaborationModel: CollaborationModel;
  readonly revision: number;
  readonly parties: readonly CollaborationParty[];
  readonly assignments: readonly RoleAssignment[];
  readonly authorityRules: readonly DecisionAuthorityRule[];
  readonly charters: readonly CreativeCharter[];
  readonly episodes: readonly EpisodeCollaboration[];
  readonly handoffs: readonly StoryToArtHandoffPackage[];
  readonly clarifications: readonly ClarificationThread[];
  readonly branches: readonly CreativeBranch[];
  readonly mergeRequests: readonly CreativeMergeRequest[];
  readonly reviewPolicies: readonly ReviewPolicy[];
  readonly reviewDecisions: readonly ReviewDecision[];
  readonly tasks: readonly ProductionTask[];
  readonly deliverables: readonly Deliverable[];
  readonly submissions: readonly Submission[];
  readonly studioRevisionLinks?: readonly ProductionStudioRevisionLink[];
  readonly changeRequests: readonly ChangeRequest[];
  readonly scopePackages: readonly ScopePackage[];
  readonly scopePackageRevisionArchive: readonly ScopePackage[];
  readonly scopePackageAddenda: readonly ScopePackageAddendum[];
  readonly contributions: readonly ContributionRecord[];
  readonly creditManifests: readonly CreditManifest[];
  readonly rightsInterests: readonly RightsInterest[];
  readonly compensationPlans: readonly CompensationPlan[];
  readonly projectBriefs: readonly ProjectBrief[];
  readonly seriesMasters: readonly SeriesMaster[];
  readonly seasonPlans: readonly SeasonPlan[];
  readonly episodePlans: readonly EpisodePlan[];
  readonly scenePlans: readonly ScenePlan[];
  readonly cutPlans: readonly CutPlan[];
  readonly planningSnapshots: readonly PlanningSnapshot[];
  readonly assetRequirements: readonly AssetRequirement[];
  readonly riskPolicy: ProductionRiskPolicy;
  readonly riskSignals: readonly ProductionRiskSignal[];
  readonly risks: readonly ProductionRisk[];
  readonly riskResponses: readonly ProductionRiskResponse[];
  readonly riskAssessments: readonly ProductionRiskAssessment[];
  readonly decisions: readonly DecisionRecord[];
  readonly proposals: readonly ProcurementProposal[];
  readonly agreements: readonly ProductionAgreement[];
  readonly changeOrders: readonly ContractChangeOrder[];
  readonly contractMilestones: readonly ContractMilestone[];
  readonly deliveryRevisions: readonly DeliveryRevision[];
  readonly invoices: readonly ProductionInvoice[];
  readonly paymentRecords: readonly PaymentRecord[];
  readonly disputes: readonly ProductionDispute[];
  readonly resourceCalendars?: readonly ResourceCalendar[];
  readonly scheduleBaselines?: readonly ScheduleBaseline[];
  readonly releasePlans?: readonly EpisodeReleasePlan[];
  readonly externalReviewAccesses?: readonly ExternalReviewAccess[];
  readonly automationRules?: readonly ProductionAutomationRule[];
  readonly notificationPolicies?: readonly ProductionNotificationPolicy[];
  readonly notifications?: readonly ProductionNotification[];
  readonly savedViews?: readonly ProductionSavedView[];
  readonly workflowProfile?: ProductionWorkflowProfile | null;
  /** 열별 카드 순서. 없으면 서버에 아직 순서가 없는 프로젝트 (로컬 이전 전). */
  readonly boardOrder?: ProductionBoardOrder;
  /**
   * 프로젝트 대표 표지 이미지 (https URL 또는 data:image URL).
   * 생성 시 연결된 작품의 표지(creator_work.cover)로 시드되고, 이후에는
   * set-project-cover 명령으로만 바뀐다. null이면 표지가 없는 프로젝트 —
   * 표면을 지어내지 않고 타이포그래픽 폴백을 유지한다.
   */
  readonly coverImageUrl?: string | null;
  readonly auditEvents: readonly ProductionAuditEvent[];
  readonly createdAt: string;
  readonly updatedAt: string;
}
