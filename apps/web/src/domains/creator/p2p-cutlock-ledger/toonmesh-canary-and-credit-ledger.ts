/**
 * ToonMesh 순수 ES2017 동기 FIPS 180-4 SHA-256, 카나리·독립 스폿체크 검증,
 * 비잔틴 피어 슬래싱·재전송 차단 및 카탈로그 정본 기반 비현금성 스튜디오 크레딧 원장.
 */

import type {
  PeerReputationRecord,
  PeerSpotCheckConsensusItem,
  PeerTileBatchSubmission,
  PeerTileResultItem,
  RedeemStudioCreditRequest,
  RedeemStudioCreditResult,
  StudioCreditGiftCatalogItem,
  StudioCreditLedgerEntry,
  StudioCreditLedgerState,
  ToonMeshTilePartitionResult,
  VerifyAndSettleSubmissionResult,
  VerifyTileSubmissionOptions,
} from "./toonmesh-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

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
  { itemId: "gift-store-3d-street-pack", category: "store-3d-asset", labelKo: "스토어 3D 배경 소품 팩", labelEn: "Store 3D Background Prop Pack", costCredits: 24 },
  { itemId: "gift-brush-ink-pro", category: "brush-pack", labelKo: "아틀리에 펜선·수채 브러시 팩", labelEn: "Atelier Ink & Wash Brush Pack", costCredits: 16 },
  { itemId: "gift-font-balloon-serif", category: "font-license", labelKo: "말풍선 전용 상업 폰트 라이선스", labelEn: "Commercial Balloon Font License", costCredits: 32 },
  { itemId: "gift-pro-days-7", category: "pro-days", labelKo: "스튜디오 Pro 이용권 7일", labelEn: "Studio Pro 7-Day Pass", costCredits: 40 },
  { itemId: "gift-burst-pass-1", category: "burst-pass", labelKo: "OnPod 마감 버스트 패스 1회", labelEn: "OnPod Deadline Burst Pass (1x)", costCredits: 20 },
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
    if (code <= 0x7f) bytes.push(code);
    else if (code <= 0x7ff) bytes.push(0xc0 | (code >>> 6), 0x80 | (code & 0x3f));
    else if (code <= 0xffff) bytes.push(0xe0 | (code >>> 12), 0x80 | ((code >>> 6) & 0x3f), 0x80 | (code & 0x3f));
    else bytes.push(0xf0 | (code >>> 18), 0x80 | ((code >>> 12) & 0x3f), 0x80 | ((code >>> 6) & 0x3f), 0x80 | (code & 0x3f));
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

