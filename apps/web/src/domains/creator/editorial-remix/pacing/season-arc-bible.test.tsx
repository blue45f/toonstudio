// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyStoryboardCutDialogueOverride,
  auditStoryboardCliffhangerPull,
  buildMeetingMessengerPreReadKo,
  buildMeetingPrepBrief,
  buildModeBToSkillChainRelayPayload,
  buildSerializedArcBiblePack,
  buildThreeCutStoryboardSeedPacket,
  deconstructFreshIdeasThesis,
  evaluateStoryboardVoiceRehearsal,
  expandLensToChannelDraft,
  ingestFreshIdeasSources,
  runFreshIdeasModeCWorkflow,
  sharpenStoryboardPacingAndCliffhanger,
  StudioFreshIdeasV2WorkbenchCard,
} from "../../public/editorial-remix-workbench";
import {
  applySerializedArcBibleToProjectPlanning,
  undoFreshIdeasPlanningApply,
} from "../../planning/story-seed-planning-apply-bridge";
import {
  ensureStudioProjectPlanning,
  readStudioProjectPlanning,
  saveStudioEpisodePlan,
} from "../../planning/studio-planning-store";
import { generateFiveOrthogonalLenses } from "../lenses/orthogonal-lenses";

const { database } = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    database: {
      kvGet: vi.fn(async (namespace: string, key: string) => store.get(`${namespace}:${key}`) ?? null),
      kvSet: vi.fn(async (namespace: string, key: string, raw: string) => {
        store.set(`${namespace}:${key}`, raw);
      }),
      reset: () => {
        store.clear();
      },
    },
  };
});

vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

function planningArcFixture() {
  const sourceTitle = "등불지기의 서약";
  const bundle = ingestFreshIdeasSources([{ id: "planning-arc", title: sourceTitle, kind: "article", content: "서연이 봉인된 서고 열쇠를 발견해서 길드 감시자를 따돌린다." }]);
  const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
  const modeC = runFreshIdeasModeCWorkflow({
    sourceTitle, targetPersonaKo: "웹툰 작가", lenses, seriesPartCount: 3, register: "haeyo",
  });
  return buildSerializedArcBiblePack({ modeC, lenses, sourceTitle, register: "haeyo", cutCountOption: 3 });
}

describe("시즌 아크 기획 반영", () => {
  it.each(["approved", "locked"] as const)("%s 원본을 보존하고 승인 없는 초안을 추가한다", (status) => {
    const storage = window.localStorage;
    const projectId = "arc-protected";
    const plan = ensureStudioProjectPlanning(storage, projectId).plans[0]!;
    const canonical = saveStudioEpisodePlan(storage, projectId, {
      ...plan, title: "확정 1화", status, approvedByAssignmentIds: ["pd-approval"], synopsis: "승인된 원고",
    }).plans[0]!;
    const { nextPlanning, undoToken } = applySerializedArcBibleToProjectPlanning({
      storage, projectId, arcPack: planningArcFixture(),
    });
    expect(nextPlanning.plans.find((row) => row.episodeId === canonical.episodeId)).toEqual(canonical);
    const draft = nextPlanning.plans.find((row) => row.episodeNumber === 1 && row.episodeId !== canonical.episodeId);
    expect(draft).toMatchObject({ status: "draft", approvedByAssignmentIds: [], narrativeRevisionRef: null });
    expect(draft?.synopsis).toContain("[컷 1");
    expect(nextPlanning.season.episodeOrder).toContain(draft?.episodeId);
    const restored = undoFreshIdeasPlanningApply(storage, undoToken);
    expect(restored?.plans).toEqual([canonical]);
    expect(restored?.season.episodeOrder).toEqual([canonical.episodeId]);
  });

  it("되돌릴 때 해당 반영분만 복구하고 이후 수정한 대상 및 다른 회차는 보존한다", () => {
    const storage = window.localStorage;
    const projectId = "arc-intervening-edit";
    const first = ensureStudioProjectPlanning(storage, projectId).plans[0]!;
    const second = { ...first, episodeId: "episode-2", episodeNumber: 2, title: "기존 2화", synopsis: "기존 2화 설명" };
    const unrelated = { ...first, episodeId: "episode-9", episodeNumber: 9, title: "9화 이전 제목" };
    saveStudioEpisodePlan(storage, projectId, second);
    saveStudioEpisodePlan(storage, projectId, unrelated);
    const { nextPlanning, undoToken } = applySerializedArcBibleToProjectPlanning({
      storage, projectId, arcPack: planningArcFixture(),
    });
    const editedFirst = { ...nextPlanning.plans.find((row) => row.episodeId === first.episodeId)!, title: "1화 나중 수정" };
    saveStudioEpisodePlan(storage, projectId, editedFirst);
    saveStudioEpisodePlan(storage, projectId, { ...unrelated, title: "9화 나중 수정" });
    undoFreshIdeasPlanningApply(storage, undoToken);
    const stored = readStudioProjectPlanning(storage, projectId)!;
    expect(stored.plans.find((row) => row.episodeId === first.episodeId)?.title).toBe("1화 나중 수정");
    expect(stored.plans.find((row) => row.episodeId === second.episodeId)?.synopsis).toBe(second.synopsis);
    expect(stored.plans.find((row) => row.episodeNumber === 9)?.title).toBe("9화 나중 수정");
    expect(stored.plans.some((row) => row.episodeNumber === 3)).toBe(false);
  });
});

