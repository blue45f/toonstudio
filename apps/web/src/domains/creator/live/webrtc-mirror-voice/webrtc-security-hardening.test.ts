// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  QR_PAIRING_MAX_TTL_MS,
  QR_PAIRING_PROTOCOL_PREFIX,
  STYLUS_MAX_FORWARD_SEQ_JUMP,
  createStylusStreamFilter,
  decodeWebRtcQrPairingOffer,
  encodeStylusDatagram,
  encodeWebRtcQrPairingOffer,
  findSafeBalloonSlot,
  hmacSha256Hex,
  ingestStylusDatagram,
  packVectorStrokeBroadcastChunk,
  resetStylusStreamFilter,
  sha256Hex,
  unpackVectorStrokeBroadcastChunk,
  type StylusDatagramPacket,
  type WebRtcQrPairingOfferInput,
  type WebRtcQrPairingPayload,
} from "./index";

afterEach(() => {
  vi.unstubAllGlobals();
});

const SECRET = "toonstudio-fable52-security-secret";
const NOW_MS = 1_764_576_000_000;

function makeOfferInput(overrides?: Partial<WebRtcQrPairingOfferInput>): WebRtcQrPairingOfferInput {
  return {
    sessionId: "sess-sec-01",
    hostPeerId: "host-desktop",
    roomCode: "TS-9001",
    sdpFingerprint: "sha-256:11:22:33:44:55:66:77:88",
    iceCandidatesSummary: ["host:udp:lan", "srflx:udp:direct"],
    issuedAtMs: NOW_MS,
    ttlMs: 120_000,
    hostDeviceName: "Mac Studio",
    initialOrientation: "portrait",
    ...overrides,
  };
}

function encodeRawQrToken(payload: Record<string, unknown>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return `${QR_PAIRING_PROTOCOL_PREFIX}.${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")}`;
}

function makeStylus(overrides?: Partial<StylusDatagramPacket>): StylusDatagramPacket {
  return {
    seq: 1, timestampMs: 1000, phase: "move", isEraserEnd: false, pointerId: 7,
    xNorm: 0.5, yNorm: 0.5, pressure: 0.5, tiltXDeg: 0, tiltYDeg: 0, barrelRollDeg: 0,
    ...overrides,
  };
}

