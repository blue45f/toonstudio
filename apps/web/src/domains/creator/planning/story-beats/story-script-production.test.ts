import { describe, expect, it } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { parseScriptToPlotrCuts, auditReverseShotAxis, fixReverseShotAxisOnCut, splitPlotrCut, mergePlotrCutWithNext, movePlotrCut } from "./story-beat-script-cut-engine";
import { parseStoryScriptCandidate } from "./story-script-assistance";
import { extractConsistencyAssetsFromScript } from "./story-beat-genre-templates";
import { reconcileStoryCuts } from "./story-cut-reconciliation";
import type { StoryThreeDBlockingState } from "./story-beat-types";
import { parseStoryScriptBuckets, scanStoryScript, storyScriptCutNumbers } from "./story-script-parser";

const parse = (script: string) => parseScriptToPlotrCuts({ script, format: "ai-drama", inputMode: "script" });
describe("제작 원고·카메라·영상 시간 보존", () => {
  it("다양한 컷 표기와 원래 번호, 여러 줄 대사·전각 콜론·지문을 보존한다", () => {
    const script = '[컷 3] 도입\n카메라: 천천히 이동\n민지：“첫 줄\n둘째 줄”\n내레이션：밤이 온다\n[8컷] 다음 장면\n[Cut 12] 세 번째\n[Panel 19] 끝';
    const cuts = parse(script);
    expect(cuts.map((cut) => cut.sceneTitle)).toEqual(["3컷", "8컷", "12컷", "19컷"]);
    expect(cuts[0]?.dialogues.map(({ speaker, text, kind }) => ({ speaker, text, kind }))).toEqual([
      { speaker: "민지", text: "첫 줄\n둘째 줄", kind: "speech" }, { speaker: "", text: "밤이 온다", kind: "narration" },
    ]);
    expect(cuts[0]?.actionSummary).toContain("카메라: 천천히 이동");
    expect(extractConsistencyAssetsFromScript(script).filter((asset) => asset.category === "character").map((asset) => asset.name)).toEqual(["민지"]);
    expect(parse("1. 도입\n2) 끝").map((cut) => cut.id)).toEqual(["plotr-cut-1", "plotr-cut-2"]);
  });
  it("같은 컷을 다시 분해해도 수동 대사·원본·시간을 보존하고 누적 시간을 다시 계산한다", () => {
    const parsed = parse('[컷 1] 도입\n민지: 안녕\n[컷 2] 다음\n준: 응');
    const first = parsed[0];
    if (!first) throw new Error("missing fixture");
    const image = { dataUrl: "data:image/png;base64,AAAA", width: 1, height: 1, model: "fixture", prompt: "test", createdAtIso: "2026-12-09T00:00:00Z", inputFingerprint: "fixture" };
    const edited = parsed.map((cut, index) => index ? cut : { ...first, durationSec: 9, dialogues: first.dialogues.map((line) => ({ ...line, text: "직접 고친 대사" })), generatedImage: image });
    const restored = reconcileStoryCuts(edited, parsed);
    expect(restored[0]?.generatedImage).toEqual(image);
    expect(restored[0]?.dialogues[0]?.text).toBe("직접 고친 대사");
    expect(restored[1]?.subtitleTimingLabel).toMatch(/^9\.0s/u);
    const split = splitPlotrCut(restored, first.id);
    expect(split[0]?.durationSec).toBe(4.5);
    expect(split[1]?.durationSec).toBe(4.5);
    const merged = mergePlotrCutWithNext(split, first.id);
    expect(merged[0]?.durationSec).toBe(9);
    expect(merged[0]?.sourceImages).toContainEqual(image);
    expect(movePlotrCut(merged, merged[1]?.id ?? "", -1)[1]?.subtitleTimingLabel).toMatch(/^4\.8s/u);
  });
  it("다른 컷을 병합한 뒤 다시 분할해도 컷 ID와 참조가 겹치지 않는다", () => {
    const [a, b, c] = parse([
      "[컷 1] 시작", "민지: 하나", "준: 둘", "민지: 셋", "준: 넷",
      "[컷 2] 중간", "민지: 다섯", "[컷 3] 끝", "준: 여섯",
    ].join("\n")).map((cut, index) => ({ ...cut, id: ["a", "b", "c"][index]!, durationSec: 4 }));
    if (!a || !b || !c) throw new Error("missing fixture");
    const firstSplit = splitPlotrCut([a, b, c], a.id);
    expect(firstSplit.map((cut) => cut.id)).toEqual(["a", "a-split-4", "b", "c"]);
    const merged = mergePlotrCutWithNext(firstSplit, b.id);
    const result = splitPlotrCut(merged, a.id);
    expect(result.map((cut) => cut.id)).toEqual(["a", "a-split-5", "a-split-4", "b"]);
    expect(result.flatMap((cut) => cut.dialogues.map((line) => line.text))).toEqual(
      [a, b, c].flatMap((cut) => cut.dialogues.map((line) => line.text)),
    );
    expect(result.reduce((seconds, cut) => seconds + (cut.durationSec ?? 0), 0)).toBe(12);
    expect(result.find((cut) => cut.id === "a-split-4")?.dialogues).toEqual(firstSplit[1]?.dialogues);
    expect(result.find((cut) => cut.id === "a-split-5")?.dialogues).not.toEqual(firstSplit[1]?.dialogues);

    const reserved = merged.map((cut) => cut.id === b.id ? { ...cut, referenceCutIds: ["a-split-5"] } : cut);
    const resultWithReference = splitPlotrCut(reserved, a.id);
    expect(resultWithReference.map((cut) => cut.id)).toEqual(["a", "a-split-6", "a-split-4", "b"]);
    expect(resultWithReference.find((cut) => cut.id === b.id)?.referenceCutIds).toEqual(["a-split-5"]);
  });
  it("같은 배우 축의 실제 3D 카메라 교차를 고치고 다른 컷은 변경하지 않는다", () => {
    const doc = createPlotrDocumentFromTemplate("p", "rofan");
    const base: StoryThreeDBlockingState = { actors: [{ id: "actor-a", labelKo: "A", x: -1, z: 0 }, { id: "actor-b", labelKo: "B", x: 1, z: 0 }], cameraAzimuthDeg: 0, cameraElevationDeg: 15, focalLengthMm: 50 };
    const cuts = doc.cuts.slice(0, 2).map((cut, index) => ({ ...cut, locationName: "same", blocking3d: { ...base, cameraAzimuthDeg: index ? 180 : 0 } }));
    const warnings = auditReverseShotAxis(cuts);
    expect(warnings).toHaveLength(1);
    const fixed = fixReverseShotAxisOnCut(cuts, warnings[0]?.cutId ?? "");
    expect(auditReverseShotAxis(fixed)).toHaveLength(0);
    expect(fixed[0]).toBe(cuts[0]);
    expect(fixed[1]?.blocking3d?.focalLengthMm).toBe(50);
  });
  it("AI 후보는 요청한 컷 수와 번호가 일치할 때만 통과한다", () => {
    expect(parseStoryScriptCandidate(JSON.stringify({ script: "[컷 1] 첫\n[컷 2] 끝", analysis: "검토" }), "draft", 2, "input").script).toContain("[컷 2]");
    expect(() => parseStoryScriptCandidate(JSON.stringify({ script: "[컷 1] 첫\n[컷 3] 끝" }), "rewrite", 2, "input")).toThrow(/컷 번호/u);
    expect(() => parseStoryScriptCandidate("not-json", "draft", 4, "input")).toThrow(/형식/u);
    expect(parseStoryScriptCandidate(JSON.stringify({ analysis: "컷 3의 동기가 불명확하다" }), "analyze", 2, "input").script).toBeNull();
  });

  it("여러 줄 대사 속 컷 번호를 실제 컷 경계로 오인하지 않는다", () => {
    const script = '[컷 1] 도입\n민지: “표지에는 이렇게 써 있어.\n[컷 2] 안내문이야.\n여기까지야.”\n[컷 3] 다음 장면';
    const cuts = parse(script);
    expect(cuts.map((cut) => cut.sceneTitle)).toEqual(["1컷", "3컷"]);
    expect(storyScriptCutNumbers(script)).toEqual([1, 3]);
    expect(cuts[0]?.dialogues[0]?.text).toBe("표지에는 이렇게 써 있어.\n[컷 2] 안내문이야.\n여기까지야.");
    expect(cuts[0]?.scriptSource).toContain("[컷 2] 안내문이야.");
    expect(cuts[0]?.actionSummary).toBe("도입");
    expect(cuts.map((cut) => cut.scriptNumber)).toEqual([1, 3]);
  });
  it("나레이션과 화자 없는 여러 줄 따옴표에도 같은 경계 규칙을 쓴다", () => {
    const script = '[컷 4] 시작\n[내레이션] 『이야기\n[컷 90] 속의 이야기\n끝』\n[컷 7] 장면\n「편지\n8. 거짓 경계\n끝」\n[컷 11] 마침';
    const buckets = scanStoryScript(script);
    expect(storyScriptCutNumbers(script)).toEqual([4, 7, 11]);
    expect(buckets?.[0]?.dialogues[0]).toMatchObject({ kind: "narration", text: "이야기\n[컷 90] 속의 이야기\n끝" });
    expect(buckets?.[1]?.dialogues[0]).toMatchObject({ speaker: "등장인물", text: "편지\n8. 거짓 경계\n끝" });
  });
  it("짝이 다른 닫는 따옴표와 이스케이프된 따옴표로 대사를 일찍 끊지 않는다", () => {
    const script = [
      "[컷 1] 시작", '민지: "첫 줄', '[컷 90] 표지에 적힌 \\"', '계속"', "[컷 2] 중간",
      "준: 「첫 줄", "[컷 91] 닫히지 않은 ”", "진짜 끝」", "[컷 3] 끝",
    ].join("\n");
    expect(storyScriptCutNumbers(script)).toEqual([1, 2, 3]);
    expect(parse(script)[0]?.dialogues[0]?.text).toContain('[컷 90] 표지에 적힌 \\"');
    expect(parse(script)[1]?.dialogues[0]?.text).toContain("[컷 91] 닫히지 않은 ”");
  });
  it("대사 전후의 지문이 있어도 화자, 대사와 실제 컷 번호를 구분한다", () => {
    const source = "[컷 1] 방\n해나: (속삭이며) “금방 갈게.\n[컷 99] 먼저 가.” (퇴장)\n[컷 2] 역\n유리: “기다려.”";
    const parsed = scanStoryScript(source);
    expect(parsed?.map(item => item.number)).toEqual([1, 2]);
    expect(parsed?.[0]?.dialogues[0]).toMatchObject({ speaker: "해나", text: "금방 갈게.\n[컷 99] 먼저 가." });
    expect(parsed?.[0]?.actionParts).toEqual(["방", "(속삭이며)", "(퇴장)"]);
  });
  it("여러 줄 대사가 닫힌 자리에서 다른 화자의 긴 대사가 시작되어도 실제 컷만 나눈다", () => {
    const source = '[컷 1] 해나: “문을\n닫아.” (퇴장) 유리: 「잠깐\n[컷 90] 내 말 들어 봐.」 수아: "이건\n[컷 91] 농담이야."\n[컷 2] 역';
    const parsed = scanStoryScript(source);
    expect(parsed?.map(item => item.number)).toEqual([1, 2]);
    expect(parsed?.[0]?.dialogues.map(({ speaker, text }) => [speaker, text])).toEqual([
      ["해나", "문을\n닫아."], ["유리", "잠깐\n[컷 90] 내 말 들어 봐."], ["수아", "이건\n[컷 91] 농담이야."],
    ]);
    expect(parsed?.[0]?.actionParts).toEqual(["(퇴장)"]);
  });

  it("머리말은 첫 실제 컷에 남기고 일반 산문에는 명시 번호를 만들지 않는다", () => {
    const explicit = scanStoryScript("작품 머리말\r\n[Cut 03] 도입\r\n민지: 안녕\r\n[컷 8] 끝");
    expect(explicit?.[0]?.source).toBe("작품 머리말\n도입\n민지: 안녕");
    expect(explicit?.map((bucket) => bucket.number)).toEqual([3, 8]);
    expect(scanStoryScript("단락 하나\n단락 둘")).toBeNull();
    expect(storyScriptCutNumbers("단락 하나\n단락 둘")).toEqual([]);
    const prose = parseStoryScriptBuckets("단락 하나\n\n단락 둘", () => ["단락 하나", "단락 둘"]);
    expect(prose.map((bucket) => bucket.number)).toEqual([undefined, undefined]);
    expect(prose.map((bucket) => bucket.source)).toEqual(["단락 하나", "단락 둘"]);
  });
  it("정확히 보존할 수 없는 컷 번호와 과도한 산문 컷을 거절한다", () => {
    expect(() => scanStoryScript("[컷 9007199254740993] 손실되는 번호")).toThrow(/컷 번호/u);
    expect(() => parseStoryScriptBuckets("원문", () => Array.from({ length: 2_001 }, () => "문단"))).toThrow(/2,000컷/u);
  });
  it("AI 후보의 컷 수 검증도 인용된 가짜 컷 표기를 제외한다", () => {
    const script = '[컷 1] 시작\n민지: “인용문\n[컷 88] 그대로 읽어.\n끝”\n[컷 2] 마무리';
    const candidate = parseStoryScriptCandidate(JSON.stringify({ script }), "rewrite", 2, "원래 대본");
    expect(candidate.script).toBe(script);
    expect(() => parseStoryScriptCandidate(JSON.stringify({ script: script.replace("[컷 2] 마무리", "[컷 3] 마무리") }), "rewrite", 2, "원래 대본")).toThrow(/컷 번호/u);
  });
});
