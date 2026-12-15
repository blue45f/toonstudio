// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CompareReviewEnergyAndBriefCard } from "../../production-hub/CompareReviewEnergyAndBriefCard";
import {
  createCompareImageAnchor,
  createEmptyCompareSession,
  poolItemFromExternal,
  type CompareSession,
} from "../../production-hub/compare-review-model";
import {
  addStudioCommentReply,
  addStudioCommentThread,
  createEmptyStudioCommentsDocument,
} from "../../review/comments";
import { StudioVirtualSpaceCutHandoffBoard } from "../../virtual-space/StudioVirtualSpaceCutHandoffBoard";
import type { SpaceCutReviewPin } from "../../virtual-space/crdt/studio-virtual-space-yjs-doc";
import type { SpaceCutHandoffItem } from "../../virtual-space/studio-virtual-space-cut-handoff";
import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "../pacing/spark-pace-motion-bridge";
import {
  buildCompareReviewEnergyAndBrief,
  buildVirtualSpaceHandoffEnergyAndBrief,
} from "./handoff-comparison-brief";

const NOW = 1_760_000_000_000;

function createSampleHandoffs(): readonly SpaceCutHandoffItem[] {
  return [
    {
      id: "h-urgent-line",
      episodeLabel: "EP.04",
      cutLabel: "#12",
      fromStage: "storyboard",
      toStage: "line",
      assigneeName: "Alex",
      note: "Contact lead@studio.test for action pose lock",
      urgent: true,
      status: "in-progress",
      authorSessionId: "s-1",
      authorName: "PD",
      updatedAt: NOW - 3 * 60 * 60 * 1000,
    },
    {
      id: "h-wait-color",
      episodeLabel: "EP.04",
      cutLabel: "#15",
      fromStage: "line",
      toStage: "color",
      assigneeName: "Alex",
      note: "Base flat ready",
      urgent: false,
      status: "waiting",
      authorSessionId: "s-2",
      authorName: "Inker",
      updatedAt: NOW - 15 * 60 * 1000,
    },
    {
      id: "h-done-1",
      episodeLabel: "EP.04",
      cutLabel: "#03",
      fromStage: "lettering",
      toStage: "done",
      assigneeName: "Alex",
      note: "Locked",
      urgent: false,
      status: "done",
      authorSessionId: "s-1",
      authorName: "PD",
      updatedAt: NOW - 30 * 60 * 1000,
    },
  ];
}

function createSamplePins(): readonly SpaceCutReviewPin[] {
  return [
    {
      id: "pin-open-1",
      cutId: "#18",
      x: 42,
      y: 64,
      comment: "Check rim light edge",
      status: "open",
      authorSessionId: "s-3",
      authorName: "Director",
      createdAt: NOW - 20 * 60 * 1000,
    },
    {
      id: "pin-res-1",
      cutId: "#02",
      x: 20,
      y: 30,
      comment: "Balloon margin fixed",
      status: "resolved",
      authorSessionId: "s-3",
      authorName: "Director",
      createdAt: NOW - 60 * 60 * 1000,
    },
  ];
}

function createSampleCompareFixture(): {
  readonly session: CompareSession;
  readonly comments: ReturnType<typeof createEmptyStudioCommentsDocument>;
} {
  const itemA = poolItemFromExternal({
    assetId: "v1",
    label: "Draft v1",
    imageUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
    addedBy: "pd",
    addedAt: "2026-10-01T00:00:00.000Z",
  });
  const itemB = poolItemFromExternal({
    assetId: "v2",
    label: "Draft v2",
    imageUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
    addedBy: "pd",
    addedAt: "2026-10-01T00:05:00.000Z",
  });
  const session: CompareSession = {
    ...createEmptyCompareSession("EP.04"),
    pool: [itemA, itemB],
    panes: [itemA.source, itemB.source],
  };

  let doc = createEmptyStudioCommentsDocument();
  doc = addStudioCommentThread(
    doc,
    {
      id: "thread-urgent",
      anchor: createCompareImageAnchor(itemB.id, { x: 0.35, y: 0.5 }, itemA.id),
      author: { id: "pd-1", displayName: "Lead PD" },
      body: "[긴급] Initial collar shadow mismatch",
    },
    new Date("2026-10-01T01:00:00.000Z"),
  );
  doc = addStudioCommentReply(
    doc,
    "thread-urgent",
    {
      id: "reply-latest",
      author: { id: "art-1", displayName: "Colorist" },
      body: "Keep warm rim tone; fix only collar cast shadow",
    },
    new Date("2026-10-01T01:10:00.000Z"),
  );
  doc = addStudioCommentThread(
    doc,
    {
      id: "thread-low",
      anchor: createCompareImageAnchor(itemA.id, { x: 0.2, y: 0.2 }),
      author: { id: "pd-1", displayName: "Lead PD" },
      body: "Tiny dust speck near corner",
    },
    new Date("2026-10-01T01:15:00.000Z"),
  );

  return { session, comments: doc };
}

