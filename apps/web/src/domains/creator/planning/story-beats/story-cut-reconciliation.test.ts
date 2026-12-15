import { describe, expect, it } from "vitest";
import type { PlotrCutCard, StoryCutImage } from "./story-beat-types";
import { reconcileStoryCuts } from "./story-cut-reconciliation";
import { mergePlotrCutWithNext, parseScriptToPlotrCuts, splitPlotrCut } from "./story-beat-script-cut-engine";

const image = (name: string): StoryCutImage => ({
  dataUrl: "data:image/png;base64," + name,
  width: 1, height: 1, model: "fixture", prompt: name,
  createdAtIso: "2026-12-09T00:00:00Z", inputFingerprint: name,
});
function cut(id: string, source: string, patch: Partial<PlotrCutCard> = {}): PlotrCutCard {
  return {
    id, scriptSource: source, orderIndex: 0, sceneTitle: id, actionSummary: source,
    dialogues: [{ id: id + "-dialogue", speaker: "민지", text: source, kind: "speech" }],
    cameraShot: "미디엄샷", cameraSide: "left", locationName: "교실", emotionBeat: "도입",
    tensionScore: 40, effectLine: "none", sfxText: "", referencedAssetIds: [],
    bubblesApplied: false, panelBorderEnabled: true, panelBorderWidthPx: 2,
    renderReady: false, compositionBrief: source, durationSec: 3, ...patch,
  };
}

