/**
 * ToonMesh 순수 ES2017 동기 FIPS 180-4 SHA-256, 카나리 검증, 비잔틴 피어 평판 슬래싱 및
 * 비현금성 스튜디오 연산 크레딧 해시-체인 원장.
 *
 * - 외부 암호 API 없이 동작하는 순수 ES2017 SHA-256 (`sha256ToonMeshHex`)
 * - 카나리 정답 다이제스트 대조 + 이중 배정 스폿체크 합의 검증
 * - 부정 제출 시 보상 0, 평판 차감, 반복 부정 피어 격리(`reputation < 0.4` -> `banned: true`)
 * - 정직한 연산 완료 시 현금 환전 불가·비암호화폐 스튜디오 전용 크레딧 적립 및 선물 교환
 */

import {
  STUDIO_CREDIT_REDEMPTION_CATEGORIES,
  type PeerReputationRecord,
  type PeerTileBatchSubmission,
  type PeerTileResultItem,
  type RedeemStudioCreditRequest,
  type RedeemStudioCreditResult,
  type StudioCreditGiftCatalogItem,
  type StudioCreditLedgerEntry,
  type StudioCreditLedgerState,
  type StudioCreditRedemptionCategory,
  type ToonMeshTilePartitionResult,
  type VerifyAndSettleSubmissionResult,
} from "./toonmesh-types";

const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const SHA256_H0: readonly number[] = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

export const DEFAULT_PEER_INITIAL_REPUTATION = 0.85;
export const PEER_QUARANTINE_THRESHOLD = 0.4;
export const CREDITS_PER_VERIFIED_REAL_TILE = 2;
export const CREDITS_PER_VERIFIED_CANARY_TILE = 1;

export const STUDIO_CREDIT_GIFT_CATALOG: readonly StudioCreditGiftCatalogItem[] = [
  {
    itemId: "gift-store-3d-street-pack",
    category: "store-3d-asset",
    labelKo: "스토어 3D 배경 소품 팩",
    labelEn: "Store 3D Background Prop Pack",
    costCredits: 24,
  },
  {
    itemId: "gift-brush-ink-pro",
    category: "brush-pack",
    labelKo: "아틀리에 펜선·수채 브러시 팩",
    labelEn: "Atelier Ink & Wash Brush Pack",
    costCredits: 16,
  },
  {
    itemId: "gift-font-balloon-serif",
    category: "font-license",
    labelKo: "말풍선 전용 상업 폰트 라이선스",
    labelEn: "Commercial Balloon Font License",
    costCredits: 32,
  },
  {
    itemId: "gift-pro-days-7",
    category: "pro-days",
    labelKo: "스튜디오 Pro 이용권 7일",
    labelEn: "Studio Pro 7-Day Pass",
    costCredits: 40,
  },
  {
    itemId: "gift-burst-pass-1",
    category: "burst-pass",
    labelKo: "OnPod 마감 버스트 패스 1회",
    labelEn: "OnPod Deadline Burst Pass (1x)",
    costCredits: 20,
  },
];

