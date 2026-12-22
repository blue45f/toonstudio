import type {
  RbacEvaluationResult,
  RoleAssignmentRecord,
  SecurityAuditEntry,
  SecurityPermissionId,
  SecurityRoleId,
  SecurityScopeType,
} from "@toonstudio/contracts/studio-security-rbac";

import { api } from "./api";

export interface CafePostAttachmentPayload {
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly dataUrl: string;
  readonly caption?: string;
  readonly spoilerBlur?: boolean;
}

export interface PlazaLiveMessageItem {
  readonly id: string;
  readonly partyId: string | null;
  /** 작성자 userId(서버가 인증 actor로 강제). 인증 도입 전 글에는 없을 수 있다. */
  readonly senderId?: string;
  readonly senderName: string;
  readonly roleLabel: string;
  readonly text: string;
  readonly createdAt: string;
}

export type PlazaAvailabilityMode = "urgent-sub-ready" | "online-ready" | "busy";
export type PlazaAvatarFacingMode = "down" | "left" | "right" | "up";

export interface PlazaPresenceItem {
  readonly userId: string;
  readonly nickname: string;
  readonly roleCode: string;
  readonly availability: PlazaAvailabilityMode;
  readonly tools: readonly string[];
  readonly cutRateKrw: number;
  readonly avatarArchetype?: string;
  readonly headline?: string;
  readonly emoteId?: string;
  readonly floorX?: number;
  readonly floorY?: number;
  readonly facing?: PlazaAvatarFacingMode;
  readonly updatedAt: string;
}

export interface PlazaEmoteEventItem {
  readonly id: string;
  readonly senderId: string;
  readonly senderName: string;
  readonly emoteId: string;
  readonly zoneId: string | null;
  readonly shoutoutText: string | null;
  readonly createdAt: string;
}

export interface PlazaTrustBadgeView {
  readonly avatarId: string;
  readonly nickname: string;
  readonly verifiedHandoffCount: number;
  readonly onTimeDeliveryRatePct: number;
  readonly cleanPassRatePct: number;
  readonly medianResponseMinutes: number;
  readonly badgeTier:
    | "unverified"
    | "verified-handoff"
    | "clean-finisher"
    | "studio-anchor";
  readonly badgeLabelKo: string;
}

export type ManuscriptColorProfileView =
  | "sRGB"
  | "Display-P3"
  | "CMYK"
  | "Grayscale";

export interface StarterKitColorChipView {
  readonly roleKo: string;
  readonly hex: string;
}

export interface PartyStarterKitView {
  readonly partyId: string;
  readonly workTitle: string;
  readonly canvasWidthPx: number;
  readonly dpi: number;
  readonly colorProfile: ManuscriptColorProfileView;
  readonly brushSpecKo: string;
  readonly perspectiveGuideKo: string;
  readonly colorChips: readonly StarterKitColorChipView[];
  readonly updatedAt: string;
}

export interface PlazaPreflightResultView {
  readonly passed: boolean;
  readonly parsedFromBinary: boolean;
  readonly fileName: string;
  readonly expectedWidthPx: number;
  readonly expectedDpi: number;
  readonly expectedColorProfile: ManuscriptColorProfileView;
  readonly detectedWidthPx: number | null;
  readonly detectedDpi: number | null;
  readonly detectedColorProfile: ManuscriptColorProfileView | null;
  readonly changedLayerCount: number;
  readonly unresolvedMandatoryPinCount: number;
  readonly issues: readonly {
    readonly code: string;
    readonly severity: "blocker" | "warning";
    readonly messageKo: string;
  }[];
  readonly summaryKo: string;
}

export interface AcademyClassroomView {
  readonly classroomId: string;
  readonly institutionName: string;
  readonly courseTitle: string;
  readonly instructorName: string;
  readonly cohortSize: number;
  readonly inviteCode: string;
  readonly feeKrw: 0;
  readonly targetWidthPx: number;
  readonly targetDpi: number;
  readonly submissions: readonly {
    readonly submissionId: string;
    readonly studentName: string;
    readonly episodeCutLabel: string;
    readonly unresolvedPinCount: number;
    readonly passedSpecPreflight: boolean;
    readonly approvalLocked: boolean;
  }[];
}

