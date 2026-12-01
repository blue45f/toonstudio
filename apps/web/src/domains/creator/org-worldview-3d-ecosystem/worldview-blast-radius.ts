/**
 * 공유 3D 에셋 또는 상위 세계관 정본 규칙 변경 시 다작품 파급 범위(Blast-Radius) 분석 엔진.
 */

import {
  computeOrgLedgerSha256,
  isSafeNonNegativeInt,
  normalizeNonEmptyText,
  type Sha256Digest,
} from "../org-universe-and-asset-vault/org-ledger-crypto";
import { compareCodeUnits } from "../studio-ip-dealroom-story-and-fandom/hmac-sha256-primitives";
import type { BaseWorldview, TitleDeltaOverride } from "./org-ecosystem-types";

export type SharedChangeKind =
  | "asset_geometry_breaking"
  | "asset_material_skin_update"
  | "asset_license_revoked"
  | "canon_rule_changed";

export type BlastRadiusSeverity = "low" | "medium" | "high" | "critical";

export interface BlastRadiusTitleImpact {
  readonly titleId: string;
  readonly titleNameKo: string;
  readonly status: "direct_impact" | "shielded_by_pin" | "shielded_by_delta_override";
  readonly severity: BlastRadiusSeverity;
  readonly impactedEpisodeCount: number;
  readonly impactedCutCount: number;
  readonly recommendedActionKo: string;
}

export interface BlastRadiusImpactReport {
  readonly worldviewId: string;
  readonly changeKind: SharedChangeKind;
  readonly targetId: string;
  readonly overallSeverity: BlastRadiusSeverity;
  readonly totalImpactedTitles: number;
  readonly totalShieldedTitles: number;
  readonly totalImpactedEpisodes: number;
  readonly totalImpactedCuts: number;
  readonly titleImpacts: readonly BlastRadiusTitleImpact[];
  readonly reportHash: Sha256Digest;
}

const SEVERITY_RANK: Readonly<Record<BlastRadiusSeverity, number>> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

