/// <reference types="node" />
import { describe, expect, it, vi } from "vitest";

import { StudioLiveFrictionVoice } from "../audio/foley-friction-profiles/studio-live-friction-voice";
import { computeFoleySynthesisProfile } from "../audio/foley-friction-profiles/studio-procedural-foley-audio";
import {
  computeGravityPigmentFlow,
  computeGyroDepthParallaxLayers,
  computeVirtualLightDirection,
  createOmniLlmStudioOrchestrator,
  decodeSpatialLightPacket16B,
  encodeSpatialLightPacket16B,
  eulerDegToUnitQuaternion,
  resolveEffectiveReducedMotion,
  type GyroEulerDeg,
  type OmniLlmLiveAdapter,
} from "./index";

function computeExpectedCrc8(bytes: Uint8Array, length: number): number {
  let crc = 0xff;
  for (let i = 0; i < length; i += 1) {
    crc ^= bytes[i] ?? 0;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return (crc ^ 0xff) & 0xff;
}

function createStrictAudioContext() {
  const stopCalls: (number | undefined)[] = [];
  const disconnectedNodes: string[] = [];

  const makeStrictParam = (name: string) => {
    const assertFinite = (v: number) => {
      if (!Number.isFinite(v)) throw new TypeError(`${name} AudioParam received non-finite value: ${v}`);
    };
    return {
      value: 0,
      setValueAtTime: vi.fn((v: number, t: number) => { assertFinite(v); assertFinite(t); }),
      setTargetAtTime: vi.fn((v: number, t: number, tc: number) => { assertFinite(v); assertFinite(t); assertFinite(tc); }),
      linearRampToValueAtTime: vi.fn((v: number, t: number) => { assertFinite(v); assertFinite(t); }),
      exponentialRampToValueAtTime: vi.fn((v: number, t: number) => { assertFinite(v); assertFinite(t); }),
      cancelAndHoldAtTime: vi.fn((t: number) => { assertFinite(t); }),
    };
  };

  const makeNode = (label: string, extra: Record<string, unknown> = {}) => ({
    connect: vi.fn(),
    disconnect: vi.fn(() => { disconnectedNodes.push(label); }),
    ...extra,
  });

  const ctx = {
    state: "running" as AudioContextState,
    currentTime: 0.5,
    sampleRate: 44100,
    createGain: vi.fn(() => makeNode("gain", { gain: makeStrictParam("gain") })),
    createBiquadFilter: vi.fn(() => makeNode("filter", {
      type: "bandpass",
      frequency: makeStrictParam("frequency"),
      Q: makeStrictParam("Q"),
      gain: makeStrictParam("filterGain"),
    })),
    createStereoPanner: vi.fn(() => makeNode("panner", { pan: makeStrictParam("pan") })),
    createBuffer: vi.fn((_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len) })),
    createBufferSource: vi.fn(() => makeNode("source", {
      buffer: null,
      loop: false,
      loopStart: 0,
      onended: null,
      playbackRate: makeStrictParam("playbackRate"),
      start: vi.fn(),
      stop: vi.fn((when?: number) => { stopCalls.push(when); }),
    })),
  };

  return { ctx: ctx as unknown as AudioContext, stopCalls, disconnectedNodes };
}

