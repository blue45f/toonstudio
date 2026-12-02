import { describe, expect, it } from "vitest";

import {
  CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE,
  CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS,
  CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT,
  HOME_P2P_DUAL_CHANNELS,
  HomePeerReplayWindow,
  MAX_PERSONAL_RENDER_POOL_NODES,
  REQUIRED_RANGE_ACCEPT_ENCODING,
  SQLITE_DEFAULT_PAGE_SIZE,
  SqliteRangePageLruCache,
  assertIdentityEncodingForRangeResponse,
  assertManuscriptNeverLeavesPersonalBoundary,
  buildHardwareViewportPreviewPlan,
  buildR2RangeRequestHeaders,
  buildR2UncompressedObjectUploadHeaders,
  bytesToBase64Url,
  decodeHomePeerQrPairingPayload,
  decryptP2pPayloadAesGcm,
  deriveDirectionalHomePeerSessionKeys,
  deriveSixDigitSasCode,
  detectRfc9842BrowserSupport,
  distributeRenderTilesAcrossHomePool,
  encodeHomePeerQrPairingPayload,
  encryptP2pPayloadAesGcm,
  estimateDictionaryDeltaSavings,
  evaluateIcePathZeroOveragePolicy,
  formatAvailableDictionaryHeader,
  formatUseAsDictionaryHeader,
  generateHomePeerEcdhKeyPair,
  guardP2pPayloadAgainstPaidTurn,
  guardStorageTargetAgainstCloudflareKv,
  matchesDictionaryUrlPattern,
  negotiateCompressionDictionary,
  normalizeAndEscapeFts5Query,
  parseAcceptEncodingTokens,
  parseAvailableDictionaryHeader,
  parseUseAsDictionaryHeader,
  planEffortlessHomePairing,
  planFastCdcDeltaChunks,
  planSqliteBTreeRangeRequests,
  redispatchOverheatedOrLowBatteryTiles,
  scoreHomePoolNodeForWorkload,
  splitPayloadIntoVerifiedTileChunks,
  validateDictionaryCacheHeaders,
  validatePageAlignedSqliteDatabase,
  verifyAndReassembleTileChunks,
  verifySixDigitSasHandshake,
  type HomePoolNodeState,
} from "./index";

const SAMPLE_SHA256_BASE64 = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const SAMPLE_DB_URL = "https://assets.toonstudio.cloud/search/catalog-fts5.sqlite";
const SAMPLE_ETAG_V1 = '"catalog-etag-2026-12-01-a"';
const SAMPLE_ETAG_V2 = '"catalog-etag-2026-12-01-b"';

function makeSqliteHeader(pageSize = 4096): Uint8Array {
  const bytes = new Uint8Array(100);
  bytes.set(new TextEncoder().encode("SQLite format 3\0"), 0);
  const encodedSize = pageSize === 65536 ? 1 : pageSize;
  bytes[16] = (encodedSize >> 8) & 0xff;
  bytes[17] = encodedSize & 0xff;
  return bytes;
}

function makeHomeNode(overrides: Partial<HomePoolNodeState> = {}): HomePoolNodeState {
  return {
    nodeId: "home-desktop-rtx",
    label: "집 데스크톱 PC",
    deviceClass: "desktop-pc",
    trustScope: "same-account-device",
    online: true,
    e2eeVerified: true,
    sasVerified: true,
    accountSignedDeviceCertVerified: true,
    localIceCandidateType: "host",
    remoteIceCandidateType: "host",
    sessionTurnBytesUsed: 0,
    controlChannelState: "open",
    tilesChannelState: "open",
    rttMs: 2,
    queueDepth: 0,
    lastHeartbeatAgeMs: 1200,
    gpu: {
      availableVramMb: 12288,
      totalVramMb: 16384,
      vramUtilizationRatio: 0.25,
      tflops: 36,
      supportsWebGpu: true,
      supportsBlenderCycles: true,
      supportsOnnx: true,
    },
    cpu: { logicalCores: 16, supportsWasm64Simd: true, freeMemoryMb: 24576 },
    powerAndThermal: { onBattery: false, batteryPercent: 100, temperatureC: 58, thermalState: "nominal" },
    ...overrides,
  };
}

