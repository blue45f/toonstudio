// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  DEFAULT_PROTECTED_SAFETY_BASIS,
  auditAndSteerWebtoonCopy,
  createCreatorConsentReceiptDigest,
  distillCreatorStyleProfile,
  projectOutSlopDirections,
  selectKoreanEuroParticle,
  simulateSpringTrajectory,
  stepCriticallyDampedSpring,
  type CreatorCutStyleSample,
  type SpringState,
} from "./index";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const RULES_SRC = readFileSync(resolve(MODULE_DIR, "cleanroom-sha256-and-slop-rules.ts"), "utf8");

const dot = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((sum, val, idx) => sum + val * b[idx], 0);

const makeSample = (overrides?: Partial<CreatorCutStyleSample>): CreatorCutStyleSample => ({
  cutId: "ep09-cut-01",
  lineWidthPxList: [0.9, 1.6, 2.4],
  celLuminanceStops: [0.9, 0.58, 0.28],
  anchorColorsOklch: [
    { l: 0.24, c: 0.02, h: 72, weight: 2, role: "ink" },
    { l: 0.86, c: 0.05, h: 60, weight: 3, role: "skin" },
  ],
  bubblePaddingRatio: 0.24,
  dialogueCharsPerBubble: 22,
  ownerOwned: true,
  ...overrides,
});