describe("Track-7 보안·안정성 감사(P0 2건 · P1 4건) 회귀 테스트", () => {
  it("[P0 #1] 3사 교차 심사 라이브 분기에서 Rights BOM 미충족은 무조건 block이며 누락/비정상 verdictHint는 revise로 강등한다", async () => {
    const approveAllAdapter: OmniLlmLiveAdapter = {
      invoke: vi.fn(async () => ({ text: "모델이 모두 승인 응답", verdictHint: "approve" as const, confidence01: 0.98 })),
    };
    const orch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 5000, hardCapEnabled: true },
      byokKeys: { gemini: "k-gem-111", claude: "k-cld-222", gpt: "k-gpt-333" },
      liveAdapter: approveAllAdapter,
    });

    // Rights BOM 미검증: 모델 3곳이 모두 approve를 돌려줘도 무조건 block!
    const blockedNoBom = await orch.runTriModelConsensusReview({
      episodeId: "ep-sec-1",
      episodeTitleKo: "권리 미검증 회차",
      milestoneKind: "publish-final-gate",
      scriptSummaryKo: "모델 전원이 승인해도 Rights BOM이 없으면 출고를 차단해야 합니다.",
      continuityDigest: "ok",
      rightsBomVerified: false,
    });
    expect(blockedNoBom.finalVerdict).toBe("block");
    expect(blockedNoBom.panelVotes.find((v) => v.provider === "claude")?.verdict).toBe("block");
    expect(blockedNoBom.unanimous).toBe(false);

    // 미해결 라이선스 리스크가 남아 있을 때도 무조건 block!
    const blockedRisk = await orch.runTriModelConsensusReview({
      episodeId: "ep-sec-2",
      episodeTitleKo: "라이선스 위험 회차",
      milestoneKind: "paid-conversion",
      scriptSummaryKo: "라이선스 위험 플래그가 켜져 있으면 절대 승인하지 않습니다.",
      continuityDigest: "ok",
      rightsBomVerified: true,
      hasUnresolvedLicenseRisk: true,
    });
    expect(blockedRisk.finalVerdict).toBe("block");

    // verdictHint 생략 또는 enum 밖 문자열 -> "approve"가 아니라 "revise"로 안전 강등!
    let callIdx = 0;
    const weirdVerdictAdapter: OmniLlmLiveAdapter = {
      invoke: vi.fn(async () => {
        callIdx += 1;
        if (callIdx === 1) return { text: "힌트 생략 응답" };
        if (callIdx === 2) return { text: "비정상 enum 응답", verdictHint: "force-approve" as unknown as "approve" };
        return { text: "정상 승인 응답", verdictHint: "approve" as const };
      }),
    };
    const safeOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 5000, hardCapEnabled: true },
      byokKeys: { gemini: "k-gem-111", claude: "k-cld-222", gpt: "k-gpt-333" },
      liveAdapter: weirdVerdictAdapter,
    });
    const revised = await safeOrch.runTriModelConsensusReview({
      episodeId: "ep-sec-3",
      episodeTitleKo: "비정상 힌트 검증 회차",
      milestoneKind: "season-finale",
      scriptSummaryKo: "허용 enum 밖 판정 힌트가 approve로 통과하지 않는지 검증합니다.",
      continuityDigest: "ok",
      rightsBomVerified: true,
    });
    expect(revised.panelVotes[0]!.verdict).toBe("revise");
    expect(revised.panelVotes[1]!.verdict).toBe("revise");
    expect(revised.panelVotes[2]!.verdict).toBe("approve");
    expect(revised.finalVerdict).toBe("revise");
  });

  it("[P0 #2] 예산 하드캡 NaN Fail-Closed, Promise.all 동시성 선점 차감, 실패 시 비환불을 보장한다", async () => {
    // 1) NaN / 음수 cap 및 NaN initialSpent는 Fail-Closed로 외부 유료 호출을 차단한다.
    const nanCapOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: Number.NaN, hardCapEnabled: true },
    });
    const blockedNanCap = await nanCapOrch.executeTask({ taskKind: "dialogue-adaptation", prompt: "테스트" });
    expect(blockedNanCap.blockedByBudgetCap).toBe(true);
    expect(nanCapOrch.getBudgetLedger().monthlyBudgetCapKrw).toBe(0);

    const nanSpentOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 500, initialSpentKrw: Number.NaN, hardCapEnabled: true },
    });
    const blockedNanSpent = await nanSpentOrch.executeTask({ taskKind: "dialogue-adaptation", prompt: "테스트" });
    expect(blockedNanSpent.blockedByBudgetCap).toBe(true);

    // 2) NaN/음수 토큰 입력은 안전한 양수 폴백으로 정규화되어 누적 지출을 NaN으로 오염시키지 않는다.
    const tokOrch = createOmniLlmStudioOrchestrator({ budget: { monthlyBudgetCapKrw: 500, hardCapEnabled: true } });
    const nanTokRes = await tokOrch.executeTask({
      taskKind: "dialogue-adaptation",
      prompt: "대사 다듬기 요청",
      estimatedInputTokens: Number.NaN,
      estimatedOutputTokens: -50,
    });
    expect(Number.isFinite(nanTokRes.estimatedCostKrw)).toBe(true);
    expect(nanTokRes.estimatedCostKrw).toBeGreaterThan(0);
    expect(Number.isFinite(tokOrch.getBudgetLedger().spentThisMonthKrw)).toBe(true);

    // 3) Promise.all 동시 5건 실행 시 await 전 선점 차감으로 예산(2건 한도) 초과 호출을 즉시 차단한다.
    let activeInvokes = 0;
    const delayedAdapter: OmniLlmLiveAdapter = {
      invoke: vi.fn(async () => {
        activeInvokes += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        return { text: "완료", actualInputTokens: 1000, actualOutputTokens: 500 };
      }),
    };
    // claude: 1000 in (4.1원) + 500 out (8.2원) = 12.3원/건 -> cap 26원 = 최대 2건만 허용!
    const raceOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 26, hardCapEnabled: true },
      byokKeys: { claude: "secret-race-key" },
      liveAdapter: delayedAdapter,
      enableSemanticCache: false,
    });
    const concurrent = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        raceOrch.executeTask({
          taskKind: "dialogue-adaptation",
          prompt: `동시 요청 ${n}`,
          estimatedInputTokens: 1000,
          estimatedOutputTokens: 500,
        }),
      ),
    );
    const allowed = concurrent.filter((r) => !r.blockedByBudgetCap);
    const blocked = concurrent.filter((r) => r.blockedByBudgetCap);
    expect(allowed).toHaveLength(2);
    expect(blocked).toHaveLength(3);
    expect(activeInvokes).toBe(2);
    expect(raceOrch.getBudgetLedger().spentThisMonthKrw).toBeLessThanOrEqual(26);

    // 4) 라이브 호출 실패 시에도 선점 차감된 비용은 환불되지 않아 무한 재시도 누락을 차단한다.
    const failingAdapter: OmniLlmLiveAdapter = {
      invoke: vi.fn(async () => {
        throw new Error("HTTP 500 upstream secret=sk-fail-999");
      }),
    };
    const failOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 15, hardCapEnabled: true },
      byokKeys: { claude: "sk-fail-999" },
      liveAdapter: failingAdapter,
      enableSemanticCache: false,
    });
    await expect(
      failOrch.executeTask({ taskKind: "dialogue-adaptation", prompt: "실패 1차", estimatedInputTokens: 1000, estimatedOutputTokens: 500 }),
    ).rejects.toThrow("외부 공급자 호출 실패");
    expect(failOrch.getBudgetLedger().spentThisMonthKrw).toBeCloseTo(12.3, 2);
    // 2차 재시도는 잔여 예산(2.7원 < 12.3원) 부족으로 즉시 차단되어야 한다.
    const secondTry = await failOrch.executeTask({
      taskKind: "dialogue-adaptation",
      prompt: "실패 2차",
      estimatedInputTokens: 1000,
      estimatedOutputTokens: 500,
    });
    expect(secondTry.blockedByBudgetCap).toBe(true);
    expect(failingAdapter.invoke).toHaveBeenCalledTimes(1);
  });

  it("[P1 #3] BYOK 키는 ES Private(#byokKeys)·toJSON()으로 은닉되며 오류·응답·시맨틱 캐시에서 원문이 완전 마스킹된다", async () => {
    const secretKey = "sk-live-super-secret-byok-token-987654";
    const echoAdapter: OmniLlmLiveAdapter = {
      invoke: vi.fn(async () => ({
        text: `공급자 에코 응답: 인증키=${secretKey} 확인 완료`,
        structuredJson: { echo: secretKey, nested: [{ token: `Bearer ${secretKey}` }] },
      })),
    };
    const orch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 2000, hardCapEnabled: true },
      byokKeys: { gpt: secretKey },
      liveAdapter: echoAdapter,
    });

    // 런타임 열거 및 JSON.stringify에서 키 원문 및 byokKeys 속성 노출 0건
    expect(JSON.stringify(orch)).toBe("{}");
    expect(Object.keys(orch)).not.toContain("byokKeys");
    expect(Object.getOwnPropertyNames(orch)).not.toContain("byokKeys");
    expect(Reflect.ownKeys(orch).map(String)).not.toContain("byokKeys");

    // 응답 및 시맨틱 캐시 재조회 모두 키 원문 마스킹 확인
    const first = await orch.executeTask({ taskKind: "strict-json-voice-command", prompt: "레이어 추가" });
    expect(first.outputTextKo).not.toContain(secretKey);
    expect(first.outputTextKo).toContain("[REDACTED]");
    expect(JSON.stringify(first.structuredPayload)).not.toContain(secretKey);
    expect(JSON.stringify(first.structuredPayload)).toContain("[REDACTED]");

    const cached = await orch.executeTask({ taskKind: "strict-json-voice-command", prompt: "레이어 추가" });
    expect(cached.cacheHit).toBe("semantic-cache");
    expect(cached.outputTextKo).not.toContain(secretKey);
    expect(JSON.stringify(cached.structuredPayload)).not.toContain(secretKey);

    // 오류 발생 시 원본 cause/헤더/키가 완전히 제거된 안전 메시지만 던진다.
    const leakyErrAdapter: OmniLlmLiveAdapter = {
      invoke: vi.fn(async () => {
        const inner = new Error(`Authorization: Bearer ${secretKey}`);
        throw new Error(`401 Unauthorized (${secretKey})`, { cause: inner });
      }),
    };
    const errOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 2000, hardCapEnabled: true },
      byokKeys: { gpt: secretKey },
      liveAdapter: leakyErrAdapter,
    });
    let caught: Error | null = null;
    try {
      await errOrch.executeTask({ taskKind: "strict-json-voice-command", prompt: "오류 유발" });
    } catch (err) {
      caught = err as Error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught?.message).toBe("외부 공급자 호출 실패");
    expect((caught as Error & { cause?: unknown })?.cause).toBeUndefined();
    expect(caught?.message).not.toContain(secretKey);
  });

  it("[P1 #4] StudioLiveFrictionVoice의 NaN speed 안전 정규화, move/release 무정지 영속 풀링, dispose 단일 stop을 보장한다", () => {
    const profile = computeFoleySynthesisProfile("gpen-ink", { phase: "drag", speed01: 0.6, pressure01: 0.7 });

    // 1) NaN speed / NaN panNorm 및 20회 이상 연속 move()에도 strict AudioParam TypeError 없이 source.stop()은 0회다.
    const mock1 = createStrictAudioContext();
    const dest1 = mock1.ctx.createGain();
    const buf1 = mock1.ctx.createBuffer(1, 2048, 44100);
    const voice1 = new StudioLiveFrictionVoice(mock1.ctx, dest1, buf1, profile, 0, () => undefined, Number.NaN);
    expect(() => voice1.move(profile, Number.NaN, Number.NaN)).not.toThrow();
    for (let i = 0; i < 24; i += 1) {
      expect(() => voice1.move(profile, (i % 10) / 10, (i % 5) * 0.1 - 0.2)).not.toThrow();
    }
    expect(mock1.stopCalls).toHaveLength(0);
    expect(voice1.isLive()).toBe(true);
    expect(voice1.isActive()).toBe(true);
    voice1.dispose();
    // dispose에서만 source.stop()이 정확히 1회 호출되며 중복 dispose는 멱등하게 무시된다.
    expect(mock1.stopCalls).toHaveLength(1);
    voice1.dispose();
    expect(mock1.stopCalls).toHaveLength(1);
    expect(voice1.isLive()).toBe(false);

    // 2) release()는 source.stop() 없이 level.gain만 0으로 감쇠시키고 영속 풀링 재사용을 위해 isLive()를 유지한다.
    const mock2 = createStrictAudioContext();
    const dest2 = mock2.ctx.createGain();
    const buf2 = mock2.ctx.createBuffer(1, 2048, 44100);
    const voice2 = new StudioLiveFrictionVoice(mock2.ctx, dest2, buf2, profile, 0, () => undefined);
    expect(voice2.isLive()).toBe(true);
    expect(voice2.isActive()).toBe(false);
    voice2.move(profile, 0.5, 0);
    expect(voice2.isActive()).toBe(true);
    voice2.release();
    expect(mock2.stopCalls).toHaveLength(0);
    expect(voice2.isLive()).toBe(true);
    expect(voice2.isActive()).toBe(false);
    voice2.release();
    expect(mock2.stopCalls).toHaveLength(0);
    voice2.dispose();
    expect(mock2.stopCalls).toHaveLength(1);
    expect(voice2.isLive()).toBe(false);
  });

  it("[P1 #5] 자이로 센서 결측(null/NaN/Infinity) 입력 시 -85°/-180° 극단값이 아닌 0°로 안전 폴백한다", () => {
    const brokenEuler = {
      pitchDeg: Number.NaN,
      rollDeg: Number.POSITIVE_INFINITY,
      yawDeg: null,
    } as unknown as GyroEulerDeg;

    const q = eulerDegToUnitQuaternion(brokenEuler);
    expect(q).toEqual({ x: 0, y: 0, z: 0, w: 1 });

    const parallax = computeGyroDepthParallaxLayers(brokenEuler, [
      { layerId: "bg", depthZ: -0.8 },
      { layerId: "fg", depthZ: Number.NaN },
    ]);
    expect(parallax.layers[0]).toMatchObject({ offsetXpx: 0, offsetYpx: 0, tiltSkewDeg: 0 });
    expect(parallax.layers[1]).toMatchObject({ depthZ: 0, offsetXpx: 0, offsetYpx: 0, tiltSkewDeg: 0 });

    const flow = computeGravityPigmentFlow({
      pitchDeg: Number.NaN,
      rollDeg: null as unknown as number,
      viscosity01: 0.05,
      paperAbsorbency01: 0.05,
    });
    expect(flow).toEqual({ flowXmmPerSec: 0, flowYmmPerSec: 0, speedMmPerSec: 0, flowAngleDeg: 0, dripRisk01: 0 });
  });

  it("[P1 #6] 16바이트 공간 광원 패킷의 all-zero CRC 차단, 비정규 벡터([0.9, 1.1] 밖) 거부, 로컬 reducedMotion 강제 유지를 보장한다", () => {
    // 1) All-zero 16바이트 미초기화 버퍼는 CRC-8(초기 0xff ^ 최종 0xff)에서 즉시 거부된다.
    const allZero = new Uint8Array(16);
    expect(decodeSpatialLightPacket16B(allZero).ok).toBe(false);

    // 2) CRC-8은 유효하지만 쿼터니언 노름이 0.2(범위 밖)인 조작 패킷은 거부된다.
    const badQ = new Uint8Array(16);
    const badQView = new DataView(badQ.buffer);
    badQView.setInt16(6, Math.round(0.2 * 32767), true); // qNorm = 0.2
    badQView.setInt16(12, 32767, true); // lightNorm = 1.0
    badQ[15] = computeExpectedCrc8(badQ, 15);
    expect(decodeSpatialLightPacket16B(badQ).ok).toBe(false);

    // 3) CRC-8은 유효하지만 광원 벡터 노름이 1.6(범위 밖)인 조작 패킷도 거부된다.
    const badLight = new Uint8Array(16);
    const badLightView = new DataView(badLight.buffer);
    badLightView.setInt16(6, 32767, true); // qNorm = 1.0
    badLightView.setInt16(8, 32767, true);
    badLightView.setInt16(10, 32767, true);
    badLightView.setInt16(12, 32767, true); // lightNorm = sqrt(3) ≈ 1.732
    badLight[15] = computeExpectedCrc8(badLight, 15);
    expect(decodeSpatialLightPacket16B(badLight).ok).toBe(false);

    // 4) 원격 패킷이 reducedMotion: false여도 로컬 localReducedMotion: true는 절대 해제되지 않는다.
    const q = eulerDegToUnitQuaternion({ pitchDeg: 10, rollDeg: -15, yawDeg: 5 });
    const light = computeVirtualLightDirection(q);
    const validPacket = encodeSpatialLightPacket16B({
      quaternion: q,
      lightDirection: light.direction,
      lightIntensity01: 0.9,
      reducedMotion: false,
      wideSpreadActive: true,
    });
    const decodedWithLocalGuard = decodeSpatialLightPacket16B(validPacket, { localReducedMotion: true });
    expect(decodedWithLocalGuard.ok).toBe(true);
    if (decodedWithLocalGuard.ok) {
      expect(decodedWithLocalGuard.payload.reducedMotion).toBe(true);
    }
    expect(resolveEffectiveReducedMotion(true, false)).toBe(true);
    expect(resolveEffectiveReducedMotion(false, true)).toBe(true);
    expect(resolveEffectiveReducedMotion(false, false)).toBe(false);
  });
});