/** 공유 3D 에셋 또는 세계관 정본 규칙 변경 시 다작품 파급 범위(Blast-Radius)를 계산한다. */
export function computeSharedAssetBlastRadius(params: {
  readonly baseWorldview: BaseWorldview;
  readonly titleDeltas: readonly TitleDeltaOverride[];
  readonly changeKind: SharedChangeKind;
  readonly targetId: string;
  readonly targetVariantId?: string;
}): BlastRadiusImpactReport {
  const { baseWorldview, titleDeltas, changeKind, targetId, targetVariantId } = params;
  if (!normalizeNonEmptyText(targetId)) {
    throw new RangeError("파급 범위 분석 대상 ID(targetId)가 비어 있습니다.");
  }

  const children = titleDeltas
    .filter(
      (delta) =>
        delta.orgId === baseWorldview.orgId &&
        delta.parentWorldviewId === baseWorldview.worldviewId,
    )
    .sort((left, right) => compareCodeUnits(left.titleId, right.titleId));

  const titleImpacts: BlastRadiusTitleImpact[] = [];
  for (const child of children) {
    if (
      !isSafeNonNegativeInt(child.activeEpisodeCount) ||
      !isSafeNonNegativeInt(child.totalCutCount)
    ) {
      throw new RangeError(`타이틀(${child.titleId})의 회차·컷 수가 유효한 정수가 아닙니다.`);
    }

    if (changeKind === "asset_license_revoked") {
      if (!baseWorldview.sharedAssetIds.includes(targetId)) continue;
      titleImpacts.push({
        titleId: child.titleId,
        titleNameKo: child.titleNameKo,
        status: "direct_impact",
        severity: "critical",
        impactedEpisodeCount: child.activeEpisodeCount,
        impactedCutCount: child.totalCutCount,
        recommendedActionKo: "라이선스 철회 에셋을 즉시 대체 에셋으로 교체하고 출고를 보류하세요.",
      });
      continue;
    }

    if (changeKind === "asset_geometry_breaking") {
      if (!baseWorldview.sharedAssetIds.includes(targetId)) continue;
      const pinned = Boolean(child.pinnedAssetVersions[targetId]);
      titleImpacts.push({
        titleId: child.titleId,
        titleNameKo: child.titleNameKo,
        status: pinned ? "shielded_by_pin" : "direct_impact",
        severity: pinned ? "low" : child.totalCutCount >= 50 ? "critical" : "high",
        impactedEpisodeCount: pinned ? 0 : child.activeEpisodeCount,
        impactedCutCount: pinned ? 0 : child.totalCutCount,
        recommendedActionKo: pinned
          ? `고정 버전(${child.pinnedAssetVersions[targetId]})으로 보호 중입니다.`
          : "지오메트리 토폴로지 변경분을 3D 카메라 구도와 함께 검수하세요.",
      });
      continue;
    }

    if (changeKind === "asset_material_skin_update") {
      if (!baseWorldview.sharedAssetIds.includes(targetId)) continue;
      const boundVariant = child.assetVariantBindings[targetId];
      const impacted = targetVariantId ? boundVariant === targetVariantId : !boundVariant;
      titleImpacts.push({
        titleId: child.titleId,
        titleNameKo: child.titleNameKo,
        status: impacted ? "direct_impact" : "shielded_by_delta_override",
        severity: impacted ? "medium" : "low",
        impactedEpisodeCount: impacted ? child.activeEpisodeCount : 0,
        impactedCutCount: impacted ? child.totalCutCount : 0,
        recommendedActionKo: impacted
          ? "De-lit 스킨 머티리얼 갱신 후 NPR 렌더 톤을 확인하세요."
          : "별도 변형 스킨 오버라이드로 보호 중입니다.",
      });
      continue;
    }

    const rule = baseWorldview.canonRules.find((item) => item.ruleId === targetId);
    const hasOverride = Object.prototype.hasOwnProperty.call(child.canonRuleOverrides, targetId);
    const shielded = Boolean(rule && !rule.immutable && hasOverride);
    titleImpacts.push({
      titleId: child.titleId,
      titleNameKo: child.titleNameKo,
      status: shielded ? "shielded_by_delta_override" : "direct_impact",
      severity: shielded ? "low" : rule?.immutable ? "critical" : "high",
      impactedEpisodeCount: shielded ? 0 : child.activeEpisodeCount,
      impactedCutCount: shielded ? 0 : child.totalCutCount,
      recommendedActionKo: shielded
        ? "작품별 델타 규칙 오버라이드가 적용되어 직접 영향이 없습니다."
        : "세계관 정본 규칙 변경 사항을 대본·연출 체크리스트에 반영하세요.",
    });
  }

  let overallSeverity: BlastRadiusSeverity = "low";
  let totalImpactedTitles = 0;
  let totalShieldedTitles = 0;
  let totalImpactedEpisodes = 0;
  let totalImpactedCuts = 0;

  for (const impact of titleImpacts) {
    if (SEVERITY_RANK[impact.severity] > SEVERITY_RANK[overallSeverity]) {
      overallSeverity = impact.severity;
    }
    if (impact.status === "direct_impact") {
      totalImpactedTitles += 1;
      totalImpactedEpisodes += impact.impactedEpisodeCount;
      totalImpactedCuts += impact.impactedCutCount;
    } else {
      totalShieldedTitles += 1;
    }
  }

  const reportHash = computeOrgLedgerSha256("toonstudio.worldview.blast.radius.v1", {
    worldviewId: baseWorldview.worldviewId,
    changeKind,
    targetId,
    targetVariantId: targetVariantId ?? null,
    overallSeverity,
    totalImpactedTitles,
    totalShieldedTitles,
    totalImpactedEpisodes,
    totalImpactedCuts,
    titleImpacts,
  });

  return {
    worldviewId: baseWorldview.worldviewId,
    changeKind,
    targetId,
    overallSeverity,
    totalImpactedTitles,
    totalShieldedTitles,
    totalImpactedEpisodes,
    totalImpactedCuts,
    titleImpacts,
    reportHash,
  };
}
