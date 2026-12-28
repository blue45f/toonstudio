import { describe, expect, it } from "vitest";

import { buildStudioStoryAdaptationPlan, buildWriterRoomFromStoryAdaptation, createStudioStoryDevelopmentDocument } from "./story-adaptation";
import { previewStoryPanelCount } from "./story-panel-count";
import { parseScreenplay } from "../workspace/screenplay-import";
import { matchNamedStudioScene, readStudioStorySceneSources } from "./studio-story-scene-source";

describe("회차 대본의 장면 구성", () => {
  it("장면 제목, 장소, 빈 줄을 둔 지문과 대사를 한 장면으로 내보낸다", () => {
    const source = "머리말.\r\n\r\n장면 7 — 폐역 / 새벽\r\n등불이 꺼진다.\r\n\r\n“조용히.”\r\n\r\nScene 8 - 부두\r\n배가 멀어진다.";
    const normalized = source.replaceAll("\r\n", "\n");
    const { headings } = readStudioStorySceneSources(source);
    expect(headings.map(scene => normalized.slice(scene.start, scene.end))).toEqual(["장면 7 — 폐역 / 새벽", "Scene 8 - 부두"]);
    const plan = buildStudioStoryAdaptationPlan(source);
    expect(plan.scenes.map(scene => scene.heading)).toEqual(["Scene 1", ...headings.map(scene => scene.heading)]);
    expect(plan.beats.map(beat => beat.summary)).toEqual(["머리말.", "등불이 꺼진다.", "“조용히.”", "배가 멀어진다."]);
    expect(plan.scenes[1]?.beatIds).toHaveLength(2);
    expect(parseScreenplay(source).scenes.slice(-2).map(scene => scene.location)).toEqual(["폐역 / 새벽", "부두"]);
    const base = createStudioStoryDevelopmentDocument();
    const development = { ...base, chapters: [...base.chapters, { id: "two", title: "사라진 배", body: source, status: "draft" as const }] };
    const writer = buildWriterRoomFromStoryAdaptation({ development, plan, chapterId: "two" });
    expect(writer.stages["episode-outline"].title).toBe("사라진 배");
    expect(writer.stages.scenes.items.map(scene => scene.heading)).toEqual(plan.scenes.map(scene => scene.heading));
    expect(() => buildWriterRoomFromStoryAdaptation({ development, plan, chapterId: "missing" })).toThrow();
  });
  it("대사 속 숫자와 장면 표기를 대사로 보존하되 실제 다음 장면은 따로 잡는다", () => {
    const text = "해나: “비밀번호는\n#1234\n\n장면 9 — 이건 대사야.\n잊지 마.”";
    for (const start of ["", "장면 1 — 방\n"]) {
      const plan = buildStudioStoryAdaptationPlan(start + text + "\n장면 2 — 마당\n해나가 걸어간다.");
      expect(plan.scenes).toHaveLength(2);
      expect(plan.beats[0]?.dialogue).toBe("비밀번호는 #1234 장면 9 — 이건 대사야. 잊지 마.");
      expect(plan.beats[1]?.summary).toBe("해나가 걸어간다.");
    }
  });

  it.each([221, 701, 1500, 4200])("지문과 %i자 대사를 화자부터 마지막 글자까지 남긴다", count => {
    const text = "가".repeat(count - 1) + "끝";
    const body = `해나: (숨을 죽인다.) “${text}”`;
    const plan = buildStudioStoryAdaptationPlan(body);
    expect(plan.beats[0]?.summary).toMatch(/^해나: \(숨을 죽인다\.\) “/u);
    expect(plan.beats.map(beat => beat.summary).join("")).toBe(body);
    expect(plan.beats.map(beat => beat.dialogue).join("")).toBe(text);
    const writer = buildWriterRoomFromStoryAdaptation({ development: createStudioStoryDevelopmentDocument(), plan });
    expect(writer.stages["dialogue-sfx"].dialogue.map(item => item.text).join("")).toBe(text);
  });

  it("닫히지 않은 인용으로 다음 장면을 지우지 않고 따옴표 없는 대사도 말풍선에 남긴다", () => {
    const body = "장면 1 — 안뜰\n솔: “잠깐\n장면 2 — 바닷가\n유리: 벌써 도착했어. 여기야!\n효과음: 철썩";
    const plan = buildStudioStoryAdaptationPlan(body);
    expect(plan.scenes.map(scene => scene.heading)).toEqual(["장면 1 — 안뜰", "장면 2 — 바닷가"]);
    expect(plan.beats.map(beat => beat.dialogue)).toContain("벌써 도착했어. 여기야!");
    expect(plan.beats.at(-1)?.dialogue).toBe("");
  });

  it.each(["해나: (속삭이며)", "해나(속삭이며):", "해나:"])("지문이 있는 대사를 다음 장면과 분리한다 (%s)", speaker => {
    const text = `장면 1 — 방\n${speaker} “금방 갈게.\n먼저 가.” (퇴장)\n장면 2 — 역\n유리: “기다려.”`;
    const plan = buildStudioStoryAdaptationPlan(text);
    expect(plan.scenes.map(item => item.heading)).toEqual(["장면 1 — 방", "장면 2 — 역"]);
    expect(plan.beats.map(item => item.dialogue).filter(Boolean)).toEqual(["금방 갈게. 먼저 가.", "기다려."]);
    expect(plan.beats.map(item => item.summary).join(" ")).toContain("(퇴장)");
    expect(previewStoryPanelCount(plan.beats, 1, true)).toBeNull();
  });

  it("한 줄에서 화자가 바뀌면 말풍선을 따로 두고 대사 안의 이스케이프 문자는 남긴다", () => {
    const plan = buildStudioStoryAdaptationPlan('해나: “갈게.” 유리: "네가 \\"간다\\"고?"');
    expect(plan.beats.map(({ summary, dialogue }) => [summary, dialogue])).toEqual([
      ["해나: “갈게.”", "갈게."], ['유리: "네가 \\"간다\\"고?"', '네가 \\"간다\\"고?'],
    ]);
  });

  it.each(["", " (퇴장)", " （무대를 나가며）"])("한 줄에서 답한 사람이 다음 줄까지 말해도 대사 속 번호를 보존한다 (%s)", aside => {
    const source = `장면 1 — 방\n해나: “열쇠 있어?”${aside} 유리: “암호는\n#1234\n잊지 마.”`;
    const plan = buildStudioStoryAdaptationPlan(source);
    expect(plan.scenes.map(scene => scene.heading)).toEqual(["장면 1 — 방"]);
    expect(plan.beats.map(beat => beat.summary)).toEqual([`해나: “열쇠 있어?”${aside}`, "유리: “암호는 #1234 잊지 마.”"]);
    for (const count of [1, 2, 4]) {
      const preview = previewStoryPanelCount(plan.beats, count, true);
      expect(preview?.beats).toHaveLength(count);
      expect(preview?.beats.map(beat => beat.dialogue).filter(Boolean).join("\n")).toBe("열쇠 있어?\n암호는 #1234 잊지 마.");
    }
  });

  it("일반 산문·숫자 목록은 종전대로 처리하고 공백 장면과 65번째 장면을 구분한다", () => {
    expect(["장면을 고른다.", "Scene 13th", "내부에서 문을 닫는다.", "1. 우산", "장면 1의 사람"].map(matchNamedStudioScene)).toEqual([null,null,null,null,null]);
    expect(buildStudioStoryAdaptationPlan("첫 문단.\n\n둘째 문단.").scenes).toHaveLength(2);
    const empty = buildStudioStoryAdaptationPlan("INT. 지하 통로\n\nS#2 부두\n배가 뜬다.");
    expect(empty.scenes.map(scene => scene.heading)).toEqual(["S#2 부두"]);
    expect(empty.warnings).toContain("empty-scene");
    const chapters = Array.from({ length: 65 }, (_, i) => `장면 ${i + 1} — 보관실\n상자를 연다.`);
    expect(buildStudioStoryAdaptationPlan(chapters.slice(0,64).join("\n")).warnings).not.toContain("scene-limit-reached");
    const plan = buildStudioStoryAdaptationPlan(chapters.join("\n"));
    expect(plan.scenes).toHaveLength(64);
    expect(plan.warnings).toContain("scene-limit-reached");
  });
});
