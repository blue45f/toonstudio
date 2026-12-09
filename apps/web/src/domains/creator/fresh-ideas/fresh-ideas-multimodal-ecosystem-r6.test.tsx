// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAsyncKeyValueStore } from "../studio-local-database";

import { consumeStudioAiProjectHandoff } from "../ai/studio-ai-project-handoff";
import { StudioProjectStoryPlanning } from "../planning/StudioProjectStoryPlanning";
import { ensureStudioProjectFeatureSuite } from "../studio-project-feature-suite-store";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import {
  buildFreshIdeasSkillHandoffPackets,
  runFreshIdeasModeCWorkflow,
} from "./fresh-ideas-quality-ecosystem";
import {
  applyStoryboardCutDialogueOverride,
  buildThreeCutStoryboardSeedPacket,
} from "./fresh-ideas-storyboard-seed-packet";
import { extractMultimodalStructuralAnchors } from "./fresh-ideas-structural-anchors";
import { buildStructuredGoogleDocMarkdown } from "./fresh-ideas-workspace-export-bridge";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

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

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
  resetFailedStudioLocalDatabaseOwnership: async () => false,
}));

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ data: null, loading: false, error: null, reload: () => {} }),
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas Round 6 Multimodal Anchors, Inline Cut Editor, 3/5-Part Series, @skill Handoffs & Filtered Bank CSV", () => {
  it("extracts multimodal structural anchors (chapters, CSV/Markdown tables, speaker turns, release items, reader objections) and threads them into deconstruction & 03 Data Lens", () => {
    const anchors = extractMultimodalStructuralAnchors([
      {
        title: "스튜디오 3D·선화 파이프라인 발표 자막",
        kind: "youtube-transcript",
        content:
          "[00:15] 오프닝 문제 제기\n[03:40] 3D 배경 외곽선 두께 기준선 고정\n[08:20] 검수 반려율 절반 단축 결과",
      },
      {
        title: "회차별 반려율 정량표",
        kind: "sheet-csv",
        content: "| 회차 | 배경비중 | 1차반려율 |\n| --- | --- | --- |\n| 1화 | 45% | 28% |\n| 2화 | 50% | 12% |",
      },
      {
        title: "주간 검수 회의록",
        kind: "meeting-transcript",
        content: "김PD: 클로즈업 선폭이 얇아 시선이 흩어진다.\n이작가: 기준선 1.35px 프리셋으로 고정하겠다.",
      },
      {
        title: "스튜디오 릴리즈 노트",
        kind: "changelog-pr",
        content: "- feat(bg3d): 외곽선 1.35px 잠금 추가 (#3270)\n- fix(lettering): 모바일 45자 말풍선 압축 보정 (#3276)",
      },
      {
        title: "독자 댓글 반응",
        kind: "community-comments",
        content: "초반 설명 말풍선이 너무 길어서 스크롤이 멈추는 건 왜 그런가요?",
      },
    ]);

    expect(anchors.chapters).toHaveLength(3);
    expect(anchors.chapters[0]?.timestamp).toBe("00:15");
    expect(anchors.tabular?.headers).toEqual(["회차", "배경비중", "1차반려율"]);
    expect(anchors.tabular?.dataRowCount).toBe(2);
    expect(anchors.speakerTurns).toHaveLength(2);
    expect(anchors.releaseItems).toHaveLength(2);
    expect(anchors.readerObjections.length).toBeGreaterThanOrEqual(1);
    expect(anchors.summaryBadgesKo.length).toBe(5);

    const bundle = ingestFreshIdeasSources([
      {
        id: "tbl-1",
        title: "회차별 리터칭 정량 시트",
        kind: "sheet-csv",
        content: "회차,소요분,반려건수\n1화,180,4\n2화,95,1",
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, decon);
    expect(bundle.extractedSpeakers).toEqual([]);
    expect(bundle.structuralAnchors.tabular?.headers).toEqual(["회차", "소요분", "반려건수"]);
    expect(bundle.structuralAnchors.tabular?.dataRowCount).toBe(2);
    expect(lenses[2]?.headlineKo).toContain("표(회차·소요분·반려건수 · 2행)");
  });

  it("supports selectable 3-part vs 5-part series in Mode C + Docs export, 4 @skill structured handoff packets with privacy parity, and pure storyboard cut dialogue override", () => {
    const sampleUrl = ["https:", "", "studio.local", "r6-report"].join("/");
    const bundle = ingestFreshIdeasSources([
      {
        id: "r6-1",
        title: "(주)한빛스튜디오 Project Vega 12억 5,000만원 공정 개편",
        kind: "article",
        content: "(주)한빛스튜디오 Project Vega 팀이 12억 5,000만원 예산으로 70컷 기준선을 재설계했다.",
        url: sampleUrl,
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, decon);

    const modeC3 = runFreshIdeasModeCWorkflow({
      sourceTitle: bundle.primaryTopic,
      sourceUrl: sampleUrl,
      targetPersonaKo: bundle.targetPersonaKo,
      lenses,
      seriesPartCount: 3,
      preferredChannel: "linkedin-kr",
      register: "hapsyo",
    });
    expect(modeC3.seriesPartCount).toBe(3);
    expect(modeC3.serializedSeries).toHaveLength(3);
    expect(modeC3.skillHandoffPackets).toHaveLength(4);

    const docMd3 = buildStructuredGoogleDocMarkdown(modeC3, { deidentify: true });
    expect(docMd3).toContain("## 부록 2 · 3부작 연재 커리큘럼");
    expect(docMd3).not.toContain("한빛스튜디오");
    expect(docMd3).not.toContain("Project Vega");
    expect(docMd3).not.toContain("12억 5,000만원");

    const handoffsMasked = buildFreshIdeasSkillHandoffPackets({
      sourceTitle: bundle.primaryTopic,
      targetPersonaKo: bundle.targetPersonaKo,
      lens: lenses[0]!,
      channelId: "internal-1pager",
      register: "hapsyo",
      preservedUrls: [sampleUrl],
      deidentify: true,
    });
    expect(handoffsMasked).toHaveLength(4);
    for (const pkt of handoffsMasked) {
      expect(pkt.promptTextKo).toContain(`@${pkt.skillId}`);
      expect(pkt.promptTextKo).toContain(sampleUrl);
      expect(pkt.promptTextKo).not.toContain("한빛스튜디오");
      expect(pkt.promptTextKo).not.toContain("Project Vega");
      expect(pkt.promptTextKo).not.toContain("12억 5,000만원");
    }

    const packet3 = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      sourceTitle: bundle.primaryTopic,
      cutCountOption: 3,
    });
    const editedShort = applyStoryboardCutDialogueOverride(packet3, 2, "기준선 두 개만 먼저 잠급니다.");
    expect(editedShort.cuts[1]?.dialogueDraftKo).toBe("기준선 두 개만 먼저 잠급니다.");
    expect(editedShort.allCutsMobileLegible).toBe(true);
    expect(editedShort.scriptText).toContain("기준선 두 개만 먼저 잠급니다.");

    const editedOver = applyStoryboardCutDialogueOverride(
      packet3,
      2,
      "한 말풍선 안에 모든 세계관 배경 설명과 공정 규칙과 예외 조항과 승인 절차를 한꺼번에 우겨 넣으면 모바일 가독성이 무너집니다.",
    );
    expect(editedOver.cuts[1]?.mobileBubbleLegible).toBe(false);
    expect(editedOver.allCutsMobileLegible).toBe(false);
  });

  it("wires Challenge Spark preset, structural anchors bar, inline storyboard cut editing, 3/5-part series toggle, @skill handoff copy, filtered bank CSV export, and planning packet editor link in UI", async () => {
    const writeTextMock = vi.fn(async (_text: string) => undefined);
    Object.assign(navigator, { clipboard: { writeText: writeTextMock } });
    const onCreateStoryboardSeedPacket = vi.fn();

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="(주)한빛스튜디오 8억 2,000만원 콘티 공정"
        sourceSummaryKo="[00:10] 오프닝 진단\n[02:30] 외곽선 잠금\n(주)한빛스튜디오가 8억 2,000만원 예산으로 주간 60컷을 제작한다."
        onCreateStoryboardSeedPacket={onCreateStoryboardSeedPacket}
      />,
    );

    // 1) 타임스탬프 챕터 구조 앵커 배지 즉시 노출 확인 + 서랍 내 챌린지 3컷 스파크 프리셋 인입
    expect(screen.getByTestId("fresh-ideas-structural-anchors-bar").textContent).toContain(
      "타임코드 챕터 2개",
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-preset-challenge-spark"));
    expect(
      (screen.getByTestId("fresh-ideas-source-title-input") as HTMLInputElement).value,
    ).toContain("챌린지 스파크");
    fireEvent.click(screen.getByTestId("fresh-ideas-source-reset-btn"));

    // 2) Mode A 콘티 생성 -> 컷 1 대사 실시간 인라인 편집 & 모바일 45자 초과 경고 전환 확인
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    await waitFor(() => expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(1));
    const cut1Input = screen.getByTestId("fresh-ideas-v3-cut-dialogue-input-1") as HTMLInputElement;
    fireEvent.change(cut1Input, { target: { value: "짧고 선명한 첫 컷 대사예요." } });
    expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("fresh-ideas-v3-cut-char-meter-1").textContent).toContain("/45자");
    expect(screen.getByTestId("fresh-ideas-v3-mobile-legibility-badge").textContent).toContain(
      "모바일 45자 이내 적정",
    );

    fireEvent.change(cut1Input, {
      target: {
        value:
          "모바일 세로 스크롤 화면에서 마흔다섯 글자를 훌쩍 넘기도록 아주 길게 작성한 테스트용 대사 초안 문장이라 말풍선 길이 점검 경고가 켜집니다.",
      },
    });
    expect(screen.getByTestId("fresh-ideas-v3-mobile-legibility-badge").textContent).toContain(
      "말풍선 길이 점검",
    );

    // 3) 전역 비식별 ON -> Mode C 3부작 전환 + @skill 프롬프트 비식별 복사 + 아이디어 뱅크 필터 CSV 복사
    fireEvent.click(screen.getByTestId("fresh-ideas-global-privacy-mask-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));

    fireEvent.click(screen.getByTestId("fresh-ideas-series-count-3"));
    expect(screen.getByTestId("fresh-ideas-series-heading").textContent).toContain("3부작");

    writeTextMock.mockClear();
    fireEvent.click(screen.getByTestId("fresh-ideas-handoff-get-more-perspectives"));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledTimes(1));
    const copiedSkillPrompt = String(writeTextMock.mock.calls[0]?.[0] ?? "");
    expect(copiedSkillPrompt).toContain("@get-more-perspectives");
    expect(copiedSkillPrompt).not.toContain("한빛스튜디오");
    expect(copiedSkillPrompt).not.toContain("8억 2,000만원");

    fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("5건"));
    fireEvent.click(screen.getByTestId("fresh-ideas-bank-filter-Drafted"));
    writeTextMock.mockClear();
    fireEvent.click(screen.getByTestId("fresh-ideas-bank-export-filtered-csv-btn"));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledTimes(1));
    const filteredCsv = String(writeTextMock.mock.calls[0]?.[0] ?? "");
    const csvLines = filteredCsv.trim().split("\n");
    expect(csvLines).toHaveLength(2); // 헤더 1줄 + Drafted 1행
    expect(filteredCsv).not.toContain("한빛스튜디오");
    cleanup();

    // 4) 기획실(StudioProjectStoryPlanning)에서 콘티 패킷 생성 시 편집기 직행 링크 대칭 동작 확인
    const projectId = "proj-r6-packet-handoff";
    ensureStudioProjectFeatureSuite(window.localStorage, projectId);
    render(<StudioProjectStoryPlanning projectId={projectId} view="episodes" />);
    await waitFor(() => expect(screen.getByRole<HTMLFieldSetElement>("group", { name: "컷 원고 연동 생성·인계" }).disabled).toBe(false));
    const disclosure = screen.getByTestId("story-planning-fresh-ideas-disclosure");
    fireEvent.click(disclosure.querySelector("summary")!);
    const genBtn = await screen.findByTestId("fresh-ideas-v3-generate-storyboard-btn", {}, { timeout: 5000 });
    fireEvent.click(genBtn);
    const packetEditorLink = await screen.findByTestId(
      "story-planning-open-packet-editor-link",
      {},
      { timeout: 5000 },
    );
    expect(packetEditorLink.getAttribute("href")).toBe(`/studio/work/${projectId}/comic`);
    fireEvent.click(packetEditorLink);
    expect(consumeStudioAiProjectHandoff(window.sessionStorage, projectId)?.tool).toBe("composition");
  });
});
