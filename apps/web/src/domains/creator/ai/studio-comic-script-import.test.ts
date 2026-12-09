import { describe, expect, it } from "vitest";
import { parseStudioComicScript } from "./studio-comic-script-import";

describe("원문을 보존하는 만화 대본 가져오기", () => {
  it("자유로운 아이디어는 구조화 원고로 오인하지 않는다", () => {
    expect(parseStudioComicScript("새벽 기차에서 오래된 편지를 발견한 주인공의 이야기")).toEqual({ kind: "plain" });
  });
  it.each([
    ["Page 2", "Panel 3", "Scene", "Dialogue"],
    ["페이지 2", "컷 3", "장면", "대사"],
    ["ページ 2", "コマ 3", "画面", "セリフ"],
    ["Trang 2", "Khung 3", "Cảnh", "Lời thoại"],
  ])("%s / %s의 원문 대사와 페이지 번호를 보존한다", (page, panel, scene, dialogue) => {
    const original = "하린:  약속은… 아직 끝나지 않았어!\n  민수: Ａ역에서 기다릴게.";
    const source = `${page}\n${panel}\n${scene}: 비 오는 역 앞\n${dialogue}:\n${original}`;
    const result = parseStudioComicScript(source);
    expect(result.kind).toBe("structured");
    if (result.kind !== "structured") throw Error("구조화 원고가 아닙니다.");
    expect(result.panels).toEqual([{ sourcePage: 2, sourcePanel: 3,
      sourceText: source.split("\n").slice(1).join("\n"), imagePrompt: "비 오는 역 앞", dialogue: original }]);
  });
  it("페이지마다 컷 번호가 다시 시작해도 모든 컷을 유지한다", () => {
    const result = parseStudioComicScript("Page 1\nPanel 1: 역 앞\n하린: 안녕\nPage 2\nPanel 1: 기차 안\n민수: 반가워");
    expect(result.kind === "structured" && result.panels.map((panel) => [panel.sourcePage, panel.sourcePanel])).toEqual([[1, 1], [2, 1]]);
  });
  it("전체 코드 블록과 전각 숫자 헤더를 읽고 대사 전각 문자는 그대로 둔다", () => {
    const result = parseStudioComicScript("```script\n## Page １\n[Panel ２]: Ａ역\nDialogue: 하린: Ａ역이다.\n```\n");
    expect(result.kind).toBe("structured");
    if (result.kind === "structured") {
      expect(result.panels[0]?.dialogue).toBe("하린: Ａ역이다.");
      expect(result.panels[0]?.imagePrompt).toBe("Ａ역");
      expect(result.panels[0]?.sourceText).not.toContain("```");
    }
  });
  it.each(["Background", "배경", "背景", "Bối cảnh"])("%s 설명은 대사 뒤에 있어도 그림 문맥으로 읽는다", (label) => {
    const source = `Page 1\nPanel 1\nDialogue:\n하린:  아직 기다릴게.\n${label}: 비 오는 역 앞\n물웅덩이에 비친 불빛\nDialogue:\n민수:  곧 도착해.`;
    const result = parseStudioComicScript(source);
    expect(result.kind).toBe("structured");
    if (result.kind !== "structured") throw Error("구조화 원고가 아닙니다.");
    expect(result.panels[0]).toMatchObject({
      sourceText: source.split("\n").slice(1).join("\n"),
      imagePrompt: "비 오는 역 앞\n물웅덩이에 비친 불빛",
      dialogue: "하린:  아직 기다릴게.\n민수:  곧 도착해.",
    });
  });
  it.each([
    ["Location", "Time"], ["장소", "시간"], ["場所", "時間"], ["Địa điểm", "Thời gian"],
  ])("그림 문맥의 %s / %s 메타데이터는 화자 대사로 바꾸지 않는다", (location, time) => {
    const metadata = `${location}: 기차역\n${time}: 새벽`;
    const result = parseStudioComicScript(`Panel 1\n${metadata}\nDialogue:\n하린: 이제 떠나자.`);
    expect(result.kind === "structured" && result.panels[0]).toMatchObject({
      imagePrompt: metadata, dialogue: "하린: 이제 떠나자.",
    });
  });
  it("명시적인 대사 안에서 Location과 Time이라는 화자 이름은 그대로 보존한다", () => {
    const dialogue = "Location: 내 이름을 기억해.\nTime:  다음 역에서 만나.";
    const result = parseStudioComicScript(`Panel 1\nScene: 기차 안\nDialogue:\n${dialogue}`);
    expect(result.kind === "structured" && result.panels[0]).toMatchObject({
      imagePrompt: "기차 안", dialogue,
    });
  });
  it.each([
    ["Page 0\nPanel 1: 역", "invalid_number"],
    ["Page 1\nPanel -1: 역", "invalid_number"],
    ["Page 2\nPanel 1: 역\nPage 1\nPanel 1: 집", "page_order"],
    ["Panel 1: 역\nPanel 1: 집", "duplicate_panel"],
    ["Page 1\nPanel 1", "empty_panel"],
    ["Page 1", "missing_panels"],
    ["중요한 원문\nPage 1\nPanel 1: 역", "unassigned_content"],
  ])("잘못된 구조를 AI 재작성이나 부분 가져오기로 숨기지 않는다: %s", (source, code) => {
    const result = parseStudioComicScript(source);
    expect(result.kind).toBe("invalid");
    if (result.kind === "invalid") expect(result.issues.some((issue) => issue.code === code)).toBe(true);
  });
  it("24컷까지 허용하고 25컷은 앞부분을 자르지 않고 거절한다", () => {
    const panels = Array.from({ length: 25 }, (_, index) => `Panel ${index + 1}: 장면 ${index + 1}`);
    const allowed = parseStudioComicScript(panels.slice(0, 24).join("\n"));
    expect(allowed.kind === "structured" && allowed.panels.length).toBe(24);
    const rejected = parseStudioComicScript(panels.join("\n"));
    expect(rejected.kind === "invalid" && rejected.issues.some((issue) => issue.code === "too_many_panels")).toBe(true);
  });
  it("큰 원고를 몰래 줄이지 않는다", () => {
    const result = parseStudioComicScript(`Panel 1: ${"가".repeat(12_000)}`);
    expect(result.kind === "invalid" && result.issues[0]?.code).toBe("source_too_long");
  });
});
