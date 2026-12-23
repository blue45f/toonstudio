// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { EpisodeStageHandoffSection } from "../../production-hub/EpisodeStageHandoffSection";
import { VersionSharePage } from "../../production-hub/VersionSharePage";
import { episodeStageHandoffSource } from "../../production-hub/episode-stage-handoff-source";
import { createProductionDemoProject } from "../../production-hub/production-demo";
import type { ResolvedVersionShare } from "../../production-hub/production-manuscript-version-share-api";
import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "../pacing/spark-pace-motion-bridge";
import {
  buildEpisodeStageHandoffBriefAndVoice,
  buildVersionShareBriefAndVoice,
} from "./version-release-handoff-brief";

const resolveShareMock = vi.hoisted(() => vi.fn());

vi.mock("../../production-hub/production-manuscript-version-share-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../production-hub/production-manuscript-version-share-api")>();
  return {
    ...actual,
    resolveVersionShare: (...args: unknown[]) => resolveShareMock(...args),
  };
});

function createSampleResolvedShare(
  overrides: Partial<ResolvedVersionShare> = {},
): ResolvedVersionShare {
  return {
    kind: "ok",
    permission: "comment",
    watermark: true,
    workId: "work-101",
    projectId: "proj-101",
    artifactId: "art-101",
    artifactTitle: "EP.12 Manuscript",
    workTitle: "Moonlight Atelier",
    snapshot: {
      id: "snap-12",
      artifactId: "art-101",
      name: "v2.4 Final Line",
      memo: "Check PRJ-7781 collar fold",
      revisionId: "rev-12",
      rootGraphHash: "abcdef1234567890fedcba",
      revisionKind: "ink",
      revisionMessage: "Cleaned ink layers",
      createdBy: "artist-1",
      createdAt: "2026-10-02T09:00:00.000Z",
    },
    revision: {
      id: "rev-12",
      artifactId: "art-101",
      kind: "ink",
      parentIds: ["rev-11"],
      rootGraphHash: "abcdef1234567890fedcba",
      operationFirst: 1,
      operationLast: 24,
      createdBy: "artist-1",
      deviceId: "dev-1",
      createdAt: "2026-10-02T08:55:00.000Z",
      message: "Cleaned ink layers",
    },
    ...overrides,
  };
}

describe("studio-version-share-stage-handoff-brief (EpisodeStageHandoffSection + VersionSharePage)", () => {
  beforeEach(() => {
    localStorage.clear();
    resetFreshIdeasBridgeEnvelope();
    resolveShareMock.mockReset();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
  });

  it("synthesizes stage handoff 30s brief & voice memo with 0% Hangul in English mode", () => {
    const aggregate = createProductionDemoProject();
    const episodeId = aggregate.episodes[0]?.episodeId ?? "episode-12";
    const source = episodeStageHandoffSource(aggregate, episodeId);

    const koReport = buildEpisodeStageHandoffBriefAndVoice({
      aggregate,
      episodeId,
      targetStage: "art",
      source,
      lang: "ko",
      voicePresetId: "formal-partner",
    });
    expect(koReport.advisors).toHaveLength(5);
    expect(koReport.headerLine).toContain("30초 공정 인계 브리프");
    expect(koReport.voiceCard.presetId).toBe("formal-partner");

    const enEmpty = buildEpisodeStageHandoffBriefAndVoice({
      aggregate: { ...aggregate, episodePlans: [], scenePlans: [], tasks: [] },
      episodeId: "EP.01",
      targetStage: "storyboard",
      source: { plan: null, scenePlans: [] },
      lang: "en",
      walkIn15m: true,
    });
    expect(enEmpty.againstCount).toBeGreaterThanOrEqual(1);
    expect(/[가-힣]/u.test(enEmpty.briefClipboardText)).toBe(false);
    expect(/[가-힣]/u.test(enEmpty.calibratedPartnerMemo)).toBe(false);
  });

  it("audits unwatermarked or write-enabled Version Share links and masks internal codes in English", () => {
    const riskyShare = createSampleResolvedShare({
      permission: "edit",
      watermark: false,
    });
    const enShare = buildVersionShareBriefAndVoice({
      share: riskyShare,
      lang: "en",
      specialistSwap: "security",
      privacyMaskEnabled: true,
    });
    expect(enShare.againstCount).toBeGreaterThanOrEqual(2);
    expect(enShare.calibratedPartnerMemo).toContain("[redacted-id]");
    expect(/[가-힣]/u.test(enShare.briefClipboardText)).toBe(false);
    expect(/[가-힣]/u.test(enShare.calibratedPartnerMemo)).toBe(false);
  });

  it("renders inside EpisodeStageHandoffSection with IME 229 guard and Fresh Ideas seed handoff", () => {
    const aggregate = createProductionDemoProject();
    const episodeId = aggregate.episodes[0]?.episodeId ?? "episode-12";

    render(
      <MemoryRouter>
        <EpisodeStageHandoffSection
          aggregate={aggregate}
          episodeId={episodeId}
          targetStage="review"
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("episode-stage-handoff-brief-toggle"));
    const commitInput = screen.getByTestId("stage-handoff-commitment-input");
    fireEvent.change(commitInput, { target: { value: "말풍선 여백 우선 점검" } });
    fireEvent.keyDown(commitInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.queryByText(/\[사전 약속\] 말풍선 여백 우선 점검/)).toBeNull();

    fireEvent.keyDown(commitInput, { key: "Enter" });
    expect(screen.getByText(/\[사전 약속\] 말풍선 여백 우선 점검/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("stage-handoff-seed-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.handoffId).toContain("stage-handoff-");
  });

  it("renders VersionShareBriefVoiceCard on resolved VersionSharePage with custom voice lock and seed handoff", async () => {
    resolveShareMock.mockResolvedValue({
      status: "ok",
      share: createSampleResolvedShare(),
    });

    render(
      <MemoryRouter initialEntries={["/share/version/tok-ok"]}>
        <Routes>
          <Route path="/share/version/:token" element={<VersionSharePage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.keyDown(await screen.findByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "음성 브리핑" }));

    const toggle = await screen.findByTestId("version-share-brief-voice-toggle");
    fireEvent.click(toggle);

    const sampleInput = screen.getByTestId("version-share-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "스냅샷 확인 결과 간결히 회신드립니다." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.getByTestId("version-share-voice-custom-sample").getAttribute("aria-pressed")).toBe("false");

    fireEvent.keyDown(sampleInput, { key: "Enter" });
    expect(screen.getByTestId("version-share-voice-custom-sample").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("version-share-seed-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.handoffId).toContain("version-share-snap-12");
  });
});
