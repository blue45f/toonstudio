import type { RevisionRef } from "./revision";
import type { ScopeRef } from "./scope";

export { PRODUCTION_SCOPE_KINDS } from "./scope";
export type { ProductionScopeKind, ScopeRef, ScopeAncestorRef } from "./scope";
export type { Submission } from "./submission";
export type { RevisionRef } from "./revision";
export type { ReviewPolicyLane, ReviewPolicy, ReviewDecisionValue, ReviewDecision, ApprovalEvaluation, ApprovalLaneEvaluation } from "./review-types";

export const PRODUCTION_MODEL_VERSION = 2 as const;
export const PRODUCTION_RISK_MODEL_VERSION = 2 as const;

export type ProductionLineage = "narrative" | "visual" | "integrated";

export const PRODUCTION_STUDIO_DOCUMENT_ROLES = [
  "story",
  "thumbnail",
  "lineart",
  "background",
  "color",
  "lettering",
  "final",
] as const;
export type ProductionStudioDocumentRole = (typeof PRODUCTION_STUDIO_DOCUMENT_ROLES)[number];

export interface ProductionStudioRevisionLink {
  readonly id: string;
  readonly projectId: string;
  readonly workId: string;
  readonly episodeId: string | null;
  readonly studioDocumentRef: string;
  readonly documentRole: ProductionStudioDocumentRole;
  readonly studioRevisionRef: RevisionRef;
  readonly deliverableId: string;
  readonly submissionId: string;
  readonly linkedByAssignmentId: string;
  readonly status: "submitted" | "approved" | "superseded";
  readonly linkedAt: string;
  readonly approvedAt: string | null;
}

export const COLLABORATION_MODELS = [
  "solo",
  "co-creator",
  "story-led-commission",
  "art-led-commission",
  "adaptation",
  "studio-production",
  "anthology",
  "replacement",
] as const;
export type CollaborationModel = (typeof COLLABORATION_MODELS)[number];

export const PRODUCTION_ROLE_TYPES = [
  "story-lead",
  "writer",
  "adaptation-writer",
  "associate-writer",
  "storyboard-artist",
  "associate-artist",
  "art-lead",
  "line-artist",
  "colorist",
  "background-artist",
  "letterer",
  "localizer",
  "editor",
  "producer",
  "rights-reviewer",
  "assistant",
  "line-assistant",
  "flat-color-assistant",
  "shading-assistant",
  "background-assistant",
  "effect-assistant",
  "lettering-assistant",
  "layout-artist",
  "key-animator",
  "inbetween-animator",
  "compositor",
  "vendor",
] as const;
export type ProductionRoleType = (typeof PRODUCTION_ROLE_TYPES)[number];

export type AssignmentStatus =
  | "invited"
  | "onboarding"
  | "active"
  | "paused"
  | "ending"
  | "ended";

export interface CollaborationParty {
  readonly id: string;
  readonly accountUserId: string | null;
  readonly legalIdentityRef: string | null;
  readonly publicDisplayName: string;
  readonly internalDisplayName: string;
  readonly contactPartyId: string | null;
  readonly agencyPartyId: string | null;
  readonly status: "invited" | "active" | "paused" | "ended";
}

export interface RoleAssignment {
  readonly id: string;
  readonly projectId: string;
  readonly partyId: string;
  readonly roleType: ProductionRoleType;
  readonly scope: ScopeRef;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly capabilities: readonly string[];
  readonly agreementRevisionRef: string | null;
  readonly publicCreditRole: string | null;
  readonly status: AssignmentStatus;
  readonly lead: boolean;
}

export const DECISION_DOMAINS = [
  "canon",
  "dialogue",
  "visual-direction",
  "character-design",
  "layout",
  "color",
  "lettering",
  "marketing",
  "publication",
  "schedule",
  "rights",
  "ai-use",
] as const;
export type DecisionDomain = (typeof DECISION_DOMAINS)[number];

export const AUTHORITY_LEVELS = [
  "propose",
  "comment",
  "consult",
  "approve",
  "veto",
  "decide",
  "mediate",
  "observe",
] as const;
export type AuthorityLevel = (typeof AUTHORITY_LEVELS)[number];

export interface DecisionAuthorityRule {
  readonly id: string;
  readonly projectId: string;
  readonly domain: DecisionDomain;
  readonly scope: ScopeRef;
  readonly proposerAssignmentIds: readonly string[];
  readonly requiredConsultAssignmentIds: readonly string[];
  readonly requiredApproverAssignmentIds: readonly string[];
  readonly decisionAssignmentId: string | null;
  readonly vetoAssignmentIds: readonly string[];
  readonly mediatorAssignmentId: string | null;
  readonly quorum: { readonly approvals: number; readonly eligible: number } | null;
  readonly effectiveFrom: string;
  readonly expiresAt: string | null;
  readonly agreementRevisionRef: string | null;
}

