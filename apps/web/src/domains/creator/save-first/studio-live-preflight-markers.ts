/**
 * 출고 전 3초 신호등(권리 · 말풍선 · 규격) 및 인라인 해결 이동 매핑.
 *
 * 기존 Rights BOM 상업 차단과 모바일 가독성 미측정(직접 확인) 원칙을 바꾸지 않고,
 * 긴 검사 목록 위에 3칸 신호등 요약을 투영하는 순수 모듈이다.
 */

import type { UnifiedCommercialExportPreflightResult } from "../export/studio-unified-preflight-contract";
import type {
  StudioPublishComplianceChecklist,
  StudioPublishComplianceResult,
} from "./publish-compliance";
import type {
  StudioPublishAiUsage,
  StudioPublishPreflightResult,
} from "../studio-publish-preflight";

export type StudioPreflightTrafficTone = "green" | "yellow" | "red";
export type StudioPreflightPillarId = "rights" | "dialogue" | "spec";

export type StudioPreflightMarkerTargetId =
  | "publish-preflight-check-rights-bom"
  | "publish-compliance-title"
  | "publish-preflight-check-legibility"
  | "publish-preflight-check-smart-slice"
  | "publish-preflight-target-group";

export interface StudioPreflightTrafficMarker {
  readonly id: StudioPreflightPillarId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly tone: StudioPreflightTrafficTone;
  readonly statusKo: string;
  readonly statusEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly issueCount: number;
  readonly targetId: StudioPreflightMarkerTargetId;
}

export interface StudioPreflightIssueLike {
  readonly code: string;
  readonly severity: "error" | "warning";
  readonly source: "구조" | "자가 점검" | "소재 권리" | "모바일 가독성" | "스마트 컷";
}

export interface BuildLivePreflightMarkersInput {
  readonly commercialReport: UnifiedCommercialExportPreflightResult;
  readonly result: StudioPublishPreflightResult;
  readonly compliance: StudioPublishComplianceChecklist;
  readonly complianceResult: StudioPublishComplianceResult;
}

const RIGHTS_ISSUE_CODES = new Set([
  "OWNERSHIP_RIGHTS_UNCONFIRMED",
  "REFERENCE_RIGHTS_UNCONFIRMED",
  "THIRD_PARTY_USE_ANSWER_REQUIRED",
  "THIRD_PARTY_LICENSES_UNCONFIRMED",
  "THIRD_PARTY_ATTRIBUTION_MISSING",
  "THIRD_PARTY_DECLARATION_INCONSISTENT",
  "AI_DISCLOSURE_UNCONFIRMED",
  "AI_RESULT_LABEL_REQUIRED",
  "AI_RESULT_LABEL_ADVISED",
  "AI_DISCLOSURE_MISSING",
  "AI_PROVENANCE_MISSING",
  "TAPAS_AI_GENERATED_CONTENT_PROHIBITED",
  "POLICY_REVIEW_UNCONFIRMED",
]);

function isDialogueIssue(issue: StudioPreflightIssueLike): boolean {
  if (issue.source === "모바일 가독성") return true;
  return /BUBBLE|LETTERING|LEGIBILITY/u.test(issue.code);
}

function isRightsIssue(issue: StudioPreflightIssueLike): boolean {
  return issue.source === "소재 권리" || RIGHTS_ISSUE_CODES.has(issue.code);
}

export function countPreflightRemainingRequiredChecks(
  compliance: StudioPublishComplianceChecklist,
  aiUsage: StudioPublishAiUsage,
): number {
  let remaining = 0;
  if (compliance.audienceRating === null) remaining += 1;
  if (compliance.contentFlags.sexualContent === null) remaining += 1;
  if (compliance.contentFlags.violence === null) remaining += 1;
  if (compliance.contentFlags.strongLanguage === null) remaining += 1;
  if (compliance.thirdParty.used === null) remaining += 1;
  if (compliance.thirdParty.used === true && !compliance.thirdParty.licensesConfirmed) remaining += 1;
  if (!compliance.ownershipRightsConfirmed) remaining += 1;
  if (!compliance.referenceRightsConfirmed) remaining += 1;
  if (aiUsage !== "none" && !compliance.aiDisclosureConfirmed) remaining += 1;
  if (!compliance.policyReviewConfirmed) remaining += 1;
  return remaining;
}

/** 문제 항목 클릭 시 해결할 수 있는 패널 섹션·상세 카드로 연결한다. */
export function resolvePreflightIssueTarget(
  issue: StudioPreflightIssueLike,
): StudioPreflightMarkerTargetId {
  if (issue.source === "소재 권리") return "publish-preflight-check-rights-bom";
  if (issue.source === "모바일 가독성" || isDialogueIssue(issue)) {
    return "publish-preflight-check-legibility";
  }
  if (issue.source === "스마트 컷") return "publish-preflight-check-smart-slice";
  if (issue.source === "자가 점검" || isRightsIssue(issue)) {
    return "publish-compliance-title";
  }
  return "publish-preflight-target-group";
}