describe("[P1-1] QR 검증 빈 비밀값·NaN 시각·안전정수·TTL 상한 Fail-Open 차단", () => {
  it("빈 문자열 또는 공백 signingSecret은 검증 시작 시 즉시 거부한다", () => {
    const { encodedOffer } = encodeWebRtcQrPairingOffer(makeOfferInput(), SECRET);
    for (const badSecret of ["", "   ", "\t\n"]) {
      const res = decodeWebRtcQrPairingOffer(encodedOffer, badSecret, NOW_MS + 1_000);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.reason).toBe("invalid-secret");
    }
  });

  it("nowMs가 NaN, Infinity, -Infinity이면 만료 우회 없이 즉시 거부한다", () => {
    const { encodedOffer } = encodeWebRtcQrPairingOffer(makeOfferInput(), SECRET);
    for (const badNow of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const res = decodeWebRtcQrPairingOffer(encodedOffer, SECRET, badNow);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.reason).toBe("invalid-timestamp");
    }
  });

  it("issuedAtMs/expiresAtMs가 SafeInteger가 아닌 소수·초과 정수는 차단한다", () => {
    const { payload } = encodeWebRtcQrPairingOffer(makeOfferInput(), SECRET);
    const floatToken = encodeRawQrToken({ ...payload, issuedAtMs: NOW_MS + 0.5 });
    const resFloat = decodeWebRtcQrPairingOffer(floatToken, SECRET, NOW_MS + 1_000);
    expect(resFloat.ok).toBe(false);
    if (!resFloat.ok) expect(resFloat.reason).toBe("invalid-fields");

    const unsafeToken = encodeRawQrToken({
      ...payload,
      issuedAtMs: Number.MAX_SAFE_INTEGER + 16,
      expiresAtMs: Number.MAX_SAFE_INTEGER + 60_000,
    });
    const resUnsafe = decodeWebRtcQrPairingOffer(unsafeToken, SECRET, Number.MAX_SAFE_INTEGER + 30);
    expect(resUnsafe.ok).toBe(false);
    if (!resUnsafe.ok) expect(resUnsafe.reason).toBe("invalid-fields");
  });

  it("TTL이 QR_PAIRING_MAX_TTL_MS를 초과하는 위조 페이로드는 MAC이 맞아도 차단한다", () => {
    const { payload } = encodeWebRtcQrPairingOffer(makeOfferInput(), SECRET);
    const overTtlPayload: Omit<WebRtcQrPairingPayload, "macHex"> = {
      ...payload,
      expiresAtMs: payload.issuedAtMs + QR_PAIRING_MAX_TTL_MS + 1,
    };
    const canonical = JSON.stringify([
      "toonstudio-qr-v1",
      overTtlPayload.version,
      overTtlPayload.sessionId,
      overTtlPayload.hostPeerId,
      overTtlPayload.roomCode,
      overTtlPayload.sdpFingerprint,
      overTtlPayload.iceCandidatesSummary,
      overTtlPayload.issuedAtMs,
      overTtlPayload.expiresAtMs,
      overTtlPayload.nonceHex,
      overTtlPayload.hostDeviceName,
      overTtlPayload.initialOrientation,
    ]);
    const token = encodeRawQrToken({ ...overTtlPayload, macHex: hmacSha256Hex(SECRET, canonical) });
    const res = decodeWebRtcQrPairingOffer(token, SECRET, NOW_MS + 1_000);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe("invalid-fields");
  });
});

describe("[P1-2] QR MAC 정규화 JSON 직렬화 및 구분자 주입 차단", () => {
  it("파이프(|) 경계 이동 주입(a|b + c vs a + b|c)이 서로 다른 MAC을 생성하고 교차 검증을 차단한다", () => {
    const fixedNonce = "0123456789abcdef0123456789abcdef";
    const offerA = encodeWebRtcQrPairingOffer(
      makeOfferInput({ sessionId: "a|b", hostPeerId: "c", nonceHexOverride: fixedNonce }),
      SECRET,
    );
    const offerB = encodeWebRtcQrPairingOffer(
      makeOfferInput({ sessionId: "a", hostPeerId: "b|c", nonceHexOverride: fixedNonce }),
      SECRET,
    );
    expect(offerA.payload.macHex).not.toBe(offerB.payload.macHex);

    const transplanted = encodeRawQrToken({ ...offerB.payload, macHex: offerA.payload.macHex });
    const decoded = decodeWebRtcQrPairingOffer(transplanted, SECRET, NOW_MS + 1_000);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toBe("tampered-signature");
  });

  it("iceCandidatesSummary 쉼표(,) 경계 주입([a,b] vs [a, b])이 서로 다른 MAC을 생성한다", () => {
    const fixedNonce = "abcdef0123456789abcdef0123456789";
    const offerA = encodeWebRtcQrPairingOffer(
      makeOfferInput({ iceCandidatesSummary: ["host:a,srflx:b"], nonceHexOverride: fixedNonce }),
      SECRET,
    );
    const offerB = encodeWebRtcQrPairingOffer(
      makeOfferInput({ iceCandidatesSummary: ["host:a", "srflx:b"], nonceHexOverride: fixedNonce }),
      SECRET,
    );
    expect(offerA.payload.macHex).not.toBe(offerB.payload.macHex);

    const transplanted = encodeRawQrToken({ ...offerB.payload, macHex: offerA.payload.macHex });
    const decoded = decodeWebRtcQrPairingOffer(transplanted, SECRET, NOW_MS + 1_000);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toBe("tampered-signature");
  });
});