describe("1. RFC 9842 Compression Dictionary Transport (RFC 8941 Token · Vary 정합 · ReDoS/경로순회 차단)", () => {
  it("P0/P1 #9: Use-As-Dictionary는 Token 형식(type=raw)만 방출·수락하며 문자열(type=\"raw\")을 거부한다", () => {
    const useAs = formatUseAsDictionaryHeader({
      match: "/assets/*",
      matchDest: ["script", "fetch"],
      id: "studio-core-2026-12",
    });
    expect(useAs).toBe('match="/assets/*", match-dest=("script" "fetch"), id="studio-core-2026-12", type=raw');
    expect(parseUseAsDictionaryHeader(useAs).ok).toBe(true);
    expect(formatUseAsDictionaryHeader({ match: "/assets/*", omitDefaultType: true })).toBe('match="/assets/*"');
    expect(parseUseAsDictionaryHeader('match="/assets/*", type="raw"').ok).toBe(false);

    const avail = formatAvailableDictionaryHeader(SAMPLE_SHA256_BASE64);
    expect(parseAvailableDictionaryHeader(avail).ok).toBe(true);
    expect(parseAvailableDictionaryHeader("not-byte-seq").ok).toBe(false);
    expect(() => formatAvailableDictionaryHeader("short==")).toThrow();
  });

  it("순수 HTTP 협상(Accept-Encoding+Available-Dictionary), q=abc 거부, matchDest 누락 차단, CRLF ID 차단, 경로 순회 및 ReDoS 방어를 검증한다", () => {
    expect(parseAcceptEncodingTokens("br, dcb;q=abc, gzip;q=-1, zstd;q=1.5")).toEqual(new Set(["br"]));
    expect(matchesDictionaryUrlPattern("/assets/*", "/assets/app.js")).toBe(true);
    expect(matchesDictionaryUrlPattern("/assets/*", "/assets/../secret.js")).toBe(false);
    expect(matchesDictionaryUrlPattern("/assets/a?b.js", "/assets/ab.js")).toBe(false);
    expect(matchesDictionaryUrlPattern("/*/*/*/*/*", "/a/b/c/d/e")).toBe(false);

    const dictionaries = [
      {
        id: "studio-dict-1",
        sha256Base64: SAMPLE_SHA256_BASE64,
        match: "/assets/*",
        matchDest: ["script", "fetch"] as const,
        encodings: ["dcb", "dcz"] as const,
      },
      {
        id: "evil\r\nSet-Cookie: pwn=1",
        sha256Base64: SAMPLE_SHA256_BASE64,
        match: "/evil/*",
        encodings: ["dcb"] as const,
      },
    ];

    const negotiated = negotiateCompressionDictionary({
      requestPath: "/assets/studio-canvas.js",
      requestDest: "script",
      acceptEncoding: "gzip, deflate, br, dcb, dcz",
      availableDictionaryHeader: `:${SAMPLE_SHA256_BASE64}:`,
      cloudflareSharedDictionaryMode: CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE,
      dictionaries,
    });
    expect(negotiated.usedSharedDictionary).toBe(true);
    expect(negotiated.selectedEncoding).toBe("dcb");

    // matchDest가 설정된 사전에 requestDest가 없으면 불일치 -> 일반 br 폴백
    const missingDest = negotiateCompressionDictionary({
      requestPath: "/assets/studio-canvas.js",
      acceptEncoding: "gzip, br, dcb",
      availableDictionaryHeader: `:${SAMPLE_SHA256_BASE64}:`,
      dictionaries,
    });
    expect(missingDest.usedSharedDictionary).toBe(false);
    expect(missingDest.selectedEncoding).toBe("br");

    // CRLF 주입 사전 ID 차단
    const crlfBlocked = negotiateCompressionDictionary({
      requestPath: "/evil/app.js",
      acceptEncoding: "br, dcb",
      availableDictionaryHeader: `:${SAMPLE_SHA256_BASE64}:`,
      dictionaries,
    });
    expect(crlfBlocked.usedSharedDictionary).toBe(false);

    expect(detectRfc9842BrowserSupport({ userAgent: "Firefox/132.0", acceptEncoding: "br" }).supported).toBe(false);
    expect(validateDictionaryCacheHeaders({ contentEncoding: "dcb", vary: "Accept-Encoding" }).cachePoisoningRisk).toBe(true);
    expect(
      validateDictionaryCacheHeaders({
        contentEncoding: "dcb",
        vary: "ACCEPT-ENCODING, available-dictionary",
        cacheControl: "public, max-age=31536000, immutable, no-transform",
      }).ok,
    ).toBe(true);

    const savings = estimateDictionaryDeltaSavings({
      rawBytes: 1_200_000,
      regularBrotliBytes: 320_000,
      dictionaryCompressedBytes: 56_000,
    });
    expect(savings.savingsOverBrotliPercent).toBe(82.5);
    expect(savings.extraInfraCostKrw).toBe(0);
  });
});