describe("Fresh Ideas Storyboard Auto-Sharpen, Serialized Arc Bible & Meeting Pre-Read Suite", () => {
  it("auto-sharpens over-breath balloons and exposition-heavy final cuts to strong-pull (>=82) while preserving [측정 필요]", () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "sharpen-src",
        title: "로판 황성 연회장 외곽선 잠금",
        kind: "article",
        content:
          "주간 70컷 제작에서 3D 배경과 인물 선화 1.35px 기준선을 맞추면 반려율을 줄인다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const basePacket = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      sourceTitle: "로판 황성 연회장",
      register: "haeyo",
      cutCountOption: 3,
    });

    // Inject an over-breath cut 1 (>45 chars, >4.5s) and an exposition-heavy final cut 3
    let bloatedPacket = applyStoryboardCutDialogueOverride(
      basePacket,
      1,
      "따라서 우리가 이번 주 회의에서 모든 배경 레이어와 선굵기 수치와 그림자 옵션을 한꺼번에 전부 다 설명하고 정리해서 마무리했어요.",
    );
    bloatedPacket = applyStoryboardCutDialogueOverride(
      bloatedPacket,
      3,
      "결론적으로 모든 황성 연회장 배경 선굵기 편차 문제와 주간 어시스턴트 검수 병목 현상이 오늘 회의에서 완전히 해결됐어요!!",
    );

    expect(evaluateStoryboardVoiceRehearsal(bloatedPacket.cuts).allSingleBreathPassed).toBe(false);
    expect(auditStoryboardCliffhangerPull(bloatedPacket).gradeId).toBe("exposition-heavy");

    const sharpened = sharpenStoryboardPacingAndCliffhanger(bloatedPacket);
    expect(sharpened.changedCutNumbers).toEqual(expect.arrayContaining([1, 3]));
    expect(sharpened.afterVoice.allSingleBreathPassed).toBe(true);
    expect(sharpened.packet.allCutsMobileLegible).toBe(true);
    expect(sharpened.afterCliffhanger.gradeId).toBe("strong-pull");
    expect(sharpened.afterCliffhanger.totalPullScore).toBeGreaterThanOrEqual(82);
    expect(sharpened.packet.cuts[2]!.dialogueDraftKo).toContain("?");

    // Verify [측정 필요] tag preservation when sharpening unmeasured 0-cut fallback lines
    const taggedPacket = applyStoryboardCutDialogueOverride(
      basePacket,
      3,
      "[측정 필요] 따라서 아직 측정되지 않은 배경 비율 설명 문장을 길게 나열하며 정리하면 완료했어요.",
    );
    const taggedSharpened = sharpenStoryboardPacingAndCliffhanger(taggedPacket);
    expect(taggedSharpened.packet.cuts[2]!.dialogueDraftKo).toContain("[측정 필요]");
    expect(taggedSharpened.afterCliffhanger.gradeId).toBe("strong-pull");
  });

  it("synthesizes 3/4/5-part Serialized Arc Storyboard Bibles, UTF-8 BOM Schedule CSVs, confidential masks, and Messenger Pre-Reads", () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "arc-src",
        title: "새벽별 고객사 Project Hyperion 24억원 연재 기획",
        kind: "article",
        content:
          "새벽별 고객사와 Project Hyperion 팀이 24억원 예산으로 4부작 파일럿 1.35px 선굵기 기준선을 잠근다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const modeC = runFreshIdeasModeCWorkflow({
      sourceTitle: "새벽별 고객사 Project Hyperion",
      targetPersonaKo: "웹툰 PD·배경 팀장",
      lenses,
      seriesPartCount: 4,
      register: "haeyo",
    });

    const arcPack = buildSerializedArcBiblePack({
      modeC,
      lenses,
      sourceTitle: "새벽별 고객사 Project Hyperion",
      register: "haeyo",
      cutCountOption: 4,
      maskConfidential: true,
    });

    expect(arcPack.partCount).toBe(4);
    expect(arcPack.totalArcCuts).toBe(16);
    expect(arcPack.allMobileLegible).toBe(true);
    expect(arcPack.arcBibleMarkdownKo).toContain("# [연재 아크 콘티 바이블]");
    expect(arcPack.arcBibleMarkdownKo).not.toContain("Project Hyperion");
    expect(arcPack.arcBibleMarkdownKo).not.toContain("24억원");
    expect(arcPack.arcScheduleCsvWithBom.startsWith("\uFEFF회차,렌즈코드")).toBe(true);
    expect(arcPack.arcScheduleCsvKo.split("\n")).toHaveLength(5);
    expect(arcPack.episodes[0]!.continuityBridgeKo).toContain("→ 2화 1컷");
    expect(arcPack.combinedScriptTextKo).toContain("=== 1화 ·");
    expect(arcPack.combinedScriptTextKo).toContain("=== 4화 ·");

    const draft = expandLensToChannelDraft(lenses[0]!, "internal-1pager", {
      registerOverride: "hapsyo",
    });
    const relayed = buildModeBToSkillChainRelayPayload({
      draft,
      selectedHeadlineKey: "directThesisKo",
      lensIndex: 0,
      maskConfidential: true,
    });
    const brief = buildMeetingPrepBrief({
      sourceTitle: "새벽별 고객사 Project Hyperion",
      lens: lenses[0]!,
      syncType: "editorial-review",
      horizon: "standard-30m",
      privacyMaskEnabled: true,
    });
    const preRead = buildMeetingMessengerPreReadKo({
      brief,
      relayedChannelDraft: relayed,
      privacyMaskEnabled: true,
    });
    expect(preRead).toContain("[사전 공유 · 30초 회의 요약]");
    expect(preRead).toContain("사내 1페이저 메모");
    expect(preRead).not.toContain("Project Hyperion");
  });

  it("wires Mode A 1-click Auto-Sharpen + Undo, Mode C Series Arc Bible/CSV export, and Mode B->Meeting Pre-Read relay in UI", async () => {
    const clipboardSpy = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardSpy },
    });

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="황성 연회장 3D 배경 선굵기 잠금"
        sourceSummaryKo="주간 70컷 마감에서 3D 배경과 인물 외곽선 1.35px 기준선을 잠가 반려율을 절반으로 줄인다."
      />,
    );

    // Mode A: generate 3-cut storyboard, bloat cut 3 to trigger exposition-heavy, then click Auto-Sharpen and Undo
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    const cut3Input = (await screen.findByTestId(
      "fresh-ideas-v3-cut-dialogue-input-3",
    )) as HTMLInputElement;
    const bloatedLine =
      "결론적으로 오늘 모든 황성 연회장 배경 선굵기 기준선과 조명 대비 문제와 주간 어시스턴트 검수 절차가 전부 정리되고 해결됐어요.";
    fireEvent.change(cut3Input, { target: { value: bloatedLine } });
    expect(screen.getByTestId("fresh-ideas-mode-a-cliffhanger-summary").textContent).toContain(
      "설명 과밀 경고",
    );

    const sharpenBtn = screen.getByTestId("fresh-ideas-mode-a-auto-sharpen-btn");
    fireEvent.click(sharpenBtn);
    expect(screen.getByTestId("fresh-ideas-mode-a-cliffhanger-summary").textContent).toContain(
      "강력 견인",
    );
    expect(cut3Input.value).toContain("?");

    const undoBtn = screen.getByTestId("fresh-ideas-mode-a-undo-sharpen-btn");
    fireEvent.click(undoBtn);
    expect(cut3Input.value).toBe(bloatedLine);

    // Mode B -> relay to Mode C Meeting tab & copy Messenger Pre-Read
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.click(screen.getByTestId("fresh-ideas-channel-internal-1pager"));
    fireEvent.click(screen.getByTestId("fresh-ideas-relay-mode-b-to-meeting-btn"));

    const meetingRelayBadge = await screen.findByTestId(
      "fresh-ideas-meeting-relayed-channel-badge",
    );
    expect(meetingRelayBadge.textContent).toContain("사내 1페이저 메모");

    fireEvent.click(screen.getByTestId("fresh-ideas-copy-meeting-preread-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(
        expect.stringContaining("[사전 공유 · 30초 회의 요약]"),
      ),
    );
    expect(clipboardSpy.mock.calls.at(-1)?.[0]).toContain("사내 1페이저 메모");

    // Mode C Series Card: switch to 4-part series and copy Arc Bible + Continuous Script + Schedule CSV
    fireEvent.click(screen.getByTestId("fresh-ideas-series-count-4"));
    expect(screen.getByTestId("fresh-ideas-series-arc-summary-badge").textContent).toContain(
      "4부작 총 12컷",
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-copy-series-bible-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(
        expect.stringContaining("# [연재 아크 콘티 바이블]"),
      ),
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-download-series-csv-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(
        expect.stringContaining("회차,렌즈코드,에피소드제목"),
      ),
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-copy-series-script-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(expect.stringContaining("=== 4화 ·")),
    );
  });
});