function countBySeverity(
  issues: readonly StudioPreflightIssueLike[],
): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    if (issue.severity === "error") errors += 1;
    else warnings += 1;
  }
  return { errors, warnings };
}

/**
 * 권리 · 말풍선 · 규격 3칸 신호등을 계산한다.
 * - 권리: Rights BOM 상업 차단 또는 권리 오류는 red, 개인 백업 전용/미확인 항목은 yellow.
 * - 말풍선: 미측정(unverified)은 통과로 위장하지 않고 yellow("직접 확인")로 표시한다.
 * - 규격: 구조/규격 오류는 red, 분할 조정·경고는 yellow.
 */
export function buildLivePreflightMarkers({
  commercialReport,
  result,
  compliance,
  complianceResult,
}: BuildLivePreflightMarkersInput): readonly StudioPreflightTrafficMarker[] {
  const combined: StudioPreflightIssueLike[] = [
    ...result.issues.map((issue) => ({
      code: issue.code,
      severity: issue.severity,
      source: "구조" as const,
    })),
    ...complianceResult.issues.map((issue) => ({
      code: issue.code,
      severity: issue.severity,
      source: "자가 점검" as const,
    })),
    ...commercialReport.issues.map((issue) => ({
      code: issue.id,
      severity: issue.severity === "blocker" ? ("error" as const) : ("warning" as const),
      source:
        issue.category === "rights-bom"
          ? ("소재 권리" as const)
          : issue.category === "mobile-legibility"
            ? ("모바일 가독성" as const)
            : ("스마트 컷" as const),
    })),
  ];

  const rightsIssues = combined.filter(isRightsIssue);
  const dialogueIssues = combined.filter(isDialogueIssue);
  const specIssues = combined.filter((issue) => !isRightsIssue(issue) && !isDialogueIssue(issue));

  const rightsCounts = countBySeverity(rightsIssues);
  const dialogueCounts = countBySeverity(dialogueIssues);
  const specCounts = countBySeverity(specIssues);

  const { rightsBom, mobileLegibility, smartSlice } = commercialReport;
  const rightsBomBlocked = rightsBom.status === "blocked";
  const rightsBomPersonalOnly = rightsBom.status === "personal-only";
  const rightsUnconfirmed =
    !compliance.ownershipRightsConfirmed
    || !compliance.referenceRightsConfirmed
    || compliance.thirdParty.used === null
    || (compliance.thirdParty.used === true && !compliance.thirdParty.licensesConfirmed)
    || !compliance.policyReviewConfirmed;

  const rightsMarker: StudioPreflightTrafficMarker = rightsBomBlocked || rightsCounts.errors > 0
    ? {
      id: "rights",
      labelKo: "권리",
      labelEn: "Rights",
      tone: "red",
      statusKo: rightsBomBlocked ? `차단 ${rightsBom.blockerCount}건` : `차단 ${rightsCounts.errors}건`,
      statusEn: rightsBomBlocked ? `${rightsBom.blockerCount} blocked` : `${rightsCounts.errors} blocked`,
      summaryKo: rightsBomBlocked
        ? "상업 출고 불가 소재를 먼저 교체하거나 백업으로 전환하세요."
        : "권리·출처 필수 확인 항목이 비어 있어요.",
      summaryEn: rightsBomBlocked
        ? "Replace non-commercial assets or switch to personal backup."
        : "Complete required rights and attribution confirmations.",
      issueCount: rightsCounts.errors + rightsCounts.warnings,
      targetId: rightsBomBlocked ? "publish-preflight-check-rights-bom" : "publish-compliance-title",
    }
    : rightsBomPersonalOnly
      ? {
        id: "rights",
        labelKo: "권리",
        labelEn: "Rights",
        tone: "yellow",
        statusKo: "백업 전용",
        statusEn: "Backup only",
        summaryKo: "개인 보관용이라 상업 게시 전 라이선스 검사가 필요해요.",
        summaryEn: "Personal backup does not clear commercial publishing rights.",
        issueCount: rightsCounts.warnings,
        targetId: "publish-preflight-check-rights-bom",
      }
      : rightsCounts.warnings > 0 || rightsUnconfirmed
        ? {
          id: "rights",
          labelKo: "권리",
          labelEn: "Rights",
          tone: "yellow",
          statusKo: "확인 필요",
          statusEn: "Review",
          summaryKo: "권리·출처 자가 확인을 마쳐야 출고할 수 있어요.",
          summaryEn: "Confirm rights and attribution declarations before exporting.",
          issueCount: rightsCounts.warnings,
          targetId: "publish-compliance-title",
        }
        : {
          id: "rights",
          labelKo: "권리",
          labelEn: "Rights",
          tone: "green",
          statusKo: "통과",
          statusEn: "Clear",
          summaryKo: rightsBom.checkedAssetCount > 0
            ? `등록 소재 ${rightsBom.checkedAssetCount}건과 권리 확인을 마쳤어요.`
            : "등록된 제한 소재 없이 권리 확인을 마쳤어요.",
          summaryEn: rightsBom.checkedAssetCount > 0
            ? `${rightsBom.checkedAssetCount} registered assets and rights checks cleared.`
            : "Rights checks cleared with no restricted assets registered.",
          issueCount: 0,
          targetId: "publish-preflight-check-rights-bom",
        };

  const dialogueMarker: StudioPreflightTrafficMarker = dialogueCounts.errors > 0
    ? {
      id: "dialogue",
      labelKo: "말풍선",
      labelEn: "Dialogue",
      tone: "red",
      statusKo: `차단 ${dialogueCounts.errors}건`,
      statusEn: `${dialogueCounts.errors} blocked`,
      summaryKo: "출고를 막는 대사·말풍선 오류가 있어요.",
      summaryEn: "Resolve blocking dialogue or lettering issues.",
      issueCount: dialogueCounts.errors + dialogueCounts.warnings,
      targetId: "publish-preflight-check-legibility",
    }
    : mobileLegibility.status === "warning"
      ? {
        id: "dialogue",
        labelKo: "말풍선",
        labelEn: "Dialogue",
        tone: "yellow",
        statusKo: `작음 ${mobileLegibility.warningCount}곳`,
        statusEn: `${mobileLegibility.warningCount} small`,
        summaryKo: "스마트폰 화면에서 글자가 작을 수 있어요.",
        summaryEn: "Some speech bubbles may read small on phones.",
        issueCount: Math.max(mobileLegibility.warningCount, dialogueCounts.warnings),
        targetId: "publish-preflight-check-legibility",
      }
      : mobileLegibility.status === "unverified"
        ? {
          id: "dialogue",
          labelKo: "말풍선",
          labelEn: "Dialogue",
          tone: "yellow",
          statusKo: "직접 확인",
          statusEn: "Verify",
          summaryKo: "대사 상자가 연결되지 않아 미리보기에서 확인해 주세요.",
          summaryEn: "Connect dialogue boxes or verify readability in preview.",
          issueCount: dialogueCounts.warnings,
          targetId: "publish-preflight-check-legibility",
        }
        : dialogueCounts.warnings > 0
          ? {
            id: "dialogue",
            labelKo: "말풍선",
            labelEn: "Dialogue",
            tone: "yellow",
            statusKo: "확인 필요",
            statusEn: "Review",
            summaryKo: "말풍선 관련 경고 항목을 확인해 주세요.",
            summaryEn: "Review dialogue warnings before export.",
            issueCount: dialogueCounts.warnings,
            targetId: "publish-preflight-check-legibility",
          }
          : {
            id: "dialogue",
            labelKo: "말풍선",
            labelEn: "Dialogue",
            tone: "green",
            statusKo: "통과",
            statusEn: "Clear",
            summaryKo: `대사 ${mobileLegibility.checkedBubbleCount}곳의 모바일 가독성 기준을 충족해요.`,
            summaryEn: `${mobileLegibility.checkedBubbleCount} dialogue boxes meet mobile legibility.`,
            issueCount: 0,
            targetId: "publish-preflight-check-legibility",
          };

  const specMarker: StudioPreflightTrafficMarker = specCounts.errors > 0
    ? {
      id: "spec",
      labelKo: "규격",
      labelEn: "Spec",
      tone: "red",
      statusKo: `차단 ${specCounts.errors}건`,
      statusEn: `${specCounts.errors} blocked`,
      summaryKo: "제목·페이지·대상 규격 오류를 먼저 해결해 주세요.",
      summaryEn: "Resolve title, page, or export specification errors.",
      issueCount: specCounts.errors + specCounts.warnings,
      targetId: "publish-preflight-target-group",
    }
    : smartSlice.status === "adjusted"
      ? {
        id: "spec",
        labelKo: "규격",
        labelEn: "Spec",
        tone: "yellow",
        statusKo: `분할 조정 ${smartSlice.adjustedCount}곳`,
        statusEn: `${smartSlice.adjustedCount} adjusted`,
        summaryKo: "대사를 피하도록 컷 나누기 경계를 옮길 계획이에요.",
        summaryEn: "Slice boundaries will shift to avoid cutting dialogue.",
        issueCount: specCounts.warnings,
        targetId: "publish-preflight-check-smart-slice",
      }
      : specCounts.warnings > 0
        ? {
          id: "spec",
          labelKo: "규격",
          labelEn: "Spec",
          tone: "yellow",
          statusKo: `확인 ${specCounts.warnings}건`,
          statusEn: `${specCounts.warnings} warnings`,
          summaryKo: "등급·민감 표현 또는 권장 규격 경고가 남아 있어요.",
          summaryEn: "Review rating or specification warnings before publishing.",
          issueCount: specCounts.warnings,
          targetId: "publish-preflight-check-smart-slice",
        }
        : {
          id: "spec",
          labelKo: "규격",
          labelEn: "Spec",
          tone: "green",
          statusKo: "통과",
          statusEn: "Clear",
          summaryKo: `분할 ${smartSlice.sliceCount}조각 기준으로 출고 규격을 통과했어요.`,
          summaryEn: `Specification cleared with ${smartSlice.sliceCount} planned slices.`,
          issueCount: 0,
          targetId: "publish-preflight-check-smart-slice",
        };

  return [rightsMarker, dialogueMarker, specMarker];
}
