import { describe, expect, it } from "vitest";

import {
  CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE,
  CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS,
  CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT,
  HOME_P2P_DUAL_CHANNELS,
  MAX_PERSONAL_RENDER_POOL_NODES,
  REQUIRED_RANGE_ACCEPT_ENCODING,
  SQLITE_DEFAULT_PAGE_SIZE,
  SqliteRangePageLruCache,
  assertIdentityEncodingForRangeResponse,
  assertManuscriptNeverLeavesPersonalBoundary,
  buildHardwareViewportPreviewPlan,
  buildR2RangeRequestHeaders,
  decodeHomePeerQrPairingPayload,
  decryptP2pPayloadAesGcm,
  deriveHomePeerAesGcmKey,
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
  guardStorageTargetAgainstCloudflareKv,
  negotiateCompressionDictionary,
  normalizeAndEscapeFts5Query,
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

function makeSqliteHeader(pageSize = 4096): Uint8Array {
  const bytes = new Uint8Array(100);
  const magic = new TextEncoder().encode("SQLite format 3\0");
  bytes.set(magic, 0);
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
    iceCandidateType: "host",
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
    cpu: {
      logicalCores: 16,
      supportsWasm64Simd: true,
      freeMemoryMb: 24576,
    },
    powerAndThermal: {
      onBattery: false,
      batteryPercent: 100,
      temperatureC: 58,
      thermalState: "nominal",
    },
    ...overrides,
  };
}

describe("1. RFC 9842 Compression Dictionary Transport", () => {
  it("Use-As-Dictionary 및 Available-Dictionary 헤더를 직렬화·파싱하고 비정상 입력을 거부한다", () => {
    const useAs = formatUseAsDictionaryHeader({
      match: "/assets/*",
      matchDest: ["script", "fetch"],
      id: "studio-core-2026-12",
    });
    expect(useAs).toBe('match="/assets/*", match-dest=("script" "fetch"), id="studio-core-2026-12", type="raw"');

    const parsed = parseUseAsDictionaryHeader(useAs);
    expect(parsed.ok).toBe(true);
    expect(parsed.match).toBe("/assets/*");
    expect(parsed.matchDest).toEqual(["script", "fetch"]);
    expect(parsed.id).toBe("studio-core-2026-12");

    const avail = formatAvailableDictionaryHeader(SAMPLE_SHA256_BASE64);
    expect(avail).toBe(`:${SAMPLE_SHA256_BASE64}:`);
    expect(parseAvailableDictionaryHeader(avail).ok).toBe(true);
    expect(parseAvailableDictionaryHeader("not-byte-seq").ok).toBe(false);
    expect(() => formatAvailableDictionaryHeader("short==")).toThrow();
    expect(() => formatUseAsDictionaryHeader({ match: "assets/no-leading-slash" })).toThrow();
  });

  it("Chrome/Edge 130+와 Cloudflare Free passthrough에서는 dcb/dcz를 협상하고 Safari/Firefox/구형 브라우저는 일반 Brotli로 폴백한다", () => {
    const dictionaries = [
      {
        id: "studio-dict-1",
        sha256Base64: SAMPLE_SHA256_BASE64,
        match: "/assets/*",
        matchDest: ["script", "fetch"] as const,
        encodings: ["dcb", "dcz"] as const,
      },
    ];

    const chromeNegotiated = negotiateCompressionDictionary({
      requestPath: "/assets/studio-canvas.js",
      requestDest: "script",
      acceptEncoding: "gzip, deflate, br, zstd, dcb, dcz",
      availableDictionaryHeader: `:${SAMPLE_SHA256_BASE64}:`,
      userAgent: "Mozilla/5.0 Chrome/134.0.0.0 Safari/537.36",
      cloudflareSharedDictionaryMode: CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE,
      dictionaries,
    });
    expect(chromeNegotiated.usedSharedDictionary).toBe(true);
    expect(chromeNegotiated.selectedEncoding).toBe("dcb");
    expect(chromeNegotiated.responseHeaders.Vary).toBe("Accept-Encoding, Available-Dictionary");

    const safariFallback = negotiateCompressionDictionary({
      requestPath: "/assets/studio-canvas.js",
      requestDest: "script",
      acceptEncoding: "gzip, deflate, br",
      availableDictionaryHeader: `:${SAMPLE_SHA256_BASE64}:`,
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15",
      dictionaries,
    });
    expect(safariFallback.usedSharedDictionary).toBe(false);
    expect(safariFallback.selectedEncoding).toBe("br");

    const firefoxSupport = detectRfc9842BrowserSupport({
      userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
      acceptEncoding: "gzip, deflate, br, zstd",
    });
    expect(firefoxSupport.supported).toBe(false);
    expect(firefoxSupport.fallbackEncoding).toBe("br");

    const oldChromeSupport = detectRfc9842BrowserSupport({
      userAgent: "Mozilla/5.0 Chrome/129.0.0.0 Safari/537.36",
      acceptEncoding: "gzip, deflate, br, dcb",
    });
    expect(oldChromeSupport.supported).toBe(false);
    expect(oldChromeSupport.fallbackEncoding).toBe("br");
  });

  it("Vary 캐시 키 누락으로 인한 CDN 캐시 오염을 탐지하고 델타 절감률과 ₩0 비용을 계산한다", () => {
    const poisoned = validateDictionaryCacheHeaders({
      contentEncoding: "dcb",
      vary: "Accept-Encoding",
      cacheControl: "public, max-age=3600",
    });
    expect(poisoned.ok).toBe(false);
    expect(poisoned.cachePoisoningRisk).toBe(true);
    expect(poisoned.issues.some((i) => i.includes("Available-Dictionary"))).toBe(true);
    expect(poisoned.issues.some((i) => i.includes("no-transform"))).toBe(true);

    const safe = validateDictionaryCacheHeaders({
      contentEncoding: "dcb",
      vary: "Accept-Encoding, Available-Dictionary",
      cacheControl: "public, max-age=31536000, immutable, no-transform",
      cloudflareSharedDictionaryMode: "passthrough",
    });
    expect(safe.ok).toBe(true);
    expect(safe.cachePoisoningRisk).toBe(false);

    const savings = estimateDictionaryDeltaSavings({
      rawBytes: 1_200_000,
      regularBrotliBytes: 320_000,
      dictionaryCompressedBytes: 56_000,
      monthlyRepeatUpdates: 10_000,
    });
    expect(savings.savingsOverBrotliPercent).toBe(82.5);
    expect(savings.meetsTarget60To90Range).toBe(true);
    expect(savings.extraInfraCostKrw).toBe(0);
    expect(savings.monthlySavedMegabytes).toBeGreaterThan(2500);
  });
});