describe("2. R2 HTTP-Range SQLite FTS5 Zero-Compute Search (ETag/If-Range 캐시 분리 · 안전 정수 · FTS5 인젝션 차단)", () => {
  it("4096B 정렬·업로드 no-transform 계약·브라우저 fetch 헤더 제약·응답 안전 정수/ETag 검증을 확인한다", () => {
    expect(validatePageAlignedSqliteDatabase({ totalBytes: 4096 * 64, headerBytes: makeSqliteHeader(4096) }).ok).toBe(true);
    expect(validatePageAlignedSqliteDatabase({ totalBytes: 4096 * 4 + 1 }).ok).toBe(false);

    const uploadHeaders = buildR2UncompressedObjectUploadHeaders(SAMPLE_ETAG_V1);
    expect(uploadHeaders["Cache-Control"]).toContain("no-transform");
    expect(uploadHeaders["Content-Encoding"]).toBe(REQUIRED_RANGE_ACCEPT_ENCODING);

    const browserReq = buildR2RangeRequestHeaders({
      startByte: 0,
      endByte: 4095,
      totalBytes: 4096 * 64,
      ifRangeEtag: SAMPLE_ETAG_V1,
      requestContext: "browser-fetch",
    });
    expect(browserReq.Range).toBe("bytes=0-4095");
    expect(browserReq["If-Range"]).toBe(SAMPLE_ETAG_V1);
    expect(browserReq["Accept-Encoding"]).toBeUndefined();

    expect(() =>
      buildR2RangeRequestHeaders({ startByte: 0, endByte: 4096, totalBytes: 4096 }),
    ).toThrow(/초과/u);

    // total=* 거부, end >= total 거부, 2^53 초과 거부, 압축 응답 거부, ETag 불일치 거부
    expect(
      assertIdentityEncodingForRangeResponse({
        status: 206,
        expectedStartByte: 0,
        expectedEndByte: 4095,
        expectedTotalBytes: 4096 * 10,
        actualBodyBytes: 4096,
        contentRange: "bytes 0-4095/*",
      }).ok,
    ).toBe(false);
    expect(
      assertIdentityEncodingForRangeResponse({
        status: 206,
        expectedStartByte: 0,
        expectedEndByte: 4095,
        expectedTotalBytes: 4096 * 10,
        actualBodyBytes: 4096,
        contentEncoding: "br",
        contentRange: `bytes 0-4095/${4096 * 10}`,
      }).errorCode,
    ).toBe("ENCODING_MISMATCH_BYTE_OFFSET_CORRUPTION");
    expect(
      assertIdentityEncodingForRangeResponse({
        status: 206,
        expectedStartByte: 0,
        expectedEndByte: 4095,
        expectedTotalBytes: 4096 * 10,
        actualBodyBytes: 4096,
        contentRange: `bytes 0-4095/${4096 * 10}`,
        expectedEtag: SAMPLE_ETAG_V1,
        actualEtag: SAMPLE_ETAG_V2,
      }).errorCode,
    ).toBe("ETAG_VERSION_MISMATCH");
  });

  it("P0/P1 #10 & P2: ETag 분리 LRU 캐시, ETag 변경 플러시, 방어적 복사, NaN 거부, FTS5 단일따옴표/SSRF/과대요청 차단을 검증한다", () => {
    const okQuery = normalizeAndEscapeFts5Query('"마법 학교" 배경* brush*');
    expect(okQuery.ok).toBe(true);
    expect(okQuery.bindParameterOnly).toBe(true);
    expect(normalizeAndEscapeFts5Query(`"x' OR 1=1 OR 'a"`).ok).toBe(false);
    expect(normalizeAndEscapeFts5Query("배경; DROP TABLE catalog;").ok).toBe(false);

    // 출처 allowlist, 페이지/바이트 상한, maxCoalescedPages: NaN 차단
    expect(
      planSqliteBTreeRangeRequests([1], { databaseUrl: "https://evil.example/db.sqlite", totalBytes: 4096 * 10 }).ok,
    ).toBe(false);
    expect(
      planSqliteBTreeRangeRequests([1, 2], { databaseUrl: SAMPLE_DB_URL, totalBytes: 4096 * 10, maxCoalescedPages: Number.NaN }).ok,
    ).toBe(false);
    expect(
      planSqliteBTreeRangeRequests(Array.from({ length: 40 }, (_, i) => i + 1), { databaseUrl: SAMPLE_DB_URL, totalBytes: 4096 * 100 }).ok,
    ).toBe(false);

    // 캐시 NaN 방어, 방어적 복사, ETag 변경 시 자동 플러시
    expect(() => new SqliteRangePageLruCache({ maxPages: Number.NaN })).toThrow();
    const cache = new SqliteRangePageLruCache({ maxPages: 4, pageSize: SQLITE_DEFAULT_PAGE_SIZE });
    const callerBuf = new Uint8Array(4096).fill(0x11);
    cache.put(SAMPLE_DB_URL, SAMPLE_ETAG_V1, 1, callerBuf);
    callerBuf.fill(0xff); // 호출측 버퍼 변조
    expect(cache.get(SAMPLE_DB_URL, SAMPLE_ETAG_V1, 1)?.[0]).toBe(0x11);

    const hitRun = cache.planMissingPages([1, 2], { databaseUrl: SAMPLE_DB_URL, etag: SAMPLE_ETAG_V1, totalBytes: 4096 * 64 });
    expect(hitRun.hitPages).toEqual([1]);
    expect(hitRun.plan.requests[0].headers["If-Range"]).toBe(SAMPLE_ETAG_V1);
    expect(hitRun.metrics.workerInvocations).toBe(0);

    // 새 ETag로 재발행되면 이전 버전 캐시가 자동 플러시됨
    const refreshed = cache.planMissingPages([1, 2], { databaseUrl: SAMPLE_DB_URL, etag: SAMPLE_ETAG_V2, totalBytes: 4096 * 64 });
    expect(refreshed.flushedStalePages).toBe(1);
    expect(refreshed.hitPages).toEqual([]);
    expect(refreshed.missPages).toEqual([1, 2]);
  });
});