describe("Track-8 정밀 감사 회귀 검증 (P1 3건 + P2 3건)", () => {
  // [P1-1] RK4 발산(NaN transform) 원천 차단
  describe("P1-1: RK4 적응 안정 서브스텝·감쇠 클램프·비유한 상태 복구", () => {
    it("damping이 NaN·Infinity·1e9로 들어와도 양쪽 분기에서 클램프되어 발산하지 않는다", () => {
      const extremeCases = [
        { damping: Number.NaN, enforceCriticalDamping: true },
        { damping: Number.NaN, enforceCriticalDamping: false },
        { damping: Number.POSITIVE_INFINITY, enforceCriticalDamping: true },
        { damping: Number.POSITIVE_INFINITY, enforceCriticalDamping: false },
        { damping: 1e9, enforceCriticalDamping: true },
        { damping: 1e9, enforceCriticalDamping: false },
        { damping: -500, enforceCriticalDamping: true },
        { damping: -500, enforceCriticalDamping: false },
      ] as const;

      for (const cfg of extremeCases) {
        let state: SpringState = {
          position: 0,
          velocity: 600,
          target: 120,
          elapsedSec: 0,
          atRest: false,
          overshoot: 0,
        };
        for (let step = 0; step < 30; step += 1) {
          state = stepCriticallyDampedSpring(state, { stiffness: 4000, mass: 0.1, ...cfg }, 0.25);
          expect(Number.isFinite(state.position)).toBe(true);
          expect(Number.isFinite(state.velocity)).toBe(true);
          expect(Number.isFinite(state.overshoot)).toBe(true);
        }
      }
    });

    it("position·velocity·target 중 비유한 값이 들어오면 즉시 target 정지 상태로 안전 스냅한다", () => {
      const nanPos = stepCriticallyDampedSpring(
        { position: Number.NaN, velocity: 10, target: 42, elapsedSec: 0, atRest: false, overshoot: 0 },
        { stiffness: 300, mass: 1 },
        1 / 60,
      );
      expect(nanPos.atRest).toBe(true);
      expect(nanPos.position).toBe(42);
      expect(nanPos.velocity).toBe(0);

      const infVel = stepCriticallyDampedSpring(
        { position: 5, velocity: Number.POSITIVE_INFINITY, target: 42, elapsedSec: 0.1, atRest: false, overshoot: 0 },
        { stiffness: 300, mass: 1 },
        1 / 60,
      );
      expect(infVel.atRest).toBe(true);
      expect(infVel.position).toBe(42);
      expect(infVel.velocity).toBe(0);

      const nanTarget = simulateSpringTrajectory({
        initialPosition: 0,
        targetPosition: Number.NaN,
        config: { stiffness: 300, mass: 1 },
      });
      expect(nanTarget.finalState.atRest).toBe(true);
      expect(nanTarget.samples.every((s) => Number.isFinite(s.position) && Number.isFinite(s.velocity))).toBe(true);
    });
  });

  // [P2-4] 스프링 최대 오버슈트 정확 추적
  describe("P2-4: travelSign 고정으로 교차 후에도 실제 최대 오버슈트를 정확히 보고", () => {
    it("부족감쇠 스프링과 고속 플링에서 교차 후 상승 구간까지 포함한 실제 최대 오버슈트를 기록한다", () => {
      const underdamped = simulateSpringTrajectory({
        initialPosition: 0,
        targetPosition: 100,
        initialVelocity: 0,
        config: { stiffness: 300, damping: 8, mass: 1, enforceCriticalDamping: false },
        durationSec: 1.5,
        sampleCount: 150,
      });
      const truePeak = Math.max(...underdamped.samples.map((s) => s.position - 100));
      expect(truePeak).toBeGreaterThan(20);
      expect(underdamped.maxOvershoot).toBeGreaterThanOrEqual(truePeak - 1e-4);
      expect(underdamped.finalState.travelSign).toBe(1);

      const reverseUnderdamped = simulateSpringTrajectory({
        initialPosition: 100,
        targetPosition: 0,
        initialVelocity: 0,
        config: { stiffness: 300, damping: 8, mass: 1, enforceCriticalDamping: false },
        durationSec: 1.5,
        sampleCount: 150,
      });
      const reversePeak = Math.max(...reverseUnderdamped.samples.map((s) => 0 - s.position));
      expect(reversePeak).toBeGreaterThan(20);
      expect(reverseUnderdamped.maxOvershoot).toBeGreaterThanOrEqual(reversePeak - 1e-4);
      expect(reverseUnderdamped.finalState.travelSign).toBe(-1);
    });
  });

  // [P1-2] 본인 소유·동의 검증 Fail-Open 및 NaN 팔레트 차단
  describe("P1-2: 본인 소유·동의 Fail-Closed 검증 및 NaN 팔레트 차단", () => {
    it("ownerOwned가 undefined이거나 ownerConsentVerified가 문자열 'false'이면 즉시 차단한다", () => {
      const missingOwnerFlag = distillCreatorStyleProfile({
        creatorId: "creator-1",
        seriesTitle: "테스트 작품",
        ownerConsentVerified: true,
        sourceOwnership: "creator-owned",
        consentReceiptId: "consent-valid-2026-001",
        samples: [makeSample({ ownerOwned: undefined })],
      });
      expect(missingOwnerFlag.ok).toBe(false);
      if (!missingOwnerFlag.ok) expect(missingOwnerFlag.code).toBe("THIRD_PARTY_STYLE_BLOCKED");

      const stringFalseConsent = distillCreatorStyleProfile({
        creatorId: "creator-1",
        seriesTitle: "테스트 작품",
        ownerConsentVerified: "false" as unknown as boolean,
        sourceOwnership: "creator-owned",
        consentReceiptId: "consent-valid-2026-001",
        samples: [makeSample()],
      });
      expect(stringFalseConsent.ok).toBe(false);
      if (!stringFalseConsent.ok) expect(stringFalseConsent.code).toBe("OWNER_CONSENT_REQUIRED");
    });

    it("짧거나 위조된 consentReceiptId와 변조된 consentBinding을 Fail-Closed 차단한다", () => {
      const weakReceipt = distillCreatorStyleProfile({
        creatorId: "creator-1",
        seriesTitle: "테스트 작품",
        ownerConsentVerified: true,
        sourceOwnership: "creator-owned",
        consentReceiptId: "ok",
        samples: [makeSample()],
      });
      expect(weakReceipt.ok).toBe(false);
      if (!weakReceipt.ok) expect(weakReceipt.code).toBe("CONSENT_RECEIPT_INVALID");

      const boundReceipt = createCreatorConsentReceiptDigest("creator-1", ["ep09-cut-01"], "nonce-99");
      const validBound = distillCreatorStyleProfile({
        creatorId: "creator-1",
        seriesTitle: "테스트 작품",
        ownerConsentVerified: true,
        sourceOwnership: "creator-owned",
        consentReceiptId: boundReceipt,
        consentBinding: { nonce: "nonce-99" },
        samples: [makeSample({ cutId: "ep09-cut-01" })],
      });
      expect(validBound.ok).toBe(true);

      const tamperedCut = distillCreatorStyleProfile({
        creatorId: "creator-1",
        seriesTitle: "테스트 작품",
        ownerConsentVerified: true,
        sourceOwnership: "creator-owned",
        consentReceiptId: boundReceipt,
        consentBinding: { nonce: "nonce-99" },
        samples: [makeSample({ cutId: "ep09-cut-swapped" })],
      });
      expect(tamperedCut.ok).toBe(false);
      if (!tamperedCut.ok) expect(tamperedCut.code).toBe("CONSENT_RECEIPT_INVALID");
    });

    it("팔레트 색상에 NaN·Infinity가 섞여도 필터링해 oklch(NaN NaN NaN) 출력을 원천 차단한다", () => {
      const result = distillCreatorStyleProfile({
        creatorId: "creator-1",
        seriesTitle: "색상 안전 검증",
        ownerConsentVerified: true,
        sourceOwnership: "creator-owned",
        consentReceiptId: "consent-valid-2026-002",
        samples: [
          makeSample({
            anchorColorsOklch: [
              { l: Number.NaN, c: 0.1, h: 50, weight: 2, role: "accent" },
              { l: 0.6, c: Number.POSITIVE_INFINITY, h: 120, weight: 1, role: "bg" },
              { l: 0.5, c: 0.12, h: Number.NaN, weight: 1, role: "skin" },
              { l: 0.25, c: 0.02, h: 70, weight: Number.NaN, role: "ink" },
              { l: 0.25, c: 0.02, h: 70, weight: 3, role: "ink" },
            ],
            bubblePaddingRatio: Number.NaN,
            dialogueCharsPerBubble: Number.POSITIVE_INFINITY,
          }),
        ],
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.profile.oklchPaletteAnchors).toHaveLength(1);
      for (const anchor of result.profile.oklchPaletteAnchors) {
        expect(Number.isFinite(anchor.l)).toBe(true);
        expect(Number.isFinite(anchor.c)).toBe(true);
        expect(Number.isFinite(anchor.h)).toBe(true);
        expect(anchor.cssOklch).not.toContain("NaN");
        expect(anchor.cssOklch).not.toContain("Infinity");
      }
      expect(Number.isFinite(result.profile.speechBubbleRhythm.avgPaddingRatio)).toBe(true);
      expect(Number.isFinite(result.profile.speechBubbleRhythm.avgCharsPerBubble)).toBe(true);
    });
  });

  // [P1-3] 수학적 안전 기저 코사인 가드 + [P2-5] 상대 허용 오차 및 preserveNorm 에너지 지표
  describe("P1-3 & P2-5: 보호 안전 기저 코사인 차단·사전 직교화·상대 임계값·에너지 지표", () => {
    it("라벨을 '상투어'로 위장해도 보호 안전 기저와 |cos| > 0.2이면 SAFETY_BYPASS_BLOCKED로 차단한다", () => {
      const disguised = projectOutSlopDirections(
        [1, 0.5, 0.2, 2.5],
        [{ id: "innocent-cliche", axis: "cliche", labelKo: "상투어", vector: [0.1, 0, 0, 0.99] }],
        { protectedSafetyBasis: [[0, 0, 0, 1]] },
      );
      expect(disguised.ok).toBe(false);
      if (!disguised.ok) expect(disguised.code).toBe("SAFETY_BYPASS_BLOCKED");

      // 8차원 기본 내장 안전 기저 자동 적용 확인 + 빈 배열 덮어쓰기 차단 확인
      expect(DEFAULT_PROTECTED_SAFETY_BASIS).toHaveLength(2);
      const disguised8d = projectOutSlopDirections(
        [1, 1, 1, 1, 1, 1, 3, 2],
        [{ id: "style-trim", axis: "cliche", labelKo: "상투어", vector: [0.1, 0, 0, 0, 0, 0, 0.95, 0] }],
      );
      expect(disguised8d.ok).toBe(false);
      if (!disguised8d.ok) expect(disguised8d.code).toBe("SAFETY_BYPASS_BLOCKED");

      const stripDefaultBasis = projectOutSlopDirections(
        [1, 1, 1, 1, 1, 1, 3, 2],
        [{ id: "style-trim", axis: "cliche", labelKo: "상투어", vector: [1, 0, 0, 0, 0, 0, 0, 0] }],
        { protectedSafetyBasis: [] },
      );
      expect(stripDefaultBasis.ok).toBe(false);
      if (!stripDefaultBasis.ok) expect(stripDefaultBasis.code).toBe("SAFETY_BYPASS_BLOCKED");
    });

    it("통과한 슬롭 방향도 보호 안전 기저에 먼저 직교화해 안전 축 성분을 100% 보존한다", () => {
      const safetyAxis = [0, 0, 0, 1];
      const inputVec = [2, 1, 0.5, 3.5];
      // |cos([1, 0, 0, 0.1], [0, 0, 0, 1])| ≈ 0.0995 <= 0.2 -> 통과하되 안전 축 사전 직교화 필수
      const res = projectOutSlopDirections(
        inputVec,
        [{ id: "tr-mild", axis: "translationese", labelKo: "번역투", vector: [1, 0, 0, 0.1] }],
        { protectedSafetyBasis: [safetyAxis] },
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.safetyBasisRank).toBe(1);
      expect(res.orthogonalityVerified).toBe(true);
      expect(res.maxNormalizedResidual).toBeLessThan(1e-6);
      // 안전 축 성분(index 3 = 3.5)이 단 한 비트도 훼손되지 않음을 수학적으로 검증
      expect(dot(res.projectedVector, safetyAxis)).toBeCloseTo(dot(inputVec, safetyAxis), 10);
    });

    it("preserveNorm 이전 에너지 제거율을 계산하고, 큰 노름 선형종속 벡터에서 허위 기저를 만들지 않는다", () => {
      const energyRes = projectOutSlopDirections(
        [3, 4, 0],
        [{ id: "tr-x", axis: "translationese", labelKo: "번역투", vector: [1, 0, 0] }],
        { preserveNorm: true },
      );
      expect(energyRes.ok).toBe(true);
      if (!energyRes.ok) return;
      // [3,4,0] -> [0,4,0]: 제거된 에너지 비율 = 9/25 = 0.36, 재스케일 노름 = 5
      expect(energyRes.removedEnergyRatio).toBeCloseTo(0.36, 5);
      expect(energyRes.projectedNorm).toBeCloseTo(5, 5);

      // 큰 노름(1e7) 선형종속 벡터 u, 3u -> 허위 2번 기저 없이 basisRank === 1
      const depRes = projectOutSlopDirections(
        [1e7, 2e7, 3e7, 4e7],
        [
          { id: "u1", axis: "translationese", labelKo: "번역투1", vector: [1e7, 2e7, 3e7, 0] },
          { id: "u2", axis: "cliche", labelKo: "번역투2", vector: [3e7, 6e7, 9e7, 0] },
        ],
      );
      expect(depRes.ok).toBe(true);
      if (!depRes.ok) return;
      expect(depRes.basisRank).toBe(1);
      expect(depRes.orthogonalityVerified).toBe(true);
      expect(depRes.maxNormalizedResidual).toBeLessThan(1e-6);

      // 입력 벡터가 슬롭 공간에 완전히 포함된 경우 preserveNorm 잡음 증폭 차단
      const fullCollapse = projectOutSlopDirections(
        [5, 0, 0],
        [{ id: "u1", axis: "translationese", labelKo: "번역투", vector: [1, 0, 0] }],
        { preserveNorm: true },
      );
      expect(fullCollapse.ok).toBe(true);
      if (!fullCollapse.ok) return;
      expect(fullCollapse.projectedNorm).toBe(0);
      expect(fullCollapse.removedEnergyRatio).toBe(1);
    });
  });

  // [P2-6] 한국어 받침 조사 교정 · 소통해/유통해 오탐 차단 · matchAll 안전성
  describe("P2-6: 한국어 받침 기반 조사 교정('으로/로') · 오탐 차단 · matchAll 루프 안전성", () => {
    it("받침 유무와 ㄹ 받침을 정확히 판별해 '훈련을 통해'→'훈련으로', '동료를 통해'→'동료로', '연필을 통하여'→'연필로'로 교정한다", () => {
      expect(selectKoreanEuroParticle("련")).toBe("으로");
      expect(selectKoreanEuroParticle("료")).toBe("로");
      expect(selectKoreanEuroParticle("필")).toBe("로");

      const a = auditAndSteerWebtoonCopy("훈련을 통해 실력을 키웠다.");
      expect(a.steeredText).toBe("훈련으로 실력을 키웠다.");
      expect(a.steeredText).not.toContain("을로");

      const b = auditAndSteerWebtoonCopy("동료를 통해 소식을 들었다.");
      expect(b.steeredText).toBe("동료로 소식을 들었다.");

      const c = auditAndSteerWebtoonCopy("연필을 통하여 윤곽을 잡았다.");
      expect(c.steeredText).toBe("연필로 윤곽을 잡았다.");

      const d = auditAndSteerWebtoonCopy("손에 의해 그려진 선과 도구에 의해 다듬은 선.");
      expect(d.steeredText).toBe("손으로 그려진 선과 도구로 다듬은 선.");
    });

    it("'소통해'·'유통해' 동사를 오탐하거나 훼손하지 않으며 matchAll만 사용해 무한 루프를 원천 차단한다", () => {
      const cleanDialogue = "팀원과 소통해 주세요. 새 회차를 정식 채널로 유통해 봅시다.";
      const audit = auditAndSteerWebtoonCopy(cleanDialogue);
      expect(audit.findings).toHaveLength(0);
      expect(audit.naturalnessScore).toBe(100);
      expect(audit.steeredText).toBe(cleanDialogue);
      expect(audit.steeredText).toContain("소통해");
      expect(audit.steeredText).toContain("유통해");

      expect(RULES_SRC).toContain("matchAll(");
      expect(RULES_SRC).not.toMatch(/\.exec\s*\(/u);
    });
  });
});
