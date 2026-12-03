/**
 * 2인 듀오 분리 역할 라이브 스테이지 핸드셰이크 · 비충돌 영역 잠금 검증 ·
 * 대본-3D 설정 어긋남 경보 · BigInt 기반 정수 KRW/크레딧 Rights BOM 분배 원장.
 */

import {
  computeOrgLedgerSha256,
  isSafeNonNegativeInt,
  isSafePositiveTimestampMs,
  normalizeNonEmptyText,
  type Sha256Digest,
} from "../org-universe-and-asset-vault/org-ledger-crypto";
import {
  compareCodeUnits,
  isForbiddenObjectKey,
} from "../studio-ip-dealroom-story-and-fandom/hmac-sha256-primitives";
import {
  allocateKrwLargestRemainder,
  TOTAL_SHARE_BPS,
  type KrwSplitAllocation,
  type RoyaltyStakeholderShare,
} from "../studio-ip-dealroom-story-and-fandom/krw-largest-remainder-math";
import {
  DUO_WRITE_SCOPES,
  type DuoWriteScope,
  type TimeOfDayKind,
  type WeatherKind,
} from "./org-ecosystem-types";

const DUO_SCOPE_SET = new Set<string>(DUO_WRITE_SCOPES);

export interface DuoPartnerAssignment {
  readonly partnerId: string;
  readonly displayNameKo: string;
  readonly roleKind: "script_director" | "main_artist" | "assistant_artist";
  readonly writeScopes: readonly DuoWriteScope[];
}

export interface DuoScopeActiveLock {
  readonly scope: DuoWriteScope;
  readonly holderPartnerId: string;
  readonly expiresAtMs: number;
}

export interface DuoCanonDriftAlert {
  readonly category: "time_of_day" | "weather" | "character_wardrobe";
  readonly targetId: string;
  readonly expectedValue: string;
  readonly actualValue: string;
  readonly messageKo: string;
}

export interface DuoStageHandshakeInput {
  readonly episodeId: string;
  readonly cutId: string;
  readonly actingPartnerId: string;
  readonly requestedWriteScope: DuoWriteScope;
  readonly partners: readonly [DuoPartnerAssignment, DuoPartnerAssignment];
  readonly activeLocks: readonly DuoScopeActiveLock[];
  readonly serverNowMs: number;
  readonly cameraPlacement: {
    readonly cameraRigId: string;
    readonly focalLengthMm: number;
    readonly pinLayerX: number;
    readonly pinLayerY: number;
  };
  readonly scriptStageCanon: {
    readonly timeOfDay: TimeOfDayKind;
    readonly weather: WeatherKind;
    readonly characterWardrobes: Readonly<Record<string, string>>;
  };
  readonly live3dStageState: {
    readonly lightingTimeOfDay: TimeOfDayKind;
    readonly weatherPreset: WeatherKind;
    readonly characterCostumes: Readonly<Record<string, string>>;
  };
}

export interface DuoStageHandshakeResult {
  readonly allowed: boolean;
  readonly reasonCode:
    | "ALLOW"
    | "INVALID_INPUT"
    | "OVERLAPPING_WRITE_SCOPES"
    | "UNKNOWN_PARTNER"
    | "WRITE_SCOPE_UNAUTHORIZED"
    | "WRITE_SCOPE_LOCKED_BY_PARTNER";
  readonly messageKo: string;
  readonly overlappingScopes: readonly DuoWriteScope[];
  readonly canonDriftAlerts: readonly DuoCanonDriftAlert[];
  readonly pinLayerSyncHash: Sha256Digest | null;
}

