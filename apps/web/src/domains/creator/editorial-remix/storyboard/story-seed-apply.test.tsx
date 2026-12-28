// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";

import { consumeStudioAiProjectHandoff } from "../../ai/studio-ai-project-handoff";
import {
  clearPendingStudioScriptSeed,
  peekPendingStudioScriptSeed,
} from "../../lettering/studio-pending-script-seed";
import {
  applyFreshIdeasSeedToProjectPlanning,
  applyThreeCutPacketToProjectBeats,
  buildPlanningEpisodeTelemetrySource,
  handoffFreshIdeasScriptToEditor,
  undoFreshIdeasPlanningApply,
} from "../../planning/story-seed-planning-apply-bridge";
import { appendStudioEpisodeDraft } from "../../planning/studio-episode-continuation";
import { StudioProjectStoryPlanning } from "../../planning/StudioProjectStoryPlanning";
import {
  ensureStudioProjectPlanning,
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
} from "../../planning/studio-planning-store";
import {
  countPendingProposals,
  createStoryLivingSpecState,
} from "../../planning/studio-story-living-spec-store";
import {
  ensureStudioProjectFeatureSuite,
  readStudioProjectFeatureSuite,
} from "../../project/project-feature-suite-store";
import { StudioFreshIdeasV2WorkbenchCard } from "../EditorialRemixWorkbenchCard";
import { extractEpisodeTelemetryForFreshIdeas } from "../pacing/episode-cut-telemetry";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "../lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../lenses/orthogonal-lenses";
import { deidentifyInternalDraftText } from "../channel-drafts/distribution-quality";
import { buildFreshIdeasStorySeedPayload } from "./story-seed-bridge";
import { buildThreeCutStoryboardSeedPacket } from "./cut-seed-packet";

const { database } = vi.hoisted(() => {
  const values = new Map<string, string>();
  const database = {
    kvGet: vi.fn(async (namespace: string, key: string) => values.get(`${namespace}/${key}`) ?? null),
    kvSet: vi.fn(async (namespace: string, key: string, raw: string) => { values.set(`${namespace}/${key}`, raw); }),
    kvDelete: vi.fn(async (namespace: string, key: string) => { values.delete(`${namespace}/${key}`); }),
    asAsyncKeyValueStore(namespace: string): StudioAsyncKeyValueStore {
      return {
        get: (key) => database.kvGet(namespace, key),
        set: (key, value) => database.kvSet(namespace, key, value),
        delete: (key) => database.kvDelete(namespace, key),
      };
    },
    reset: () => values.clear(),
  };
  return { database };
});

vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
  resetFailedStudioLocalDatabaseOwnership: async () => false,
}));

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ data: null, loading: false, error: null, reload: () => {} }),
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPendingStudioScriptSeed();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas quality inspector, hybrid seed export, and non-destructive StudioProjectStoryPlanning bridge", () => {
  it("exposes live orthogonality & specificity tokens, masks Project codenames, and exports 40/60 hybrid Story Seeds", async () => {
    expect(deidentifyInternalDraftText("새벽별 고객사와 Project Atlas의 45억원 계약")).toBe(
      "국내 중견 파트너사와 [내부 프로젝트 비식별화]의 [비공개 매출·비용 구간] 계약",
    );

    const onExportStorySeed = vi.fn();
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="새벽별 고객사 Project Atlas 파이프라인"
        sourceSummaryKo="새벽별 고객사와 Project Atlas 팀이 45억원 예산으로 주간 70컷 3D 배경 기준선을 잠근다."
        onExportStorySeed={onExportStorySeed}
      />,
    );

    expect(screen.getByTestId("fresh-ideas-overlap-readout").textContent).toContain("한계 45%");
    expect(screen.getByTestId("fresh-ideas-specificity-readout").textContent).toContain("통과");

    fireEvent.click(screen.getByTestId("fresh-ideas-quality-inspector-toggle"));
    expect(screen.getByTestId("fresh-ideas-quality-inspector-body").textContent).toContain(
      "직접 인용구 원문 일치",
    );

    // Top-level inspector privacy toggle syncs with Mode B confidential de-identification
    fireEvent.click(screen.getByTestId("fresh-ideas-inspector-privacy-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    const modeBText = screen.getByTestId("fresh-ideas-mode-b-panel").textContent ?? "";
    expect(modeBText).not.toContain("Project Atlas");
    expect(modeBText).toContain("[내부 프로젝트 비식별화]");

    // Mode C: direct 40/60 hybrid Story Seed export
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-export-hybrid-seed-btn"));
    await waitFor(() => expect(onExportStorySeed).toHaveBeenCalledTimes(1));
    expect(onExportStorySeed.mock.calls[0]?.[0]?.lensLabelKo).toContain("+");
  });

  it("현재 화를 고쳐 다음 세 화와 함께 저장한 뒤에는 이전 시드로 기획과 컷을 되돌리지 않는다", () => {
    const storage = window.localStorage;
    const projectId = "seed-episode-sequence";
    const first = ensureStudioProjectPlanning(storage, projectId).plans[0];
    const bundle = ingestFreshIdeasSources([{
      id: "library", title: "봉인된 서고", kind: "article", content: "서연이 침수 도서관에서 봉인된 서고의 열쇠를 발견한다.",
    }]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const lens = lenses[0];
    if (!first || !lens) throw new Error("첫 화와 아이디어가 필요해요.");
    const { nextPlanning, undoToken } = applyFreshIdeasSeedToProjectPlanning({
      storage, projectId, episodeId: first.episodeId,
      payload: buildFreshIdeasStorySeedPayload({
        sourceTitle: first.title, lens, lenses, targetPersonaKo: bundle.targetPersonaKo, register: "haeyo", preservedUrls: [],
      }),
    });
    const applied = nextPlanning?.plans[0];
    if (!nextPlanning || !applied) throw new Error("시드를 반영하지 못했어요.");
    const edited = { ...applied, synopsis: "열쇠를 다시 숨긴다.", readerReactionMemo: "도입부 유지" };
    const saved = appendStudioEpisodeDraft(storage, nextPlanning, edited, [2, 3, 4].map(episodeNumber => ({
      episodeNumber, title: `${episodeNumber}화`, body: `서연이 ${episodeNumber}번째 문을 연다.`, targetCutCount: 5,
    })));
    if (!saved) throw new Error("다음 세 화를 저장하지 못했어요.");
    const suite = readStudioProjectFeatureSuite(storage, projectId);
    expect(undoFreshIdeasPlanningApply(storage, undoToken)).toBeNull();
    expect(readStudioProjectPlanning(storage, projectId)).toEqual(saved.planning);
    expect(readStudioProjectFeatureSuite(storage, projectId)).toEqual(suite);
  });

  it("applies Fresh Ideas seeds & 4-cut packets non-destructively to episode plans, living spec proposals, and storyBeats with 1-click Undo", () => {
    const projectId = "proj-fi-bridge";
    const initialPlanning = ensureStudioProjectPlanning(window.localStorage, projectId);
    const firstPlan = initialPlanning.plans[0]!;
    saveStudioEpisodePlan(window.localStorage, projectId, {
      ...firstPlan,
      title: "등불지기의 서약",
      logline: "서연이 봉인된 서고 열쇠를 발견한다.",
      goal: "서고 봉인 해제 조건 확인",
      coreConflict: "길드 감시자의 추격",
      turningPoints: ["서고 잠입", "열쇠 발광"],
    });

    const livingSpecKey = `toonstudio:story-living-spec:v1:${encodeURIComponent(projectId)}`;
    const livingState = createStoryLivingSpecState({ projectId });
    window.localStorage.setItem(
      livingSpecKey,
      JSON.stringify({
        schemaVersion: 1,
        projectId,
        state: livingState,
        cutApprovals: {},
        updatedAt: "2026-12-05T00:00:00.000Z",
      }),
    );

    const refreshedPlan = readStudioProjectPlanning(window.localStorage, projectId)!.plans[0]!;
    const telemetrySource = buildPlanningEpisodeTelemetrySource(refreshedPlan, "1화");
    const telemetry = extractEpisodeTelemetryForFreshIdeas(telemetrySource);
    expect(telemetry.cutCount).toBe(2);

    const bundle = ingestFreshIdeasSources([
      {
        id: "plan-src",
        title: "1화 · 등불지기의 서약",
        kind: "article",
        content: "서연이 봉인된 서고 열쇠를 발견하고 길드 감시자의 추격 속에서 금기 규칙을 역이용한다.",
      },
    ]);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstruction);
    const seedPayload = buildFreshIdeasStorySeedPayload({
      sourceTitle: "1화 · 등불지기의 서약",
      lens: lenses[0]!,
      lenses,
      targetPersonaKo: bundle.targetPersonaKo,
      register: "haeyo",
      preservedUrls: [],
    });
    const packet4 = buildThreeCutStoryboardSeedPacket({
      lens: lenses[2]!,
      telemetry,
      sourceTitle: "1화 · 등불지기의 서약",
      register: "haeyo",
      preservedUrls: [],
      cutCountOption: 4,
    });

    const baselineBeatCount = ensureStudioProjectFeatureSuite(window.localStorage, projectId).storyBeats.length;
    const applied = applyFreshIdeasSeedToProjectPlanning({
      storage: window.localStorage,
      projectId,
      episodeId: refreshedPlan.episodeId,
      payload: seedPayload,
    });
    const afterPlan = applied.nextPlanning!.plans[0]!;
    expect(afterPlan.goal).toContain("서고 봉인 해제 조건 확인");
    expect(afterPlan.goal).toContain("[리믹스 시드]");
    expect(afterPlan.turningPoints.length).toBeGreaterThan(2);

    const suiteAfterSeed = readStudioProjectFeatureSuite(window.localStorage, projectId)!;
    expect(suiteAfterSeed.storyBeats).toHaveLength(baselineBeatCount + seedPayload.cutSeed.cuts.length);

    const persistedLivingAfter = JSON.parse(window.localStorage.getItem(livingSpecKey)!);
    expect(countPendingProposals(persistedLivingAfter.state)).toBe(1);

    const href = handoffFreshIdeasScriptToEditor(
      window.sessionStorage,
      projectId,
      seedPayload.cutSeed.scriptText,
    );
    expect(href).toBe(`/studio/work/${projectId}/comic`);
    expect(consumeStudioAiProjectHandoff(window.sessionStorage, projectId)?.tool).toBe("composition");
    expect(peekPendingStudioScriptSeed(window.sessionStorage)?.scriptText).toContain("[컷 1");

    const undonePlanning = undoFreshIdeasPlanningApply(window.localStorage, applied.undoToken);
    expect(undonePlanning?.plans[0]?.goal).toBe("서고 봉인 해제 조건 확인");
    expect(readStudioProjectFeatureSuite(window.localStorage, projectId)!.storyBeats).toHaveLength(baselineBeatCount);
    const persistedLivingUndone = JSON.parse(window.localStorage.getItem(livingSpecKey)!);
    expect(countPendingProposals(persistedLivingUndone.state)).toBe(0);

    const beforePacketPlan = readStudioProjectPlanning(window.localStorage, projectId)!.plans[0]!;
    const packetUndo = applyThreeCutPacketToProjectBeats({
      storage: window.localStorage,
      projectId,
      episodeId: beforePacketPlan.episodeId,
      packet: packet4,
    });
    expect(packetUndo.summaryKo).toContain("4컷 콘티 초안 패킷");
    expect(packetUndo.previousPlan?.turningPoints).toEqual(beforePacketPlan.turningPoints);
    const afterPacketPlan = readStudioProjectPlanning(window.localStorage, projectId)!.plans[0]!;
    expect(afterPacketPlan.turningPoints.length).toBeGreaterThan(beforePacketPlan.turningPoints.length);
    expect(afterPacketPlan.synopsis).toContain("[컷 1");
    expect(readStudioProjectFeatureSuite(window.localStorage, projectId)!.storyBeats).toHaveLength(baselineBeatCount + 4);
    undoFreshIdeasPlanningApply(window.localStorage, packetUndo);
    const restoredAfterPacketUndo = readStudioProjectPlanning(window.localStorage, projectId)!.plans[0]!;
    expect(restoredAfterPacketUndo.turningPoints).toEqual(beforePacketPlan.turningPoints);
    expect(restoredAfterPacketUndo.synopsis).toBe(beforePacketPlan.synopsis);
    expect(readStudioProjectFeatureSuite(window.localStorage, projectId)!.storyBeats).toHaveLength(baselineBeatCount);
  });

  it("wires StudioProjectStoryPlanning UI end-to-end from Fresh Ideas disclosure to non-destructive apply, editor handoff, and Undo", async () => {
    const projectId = "proj-fi-ui";
    const initialUiBeats = ensureStudioProjectFeatureSuite(window.localStorage, projectId).storyBeats.length;
    render(<StudioProjectStoryPlanning projectId={projectId} view="episodes" />);
    await waitFor(() => expect(screen.getByRole<HTMLFieldSetElement>("group", { name: "컷 원고 연동 생성·인계" }).disabled).toBe(false));

    const disclosure = screen.getByTestId("story-planning-fresh-ideas-disclosure");
    fireEvent.click(disclosure.querySelector("summary")!);

    const modeCBtn = await screen.findByTestId(
      "fresh-ideas-mode-mode-c-ecosystem",
      {},
      { timeout: 5000 },
    );
    fireEvent.click(modeCBtn);
    fireEvent.click(screen.getByTestId("fresh-ideas-export-story-seed-btn"));

    const applyBtn = await screen.findByTestId(
      "story-planning-apply-fresh-ideas-seed-btn",
      {},
      { timeout: 5000 },
    );
    fireEvent.click(applyBtn);

    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toContain(
      "사본으로 반영했어요",
    );
    expect(
      readStudioProjectFeatureSuite(window.localStorage, projectId)!.storyBeats.length,
    ).toBeGreaterThanOrEqual(initialUiBeats + 4);
    expect(
      screen.getByTestId("story-planning-open-editor-handoff-link").getAttribute("href"),
    ).toBe(`/studio/work/${projectId}/comic`);

    fireEvent.click(screen.getByTestId("story-planning-undo-fresh-seed-btn"));
    expect(readStudioProjectFeatureSuite(window.localStorage, projectId)!.storyBeats).toHaveLength(initialUiBeats);
  });
});
