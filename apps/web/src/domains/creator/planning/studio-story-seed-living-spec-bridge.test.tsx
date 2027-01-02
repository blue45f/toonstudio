// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";

import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import { buildThreeCutStoryboardSeedPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import { buildFreshIdeasStorySeedPayload } from "../editorial-remix/storyboard/story-seed-bridge";
import { StudioProjectStoryPlanning } from "./StudioProjectStoryPlanning";
import { clearPlotrMemoryStoreForTest, loadPlotrDocumentSync, savePlotrDocument } from "./story-beats/story-beat-device-store";
import { splitPlotrCut } from "./story-beats/story-beat-script-cut-engine";
import {
  applyFreshIdeasToPlotrAtelier,
  buildLivingSpecProposalsFromStorySeed,
  buildLivingSpecProposalsFromStoryboardPacket,
  deriveEpisodeTelemetryFromPlanningSurfaces,
  deriveReviewFeedbackForFreshIdeas,
  enqueueFreshIdeasBatchIntoLivingSpecState,
  ensureParentEdgesForStoryNodes,
  normalizeFreshIdeasScriptForPlotr,
} from "./studio-story-seed-living-spec-bridge";
import { updateStudioProjectStory } from "../project/project-feature-adapters";
import { EMPTY_STORY_BIBLE_NARRATIVE } from "./studio-character-profile";
import { ensureStudioProjectPlanning, saveStudioEpisodePlan } from "./studio-planning-store";
import {
  approveAiProposal,
  countPendingProposals,
  createStoryLivingSpecState,
  createStoryNode,
  createStoryNodeId,
  runIncrementalSixPerspectiveReview,
} from "./studio-story-living-spec-store";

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

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ data: null, loading: false, error: null }),
}));

vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
  resetFailedStudioLocalDatabaseOwnership: async () => false,
}));

const SAMPLE_REF_LINK = ["https", "://", "example.test/living-spec-sync"].join("");

function buildFixtureLenses() {
  const bundle = ingestFreshIdeasSources([
    {
      id: "src-bridge-1",
      title: "침수 도서관 1화 연출 메모",
      kind: "article",
      content:
        "서연이 침수 도서관 문턱에서 은인장 편지를 발견하지만 등불지기 길드의 봉인 규칙 때문에 진실을 숨긴다.",
      url: SAMPLE_REF_LINK,
    },
  ]);
  const decon = deconstructFreshIdeasThesis(bundle);
  return generateFiveOrthogonalLenses(bundle, decon);
}