export interface StudioSkillExecutionStepView {
  readonly step: number;
  readonly wave?: number;
  readonly laneId?: string;
  readonly executionMode?: "parallel" | "sequential";
  readonly dependsOnSteps?: readonly number[];
  readonly phaseOrder: number;
  readonly phaseId: string;
  readonly phaseKo: string;
  readonly gateCheckKo?: string;
  readonly skill: string;
  readonly folder: string;
  readonly confidence: number;
  readonly activation: string;
  readonly targetFacets: readonly string[];
}

export interface StudioSkillWorkPacketView {
  readonly laneId: string;
  readonly wave: number;
  readonly assignedWorkerSlot?: number;
  readonly executionMode: "parallel" | "sequential";
  readonly isolationMode?: "readonly-shared" | "disjoint-files" | "cow-worktree" | "sequential-main";
  readonly conflictRisk?: "none" | "low" | "high";
  readonly mergeGate?: "no-merge-needed" | "direct-fast-forward" | "three-way-ast-merge";
  readonly rollbackStrategy?:
    | "none"
    | "git-worktree-drop"
    | "scoped-file-checkout"
    | "git-stash-checkpoint";
  readonly escalationPolicy?:
    | "report-blocker-only"
    | "retry-in-isolated-worktree"
    | "targeted-repair-and-reverify"
    | "rollback-and-replan";
  readonly recommendedRole?:
    | "architect-planner"
    | "core-implementer"
    | "ux-prose-polisher"
    | "readonly-verifier";
  readonly verifyCommand?: string;
  readonly producesArtifacts?: readonly string[];
  readonly consumesArtifacts?: readonly string[];
  readonly dependsOnLanes: readonly string[];
  readonly phaseId: string;
  readonly readOnlyAudit: boolean;
  readonly skill: string;
  readonly activation: string;
  readonly estimatedContextTokens?: number;
  readonly estimatedDurationSec?: number;
  readonly startOffsetSec?: number;
  readonly endOffsetSec?: number;
  readonly slackSec?: number;
  readonly onCriticalPath?: boolean;
  readonly scopedFacets: readonly string[];
  readonly scopedFiles?: readonly string[];
  readonly gateCheckKo: string;
}

export interface StudioSkillActivationBundleView {
  readonly parallelWaves: number;
  readonly handoffBarrierCount?: number;
  readonly maxConcurrency: number;
  readonly recommendedParallelAgents?: number;
  readonly marginalAgentGainSec?: number;
  readonly ceilingGapSec?: number;
  readonly dagSaturationPct?: number;
  readonly concurrencyCapApplied?: number | null;
  readonly workerUtilizationPct?: number;
  readonly workerLoadSkewPct?: number;
  readonly serialFractionPct?: number;
  readonly criticalPathWorkSharePct?: number;
  readonly bottleneckLaneId?: string | null;
  readonly bottleneckSharePct?: number;
  readonly bottleneckReliefSec?: number;
  readonly criticalPathSteps?: number;
  readonly parallelSpeedup?: number;
  readonly realizedSpeedup?: number;
  readonly dagMaxSpeedup?: number;
  readonly totalEstimatedContextTokens?: number;
  readonly criticalPathTokens?: number;
  readonly maxSlotTokens?: number;
  readonly contextBudgetTokens?: number | null;
  readonly budgetUtilizationPct?: number | null;
  readonly estimatedSequentialSec?: number;
  readonly estimatedWallClockSec?: number;
  readonly realizedSaveSec?: number;
  readonly idleWorkerSlotSec?: number;
  readonly totalSlackSec?: number;
  readonly criticalPathLanes?: readonly string[];
  readonly readyLanes?: readonly string[];
  readonly geminiSkills: readonly string[];
  readonly localPaths: readonly string[];
  readonly batchDirective: string;
  readonly workPackets?: readonly StudioSkillWorkPacketView[];
}