describe("[P1-3] QR 128비트 CSPRNG 논스 엔트로피 및 소비 논스 Replay 차단", () => {
  it("동일 입력으로 연속 발급 시 공개 필드 해시가 아닌 고유한 128비트 CSPRNG 논스를 생성한다", () => {
    const input = makeOfferInput();
    const first = encodeWebRtcQrPairingOffer(input, SECRET);
    const second = encodeWebRtcQrPairingOffer(input, SECRET);
    const publicHashPrefix = sha256Hex(`${input.sessionId}:${input.hostPeerId}:${input.roomCode}:${input.issuedAtMs}`).slice(0, 32);

    expect(first.payload.nonceHex).toMatch(/^[0-9a-f]{32}$/);
    expect(second.payload.nonceHex).toMatch(/^[0-9a-f]{32}$/);
    expect(first.payload.nonceHex).not.toBe(second.payload.nonceHex);
    expect(first.payload.nonceHex).not.toBe(publicHashPrefix);
  });

  it("nonceHexOverride가 유효하지 않으면 fail-closed로 예외를 발생시킨다", () => {
    expect(() =>
      encodeWebRtcQrPairingOffer(makeOfferInput({ nonceHexOverride: "not-hex!" }), SECRET),
    ).toThrow();
  });

  it("crypto.getRandomValues 미지원 환경에서는 취약 폴백 없이 예외를 던진다", () => {
    vi.stubGlobal("crypto", undefined);
    expect(() => encodeWebRtcQrPairingOffer(makeOfferInput(), SECRET)).toThrow(/CSPRNG/);
  });

  it("consumedNonces 저장소가 전달되면 동일 QR 오퍼의 재사용(Replay)을 차단하고 만료 항목을 정리한다", () => {
    const consumedNonces = new Map<string, number>([["stale-session:aaaaaaaaaaaaaaaa", NOW_MS - 1]]);
    const { encodedOffer, payload } = encodeWebRtcQrPairingOffer(makeOfferInput(), SECRET);

    const first = decodeWebRtcQrPairingOffer(encodedOffer, SECRET, NOW_MS + 1_000, { consumedNonces });
    expect(first.ok).toBe(true);
    expect(consumedNonces.has("stale-session:aaaaaaaaaaaaaaaa")).toBe(false);
    expect(consumedNonces.get(`${payload.sessionId}:${payload.nonceHex}`)).toBe(payload.expiresAtMs);

    const replay = decodeWebRtcQrPairingOffer(encodedOffer, SECRET, NOW_MS + 2_000, { consumedNonces });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.reason).toBe("replayed");
  });

  it("서명 검증에 실패한 위조 토큰은 consumedNonces를 오염시키지 않는다", () => {
    const consumedNonces = new Map<string, number>();
    const { encodedOffer } = encodeWebRtcQrPairingOffer(makeOfferInput(), SECRET);
    const forged = decodeWebRtcQrPairingOffer(encodedOffer, "wrong-secret", NOW_MS + 1_000, { consumedNonces });
    expect(forged.ok).toBe(false);
    expect(consumedNonces.size).toBe(0);

    const legit = decodeWebRtcQrPairingOffer(encodedOffer, SECRET, NOW_MS + 1_500, { consumedNonces });
    expect(legit.ok).toBe(true);
  });
});