describe("원문 기반 컷 재분해의 식별자와 편집 보존", () => {
  it("산문 앞에 컷을 삽입해도 기존 이미지가 새 컷으로 이동하지 않는다", () => {
    const a = image("A");
    const b = image("B");
    const previous = [
      cut("plotr-cut-1", "A", { generatedImage: a, referenceCutIds: ["plotr-cut-2"] }),
      cut("plotr-cut-2", "B", { generatedImage: b }),
    ];
    const result = reconcileStoryCuts(previous, [
      cut("plotr-cut-1", "새 도입"), cut("plotr-cut-2", "A"), cut("plotr-cut-3", "B"),
    ]);
    expect(result.map((entry) => entry.scriptSource)).toEqual(["새 도입", "A", "B"]);
    expect(result.map((entry) => entry.generatedImage)).toEqual([undefined, a, b]);
    expect(result[1]?.id).toBe("plotr-cut-1");
    expect(result[2]?.id).toBe("plotr-cut-2");
    expect(result[1]?.referenceCutIds).toEqual(["plotr-cut-2"]);
    expect(new Set(result.map((entry) => entry.id)).size).toBe(3);
  });

  it("원문 순서가 바뀌면 이미지·수동 편집은 내용과 함께 이동하고 시간을 재계산한다", () => {
    const a = cut("old-a", "A", { generatedImage: image("A"), durationSec: 8, actionSummary: "직접 고친 A" });
    const b = cut("old-b", "B", { generatedImage: image("B"), durationSec: 2 });
    const result = reconcileStoryCuts([a, b], [cut("parsed-1", "B"), cut("parsed-2", "A")]);
    expect(result.map((entry) => entry.id)).toEqual(["old-b", "old-a"]);
    expect(result.map((entry) => entry.generatedImage?.inputFingerprint)).toEqual(["B", "A"]);
    expect(result[1]?.actionSummary).toBe("직접 고친 A");
    expect(result.map((entry) => entry.orderIndex)).toEqual([0, 1]);
    expect(result.map((entry) => entry.subtitleTimingLabel)).toEqual(["0.0s–2.0s", "2.0s–10.0s"]);
  });

  it("원문이 같으면 제거한 소재 참조까지 포함해 모든 수동 연출을 보존한다", () => {
    const edited = cut("original", "원문", {
      sceneTitle: "수동 제목", actionSummary: "수동 지문", locationName: "수동 장소",
      emotionBeat: "수동 감정", tensionScore: 19, effectLine: "flash", sfxText: "쾅",
      dialogues: [{ id: "manual-dialogue", speaker: "준", text: "수정한 대사", kind: "narration" }],
      compositionBrief: "수동 구도", cameraShot: "수동 카메라", cameraSide: "right",
      framingPreset: "high-angle", lightingMood: "rain", cameraMoveCue: "팬",
      panelBorderEnabled: false, panelBorderWidthPx: 7, foreshadowTag: "복선",
      bubblesApplied: true, referencedAssetIds: [], referenceCutIds: ["original"],
      generatedImage: image("kept"), sourceImages: [image("older")], durationSec: 7,
    });
    const result = reconcileStoryCuts([edited], [cut("renumbered", "원문", { referencedAssetIds: ["auto"] })]);
    expect(result[0]).toEqual({ ...edited, orderIndex: 0, renderReady: true, subtitleTimingLabel: "0.0s–7.0s", scriptNumber: undefined });
  });

  it("안정적인 명시 번호의 원문을 고치면 이전 이미지는 원본으로 보관하고 활성 이미지로 재사용하지 않는다", () => {
    const previous = cut("original", "이전 장면", { scriptNumber: 12, generatedImage: image("old"), sourceImages: [image("older")] });
    const next = cut("parsed-12", "바뀐 장면", { scriptNumber: 12 });
    const result = reconcileStoryCuts([previous], [next]);
    expect(result[0]).toMatchObject({ id: "original", actionSummary: "바뀐 장면", scriptNumber: 12, renderReady: false });
    expect(result[0]?.generatedImage).toBeUndefined();
    expect(result[0]?.sourceImages).toEqual([image("older"), image("old")]);
    expect(previous.generatedImage).toEqual(image("old"));
  });

  it("같은 번호의 원문을 고쳐도 수동 대사와 카메라를 보존하고 새 파싱 정보로 갱신한다", () => {
    const parse = (script: string) => parseScriptToPlotrCuts({ script, format: "ai-drama", inputMode: "script" });
    const [original] = parse("[컷 7] 승강장에 도착한다.\n민지: 처음 대사");
    const [parsed] = parse("[컷 7] 문이 열리며 뛰어든다.\n민지: 새 원문 대사");
    if (!original || !parsed) throw new Error("컷 fixture가 필요해요.");
    const edited: PlotrCutCard = {
      ...original, id: "original", generatedImage: image("old"), renderReady: true,
      dialogues: original.dialogues.map((dialogue) => ({ ...dialogue, text: "내가 고친 대사" })),
      cameraShot: "손으로 잡은 구도", cameraSide: "right", framingPreset: "high-angle",
      cameraMoveCue: "수동 이동",
    };
    const [result] = reconcileStoryCuts([edited], [parsed]);
    expect(result).toMatchObject({
      id: "original", scriptSource: parsed.scriptSource, scriptNumber: 7,
      parsedCamera: parsed.parsedCamera,
      actionSummary: parsed.actionSummary, effectLine: parsed.effectLine, tensionScore: parsed.tensionScore,
      dialogues: edited.dialogues, cameraShot: edited.cameraShot, cameraSide: edited.cameraSide,
      framingPreset: edited.framingPreset, cameraMoveCue: edited.cameraMoveCue,
      sourceImages: [image("old")], renderReady: false,
    });
    expect(result?.generatedImage).toBeUndefined();
    expect(result?.compositionBrief).toContain("손으로 잡은 구도 · 문이 열리며 뛰어든다.");
  });

  it("파싱에서 나온 대사와 카메라는 같은 번호의 새 원문을 따른다", () => {
    const [original] = parseScriptToPlotrCuts({ script: "[컷 2] 하늘을 본다.\n민지: 여기야.", format: "webtoon", inputMode: "script" });
    const [parsed] = parseScriptToPlotrCuts({ script: "[컷 2] 손목이 떨린다.\n준: 저기야.", format: "ai-drama", inputMode: "script" });
    if (!original || !parsed) throw new Error("컷 fixture가 필요해요.");
    const [result] = reconcileStoryCuts([original], [parsed]);
    expect(result).toMatchObject({ dialogues: parsed.dialogues, cameraShot: parsed.cameraShot,
      cameraSide: parsed.cameraSide, cameraMoveCue: parsed.cameraMoveCue, compositionBrief: parsed.compositionBrief });
  });

  it.each(["text", "structured", "missing"] as const)("같은 번호의 원문을 고쳐도 %s 기록의 수동 행동 요약은 보존한다", (sourceType) => {
    const parse = (script: string) => parseScriptToPlotrCuts({ script, format: "webtoon", inputMode: "script" });
    const [original, unchanged] = parse("[컷 7] 민지: 기다려.\n[컷 8] 창밖을 본다.");
    const next = parse("[컷 7] 문이 닫힌다.\n[컷 8] 창밖을 본다.");
    if (!original || !unchanged) throw new Error("컷 fixture가 필요해요.");
    const scriptSource = sourceType === "structured"
      ? { markerNumber: 7, actionSummary: original.actionSummary, dialogues: original.dialogues }
      : sourceType === "text" ? original.scriptSource : undefined;
    const generatedImage = image("old");
    const edited = { ...original, scriptSource, actionSummary: "작가가 고친 행동", generatedImage };
    const [result, preserved] = reconcileStoryCuts([edited, { ...unchanged, referenceCutIds: [edited.id] }], next);
    expect(result).toMatchObject({ actionSummary: edited.actionSummary, sourceImages: [generatedImage], renderReady: false });
    expect(result?.generatedImage).toBeUndefined();
    expect(preserved?.referenceCutIds).toEqual([edited.id]);
    if (scriptSource) {
      expect(reconcileStoryCuts([{ ...original, scriptSource }, unchanged], next)[0]?.actionSummary).toBe("문이 닫힌다.");
    }
  });

  it("텍스트형 옛 컷의 카메라를 파싱값으로 확인할 수 없으면 기존 값을 유지한다", () => {
    const [original] = parseScriptToPlotrCuts({ script: "[컷 2] 하늘을 본다.\n민지: 여기야.", format: "webtoon", inputMode: "script" });
    const [parsed] = parseScriptToPlotrCuts({ script: "[컷 2] 손목이 떨린다.\n준: 저기야.", format: "ai-drama", inputMode: "script" });
    if (!original || !parsed) throw new Error("컷 fixture가 필요해요.");
    const old = { ...original, parsedCamera: undefined };
    const [result] = reconcileStoryCuts([old], [parsed]);
    expect(result).toMatchObject({ scriptSource: parsed.scriptSource, actionSummary: parsed.actionSummary,
      dialogues: parsed.dialogues, cameraShot: old.cameraShot, cameraSide: old.cameraSide });
    expect(result?.cameraMoveCue).toBeUndefined();
  });

  it("번호와 원문 텍스트가 없는 객체형 컷은 유일하게 일치하는 원래 파싱 내용으로 찾는다", () => {
    const [parsed] = parseScriptToPlotrCuts({ script: "문이 열렸다.\n민지: 들어와.", format: "webtoon", inputMode: "script" });
    if (!parsed) throw new Error("컷 fixture가 필요해요.");
    const old: PlotrCutCard = {
      ...parsed,
      id: "legacy",
      parsedCamera: undefined,
      scriptSource: { actionSummary: parsed.actionSummary, dialogues: parsed.dialogues },
      dialogues: [{ id: "manual", speaker: "민지", text: "조심해서 들어와.", kind: "speech" }],
      framingPreset: "high-angle",
      generatedImage: image("kept"),
    };
    const [result] = reconcileStoryCuts([old], [parsed]);
    expect(result).toMatchObject({
      id: old.id, scriptSource: parsed.scriptSource, dialogues: old.dialogues,
      framingPreset: old.framingPreset, generatedImage: old.generatedImage,
    });
    expect(result?.parsedCamera).toBeUndefined();
  });

  it("명시 번호를 다시 매겨도 유일한 원문이 이미지 연결의 우선 근거다", () => {
    const previous = [cut("old-a", "A", { scriptNumber: 1, generatedImage: image("A") }), cut("old-b", "B", { scriptNumber: 2, generatedImage: image("B") })];
    const result = reconcileStoryCuts(previous, [cut("new-1", "B", { scriptNumber: 1 }), cut("new-2", "A", { scriptNumber: 2 })]);
    expect(result.map((entry) => [entry.id, entry.scriptNumber, entry.generatedImage?.inputFingerprint])).toEqual([["old-b", 1, "B"], ["old-a", 2, "A"]]);
  });

  it("반복 원문은 유일한 명시 번호가 있을 때만 서로 구별한다", () => {
    const a = cut("old-a", "같은 원문", { scriptNumber: 7, generatedImage: image("A") });
    const b = cut("old-b", "같은 원문", { scriptNumber: 9, generatedImage: image("B") });
    const result = reconcileStoryCuts([a, b], [cut("next-b", "같은 원문", { scriptNumber: 9 }), cut("next-a", "같은 원문", { scriptNumber: 7 })]);
    expect(result.map((entry) => entry.generatedImage?.inputFingerprint)).toEqual(["B", "A"]);
    expect(() => reconcileStoryCuts([{ ...a, scriptNumber: undefined }, { ...b, scriptNumber: undefined }], [cut("p1", "같은 원문"), cut("p2", "같은 원문")])).toThrow(/안전하게/u);
  });

  it("자동 생성 ID의 숫자를 명시 컷 번호로 추측하지 않는다", () => {
    const previous = [cut("plotr-cut-1", "A", { generatedImage: image("A") })];
    const before = JSON.stringify(previous);
    expect(() => reconcileStoryCuts(previous, [cut("plotr-cut-1", "완전히 다른 장면", { scriptNumber: 1 })])).toThrow(/보존/u);
    expect(JSON.stringify(previous)).toBe(before);
  });

  it("실제 표기를 포함한 옛 원문에서는 명시 번호를 읽고 번호 없는 옛 컷은 일치한 내용으로만 옮긴다", () => {
    const old = cut("old", "[컷 17] 이전 장면", { generatedImage: image("old") });
    expect(reconcileStoryCuts([old], [cut("new", "새 장면", { scriptNumber: 17 })])[0]?.sourceImages).toEqual([image("old")]);
    const legacy = cut("legacy", "유지", { scriptSource: undefined, generatedImage: image("legacy") });
    const same = cut("new", "유지");
    expect(reconcileStoryCuts([legacy], [same])[0]?.generatedImage).toEqual(image("legacy"));
    expect(() => reconcileStoryCuts([legacy], [cut("legacy", "변경")])).toThrow(/보존/u);
  });

  it("원문 삭제나 모호한 변경이 있으면 다른 컷의 원본도 버리지 않고 전체 재분해를 거절한다", () => {
    const previous = [cut("old-a", "A", { generatedImage: image("A") }), cut("old-b", "B", { generatedImage: image("B") })];
    const before = JSON.stringify(previous);
    expect(() => reconcileStoryCuts(previous, [cut("new-a", "A")])).toThrow(/보존/u);
    expect(JSON.stringify(previous)).toBe(before);
    expect(() => reconcileStoryCuts(previous, [cut("new-a", "A"), cut("new-c", "C")])).toThrow(/안전하게/u);
  });

  it("수동 분할·병합한 컷을 원래 대본으로 다시 분해해 조각을 잃거나 복제하지 않는다", () => {
    const previous = [cut("a", "A", { scriptNumber: 1, generatedImage: image("A") }), cut("b", "B", { scriptNumber: 2 })];
    const split = splitPlotrCut(previous, "a");
    expect(() => reconcileStoryCuts(split, previous)).toThrow(/보존/u);
    const merged = mergePlotrCutWithNext(previous, "a");
    expect(() => reconcileStoryCuts(merged, previous)).toThrow(/보존/u);
  });

  it("새 컷의 ID 중복은 고치고 새 참조는 최종 ID로 연결한다", () => {
    const previous = [cut("p1", "A")];
    const next = [cut("p1", "신규", { referenceCutIds: ["p2"] }), cut("p2", "A")];
    const result = reconcileStoryCuts(previous, next);
    expect(new Set(result.map((entry) => entry.id)).size).toBe(2);
    expect(result[0]?.referenceCutIds).toEqual(["p1"]);
    const duplicates = reconcileStoryCuts([], [cut("same", "A"), cut("same", "B")]);
    expect(new Set(duplicates.map((entry) => entry.id)).size).toBe(2);
    expect(() => reconcileStoryCuts([], [cut("same", "A"), cut("same", "B", { referenceCutIds: ["same"] })])).toThrow(/참조 식별자/u);
  });

  it("기존 ID 중복과 보관 한도 초과는 원본을 자르지 않고 거절한다", () => {
    expect(() => reconcileStoryCuts([cut("same", "A"), cut("same", "B")], [])).toThrow(/식별자/u);
    const previous = cut("old", "A", { scriptNumber: 1, generatedImage: image("current"), sourceImages: Array.from({ length: 200 }, (_, index) => image("old-" + index)) });
    expect(() => reconcileStoryCuts([previous], [cut("new", "B", { scriptNumber: 1 })])).toThrow(/200개/u);
    expect(previous.sourceImages).toHaveLength(200);
  });
});