describe("2. R2 HTTP-Range SQLite FTS5 Zero-Compute Search", () => {
  it("4096바이트 페이지 정렬과 SQLite 3 매직 헤더를 검증한다", () => {
    const valid = validatePageAlignedSqliteDatabase({
      totalBytes: SQLITE_DEFAULT_PAGE_SIZE * 128,
      pageSize: 4096,
      headerBytes: makeSqliteHeader(4096),
    });
    expect(valid.ok).toBe(true);
    expect(valid.totalPages).toBe(128);
    expect(valid.headerVerified).toBe(true);

    const unaligned = validatePageAlignedSqliteDatabase({
      totalBytes: 4096 * 10 + 13,
      pageSize: 4096,
    });
    expect(unaligned.ok).toBe(false);

    const badMagic = validatePageAlignedSqliteDatabase({
      totalBytes: 4096 * 4,
      pageSize: 4096,
      headerBytes: new Uint8Array(100),
    });
    expect(badMagic.ok).toBe(false);
  });

  it("Accept-Encoding: identity를 강제하고 압축 응답으로 인한 바이트 오프셋 깨짐을 차단한다", () => {
    const reqHeaders = buildR2RangeRequestHeaders({ startByte: 0, endByte: 4095 });
    expect(reqHeaders.Range).toBe("bytes=0-4095");
    expect(reqHeaders["Accept-Encoding"]).toBe(REQUIRED_RANGE_ACCEPT_ENCODING);

    expect(() =>
      buildR2RangeRequestHeaders({ startByte: 0, endByte: 4095, requestedAcceptEncoding: "gzip, br" }),
    ).toThrow(/identity/u);

    const compressedResp = assertIdentityEncodingForRangeResponse({
      status: 206,
      expectedStartByte: 4096,
      expectedEndByte: 8191,
      expectedTotalBytes: 4096 * 64,
      contentEncoding: "br",
      contentRange: `bytes 4096-8191/${4096 * 64}`,
      actualBodyBytes: 4096,
    });
    expect(compressedResp.ok).toBe(false);
    expect(compressedResp.errorCode).toBe("ENCODING_MISMATCH_BYTE_OFFSET_CORRUPTION");

    const okResp = assertIdentityEncodingForRangeResponse({
      status: 206,
      expectedStartByte: 4096,
      expectedEndByte: 8191,
      expectedTotalBytes: 4096 * 64,
      contentEncoding: "identity",
      contentRange: `bytes 4096-8191/${4096 * 64}`,
      actualBodyBytes: 4096,
    });
    expect(okResp.ok).toBe(true);
  });

  it("한국어/영어 FTS5 구문·접두사 쿼리를 안전 정규화하고 SQL/FTS5 인젝션을 차단한다", () => {
    const koQuery = normalizeAndEscapeFts5Query('"마법 학교" 배경* brush*');
    expect(koQuery.ok).toBe(true);
    expect(koQuery.phraseTokens).toEqual(["마법 학교"]);
    expect(koQuery.prefixTokens).toEqual(["배경*", "brush*"]);
    expect(koQuery.fts5MatchExpression).toBe('"마법 학교" "배경"* "brush"*');

    const injectionCases = [
      "배경; DROP TABLE catalog;",
      "웹툰 -- comment",
      "scene /* block */",
      "brush UNION SELECT sql FROM sqlite_master",
      "secret_column:password",
      'unbalanced "quote',
      "a*",
      "배경 OR 마법",
      "NEAR(학교, 교실)",
    ];
    for (const bad of injectionCases) {
      expect(normalizeAndEscapeFts5Query(bad).ok, `차단 실패: ${bad}`).toBe(false);
    }
  });

  it("B-Tree 인접 페이지를 병합해 Range 요청을 최소화하고 LRU 캐시와 서버리스 비용 0원을 증명한다", () => {
    const dbOptions = {
      databaseUrl: "https://assets.toonstudio.cloud/search/catalog-fts5.sqlite",
      totalBytes: 4096 * 256,
      pageSize: 4096,
      maxCoalescedPages: 4,
    };

    const plan = planSqliteBTreeRangeRequests([1, 12, 13, 14, 90], dbOptions);
    expect(plan.ok).toBe(true);
    expect(plan.requests).toHaveLength(3);
    expect(plan.requests[0].headers.Range).toBe("bytes=0-4095");
    expect(plan.requests[1].headers.Range).toBe("bytes=45056-57343");
    expect(plan.requests[2].headers.Range).toBe("bytes=364544-368639");

    const cache = new SqliteRangePageLruCache({ maxPages: 3, pageSize: 4096 });
    cache.put(1, new Uint8Array(4096));
    cache.put(12, new Uint8Array(4096));
    cache.put(13, new Uint8Array(4096));
    // 1번을 재접근 후 99번을 넣으면 LRU인 12번이 축출된다.
    expect(cache.get(1)).toBeDefined();
    cache.put(99, new Uint8Array(4096));
    expect(cache.has(12)).toBe(false);
    expect(cache.has(1)).toBe(true);

    const searchPass = cache.planMissingPages([1, 13, 42, 43], dbOptions);
    expect(searchPass.hitPages).toEqual([1, 13]);
    expect(searchPass.missPages).toEqual([42, 43]);
    expect(searchPass.plan.requests).toHaveLength(1);
    expect(searchPass.metrics.fetchedBytes).toBe(8192);
    expect(searchPass.metrics.withinTarget4To16KbBudget).toBe(true);
    expect(searchPass.metrics.workerInvocations).toBe(0);
    expect(searchPass.metrics.postgresReads).toBe(0);
    expect(searchPass.metrics.d1Reads).toBe(0);
    expect(searchPass.metrics.r2EgressCostKrw).toBe(0);
    expect(searchPass.metrics.externalSearchFeeKrw).toBe(0);
  });
});

