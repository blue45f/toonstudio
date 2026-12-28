import { describe, expect, it } from "vitest";
import { createEmptyPlotrDocument } from "./story-beat-device-store";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import { planStoryCutCount, storyCutCountSource } from "./story-cut-count";
import { validateStoryDocument } from "./story-document-validation";
import { analyzeScriptToCutsWithDepth } from "./story-hand-drawn-conti-analysis";
import { insertStoryContinuation } from "./story-image-continuation";
import { storyProductionDocument, storyProductionImage } from "./story-production-test-utils";
import { readStorySpeaker } from "./story-script-parser";

const rawScript = [
  "1컷: 해나가 불이 꺼진 교실로 들어간다.", "해나: “다들 어디 갔지?”",
  "2 컷： 해나가 창문을 연다.", "3컷: 종이 울린다.", "해나: “지금은 4컷: 시작이 아니야.”",
  "컷 4: 빈 의자에 물이 떨어진다.", "[5컷] 불이 켜진다.",
].join("\n");
const cuts = parseScriptToPlotrCuts({ script: rawScript, format: "webtoon", inputMode: "script" });
const doc = { ...createEmptyPlotrDocument("cut-count"), rawScript, cuts };

describe("글 콘티 컷 수 조절", () => {
  it("마지막 한 컷과 이어 그린 그림 묶음은 반응을 더해도 끝에 둔다", () => {
    const original = storyProductionDocument();
    const single = { ...original, cuts: [original.cuts[0]!] };
    const chain = insertStoryContinuation(single, single.cuts[0]!.id, "마지막 그림자", "follow").document;
    for (const before of [single, chain]) {
      const expanded = planStoryCutCount(before, 5, true);
      if (!expanded) throw new Error("마지막 장면을 늘릴 수 없습니다.");
      expect(expanded.cuts.slice(-before.cuts.length).map(cut => cut.id)).toEqual(before.cuts.map(cut => cut.id));
      expect(expanded.cuts.flatMap(cut => cut.dialogues)).toEqual(before.cuts.flatMap(cut => cut.dialogues));
      const restored = planStoryCutCount({ ...before, cuts: expanded.cuts }, before.cuts.length, true);
      expect(restored?.cuts.map(cut => cut.id)).toEqual(before.cuts.map(cut => cut.id));
    }
  });

  it("앞에 번호를 적은 1컷: 표기와 기존 형식을 같이 읽고 대사 속 번호는 유지한다", () => {
    expect(cuts.map(cut => cut.scriptNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(cuts[2]?.dialogues[0]?.text).toContain("4컷: 시작");
    expect(readStorySpeaker("12컷: 불빛이 꺼진다.")).toBeNull();
    const other = parseScriptToPlotrCuts({ script: "컷 1: 문이 열린다.\n해나: “아니야.\n2컷: 이건 대사야.”\n컷 7: 끝", format: "webtoon", inputMode: "script" });
    expect(other.map(cut => cut.scriptNumber)).toEqual([1, 7]);
  });

  it("지문·대사·마지막 훅을 순서대로 보존하고 장면 정보와 콘티 원문을 바꾸지 않는다", () => {
    const preview = planStoryCutCount(doc, 3, true);
    if (!preview) throw new Error("미리보기 실패");
    expect(preview.cuts).toHaveLength(3);
    expect(preview.cuts.map(cut => cut.actionSummary).join("\n")).toBe(cuts.map(cut => cut.actionSummary).join("\n"));
    expect(preview.cuts.flatMap(cut => cut.dialogues)).toEqual(cuts.flatMap(cut => cut.dialogues));
    expect(preview.cuts.at(-1)?.foreshadowTag).toBe(cuts.at(-1)?.foreshadowTag);
    expect(validateStoryDocument({ ...doc, cuts: preview.cuts }).rawScript).toBe(rawScript);
    expect(doc.cuts).toHaveLength(5);
    expect(planStoryCutCount(doc, 201, true)).toBeNull();
  });

  it("정밀 분석한 글 콘티의 기본 높이는 합치고 따로 늘려 둔 높이와 도입은 지킨다", () => {
    const script = [
      "1컷: 해나가 교실로 들어간다.", "해나: “다들 어디 갔지?”", "2컷: 창문을 연다.",
      "3컷: 종소리가 들린다.", "4컷: 빈 의자에 물이 떨어진다.", "5컷: 불이 켜진다.",
    ].join("\n");
    const analyzed = analyzeScriptToCutsWithDepth({ doc: { ...doc, rawScript: script }, depth: "detailed" });
    const original = { ...doc, cuts: analyzed.cuts, assets: analyzed.assets, rawScript: script };
    expect(original.cuts).toHaveLength(5);
    const expanded = planStoryCutCount(original, 8, true);
    if (!expanded) throw new Error("반응 컷 추가 실패");
    const adjusted = planStoryCutCount(validateStoryDocument({ ...original, cuts: expanded.cuts }), 4, true);
    expect(adjusted?.removed).toHaveLength(3);
    expect(adjusted?.cuts).toHaveLength(4);
    expect(adjusted?.cuts[0]).toEqual(original.cuts[0]);
    const tall = original.cuts.map((cut, index) => index === 2 ? { ...cut, panelHeightWeight: 1.8 } : cut);
    expect(planStoryCutCount({ ...original, cuts: tall }, 4, true)).toBeNull();
  });

  it("수를 다시 줄일 때 제안했던 반응만 정리하고 원본 컷의 식별자와 지문을 유지한다", () => {
    const expanded = planStoryCutCount(doc, 9, true);
    if (!expanded) throw new Error("콘티 조절 실패");
    const restored = planStoryCutCount(validateStoryDocument({ ...doc, cuts: expanded.cuts }), 5, true);
    expect(restored?.cuts.map(cut => [cut.id, cut.actionSummary])).toEqual(cuts.map(cut => [cut.id, cut.actionSummary]));
  });

  it("기존 이미지와 이어 그린 컷 사이를 나누지 않고 새 컷에 원본을 복제하지 않는다", () => {
    const original = storyProductionDocument();
    const source = original.cuts[0]!;
    const chain = insertStoryContinuation(original, source.id, "그림자를 바라본다.", "follow").document;
    const preview = planStoryCutCount(chain, 12, true);
    if (!preview) throw new Error("미리보기 실패");
    const index = preview.cuts.findIndex(cut => cut.id === "follow");
    expect(preview.cuts[index - 1]?.id).toBe(source.id);
    expect(preview.cuts.map(cut => cut.generatedImage).filter(Boolean)).toEqual(chain.cuts.map(cut => cut.generatedImage).filter(Boolean));
    expect(preview.cuts.flatMap(cut => cut.dialogues)).toEqual(chain.cuts.flatMap(cut => cut.dialogues));
    expect(preview.cuts.map(cut => cut.orderIndex)).toEqual(Array.from({ length: 12 }, (_, i) => i));
    const saved = validateStoryDocument({ ...chain, cuts: preview.cuts });
    expect(saved.cuts).toHaveLength(12);
    const shrunk = planStoryCutCount(saved, chain.cuts.length, true);
    expect(shrunk?.cuts.map(cut => cut.id)).toEqual(chain.cuts.map(cut => cut.id));
    expect(shrunk?.removed).toHaveLength(12 - chain.cuts.length);
  });

  it("그림 컷 사이에 추가한 반응 중 카메라 방향을 바꾼 컷과 다른 컷이 참조한 컷을 보존한다", () => {
    const drawn = cuts.map(cut => ({ ...cut, generatedImage: storyProductionImage }));
    const preview = planStoryCutCount({ ...doc, cuts: drawn }, 10, true);
    if (!preview) throw new Error("미리보기 실패");
    const [edited, referenced] = preview.cuts.filter(cut => cut.reactionBaseline);
    const changed = preview.cuts.map(cut => {
      if (cut === edited) return { ...cut, cameraShot: "풀 숏" };
      if (cut.id === drawn[0]!.id) return { ...cut, referenceCutIds: [referenced!.id] };
      return cut;
    });
    const saved = validateStoryDocument({ ...doc, cuts: changed });
    expect(storyCutCountSource(saved.cuts).min).toBe(7);
    expect(planStoryCutCount(saved, 6, true)).toBeNull();
    const result = planStoryCutCount(saved, 7, true);
    expect(result?.cuts.find(cut => cut.id === edited!.id)?.cameraShot).toBe("풀 숏");
    expect(result?.cuts.find(cut => cut.id === referenced!.id)).toBeDefined();
    expect(result?.cuts.filter(cut => cut.generatedImage)).toHaveLength(5);
  });

  it("효과선이 없는 컷은 함께 줄이되 속도선과 집중선은 반응 컷을 걷어낸 뒤에도 각각 남긴다", () => {
    const lines = ["none", "speed", "none", "focus"] as const;
    const illustrated = lines.map((effectLine, i) => ({ ...cuts[i]!, effectLine }));
    const source = { ...doc, cuts: illustrated };
    expect(storyCutCountSource(illustrated).min).toBe(2);
    expect(planStoryCutCount(source, 1, true)).toBeNull();
    const expanded = planStoryCutCount(source, 8, true);
    if (!expanded) throw new Error("반응 컷 추가 실패");
    const saved = validateStoryDocument({ ...source, cuts: expanded.cuts });
    expect(storyCutCountSource(saved.cuts).min).toBe(2);
    const shrunk = planStoryCutCount(saved, 2, true);
    expect(shrunk?.cuts.map(cut => cut.effectLine)).toEqual(["speed", "focus"]);
    expect(shrunk?.cuts.flatMap(cut => cut.dialogues)).toEqual(illustrated.flatMap(cut => cut.dialogues));
    expect(shrunk?.cuts.map(cut => cut.actionSummary).join("\n")).toBe(illustrated.map(cut => cut.actionSummary).join("\n"));
  });

  it("같은 효과선은 한 컷에 담고 장면을 옮기면 새 장면의 첫 효과선을 따른다", () => {
    const lines = ["focus", "none", "speed", "speed"] as const;
    const illustrated = lines.map((effectLine, i) => ({ ...cuts[i]!, productionSceneId: i ? "yard" : "room", effectLine }));
    const plan = planStoryCutCount({ ...doc, cuts: illustrated }, 2, true);
    expect(plan?.cuts.map(cut => cut.effectLine)).toEqual(["focus", "speed"]);
  });

  it("작화, 참조, 직접 편집한 장면 프롬프트와 장면 경계는 합치지 않는다", () => {
    const isolated = [
      { ...cuts[0]!, generatedImage: storyProductionImage },
      { ...cuts[1]!, referenceCutIds: [cuts[2]!.id] }, cuts[2]!,
      { ...cuts[3]!, scenePrompt: "손가락을 먼저 잡아 줘." },
      { ...cuts[4]!, productionSceneId: "door" },
    ];
    expect(storyCutCountSource(isolated).min).toBe(5);
    expect(planStoryCutCount({ ...doc, cuts: isolated }, 4, true)).toBeNull();
  });
});
