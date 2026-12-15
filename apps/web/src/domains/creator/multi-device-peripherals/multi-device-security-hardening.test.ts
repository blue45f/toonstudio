// @vitest-environment jsdom
/**
 * Fable 5.2 보안·불변조건 감사 25건(P0 3건 · P1 9건 · P2 13건) 전수 회귀 테스트.
 */

import { describe, expect, it } from "vitest";

import {
  BROWSER_PROBE_PRESETS,
  DEFAULT_FOOT_PEDAL_KEYMAP,
  EINK_MAX_BYTES_PER_SECOND,
  PERIPHERAL_ACTION_META_MAP,
  PERIPHERAL_KEYMAP_PRESETS,
  QR_REMOTE_CHANNEL_NAME,
  assignPeripheralActionBinding,
  buildEinkRedlineViewUrl,
  completeQrPhonePairingHandshake,
  createEinkBandwidthTokenBucket,
  createFaceLockBlueprint,
  createFootPedalClutchState,
  createQrPhonePairingSession,
  createSmartwatchDeadlineHapticTick,
  dampGazeTargetVector,
  encodeEinkStrokeDeltaPacket,
  evaluateFaceLockProportionDrift,
  handleFootPedalPress,
  handleFootPedalRelease,
  isQrPhonePairedSessionActive,
  isQrPhoneSessionExpired,
  mapPeripheralActionToHardwareCommand,
  mapQrPhoneRemoteEvent,
  mapSmartwatchCrownTicks,
  mapWebMidiCcToStudioParameter,
  probeBrowserHardwareCapabilities,
  releaseAllFootPedalClutches,
  resolveFootPedalSwitchByKey,
  sanitizeTrustedStudioOrigin,
  snapArkitBlendshapesToEmotion,
  synthesizeKoreanDialogueVisemes,
  updateFootPedalKeymap,
  type EinkRedlineStroke,
  type PeripheralControlSlotId,
  type PeripheralStudioActionId,
  type QrPhonePairingSession,
  type QrPhoneRemoteEvent,
} from "./index";

