import { describe, expect, it } from "vitest";

import {
  EDGE_VERIFY_JSON_MAX_BYTES,
  RYW_STICKY_HEADER,
  buildCanonicalC2paClaimString,
  chunkBytesFastCdc,
  chunkBytesFastCdcAsync,
  computeSha256MerkleRoot,
  createDetachedC2paEdgeProof,
  generateEd25519KeyPairAsync,
  issueRywStickyToken,
  planFastCdcDeltaUpload,
  routeReadWithRywGuarantee,
  sha256Hex,
  verifyDetachedC2paEdgeProof,
  type Rfc3161TsaReceipt,
} from "./fastcdc-delta-and-c2pa-edge-proof";

const TEST_RYW_SECRET = "toonstudio-ryw-hmac-test-secret-32-bytes-minimum-key!";

function makeDeterministicPayload(sizeBytes: number, seedOffset = 0): Uint8Array {
  const bytes = new Uint8Array(sizeBytes);
  let state = (0x1234_5678 + seedOffset) >>> 0;
  for (let i = 0; i < sizeBytes; i += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    bytes[i] = (state >>> 24) & 0xff;
  }
  return bytes;
}

describe("Part A-4: FastCDC · Merkle P2 · WebCrypto Ed25519 C2PA P0-3 · HMAC RYW P1-4", () => {
  it("FastCDC 64KB 델타 중복제거 + WebCrypto 비동기 일치 + P2 비정상 옵션/페이로드 상한 거부", async () => {
    const original = makeDeterministicPayload(320 * 1024, 1);
    const modified = new Uint8Array(original);
    for (let i = 300 * 1024; i < 301 * 1024; i += 1) {
      modified[i] = (modified[i]! ^ 0xaa) & 0xff;
    }

    const syncChunks = chunkBytesFastCdc(original);
    const asyncChunks = await chunkBytesFastCdcAsync(original);
    expect(syncChunks.length).toBeGreaterThanOrEqual(3);
    expect(asyncChunks).toEqual(syncChunks);

    const plan = planFastCdcDeltaUpload(original, modified);
    expect(plan.reusedChunkCount).toBeGreaterThan(0);
    expect(plan.uploadChunkCount).toBeLessThan(plan.totalNextChunks);
    expect(plan.bandwidthSavedPercent).toBeGreaterThan(50);
    expect(plan.r2ClassAOpsSaved).toBe(plan.reusedChunkCount);

    // P2: 비정상 청크 옵션 및 페이로드 상한 초과 차단
    expect(() => chunkBytesFastCdc(original, { minChunkBytes: Number.NaN })).toThrow(RangeError);
    expect(() => chunkBytesFastCdc(original, { targetChunkBytes: 1024.5 })).toThrow(RangeError);
    expect(() => chunkBytesFastCdc(original, { minChunkBytes: 4096, targetChunkBytes: 2048 })).toThrow(RangeError);
    expect(() => chunkBytesFastCdc(original, { maxPayloadBytes: 1024 })).toThrow(RangeError);
  });

  it("P2: 도메인 분리 + 홀수 승격 + 리프 수 바인딩 Merkle Root가 [a,b,c]와 [a,b,c,c] 충돌을 방지한다", () => {
    const a = sha256Hex("chunk-a");
    const b = sha256Hex("chunk-b");
    const c = sha256Hex("chunk-c");

    expect(computeSha256MerkleRoot([a, b, c])).not.toBe(computeSha256MerkleRoot([a, b, c, c]));
    expect(computeSha256MerkleRoot([a])).not.toBe(computeSha256MerkleRoot([a, a]));
    expect(() => computeSha256MerkleRoot(["not-a-sha256"])).toThrow(RangeError);
  });

  it("P0-3: 실제 WebCrypto Ed25519 서명·핀드 공개키·길이 접두 클레임·RFC 3161 검증·JSON 재직렬화를 강제한다", async () => {
    const artwork = makeDeterministicPayload(96 * 1024, 9);
    const keyPair = await generateEd25519KeyPairAsync();
    const fingerprint = "ed25519-pinned-creator-01";
    const issuedAtIso = "2026-12-01T12:00:00Z";
    const issuedAtMs = Date.parse(issuedAtIso);

    const issueTsaReceipt = (claimDigestSha256: string, tsIso: string): Rfc3161TsaReceipt => ({
      authority: "freetsa.org",
      issuedAtIso: tsIso,
      messageImprintSha256: claimDigestSha256,
      tokenBase64: "MIIFakeDerTokenBase64VerifiedByCallback==",
      tsaSignatureHex: sha256Hex(`tsa:${claimDigestSha256}:${tsIso}`),
    });

    const verifyTsaToken = (receipt: Rfc3161TsaReceipt, expectedImprint: string): boolean =>
      receipt.messageImprintSha256 === expectedImprint
      && receipt.tsaSignatureHex === sha256Hex(`tsa:${expectedImprint}:${receipt.issuedAtIso}`);

    const bundle = await createDetachedC2paEdgeProof({
      workId: "work-ep01",
      creatorHandle: "artist-seoul",
      contentBytes: artwork,
      issuedAtIso,
      signerPublicKeyFingerprint: fingerprint,
      signerPrivateKey: keyPair.privateKey,
      issueTsaReceipt,
    });

    expect(bundle.withinEdge4KbBudget).toBe(true);
    expect(bundle.serializedByteLength).toBeLessThanOrEqual(EDGE_VERIFY_JSON_MAX_BYTES);
    expect(bundle.document.verifyPath).toMatch(/^\/verify\/[0-9a-f]{64}\.json$/u);
    expect(bundle.document.blockchainGasFeeKrw).toBe(0);

    const pinnedPublicKeys = new Map<string, CryptoKey>([[fingerprint, keyPair.publicKey]]);
    const verified = await verifyDetachedC2paEdgeProof(artwork, bundle, {
      pinnedPublicKeys,
      verifyTsaToken,
      nowMs: issuedAtMs + 10_000,
    });
    expect(verified.valid).toBe(true);
    expect(verified.reasons).toEqual([]);

    // 1) 길이 접두 직렬화로 구분자 `|` 충돌 차단 확인
    const c1 = buildCanonicalC2paClaimString({
      schema: "v1", workId: "a|b", creatorHandle: "c", assetSha256: "00", merkleRootSha256: "11",
      chunkCount: 1, issuedAtIso, signerPublicKeyFingerprint: fingerprint,
    });
    const c2 = buildCanonicalC2paClaimString({
      schema: "v1", workId: "a", creatorHandle: "b|c", assetSha256: "00", merkleRootSha256: "11",
      chunkCount: 1, issuedAtIso, signerPublicKeyFingerprint: fingerprint,
    });
    expect(c1).not.toBe(c2);

    // 2) 미등록 공개키·위조 서명·위조 serializedByteLength·역산 TSA 시각·TSA 거부 모두 실패
    const untrusted = await verifyDetachedC2paEdgeProof(artwork, bundle, {
      pinnedPublicKeys: new Map(),
      verifyTsaToken,
      nowMs: issuedAtMs,
    });
    expect(untrusted.valid).toBe(false);

    const forgedSig = await verifyDetachedC2paEdgeProof(
      artwork,
      { ...bundle, document: { ...bundle.document, signatureHex: "00".repeat(64) } },
      { pinnedPublicKeys, verifyTsaToken, nowMs: issuedAtMs },
    );
    expect(forgedSig.valid).toBe(false);

    const forgedSize = await verifyDetachedC2paEdgeProof(
      artwork,
      { ...bundle, serializedByteLength: 10 },
      { pinnedPublicKeys, verifyTsaToken, nowMs: issuedAtMs },
    );
    expect(forgedSize.valid).toBe(false);

    const skewedTime = await verifyDetachedC2paEdgeProof(artwork, bundle, {
      pinnedPublicKeys,
      verifyTsaToken,
      nowMs: issuedAtMs + 60 * 60 * 1000,
    });
    expect(skewedTime.valid).toBe(false);

    const tsaRejected = await verifyDetachedC2paEdgeProof(artwork, bundle, {
      pinnedPublicKeys,
      verifyTsaToken: () => false,
      nowMs: issuedAtMs,
    });
    expect(tsaRejected.valid).toBe(false);
  });

  it("P1-4: HMAC-SHA-256 RYW 고정 토큰이 세션 바인딩·위조 거부·미확인 LSN 고정·정적 샤드 LSN·지연 위험을 강제한다", () => {
    const now = 1_796_000_000_000;
    const token = issueRywStickyToken({
      lsn: 4200,
      sessionId: "sess-user-1",
      serverSecret: TEST_RYW_SECRET,
      nowMs: now,
    });
    expect(token.headerName).toBe(RYW_STICKY_HEADER);

    // 1) 정상 토큰 + 뒤처진 복제본 -> 서울 PG17 정본 고정
    const pinned = routeReadWithRywGuarantee({
      headerValue: token.headerValue,
      sessionId: "sess-user-1",
      serverSecret: TEST_RYW_SECRET,
      nowMs: now + 3_000,
      replicaObservedLsn: 4195,
      staticShardFresh: true,
      staticShardLsn: 4205,
    });
    expect(pinned.target).toBe("seoul-onpod-pg17-core");
    expect(pinned.rywPinned).toBe(true);
    expect(pinned.tokenAuthenticated).toBe(true);

    // 2) 복제본 LSN 미확인(null/NaN) -> Fail-Closed로 서울 PG17 고정
    const unknownReplica = routeReadWithRywGuarantee({
      headerValue: token.headerValue,
      sessionId: "sess-user-1",
      serverSecret: TEST_RYW_SECRET,
      nowMs: now + 1_000,
      replicaObservedLsn: Number.NaN,
      staticShardFresh: true,
      staticShardLsn: 4205,
    });
    expect(unknownReplica.target).toBe("seoul-onpod-pg17-core");
    expect(unknownReplica.rywPinned).toBe(true);

    // 3) 위조·미서명·다른 세션·지수표기(`1e3`)·16진(`0x10`) 토큰은 거부되어 PG17 피닝 DoS 불가
    for (const badHeader of [
      "999999999.9999999999999",
      `1e3.${now + 5000}.${"a".repeat(64)}`,
      `0x10.${now + 5000}.${"a".repeat(64)}`,
      token.headerValue,
    ]) {
      const check = routeReadWithRywGuarantee({
        headerValue: badHeader,
        sessionId: badHeader === token.headerValue ? "sess-attacker-2" : "sess-user-1",
        serverSecret: TEST_RYW_SECRET,
        nowMs: now + 1_000,
        replicaObservedLsn: 100,
        staticShardFresh: false,
      });
      expect(check.tokenAuthenticated).toBe(false);
      expect(check.rywPinned).toBe(false);
    }

    // 4) 복제본이 따라잡았지만 정적 샤드 LSN이 뒤처지면 정적 샤드 거부 -> edge-d1-turso-replica
    const staleShard = routeReadWithRywGuarantee({
      headerValue: token.headerValue,
      sessionId: "sess-user-1",
      serverSecret: TEST_RYW_SECRET,
      nowMs: now + 2_000,
      replicaObservedLsn: 4205,
      staticShardFresh: true,
      staticShardLsn: 4199,
    });
    expect(staleShard.target).toBe("edge-d1-turso-replica");

    // 5) 만료 후에도 복제본이 뒤처지고 정적 샤드가 낡았으면 staleReadRisk: true 정직 보고
    const expiredLagging = routeReadWithRywGuarantee({
      headerValue: token.headerValue,
      sessionId: "sess-user-1",
      serverSecret: TEST_RYW_SECRET,
      nowMs: now + 20_000,
      replicaObservedLsn: 4195,
      staticShardFresh: false,
    });
    expect(expiredLagging.rywPinned).toBe(false);
    expect(expiredLagging.staleReadRisk).toBe(true);
  });
});