export interface StudioSkillRouteResultView {
  readonly engine: string;
  readonly routeUs: number;
  readonly inputRedacted: boolean;
  readonly totalMatched: number;
  readonly collectiveCoveragePct?: number;
  readonly uncoveredFacets?: readonly string[];
  readonly envelopeFormatDetected?:
    | "json-task"
    | "yaml-ticket"
    | "xml-prompt"
    | "markdown-checklist"
    | "chat-transcript"
    | "sarif-finding"
    | "http-exchange"
    | "ci-test-report"
    | "jsonl-log-stream"
    | "github-actions-log"
    | "otel-trace-json"
    | "playwright-report-json"
    | "gitlab-ci-log"
    | "vitest-jest-json"
    | "cargo-rustc-json"
    | "eslint-biome-json"
    | "tsc-compiler-log"
    | "pytest-console-log"
    | "ruff-mypy-pyright-log"
    | "go-test-golangci-log"
    | "apple-crash-ips-log"
    | "gradle-maven-build-log"
    | "dependency-vuln-audit-json"
    | "xcodebuild-swift-diag-log"
    | "lighthouse-webvitals-json"
    | "docker-buildkit-compose-log"
    | "sentry-crashlytics-event-json"
    | "kubernetes-kubectl-events-log"
    | "terraform-iac-plan-log"
    | null;
  readonly diagnosticsDetected?: readonly string[];
  readonly codeSignaturesDetected?: readonly string[];
  readonly cliUrlSignalsDetected?: readonly string[];
  readonly fencedLangsDetected?: readonly string[];
  readonly completedTasksDetected?: readonly string[];
  readonly transcriptTurnsDetected?: number;
  readonly negatedTargets?: readonly string[];
  readonly pinnedSkills?: readonly string[];
  readonly dedupedLoadedSkills?: readonly string[];
  readonly prunedByBudgetSkills?: readonly string[];
  readonly sessionCarryoverUsed?: boolean;
  readonly phaseLock?: "readonly-audit" | "architecture-only" | null;
  readonly inlineFilesDetected?: readonly string[];
  readonly diffFilesDetected?: readonly string[];
  readonly gitFilesDetected?: readonly string[];
  readonly skills: readonly {
    readonly name: string;
    readonly folder: string;
    readonly score: number;
    readonly mmrScore: number;
    readonly confidence: number;
    readonly facetCoveragePct: number;
    readonly activation: string;
    readonly description: string;
    readonly matchedFacets: readonly string[];
    readonly imeRecovered?: readonly string[];
    readonly fuzzyRecovered?: readonly string[];
    readonly capsule?: string;
    readonly virtual?: boolean;
  }[];
  readonly executionPlan?: readonly StudioSkillExecutionStepView[];
  readonly activationBundle?: StudioSkillActivationBundleView;
}