describe("P0 hardening regressions (P0-1 ~ P0-3)", () => {
  it("P0-1: generates 128-bit CSPRNG QR session IDs with zero same-timestamp collisions", () => {
    const a = createQrPhonePairingSession("https://www.toonstudio.cloud", 1_700_000_000_000);
    const b = createQrPhonePairingSession("https://www.toonstudio.cloud", 1_700_000_000_000);
    const c = createQrPhonePairingSession("https://www.toonstudio.cloud", 1_700_000_000_100);

    expect(a.sessionId).toMatch(/^qr-[0-9a-f]{32}$/u);
    expect(b.sessionId).toMatch(/^qr-[0-9a-f]{32}$/u);
    expect(a.sessionId).not.toBe(b.sessionId);
    expect(a.sessionId).not.toBe(c.sessionId);
    expect(a.channelName).toBe(`${QR_REMOTE_CHANNEL_NAME}:${a.sessionId}`);
    expect(a.channelName).not.toBe(b.channelName);
  });

  it("P0-2: fails closed on missing/corrupted QR session, enforces sessionId+seq replay guard, and separates handshake TTL from paired lifetime", () => {
    const t0 = 1_700_000_000_000;
    const session = createQrPhonePairingSession("https://www.toonstudio.cloud", t0);

    // Missing session fails closed
    const missingSession = mapQrPhoneRemoteEvent(
      { kind: "quick-action", sessionId: session.sessionId, seq: 1, action: "undo" },
      undefined as unknown as QrPhonePairingSession,
      t0 + 1000,
    );
    expect(missingSession.accepted).toBe(false);

    // Corrupted expiresAtMs (NaN), tampered TTL, or clock rollback before createdAtMs all fail closed
    expect(isQrPhoneSessionExpired({ ...session, expiresAtMs: Number.NaN }, t0 + 1000)).toBe(true);
    expect(isQrPhoneSessionExpired({ ...session, expiresAtMs: t0 + 999_999 }, t0 + 1000)).toBe(true);
    expect(isQrPhoneSessionExpired(session, t0 - 1)).toBe(true);

    // Mismatched sessionId and replayed/non-monotonic seq are rejected
    const wrongId = mapQrPhoneRemoteEvent(
      { kind: "quick-action", sessionId: "qr-ffffffffffffffffffffffffffffffff", seq: 1, action: "undo" },
      session,
      t0 + 1000,
      0,
    );
    expect(wrongId.accepted).toBe(false);

    const first = mapQrPhoneRemoteEvent(
      { kind: "quick-action", sessionId: session.sessionId, seq: 1, action: "undo" },
      session,
      t0 + 1000,
      0,
    );
    expect(first.accepted).toBe(true);
    expect(first.nextSeq).toBe(1);

    const replay = mapQrPhoneRemoteEvent(
      { kind: "quick-action", sessionId: session.sessionId, seq: 1, action: "undo" },
      session,
      t0 + 2000,
      first.nextSeq,
    );
    expect(replay.accepted).toBe(false);

    // Pairing handshake succeeds within 30s and stays alive past 30s for paired command lifetime
    const paired = completeQrPhonePairingHandshake(session, t0 + 5_000);
    expect(paired).not.toBeNull();
    expect(completeQrPhonePairingHandshake(session, t0 + 31_000)).toBeNull();
    expect(isQrPhoneSessionExpired(paired!, t0 + 60_000)).toBe(true);
    expect(isQrPhonePairedSessionActive(paired!, t0 + 60_000)).toBe(true);

    const afterHandshakeWindow = mapQrPhoneRemoteEvent(
      { kind: "quick-action", sessionId: paired!.sessionId, seq: 2, action: "redo" },
      paired!,
      t0 + 60_000,
      1,
    );
    expect(afterHandshakeWindow.accepted).toBe(true);
    expect(afterHandshakeWindow.busCommand).toEqual({ kind: "history-redo", source: "qr-mobile-remote" });
  });

  it("P0-3: releases foot pedal using press-time captured action even if preset/binding changes mid-hold", () => {
    const inking = PERIPHERAL_KEYMAP_PRESETS["webtoon-inking"].bindings;
    const coloring = PERIPHERAL_KEYMAP_PRESETS["coloring-background"].bindings;

    // 1) Hold pedal-right (voice-director-ptt in webtoon-inking) + pedal-left (toggle-eraser)
    const p1 = handleFootPedalPress(createFootPedalClutchState("pen"), "pedal-right", inking);
    const p2 = handleFootPedalPress(p1.state, "pedal-left", inking);
    expect(p2.state.voiceDirectorPttActive).toBe(true);
    expect(p2.state.activeTool).toBe("eraser");

    // 2) Switch preset to coloring-background mid-hold (pedal-right is now undo, pedal-left is eyedropper-clutch)
    // 3) Release both -> captured press-time actions cleanly turn off voice PTT and revert eraser to pen!
    const r1 = handleFootPedalRelease(p2.state, "pedal-right", coloring);
    expect(r1.state.voiceDirectorPttActive).toBe(false);
    const r2 = handleFootPedalRelease(r1.state, "pedal-left", coloring);
    expect(r2.state.activeTool).toBe("pen");
    expect(r2.emittedCommands).toEqual([{ kind: "activate-tool", tool: "pen", source: "companion-bridge" }]);
  });
});