export interface CreativeCharter {
  readonly id: string;
  readonly projectId: string;
  readonly revision: number;
  readonly status:
    | "draft"
    | "party-review"
    | "agreed"
    | "active"
    | "amendment-proposed"
    | "superseded"
    | "archived";
  readonly coreExperience: string;
  readonly immutablePrinciples: readonly string[];
  readonly experimentalAreas: readonly string[];
  readonly storyAutonomy: readonly string[];
  readonly artAutonomy: readonly string[];
  readonly jointDecisionAreas: readonly string[];
  readonly feedbackPrinciples: readonly string[];
  readonly communicationRules: readonly string[];
  readonly confirmedByAssignmentIds: readonly string[];
  readonly agreementRevisionRef: string | null;
  readonly createdAt: string;
}

export type CreativeInstructionPriority =
  | "MUST_PRESERVE"
  | "INTENT"
  | "SUGGESTION"
  | "ARTIST_CHOICE"
  | "REFERENCE_ONLY"
  | "DO_NOT_USE";

export type CreativeLatitude = "exact" | "bounded" | "open" | "exploratory";

export interface CreativeInstruction {
  readonly id: string;
  readonly scope: ScopeRef;
  readonly priority: CreativeInstructionPriority;
  readonly latitude: CreativeLatitude;
  readonly text: string;
  readonly rationale: string;
  readonly sourceRevisionRef: string;
}

export interface EpisodeIntentSheet {
  readonly id: string;
  readonly episodeId: string;
  readonly audienceExperience: string;
  readonly openingInformation: readonly string[];
  readonly emotionalArc: readonly string[];
  readonly mustRememberScopeRefs: readonly ScopeRef[];
  readonly intentionallyHiddenInformation: readonly string[];
  readonly cliffhanger: string;
  readonly silentInformation: readonly string[];
  readonly compressionAllowance: readonly string[];
  readonly visualWhitespace: readonly string[];
  readonly platformConstraints: readonly string[];
  readonly accessibilityConstraints: readonly string[];
  readonly revisionRef: RevisionRef;
}

export type HandoffStatus =
  | "draft"
  | "internal-story-review"
  | "ready-to-offer"
  | "offered-to-art"
  | "clarification-open"
  | "accepted-by-art"
  | "production-started"
  | "superseded"
  | "cancelled";

export interface StoryToArtHandoffPackage {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly handoffRevision: number;
  readonly status: HandoffStatus;
  readonly storySnapshotRef: RevisionRef | null;
  readonly storyLockRef: RevisionRef | null;
  readonly storyBibleRevisionRef: string | null;
  readonly characterBibleRevisionRefs: readonly string[];
  readonly episodeIntentRef: string | null;
  readonly beatRefs: readonly string[];
  readonly sceneRefs: readonly string[];
  readonly lockedDialogueRefs: readonly string[];
  readonly continuityReferenceRefs: readonly string[];
  readonly visualRequirementRefs: readonly string[];
  readonly forbiddenInterpretationRefs: readonly string[];
  readonly assetRequirementRefs: readonly string[];
  readonly locationReferenceRefs: readonly string[];
  readonly costumeReferenceRefs: readonly string[];
  readonly instructions: readonly CreativeInstruction[];
  readonly platformProfileRef: string | null;
  readonly technicalDeliveryRuleRef: string | null;
  readonly rightsAndAiPolicyRef: string | null;
  readonly creditPolicyRef: string | null;
  readonly expectedDeliverables: readonly string[];
  readonly reviewPolicyRef: string | null;
  readonly decisionOwnerAssignmentIds: readonly string[];
  readonly dueAt: string | null;
  readonly openRiskAcceptances: readonly HandoffRiskAcceptance[];
  readonly createdByAssignmentId: string;
  readonly acceptedByAssignmentId: string | null;
  readonly acceptedAt: string | null;
  readonly digest: string;
  readonly createdAt: string;
}

export interface HandoffRiskAcceptance {
  readonly id: string;
  readonly code: string;
  readonly reason: string;
  readonly acceptedByAssignmentId: string;
  readonly acceptedAt: string;
  readonly expiresAt: string | null;
}

export type ClarificationCategory =
  | "narrative-ambiguity"
  | "visual-reference"
  | "continuity"
  | "technical"
  | "schedule"
  | "rights"
  | "credit";

