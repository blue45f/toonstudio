import { describe, expect, it } from "vitest";
import {
  analyzeScriptForEditing,
  dialoguesBySpeaker,
  renderNumberedScript,
  toAppearanceRecords,
} from "./studio-script-edit-assist";

const characters = [
  { id: "minseo", name: "민서", aliases: ["서아"] },
  { id: "junho", name: "준호" },
];

const script = [
  "장면 1 교실",
  "[컷 1]",
  "민서가 창가에 선다.",
  "민서: 왔어?",
  "[컷 3]",
  "준호: 늦어서 미안.",
  "민서: 괜찮아.",
  "장면 2 복도",
  "[컷 4]",
  "서아가 복도를 달린다.",
  "[나레이션] 그날 이후로 모든 게 달라졌다.",
  "낯선 목소리: 거기 서!",
].join("\n");

describe("대본 편집 보조", () => {
  it("페이지·컷 자동 번호와 원문 번호 어긋남을 함께 보여준다", () => {
    const report = analyzeScriptForEditing({ script, characters, cutsPerPage: 2 });
    expect(report.cuts.map((c) => c.cutNumber)).toEqual([1, 2, 3]);
    expect(report.cuts.map((c) => c.pageNumber)).toEqual([1, 1, 2]);
    expect(report.cuts[1]?.sourceCutNumber).toBe(3);
    expect(report.cuts[1]?.renumbered).toBe(true);
    expect(report.renumberedCutCount).toBe(2);
    expect(report.sceneCount).toBe(2);
    expect(report.pageCount).toBe(2);
  });

  it("화자별 대사를 추적하고 미등록 화자를 따로 드러낸다", () => {
    const report = analyzeScriptForEditing({ script, characters });
    const minseo = report.speakers.find((s) => s.speaker === "민서");
    expect(minseo).toMatchObject({ characterId: "minseo", dialogueCount: 2, firstCutNumber: 1, lastCutNumber: 2 });
    expect(report.unknownSpeakers).toEqual(["낯선 목소리"]);
    expect(dialoguesBySpeaker(report, "민서").map((d) => d.text)).toEqual(["왔어?", "괜찮아."]);
    expect(report.dialogues.some((d) => d.kind === "narration")).toBe(true);
  });

  it("등장 기록은 별칭 언급까지 잡고 대사 없는 등장을 구분한다", () => {
    const report = analyzeScriptForEditing({ script, characters });
    const minseo = report.appearances.find((a) => a.characterId === "minseo");
    expect(minseo?.sceneNumbers).toEqual([1, 2]);
    expect(minseo?.cutNumbers).toEqual([1, 2, 3]);
    expect(minseo?.dialogueCount).toBe(2);
    expect(minseo?.mentionedOnlyCutCount).toBe(1);
    const junho = report.appearances.find((a) => a.characterId === "junho");
    expect(junho?.cutNumbers).toEqual([2]);
  });

  it("컷 표기가 없으면 문단이 컷이 된다", () => {
    const report = analyzeScriptForEditing({
      script: "민서가 들어온다.\n\n준호: 왔어?\n\n민서: 응.",
      characters,
    });
    expect(report.cuts).toHaveLength(3);
    expect(report.cuts.every((c) => c.sourceCutNumber === null)).toBe(true);
  });

  it("번호를 다시 매긴 텍스트와 등장 역조회 입력 모양을 만든다", () => {
    const report = analyzeScriptForEditing({ script, characters });
    const rendered = renderNumberedScript(report);
    expect(rendered).toContain("[컷 2]");
    expect(rendered).not.toContain("[컷 3]\n준호");
    expect(rendered).toContain("민서: 왔어?");
    const { sceneRecords, sceneRefs } = toAppearanceRecords(report, "ep-1");
    expect(sceneRefs.map((r) => r.sceneId)).toEqual(["ep-1-scene-1", "ep-1-scene-2"]);
    const minseoScene1 = sceneRecords.find(
      (r) => r.characterId === "minseo" && r.sceneId === "ep-1-scene-1",
    );
    expect(minseoScene1?.cutCount).toBe(2);
    expect(minseoScene1?.costumeId).toBeNull();
  });

  it("빈 대본은 0으로 보고한다", () => {
    const report = analyzeScriptForEditing({ script: "", characters });
    expect(report.cuts).toEqual([]);
    expect(report.pageCount).toBe(0);
    expect(report.sceneCount).toBe(0);
  });
});