describe("P1 hardening regressions (P1-4 ~ P1-12)", () => {
  it("P1-4: blocks prototype-chain lookups, unknown actions, bogus kinds, and oversized labels", () => {
    expect(Object.getPrototypeOf(PERIPHERAL_ACTION_META_MAP)).toBeNull();
    const t0 = 1_700_000_000_000;
    const session = createQrPhonePairingSession("https://www.toonstudio.cloud", t0);

    for (const badAction of ["bogus", "constructor", "__proto__", "toString"]) {
      expect(mapPeripheralActionToHardwareCommand(badAction as PeripheralStudioActionId, "qr-mobile-remote")).toBeNull();
      const res = mapQrPhoneRemoteEvent(
        { kind: "quick-action", sessionId: session.sessionId, seq: 1, action: badAction as PeripheralStudioActionId },
        session,
        t0 + 1000,
      );
      expect(res.accepted).toBe(false);
      expect(res.busCommand).toBeNull();
    }

    const unknownKind = mapQrPhoneRemoteEvent(
      { kind: "unexpected", sessionId: session.sessionId, seq: 1 } as unknown as QrPhoneRemoteEvent<PeripheralStudioActionId>,
      session,
      t0 + 1000,
    );
    expect(unknownKind.accepted).toBe(false);

    // assignPeripheralActionBinding rejects __proto__ / constructor slotId cleanly
    const base = PERIPHERAL_KEYMAP_PRESETS["webtoon-inking"].bindings;
    const protoAttempt = assignPeripheralActionBinding(base, "__proto__" as PeripheralControlSlotId, "undo");
    expect(protoAttempt.nextBindings).toBe(base);
    expect(protoAttempt.conflictResolved).toBe(false);

    // Oversized labelKo is truncated to 24 chars
    const longLabel = mapQrPhoneRemoteEvent(
      { kind: "palette-swatch", sessionId: session.sessionId, seq: 1, labelKo: "가".repeat(60), l: 0.5, c: 0.1, h: 120 },
      session,
      t0 + 1000,
    );
    expect(longLabel.accepted).toBe(true);
    expect(longLabel.summaryKo.length).toBeLessThanOrEqual(42);
  });

  it("P1-5 & P1-6: rejects non-finite hardware inputs without negative extremes and never emits canvas rotation on light-angle", () => {
    const badCrown = mapSmartwatchCrownTicks(Number.NaN);
    expect(badCrown.busCommand).toBeNull();
    expect(badCrown.deltaTicks).toBe(0);
    expect(badCrown.deltaPx).toBe(0);

    const badMidi = mapWebMidiCcToStudioParameter({
      rawCcValue: Number.POSITIVE_INFINITY,
      target: "brush-size",
      previousValue: 48,
    });
    expect(badMidi.busCommand).toBeNull();
    expect(badMidi.mappedValue).toBe(48);

    const t0 = 1_700_000_000_000;
    const session = createQrPhonePairingSession("https://www.toonstudio.cloud", t0);
    const badLight = mapQrPhoneRemoteEvent(
      { kind: "light-angle", sessionId: session.sessionId, seq: 1, azimuthDeg: Number.NaN, elevationDeg: 20, intensity: 0.5 },
      session,
      t0 + 500,
    );
    expect(badLight.accepted).toBe(false);
    expect(badLight.busCommand).toBeNull();

    // Steady 60° tilt must never emit canvas-rotate-delta
    const steady1 = mapQrPhoneRemoteEvent(
      { kind: "light-angle", sessionId: session.sessionId, seq: 1, azimuthDeg: 60, elevationDeg: 30, intensity: 0.8 },
      session,
      t0 + 500,
      0,
    );
    const steady2 = mapQrPhoneRemoteEvent(
      { kind: "light-angle", sessionId: session.sessionId, seq: 2, azimuthDeg: 60, elevationDeg: 30, intensity: 0.8 },
      session,
      t0 + 900,
      1,
    );
    expect(steady1.accepted).toBe(true);
    expect(steady1.busCommand).toBeNull();
    expect(steady2.accepted).toBe(true);
    expect(steady2.busCommand).toBeNull();
    expect(steady2.lightRig?.azimuthDeg).toBe(60);
  });

  it("P1-7: handles simultaneous eraser + eyedropper hold/release and blur recovery without leaving eyedropper stuck", () => {
    const bindings = {
      ...PERIPHERAL_KEYMAP_PRESETS["webtoon-inking"].bindings,
      "pedal-left": "toggle-eraser" as const,
      "pedal-middle": "eyedropper-clutch" as const,
    };
    const s1 = handleFootPedalPress(createFootPedalClutchState("pen"), "pedal-left", bindings);
    const s2 = handleFootPedalPress(s1.state, "pedal-middle", bindings);
    expect(s2.state.activeTool).toBe("eraser");
    expect(s2.state.eyedropperClutchActive).toBe(true);

    // Releasing eraser while eyedropper is still held must emit NOTHING so eyedropper stays live
    const s3 = handleFootPedalRelease(s2.state, "pedal-left");
    expect(s3.emittedCommands).toEqual([]);
    expect(s3.state.eyedropperClutchActive).toBe(true);

    // Releasing eyedropper restores baseTool ("pen") via activate-tool (NOT activate-eyedropper!)
    const s4 = handleFootPedalRelease(s3.state, "pedal-middle");
    expect(s4.state.eyedropperClutchActive).toBe(false);
    expect(s4.emittedCommands).toEqual([{ kind: "activate-tool", tool: "pen", source: "companion-bridge" }]);

    // Releasing eyedropper while eraser is STILL held restores "eraser"
    const rEye = handleFootPedalRelease(s2.state, "pedal-middle");
    expect(rEye.emittedCommands).toEqual([{ kind: "activate-tool", tool: "eraser", source: "companion-bridge" }]);

    // Blur recovery with both held emits a SINGLE activate-tool(baseTool)
    const blurred = releaseAllFootPedalClutches(s2.state, "blur");
    expect(blurred.emittedCommands).toEqual([{ kind: "activate-tool", tool: "pen", source: "companion-bridge" }]);
  });

  it("P1-8 & P1-9: preserves decimated stroke endpoint geometry and enforces real token-bucket + <=1s window", () => {
    // 1) Window capped at 1.0s: passing windowSeconds=60 cannot authorize a 921 KB burst
    const giantStrokes: EinkRedlineStroke[] = Array.from({ length: 120 }, (_, s) => ({
      id: `stroke-${s}`,
      points: Array.from({ length: 50 }, (_, p) => ({ x: p * 10, y: s * 5 })),
    }));
    const cappedBurst = encodeEinkStrokeDeltaPacket(giantStrokes, 60);
    expect(cappedBurst.windowSeconds).toBe(1);
    expect(cappedBurst.byteLength).toBeLessThanOrEqual(EINK_MAX_BYTES_PER_SECOND);
    expect(cappedBurst.withinBandwidthGuard).toBe(true);

    // 2) Geometry preservation when decimation triggers on tight token bucket (48 points -> exceeds 256B, decimated fits <= 256B)
    const tightBucket = createEinkBandwidthTokenBucket({ capacityBytes: 256, initialNowMs: 0 });
    const lineStroke: EinkRedlineStroke = {
      id: "geom",
      points: Array.from({ length: 48 }, (_, idx) => ({ x: idx * 10, y: idx * 5 })),
    };
    const decimated = encodeEinkStrokeDeltaPacket([lineStroke], 1, { tokenBucket: tightBucket, nowMs: 0 });
    expect(decimated.truncated).toBe(true);
    expect(decimated.encodedStrokeCount).toBe(1);
    const parsed = JSON.parse(decimated.payloadJson) as { k: { s: string; d: number[] }[] };
    const deltas = parsed.k[0]!.d;
    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < deltas.length; i += 2) {
      sumX += deltas[i]!;
      sumY += deltas[i + 1]!;
    }
    // Exact final endpoint (470, 235) preserved after decimation!
    expect(sumX).toBe(470);
    expect(sumY).toBe(235);

    // 3) Token bucket blocks burst repetition within the same millisecond, then refills over time
    const bucket = createEinkBandwidthTokenBucket({ capacityBytes: 1024, refillBytesPerSecond: 1024, initialNowMs: 0 });
    expect(bucket.consume(900, 0).allowed).toBe(true);
    const blocked = bucket.consume(300, 0);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(bucket.consume(300, 500).allowed).toBe(true);
  });

  it("P1-10 & P2-16: keeps MIDI mappedValue synchronized with clamped bus delta and removes smoothing deadband", () => {
    const bigJump = mapWebMidiCcToStudioParameter({
      rawCcValue: 127,
      target: "brush-size",
      previousValue: 1,
      smoothingAlpha: 1,
    });
    expect(bigJump.delta).toBe(100);
    expect(bigJump.mappedValue).toBe(101);
    expect(bigJump.busCommand).toEqual({ kind: "brush-size-delta", deltaPx: 100, source: "webhid-left-hand" });

    // Next step from 101 finishes cleanly to 200 (never permanently stuck at 101!)
    const nextStep = mapWebMidiCcToStudioParameter({
      rawCcValue: 127,
      target: "brush-size",
      previousValue: bigJump.mappedValue,
      smoothingAlpha: 1,
    });
    expect(nextStep.delta).toBe(99);
    expect(nextStep.mappedValue).toBe(200);

    // Smoothing deadband fix: alpha=0.1, prev=96, CC=127 reaches 100 in 4 ticks instead of stalling at 96
    let cur = 96;
    for (let i = 0; i < 4; i += 1) {
      const step = mapWebMidiCcToStudioParameter({
        rawCcValue: 127,
        target: "brush-opacity",
        previousValue: cur,
        smoothingAlpha: 0.1,
      });
      expect(step.mappedValue).toBeGreaterThan(cur);
      cur = step.mappedValue;
    }
    expect(cur).toBe(100);
  });

  it("P1-11 & P2-15: Face-Lock fails closed on invalid/zero/NaN ratios and classifies unrounded thresholds without hiding out-of-range drift", () => {
    const blueprint = createFaceLockBlueprint({
      characterId: "c1",
      characterName: "테스트",
      ratios: { eyeLineRatio: 0.5, noseBridgeRatio: 0.25, jawWidthRatio: 0.6, earHeightRatio: 0.2 },
    });

    // NaN / 0 / negative measured ratio must fail closed as "unmeasured"
    const nanReport = evaluateFaceLockProportionDrift(
      blueprint,
      { eyeLineRatio: Number.NaN, noseBridgeRatio: 0.25, jawWidthRatio: 0.6, earHeightRatio: 0.2 },
      5,
    );
    expect(nanReport.status).toBe("unmeasured");
    expect(nanReport.isSafe).toBe(false);
    expect(nanReport.withinSafeTolerance).toBe(false);

    // Corrupted deserialized blueprint with canonical 0 must also fail closed
    const badBlueprint = { ...blueprint, ratios: { ...blueprint.ratios, eyeLineRatio: 0 } };
    const badBpReport = evaluateFaceLockProportionDrift(badBlueprint, blueprint.ratios, 5);
    expect(badBpReport.status).toBe("unmeasured");

    // Unrounded classification: 5.004% -> caution (NOT safe), 8.004% -> drift-warning (NOT caution)
    const fivePoint004 = evaluateFaceLockProportionDrift(
      blueprint,
      { ...blueprint.ratios, eyeLineRatio: 0.5 * 1.05004 },
      6,
    );
    expect(fivePoint004.status).toBe("caution");

    const eightPoint004 = evaluateFaceLockProportionDrift(
      blueprint,
      { ...blueprint.ratios, eyeLineRatio: 0.5 * 1.08004 },
      7,
    );
    expect(eightPoint004.status).toBe("drift-warning");

    // Out-of-range measurement (3.0 vs canonical 1.0) must NEVER be clamped to 0% safe!
    const bpOne = createFaceLockBlueprint({
      characterId: "c2",
      characterName: "경계",
      ratios: { eyeLineRatio: 1.0, noseBridgeRatio: 0.25, jawWidthRatio: 0.6, earHeightRatio: 0.2 },
    });
    const hugeOut = evaluateFaceLockProportionDrift(
      bpOne,
      { ...bpOne.ratios, eyeLineRatio: 3.0 },
      8,
    );
    expect(hugeOut.status).toBe("drift-warning");
    expect(hugeOut.maxDriftPercent).toBe(200);
  });

  it("P1-12, P2-13 & P2-14: accurately maps ㅚ/ㅟ/ㅡ visemes, bilabial cluster finals (ㄻ/ㄿ/ㅄ), and macOS NFD input", () => {
    const oeWi = synthesizeKoreanDialogueVisemes("외위", 120);
    expect(oeWi.frames.map((f) => f.viseme)).toEqual(["ou", "ee", "ou", "ih"]);

    const eu = synthesizeKoreanDialogueVisemes("그는", 120);
    expect(eu.frames.map((f) => f.viseme)).toEqual(["ih", "ih"]);

    // Bilabial cluster finals: 삶(ㄻ), 읊(ㄿ), 값(ㅄ) must end with closed lip contact
    for (const syllable of ["삶", "읊", "값"]) {
      const timeline = synthesizeKoreanDialogueVisemes(syllable, 120);
      expect(timeline.frames.at(-1)?.viseme, syllable).toBe("closed");
    }

    // macOS NFD input normalizes to NFC and yields identical visemes
    const nfc = synthesizeKoreanDialogueVisemes("바보", 120);
    const nfd = synthesizeKoreanDialogueVisemes("바보".normalize("NFD"), 120);
    expect(nfd.frames.map((f) => f.viseme)).toEqual(nfc.frames.map((f) => f.viseme));
    expect(nfd.frames.length).toBe(4);
  });
});

