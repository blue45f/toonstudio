import { describe, expect, it } from "vitest";

import {
  appendBranchToScript,
  BRANCH_TONE_IDS,
  convertNovelToSerializedEpisodes,
  proposeMultiBranchScenarios,
} from "./cut-novel-episode-and-branch-engine";
import { analyzeScriptToStoryboardCuts } from "./cut-script-consistency-workbench-engine";

const SAMPLE_NOVEL = `
제 1화 비 오는 궁궐

빗줄기가 궁궐의 처마 끝을 두드렸다. 서연은 젖은 소매를 털며 돌계단 앞에 멈춰 섰다.

"정말 이 안에 그 편지가 숨겨져 있을까?" 서연이 낮게 중얼거렸다.

멀리 복도 끝에서 촛불 하나가 흔들렸다. 도현이 그림자를 끌며 천천히 다가왔다.

"지금 돌아간다면 아무 일도 없던 걸로 해 주지." 도현의 목소리는 차가웠다.

서연은 품속에 넣어 둔 오래된 열쇠를 꽉 움켜쥐었다. 물러설 생각은 없었다.

"가짜를 내미는 건 이번 한 번뿐이야." 서연이 서재 문고리를 돌렸다.

끼익 소리와 함께 문이 열렸고, 바닥에는 붉은 봉인이 찍힌 낯선 봉투가 떨어져 있었다.

도현의 얼굴에서 처음으로 여유가 사라졌다. "그 봉투… 누가 여기 둔 거지?"

어둠 너머에서 갑자기 종소리가 울려 퍼졌다. 진짜 위험은 이제부터였다.
`;