describe("[P1-4] 스타일러스 시퀀스 0xFFFFFFFF 포이즈닝·랩어라운드·획 재시작·pointerId 격리", () => {
  it("0xFFFFFFFF 시퀀스 포이즈닝 패킷을 차단하고 후속 정상 스트림을 계속 수락한다", () => {
    let state = createStylusStreamFilter();
    state = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ seq: 10 }))).nextState;

    const poison = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ seq: 0xffffffff })));
    expect(poison.result.status).toBe("dropped-stale");
    expect(poison.nextState.lastAcceptedSeqByPointer[7]).toBe(10);

    const nextValid = ingestStylusDatagram(poison.nextState, encodeStylusDatagram(makeStylus({ seq: 11 })));
    expect(nextValid.result.status).toBe("accepted");
    expect(nextValid.nextState.lastAcceptedSeqByPointer[7]).toBe(11);
  });

  it("허용 윈도우(1200)를 초과하는 전방 시퀀스 점프는 dropped-invalid-jump로 차단한다", () => {
    let state = createStylusStreamFilter();
    state = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ seq: 100 }))).nextState;

    const tooFar = ingestStylusDatagram(
      state,
      encodeStylusDatagram(makeStylus({ seq: 100 + STYLUS_MAX_FORWARD_SEQ_JUMP + 1 })),
    );
    expect(tooFar.result.status).toBe("dropped-invalid-jump");
    expect(tooFar.nextState.droppedInvalidJumpCount).toBe(1);

    const atBoundary = ingestStylusDatagram(
      tooFar.nextState,
      encodeStylusDatagram(makeStylus({ seq: 100 + STYLUS_MAX_FORWARD_SEQ_JUMP })),
    );
    expect(atBoundary.result.status).toBe("accepted");
  });

  it("부호 없는 32비트 랩어라운드(0xFFFFFFFE -> 0xFFFFFFFF -> 0 -> 1)를 안전하게 통과시키고 랩 이전 지연 패킷을 폐기한다", () => {
    let state = createStylusStreamFilter();
    for (const seq of [0xfffffffe, 0xffffffff, 0, 1, 2]) {
      const step = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ seq })));
      expect(step.result.status).toBe("accepted");
      state = step.nextState;
    }
    expect(state.lastAcceptedSeqByPointer[7]).toBe(2);

    const latePreWrap = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ seq: 0xfffffffc })));
    expect(latePreWrap.result.status).toBe("dropped-stale");
  });

  it("새 획 시작(phase: down) 시 해당 pointerId의 시퀀스 기준을 안전하게 리셋한다", () => {
    let state = createStylusStreamFilter();
    state = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ seq: 500, phase: "move" }))).nextState;

    const restart = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ seq: 1, phase: "down" })));
    expect(restart.result.status).toBe("accepted");
    if (restart.result.status === "accepted") {
      expect(restart.result.sequenceReset).toBe(true);
    }
    expect(restart.nextState.resetCount).toBe(1);
    expect(restart.nextState.lastAcceptedSeqByPointer[7]).toBe(1);

    const moveAfter = ingestStylusDatagram(restart.nextState, encodeStylusDatagram(makeStylus({ seq: 2, phase: "move" })));
    expect(moveAfter.result.status).toBe("accepted");
  });

  it("서로 다른 pointerId는 독립된 시퀀스 상태를 유지하며 개별 리셋이 가능하다", () => {
    let state = createStylusStreamFilter();
    state = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ pointerId: 7, seq: 500 }))).nextState;

    const secondPointer = ingestStylusDatagram(state, encodeStylusDatagram(makeStylus({ pointerId: 9, seq: 1 })));
    expect(secondPointer.result.status).toBe("accepted");
    expect(secondPointer.nextState.lastAcceptedSeqByPointer[7]).toBe(500);
    expect(secondPointer.nextState.lastAcceptedSeqByPointer[9]).toBe(1);

    const resetOnly7 = resetStylusStreamFilter(secondPointer.nextState, 7);
    expect(resetOnly7.lastAcceptedSeqByPointer[7]).toBeUndefined();
    expect(resetOnly7.lastAcceptedSeqByPointer[9]).toBe(1);
  });
});