describe("studio-handoff-compare-energy-brief (Virtual Space + Compare Review)", () => {
  beforeEach(() => {
    resetFreshIdeasBridgeEnvelope();
    document.documentElement.lang = "ko";
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("routes Virtual Space handoffs by Sharp vs Fried energy and applies 10m starter on Deadline Today", () => {
    const handoffs = createSampleHandoffs();
    const pins = createSamplePins();

    const sharp = buildVirtualSpaceHandoffEnergyAndBrief({
      cutHandoffs: handoffs,
      reviewPins: pins,
      selfDisplayName: "Alex",
      lang: "ko",
      nowMs: NOW,
      energyState: "sharp",
    });
    expect(sharp.doNowAction?.targetId).toBe("h-urgent-line");
    expect(sharp.doNowAction?.tier).toBe("deep-work");

    const friedCalm = buildVirtualSpaceHandoffEnergyAndBrief({
      cutHandoffs: handoffs,
      reviewPins: pins,
      selfDisplayName: "Alex",
      lang: "ko",
      nowMs: NOW,
      energyState: "fried",
      hardDeadlineToday: false,
    });
    expect(friedCalm.doNowAction?.tier).toBe("low-drain");
    expect(friedCalm.deferLowEnergyActions.length).toBeGreaterThan(0);

    const friedDeadline = buildVirtualSpaceHandoffEnergyAndBrief({
      cutHandoffs: handoffs,
      reviewPins: pins,
      selfDisplayName: "Alex",
      lang: "ko",
      nowMs: NOW,
      energyState: "fried",
      hardDeadlineToday: true,
      walkIn15m: true,
    });
    expect(friedDeadline.doNowAction?.targetId).toBe("h-urgent-line");
    expect(friedDeadline.doNowAction?.estimatedMinutes).toBe(10);
    expect(friedDeadline.doNowAction?.microStarterStep).toContain("10분 첫 단계");
    expect(friedDeadline.mustDoItems.length).toBeLessThanOrEqual(2);
  });

  it("keeps English Virtual Space & Compare Review briefs 100% free of Hangul and masks sensitive tokens", () => {
    const enSpace = buildVirtualSpaceHandoffEnergyAndBrief({
      cutHandoffs: createSampleHandoffs(),
      reviewPins: createSamplePins(),
      selfDisplayName: "Alex",
      lang: "en",
      nowMs: NOW,
      energyState: "sharp",
      customCommitment: "Ping lead@studio.test before 4pm",
      privacyMaskEnabled: true,
    });
    expect(/[가-힣]/.test(enSpace.clipboardText)).toBe(false);
    expect(enSpace.clipboardText).toContain("[redacted-email]");

    const { session, comments } = createSampleCompareFixture();
    const enCompare = buildCompareReviewEnergyAndBrief({
      episodeId: "EP.04",
      session,
      comments,
      currentActor: { id: "rev-1", displayName: "Casey" },
      lang: "en",
      energyState: "sharp",
    });
    expect(/[가-힣]/.test(enCompare.clipboardText)).toBe(false);
    expect(enCompare.approvalLocked).toBe(true);
    expect(enCompare.doNowAction?.microStarterStep).toContain(
      "Keep warm rim tone; fix only collar cast shadow",
    );
  });

  it("supports DO NOW execution, Korean IME 229 guard, chat sharing, and Fresh Ideas seed handoff in StudioVirtualSpaceCutHandoffBoard", () => {
    const onAcceptHandoff = vi.fn();
    const onShareToChat = vi.fn();
    render(
      <StudioVirtualSpaceCutHandoffBoard
        cutHandoffs={createSampleHandoffs()}
        reviewPins={createSamplePins()}
        canEdit={true}
        selfDisplayName="Alex"
        nowMs={NOW}
        onCreateHandoff={vi.fn()}
        onAcceptHandoff={onAcceptHandoff}
        onAdvanceHandoff={vi.fn()}
        onRemoveHandoff={vi.fn()}
        onToggleReviewPin={vi.fn()}
        onShareToChat={onShareToChat}
      />,
    );

    fireEvent.click(screen.getByTestId("space-energy-brief-toggle"));
    fireEvent.click(screen.getByTestId("space-energy-band-fried"));
    fireEvent.click(screen.getByTestId("space-energy-donow-run"));
    expect(onAcceptHandoff).toHaveBeenCalledWith("h-wait-color");

    const commitInput = screen.getByTestId("space-brief-commitment-input");
    fireEvent.change(commitInput, { target: { value: "배경 톤 우선 확정" } });
    fireEvent.keyDown(commitInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.queryByText(/\[사전 약속\] 배경 톤 우선 확정/)).toBeNull();

    fireEvent.keyDown(commitInput, { key: "Enter" });
    expect(screen.getByText(/\[사전 약속\] 배경 톤 우선 확정/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("space-brief-chat-btn"));
    expect(onShareToChat).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("space-brief-seed-btn"));
    const envelope = loadFreshIdeasBridgeEnvelope();
    expect(envelope.paceHandoff?.handoffId).toContain("space-handoff-");
  });

  it("renders Latest-Reply-Wins urgent gate triage and sends seed to Fresh Ideas in CompareReviewEnergyAndBriefCard", () => {
    const { session, comments } = createSampleCompareFixture();
    const onEnablePinMode = vi.fn();
    render(
      <CompareReviewEnergyAndBriefCard
        episodeId="EP.04"
        session={session}
        comments={comments}
        currentActor={{ id: "rev-1", displayName: "검수자" }}
        canEdit={true}
        onEnablePinMode={onEnablePinMode}
        onAlignFirstTwoPoolItems={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("crv-energy-brief-toggle"));
    fireEvent.click(screen.getByTestId("crv-energy-band-fried"));
    fireEvent.click(screen.getByTestId("crv-energy-deadline-toggle"));

    const doNowCard = screen.getByTestId("crv-energy-donow-card");
    expect(doNowCard.textContent).toContain("10분 첫 단계");
    expect(doNowCard.textContent).toContain("Keep warm rim tone; fix only collar cast shadow");

    fireEvent.click(screen.getByTestId("crv-energy-donow-run"));
    expect(onEnablePinMode).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("crv-brief-seed-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.handoffId).toContain(
      "compare-review-EP.04",
    );
  });
});
