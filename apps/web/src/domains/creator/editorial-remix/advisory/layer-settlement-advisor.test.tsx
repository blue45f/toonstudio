// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  approveAndPassLayerOwnerRule,
  DEFAULT_LAYER_OWNER_RULES,
  evaluateLayerOwnersMergeGate,
} from "../../production-hub/production-layer-owners-merge-gate-model";
import { ProductionLayerOwnersMergeGateSuite } from "../../production-hub/ProductionLayerOwnersMergeGateSuite";
import {
  DEFAULT_DIVISION_OUTSOURCING_ORDERS,
  summarizeDivisionSettlementLedger,
} from "../../production-hub/production-outsourcing-settlement-guard-model";
import { ProductionOutsourcingSettlementGuardSuite } from "../../production-hub/ProductionOutsourcingSettlementGuardSuite";
import {
  buildLayerMergeGateBriefAndPerspectives,
  buildOutsourcingSettlementPerspectivesAndVoice,
} from "./layer-settlement-advisor";

afterEach(() => {
  cleanup();
});

const HANGUL_RE = /[\u3131-\u318E\uAC00-\uD7A3]/;

describe("studio-layer-settlement-brief-perspectives", () => {
  it("builds LAYEROWNERS 30s merge brief, DO NOW blocked rule action, and 0% Hangul leakage in en locale", () => {
    const blockedSummary = evaluateLayerOwnersMergeGate(DEFAULT_LAYER_OWNER_RULES);
    const koReport = buildLayerMergeGateBriefAndPerspectives({
      rules: DEFAULT_LAYER_OWNER_RULES,
      summary: blockedSummary,
      energyState: "sharp",
      hardDeadlineToday: true,
      walkIn15m: false,
      specialistSwap: "security",
      voicePresetId: "concise-lead",
      lang: "ko",
    });

    expect(koReport.protectedBranchReady).toBe(false);
    expect(koReport.doNowAction?.ruleId).toBe("owner-rule-color");
    expect(koReport.againstCount).toBeGreaterThanOrEqual(1);
    expect(koReport.briefClipboardText).toContain("[01 Must Do]");

    const unblockedRules = approveAndPassLayerOwnerRule(DEFAULT_LAYER_OWNER_RULES, "owner-rule-color");
    const readySummary = evaluateLayerOwnersMergeGate(unblockedRules);
    const enReport = buildLayerMergeGateBriefAndPerspectives({
      rules: unblockedRules,
      summary: readySummary,
      energyState: "steady",
      hardDeadlineToday: false,
      walkIn15m: true,
      specialistSwap: "legal-ip",
      voicePresetId: "formal-partner",
      privacyMaskEnabled: true,
      lang: "en",
    });

    expect(enReport.protectedBranchReady).toBe(true);
    expect(enReport.doNowAction).toBeNull();
    expect(enReport.againstCount).toBe(0);
    expect(HANGUL_RE.test(enReport.briefClipboardText)).toBe(false);
    expect(HANGUL_RE.test(enReport.calibratedMergeMemo)).toBe(false);
    expect(enReport.advisors.every((adv) => !HANGUL_RE.test(adv.rationale))).toBe(true);
  });

  it("builds outsourcing settlement 30s brief, scope-creep risk check, PII masking, and 0% Hangul in en locale", () => {
    const ledger = summarizeDivisionSettlementLedger(DEFAULT_DIVISION_OUTSOURCING_ORDERS);
    const koReport = buildOutsourcingSettlementPerspectivesAndVoice({
      orders: DEFAULT_DIVISION_OUTSOURCING_ORDERS,
      summary: ledger,
      energyState: "steady",
      hardDeadlineToday: false,
      specialistSwap: "legal-ip",
      voicePresetId: "formal-partner",
      privacyMaskEnabled: true,
      lang: "ko",
    });

    expect(koReport.unsettledOrderCount).toBe(2);
    expect(koReport.scopeCreepOrderCount).toBe(2);
    expect(koReport.freshIdeasPaceSeed).toMatchObject({
      bottleneckStageId: "ink",
      recommendedCoreLensId: "what-they-missed",
      recommendedLensIndex: 4,
    });
    expect(koReport.doNowAction?.orderId).toBe("ord-line-1");
    expect(koReport.calibratedSettlementMemo).toContain("[주문코드-비식별]");

    const enReport = buildOutsourcingSettlementPerspectivesAndVoice({
      orders: DEFAULT_DIVISION_OUTSOURCING_ORDERS,
      summary: ledger,
      energyState: "fried",
      hardDeadlineToday: true,
      walkIn15m: true,
      specialistSwap: "editorial-pd",
      voicePresetId: "warm-creator-note",
      privacyMaskEnabled: true,
      lang: "en",
    });

    expect(enReport.calibratedSettlementMemo).toContain("[redacted-order]");
    expect(HANGUL_RE.test(enReport.briefClipboardText)).toBe(false);
    expect(HANGUL_RE.test(enReport.calibratedSettlementMemo)).toBe(false);
    expect(enReport.advisors.every((adv) => !HANGUL_RE.test(adv.rationale))).toBe(true);
  });

  it("integrates DO NOW unblock and Korean IME 229 guard inside ProductionLayerOwnersMergeGateSuite", () => {
    render(<ProductionLayerOwnersMergeGateSuite />);

    // Single accessible table region invariant preserved
    expect(screen.getAllByRole("region")).toHaveLength(1);
    expect(screen.getByText(/합본 대기 \(1개 파트 승인 필요\)/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("layer-merge-brief-toggle"));
    const sampleInput = screen.getByTestId("layer-merge-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "선화·채색 레이어 서명 부탁드립니다." } });
    // IME composing Enter (keyCode 229) must not prematurely apply
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229 });

    fireEvent.click(screen.getByTestId("layer-merge-donow-btn"));
    expect(screen.getByText(/최종 합본 잠금 가능/)).toBeTruthy();
  });

  it("integrates DO NOW settlement release and Korean IME 229 guard inside ProductionOutsourcingSettlementGuardSuite", () => {
    render(<ProductionOutsourcingSettlementGuardSuite />);

    expect(screen.getByText(/에스크로 정산 2\/4/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("settlement-guard-perspectives-toggle"));
    const sampleInput = screen.getByTestId("settlement-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "검수 완료되어 금일 에스크로 정산 진행합니다." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229 });

    fireEvent.click(screen.getByTestId("settlement-guard-donow-btn"));
    expect(screen.getByText(/에스크로 정산 3\/4/)).toBeTruthy();
  });
});