/** 2인 듀오 비충돌 쓰기 권한·활성 잠금·라이브 스테이지 핸드셰이크·설정 어긋남 경보를 판정한다. */
export function validateDuoSplitRoleHandshake(
  input: DuoStageHandshakeInput,
): DuoStageHandshakeResult {
  const episodeId = normalizeNonEmptyText(input.episodeId);
  const cutId = normalizeNonEmptyText(input.cutId);
  const actingPartnerId = normalizeNonEmptyText(input.actingPartnerId);
  const cameraRigId =
    input.cameraPlacement && typeof input.cameraPlacement === "object"
      ? normalizeNonEmptyText(input.cameraPlacement.cameraRigId)
      : null;

  if (
    !episodeId ||
    !cutId ||
    !actingPartnerId ||
    !cameraRigId ||
    !isSafePositiveTimestampMs(input.serverNowMs) ||
    !DUO_SCOPE_SET.has(input.requestedWriteScope) ||
    !Array.isArray(input.partners) ||
    input.partners.length !== 2 ||
    !Array.isArray(input.activeLocks) ||
    !Number.isFinite(input.cameraPlacement.focalLengthMm) ||
    input.cameraPlacement.focalLengthMm <= 0 ||
    !Number.isFinite(input.cameraPlacement.pinLayerX) ||
    !Number.isFinite(input.cameraPlacement.pinLayerY)
  ) {
    return {
      allowed: false,
      reasonCode: "INVALID_INPUT",
      messageKo: "듀오 핸드셰이크 입력값 또는 쓰기 권한 영역이 유효하지 않습니다.",
      overlappingScopes: [],
      canonDriftAlerts: [],
      pinLayerSyncHash: null,
    };
  }

  const [partnerA, partnerB] = input.partners;
  const partnerAId = normalizeNonEmptyText(partnerA?.partnerId);
  const partnerBId = normalizeNonEmptyText(partnerB?.partnerId);
  if (
    !partnerAId ||
    !partnerBId ||
    partnerAId === partnerBId ||
    !Array.isArray(partnerA.writeScopes) ||
    !Array.isArray(partnerB.writeScopes)
  ) {
    return {
      allowed: false,
      reasonCode: "INVALID_INPUT",
      messageKo: "2인 듀오 파트너 ID는 서로 다른 비어 있지 않은 값이어야 합니다.",
      overlappingScopes: [],
      canonDriftAlerts: [],
      pinLayerSyncHash: null,
    };
  }

  for (const scope of [...partnerA.writeScopes, ...partnerB.writeScopes]) {
    if (!DUO_SCOPE_SET.has(scope)) {
      return {
        allowed: false,
        reasonCode: "INVALID_INPUT",
        messageKo: `허용되지 않은 듀오 쓰기 권한(${String(scope)})이 포함되어 있습니다.`,
        overlappingScopes: [],
        canonDriftAlerts: [],
        pinLayerSyncHash: null,
      };
    }
  }

  const setA = new Set(partnerA.writeScopes);
  const overlappingScopes = partnerB.writeScopes.filter((scope) => setA.has(scope));
  if (overlappingScopes.length > 0) {
    return {
      allowed: false,
      reasonCode: "OVERLAPPING_WRITE_SCOPES",
      messageKo: `두 작업자의 쓰기 영역이 겹쳐 충돌 위험이 있습니다: ${overlappingScopes.join(", ")}`,
      overlappingScopes,
      canonDriftAlerts: [],
      pinLayerSyncHash: null,
    };
  }

  const actor =
    partnerAId === actingPartnerId
      ? { assignment: partnerA, id: partnerAId }
      : partnerBId === actingPartnerId
        ? { assignment: partnerB, id: partnerBId }
        : null;
  if (!actor) {
    return {
      allowed: false,
      reasonCode: "UNKNOWN_PARTNER",
      messageKo: "현재 2인 듀오 편성에 등록되지 않은 작업자입니다.",
      overlappingScopes: [],
      canonDriftAlerts: [],
      pinLayerSyncHash: null,
    };
  }

  if (!actor.assignment.writeScopes.includes(input.requestedWriteScope)) {
    return {
      allowed: false,
      reasonCode: "WRITE_SCOPE_UNAUTHORIZED",
      messageKo: `${actor.assignment.displayNameKo}에게 배정되지 않은 영역(${input.requestedWriteScope}) 쓰기를 차단했습니다.`,
      overlappingScopes: [],
      canonDriftAlerts: [],
      pinLayerSyncHash: null,
    };
  }

  for (const lock of input.activeLocks) {
    const holderId = normalizeNonEmptyText(lock?.holderPartnerId);
    if (
      !lock ||
      !holderId ||
      !DUO_SCOPE_SET.has(lock.scope) ||
      !Number.isFinite(lock.expiresAtMs) ||
      !isSafePositiveTimestampMs(lock.expiresAtMs)
    ) {
      return {
        allowed: false,
        reasonCode: "INVALID_INPUT",
        messageKo: "활성 영역 잠금 정보(보유자·영역·만료 시각)가 유효하지 않아 Fail-Closed로 차단했습니다.",
        overlappingScopes: [],
        canonDriftAlerts: [],
        pinLayerSyncHash: null,
      };
    }
  }

  const conflictingLock = input.activeLocks.find(
    (lock) =>
      lock.scope === input.requestedWriteScope &&
      lock.holderPartnerId.trim() !== actor.id &&
      lock.expiresAtMs > input.serverNowMs,
  );
  if (conflictingLock) {
    return {
      allowed: false,
      reasonCode: "WRITE_SCOPE_LOCKED_BY_PARTNER",
      messageKo: `상대 작업자(${conflictingLock.holderPartnerId.trim()})가 해당 영역을 잠금 중입니다.`,
      overlappingScopes: [],
      canonDriftAlerts: [],
      pinLayerSyncHash: null,
    };
  }

  const canonDriftAlerts: DuoCanonDriftAlert[] = [];
  if (input.scriptStageCanon.timeOfDay !== input.live3dStageState.lightingTimeOfDay) {
    canonDriftAlerts.push({
      category: "time_of_day",
      targetId: cutId,
      expectedValue: input.scriptStageCanon.timeOfDay,
      actualValue: input.live3dStageState.lightingTimeOfDay,
      messageKo: `대본 시간대(${input.scriptStageCanon.timeOfDay})와 3D 조명(${input.live3dStageState.lightingTimeOfDay})이 어긋납니다.`,
    });
  }
  if (input.scriptStageCanon.weather !== input.live3dStageState.weatherPreset) {
    canonDriftAlerts.push({
      category: "weather",
      targetId: cutId,
      expectedValue: input.scriptStageCanon.weather,
      actualValue: input.live3dStageState.weatherPreset,
      messageKo: `대본 날씨(${input.scriptStageCanon.weather})와 3D 스테이지 날씨(${input.live3dStageState.weatherPreset})가 다릅니다.`,
    });
  }
  const wardrobes = input.scriptStageCanon.characterWardrobes;
  const costumes = input.live3dStageState.characterCostumes;
  for (const characterId of Object.keys(wardrobes).sort(compareCodeUnits)) {
    if (isForbiddenObjectKey(characterId)) continue;
    const expectedCostume = Object.prototype.hasOwnProperty.call(wardrobes, characterId)
      ? wardrobes[characterId]
      : undefined;
    if (typeof expectedCostume !== "string") continue;
    const actualCostume =
      costumes &&
      typeof costumes === "object" &&
      Object.prototype.hasOwnProperty.call(costumes, characterId) &&
      typeof costumes[characterId] === "string"
        ? costumes[characterId]
        : "미배치";
    if (expectedCostume !== actualCostume) {
      canonDriftAlerts.push({
        category: "character_wardrobe",
        targetId: characterId,
        expectedValue: expectedCostume,
        actualValue: actualCostume,
        messageKo: `캐릭터(${characterId}) 대본 의상(${expectedCostume})과 3D 착장(${actualCostume})이 일치하지 않습니다.`,
      });
    }
  }

  const pinLayerSyncHash = computeOrgLedgerSha256("toonstudio.duo.handshake.sync.v1", {
    episodeId,
    cutId,
    actingPartnerId: actor.id,
    requestedWriteScope: input.requestedWriteScope,
    cameraPlacement: { ...input.cameraPlacement, cameraRigId },
    serverNowMs: input.serverNowMs,
  });

  return {
    allowed: true,
    reasonCode: "ALLOW",
    messageKo: `${actor.assignment.displayNameKo}의 ${input.requestedWriteScope} 핀 레이어 동기화를 승인했습니다.`,
    overlappingScopes: [],
    canonDriftAlerts,
    pinLayerSyncHash,
  };
}