describe("[P2-5] 말풍선 얼굴 회피 NaN Fail-Open 차단 및 0-겹침 사전식 우선순위", () => {
  it("NaN·Infinity·0크기 얼굴 rect가 섞여 있어도 페널티 오염(Fail-Open) 없이 유효 얼굴을 정확히 회피한다", () => {
    const slot = findSafeBalloonSlot({
      cutId: "cut-nan",
      cutIndex: 1,
      dialogueText: "안전 배치",
      preferredWidth: 0.25,
      preferredHeight: 0.15,
      faceRegions: [
        { id: "corrupt-nan", labelKo: "손상1", x: Number.NaN, y: 0.2, width: 0.3, height: 0.3 },
        { id: "corrupt-inf", labelKo: "손상2", x: 0.1, y: Number.POSITIVE_INFINITY, width: 0.2, height: 0.2 },
        { id: "corrupt-zero", labelKo: "손상3", x: 0.03, y: 0.03, width: 0, height: 0.2 },
        { id: "real-top-left-face", labelKo: "실제 얼굴", x: 0.0, y: 0.0, width: 0.5, height: 0.5 },
      ],
    });
    expect(slot.hasZeroFaceOverlap).toBe(true);
    expect(slot.faceOverlapArea).toBe(0);
    // 실제 얼굴(0..0.5, 0..0.5) 영역 밖으로 배치되어야 함
    expect(slot.x >= 0.5 || slot.y >= 0.5).toBe(true);
  });

  it("미세 겹침이 있는 상단 슬롯보다 0-겹침 하단 슬롯이 사전식 순위로 반드시 우선 선택된다", () => {
    // 상단 전체(y: 0..0.60)를 얼굴이 덮고 하단(y: 0.70..0.97)만 완전히 비어 있는 컷
    const slot = findSafeBalloonSlot({
      cutId: "cut-lex",
      cutIndex: 2,
      dialogueText: "하단 무중첩",
      preferredWidth: 0.3,
      preferredHeight: 0.18,
      faceRegions: [{ id: "upper-face", labelKo: "상단 얼굴", x: 0.0, y: 0.0, width: 1.0, height: 0.65 }],
    });
    expect(slot.hasZeroFaceOverlap).toBe(true);
    expect(slot.faceOverlapArea).toBe(0);
    expect(slot.y).toBeGreaterThanOrEqual(0.65);
  });

  it("컷 전체가 얼굴로 가득 차 0-겹침이 불가능하면 hasZeroFaceOverlap:false와 실제 겹침 면적을 반환한다", () => {
    const slot = findSafeBalloonSlot({
      cutId: "cut-full-face",
      cutIndex: 3,
      dialogueText: "클로즈업",
      preferredWidth: 0.3,
      preferredHeight: 0.2,
      faceRegions: [{ id: "full-face", labelKo: "전면 클로즈업", x: 0.0, y: 0.0, width: 1.0, height: 1.0 }],
    });
    expect(slot.hasZeroFaceOverlap).toBe(false);
    expect(slot.faceOverlapArea).toBeGreaterThan(0);
  });

  it("기존 말풍선 목록에 NaN rect가 있어도 정상 말풍선·얼굴 모두를 회피한다", () => {
    const slot = findSafeBalloonSlot({
      cutId: "cut-existing-nan",
      cutIndex: 4,
      dialogueText: "대사",
      preferredWidth: 0.24,
      preferredHeight: 0.14,
      faceRegions: [{ id: "f1", labelKo: "얼굴", x: 0.35, y: 0.35, width: 0.3, height: 0.3 }],
      existingBalloons: [
        { x: Number.NaN, y: 0.1, width: 0.2, height: 0.2 },
        { x: 0.03, y: 0.03, width: 0.24, height: 0.14 },
      ],
    });
    expect(slot.hasZeroFaceOverlap).toBe(true);
    expect(slot.faceOverlapArea).toBe(0);
    expect(slot.existingBalloonOverlapArea).toBe(0);
  });
});

