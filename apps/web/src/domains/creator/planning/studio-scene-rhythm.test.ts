import { describe, expect, it } from "vitest";
import { analyzeScriptForEditing } from "./studio-script-edit-assist";
import { createManualSceneCard } from "./studio-structure-scene-cards";
import {
  buildSceneRhythm,
  rhythmFromSceneCards,
  rhythmFromScript,
  summarizeSceneRhythm,
} from "./studio-scene-rhythm";

describe("씬 리듬", () => {
  it("감정 신호 밀도가 가장 높은 장면이 강조점이 된다", () => {
    const points = buildSceneRhythm([
      {
        key: "a",
        sceneNumber: 1,
        title: "도입",
        text: "그가 교실에 들어와 자리에 앉는다. 창밖을 본다.",
        cutCount: 2,
        dialogueCount: 0,
        dialogueChars: 0,
      },
      {
        key: "b",
        sceneNumber: 2,
        title: "대치",
        text: "긴장! 숨죽인 대치, 추격이 시작된다! 도망쳐!",
        cutCount: 3,
        dialogueCount: 1,
        dialogueChars: 4,
      },
    ]);
    expect(points[1]?.isPeak).toBe(true);
    expect(points[1]?.intensity).toBe(1);
    expect(points[0]?.intensity).toBeLessThan(1);
    const summary = summarizeSceneRhythm(points);
    expect(summary.peakSceneNumber).toBe(2);
    expect(summary.totalCuts).toBe(5);
    expect(summary.dialogueHeaviestSceneNumber).toBe(2);
  });

  it("신호가 전부 없으면 강조점을 지어내지 않는다", () => {
    const points = buildSceneRhythm([
      {
        key: "a",
        sceneNumber: 1,
        title: "도입",
        text: "문을 연다.",
        cutCount: null,
        dialogueCount: 0,
        dialogueChars: 0,
      },
    ]);
    expect(points[0]?.intensity).toBe(0);
    expect(points[0]?.isPeak).toBe(false);
    expect(summarizeSceneRhythm(points).peakSceneNumber).toBeNull();
    expect(summarizeSceneRhythm(points).totalCuts).toBeNull();
  });

  it("낮은 강도가 세 장면 이어지면 늘어지는 구간으로 잡는다", () => {
    const calm = (sceneNumber: number) => ({
      key: `s${sceneNumber}`,
      sceneNumber,
      title: `장면 ${sceneNumber}`,
      text: "자리에 앉아 책을 펼친다. 페이지를 넘긴다.",
      cutCount: 1,
      dialogueCount: 0,
      dialogueChars: 0,
    });
    const points = buildSceneRhythm([
      calm(1),
      calm(2),
      calm(3),
      {
        key: "s4",
        sceneNumber: 4,
        title: "폭발",
        text: "폭발! 긴장 속에 도망친다! 추격!",
        cutCount: 1,
        dialogueCount: 0,
        dialogueChars: 0,
      },
    ]);
    const summary = summarizeSceneRhythm(points);
    expect(summary.flatStretches).toEqual([
      { fromSceneNumber: 1, toSceneNumber: 3, length: 3 },
    ]);
  });

  it("대본 보고서에서 장면별 길이·대사량을 실측한다", () => {
    const report = analyzeScriptForEditing({
      script: [
        "장면 1 교실",
        "[컷 1]",
        "민서: 왔어?",
        "장면 2 골목",
        "[컷 2]",
        "밤 골목에서 긴장한 채 숨죽인다!",
        "[컷 3]",
        "민서: 뛰자!",
      ].join("\n"),
      characters: [{ id: "minseo", name: "민서" }],
    });
    const points = rhythmFromScript(report);
    expect(points).toHaveLength(2);
    expect(points[0]?.cutCount).toBe(1);
    expect(points[1]?.cutCount).toBe(2);
    expect(points[1]?.dialogueCount).toBe(1);
    expect(points[1]?.isPeak).toBe(true);
    expect(points[0]?.dialogueRatio).toBeGreaterThan(0);
  });

  it("장면 카드는 대사·컷 없이 글자 수만으로 잰다", () => {
    const card = {
      ...createManualSceneCard({ id: "c1", title: "이별" }),
      goal: "눈물을 참으며 말한다",
    };
    const points = rhythmFromSceneCards([card]);
    expect(points[0]?.cutCount).toBeNull();
    expect(points[0]?.dialogueCount).toBe(0);
    expect(points[0]?.charCount).toBeGreaterThan(0);
  });
});