/** 순수 ES2017 동기 FIPS 180-4 SHA-256 16진수 해시 함수. */
export function sha256ToonMeshHex(input: string): string {
  const raw = encodeUtf8Bytes(input);
  const byteLen = raw.length;
  const totalLen = Math.ceil((byteLen + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(raw);
  padded[byteLen] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(byteLen / 0x20000000) >>> 0, false);
  view.setUint32(totalLen - 4, (byteLen << 3) >>> 0, false);

  let h0 = SHA256_H0[0], h1 = SHA256_H0[1], h2 = SHA256_H0[2], h3 = SHA256_H0[3];
  let h4 = SHA256_H0[4], h5 = SHA256_H0[5], h6 = SHA256_H0[6], h7 = SHA256_H0[7];
  const w = new Uint32Array(64);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let t = 0; t < 16; t += 1) w[t] = view.getUint32(offset + t * 4, false);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr32(w[t - 15], 7) ^ rotr32(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr32(w[t - 2], 17) ^ rotr32(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t += 1) {
      const sum1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + ch + SHA256_K[t] + w[t]) >>> 0;
      const sum0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return toHexWord32(h0) + toHexWord32(h1) + toHexWord32(h2) + toHexWord32(h3) + toHexWord32(h4) + toHexWord32(h5) + toHexWord32(h6) + toHexWord32(h7);
}

/** 키 순서를 정규화한 결정론적 JSON 직렬화. */
export function canonicalizeToonMeshJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += 1) parts.push(canonicalizeToonMeshJson(value[i]));
    return `[${parts.join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const pairs: string[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (record[key] !== undefined) pairs.push(`${JSON.stringify(key)}:${canonicalizeToonMeshJson(record[key])}`);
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

function computeLedgerReceiptSha256Hex(entryWithoutHash: Omit<StudioCreditLedgerEntry, "receiptSha256Hex">): string {
  return sha256ToonMeshHex(`toonmesh-credit-receipt/v1|${canonicalizeToonMeshJson(entryWithoutHash)}`);
}

/** 비현금성 스튜디오 연산 크레딧 원장을 초기화한다. */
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
    settledBatchPeerKeys: {},
    settledSubmissionIds: {},
    entries: [],
    headReceiptSha256Hex: sha256ToonMeshHex("toonmesh-credit-ledger/v1|genesis"),
    nextSeq: 1,
  };
}

function getOrCreatePeerRecord(state: StudioCreditLedgerState, peerId: string, nowMs: number): PeerReputationRecord {
  if (hasOwn(state.peers, peerId)) return state.peers[peerId];
  return { peerId, reputation: DEFAULT_PEER_INITIAL_REPUTATION, verifiedBatches: 0, failedBatches: 0, totalVerifiedTiles: 0, banned: false, lastUpdatedAtMs: nowMs };
}

function appendLedgerEntry(
  state: StudioCreditLedgerState,
  input: Omit<StudioCreditLedgerEntry, "seq" | "isCashRedeemable" | "isCryptoToken" | "prevReceiptSha256Hex" | "receiptSha256Hex">,
  overrides: {
    readonly peers: Readonly<Record<string, PeerReputationRecord>>;
    readonly balancesByAccount: Readonly<Record<string, number>>;
    readonly settledBatchPeerKeys?: Readonly<Record<string, true>>;
    readonly settledSubmissionIds?: Readonly<Record<string, true>>;
  },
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
  const receipt: StudioCreditLedgerEntry = { ...base, receiptSha256Hex };
  return {
    receipt,
    state: {
      ...state,
      balancesByAccount: overrides.balancesByAccount,
      peers: overrides.peers,
      settledBatchPeerKeys: overrides.settledBatchPeerKeys ?? state.settledBatchPeerKeys,
      settledSubmissionIds: overrides.settledSubmissionIds ?? state.settledSubmissionIds,
      entries: [...state.entries, receipt],
      headReceiptSha256Hex: receiptSha256Hex,
      nextSeq: state.nextSeq + 1,
    },
  };
}

function indexResultsByNonce(results: readonly PeerTileResultItem[]): Readonly<Record<string, PeerTileResultItem>> {
  const map: Record<string, PeerTileResultItem> = {};
  for (let i = 0; i < results.length; i += 1) map[results[i].packetNonce] = results[i];
  return map;
}

function indexIndependentConsensusVotes(
  votes: readonly PeerSpotCheckConsensusItem[] | undefined,
  submittingPeerId: string,
): Readonly<Record<string, readonly PeerSpotCheckConsensusItem[]>> {
  const map: Record<string, PeerSpotCheckConsensusItem[]> = {};
  if (!votes) return map;
  for (let i = 0; i < votes.length; i += 1) {
    const v = votes[i];
    if (!v.peerId || v.peerId === submittingPeerId) continue;
    if (!hasOwn(map, v.packetNonce)) map[v.packetNonce] = [];
    map[v.packetNonce].push(v);
  }
  return map;
}

function makeNoSlashRejection(
  state: StudioCreditLedgerState,
  peer: PeerReputationRecord,
  rejectionReason: VerifyAndSettleSubmissionResult["rejectionReason"],
  summaryKo: string,
): VerifyAndSettleSubmissionResult {
  return {
    accepted: false,
    rejectionReason,
    spotCheckVerifiedCount: 0,
    creditsAwarded: 0,
    isCashRedeemable: false,
    isCryptoToken: false,
    peerReputationAfter: peer,
    receipt: null,
    state,
    summaryKo,
  };
}

function slashAndRejectBatch(
  state: StudioCreditLedgerState,
  currentPeer: PeerReputationRecord,
  currentBalance: number,
  submission: PeerTileBatchSubmission,
): VerifyAndSettleSubmissionResult {
  const slashedRep = roundReputation(currentPeer.reputation - 0.35);
  const updatedPeer: PeerReputationRecord = {
    ...currentPeer,
    reputation: slashedRep,
    failedBatches: currentPeer.failedBatches + 1,
    banned: slashedRep < PEER_QUARANTINE_THRESHOLD,
    lastUpdatedAtMs: submission.submittedAtMs,
  };
  const nextPeers = { ...state.peers, [submission.peerId]: updatedPeer };
  const nextSubIds = { ...state.settledSubmissionIds, [submission.submissionId]: true as const };
  const appended = appendLedgerEntry(
    state,
    {
      entryId: `slash-${submission.submissionId}`,
      kind: "slash-byzantine",
      accountId: submission.peerId,
      deltaCredits: 0,
      balanceAfter: currentBalance,
      // 카나리 식별 오라클 방지: 어떤 타일(카나리/일반/스폿체크)이 적발했는지 노출하지 않는다.
      itemLabelKo: `배치 ${submission.batchId} 무결성 검증 실패 · 보상 0 처리`,
      timestampMs: submission.submittedAtMs,
    },
    { peers: nextPeers, balancesByAccount: state.balancesByAccount, settledSubmissionIds: nextSubIds },
  );
  return {
    accepted: false,
    rejectionReason: "batch-verification-failed",
    spotCheckVerifiedCount: 0,
    creditsAwarded: 0,
    isCashRedeemable: false,
    isCryptoToken: false,
    peerReputationAfter: updatedPeer,
    receipt: appended.receipt,
    state: appended.state,
    summaryKo: updatedPeer.banned
      ? `배치 무결성 검증 실패로 보상 0 처리 후 피어(${submission.peerId})를 영구 격리했습니다(평판 ${slashedRep.toFixed(2)}).`
      : resolveJosa(`배치 무결성 검증 실패로 보상을 0 처리하고 평판을 ${slashedRep.toFixed(2)}(으)로 삭감했습니다.`),
  };
}

/**
 * P2P 타일 배치 제출물을 검증자 전용 카나리 정답·독립 피어 스폿체크 합의로 검증하고,
 * 중복 제출·미배정 피어·부정 제출을 차단한 뒤 정직한 완료에만 비현금성 크레딧을 정산한다.
 */
export function verifyP2pTileSubmissionAndSettleCredits(
  state: StudioCreditLedgerState,
  partition: ToonMeshTilePartitionResult,
  submission: PeerTileBatchSubmission,
  options?: VerifyTileSubmissionOptions,
): VerifyAndSettleSubmissionResult {
  const currentPeer = getOrCreatePeerRecord(state, submission.peerId, submission.submittedAtMs);
  const currentBalance = hasOwn(state.balancesByAccount, submission.peerId) ? state.balancesByAccount[submission.peerId] : 0;

  // 1. 배치 유효성 및 batchId 일치 검증
  if (
    partition.effectiveTier !== "tier2-community-p2p-split-tile" ||
    partition.publicPackets.length === 0 ||
    partition.privateCanaryAnswers.length === 0 ||
    submission.batchId !== partition.batchId
  ) {
    return makeNoSlashRejection(state, currentPeer, "batch-mismatch", "제출 batchId가 분할 배치와 일치하지 않거나 P2P 대상 배치가 아닙니다.");
  }

  // 2. 배정 피어 결속 검증
  const expectedPeerId = options?.assignedPeerId ?? partition.assignedPeerId;
  if (expectedPeerId !== undefined && submission.peerId !== expectedPeerId) {
    return makeNoSlashRejection(state, currentPeer, "unassigned-peer", `배정 피어(${expectedPeerId})와 제출 피어(${submission.peerId})가 일치하지 않아 차단했습니다.`);
  }

  // 3. 동일 배치·제출 ID 재전송 차단 (무한 크레딧 발행 방지)
  const batchPeerKey = `${submission.batchId}|${submission.peerId}`;
  if (hasOwn(state.settledBatchPeerKeys, batchPeerKey) || hasOwn(state.settledSubmissionIds, submission.submissionId)) {
    return makeNoSlashRejection(state, currentPeer, "duplicate-submission", "이미 정산 또는 처리된 배치·제출 ID의 재전송을 차단했습니다.");
  }

  // 4. 격리 피어 즉시 차단
  if (currentPeer.banned || currentPeer.reputation < PEER_QUARANTINE_THRESHOLD) {
    return makeNoSlashRejection(
      state,
      { ...currentPeer, banned: true },
      "peer-banned",
      `피어(${submission.peerId})가 격리 상태(평판 ${currentPeer.reputation.toFixed(2)})이므로 배치 제출을 즉시 차단했습니다.`,
    );
  }

  const submittedMap = indexResultsByNonce(submission.results);

  // 5. 전체 패킷 완결성 + 검증자 전용 카나리 정답 대조 (동일 코드·동일 메시지로 오라클 차단)
  let batchFailed = false;
  for (let i = 0; i < partition.publicPackets.length; i += 1) {
    if (!hasOwn(submittedMap, partition.publicPackets[i].packetNonce)) {
      batchFailed = true;
      break;
    }
  }
  if (!batchFailed) {
    for (let i = 0; i < partition.privateCanaryAnswers.length; i += 1) {
      const secret = partition.privateCanaryAnswers[i];
      const candidate = submittedMap[secret.packetNonce];
      if (!candidate || candidate.outputSha256Hex.toLowerCase() !== secret.expectedOutputSha256Hex.toLowerCase()) {
        batchFailed = true;
        break;
      }
    }
  }
  if (batchFailed) {
    return slashAndRejectBatch(state, currentPeer, currentBalance, submission);
  }

  // 6. 독립 검증 피어의 신뢰 스폿체크 합의 전수 강제
  const independentVotes = indexIndependentConsensusVotes(options?.trustedPeerConsensusResults, submission.peerId);
  let spotCheckVerifiedCount = 0;
  for (let i = 0; i < partition.spotCheckPacketNonces.length; i += 1) {
    const nonce = partition.spotCheckPacketNonces[i];
    const votes = hasOwn(independentVotes, nonce) ? independentVotes[nonce] : [];
    if (votes.length === 0) {
      return makeNoSlashRejection(
        state,
        currentPeer,
        "spot-check-consensus-missing",
        "독립 피어 스폿체크 합의 결과가 모두 도착하지 않아 정산을 보류했습니다.",
      );
    }
    const submittedDigest = submittedMap[nonce].outputSha256Hex.toLowerCase();
    for (let j = 0; j < votes.length; j += 1) {
      if (votes[j].outputSha256Hex.toLowerCase() !== submittedDigest) {
        return slashAndRejectBatch(state, currentPeer, currentBalance, submission);
      }
    }
    spotCheckVerifiedCount += 1;
  }

  // 7. 정직한 완료 -> 비현금성 크레딧 적립 + 재전송 방지 키 + 해시 체인 영수증 기록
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
  const appended = appendLedgerEntry(
    state,
    {
      entryId: `earn-${submission.submissionId}`,
      kind: "earn-p2p-compute",
      accountId: submission.peerId,
      deltaCredits: creditsAwarded,
      balanceAfter: nextBalance,
      itemLabelKo: `익명 분할 타일 배치 ${submission.batchId} 무결성 검증 완료`,
      timestampMs: submission.submittedAtMs,
    },
    {
      peers: { ...state.peers, [submission.peerId]: updatedPeer },
      balancesByAccount: { ...state.balancesByAccount, [submission.peerId]: nextBalance },
      settledBatchPeerKeys: { ...state.settledBatchPeerKeys, [batchPeerKey]: true },
      settledSubmissionIds: { ...state.settledSubmissionIds, [submission.submissionId]: true },
    },
  );

  return {
    accepted: true,
    rejectionReason: "none",
    spotCheckVerifiedCount,
    creditsAwarded,
    isCashRedeemable: false,
    isCryptoToken: false,
    peerReputationAfter: updatedPeer,
    receipt: appended.receipt,
    state: appended.state,
    summaryKo: `무결성·스폿체크(${spotCheckVerifiedCount}건) 통과 — 비현금성 스튜디오 크레딧 +${creditsAwarded} 적립(누적 ${nextBalance}).`,
  };
}

function findCatalogGiftById(itemId: string): StudioCreditGiftCatalogItem | null {
  for (let i = 0; i < STUDIO_CREDIT_GIFT_CATALOG.length; i += 1) {
    if (STUDIO_CREDIT_GIFT_CATALOG[i].itemId === itemId) return STUDIO_CREDIT_GIFT_CATALOG[i];
  }
  return null;
}

/**
 * 적립된 비현금성 스튜디오 크레딧을 정본 카탈로그(`STUDIO_CREDIT_GIFT_CATALOG`) 가격 기준으로만 교환한다.
 * 요청 객체의 가격·카테고리·라벨 필드는 절대 신뢰하지 않고 무시한다.
 */
export function redeemStudioComputeCredits(
  ledger: StudioCreditLedgerState,
  item: RedeemStudioCreditRequest,
): RedeemStudioCreditResult {
  const currentBalance = hasOwn(ledger.balancesByAccount, item.accountId) ? ledger.balancesByAccount[item.accountId] : 0;
  const catalogItem = findCatalogGiftById(item.itemId);

  if (catalogItem === null) {
    return {
      ok: false,
      reason: "unknown-item",
      balanceAfter: currentBalance,
      chargedCredits: 0,
      isCashRedeemable: false,
      isCryptoToken: false,
      receipt: null,
      state: ledger,
      summaryKo: `등록되지 않은 스튜디오 교환 항목(${item.itemId})이므로 요청을 차단했습니다.`,
    };
  }

  const authoritativeCost = catalogItem.costCredits;
  if (currentBalance < authoritativeCost) {
    return {
      ok: false,
      reason: "insufficient-balance",
      balanceAfter: currentBalance,
      chargedCredits: 0,
      isCashRedeemable: false,
      isCryptoToken: false,
      receipt: null,
      state: ledger,
      summaryKo: `보유 크레딧(${currentBalance})이 카탈로그 정가(${authoritativeCost})보다 부족합니다.`,
    };
  }

  const nextBalance = currentBalance - authoritativeCost;
  const appended = appendLedgerEntry(
    ledger,
    {
      entryId: `redeem-${catalogItem.itemId}-${ledger.nextSeq}`,
      kind: "redeem-studio-gift",
      accountId: item.accountId,
      deltaCredits: -authoritativeCost,
      balanceAfter: nextBalance,
      category: catalogItem.category,
      itemLabelKo: catalogItem.labelKo,
      timestampMs: item.timestampMs,
    },
    {
      peers: ledger.peers,
      balancesByAccount: { ...ledger.balancesByAccount, [item.accountId]: nextBalance },
    },
  );

  return {
    ok: true,
    reason: "redeemed",
    balanceAfter: nextBalance,
    chargedCredits: authoritativeCost,
    isCashRedeemable: false,
    isCryptoToken: false,
    receipt: appended.receipt,
    state: appended.state,
    summaryKo: `${catalogItem.labelKo} 교환 완료(-${authoritativeCost} 크레딧 · 잔액 ${nextBalance}).`,
  };
}

/** 스튜디오 크레딧 원장의 해시 체인 무결성을 제네시스부터 헤드까지 전수 검증한다. */
export function verifyCreditLedgerHashChain(ledger: StudioCreditLedgerState): {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly brokenAtSeq: number | null;
} {
  let expectedPrev = sha256ToonMeshHex("toonmesh-credit-ledger/v1|genesis");
  for (let i = 0; i < ledger.entries.length; i += 1) {
    const entry = ledger.entries[i];
    if (entry.prevReceiptSha256Hex !== expectedPrev) return { valid: false, checkedCount: i + 1, brokenAtSeq: entry.seq };
    const { receiptSha256Hex, ...rest } = entry;
    if (computeLedgerReceiptSha256Hex(rest) !== receiptSha256Hex) return { valid: false, checkedCount: i + 1, brokenAtSeq: entry.seq };
    expectedPrev = receiptSha256Hex;
  }
  if (expectedPrev !== ledger.headReceiptSha256Hex) return { valid: false, checkedCount: ledger.entries.length, brokenAtSeq: ledger.nextSeq };
  return { valid: true, checkedCount: ledger.entries.length, brokenAtSeq: null };
}