export interface DuoCreditAllocationLine {
  readonly stakeholderId: string;
  readonly shareBps: number;
  readonly allocatedCredits: number;
}

export interface DuoRevenueAndCreditLedgerResult {
  readonly ok: boolean;
  readonly messageKo: string;
  readonly grossRevenueKrw: number;
  readonly sharedCreditPool: number;
  readonly krwAllocations: readonly KrwSplitAllocation[];
  readonly creditAllocations: readonly DuoCreditAllocationLine[];
  readonly rightsBomIds: readonly string[];
  readonly ledgerDigest: Sha256Digest | null;
}

/** 2인 듀오 정수 KRW 수익 분배(BigInt 최대 잉여법) + 크레딧 지갑 Rights BOM 분배 원장을 생성한다. */
export function settleDuoRevenueAndCreditLedger(input: {
  readonly titleId: string;
  readonly episodeId: string;
  readonly grossRevenueKrw: number;
  readonly sharedCreditPool: number;
  readonly stakeholders: readonly RoyaltyStakeholderShare[];
  readonly rightsBomIds: readonly string[];
  readonly settledAtMs: number;
}): DuoRevenueAndCreditLedgerResult {
  const titleId = normalizeNonEmptyText(input.titleId);
  const episodeId = normalizeNonEmptyText(input.episodeId);
  if (
    !titleId ||
    !episodeId ||
    !isSafeNonNegativeInt(input.sharedCreditPool) ||
    !isSafePositiveTimestampMs(input.settledAtMs) ||
    !Array.isArray(input.rightsBomIds)
  ) {
    return {
      ok: false,
      messageKo: "작품 ID·회차 ID·공유 크레딧 풀·정산 시각이 유효해야 합니다.",
      grossRevenueKrw: 0,
      sharedCreditPool: 0,
      krwAllocations: [],
      creditAllocations: [],
      rightsBomIds: [],
      ledgerDigest: null,
    };
  }

  const krwResult = allocateKrwLargestRemainder(input.grossRevenueKrw, input.stakeholders);
  if (!krwResult.ok) {
    return {
      ok: false,
      messageKo: krwResult.messageKo,
      grossRevenueKrw: 0,
      sharedCreditPool: 0,
      krwAllocations: [],
      creditAllocations: [],
      rightsBomIds: [],
      ledgerDigest: null,
    };
  }

  const creditTotalBig = BigInt(input.sharedCreditPool);
  const bpsTotalBig = BigInt(TOTAL_SHARE_BPS);
  const prelim = krwResult.allocations.map((row, index) => {
    const product = creditTotalBig * BigInt(row.shareBps);
    return {
      index,
      stakeholderId: row.stakeholderId,
      shareBps: row.shareBps,
      floorCredits: Number(product / bpsTotalBig),
      remainder: product % bpsTotalBig,
    };
  });
  const leftover =
    input.sharedCreditPool - prelim.reduce((acc, row) => acc + row.floorCredits, 0);
  const ranked = [...prelim].sort((left, right) => {
    if (left.remainder !== right.remainder) return right.remainder > left.remainder ? 1 : -1;
    if (left.shareBps !== right.shareBps) return right.shareBps - left.shareBps;
    return compareCodeUnits(left.stakeholderId, right.stakeholderId);
  });
  const bonusIndices = new Set<number>(ranked.slice(0, leftover).map((row) => row.index));
  const creditAllocations: DuoCreditAllocationLine[] = prelim.map((row) => ({
    stakeholderId: row.stakeholderId,
    shareBps: row.shareBps,
    allocatedCredits: row.floorCredits + (bonusIndices.has(row.index) ? 1 : 0),
  }));

  const normalizedBomIds = [
    ...new Set(input.rightsBomIds.map((id) => id.trim()).filter(Boolean)),
  ].sort(compareCodeUnits);
  const ledgerDigest = computeOrgLedgerSha256("toonstudio.duo.revenue.credit.ledger.v1", {
    titleId,
    episodeId,
    grossRevenueKrw: krwResult.grossAmountKrw,
    sharedCreditPool: input.sharedCreditPool,
    krwAllocations: krwResult.allocations,
    creditAllocations,
    rightsBomIds: normalizedBomIds,
    settledAtMs: input.settledAtMs,
  });

  return {
    ok: true,
    messageKo: `정수 KRW(${krwResult.grossAmountKrw}원) 및 크레딧(${input.sharedCreditPool}cr) 10,000 bps 정산을 마쳤습니다.`,
    grossRevenueKrw: krwResult.grossAmountKrw,
    sharedCreditPool: input.sharedCreditPool,
    krwAllocations: krwResult.allocations,
    creditAllocations,
    rightsBomIds: normalizedBomIds,
    ledgerDigest,
  };
}
