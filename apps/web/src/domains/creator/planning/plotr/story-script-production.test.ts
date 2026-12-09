import { describe, expect, it } from "vitest";
import { createPlotrDocumentFromTemplate } from "./plotr-device-store";
import { parseScriptToPlotrCuts, auditReverseShotAxis, fixReverseShotAxisOnCut, splitPlotrCut, mergePlotrCutWithNext, movePlotrCut } from "./plotr-script-cut-engine";
import { parseStoryScriptCandidate } from "./story-script-assistance";
import { extractConsistencyAssetsFromScript } from "./plotr-genre-templates";
import { reconcileStoryCuts } from "./story-cut-reconciliation";
import type { StoryThreeDBlockingState } from "./plotr-types";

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
});