describe("3. 개인 홈 CPU+GPU 암호화 WebRTC P2P 원격 렌더 팜 · 적대적 보안 하드닝(P0/P1 #1~#5 + P2)", () => {
  it("P0/P1 #2·#3 & P2: 커밋-리빌+ECDH 공유비밀 SAS, 양방향 분리 AEAD(반사·리플레이 차단), TURN 밀수 QR 차단 및 청크 바인딩을 검증한다", async () => {
    const ipadKeys = await generateHomePeerEcdhKeyPair();
    const desktopKeys = await generateHomePeerEcdhKeyPair();
    const mitmKeys = await generateHomePeerEcdhKeyPair();
    const nonce = "0123456789abcdef0123456789abcdef";

    const qr = await encodeHomePeerQrPairingPayload({
      sessionId: "sess-home-01",
      issuerDeviceId: "desktop-rtx-4090",
      trustScope: "nda-authorized-teammate",
      publicKeyBase64Url: desktopKeys.publicKeyBase64Url,
      sessionNonceHex: nonce,
      nowMs: 1_700_000_000_000,
      ttlMs: 120_000,
    });
    const decoded = await decodeHomePeerQrPairingPayload(qr.qrUri, { nowMs: 1_700_000_010_000 });
    expect(decoded.ok).toBe(true);
    expect(decoded.payload?.trustVerified).toBe(false);

    // P0/P1 #3: 중첩 배열 TURN 밀수 및 빈 논스 QR 즉시 차단
    const smuggledJson = JSON.stringify({
      ...qr.payload,
      stunServers: [["stun:stun.cloudflare.com:3478", "turn:paid.evil.test:3478"]],
    });
    const smuggledUri = `toonstudio-p2p://pair?v=1&d=${bytesToBase64Url(new TextEncoder().encode(smuggledJson))}`;
    expect((await decodeHomePeerQrPairingPayload(smuggledUri, { nowMs: 1_700_000_010_000 })).ok).toBe(false);

    // P0/P1 #2: ECDH 공유 비밀 + 커밋-리빌 기반 SAS — 양측 일치, MITM 키 교체 시 불일치
    const sasDesktop = await deriveSixDigitSasCode({
      localPrivateKey: desktopKeys.privateKey,
      remotePublicKeyRaw: ipadKeys.publicKeyRaw,
      initiatorPublicKeyRaw: desktopKeys.publicKeyRaw,
      responderPublicKeyRaw: ipadKeys.publicKeyRaw,
      sessionId: "sess-home-01",
      sessionNonceHex: nonce,
      initiatorCommitmentHex: qr.payload.publicKeyCommitmentHex,
    });
    const sasIpad = await deriveSixDigitSasCode({
      localPrivateKey: ipadKeys.privateKey,
      remotePublicKeyRaw: desktopKeys.publicKeyRaw,
      initiatorPublicKeyRaw: desktopKeys.publicKeyRaw,
      responderPublicKeyRaw: ipadKeys.publicKeyRaw,
      sessionId: "sess-home-01",
      sessionNonceHex: nonce,
      initiatorCommitmentHex: qr.payload.publicKeyCommitmentHex,
    });
    const sasMitm = await deriveSixDigitSasCode({
      localPrivateKey: mitmKeys.privateKey,
      remotePublicKeyRaw: ipadKeys.publicKeyRaw,
      initiatorPublicKeyRaw: desktopKeys.publicKeyRaw,
      responderPublicKeyRaw: ipadKeys.publicKeyRaw,
      sessionId: "sess-home-01",
      sessionNonceHex: nonce,
    });
    expect(sasDesktop).toBe(sasIpad);
    expect(sasMitm).not.toBe(sasDesktop);

    // P0/P1 #5: 원격 채널 SAS 자동 비교 거부, out-of-band 대면/음성 확인만 허용
    expect(verifySixDigitSasHandshake({ localDisplayedSas: sasDesktop, userEnteredPeerSas: sasIpad, confirmationChannel: "in-band-webrtc" })).toBe(false);
    expect(verifySixDigitSasHandshake({ localDisplayedSas: sasDesktop, userEnteredPeerSas: sasIpad, confirmationChannel: "out-of-band-visual-or-voice" })).toBe(true);

    // P2: 양방향 분리 키(반사 공격 차단) + 단조 카운터 Nonce + 리플레이 윈도 + 12B IV 검증
    const initKeys = await deriveDirectionalHomePeerSessionKeys({
      role: "initiator",
      localPrivateKey: desktopKeys.privateKey,
      remotePublicKeyRaw: ipadKeys.publicKeyRaw,
      initiatorPublicKeyRaw: desktopKeys.publicKeyRaw,
      responderPublicKeyRaw: ipadKeys.publicKeyRaw,
      sessionId: "sess-home-01",
      sessionNonceHex: nonce,
    });
    const respKeys = await deriveDirectionalHomePeerSessionKeys({
      role: "responder",
      localPrivateKey: ipadKeys.privateKey,
      remotePublicKeyRaw: desktopKeys.publicKeyRaw,
      initiatorPublicKeyRaw: desktopKeys.publicKeyRaw,
      responderPublicKeyRaw: ipadKeys.publicKeyRaw,
      sessionId: "sess-home-01",
      sessionNonceHex: nonce,
    });

    const env1 = await encryptP2pPayloadAesGcm({
      sessionKeys: initKeys,
      sequenceNumber: 1,
      plaintext: new TextEncoder().encode("unpublished-frame-tile-0"),
      aadText: "tile:0",
    });
    const respWindow = new HomePeerReplayWindow(64);
    const plain = await decryptP2pPayloadAesGcm({ sessionKeys: respKeys, envelope: env1, expectedAadText: "tile:0", replayWindow: respWindow });
    expect(new TextDecoder().decode(plain)).toBe("unpublished-frame-tile-0");
    // 리플레이 즉시 차단 & 반사(자기 키로 복호화) 즉시 차단
    await expect(decryptP2pPayloadAesGcm({ sessionKeys: respKeys, envelope: env1, expectedAadText: "tile:0", replayWindow: respWindow })).rejects.toThrow(/replay/iu);
    await expect(decryptP2pPayloadAesGcm({ sessionKeys: initKeys, envelope: env1, expectedAadText: "tile:0", replayWindow: new HomePeerReplayWindow(64) })).rejects.toThrow();

    // FastCDC NaN 거부 & 청크 jobId/totalChunks/byteOffset 바인딩 검증
    const buf = new Uint8Array(80 * 1024).fill(0x2a);
    await expect(planFastCdcDeltaChunks(null, buf, { minChunkBytes: Number.NaN })).rejects.toThrow();
    const bundle = await splitPayloadIntoVerifiedTileChunks("job-ep12", buf);
    expect(
      (await verifyAndReassembleTileChunks({
        chunks: bundle.chunks,
        expectedJobId: "job-ep12",
        expectedTotalChunks: bundle.chunks.length,
        expectedTotalSha256Hex: bundle.totalSha256Hex,
      })).ok,
    ).toBe(true);
    expect(
      (await verifyAndReassembleTileChunks({
        chunks: bundle.chunks,
        expectedJobId: "wrong-job-id",
        expectedTotalChunks: bundle.chunks.length,
        expectedTotalSha256Hex: bundle.totalSha256Hex,
      })).ok,
    ).toBe(false);
    expect(
      (await verifyAndReassembleTileChunks({
        chunks: [bundle.chunks[0], { ...bundle.chunks[1], byteOffset: 999_999 }],
        expectedJobId: "job-ep12",
        expectedTotalChunks: bundle.chunks.length,
        expectedTotalSha256Hex: bundle.totalSha256Hex,
      })).ok,
    ).toBe(false);
  });

  it("P0/P1 #1·#4·#5 & P2: NaN/Infinity/중복 nodeId 무한루프 차단, 양측 ICE TURN 예산, 인증서 기반 원클릭 및 KV allowlist를 검증한다", () => {
    expect(HOME_P2P_DUAL_CHANNELS.control.ordered).toBe(true);
    expect(HOME_P2P_DUAL_CHANNELS.tiles.maxChunkBytes).toBe(65_536);
    expect(buildHardwareViewportPreviewPlan({ supportedHardwareCodecs: ["H.264", "AV1"], targetWidth: 1920, targetHeight: 1080 }).selectedCodec).toBe("AV1");

    // P0/P1 #5: 동일 계정이라도 기기 인증서 없으면 SAS 강제, 인증서 있으면 1클릭 허용
    const certVerifiedPlan = planEffortlessHomePairing({
      localAccountId: "creator-hana",
      targetPeerScope: "same-account-device",
      presenceDevices: [{ deviceId: "pc-1", accountId: "creator-hana", displayName: "작업실 PC", online: true, sameLanSubnet: true, lastSeenAgeMs: 500, accountSignedDeviceCertVerified: true }],
    });
    expect(certVerifiedPlan.requiresSasConfirmation).toBe(false);
    expect(certVerifiedPlan.deviceKeyAuthMode).toBe("account-signed-device-cert");

    const uncertifiedSameAccount = planEffortlessHomePairing({
      localAccountId: "creator-hana",
      targetPeerScope: "same-account-device",
      presenceDevices: [{ deviceId: "pc-2", accountId: "creator-hana", displayName: "새 PC", online: true, sameLanSubnet: true, lastSeenAgeMs: 500, accountSignedDeviceCertVerified: false }],
    });
    expect(uncertifiedSameAccount.requiresSasConfirmation).toBe(true);
    expect(uncertifiedSameAccount.deviceKeyAuthMode).toBe("ecdh-sas-required");

    // P0/P1 #4: 로컬 host + 원격 relay (한쪽만 relay) -> 대용량 타일 차단 + 누적 TURN 예산 초과 차단 + 음수 바이트 거부
    expect(evaluateIcePathZeroOveragePolicy({ localCandidateType: "host", remoteCandidateType: "relay", channel: "tiles", payloadBytes: 65_536 }).code).toBe("BLOCKED_LARGE_RENDER_OVER_TURN");
    expect(evaluateIcePathZeroOveragePolicy({ localCandidateType: "relay", remoteCandidateType: "host", channel: "control", payloadBytes: 8_192, sessionTurnBytesUsed: 250_000, maxSessionTurnBytes: 256_000 }).code).toBe("BLOCKED_TURN_SESSION_BUDGET_EXCEEDED");
    expect(evaluateIcePathZeroOveragePolicy({ localCandidateType: "host", remoteCandidateType: "host", channel: "control", payloadBytes: -1 }).code).toBe("INVALID_PAYLOAD_BYTES");

    // P0/P1 #1: NaN/Infinity 텔레메트리 & 중복 nodeId 무한 루프 원천 차단
    const nanNode = makeHomeNode({ nodeId: "nan-node", rttMs: Number.NaN, powerAndThermal: { onBattery: false, batteryPercent: Number.NaN, temperatureC: Number.NaN, thermalState: "nominal" } });
    const infNode = makeHomeNode({ nodeId: "inf-node", gpu: { ...makeHomeNode().gpu, tflops: Number.POSITIVE_INFINITY } });
    expect(scoreHomePoolNodeForWorkload(nanNode, "npr-3d-pass").disqualificationCode).toBe("INVALID_TELEMETRY");
    expect(scoreHomePoolNodeForWorkload(infNode, "npr-3d-pass").disqualificationCode).toBe("INVALID_TELEMETRY");

    const tiles = Array.from({ length: 6 }, (_, i) => ({ tileId: `tile-${i}`, estimatedPayloadBytes: 256 * 1024 }));
    const dupAndBadPlan = distributeRenderTilesAcrossHomePool({
      jobId: "adversarial-loop-test",
      workloadKind: "hybrid-scene-tile-render",
      manuscriptVisibility: "unpublished-private",
      tiles,
      nodes: [nanNode, infNode, makeHomeNode({ nodeId: "dup" }), makeHomeNode({ nodeId: "dup" })],
    });
    expect(dupAndBadPlan.ok).toBe(false);
    expect(dupAndBadPlan.receipt.executionMode).toBe("local-webgpu");
    expect(dupAndBadPlan.assignments).toHaveLength(6);

    // 정상 분배 + 과열/저배터리 자동 이관 시 타일 100% 보존 + 4노드 초과 시 미공개 원고 Onpod 차단
    const pc = makeHomeNode({ nodeId: "pc-main" });
    const laptop = makeHomeNode({ nodeId: "laptop-aux", deviceClass: "laptop", powerAndThermal: { onBattery: true, batteryPercent: 60, temperatureC: 62, thermalState: "nominal" } });
    const healthyPlan = distributeRenderTilesAcrossHomePool({
      jobId: "ep12-4k",
      workloadKind: "hybrid-scene-tile-render",
      manuscriptVisibility: "unpublished-private",
      tiles,
      nodes: [pc, laptop],
    });
    expect(healthyPlan.ok).toBe(true);
    const redispatched = redispatchOverheatedOrLowBatteryTiles({
      workloadKind: "hybrid-scene-tile-render",
      currentAssignments: healthyPlan.assignments,
      completedTileIds: [healthyPlan.assignments[0].tileId],
      latestNodes: [pc, makeHomeNode({ ...laptop, powerAndThermal: { onBattery: true, batteryPercent: 12, temperatureC: 90, thermalState: "critical" } })],
    });
    expect(redispatched.updatedAssignments).toHaveLength(tiles.length);
    expect(redispatched.evacuatedNodeIds).toEqual(["laptop-aux"]);

    // 5노드 초과 + 공개 에셋이라도 에러 시 Onpod 안전핀 미전환, 정상 1노드 오프라인 공개 에셋은 안전핀 허용(manuscriptExposedToCloud 실측 true)
    const fiveNodes = Array.from({ length: MAX_PERSONAL_RENDER_POOL_NODES + 1 }, (_, i) => makeHomeNode({ nodeId: `n-${i}` }));
    expect(
      distributeRenderTilesAcrossHomePool({
        jobId: "over-4",
        workloadKind: "blender-cycles-render",
        manuscriptVisibility: "public-published",
        tiles,
        nodes: fiveNodes,
        exceedsLocalWebGpuBudget: true,
        explicitOnpodBurstApproval: true,
        availableOnpodCreditKrw: 20_000,
        monthlyOnpodCreditCapKrw: 10_000,
        estimatedOnpodJobCreditKrw: 4_965,
      }).receipt.executionMode,
    ).toBe("local-webgpu");

    const publicBurst = distributeRenderTilesAcrossHomePool({
      jobId: "public-burst",
      workloadKind: "blender-cycles-render",
      manuscriptVisibility: "public-published",
      tiles,
      nodes: [makeHomeNode({ online: false })],
      exceedsLocalWebGpuBudget: true,
      explicitOnpodBurstApproval: true,
      availableOnpodCreditKrw: 20_000,
      monthlyOnpodCreditCapKrw: 10_000,
      estimatedOnpodJobCreditKrw: 4_965,
    });
    expect(publicBurst.receipt.executionMode).toBe("onpod-credit-safety-pin");
    expect(publicBurst.receipt.manuscriptExposedToCloud).toBe(true);
    expect(publicBurst.receipt.cardOverageKrw).toBe(0);

    // P2: 미공개 원고 경계 & Cloudflare KV Allowlist 가드(대소문자·약칭·미승인 저장소 전부 차단)
    expect(assertManuscriptNeverLeavesPersonalBoundary({ visibility: "unpublished-private", destination: "onpod-credit-safety-pin" }).allowed).toBe(false);
    for (const badStore of ["cloudflare-kv", "Cloudflare-KV", "kv", "redis-unapproved"]) {
      const res = guardStorageTargetAgainstCloudflareKv({ dataCategory: "session", targetStore: badStore, operation: "write" });
      expect(res.allowed, `차단 실패: ${badStore}`).toBe(false);
    }
    expect(guardStorageTargetAgainstCloudflareKv({ dataCategory: "session", targetStore: "cloudflare-kv", operation: "write" }).reason).toContain(
      String(CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT),
    );
    expect(guardStorageTargetAgainstCloudflareKv({ dataCategory: "session", targetStore: "cloudflare-kv", operation: "write" }).reason).toContain(
      String(CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS),
    );
    expect(guardStorageTargetAgainstCloudflareKv({ dataCategory: "session", targetStore: "signed-stateless-cookie", operation: "write" }).allowed).toBe(true);
  });

  it("4K 영상·대용량 바이너리·모델 가중치는 TURN 릴레이에서 즉시 차단하고 로컬 WebGPU로 폴백한다", () => {
    // 1. TURN 릴레이 경로에서는 4K 3D 뷰포트 프리뷰 스트림 자체를 비활성화하고 로컬 WebGPU 폴백
    const relayPreview = buildHardwareViewportPreviewPlan({
      supportedHardwareCodecs: ["AV1", "VP9"],
      targetWidth: 3840,
      targetHeight: 2160,
      localIceCandidateType: "srflx",
      remoteIceCandidateType: "relay",
    });
    expect(relayPreview.enabled).toBe(false);
    expect(relayPreview.bitrateKbps).toBe(0);
    expect(relayPreview.fallbackTarget).toBe("local-webgpu");

    // 2. control 채널로 위장한 4K 프레임·미디어 스트림·모델 가중치도 TURN 릴레이에서 차단
    for (const payloadKind of ["video-4k-frame", "media-stream", "model-weights"] as const) {
      const blocked = guardP2pPayloadAgainstPaidTurn({
        localCandidateType: "relay",
        remoteCandidateType: "srflx",
        channel: "control",
        payloadKind,
        payloadBytes: 4_096,
        e2eeVerified: true,
        monthlyTurnUsedGb: 100,
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.code).toBe("BLOCKED_HEAVY_MEDIA_OVER_TURN");
      expect(blocked.fallbackTarget).toBe("local-webgpu");
      expect(blocked.forceStunOnly).toBe(true);
      expect(blocked.overageCostKrw).toBe(0);
    }

    // 3. 월 TURN 사용량이 800GB(80%) 안전 상한에 도달하거나 미확인(null)이면 control 신호도 STUN/로컬로 강등
    const atCap = guardP2pPayloadAgainstPaidTurn({
      localCandidateType: "relay",
      remoteCandidateType: "host",
      channel: "control",
      payloadKind: "control-signal",
      payloadBytes: 2_048,
      e2eeVerified: true,
      monthlyTurnUsedGb: 800,
    });
    expect(atCap.allowed).toBe(false);
    expect(atCap.code).toBe("BLOCKED_TURN_MONTHLY_FREE_CAP_REACHED");
    expect(atCap.fallbackTarget).toBe("local-webgpu");

    const unknownCap = guardP2pPayloadAgainstPaidTurn({
      localCandidateType: "host",
      remoteCandidateType: "relay",
      channel: "control",
      payloadKind: "control-signal",
      payloadBytes: 2_048,
      e2eeVerified: true,
      monthlyTurnUsedGb: null,
    });
    expect(unknownCap.allowed).toBe(false);
    expect(unknownCap.code).toBe("BLOCKED_TURN_MONTHLY_FREE_CAP_REACHED");

    // 4. 무료 STUN 직결 + E2EE 검증 + 64KB 청크 분할 전송은 ₩0 승인, 64KB 초과 미분할 청크는 차단
    const directChunkOk = guardP2pPayloadAgainstPaidTurn({
      localCandidateType: "srflx",
      remoteCandidateType: "srflx",
      channel: "tiles",
      payloadKind: "tile-binary",
      payloadBytes: 512 * 1024,
      chunkBytes: 64 * 1024,
      e2eeVerified: true,
    });
    expect(directChunkOk.allowed).toBe(true);
    expect(directChunkOk.code).toBe("ALLOWED_STUN_DIRECT_P2P");
    expect(directChunkOk.overageCostKrw).toBe(0);

    const oversizedChunk = guardP2pPayloadAgainstPaidTurn({
      localCandidateType: "srflx",
      remoteCandidateType: "srflx",
      channel: "tiles",
      payloadKind: "tile-binary",
      payloadBytes: 512 * 1024,
      chunkBytes: 128 * 1024,
      e2eeVerified: true,
    });
    expect(oversizedChunk.allowed).toBe(false);
    expect(oversizedChunk.code).toBe("BLOCKED_E2EE_CHUNK_CAP_EXCEEDED");
    expect(oversizedChunk.fallbackTarget).toBe("local-webgpu");
  });
});