describe("P2 hardening regressions (P2-17 ~ P2-25)", () => {
  it("P2-17: respects 0.22 neutral cutoff cleanly without dead branch", () => {
    // Smile score = mouthSmile * 0.72. For mouthSmile=0.36 -> score = 0.259 > 0.22 -> smile must win!
    const mildSmile = snapArkitBlendshapesToEmotion({ mouthSmileLeft: 0.36, mouthSmileRight: 0.36 });
    expect(mildSmile.emotionId).toBe("smile");

    const belowCutoff = snapArkitBlendshapesToEmotion({ mouthSmileLeft: 0.2, mouthSmileRight: 0.2 });
    expect(belowCutoff.emotionId).toBe("neutral");
  });

  it("P2-18: skips oversized stroke via continue so smaller subsequent strokes fit, handles leading NaN point, and avoids ID collisions", () => {
    const bucket = createEinkBandwidthTokenBucket({ capacityBytes: 320, initialNowMs: 0 });
    const strokes: EinkRedlineStroke[] = [
      { id: "stroke-000000001", points: Array.from({ length: 120 }, (_, i) => ({ x: i * 10, y: i * 5 })) },
      { id: "stroke-000000002", points: [{ x: Number.NaN, y: 0 }, { x: 1, y: 1 }, { x: 20, y: 20 }] },
      { id: "stroke-000000003", points: [{ x: 10, y: 10 }, { x: 30, y: 30 }] },
    ];
    const pkt = encodeEinkStrokeDeltaPacket(strokes, 1, { tokenBucket: bucket, nowMs: 0 });
    expect(pkt.encodedStrokeCount).toBe(2);
    const parsed = JSON.parse(pkt.payloadJson) as { k: { s: string; d: number[] }[] };
    expect(new Set(parsed.k.map((item) => item.s)).size).toBe(2);
    // First valid point (1,1) after leading NaN was preserved (not dropped by jitter check!)
    expect(parsed.k[0]!.d.slice(0, 2)).toEqual([1, 1]);
  });

  it("P2-19: strictly allowlists HTTPS origins and puts QR session token in URL fragment", () => {
    expect(sanitizeTrustedStudioOrigin("https://evil.com/#")).toBe("https://www.toonstudio.cloud");
    expect(sanitizeTrustedStudioOrigin("https://toonstudio.cloud@evil.com")).toBe("https://www.toonstudio.cloud");
    expect(sanitizeTrustedStudioOrigin("http://www.toonstudio.cloud")).toBe("https://www.toonstudio.cloud");
    expect(sanitizeTrustedStudioOrigin("http://localhost:5173", { allowDevLocalhost: true })).toBe("http://localhost:5173");

    const qr = createQrPhonePairingSession("https://evil.com/", 1_700_000_000_000);
    expect(qr.pairingUrl.startsWith("https://www.toonstudio.cloud/studio/tools-companion#session=")).toBe(true);
    expect(qr.pairingUrl).not.toContain("?session=");

    const einkUrl = buildEinkRedlineViewUrl({ origin: "https://toonstudio.cloud@evil.com", episodeId: "ep1", pageNumber: 1 });
    expect(einkUrl.startsWith("https://www.toonstudio.cloud/")).toBe(true);
  });

  it("P2-20, P2-21 & P2-22: snapshots currentTool on press, toggles eraser cleanly, supports Space key, and rejects duplicate pedal keymaps", () => {
    // P2-20: User switched UI tool to "select", then presses & releases eraser clutch -> restores "select"
    const inking = PERIPHERAL_KEYMAP_PRESETS["webtoon-inking"].bindings;
    const pressed = handleFootPedalPress(createFootPedalClutchState("pen"), "pedal-left", inking, {
      currentTool: "select",
    });
    expect(pressed.state.baseTool).toBe("select");
    expect(pressed.state.activeTool).toBe("eraser");
    const released = handleFootPedalRelease(pressed.state, "pedal-left");
    expect(released.state.activeTool).toBe("select");
    expect(released.emittedCommands).toEqual([{ kind: "activate-tool", tool: "select", source: "companion-bridge" }]);

    // P2-21: toggle-eraser returns null when state is unknown, and actually toggles when currentTool is provided
    expect(mapPeripheralActionToHardwareCommand("toggle-eraser", "qr-mobile-remote")).toBeNull();
    expect(
      mapPeripheralActionToHardwareCommand("toggle-eraser", "qr-mobile-remote", { currentTool: "pen", baseTool: "pen" }),
    ).toEqual({ kind: "activate-tool", tool: "eraser", source: "qr-mobile-remote" });
    expect(
      mapPeripheralActionToHardwareCommand("toggle-eraser", "qr-mobile-remote", { currentTool: "eraser", baseTool: "select" }),
    ).toEqual({ kind: "activate-tool", tool: "select", source: "qr-mobile-remote" });

    // P2-22: Space key (" ") works and duplicate pedal keymaps are rejected
    const withSpace = updateFootPedalKeymap(DEFAULT_FOOT_PEDAL_KEYMAP, "pedal-middle", " ");
    expect(withSpace.accepted).toBe(true);
    expect(resolveFootPedalSwitchByKey(" ", withSpace.keymap)).toBe("pedal-middle");
    const duplicate = updateFootPedalKeymap(withSpace.keymap, "pedal-right", " ");
    expect(duplicate.accepted).toBe(false);
    expect(duplicate.keymap).toBe(withSpace.keymap);
  });

  it("P2-23, P2-24 & P2-25: probes insecure contexts & iOS tap permission accurately, preserves gaze on NaN, rejects NaN haptic, wraps hue 359.96 -> 0", () => {
    // P2-23: Insecure context reports HTTPS required EVEN when raw APIs are hidden (false)
    const insecure = probeBrowserHardwareCapabilities({
      ...BROWSER_PROBE_PRESETS["chrome-desktop"],
      isSecureContext: false,
      hasBluetooth: false,
      hasHid: false,
      hasRequestMidiAccess: false,
      hasGetGamepads: false,
      hasDeviceOrientationEvent: false,
    });
    expect(insecure.capabilities.webBluetooth.status).toBe("secure-context-required");
    expect(insecure.capabilities.webBluetooth.badgeTextKo).toBe("HTTPS 보안 연결 필요");
    expect(insecure.capabilities.gamepad.status).toBe("secure-context-required");
    expect(insecure.capabilities.deviceOrientation.status).toBe("secure-context-required");

    // P2-24: iPadOS Safari reports tap-to-grant-permission for DeviceOrientation
    const ipad = probeBrowserHardwareCapabilities(BROWSER_PROBE_PRESETS["safari-ipados"]);
    expect(ipad.capabilities.deviceOrientation.status).toBe("tap-to-grant-permission");
    expect(ipad.capabilities.deviceOrientation.badgeTextKo).toBe("탭하여 권한 허용");

    // P2-25: NaN target gaze falls back to current gaze (not -1), NaN haptic returns null, hue 359.96 wraps to 0
    const gaze = dampGazeTargetVector(
      { yaw: 0.35, pitch: 0.2, depthMeters: 1.4 },
      { yaw: Number.NaN, pitch: Number.POSITIVE_INFINITY, depthMeters: Number.NaN },
      0.1,
    );
    expect(gaze.yaw).toBe(0.35);
    expect(gaze.pitch).toBe(0.2);
    expect(gaze.depthMeters).toBe(1.4);

    expect(createSmartwatchDeadlineHapticTick(Number.NaN)).toBeNull();
    expect(createSmartwatchDeadlineHapticTick(-5)).toBeNull();

    const t0 = 1_700_000_000_000;
    const session = createQrPhonePairingSession("https://www.toonstudio.cloud", t0);
    const wrapHue = mapQrPhoneRemoteEvent(
      { kind: "palette-swatch", sessionId: session.sessionId, seq: 1, labelKo: "경계색", l: 0.6, c: 0.1, h: 359.96 },
      session,
      t0 + 1000,
    );
    expect(wrapHue.accepted).toBe(true);
    expect(wrapHue.swatchCssOklch).toBe("oklch(0.6 0.1 0)");
  });
});