function seedProject(projectId: string) {
  const initial = ensureStudioProjectPlanning(window.localStorage, projectId, "2026-12-05T00:00:00.000Z");
  const plan = initial.plans[0]!;
  saveStudioEpisodePlan(window.localStorage, projectId, {
    ...plan,
    title: "침수 도서관의 봉인",
    logline: "서연이 침수 도서관 문턱에서 은인장 편지를 열어 본다.",
    synopsis: "자정이 가까워질수록 도서관 수위가 내려가고 숨겨진 계단이 드러난다.",
    turningPoints: ["편지 발견", "봉인 확인"],
  });
  updateStudioProjectStory(window.localStorage, projectId, {
    bible: {
      projectId,
      characters: [
        {
          id: "char-seoyeon",
          name: "서연",
          aliases: [],
          defaultCostumeId: null,
          defaultAppearanceId: null,
        },
      ],
      locations: [{ id: "loc-lib", name: "침수 도서관" }],
      facts: [],
    },
    states: [],
    transitions: [],
    narrative: EMPTY_STORY_BIBLE_NARRATIVE,
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPlotrMemoryStoreForTest();
  database.reset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("studio-story-seed-living-spec-bridge 순수 변환·멱등 큐·6관점 역피드백 검증", () => {
  it("4컷 콘티 패킷을 리빙 스펙 제안 배치(EP + 4컷)로 변환하고 승인 후 6관점 증분 검수에서 사각지대 역피드백을 도출한다", () => {
    const lens = buildFixtureLenses()[0]!;
    const packet = buildThreeCutStoryboardSeedPacket({
      lens,
      sourceTitle: "침수 도서관 1화",
      cutCountOption: 4,
      register: "haeyo",
    });

    const batch = buildLivingSpecProposalsFromStoryboardPacket(packet, {
      episodeNumber: 1,
      locationNameKo: "침수 도서관",
      actorNames: ["서연"],
      createdAt: "2026-12-05T03:00:00.000Z",
    });

    expect(batch.proposals).toHaveLength(5);
    expect(batch.proposals[0]?.targetEntityId).toBe("EP:EP-01");
    expect(batch.proposals[4]?.targetEntityId).toBe("CUT:EP-01-C04");
    expect(batch.proposals[0]?.evidenceCitations?.[0]?.sourceDocId).toBe(SAMPLE_REF_LINK);
    expect(batch.proposals[1]?.proposedSnapshot?.rightsAssets?.[0]?.sourceRef).toBe(SAMPLE_REF_LINK);

    const epNode = createStoryNode({
      id: createStoryNodeId("EP", "EP-01"),
      title: "1화",
      summary: "초기 요약",
    });
    const cut1Node = createStoryNode({
      id: createStoryNodeId("CUT", "EP-01-C01"),
      title: "1컷",
      summary: "초기 1컷",
      parentKey: epNode.key,
    });
    const baseState = createStoryLivingSpecState({
      projectId: "proj-idem",
      nodes: [epNode, cut1Node],
      edges: [{ id: "e1", fromKey: epNode.key, toKey: cut1Node.key, relation: "parent" }],
    });

    const firstEnqueue = enqueueFreshIdeasBatchIntoLivingSpecState(baseState, batch);
    expect(firstEnqueue.addedCount).toBe(5);
    expect(countPendingProposals(firstEnqueue.state)).toBe(5);

    const secondEnqueue = enqueueFreshIdeasBatchIntoLivingSpecState(firstEnqueue.state, batch);
    expect(secondEnqueue.addedCount).toBe(0);
    expect(secondEnqueue.skippedCount).toBe(5);

    const cut4Proposal = firstEnqueue.state.proposals.find(
      (p) => p.targetEntityId === "CUT:EP-01-C04",
    )!;
    const approved = ensureParentEdgesForStoryNodes(
      approveAiProposal(firstEnqueue.state, cut4Proposal.id, "2026-12-05T03:05:00.000Z"),
    );
    expect(
      approved.edges.some(
        (e) => e.fromKey === "EP:EP-01" && e.toKey === "CUT:EP-01-C04" && e.relation === "parent",
      ),
    ).toBe(true);

    // 6관점 증분 검수 실행 시 reference-only 출처 소재가 rights_bom(심각)으로 포착되고 legal-ip-risk 사각지대로 역매핑된다
    const reviewed = runIncrementalSixPerspectiveReview(approved, "2026-12-05T03:10:00.000Z");
    const feedback = deriveReviewFeedbackForFreshIdeas({ livingSpecState: reviewed, episodeNumber: 1 });
    expect(feedback).not.toBeNull();
    expect(feedback?.recommendedBlindSpotAxis).toBe("legal-ip-risk");
    expect(feedback?.recommendedCoreLensId).toBe("what-they-missed");
    expect(feedback?.recommendedExtendedLensId).toBe("workflow-stack");
    expect(feedback?.criticalCount).toBeGreaterThanOrEqual(1);
    expect(feedback?.summaryBadgeKo).toContain("저작권·권리 정합성");
  });

  it("Fresh Ideas 대본 마커·독백·나레이션을 Plotr 표준 컷 카드로 정규화하고 역방향 실측 텔레메트리를 추출한다", async () => {
    const lens = buildFixtureLenses()[1]!;
    const packet = buildThreeCutStoryboardSeedPacket({
      lens,
      sourceTitle: "침수 도서관 1화",
      cutCountOption: 4,
      register: "haeyo",
    });

    const normalized = normalizeFreshIdeasScriptForPlotr(packet.scriptText);
    expect(normalized).toContain("[컷 1]");
    expect(normalized).toContain("[컷 4]");
    expect(normalized).not.toMatch(/\[컷\s*\d+\s*-/u);

    const doc = await applyFreshIdeasToPlotrAtelier({
      projectId: "proj-plotr-sync",
      episodeId: "ep-1",
      packet,
    });
    expect(doc.format).toBe("cuttoon");
    expect(doc.cuts).toHaveLength(4);
    expect(doc.cuts.every((c) => c.dialogues.length >= 1 && c.bubblesApplied)).toBe(true);
    expect(loadPlotrDocumentSync("proj-plotr-sync").cuts).toHaveLength(4);

    const reverse = deriveEpisodeTelemetryFromPlanningSurfaces({
      episodeTitleKo: "1화 · 침수 도서관",
      episodeNumber: 1,
      plotrDocument: doc,
    });
    expect(reverse.activeBindingSource).toBe("plotr-atelier");
    expect(reverse.activeCutCount).toBe(4);
    expect(reverse.cutSummaryLinesKo).toHaveLength(4);

    const seedPayload = buildFreshIdeasStorySeedPayload({
      lens,
      sourceTitle: "침수 도서관 1화",
      preservedUrls: [SAMPLE_REF_LINK],
    });
    const seedBatch = buildLivingSpecProposalsFromStorySeed(seedPayload, { episodeNumber: 1 });
    expect(seedBatch.proposals.length).toBe(1 + seedPayload.cutSeed.cuts.length);
  });
});

describe("StudioProjectStoryPlanning 폐루프 통합 검증 (Fresh Ideas ↔ Living Spec ↔ 6관점 검수 ↔ Plotr Atelier)", () => {
  it("아틀리에 기기 저장이 대기하거나 실패했을 때 저장 성공을 표시하지 않는다", async () => {
    const projectId = "proj-delayed-atelier-storage";
    seedProject(projectId);
    const original = (await savePlotrDocument({ ...loadPlotrDocumentSync(projectId), rawScript: "보존할 기존 대본" })).document;
    render(<MemoryRouter initialEntries={[`/studio/p/${projectId}/story?view=episodes`]}>
      <StudioProjectStoryPlanning projectId={projectId} view="episodes" />
    </MemoryRouter>);
    await waitFor(() => expect(screen.getByRole<HTMLFieldSetElement>("group", { name: "컷 원고 연동 생성·인계" }).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("story-planning-fresh-ideas-disclosure").querySelector("summary")!);
    await act(async () => { await vi.dynamicImportSettled(); });
    const workbench = await screen.findByTestId("studio-fresh-ideas-v2-workbench");
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    const button = await screen.findByTestId<HTMLButtonElement>("story-planning-send-packet-atelier-btn");

    database.kvSet.mockClear();
    let rejectWrite: ((error: Error) => void) | undefined;
    database.kvSet.mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectWrite = reject; }));
    fireEvent.click(button);
    await waitFor(() => expect(database.kvSet).toHaveBeenCalledTimes(1));
    expect(button.disabled).toBe(true);
    expect(screen.queryByText(/컷을 연결했어요/u)).toBeNull();
    expect(loadPlotrDocumentSync(projectId)).toEqual(original);
    const reject = rejectWrite;
    if (!reject) throw new Error("기기 저장 요청이 시작되지 않았습니다.");
    await act(async () => reject(new Error("Device write unavailable")));

    expect((await screen.findByRole("alert")).textContent).toBe("Device write unavailable");
    expect(loadPlotrDocumentSync(projectId)).toEqual(original);
    expect(screen.queryByText(/컷을 연결했어요/u)).toBeNull();
    expect(screen.getByTestId("story-planning-storyboard-packet-banner").textContent).toContain("3컷");
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(await screen.findByText("대본·컷 아틀리에에 3컷을 연결했어요.")).toBeTruthy();
    expect(loadPlotrDocumentSync(projectId).cuts).toHaveLength(3);
  });

  it("패킷 생성 → 리빙 스펙 승인 → 6관점 증분 검수 사각지대 역피드백 & 보완 렌즈 전환 → 아틀리에 컷 분할까지 동작한다", async () => {
    const projectId = "proj-e2e-closed-loop";
    seedProject(projectId);

    render(
      <MemoryRouter initialEntries={[`/studio/p/${projectId}/story?view=episodes`]}>
        <StudioProjectStoryPlanning projectId={projectId} view="episodes" />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole<HTMLFieldSetElement>("group", { name: "컷 원고 연동 생성·인계" }).disabled).toBe(false));
    const freshDisclosure = screen.getByTestId("story-planning-fresh-ideas-disclosure");
    fireEvent.click(freshDisclosure.querySelector("summary")!);
    await act(async () => { await vi.dynamicImportSettled(); });
    const freshWorkbench = await screen.findByTestId("studio-fresh-ideas-v2-workbench");
    expect(within(freshWorkbench).getByTestId("fresh-ideas-v3-metric-cuts").textContent).toContain(
      "0컷 (빈 원고)",
    );

    fireEvent.click(within(freshWorkbench).getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(within(freshWorkbench).getByTestId("fresh-ideas-v3-generate-storyboard-btn"));

    const packetBanner = await screen.findByTestId("story-planning-storyboard-packet-banner");
    expect(packetBanner.textContent).toContain("4컷 콘티 초안 패킷");

    fireEvent.click(screen.getByTestId("story-planning-enqueue-packet-living-spec-btn"));

    const livingWorkbench = await screen.findByTestId("studio-story-living-spec-workbench", {}, { timeout: 4000 });
    const diffGate = await within(livingWorkbench).findByTestId("studio-ai-proposal-diff-gate");
    expect(diffGate.textContent).toContain("EP-01 콘티 시드 동기화");
    expect(diffGate.textContent).toContain("EP-01-C04");

    const approveButtons = within(diffGate).getAllByRole("button", { name: "승인" });
    fireEvent.click(approveButtons[approveButtons.length - 2]!);

    await waitFor(() => {
      expect(within(freshWorkbench).getByTestId("fresh-ideas-v3-telemetry-mode").textContent).toBe(
        "열린 원고 실측 바인딩",
      );
    });

    // 리빙 스펙 '6관점 증분 검수' 실행 -> Fresh Ideas 상단에 역피드백 배너가 자동 표출되고 1클릭 보완 렌즈 전환이 동작한다
    fireEvent.click(within(livingWorkbench).getByTestId("living-spec-tab-review-drawer"));
    const reviewDrawer = await within(livingWorkbench).findByTestId("studio-six-perspective-review-drawer", {}, { timeout: 4000 });
    fireEvent.click(within(reviewDrawer).getByRole("button", { name: "증분 재검수" }));

    const feedbackBanner = await within(freshWorkbench).findByTestId("fresh-ideas-review-feedback-banner");
    expect(feedbackBanner.textContent).toContain("6관점 검수 역피드백");
    fireEvent.click(within(feedbackBanner).getByTestId("fresh-ideas-apply-review-focus-btn"));
    expect(within(freshWorkbench).getByTestId("fresh-ideas-toggle-extended-lens").className).toContain(
      "border-accent",
    );

    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));

    const atelier = await screen.findByTestId("plotr-story-atelier-workbench", {}, { timeout: 4000 });
    await waitFor(() => {
      expect(
        (within(atelier).getByTestId("plotr-script-textarea") as HTMLTextAreaElement).value,
      ).toContain("[컷 4]");
    });
    expect(within(freshWorkbench).getByTestId("fresh-ideas-v3-metric-cuts").textContent).toContain(
      "4컷",
    );

    const currentPlotr = loadPlotrDocumentSync(projectId);
    await act(async () => {
      await savePlotrDocument({
        ...currentPlotr,
        cuts: splitPlotrCut(currentPlotr.cuts, currentPlotr.cuts[0]!.id),
      });
    });

    await waitFor(() => {
      expect(within(freshWorkbench).getByTestId("fresh-ideas-v3-metric-cuts").textContent).toContain(
        "5컷",
      );
    });
    expect(screen.getByTestId("story-planning-bidirectional-sync-status").textContent).toContain(
      "대본·컷 아틀리에 실측 5컷",
    );
  });
});