export type ClarificationStatus =
  | "open"
  | "answered"
  | "decision-recorded"
  | "accepted-risk"
  | "closed";

export interface ClarificationThread {
  readonly id: string;
  readonly handoffId: string;
  readonly scope: ScopeRef;
  readonly category: ClarificationCategory;
  readonly blocking: boolean;
  readonly question: string;
  readonly askedByAssignmentId: string;
  readonly answerOwnerAssignmentId: string;
  readonly dueAt: string | null;
  readonly status: ClarificationStatus;
  readonly answer: string | null;
  readonly decisionRecordId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface HandoffReadinessInput {
  readonly package: StoryToArtHandoffPackage;
  readonly clarifications: readonly ClarificationThread[];
  /**
   * 이 회차의 팀 레퍼런스 보드 연결 상태 (비교 검수 4단계).
   * null이거나 없으면 보드 미연결로 보고 기존 "참고 자료" 산식을 그대로 쓴다.
   * 값이 있으면 보드 이미지 수가 "참고 자료" 지표의 세 번째 구성 요소가 된다:
   * 보드가 비면 미충족, 채워지면 충족.
   */
  readonly episodeReferenceBoard?: {
    readonly boardId: string;
    readonly itemCount: number;
  } | null;
}

export interface HandoffReadiness {
  readonly ready: boolean;
  readonly score: number;
  readonly hardBlocks: readonly HandoffReadinessIssue[];
  readonly advisories: readonly HandoffReadinessIssue[];
  readonly metrics: Readonly<Record<string, number>>;
}

export interface HandoffReadinessIssue {
  readonly code: string;
  readonly message: string;
  readonly scope: ScopeRef | null;
  readonly severity: "blocker" | "warning";
}

export type EpisodeCollaborationState =
  | "episode-planning"
  | "story-drafting"
  | "story-review"
  | "story-ready-for-art"
  | "art-clarification"
  | "thumbnailing"
  | "thumbnail-joint-review"
  | "thumbnail-locked"
  | "final-art-production"
  | "lettering-and-integration"
  | "joint-proof"
  | "publish-ready"
  | "published"
  | "blocked"
  | "paused-health"
  | "paused-contract"
  | "change-request-open"
  | "creator-replacement"
  | "cancelled";

export interface EpisodeCollaboration {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly revision: number;
  readonly state: EpisodeCollaborationState;
  readonly narrativeRevisionRef: RevisionRef | null;
  readonly visualRevisionRef: RevisionRef | null;
  readonly integratedRevisionRef: RevisionRef | null;
  readonly activeHandoffId: string | null;
  readonly openBlockerCount: number;
  readonly storyLockApproved: boolean;
  readonly thumbnailLockApproved: boolean;
  readonly jointProofApproved: boolean;
  readonly creditPreflightPassed: boolean;
  readonly publicationPreflightPassed: boolean;
  /** 실제 게시 상태와 분리된 제작 목표 마감이다. */
  readonly plannedReleaseAt?: string | null;
  readonly updatedAt: string;
}

export type CreativeBranchType =
  | "story-draft"
  | "story-amendment"
  | "visual-exploration"
  | "thumbnail"
  | "art-process"
  | "integration"
  | "hotfix";

export interface CreativeBranch {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly type: CreativeBranchType;
  readonly lineage: ProductionLineage;
  readonly baseRevisionRef: RevisionRef;
  readonly headRevisionRef: RevisionRef;
  readonly ownerAssignmentId: string;
  readonly purpose: string;
  readonly mergeTarget: ProductionLineage;
  readonly visibility: "private" | "team" | "reviewers";
  readonly allowedScopes: readonly ScopeRef[];
  readonly expiresAt: string | null;
  readonly status: "active" | "review" | "merged" | "closed" | "expired";
}

export const REVIEW_LANES = [
  "narrative",
  "canon-continuity",
  "visual-direction",
  "production",
  "lettering-localization",
  "accessibility",
  "rights-compliance",
  "client-publisher",
] as const;
export type ReviewLane = (typeof REVIEW_LANES)[number];

export interface CreativeMergeRequest {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly sourceBranchId: string;
  readonly targetLineage: ProductionLineage;
  readonly baseRevisionRef: RevisionRef;
  readonly proposedRevisionRef: RevisionRef;
  readonly mergedRevisionRef: RevisionRef | null;
  readonly summary: string;
  readonly changedScopes: readonly ScopeRef[];
  readonly affectedDecisionIds: readonly string[];
  readonly affectedApprovalIds: readonly string[];
  readonly requiredReviewLanes: readonly ReviewLane[];
  readonly mergePolicyId: string;
  readonly status:
    | "draft"
    | "ready-for-review"
    | "changes-requested"
    | "approved"
    | "conflicted"
    | "merged"
    | "closed";
  readonly createdByAssignmentId: string;
  readonly createdAt: string;
}

export type ProductionTaskStatus =
  | "draft"
  | "needs-input"
  | "ready"
  | "in-progress"
  | "internal-review"
  | "external-review"
  | "changes-requested"
  | "conditionally-approved"
  | "approved"
  | "done"
  | "blocked"
  | "paused"
  | "cancelled"
  | "out-of-scope";

export interface ProductionProcessStep {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly defaultRole: ProductionRoleType;
  readonly dependsOn: readonly string[];
  readonly wipLimit: number | null;
  readonly reviewRequired: boolean;
  readonly estimateHours: number;
  readonly completionCriteria: readonly string[];
}
export interface ProductionWorkflowProfile {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly scale: "solo" | "team" | "studio";
  readonly revision: number;
  readonly steps: readonly ProductionProcessStep[];
  readonly updatedAt: string;
}
export interface ProductionTaskTransition {
  readonly taskId: string;
  readonly fromStatus: ProductionTaskStatus;
  readonly toStatus: ProductionTaskStatus;
}

export interface ProductionTaskBriefBlock {
  readonly id: string;
  readonly kind: "paragraph" | "heading" | "checklist" | "quote";
  readonly text: string;
  readonly checked?: boolean;
}

export interface ProductionTask {
  readonly id: string;
  readonly projectId: string;
  readonly scope: ScopeRef;
  readonly processKey: string;
  readonly title: string;
  readonly priority?: "low" | "normal" | "high" | "urgent";
  readonly briefBlocks?: readonly ProductionTaskBriefBlock[];
  readonly status: ProductionTaskStatus;
  readonly assignmentIds: readonly string[];
  readonly reviewerAssignmentIds: readonly string[];
  readonly inputRevisionRefs: readonly RevisionRef[];
  readonly outputDeliverableIds: readonly string[];
  readonly dependencyTaskIds: readonly string[];
  readonly plannedStartAt?: string | null;
  readonly baselineDueAt?: string | null;
  readonly dueAt: string | null;
  readonly statusChangedAt?: string;
  readonly startedAt?: string | null;
  readonly completedAt?: string | null;
  readonly progressPercent?: number | null;
  readonly remainingEstimateHours?: number | null;
  readonly linkedRiskIds?: readonly string[];
  readonly estimateHours: {
    readonly optimistic: number;
    readonly likely: number;
    readonly pessimistic: number;
  } | null;
  readonly completionCriteria: readonly string[];
  readonly sourceAgreementMilestoneId: string | null;
}

export interface Deliverable {
  readonly id: string;
  readonly projectId: string;
  readonly scope: ScopeRef;
  readonly type: string;
  readonly expectedFormat: string;
  readonly completionCriteria: readonly string[];
  readonly currentSubmissionId: string | null;
  readonly approvedSubmissionId: string | null;
}

export type ChangeStage =
  | "pre-lock"
  | "post-story-lock"
  | "post-thumbnail-lock"
  | "in-final-art"
  | "post-joint-proof"
  | "post-publish";

export type ChangeAction =
  | "no-action"
  | "acknowledge"
  | "rebase"
  | "revise"
  | "re-review"
  | "change-order"
  | "rights-review"
  | "publication-hotfix";

export interface ChangeRequest {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string | null;
  readonly stage: ChangeStage;
  readonly sourceRevisionRef: RevisionRef;
  readonly proposedRevisionRef: RevisionRef;
  readonly changedScopes: readonly ScopeRef[];
  readonly reason: string;
  readonly requestedByAssignmentId: string;
  readonly status:
    | "draft"
    | "impact-analysis"
    | "awaiting-approval"
    | "approved"
    | "rejected"
    | "implementing"
    | "verification"
    | "completed"
    | "cancelled";
  readonly createdAt: string;
}

export interface ChangeImpact {
  readonly severity: "none" | "low" | "medium" | "high" | "critical";
  readonly actions: readonly ChangeAction[];
  readonly affectedProcessKeys: readonly string[];
  readonly invalidatedApprovalIds: readonly string[];
  readonly requiresScheduleRebaseline: boolean;
  readonly requiresCompensationReview: boolean;
  readonly requiresAgreementChange: boolean;
  readonly requiresRightsReview: boolean;
  readonly explanation: readonly string[];
}

export interface ScopePackage {
  readonly id: string;
  readonly projectId: string;
  readonly revision: number;
  readonly status: "draft" | "published" | "superseded" | "cancelled";
  readonly scopes: readonly ScopeRef[];
  readonly inputRevisionRefs: readonly RevisionRef[];
  readonly deliverableSpecifications: readonly string[];
  readonly acceptanceCriteria: readonly string[];
  readonly includedRevisionRounds: number;
  readonly schedule: {
    readonly proposalDueAt: string | null;
    readonly startsAt: string | null;
    readonly deliveryDueAt: string | null;
    readonly reviewResponseHours: number;
  };
  readonly rightsPolicyRef: string;
  readonly aiPolicyRef: string;
  readonly creditPolicyRef: string;
  readonly compensationTermsRef: string;
  readonly informationDisclosureLevel: "internal" | "nda" | "vendor" | "public";
  readonly digest: string;
  readonly createdAt: string;
}

export interface ScopePackageAddendum {
  readonly id: string;
  readonly scopePackageId: string;
  readonly sequence: number;
  readonly reason: string;
  readonly changedFields: readonly string[];
  readonly replacementScopePackageRevision: number;
  readonly createdAt: string;
}

export interface ProcurementRequirementsGate {
  readonly scopePackageId: string;
  readonly approvedScope: boolean;
  readonly sourceMaterialsAvailable: boolean;
  readonly styleReferencesAvailable: boolean;
  readonly accessProvisioned: boolean;
  readonly fileSpecificationConfirmed: boolean;
  readonly ndaConfirmed: boolean;
  readonly paymentConditionConfirmed: boolean;
  readonly blockingReasons: readonly string[];
}

export interface ContributionRecord {
  readonly id: string;
  readonly projectId: string;
  readonly partyId: string;
  readonly assignmentId: string;
  readonly scope: ScopeRef;
  readonly revisionRef: RevisionRef;
  readonly contributionType: string;
  readonly approvedAt: string | null;
  readonly approvalId: string | null;
}

export interface CreditEntry {
  readonly id: string;
  readonly partyId: string;
  readonly publicName: string;
  readonly roleLabel: string;
  readonly scopes: readonly ScopeRef[];
  readonly order: number;
  readonly media: readonly ("episode" | "series" | "export" | "marketing" | "metadata")[];
  readonly anonymous: boolean;
}

export interface CreditManifest {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string | null;
  readonly revision: number;
  readonly status: "draft" | "review" | "approved" | "superseded";
  readonly contentRevisionRefs: readonly RevisionRef[];
  readonly entries: readonly CreditEntry[];
  readonly approvedByAssignmentIds: readonly string[];
  readonly agreementRevisionRefs: readonly string[];
  readonly createdAt: string;
}

export type RightsInterestType =
  | "authorship-claim"
  | "copyright-share"
  | "publication-license"
  | "adaptation-license"
  | "secondary-use-consent"
  | "portfolio-license"
  | "ai-processing-consent"
  | "ai-training-consent";

export interface RightsInterest {
  readonly id: string;
  readonly projectId: string;
  readonly partyId: string;
  readonly type: RightsInterestType;
  readonly scope: ScopeRef;
  readonly status: "asserted" | "under-review" | "verified" | "disputed" | "expired";
  readonly agreementRevisionRef: string | null;
  readonly evidenceRefs: readonly string[];
  readonly startsAt: string | null;
  readonly endsAt: string | null;
}

export interface RevenueShareRule {
  readonly id: string;
  readonly revenueSource:
    | "domestic-serialization"
    | "foreign-serialization"
    | "print"
    | "video"
    | "game"
    | "merchandise"
    | "advertising"
    | "other";
  readonly basis: "gross" | "net";
  readonly deductions: readonly string[];
  readonly partySharesBasisPoints: Readonly<Record<string, number>>;
  readonly recoupmentRef: string | null;
}

export interface CompensationPlan {
  readonly id: string;
  readonly projectId: string;
  readonly revision: number;
  readonly status: "draft" | "agreed" | "active" | "superseded" | "ended";
  readonly fixedFeeTerms: readonly string[];
  readonly revenueShareRules: readonly RevenueShareRule[];
  readonly statementFrequency: "monthly" | "quarterly" | "semiannual" | "annual";
  readonly auditRight: boolean;
  readonly agreementRevisionRef: string | null;
  readonly createdAt: string;
}

export interface CreditPreflightResult {
  readonly passed: boolean;
  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
}