describe("cut-novel-episode-and-branch-engine", () => {
  it("빈 본문에서는 예외 없이 빈 회차 결과를 반환한다", () => {
    const empty = convertNovelToSerializedEpisodes({ novelText: "   \n\n  " });
    expect(empty.episodes).toEqual([]);
    expect(empty.totalCuts).toBe(0);
    expect(empty.summaryKo).toContain("비어 있어요");
  });

  it("웹소설 산문을 회차별 [컷 N] 웹툰 콘티 대본과 클리프행어 점수로 분할한다", () => {
    const result = convertNovelToSerializedEpisodes({
      novelText: SAMPLE_NOVEL,
      cutsPerEpisode: 4,
      format: "webtoon-scroll",
      titleKo: "궁궐의 봉인",
    });

    expect(result.titleKo).toBe("궁궐의 봉인");
    expect(result.episodes.length).toBeGreaterThanOrEqual(2);
    expect(result.totalCuts).toBe(result.episodes.reduce((sum, ep) => sum + ep.cutCount, 0));
    expect(result.cast).toEqual(expect.arrayContaining(["서연", "도현"]));

    const first = result.episodes[0]!;
    expect(first.episodeNumber).toBe(1);
    expect(first.scriptText).toContain("[컷 1]");
    expect(first.estimatedScrollSec).toBeGreaterThan(0);
    expect(first.cliffhangerScore).toBeGreaterThanOrEqual(0);
    expect(first.cliffhangerScore).toBeLessThanOrEqual(100);
    expect(first.locations[0]).toContain("궁궐");

    const reparsed = analyzeScriptToStoryboardCuts({
      text: first.scriptText,
      inputMode: "script",
      format: "webtoon-scroll",
    });
    expect(reparsed).toHaveLength(first.cutCount);

    const lastEpisode = result.episodes[result.episodes.length - 1]!;
    expect(lastEpisode.cliffhangerScore).toBeGreaterThanOrEqual(65);
  });

  it("3갈래 멀티 분기 시나리오를 기존 마지막 컷 번호 다음부터 생성하고 중복 없이 이어붙인다", () => {
    const ep = convertNovelToSerializedEpisodes({ novelText: SAMPLE_NOVEL, cutsPerEpisode: 6 }).episodes[0]!;
    const branches = proposeMultiBranchScenarios({
      scriptText: ep.scriptText,
      cuts: ep.cuts,
      format: "webtoon-scroll",
      genreKo: "궁중 미스터리",
      worldRules: ["봉인은 보름달에만 열린다"],
    });

    expect(branches).toHaveLength(3);
    expect(branches.map((b) => b.toneId)).toEqual([...BRANCH_TONE_IDS]);
    for (const branch of branches) {
      expect(branch.startCutNumber).toBe(ep.cutCount + 1);
      expect(branch.endCutNumber).toBe(ep.cutCount + 3);
      expect(branch.cuts.map((c) => c.index)).toEqual([
        ep.cutCount + 1,
        ep.cutCount + 2,
        ep.cutCount + 3,
      ]);
      expect(branch.appendedScriptText).toContain(`[컷 ${ep.cutCount + 1}]`);
    }
    expect(branches[0]!.appendedScriptText).toContain("봉인은 보름달에만 열린다");

    const merged = appendBranchToScript(ep.scriptText, branches[1]!);
    expect(merged).toContain(`[컷 ${ep.cutCount + 3}]`);
    // 동일 분기를 다시 붙여도 중복 [컷 N] 헤더를 만들지 않는다.
    expect(appendBranchToScript(merged, branches[1]!)).toBe(merged);

    const reparsedMerged = analyzeScriptToStoryboardCuts({
      text: merged,
      inputMode: "script",
      format: "webtoon-scroll",
    });
    expect(reparsedMerged).toHaveLength(ep.cutCount + 3);
  });

  it("세계관 규칙의 개행·[컷 N] 주입과 비장소 명사(얼굴 등) 오탐을 차단한다", () => {
    const sample = "도현의 얼굴에서 여유가 사라졌다. \"누구지?\"\n\n어둠 너머에서 바람이 불었다.";
    const res = convertNovelToSerializedEpisodes({ novelText: sample, cutsPerEpisode: 4 });
    expect(res.episodes[0]!.locations.some((loc) => loc === "얼굴" || loc === "너머")).toBe(false);

    const branches = proposeMultiBranchScenarios({
      scriptText: "[컷 1]\n서연: \"시작\"\n지문: 회상 [컷 99] 메모",
      cuts: [],
      worldRules: ["밤에는 금지\n[컷 50] 가짜 헤더"],
    });
    expect(branches[0]!.startCutNumber).toBe(2);
    expect(branches[0]!.appendedScriptText).not.toContain("[컷 50]");
    expect(branches[0]!.appendedScriptText).toContain("밤에는 금지");
  });

  it("단일 줄바꿈 원고와 다문단 첫 줄의 장 제목만 제거하고 이어지는 본문을 모두 보존한다", () => {
    const singleNewline = "제 1화 비 오는 궁궐\n빗줄기가 내렸다.\n서연이 걸었다.";
    const singleRes = convertNovelToSerializedEpisodes({ novelText: singleNewline, cutsPerEpisode: 4 });
    expect(singleRes.episodes).toHaveLength(1);
    expect(singleRes.episodes[0]!.cutCount).toBe(2);
    expect(singleRes.episodes[0]!.scriptText).not.toContain("비 오는 궁궐");
    expect(singleRes.episodes[0]!.scriptText).toContain("빗줄기가 내렸다.");
    expect(singleRes.episodes[0]!.scriptText).toContain("서연이 걸었다.");

    const attachedHeading = "제 1화: 밤의 편지\n빗줄기가 궁궐을 적셨다.\n\n도현이 걸음을 멈췄다.";
    const attachedRes = convertNovelToSerializedEpisodes({ novelText: attachedHeading, cutsPerEpisode: 4 });
    expect(attachedRes.episodes[0]!.cutCount).toBe(2);
    expect(attachedRes.episodes[0]!.scriptText).not.toContain("밤의 편지");
    expect(attachedRes.episodes[0]!.scriptText).toContain("빗줄기가 궁궐을 적셨다.");
    expect(attachedRes.episodes[0]!.scriptText).toContain("도현이 걸음을 멈췄다.");
  });

  it("[컷 N] 헤더가 없는 다문단 대본에 분기를 이어붙여도 원본 장면들이 뭉치지 않는다", () => {
    const unheaded = "서연이 창밖의 비를 바라보았다.\n\n도현이 조용히 문을 열고 들어왔다.";
    const initialCuts = analyzeScriptToStoryboardCuts({
      text: unheaded,
      inputMode: "script",
      format: "webtoon-scroll",
    });
    expect(initialCuts).toHaveLength(2);

    const branches = proposeMultiBranchScenarios({
      scriptText: unheaded,
      cuts: initialCuts,
      format: "webtoon-scroll",
      genreKo: "드라마",
    });
    expect(branches[0]!.startCutNumber).toBe(3);

    const merged = appendBranchToScript(unheaded, branches[0]!);
    expect(merged).toContain("[컷 1]");
    expect(merged).toContain("[컷 2]");
    expect(merged).toContain("[컷 3]");

    const reparsed = analyzeScriptToStoryboardCuts({
      text: merged,
      inputMode: "script",
      format: "webtoon-scroll",
    });
    expect(reparsed).toHaveLength(5);
    expect(reparsed[0]!.actionSummaryKo).toContain("서연이 창밖의 비를 바라보았다.");
    expect(reparsed[1]!.actionSummaryKo).toContain("도현이 조용히 문을 열고 들어왔다.");
  });
});

