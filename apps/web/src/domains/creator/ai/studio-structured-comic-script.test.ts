import { describe, expect, it } from "vitest";
import { parseStudioStructuredComicScript, STRUCTURED_COMIC_PANEL_LIMIT, STRUCTURED_COMIC_TEMPLATES } from "./studio-structured-comic-script";

describe("번호가 있는 만화 원고 보존", () => {
  it("산문은 재구성 경로로 남긴다", () => {
    expect(parseStudioStructuredComicScript("비가 오는 날, 주인공은 컷 번호를 고민한다.")).toEqual({ kind: "prose" });
  });
  it("페이지와 컷 순서, 원래 언어와 대사를 그대로 유지한다", () => {
    const parsed = parseStudioStructuredComicScript("등장인물: 안경을 쓴 민수\n## Page 2\nPanel 3: Wide shot, library\n민수: Hello,  世界!\n(쉿!)\n\nPage 3\n컷 1\n배경: 창가\n친구: 원문을 바꾸지 마.");
    expect(parsed.kind).toBe("script");
    if (parsed.kind !== "script") return;
    expect(parsed.pageCount).toBe(2);
    expect(parsed.plan.scenes.map(s => s.sourceScript)).toEqual([{ page: 2, panel: 3 }, { page: 3, panel: 1 }]);
    expect(parsed.plan.scenes[0]?.dialogue).toBe("민수: Hello,  世界!\n(쉿!)");
    expect(parsed.plan.scenes[0]?.imagePrompt).toBe("Wide shot, library");
    expect(parsed.plan.characterDescription).toContain("안경");
  });
  it.each(["コマ 1", "1コマ", "Khung 1", "1컷", "Panel 1", "[Panel 1]", "**컷 1**"])("%s 표기를 인식한다", heading => {
    expect(parseStudioStructuredComicScript(`${heading}\nA: 원문`).kind).toBe("script");
  });
  it("비어 있거나 중복된 컷을 조용히 버리지 않는다", () => {
    expect(parseStudioStructuredComicScript("Panel 1\nPanel 2\nA: 안녕").kind).toBe("invalid");
    expect(parseStudioStructuredComicScript("Panel 1\nA: 처음\nPanel 1\nA: 두 번째").kind).toBe("invalid");
  });
  it("상한을 넘으면 원고를 잘라내지 않고 오류를 반환한다", () => {
    const source = Array.from({ length: STRUCTURED_COMIC_PANEL_LIMIT + 1 }, (_, i) => `Panel ${i + 1}\nA: ${i}`).join("\n");
    expect(parseStudioStructuredComicScript(source).kind).toBe("invalid");
  });
  it("모든 템플릿이 실제 컷으로 열리고 대사를 보존한다", () => {
    for (const template of STRUCTURED_COMIC_TEMPLATES) {
      const parsed = parseStudioStructuredComicScript(template.text);
      expect(parsed.kind).toBe("script");
      if (parsed.kind === "script") expect(parsed.plan.scenes.length).toBeGreaterThan(1);
    }
  });
});
