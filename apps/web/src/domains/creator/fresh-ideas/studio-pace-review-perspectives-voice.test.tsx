// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { ProductionExternalReviewWizard } from "../production-hub/ProductionExternalReviewWizard";
import { ProductionReviewAdvisorVoiceCard } from "../production-hub/ProductionReviewAdvisorVoiceCard";
import { CreatorSerializationPaceBoard } from "./CreatorSerializationPaceBoard";
import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "./fresh-ideas-spark-pace-bridge";
import { computePaceSummary, createInitialPaceState } from "./serialization-pace-model";
import {
  evaluatePaceBoardAdvisoryAndVoice,
  evaluateReviewHandoffAdvisoryAndVoice,
} from "./studio-pace-review-perspectives-voice";

describe("studio-pace-review-perspectives-voice (Pace Board + External/Internal Review Memo)", () => {
  beforeEach(() => {
    localStorage.clear();
    resetFreshIdeasBridgeEnvelope();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("evaluates 5-advisor pace trade-offs, specialist swaps, flip threshold, and Hangul-free English output", () => {
    const base = createInitialPaceState("weekly-60");
    const tightState = { ...base, daysRemaining: 1 };
    const tightSummary = computePaceSummary(tightState);

    const koTight = evaluatePaceBoardAdvisoryAndVoice({
      state: tightState,
      summary: tightSummary,
      lang: "ko",
      specialistSwap: "legal-ip",
      voicePresetId: "formal-partner",
    });
    expect(koTight.advisors).toHaveLength(5);
    expect(koTight.againstCount).toBeGreaterThanOrEqual(2);
    expect(koTight.recommendedAdjustment.nextTargetCuts).toBeLessThan(tightState.targetCuts);
    expect(koTight.decisionFlipThreshold).toContain("반전 임계치");
    expect(koTight.voiceCard.presetId).toBe("formal-partner");

    const enTight = evaluatePaceBoardAdvisoryAndVoice({
      state: tightState,
      summary: tightSummary,
      lang: "en",
      specialistSwap: "editorial-pd",
      voicePresetId: "warm-creator-note",
    });
    expect(/[가-힣]/u.test(enTight.calibratedMemoText)).toBe(false);
    expect(/[가-힣]/u.test(enTight.consensusVerdict)).toBe(false);
    expect(/[가-힣]/u.test(enTight.decisionFlipThreshold)).toBe(false);
  });

  it("flags raw download leak risks on external review handoffs and masks internal codes", () => {
    const externalRisky = evaluateReviewHandoffAdvisoryAndVoice({
      mode: "external-share",
      episodeOrSubmissionLabel: "EP.12 Final",
      reviewerLabel: "Partner PD",
      laneOrPermissionLabel: "Approver",
      dueOrExpiryDays: 14,
      allowDownload: true,
      shareUrl: "/review/token-xyz",
      rawMemo: "Check PRJ-2042 if game-changer cut needs tweaks.",
      lang: "en",
      specialistSwap: "security",
      privacyMaskEnabled: true,
    });
    expect(externalRisky.againstCount).toBeGreaterThanOrEqual(2);
    expect(externalRisky.calibratedMemoText).toContain("[redacted-id]");
    expect(externalRisky.calibratedMemoText.toLowerCase()).not.toContain("game-changer");
    expect(/[가-힣]/u.test(externalRisky.calibratedMemoText)).toBe(false);
  });

  it("mounts inside CreatorSerializationPaceBoard with 1-click scope adjustment, IME 229 guard, Fresh Ideas seed, and 0% Hangul in en mode", () => {
    const { unmount } = render(<CreatorSerializationPaceBoard />);

    fireEvent.click(screen.getByTestId("pace-perspectives-voice-toggle"));
    fireEvent.click(screen.getByTestId("pace-advisor-swap-legal-ip"));
    expect(screen.getByText(/연재 계약·IP 자문/)).toBeTruthy();

    const sampleInput = screen.getByTestId("pace-voice-sample-input");
    fireEvent.change(sampleInput, {
      target: { value: "핵심 마감 일정부터 간결하게 공유드립니다." },
    });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(
      screen.getByTestId("pace-voice-preset-custom-sample").getAttribute("aria-pressed"),
    ).toBe("false");

    fireEvent.keyDown(sampleInput, { key: "Enter" });
    expect(
      screen.getByTestId("pace-voice-preset-custom-sample").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("pace-advisor-apply-btn"));
    fireEvent.click(screen.getByTestId("pace-voice-seed-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.handoffId).toContain("-adv-legal-ip-");

    unmount();
    useI18n.setState({ lang: "en" });
    render(<CreatorSerializationPaceBoard />);
    fireEvent.click(screen.getByTestId("pace-perspectives-voice-toggle"));
    expect(screen.getByTestId("creator-serialization-pace-board").textContent).not.toMatch(
      /[가-힣]/u,
    );
  });

  it("applies calibrated note in internal review mode and renders on External Review Wizard share step", async () => {
    const onApplyMemo = vi.fn();
    const { unmount } = render(
      <ProductionReviewAdvisorVoiceCard
        mode="internal-request"
        episodeOrSubmissionLabel="12화 선화"
        reviewerLabel="편집담당"
        laneOrPermissionLabel="연출·선화"
        checkpointLabels={["말풍선 가독성", "컷 연결"]}
        dueOrExpiryDays={2}
        rawMemo="봉투 문양 노출 순서 확인 요청"
        onApplyMemo={onApplyMemo}
      />,
    );

    fireEvent.click(screen.getByTestId("review-advisor-voice-toggle-internal-request"));
    fireEvent.click(screen.getByTestId("review-voice-preset-formal-partner"));
    fireEvent.click(screen.getByTestId("review-voice-apply-note-btn"));
    expect(onApplyMemo).toHaveBeenCalledTimes(1);
    expect(onApplyMemo.mock.calls[0]?.[0]).toContain("편집담당");

    unmount();
    const onCreate = vi.fn().mockResolvedValue("/production/review/p/r?token=xyz");
    render(
      <ProductionExternalReviewWizard
        submissions={[{ id: "sub-1", label: "12화 최종 제출본" }]}
        onCreate={onCreate}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    fireEvent.click(screen.getByRole("button", { name: /링크 만들기/ }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());

    const extToggle = await screen.findByTestId("review-advisor-voice-toggle-external-share");
    fireEvent.click(extToggle);
    expect(screen.getByTestId("review-voice-preview-external-share").textContent).toContain(
      "token=xyz",
    );
  });
});