function encodeUtf8Bytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i += 1;
      }
    }
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >>> 6), 0x80 | (code & 0x3f));
    } else if (code <= 0xffff) {
      bytes.push(
        0xe0 | (code >>> 12),
        0x80 | ((code >>> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (code >>> 18),
        0x80 | ((code >>> 12) & 0x3f),
        0x80 | ((code >>> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function toHexWord32(word: number): string {
  const hex = (word >>> 0).toString(16);
  return hex.length < 8 ? "0".repeat(8 - hex.length) + hex : hex;
}

/**
 * 순수 ES2017 동기 FIPS 180-4 SHA-256 16진수 해시 함수.
 */
export function sha256ToonMeshHex(input: string): string {
  const raw = encodeUtf8Bytes(input);
  const byteLen = raw.length;
  const totalLen = Math.ceil((byteLen + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(raw);
  padded[byteLen] = 0x80;

  const bitLenHi = Math.floor(byteLen / 0x20000000);
  const bitLenLo = (byteLen << 3) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, bitLenHi >>> 0, false);
  view.setUint32(totalLen - 4, bitLenLo, false);

  let h0 = SHA256_H0[0];
  let h1 = SHA256_H0[1];
  let h2 = SHA256_H0[2];
  let h3 = SHA256_H0[3];
  let h4 = SHA256_H0[4];
  let h5 = SHA256_H0[5];
  let h6 = SHA256_H0[6];
  let h7 = SHA256_H0[7];

  const w = new Uint32Array(64);
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let t = 0; t < 16; t += 1) {
      w[t] = view.getUint32(offset + t * 4, false);
    }
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr32(w[t - 15], 7) ^ rotr32(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr32(w[t - 2], 17) ^ rotr32(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let t = 0; t < 64; t += 1) {
      const sum1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + ch + SHA256_K[t] + w[t]) >>> 0;
      const sum0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return (
    toHexWord32(h0) +
    toHexWord32(h1) +
    toHexWord32(h2) +
    toHexWord32(h3) +
    toHexWord32(h4) +
    toHexWord32(h5) +
    toHexWord32(h6) +
    toHexWord32(h7)
  );
}

/**
 * 키 순서를 정규화한 결정론적 JSON 직렬화.
 */
export function canonicalizeToonMeshJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += 1) {
      parts.push(canonicalizeToonMeshJson(value[i]));
    }
    return `[${parts.join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const pairs: string[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const entryVal = record[key];
    if (entryVal !== undefined) {
      pairs.push(`${JSON.stringify(key)}:${canonicalizeToonMeshJson(entryVal)}`);
    }
  }
  return `{${pairs.join(",")}}`;
}

function roundReputation(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (value > 1) return 1;
  return Math.round(value * 1000) / 1000;
}

function hasOwn(obj: Readonly<Record<string, unknown>>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function computeLedgerReceiptSha256Hex(
  entryWithoutHash: Omit<StudioCreditLedgerEntry, "receiptSha256Hex">,
): string {
  return sha256ToonMeshHex(`toonmesh-credit-receipt/v1|${canonicalizeToonMeshJson(entryWithoutHash)}`);
}

/**
 * 비현금성 스튜디오 연산 크레딧 원장을 초기화한다.
 */
export function createStudioCreditLedgerState(
  initialBalances?: Readonly<Record<string, number>>,
): StudioCreditLedgerState {
  const balances: Record<string, number> = {};
  if (initialBalances) {
    const keys = Object.keys(initialBalances).sort();
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      const val = initialBalances[k];
      balances[k] = Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    }
  }
  return {
    schemaVersion: "toonmesh-credit-ledger/v1",
    isCashRedeemable: false,
    isCryptoToken: false,
    balancesByAccount: balances,
    peers: {},
    entries: [],
    headReceiptSha256Hex: sha256ToonMeshHex("toonmesh-credit-ledger/v1|genesis"),
    nextSeq: 1,
  };
}

function getOrCreatePeerRecord(
  state: StudioCreditLedgerState,
  peerId: string,
  nowMs: number,
): PeerReputationRecord {
  if (hasOwn(state.peers, peerId)) {
    return state.peers[peerId];
  }
  return {
    peerId,
    reputation: DEFAULT_PEER_INITIAL_REPUTATION,
    verifiedBatches: 0,
    failedBatches: 0,
    totalVerifiedTiles: 0,
    banned: false,
    lastUpdatedAtMs: nowMs,
  };
}

function appendLedgerEntry(
  state: StudioCreditLedgerState,
  input: Omit<
    StudioCreditLedgerEntry,
    "seq" | "isCashRedeemable" | "isCryptoToken" | "prevReceiptSha256Hex" | "receiptSha256Hex"
  >,
  nextPeers: Readonly<Record<string, PeerReputationRecord>>,
  nextBalances: Readonly<Record<string, number>>,
): { readonly state: StudioCreditLedgerState; readonly receipt: StudioCreditLedgerEntry } {
  const base: Omit<StudioCreditLedgerEntry, "receiptSha256Hex"> = {
    seq: state.nextSeq,
    entryId: input.entryId,
    kind: input.kind,
    accountId: input.accountId,
    deltaCredits: input.deltaCredits,
    balanceAfter: input.balanceAfter,
    isCashRedeemable: false,
    isCryptoToken: false,
    category: input.category,
    itemLabelKo: input.itemLabelKo,
    timestampMs: input.timestampMs,
    prevReceiptSha256Hex: state.headReceiptSha256Hex,
  };
  const receiptSha256Hex = computeLedgerReceiptSha256Hex(base);
  const receipt: StudioCreditLedgerEntry = {
    ...base,
    receiptSha256Hex,
  };
  return {
    receipt,
    state: {
      ...state,
      balancesByAccount: nextBalances,
      peers: nextPeers,
      entries: [...state.entries, receipt],
      headReceiptSha256Hex: receiptSha256Hex,
      nextSeq: state.nextSeq + 1,
    },
  };
}

function indexResultsByNonce(
  results: readonly PeerTileResultItem[],
): Readonly<Record<string, PeerTileResultItem>> {
  const map: Record<string, PeerTileResultItem> = {};
  for (let i = 0; i < results.length; i += 1) {
    const item = results[i];
    map[item.packetNonce] = item;
  }
  return map;
}

/**
 * P2P 타일 배치 제출물을 카나리 정답 다이제스트와 이중 배정 스폿체크 합의로 검증하고,
 * 정직한 완료에만 비현금성 스튜디오 크레딧을 정산하거나 부정 피어 평판을 삭감·격리한다.
 */
export function verifyP2pTileSubmissionAndSettleCredits(
  state: StudioCreditLedgerState,
  partition: ToonMeshTilePartitionResult,
  submission: PeerTileBatchSubmission,
): VerifyAndSettleSubmissionResult {
  const currentPeer = getOrCreatePeerRecord(state, submission.peerId, submission.submittedAtMs);
  const currentBalance = hasOwn(state.balancesByAccount, submission.peerId)
    ? state.balancesByAccount[submission.peerId]
    : 0;

  if (currentPeer.banned || currentPeer.reputation < PEER_QUARANTINE_THRESHOLD) {
    return {
      accepted: false,
      rejectionReason: "peer-banned",
      canaryCheckedCount: 0,
      canaryPassedCount: 0,
      spotCheckCheckedCount: 0,
      spotCheckPassedCount: 0,
      creditsAwarded: 0,
      isCashRedeemable: false,
      isCryptoToken: false,
      peerReputationAfter: { ...currentPeer, banned: true },
      receipt: null,
      state,
      summaryKo: `피어(${submission.peerId})가 격리 상태(평판 ${currentPeer.reputation.toFixed(2)})이므로 배치 제출을 즉시 차단했습니다.`,
    };
  }

  const submittedMap = indexResultsByNonce(submission.results);

  // 1. 카나리 정답 대조 (하나라도 누락 또는 불일치 시 즉시 부정 판정)
  let canaryCheckedCount = 0;
  let canaryPassedCount = 0;
  let canaryFailure: "canary-missing" | "canary-mismatch" | null = null;
  for (let i = 0; i < partition.canarySecrets.length; i += 1) {
    const secret = partition.canarySecrets[i];
    canaryCheckedCount += 1;
    if (!hasOwn(submittedMap, secret.packetNonce)) {
      canaryFailure = "canary-missing";
      break;
    }
    const candidate = submittedMap[secret.packetNonce];
    if (candidate.outputSha256Hex.toLowerCase() !== secret.expectedOutputSha256Hex.toLowerCase()) {
      canaryFailure = "canary-mismatch";
      break;
    }
    canaryPassedCount += 1;
  }

  if (canaryFailure !== null) {
    const slashedRep = roundReputation(currentPeer.reputation - 0.35);
    const updatedPeer: PeerReputationRecord = {
      ...currentPeer,
      reputation: slashedRep,
      failedBatches: currentPeer.failedBatches + 1,
      banned: slashedRep < PEER_QUARANTINE_THRESHOLD,
      lastUpdatedAtMs: submission.submittedAtMs,
    };
    const nextPeers = { ...state.peers, [submission.peerId]: updatedPeer };
    const appended = appendLedgerEntry(
      state,
      {
        entryId: `slash-${submission.submissionId}`,
        kind: "slash-byzantine",
        accountId: submission.peerId,
        deltaCredits: 0,
        balanceAfter: currentBalance,
        itemLabelKo:
          canaryFailure === "canary-missing"
            ? `카나리 타일 누락 감지 · 배치 ${submission.batchId} 거부`
            : `카나리 다이제스트 위변조 감지 · 배치 ${submission.batchId} 거부`,
        timestampMs: submission.submittedAtMs,
      },
      nextPeers,
      state.balancesByAccount,
    );
    return {
      accepted: false,
      rejectionReason: canaryFailure,
      canaryCheckedCount,
      canaryPassedCount,
      spotCheckCheckedCount: 0,
      spotCheckPassedCount: 0,
      creditsAwarded: 0,
      isCashRedeemable: false,
      isCryptoToken: false,
      peerReputationAfter: updatedPeer,
      receipt: appended.receipt,
      state: appended.state,
      summaryKo: updatedPeer.banned
        ? `카나리 검증 실패로 보상 0 처리 후 피어(${submission.peerId})를 영구 격리했습니다(평판 ${slashedRep.toFixed(2)}).`
        : `카나리 검증 실패로 배치를 거부하고 평판을 ${slashedRep.toFixed(2)}로 삭감했습니다(보상 0).`,
    };
  }

  // 2. 이중 배정 스폿체크 합의 대조
  let spotCheckCheckedCount = 0;
  let spotCheckPassedCount = 0;
  if (submission.peerConsensusResults && submission.peerConsensusResults.length > 0) {
    for (let i = 0; i < submission.peerConsensusResults.length; i += 1) {
      const peerVote = submission.peerConsensusResults[i];
      if (!hasOwn(submittedMap, peerVote.packetNonce)) {
        continue;
      }
      spotCheckCheckedCount += 1;
      const submitted = submittedMap[peerVote.packetNonce];
      if (submitted.outputSha256Hex.toLowerCase() !== peerVote.outputSha256Hex.toLowerCase()) {
        const slashedRep = roundReputation(currentPeer.reputation - 0.3);
        const updatedPeer: PeerReputationRecord = {
          ...currentPeer,
          reputation: slashedRep,
          failedBatches: currentPeer.failedBatches + 1,
          banned: slashedRep < PEER_QUARANTINE_THRESHOLD,
          lastUpdatedAtMs: submission.submittedAtMs,
        };
        const nextPeers = { ...state.peers, [submission.peerId]: updatedPeer };
        const appended = appendLedgerEntry(
          state,
          {
            entryId: `slash-consensus-${submission.submissionId}`,
            kind: "slash-byzantine",
            accountId: submission.peerId,
            deltaCredits: 0,
            balanceAfter: currentBalance,
            itemLabelKo: `이중 배정 스폿체크 불일치 · 배치 ${submission.batchId} 거부`,
            timestampMs: submission.submittedAtMs,
          },
          nextPeers,
          state.balancesByAccount,
        );
        return {
          accepted: false,
          rejectionReason: "spot-check-consensus-mismatch",
          canaryCheckedCount,
          canaryPassedCount,
          spotCheckCheckedCount,
          spotCheckPassedCount,
          creditsAwarded: 0,
          isCashRedeemable: false,
          isCryptoToken: false,
          peerReputationAfter: updatedPeer,
          receipt: appended.receipt,
          state: appended.state,
          summaryKo: `이중 배정 스폿체크 합의 불일치로 배치 보상을 0 처리하고 평판을 ${slashedRep.toFixed(2)}로 삭감했습니다.`,
        };
      }
      spotCheckPassedCount += 1;
    }
  }

  // 3. 전체 타일 완결성 검사
  for (let i = 0; i < partition.publicPackets.length; i += 1) {
    const packet = partition.publicPackets[i];
    if (!hasOwn(submittedMap, packet.packetNonce)) {
      const penalizedRep = roundReputation(currentPeer.reputation - 0.1);
      const updatedPeer: PeerReputationRecord = {
        ...currentPeer,
        reputation: penalizedRep,
        failedBatches: currentPeer.failedBatches + 1,
        banned: penalizedRep < PEER_QUARANTINE_THRESHOLD,
        lastUpdatedAtMs: submission.submittedAtMs,
      };
      const nextPeers = { ...state.peers, [submission.peerId]: updatedPeer };
      return {
        accepted: false,
        rejectionReason: "incomplete-batch",
        canaryCheckedCount,
        canaryPassedCount,
        spotCheckCheckedCount,
        spotCheckPassedCount,
        creditsAwarded: 0,
        isCashRedeemable: false,
        isCryptoToken: false,
        peerReputationAfter: updatedPeer,
        receipt: null,
        state: { ...state, peers: nextPeers },
        summaryKo: `배치 타일 결과가 누락되어 정산을 보류하고 평판을 ${penalizedRep.toFixed(2)}로 조정했습니다.`,
      };
    }
  }

  // 4. 정직한 연산 완료 -> 비현금성 스튜디오 크레딧 정산 및 해시-체인 영수증 기록
  const creditsAwarded =
    partition.realTileCount * CREDITS_PER_VERIFIED_REAL_TILE +
    partition.canaryTileCount * CREDITS_PER_VERIFIED_CANARY_TILE;
  const nextBalance = currentBalance + creditsAwarded;
  const rewardedRep = roundReputation(currentPeer.reputation + 0.03);
  const updatedPeer: PeerReputationRecord = {
    ...currentPeer,
    reputation: rewardedRep,
    verifiedBatches: currentPeer.verifiedBatches + 1,
    totalVerifiedTiles: currentPeer.totalVerifiedTiles + partition.publicPackets.length,
    banned: false,
    lastUpdatedAtMs: submission.submittedAtMs,
  };
  const nextPeers = { ...state.peers, [submission.peerId]: updatedPeer };
  const nextBalances = { ...state.balancesByAccount, [submission.peerId]: nextBalance };
  const appended = appendLedgerEntry(
    state,
    {
      entryId: `earn-${submission.submissionId}`,
      kind: "earn-p2p-compute",
      accountId: submission.peerId,
      deltaCredits: creditsAwarded,
      balanceAfter: nextBalance,
      itemLabelKo: `익명 타일 ${partition.realTileCount}장 + 카나리 ${partition.canaryTileCount}장 검증 완료`,
      timestampMs: submission.submittedAtMs,
    },
    nextPeers,
    nextBalances,
  );

  return {
    accepted: true,
    rejectionReason: "none",
    canaryCheckedCount,
    canaryPassedCount,
    spotCheckCheckedCount,
    spotCheckPassedCount,
    creditsAwarded,
    isCashRedeemable: false,
    isCryptoToken: false,
    peerReputationAfter: updatedPeer,
    receipt: appended.receipt,
    state: appended.state,
    summaryKo: `카나리 ${canaryPassedCount}/${canaryCheckedCount}건 통과 — 비현금성 스튜디오 크레딧 +${creditsAwarded} 적립(누적 ${nextBalance}).`,
  };
}

function isAllowedRedemptionCategory(value: string): value is StudioCreditRedemptionCategory {
  for (let i = 0; i < STUDIO_CREDIT_REDEMPTION_CATEGORIES.length; i += 1) {
    if (STUDIO_CREDIT_REDEMPTION_CATEGORIES[i] === value) {
      return true;
    }
  }
  return false;
}

/**
 * 적립된 비현금성 스튜디오 크레딧을 3D 에셋·브러시 팩·폰트·Pro 일수·버스트 패스로 교환한다.
 */
export function redeemStudioComputeCredits(
  ledger: StudioCreditLedgerState,
  item: RedeemStudioCreditRequest,
): RedeemStudioCreditResult {
  const currentBalance = hasOwn(ledger.balancesByAccount, item.accountId)
    ? ledger.balancesByAccount[item.accountId]
    : 0;

  if (!isAllowedRedemptionCategory(item.category)) {
    return {
      ok: false,
      reason: "unsupported-category",
      balanceAfter: currentBalance,
      isCashRedeemable: false,
      isCryptoToken: false,
      receipt: null,
      state: ledger,
      summaryKo: "스튜디오 전용 비현금성 항목으로만 크레딧을 교환할 수 있습니다.",
    };
  }

  if (!Number.isFinite(item.costCredits) || item.costCredits <= 0 || Math.floor(item.costCredits) !== item.costCredits) {
    return {
      ok: false,
      reason: "invalid-cost",
      balanceAfter: currentBalance,
      isCashRedeemable: false,
      isCryptoToken: false,
      receipt: null,
      state: ledger,
      summaryKo: "교환 크레딧 수량이 올바르지 않아 요청을 중단했습니다.",
    };
  }

  if (currentBalance < item.costCredits) {
    return {
      ok: false,
      reason: "insufficient-balance",
      balanceAfter: currentBalance,
      isCashRedeemable: false,
      isCryptoToken: false,
      receipt: null,
      state: ledger,
      summaryKo: `보유 크레딧(${currentBalance})이 필요 크레딧(${item.costCredits})보다 부족합니다.`,
    };
  }

  const nextBalance = currentBalance - item.costCredits;
  const nextBalances = { ...ledger.balancesByAccount, [item.accountId]: nextBalance };
  const appended = appendLedgerEntry(
    ledger,
    {
      entryId: `redeem-${item.itemId}-${ledger.nextSeq}`,
      kind: "redeem-studio-gift",
      accountId: item.accountId,
      deltaCredits: -item.costCredits,
      balanceAfter: nextBalance,
      category: item.category,
      itemLabelKo: item.itemLabelKo,
      timestampMs: item.timestampMs,
    },
    ledger.peers,
    nextBalances,
  );

  return {
    ok: true,
    reason: "redeemed",
    balanceAfter: nextBalance,
    isCashRedeemable: false,
    isCryptoToken: false,
    receipt: appended.receipt,
    state: appended.state,
    summaryKo: `${item.itemLabelKo} 교환 완료(-${item.costCredits} 크레딧 · 잔액 ${nextBalance}).`,
  };
}

/**
 * 스튜디오 크레딧 원장의 해시 체인 무결성을 제네시스부터 헤드까지 전수 검증한다.
 */
export function verifyCreditLedgerHashChain(ledger: StudioCreditLedgerState): {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly brokenAtSeq: number | null;
} {
  let expectedPrev = sha256ToonMeshHex("toonmesh-credit-ledger/v1|genesis");
  for (let i = 0; i < ledger.entries.length; i += 1) {
    const entry = ledger.entries[i];
    if (entry.prevReceiptSha256Hex !== expectedPrev) {
      return { valid: false, checkedCount: i + 1, brokenAtSeq: entry.seq };
    }
    const { receiptSha256Hex, ...rest } = entry;
    const recomputed = computeLedgerReceiptSha256Hex(rest);
    if (recomputed !== receiptSha256Hex) {
      return { valid: false, checkedCount: i + 1, brokenAtSeq: entry.seq };
    }
    expectedPrev = receiptSha256Hex;
  }
  if (expectedPrev !== ledger.headReceiptSha256Hex) {
    return { valid: false, checkedCount: ledger.entries.length, brokenAtSeq: ledger.nextSeq };
  }
  return { valid: true, checkedCount: ledger.entries.length, brokenAtSeq: null };
}