describe("3. 개인 홈 CPU+GPU 암호화 WebRTC P2P 원격 렌더 팜 · 3단계 무마찰 페어링 · KV 금지 가드", () => {
  it("ECDH P-256 + HKDF-SHA256 + 6자리 SAS + AES-256-GCM 실제 종단간 암호화 및 변조 차단을 검증한다", async () => {
    const ipadKeys = await generateHomePeerEcdhKeyPair();
    const desktopKeys = await generateHomePeerEcdhKeyPair();
    const nonce = "0123456789abcdef0123456789abcdef";

    const sasFromIpad = await deriveSixDigitSasCode({
      localPublicKeyRaw: ipadKeys.publicKeyRaw,
      remotePublicKeyRaw: desktopKeys.publicKeyRaw,
      sessionNonceHex: nonce,
    });
    const sasFromDesktop = await deriveSixDigitSasCode({
      localPublicKeyRaw: desktopKeys.publicKeyRaw,
      remotePublicKeyRaw: ipadKeys.publicKeyRaw,
      sessionNonceHex: nonce,
    });
    expect(sasFromIpad).toMatch(/^\d{3}-\d{3}$/u);
    expect(sasFromIpad).toBe(sasFromDesktop);
    expect(verifySixDigitSasHandshake(sasFromIpad, sasFromDesktop)).toBe(true);
    expect(verifySixDigitSasHandshake(sasFromIpad, "000-001")).toBe(false);

    const qr = encodeHomePeerQrPairingPayload({
      sessionId: "sess-home-01",
      issuerDeviceId: "desktop-rtx-4090",
      trustScope: "nda-authorized-teammate",
      publicKeyBase64Url: desktopKeys.publicKeyBase64Url,
      sessionNonceHex: nonce,
      nowMs: 1_700_000_000_000,
      ttlMs: 120_000,
    });
    const decoded = decodeHomePeerQrPairingPayload(qr.qrUri, { nowMs: 1_700_000_010_000 });
    expect(decoded.ok).toBe(true);
    expect(decoded.payload?.trustScope).toBe("nda-authorized-teammate");
    const expired = decodeHomePeerQrPairingPayload(qr.qrUri, { nowMs: 1_700_000_200_000 });
    expect(expired.ok).toBe(false);

    const keyA = await deriveHomePeerAesGcmKey({
      localPrivateKey: ipadKeys.privateKey,
      remotePublicKeyRaw: desktopKeys.publicKeyRaw,
      sessionId: "sess-home-01",
      sessionNonceHex: nonce,
    });
    const keyB = await deriveHomePeerAesGcmKey({
      localPrivateKey: desktopKeys.privateKey,
      remotePublicKeyRaw: ipadKeys.publicKeyRaw,
      sessionId: "sess-home-01",
      sessionNonceHex: nonce,
    });

    const secretFrame = new TextEncoder().encode("unpublished-episode-12-4k-tile-header");
    const envelope = await encryptP2pPayloadAesGcm(keyA, secretFrame, "job:ep12:tile:0");
    const decrypted = await decryptP2pPayloadAesGcm(keyB, envelope, "job:ep12:tile:0");
    expect(new TextDecoder().decode(decrypted)).toBe("unpublished-episode-12-4k-tile-header");

    await expect(decryptP2pPayloadAesGcm(keyB, envelope, "job:ep12:tile:tampered")).rejects.toThrow();
  });

  it("듀얼 DataChannel, FastCDC 델타 청킹, 64KB 청크 SHA-256 무결성 및 AV1→VP9→H.264 프리뷰를 검증한다", async () => {
    expect(HOME_P2P_DUAL_CHANNELS.control.ordered).toBe(true);
    expect(HOME_P2P_DUAL_CHANNELS.control.reliable).toBe(true);
    expect(HOME_P2P_DUAL_CHANNELS.tiles.ordered).toBe(false);
    expect(HOME_P2P_DUAL_CHANNELS.tiles.maxChunkBytes).toBe(65_536);

    // FastCDC 델타: 96KB 중 앞 16KB만 수정 시 나머지 청크가 재사용되어 전송량이 대폭 절감된다.
    const prevBuf = new Uint8Array(96 * 1024);
    for (let i = 0; i < prevBuf.length; i += 1) prevBuf[i] = (i * 31 + (i >> 8)) & 0xff;
    const nextBuf = new Uint8Array(prevBuf);
    nextBuf.fill(0xaa, 0, 2048);

    const delta = await planFastCdcDeltaChunks(prevBuf, nextBuf);
    expect(delta.reusedChunksCount).toBeGreaterThan(0);
    expect(delta.bytesToTransmit).toBeLessThan(nextBuf.byteLength);
    expect(delta.deltaSavingsPercent).toBeGreaterThan(30);

    // 64KB 청크 분할·재조립 및 1비트 변조 탐지
    const bundle = await splitPayloadIntoVerifiedTileChunks("tile-4k-1", nextBuf);
    expect(bundle.chunks.length).toBe(2);
    const intact = await verifyAndReassembleTileChunks(bundle.chunks, bundle.totalSha256Hex);
    expect(intact.ok).toBe(true);
    expect(intact.payload?.byteLength).toBe(nextBuf.byteLength);

    const corruptedChunkPayload = new Uint8Array(bundle.chunks[1].payload);
    corruptedChunkPayload[10] ^= 0x01;
    const tamperedChunks = [
      bundle.chunks[0],
      { ...bundle.chunks[1], payload: corruptedChunkPayload },
    ];
    const tamperedResult = await verifyAndReassembleTileChunks(tamperedChunks, bundle.totalSha256Hex);
    expect(tamperedResult.ok).toBe(false);
    expect(tamperedResult.corruptedChunkIndexes).toEqual([1]);

    // AV1 -> VP9 -> H.264 하드웨어 프리뷰 협상
    const av1Plan = buildHardwareViewportPreviewPlan({
      supportedHardwareCodecs: ["H.264", "VP9", "AV1"],
      targetWidth: 1920,
      targetHeight: 1080,
      targetFps: 60,
    });
    expect(av1Plan.selectedCodec).toBe("AV1");
    expect(av1Plan.hardwareAccelerated).toBe(true);

    const swFallback = buildHardwareViewportPreviewPlan({
      supportedHardwareCodecs: [],
      supportedSoftwareCodecs: ["VP9", "H.264"],
      targetWidth: 3840,
      targetHeight: 2160,
      targetFps: 60,
    });
    expect(swFallback.hardwareAccelerated).toBe(false);
    expect(swFallback.selectedCodec).toBe("VP9");
    expect(swFallback.fps).toBe(30);
  });

  it("3단계 무마찰 페어링(동일 계정 원클릭 DO Presence · 10초 QR+SAS · LAN 1~3ms 직결 + Wake Lock 안내)을 검증한다", () => {
    const oneClickLan = planEffortlessHomePairing({
      localAccountId: "creator-hana",
      targetPeerScope: "same-account-device",
      presenceDevices: [
        {
          deviceId: "pc-seoul-home",
          accountId: "creator-hana",
          displayName: "작업실 메인 데스크톱",
          online: true,
          sameLanSubnet: true,
          lastSeenAgeMs: 900,
        },
      ],
      wakeLockApiAvailable: true,
    });
    expect(oneClickLan.stage).toBe("same-account-one-click");
    expect(oneClickLan.requiredUserClicks).toBe(1);
    expect(oneClickLan.requiresPortForwardingOrIpInput).toBe(false);
    expect(oneClickLan.lanDirectEligible).toBe(true);
    expect(oneClickLan.stunRoundTripRequired).toBe(false);
    expect(oneClickLan.estimatedLatencyMs).toBeLessThanOrEqual(3);
    expect(oneClickLan.wakeLockGuidance.apiCall).toBe("navigator.wakeLock.request('screen')");

    const teammateQr = planEffortlessHomePairing({
      localAccountId: "creator-hana",
      targetPeerScope: "nda-authorized-teammate",
      presenceDevices: [],
      sameLanDetected: false,
      wakeLockApiAvailable: false,
    });
    expect(teammateQr.stage).toBe("qr-sas-10s-pairing");
    expect(teammateQr.estimatedSetupSeconds).toBe(10);
    expect(teammateQr.requiresSasConfirmation).toBe(true);
    expect(teammateQr.stunRoundTripRequired).toBe(true);
    expect(teammateQr.wakeLockGuidance.apiCall).toBe("manual-power-setting-fallback");
  });

  it("최대 4노드 CPU+GPU 통합 분배, 배터리/발열/VRAM 자동 작업 이관, TURN 릴레이 폭주 0원 차단 및 정직한 폴백 영수증을 검증한다", () => {
    // TURN 릴레이 대용량 타일 전송 차단 & 소용량 control만 제한 허용
    const blockedTurnTiles = evaluateIcePathZeroOveragePolicy({
      iceCandidateType: "relay",
      channel: "tiles",
      payloadBytes: 65_536,
    });
    expect(blockedTurnTiles.allowed).toBe(false);
    expect(blockedTurnTiles.code).toBe("BLOCKED_LARGE_RENDER_OVER_TURN");
    expect(blockedTurnTiles.turnBytesConsumed).toBe(0);
    expect(blockedTurnTiles.overageCostKrw).toBe(0);

    const allowedTurnControl = evaluateIcePathZeroOveragePolicy({
      iceCandidateType: "relay",
      channel: "control",
      payloadBytes: 512,
    });
    expect(allowedTurnControl.allowed).toBe(true);
    expect(allowedTurnControl.code).toBe("ALLOWED_CONTROL_ONLY_OVER_TURN");

    const desktopGpu = makeHomeNode({ nodeId: "desktop-gpu", label: "메인 PC" });
    const macCpu = makeHomeNode({
      nodeId: "mac-studio",
      deviceClass: "mac-studio",
      gpu: {
        availableVramMb: 8192,
        totalVramMb: 16384,
        vramUtilizationRatio: 0.4,
        tflops: 18,
        supportsWebGpu: true,
        supportsBlenderCycles: true,
        supportsOnnx: true,
      },
      cpu: { logicalCores: 24, supportsWasm64Simd: true, freeMemoryMb: 49152 },
    });
    const laptopAux = makeHomeNode({
      nodeId: "laptop-aux",
      deviceClass: "laptop",
      iceCandidateType: "srflx",
      rttMs: 14,
      powerAndThermal: { onBattery: true, batteryPercent: 68, temperatureC: 65, thermalState: "nominal" },
    });
    const turnOnlyNode = makeHomeNode({ nodeId: "turn-only-node", iceCandidateType: "relay" });

    // GPU vs CPU 점수 차별화 확인
    expect(scoreHomePoolNodeForWorkload(desktopGpu, "blender-cycles-render").weightedScore).toBeGreaterThan(
      scoreHomePoolNodeForWorkload(macCpu, "blender-cycles-render").weightedScore,
    );
    expect(scoreHomePoolNodeForWorkload(macCpu, "wasm64-raster-composite").weightedScore).toBeGreaterThan(
      scoreHomePoolNodeForWorkload(desktopGpu, "wasm64-raster-composite").weightedScore,
    );

    const tiles = Array.from({ length: 8 }, (_, idx) => ({
      tileId: `tile-${idx}`,
      estimatedPayloadBytes: 256 * 1024,
    }));

    const plan = distributeRenderTilesAcrossHomePool({
      jobId: "ep12-4k-render",
      workloadKind: "hybrid-scene-tile-render",
      manuscriptVisibility: "unpublished-private",
      tiles,
      nodes: [desktopGpu, macCpu, laptopAux, turnOnlyNode],
    });
    expect(plan.ok).toBe(true);
    expect(plan.activeHomeNodeIds).toEqual(["desktop-gpu", "mac-studio", "laptop-aux"]);
    expect(plan.activeHomeNodeIds).not.toContain("turn-only-node");
    expect(plan.receipt.executionMode).toBe("home-p2p-pool");
    expect(plan.receipt.turnBytesConsumed).toBe(0);
    expect(plan.receipt.cardOverageKrw).toBe(0);
    expect(plan.receipt.manuscriptExposedToCloud).toBe(false);

    // 5노드 초과 상한 위반 탐지
    const overLimit = distributeRenderTilesAcrossHomePool({
      jobId: "over-limit",
      workloadKind: "npr-3d-pass",
      manuscriptVisibility: "unpublished-private",
      tiles,
      nodes: [desktopGpu, macCpu, laptopAux, turnOnlyNode, makeHomeNode({ nodeId: "fifth-node" })],
    });
    expect(overLimit.ok).toBe(false);
    expect(overLimit.blockedErrors[0]).toContain(String(MAX_PERSONAL_RENDER_POOL_NODES));

    // 실행 중 노트북 배터리 15% + 발열 89℃ -> 미완료 타일만 건강한 노드로 자동 이관(re-dispatch)
    const heatedLaptop = makeHomeNode({
      ...laptopAux,
      powerAndThermal: { onBattery: true, batteryPercent: 15, temperatureC: 89, thermalState: "critical" },
    });
    const laptopTileIds = plan.assignments
      .filter((a) => a.nodeId === "laptop-aux")
      .map((a) => a.tileId);
    expect(laptopTileIds.length).toBeGreaterThan(0);

    const redispatched = redispatchOverheatedOrLowBatteryTiles({
      workloadKind: "hybrid-scene-tile-render",
      currentAssignments: plan.assignments,
      completedTileIds: [plan.assignments[0].tileId],
      latestNodes: [desktopGpu, macCpu, heatedLaptop],
    });
    expect(redispatched.evacuatedNodeIds).toEqual(["laptop-aux"]);
    expect(redispatched.preservedCompletedTileIds).toEqual([plan.assignments[0].tileId]);
    expect(
      redispatched.updatedAssignments.filter((a) => a.tileId !== plan.assignments[0].tileId && a.nodeId === "laptop-aux"),
    ).toHaveLength(0);

    // 전원 대칭 NAT(TURN) 또는 오프라인 -> 미공개 원고는 로컬 WebGPU 즉시 폴백(카드 과금 ₩0)
    const offlineFallback = distributeRenderTilesAcrossHomePool({
      jobId: "offline-fallback",
      workloadKind: "npr-3d-pass",
      manuscriptVisibility: "unpublished-private",
      tiles,
      nodes: [turnOnlyNode],
      exceedsLocalWebGpuBudget: true,
      explicitOnpodBurstApproval: true,
      availableOnpodCreditKrw: 20_000,
      monthlyOnpodCreditCapKrw: 10_000,
      estimatedOnpodJobCreditKrw: 2_500,
    });
    expect(offlineFallback.receipt.executionMode).toBe("local-webgpu");
    expect(offlineFallback.receipt.cardOverageKrw).toBe(0);
    expect(offlineFallback.receipt.manuscriptExposedToCloud).toBe(false);

    // 공개 에셋 + 초고부하 예외 + 명시 승인 + 월 상한 캡 내 보유 크레딧 -> Onpod 크레딧 안전핀 영수증
    const creditSafetyPin = distributeRenderTilesAcrossHomePool({
      jobId: "public-heavy-burst",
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
    expect(creditSafetyPin.receipt.executionMode).toBe("onpod-credit-safety-pin");
    expect(creditSafetyPin.receipt.cardOverageKrw).toBe(0);
    expect(creditSafetyPin.receipt.onpodCreditEstimatedKrw).toBe(4_965);
    expect(creditSafetyPin.receipt.onpodCreditCapEnforced).toBe(true);
  });

  it("미공개 원고의 외부 클라우드 전송과 Cloudflare Workers KV 세션/설정 쓰기를 fail-closed 차단한다", () => {
    const blockedCloud = assertManuscriptNeverLeavesPersonalBoundary({
      visibility: "unpublished-private",
      destination: "cloud-gpu",
    });
    expect(blockedCloud.allowed).toBe(false);
    expect(blockedCloud.code).toBe("MANUSCRIPT_CLOUD_EXFILTRATION_BLOCKED");

    const allowedHome = assertManuscriptNeverLeavesPersonalBoundary({
      visibility: "unpublished-private",
      destination: "home-gpu-p2p",
      e2eeAndSasVerified: true,
    });
    expect(allowedHome.allowed).toBe(true);

    for (const category of ["session", "user-settings", "draft-autosave", "studio-preferences"] as const) {
      const blockedKv = guardStorageTargetAgainstCloudflareKv({
        dataCategory: category,
        targetStore: "cloudflare-kv",
        operation: "write",
      });
      expect(blockedKv.allowed).toBe(false);
      expect(blockedKv.code).toBe("FORBIDDEN_CLOUDFLARE_KV_SESSION_OR_SETTINGS_WRITE");
      expect(blockedKv.reason).toContain(String(CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT));
      expect(blockedKv.reason).toContain(String(CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS));
      expect(blockedKv.recommendedStores).toEqual([
        "opfs-indexeddb",
        "signed-stateless-cookie",
        "onpod-pg17-explicit",
      ]);
    }

    expect(
      guardStorageTargetAgainstCloudflareKv({
        dataCategory: "studio-preferences",
        targetStore: "opfs-indexeddb",
        operation: "write",
      }).allowed,
    ).toBe(true);
    expect(
      guardStorageTargetAgainstCloudflareKv({
        dataCategory: "session",
        targetStore: "signed-stateless-cookie",
        operation: "write",
      }).allowed,
    ).toBe(true);
    expect(
      guardStorageTargetAgainstCloudflareKv({
        dataCategory: "user-settings",
        targetStore: "onpod-pg17-explicit",
        operation: "write",
      }).allowed,
    ).toBe(true);
  });
});
