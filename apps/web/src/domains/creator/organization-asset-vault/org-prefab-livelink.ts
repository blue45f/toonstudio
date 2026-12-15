/**
 * 마스터 3D 프리팹 라이브 링크(`resolvePrefabLiveLinkPlan`) Fail-Closed 판정 모듈.
 *
 * - `episodeStatus`·`changeSeverity`·`policyOverride` 화이트리스트 외 값은 모두 `pin-current-version`으로 고정한다.
 * - `ref.pinnedVersion === prefabVersion.previousVersion`일 때만 업그레이드를 허용해 다운그레이드·버전 점프를 차단한다.
 * - `checksum`(64-hex SHA-256), `changeSeverity`, `previousVersion`, `latestVersion`을 `planHash`에 커밋한다.
 */

import {
  computeOrgLedgerSha256,
  isSafeNonNegativeInt,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidSha256Digest,
  normalizeNonEmptyText,
  PREFAB_CHANGE_SEVERITIES,
  PREFAB_EPISODE_STATUSES,
  PREFAB_POLICY_OVERRIDES,
  type OrgPrefabVersion,
  type PrefabEpisodeReference,
  type PrefabLiveLinkDecision,
  type PrefabLiveLinkPlan,
} from "./org-universe-vault-types";

export function resolvePrefabLiveLinkPlan(params: {
  readonly prefabVersion: OrgPrefabVersion;
  readonly references: readonly PrefabEpisodeReference[];
  readonly serverNowMs: number;
}): PrefabLiveLinkPlan {
  const { prefabVersion, references, serverNowMs } = params;
  if (!isSafePositiveTimestampMs(serverNowMs)) {
    throw new RangeError("프리팹 라이브 링크 판정에는 유효한 서버 권위 시각이 필요하다.");
  }
  if (!isValidSha256Digest(prefabVersion.checksum)) {
    throw new RangeError("프리팹 바이너리 체크섬(checksum)은 64자리 SHA-256이어야 한다.");
  }
  const prevVer = normalizeNonEmptyText(prefabVersion.previousVersion);
  const latestVer = normalizeNonEmptyText(prefabVersion.latestVersion);
  if (!prevVer || !latestVer) {
    throw new RangeError("프리팹 이전 버전과 최신 버전 문자열이 비어 있다.");
  }
  const severityKnown = PREFAB_CHANGE_SEVERITIES.has(prefabVersion.changeSeverity);

  const decisions: PrefabLiveLinkDecision[] = references.map((ref) => {
    if (!isSafePositiveInt(ref.episodeNumber) || !isSafeNonNegativeInt(ref.referencedCutCount)) {
      throw new RangeError(`회차(${ref.episodeId}) 번호 또는 컷 수가 유효한 안전 정수가 아니다.`);
    }
    const pin = (reasonKo: string): PrefabLiveLinkDecision => ({
      episodeId: ref.episodeId,
      titleId: ref.titleId,
      titleName: ref.titleName,
      episodeNumber: ref.episodeNumber,
      fromVersion: ref.pinnedVersion,
      toVersion: ref.pinnedVersion,
      action: "pin-current-version",
      reasonKo,
    });

    if (!PREFAB_EPISODE_STATUSES.has(ref.episodeStatus)) {
      return pin("알 수 없는 회차 상태(episodeStatus)이므로 Fail-Closed로 현재 버전에 고정한다.");
    }
    if (!severityKnown) {
      return pin("알 수 없는 프리팹 변경 강도(changeSeverity)이므로 현재 버전에 고정한다.");
    }
    if (ref.policyOverride !== undefined && !PREFAB_POLICY_OVERRIDES.has(ref.policyOverride)) {
      return pin("알 수 없는 정책 재정의(policyOverride) 값이므로 현재 버전에 고정한다.");
    }
    if (ref.pinnedVersion === latestVer) {
      return {
        episodeId: ref.episodeId,
        titleId: ref.titleId,
        titleName: ref.titleName,
        episodeNumber: ref.episodeNumber,
        fromVersion: ref.pinnedVersion,
        toVersion: latestVer,
        action: "pin-current-version",
        reasonKo: `이미 최신 버전(${latestVer})을 참조 중이다.`,
      };
    }
    if (ref.pinnedVersion !== prevVer) {
      return pin(
        `직전 버전(${prevVer})이 아닌 '${ref.pinnedVersion}' 참조이므로 다운그레이드·버전 점프를 방지하기 위해 고정한다.`,
      );
    }
    if (ref.episodeStatus === "published" || ref.episodeStatus === "locked-for-publish") {
      return pin("출고 완료 또는 출고 잠금 회차는 기존 화면 보존을 위해 현재 버전에 고정한다.");
    }
    if (ref.policyOverride === "force-pin") {
      return pin("담당자 고정 정책(force-pin)으로 현재 버전을 유지한다.");
    }
    if (
      prefabVersion.changeSeverity === "breaking-rig-topology" &&
      ref.policyOverride !== "force-upgrade"
    ) {
      return pin("리깅·토폴로지 구조 변경 버전이므로 담당자 수동 검토 전까지 현재 버전에 고정한다.");
    }
    return {
      episodeId: ref.episodeId,
      titleId: ref.titleId,
      titleName: ref.titleName,
      episodeNumber: ref.episodeNumber,
      fromVersion: ref.pinnedVersion,
      toVersion: latestVer,
      action: "upgrade-to-latest",
      reasonKo: `제작 중 회차(${ref.referencedCutCount}컷)에 ${latestVer} 라이브 링크 자동 반영.`,
    };
  });

  const upgradeCount = decisions.filter((item) => item.action === "upgrade-to-latest").length;
  const pinnedCount = decisions.length - upgradeCount;

  return {
    prefabId: prefabVersion.prefabId,
    prefabName: prefabVersion.name,
    fromVersion: prevVer,
    toVersion: latestVer,
    upgradeCount,
    pinnedCount,
    decisions,
    evaluatedAtMs: serverNowMs,
    planHash: computeOrgLedgerSha256("toonstudio.org.prefab-livelink.v2", {
      prefabId: prefabVersion.prefabId,
      previousVersion: prevVer,
      latestVersion: latestVer,
      changeSeverity: prefabVersion.changeSeverity,
      checksum: prefabVersion.checksum,
      decisions,
      evaluatedAtMs: serverNowMs,
    }),
  };
}