describe("소설 장 제목과 본문 구분", () => {
  it("문단 안의 프롤로그·숫자 회차 언급과 문장 부호를 보존한다", () => {
    const prose = [
      "서연이 낡은 책을 펼쳤다.",
      "프롤로그 같은 장면을 떠올리며 그녀는 웃었다.",
      "프롤로그. 그녀는 조용히 책을 덮었다.",
      "제 1화 이후 그녀는 웃지 않았다.",
      "제1화에서 처음 본 사람을 다시 만났다.",
    ];
    const result = convertNovelToSerializedEpisodes({ novelText: prose.join("\n") + "\n\n도현이 문을 열었다.", cutsPerEpisode: 4 });
    const text = result.episodes.map(episode => episode.scriptText).join("\n");
    for (const line of prose) expect(text).toContain(line);
  });

  it.each([
    "프롤로그 같은 장면을 떠올렸다.",
    "프롤로그. 그녀는 책을 덮었다.",
    "에필로그 때문에 그녀는 밤을 새웠다",
    "제 1화 이후 그녀는 돌아왔다",
    "제1화에서 처음 본 사람을 다시 만났다.",
    "제1화 내용을 그는 기억했다.",
  ])("제목인지 불확실한 독립 본문 줄 '%s'을 버리지 않는다", prose => {
    const result = convertNovelToSerializedEpisodes({ novelText: prose + "\n\n도현이 문을 열었다." });
    expect(result.episodes.map(episode => episode.scriptText).join("\n")).toContain(prose);
  });

  it.each([
    "프롤로그",
    "에필로그",
    "제 1화 비 오는 궁궐",
    "제 2화: 비밀은 무엇인가?!",
    "제 2화. 무엇이 문제인가?",
    "프롤로그: \"다시 시작할 수 있을까?\"",
    "에필로그 - 마침내, 끝!",
    "## 제 3화: 마지막 편지?",
  ])("명시된 독립 제목 '%s'만 제거하고 바로 다음 본문은 보존한다", heading => {
    const result = convertNovelToSerializedEpisodes({ novelText: heading + "\n서연이 웃었다.\n도현이 문을 열었다." });
    const text = result.episodes.map(episode => episode.scriptText).join("\n");
    expect(text).not.toContain(heading);
    expect(text).toContain("서연이 웃었다.");
    expect(text).toContain("도현이 문을 열었다.");
    expect(result.totalCuts).toBe(2);
  });
});