export const studioEcosystemClient = {
  evaluatePermission(payload: {
    /** 평가 대상. 생략하면 본인이며, 타인은 rbac 관리 권한자만 평가할 수 있다. */
    readonly userId?: string;
    readonly permission: SecurityPermissionId;
    readonly clientIp?: string;
  }) {
    return api.post<RbacEvaluationResult>("/studio-ecosystem/rbac/evaluate", payload);
  },

  assignRole(payload: {
    /** 서버가 무시한다. 권한 근거는 세션 actor의 실제 배정뿐이다. */
    readonly actorUserId?: string;
    readonly targetUserId: string;
    readonly displayName: string;
    readonly roleId: SecurityRoleId;
    readonly scopeType: SecurityScopeType;
    readonly scopeId: string;
  }) {
    return api.post<{ assignment: RoleAssignmentRecord; audit: SecurityAuditEntry }>(
      "/studio-ecosystem/rbac/assign",
      payload,
    );
  },

  listAuditLogs() {
    return api.get<{ items: SecurityAuditEntry[] }>("/studio-ecosystem/rbac/audit-logs");
  },

  listPlazaParties() {
    return api.get<{ parties: unknown[] }>("/studio-ecosystem/plaza/parties");
  },

  createPlazaParty(payload: {
    readonly title: string;
    readonly studioName: string;
    readonly genre: string;
    readonly roleCode: string;
    readonly budgetPerCutKrw: number;
    readonly urgent?: boolean;
    readonly collaborationPostId?: string;
  }) {
    return api.post<{ partyId: string; creatorUserId?: string; collaborationPostId?: string }>("/studio-ecosystem/plaza/parties", payload);
  },

  assignPlazaSlot(partyId: string, slotId: string, avatarId: string) {
    return api.post<{
      assigned: boolean;
      brokerageFeeRate?: 0;
      handoffReviewPath?: string;
    }>(
      `/studio-ecosystem/plaza/parties/${encodeURIComponent(partyId)}/slots/${encodeURIComponent(slotId)}/assign`,
      { avatarId },
    );
  },

  listPlazaMessages(partyId?: string) {
    return api.get<{ items: PlazaLiveMessageItem[] }>(
      "/studio-ecosystem/plaza/messages",
      { params: partyId ? { partyId } : undefined },
    );
  },

  postPlazaMessage(payload: {
    readonly partyId?: string | null;
    readonly senderName: string;
    readonly roleLabel?: string;
    readonly text: string;
  }) {
    return api.post<PlazaLiveMessageItem>(
      "/studio-ecosystem/plaza/messages",
      payload,
    );
  },

  listPlazaPresence() {
    return api.get<{ items: PlazaPresenceItem[] }>(
      "/studio-ecosystem/plaza/presence",
    );
  },

  upsertPlazaPresence(payload: {
    /** 서버가 무시하고 세션 actor로 강제한다. */
    readonly userId?: string;
    readonly nickname: string;
    readonly roleCode: string;
    readonly availability: PlazaAvailabilityMode;
    readonly tools?: readonly string[];
    readonly cutRateKrw?: number;
    readonly avatarArchetype?: string;
    readonly headline?: string;
    readonly emoteId?: string;
    readonly floorX?: number;
    readonly floorY?: number;
    readonly facing?: PlazaAvatarFacingMode;
  }) {
    return api.post<PlazaPresenceItem>(
      "/studio-ecosystem/plaza/presence",
      payload,
    );
  },

  listPlazaEmotes() {
    return api.get<{ items: PlazaEmoteEventItem[] }>(
      "/studio-ecosystem/plaza/emotes",
    );
  },

  triggerPlazaEmote(payload: {
    /** 서버가 무시하고 세션 actor로 강제한다. */
    readonly senderId?: string;
    readonly senderName: string;
    readonly emoteId: string;
    readonly zoneId?: string | null;
    readonly shoutoutText?: string | null;
  }) {
    return api.post<PlazaEmoteEventItem>(
      "/studio-ecosystem/plaza/emotes",
      payload,
    );
  },

  listPlazaTrustBadges() {
    return api.get<{ items: PlazaTrustBadgeView[] }>(
      "/studio-ecosystem/plaza/trust-badges",
    );
  },

  getPartyStarterKit(partyId: string) {
    return api.get<PartyStarterKitView>(
      `/studio-ecosystem/plaza/parties/${encodeURIComponent(partyId)}/starter-kit`,
    );
  },

  savePartyStarterKit(
    partyId: string,
    payload: Omit<PartyStarterKitView, "partyId" | "updatedAt">,
  ) {
    return api.post<PartyStarterKitView>(
      `/studio-ecosystem/plaza/parties/${encodeURIComponent(partyId)}/starter-kit`,
      payload,
    );
  },

  inspectManuscriptPreflight(payload: {
    readonly partyId?: string;
    readonly fileName: string;
    readonly headerBase64?: string;
    readonly reportedWidthPx?: number;
    readonly reportedDpi?: number;
    readonly reportedColorProfile?: ManuscriptColorProfileView;
    readonly changedLayerNames?: readonly string[];
    readonly unresolvedMandatoryPinCount?: number;
  }) {
    return api.post<PlazaPreflightResultView>(
      "/studio-ecosystem/plaza/preflight-check",
      payload,
    );
  },

  listAcademyClassrooms() {
    return api.get<{ items: AcademyClassroomView[] }>(
      "/studio-ecosystem/academy/classrooms",
    );
  },

  createAcademyClassroom(payload: {
    readonly institutionName: string;
    readonly courseTitle: string;
    readonly instructorName: string;
    readonly cohortSize?: number;
  }) {
    return api.post<AcademyClassroomView>(
      "/studio-ecosystem/academy/classrooms",
      payload,
    );
  },

  listCafePosts(scope?: SecurityScopeType) {
    return api.get<{ items: unknown[] }>("/studio-ecosystem/cafes/posts", {
      params: scope ? { scope } : undefined,
    });
  },

  createCafePost(
    cafeId: string,
    payload: {
      readonly scope: SecurityScopeType;
      readonly channel: string;
      readonly authorName: string;
      readonly title: string;
      readonly body: string;
      readonly attachments?: readonly CafePostAttachmentPayload[];
    },
  ) {
    return api.post<{ id: string }>(
      `/studio-ecosystem/cafes/${encodeURIComponent(cafeId)}/posts`,
      payload,
    );
  },

  compileModelerCut(payload: {
    readonly artStyle: string;
    readonly cameraShot: string;
    readonly lighting: string;
    readonly backgroundPrompt: string;
    readonly preserveLineartPass?: boolean;
  }) {
    return api.post<{ positivePrompt: string; renderPasses: readonly string[] }>(
      "/studio-ecosystem/modeler/compile",
      payload,
    );
  },

  evaluateIpReadiness(payload: {
    readonly workTitle: string;
    readonly publishedEpisodes: number;
    readonly hasCleanRightsBom: boolean;
  }) {
    return api.post<{ workTitle: string; readinessScore: number; status: string }>(
      "/studio-ecosystem/ip/evaluate",
      payload,
    );
  },

  triageSupport(message: string) {
    return api.post<{
      category: string;
      suggestHumanEscalation: boolean;
      estimatedQueueMinutes: number;
    }>("/studio-ecosystem/support/triage", { message });
  },

  routeSkills(payload: {
    readonly query: string;
    readonly priorQuery?: string;
    readonly alreadyLoadedSkills?: string | readonly string[];
    readonly topK?: number;
    readonly maxContextTokens?: number;
    readonly maxParallelAgents?: number;
    readonly files?: string;
    readonly includeVirtual?: boolean;
    readonly includePlan?: boolean;
    readonly capsule?: boolean;
  }) {
    return api.post<StudioSkillRouteResultView>("/studio-ecosystem/skills/route", payload);
  },

  issueDeliveryRightsCertificate(payload: {
    readonly workTitle: string;
    readonly episodeLabel: string;
    readonly creatorName: string;
    readonly verifiedAssets: readonly {
      readonly assetName: string;
      readonly category: "3d-bg" | "font" | "brush" | "texture" | "ai-assist";
      readonly licenseType: string;
      readonly licenseVerified: boolean;
    }[];
    readonly zeroUnauthorizedAiConfirmed: boolean;
  }) {
    return api.post<{
      certificateId: string;
      sha256Digest: string;
      shortVerifyCode: string;
      assetCount: number;
      issuedAt: string;
    }>("/studio-ecosystem/handoff/rights-certificate", payload);
  },

  createGuestReviewLink(payload: {
    readonly workspaceId: string;
    readonly episodeCutLabel: string;
    readonly ttlHours?: number;
  }) {
    return api.post<{
      token: string;
      workspaceId: string;
      episodeCutLabel: string;
      status: "active" | "revoked";
      expiresAt: string;
    }>("/studio-ecosystem/handoff/guest-links", payload);
  },

  revokeGuestReviewLink(token: string) {
    return api.post<{ status: "active" | "revoked" }>(
      "/studio-ecosystem/handoff/guest-links/revoke",
      { token },
    );
  },

  configureStudioByokPolicy(
    workspaceId: string,
    payload: {
      readonly enabled: boolean;
      readonly provider: "openai" | "anthropic" | "gemini" | "local";
      readonly keyTailHint?: string;
    },
  ) {
    return api.post<{
      workspaceId: string;
      enabled: boolean;
      provider: string;
      maskedKeyHint: string | null;
      platformTokenChargeKrw: 0;
    }>(
      `/studio-ecosystem/handoff/byok/${encodeURIComponent(workspaceId)}`,
      payload,
    );
  },
};
