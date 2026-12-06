// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { auditStoryboardCliffhangerPull } from "./fresh-ideas-cliffhanger-pull-audit";
import { auditAndNormalizeContinuityTerms } from "./fresh-ideas-continuity-term-guard";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import { convertEpisodeReviewCommentsToLensSeed } from "./fresh-ideas-review-comment-converter";
import {
  applyStoryboardCutDialogueOverride,
  buildThreeCutStoryboardSeedPacket,
} from "./fresh-ideas-storyboard-seed-packet";
import { evaluateStoryboardVoiceRehearsal } from "./fresh-ideas-voice-rehearsal-meter";
import { StoryboardVoiceAndCliffhangerBadges } from "./StoryboardVoiceAndCliffhangerBadges";
import { FreshIdeasReviewCommentDrawerCard } from "./FreshIdeasReviewCommentDrawerCard";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

const { database } = vi.hoisted(() => {
  let value: string | null = null;
  return {
    database: {
      kvGet: vi.fn(async () => value),
      kvSet: vi.fn(async (_namespace: string, _key: string, raw: string) => {
        value = raw;
      }),
      reset: () => {
        value = null;
      },
    },
  };
});

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  database.reset();
});

afterEach(cleanup);

describe("Fresh Ideas Round 7 — Review Converter, Voice Rehearsal, Cliffhanger Pull & Continuity Term Guard", () => {
  it("classifies PD & reader review comments into 5 bottleneck categories and synthesizes contrarian lens seeds", () => {
    const res = convertEpisodeReviewCommentsToLensSeed({
      episodeTitleKo: "14화 봉인 서고 침투",
      rawCommentsText: [
        "김PD: [4컷~5컷] 말풍선 글자가 너무 길고 빡빡해서 모바일로 읽다가 숨이 찹니다.",
        "독자A: 7컷에서 대사가 길어 스크롤이 멈춰요.",
        "편집팀: [9컷] 앞뒤 설정 모순이 있어서 왜 갑자기 암호를 알았는지 설명이 필요합니다.",
      ].join("\n"),
    });

    expect(res.items).toHaveLength(3);
    expect(res.dominantCategoryId).toBe("balloon-overload");
    expect(res.recommendedContrarianMode).toBe("provocative");
    expect(res.recommendedCutCount).toBe(3);
    expect(res.items[0]?.cutRefKo).toBe("4컷~5컷");
    expect(res.categoryCounts["balloon-overload"]).toBe(2);
    expect(res.categoryCounts["lore-contradiction"]).toBe(1);
    expect(res.sourcePayload.kind).toBe("community-comments");
    expect(res.synthesizedHeadlineKo).toContain("말풍선 대사 과밀(3건)");
  });

  it("computes Korean spoken syllables, punctuation pauses, single-breath pass/fail, 60s budget, and SRT cue sheet", () => {
    const report = evaluateStoryboardVoiceRehearsal([
      {
        cutNumber: 1,
        beatRoleKo: "도입 훅",
        speakerKo: "유진",
        dialogueDraftKo: "잠깐… 거기 멈춰!",
      },
      {
        cutNumber: 2,
        beatRoleKo: "갈등 고조",
        speakerKo: "내레이션",
        dialogueDraftKo:
          "봉인된 서고의 세 번째 자물쇠가 열리는 순간, 지난 십 년 동안 숨겨 왔던 모든 기록과 계약 조건과 반역의 증거가 한꺼번에 쏟아져 나왔다.",
      },
    ]);

    expect(report.cuts).toHaveLength(2);
    expect(report.cuts[0]?.toneId).toBe("shout");
    expect(report.cuts[0]?.singleBreathPassed).toBe(true);
    expect(report.cuts[1]?.toneId).toBe("caption");
    expect(report.cuts[1]?.singleBreathPassed).toBe(false);
    expect(report.allSingleBreathPassed).toBe(false);
    expect(report.fitsShortForm60s).toBe(true);
    expect(report.rehearsalScriptKo).toContain("[보이스 리허설 큐시트]");
    expect(report.rehearsalSrtKo).toContain("00:00:00,000 -->");
  });

  it("audits ending cut cliffhanger pull across 4 dimensions and flags exposition-heavy final cuts", () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "cliff-1",
        title: "심해 기록보관소 잠입",
        kind: "article",
        content: "마지막 봉인 문 너머에서 주인공과 똑같은 목소리가 들려오며 전제가 뒤집힌다.",
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, decon);
    const basePacket = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      sourceTitle: bundle.primaryTopic,
      cutCountOption: 3,
    });

    const sharpPacket = applyStoryboardCutDialogueOverride(
      basePacket,
      3,
      "설마… 이 목소리, 왜 내 이름을 알고 있지?",
    );
    const download = vi.fn();
    const privatePacket = {
      ...sharpPacket,
      cuts: sharpPacket.cuts.map((cut, idx) => idx === 0
        ? { ...cut, speakerKo: "Project PrivateSpeaker", dialogueDraftKo: "응!\n\nProject PrivateDialogue" }
        : cut),
    };
    render(<StoryboardVoiceAndCliffhangerBadges packet={privatePacket} privacyMaskEnabled onDownloadFile={download} />);
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-a-download-voice-srt-btn"));
    expect(download).toHaveBeenCalledTimes(1);
    const [filename, srt] = download.mock.calls[0]!;
    expect(filename).toMatch(/\.srt$/u);
    expect(srt).not.toMatch(/PrivateSpeaker|PrivateDialogue/u);
    expect(srt.split("\n\n")).toHaveLength(privatePacket.cuts.length);
    cleanup();

    const sharpAudit = auditStoryboardCliffhangerPull(sharpPacket);
    expect(sharpAudit.totalPullScore).toBeGreaterThanOrEqual(82);
    expect(sharpAudit.gradeId).toBe("strong-pull");

    const heavyPacket = applyStoryboardCutDialogueOverride(
      basePacket,
      3,
      "따라서 지금까지의 모든 사건을 종합해 정리하면 이 기록보관소의 관리 시스템은 삼십 년 전에 이미 자동 복구 절차를 완료했습니다.",
    );
    const heavyAudit = auditStoryboardCliffhangerPull(heavyPacket);
    expect(heavyAudit.gradeId).toBe("exposition-heavy");
  });

  it("normalizes Korean mechanical parenthetical particles with batchim/rieul harmony and studio glossary drift", () => {
    const guard = auditAndNormalizeContinuityTerms(
      "이 작품이(가) 새로운 컨텐츠을(를) 통해 캐릭터로(으로) 확장되고 설정로(으로) 연결됩니다. 칼로(으로) 베었다!!",
    );
    expect(guard.cleanPassed).toBe(false);
    expect(guard.normalizedText).toBe(
      "이 작품이 새로운 콘텐츠를 통해 캐릭터로 확장되고 설정으로 연결됩니다. 칼로 베었다.",
    );

    const cleanGuard = auditAndNormalizeContinuityTerms(guard.normalizedText);
    expect(cleanGuard.cleanPassed).toBe(true);
    expect(cleanGuard.issueCount).toBe(0);
  });

  it("wires FreshIdeasReviewCommentDrawerCard, voice rehearsal badge, cliffhanger pull badge, SRT export, and continuity term badge in StudioFreshIdeasV2WorkbenchCard", () => {
    const onApply = vi.fn();
    render(
      <FreshIdeasReviewCommentDrawerCard
        defaultEpisodeTitleKo="15화 시계탑 교전"
        onApplyConvertedSeed={onApply}
      />,
    );

    const textarea = screen.getByTestId("fresh-ideas-review-comments-textarea");
    const applyButton = screen.getByTestId("fresh-ideas-apply-review-seed-btn");
    expect((applyButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "예시 코멘트 넣기" }));
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true, keyCode: 229 });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("fresh-ideas-apply-review-seed-btn"));
    expect(onApply).toHaveBeenCalledTimes(1);
    cleanup();

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="16화 지하 금고 개방"
        sourceSummaryKo="유진이 지하 금고 앞에서 봉인 열쇠를 돌리자 감춰진 기록이 드러난다."
      />,
    );

    // 1) 품질 인스펙터 용어·조사 일관성 배지 확인
    expect(screen.getByTestId("fresh-ideas-continuity-term-badge").textContent).toContain(
      "용어·조사",
    );

    // Apply a real review comment through the canonical drawer with privacy enabled.
    fireEvent.click(screen.getByTestId("fresh-ideas-global-privacy-mask-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.change(screen.getByTestId("fresh-ideas-source-title-input"), { target: { value: "Project ExampleTitle" } });
    fireEvent.change(screen.getByTestId("fresh-ideas-source-url-input"), { target: { value: "https://example.com/previous" } });
    fireEvent.change(screen.getByTestId("fresh-ideas-review-comments-textarea"), {
      target: { value: "편집팀: [9컷] 앞뒤 설정 모순으로 Project ExampleSecret이 갑자기 등장해요." },
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-apply-review-seed-btn"));
    const sourceTitle = (screen.getByTestId("fresh-ideas-source-title-input") as HTMLInputElement).value;
    const sourceBody = (screen.getByTestId("fresh-ideas-source-content-input") as HTMLTextAreaElement).value;
    expect(sourceTitle).toContain("[검수 피드백]");
    expect(sourceTitle).not.toContain("ExampleTitle");
    expect(sourceBody).not.toContain("ExampleSecret");
    expect((screen.getByTestId("fresh-ideas-source-url-input") as HTMLInputElement).value).toBe("");
    expect(screen.getByTestId("fresh-ideas-storyboard-cut-count-4").getAttribute("aria-pressed")).toBe("true");

    // 3) 콘티 패킷 생성 후 보이스 리허설 총 시간 배지·엔딩 견인력 배지·보이스 .srt 저장 동작 확인
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    expect(screen.getByTestId("fresh-ideas-mode-a-voice-summary").textContent).toContain(
      "보이스 리허설 총",
    );
    expect(screen.getByTestId("fresh-ideas-mode-a-cliffhanger-summary").textContent).toContain(
      "엔딩 견인력",
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-a-download-voice-srt-btn"));
  });
});