describe("[P2-6] 벡터 스트로크 청크 sampleCount 상한 및 unpack 경계 검증", () => {
  it("sampleCount가 65535를 초과하면 조용한 절단 없이 RangeError를 던진다", () => {
    const oversized = new Array<{ readonly x: number; readonly y: number; readonly pressure: number; readonly timestampMs: number }>(65536).fill({
      x: 10, y: 20, pressure: 0.5, timestampMs: 0,
    });
    expect(() =>
      packVectorStrokeBroadcastChunk({
        strokeId: 1, brushId: "pen", colorOklch: "oklch(0.2 0.01 90)",
        widthPx: 3, layerIndex: 0, sampleRateHz: 60, points: oversized,
      }),
    ).toThrow(RangeError);
  });

  it("sampleCount === 0 청크는 정확히 16바이트만 허용하고 후행 바이트가 붙으면 null을 반환한다", () => {
    const empty = packVectorStrokeBroadcastChunk({
      strokeId: 12, brushId: "pen", colorOklch: "oklch(0.2 0.01 90)",
      widthPx: 3, layerIndex: 1, sampleRateHz: 60, points: [],
    });
    expect(empty.byteLength).toBe(16);
    expect(unpackVectorStrokeBroadcastChunk(empty.payload)?.points).toEqual([]);

    const withTrailing = new Uint8Array(20);
    withTrailing.set(empty.payload);
    expect(unpackVectorStrokeBroadcastChunk(withTrailing)).toBeNull();
  });

  it("sampleRateHz(1~240) 또는 widthPx(0.5~600) 범위를 벗어난 헤더는 null을 반환한다", () => {
    const base = packVectorStrokeBroadcastChunk({
      strokeId: 15, brushId: "pen", colorOklch: "oklch(0.2 0.01 90)",
      widthPx: 4, layerIndex: 0, sampleRateHz: 60,
      points: [{ x: 10, y: 20, pressure: 0.5, timestampMs: 0 }],
    });

    const badHzZero = new Uint8Array(base.payload);
    new DataView(badHzZero.buffer).setUint16(11, 0, false);
    expect(unpackVectorStrokeBroadcastChunk(badHzZero)).toBeNull();

    const badHzHigh = new Uint8Array(base.payload);
    new DataView(badHzHigh.buffer).setUint16(11, 241, false);
    expect(unpackVectorStrokeBroadcastChunk(badHzHigh)).toBeNull();

    const badWidthLow = new Uint8Array(base.payload);
    new DataView(badWidthLow.buffer).setUint16(9, 4, false); // 0.4px < 0.5px
    expect(unpackVectorStrokeBroadcastChunk(badWidthLow)).toBeNull();

    const badWidthHigh = new Uint8Array(base.payload);
    new DataView(badWidthHigh.buffer).setUint16(9, 6001, false); // 600.1px > 600px
    expect(unpackVectorStrokeBroadcastChunk(badWidthHigh)).toBeNull();
  });

  it("누적 좌표 절댓값이 32760(3276.0px)을 초과하면 양수·음수 모두 null을 반환한다", () => {
    const base = packVectorStrokeBroadcastChunk({
      strokeId: 21, brushId: "pen", colorOklch: "oklch(0.2 0.01 90)",
      widthPx: 4, layerIndex: 0, sampleRateHz: 60,
      points: [
        { x: 3200, y: 0, pressure: 0.5, timestampMs: 0 },
        { x: 3250, y: 0, pressure: 0.5, timestampMs: 16 },
      ],
    });
    expect(unpackVectorStrokeBroadcastChunk(base.payload)).not.toBeNull();

    // 델타를 +1000(100.0px)로 변조 -> 누적 X = 32000 + 1000 = 33000 > 32760
    const overflowPos = new Uint8Array(base.payload);
    new DataView(overflowPos.buffer).setInt16(22, 1000, false);
    expect(unpackVectorStrokeBroadcastChunk(overflowPos)).toBeNull();

    // 앵커 Y를 -32761로 변조 -> |accYDeci| > 32760
    const overflowNeg = new Uint8Array(base.payload);
    new DataView(overflowNeg.buffer).setInt16(18, -32761, false);
    expect(unpackVectorStrokeBroadcastChunk(overflowNeg)).toBeNull();
  });
});
