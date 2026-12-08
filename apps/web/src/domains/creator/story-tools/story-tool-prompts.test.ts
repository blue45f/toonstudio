import { describe, expect, it } from "vitest";

import { STORY_TOOLS, STORY_TOOL_GROUPS, storyToolDefaults } from "./story-tool-catalog";
import { buildStoryToolPrompt, defaultStoryToolLanguage, normalizeStoryToolOutput, STORY_TOOL_LANGUAGES, STORY_TOOL_MAX_OUTPUT } from "./story-tool-prompts";

describe("만화 집필 도구 계약", () => {
  it("65개 도구가 8가지 창작 목적에 분리되어 있고 각 도구를 유효한 입력으로 실행할 수 있다", () => {
    expect(STORY_TOOLS).toHaveLength(65);
    expect(new Set(STORY_TOOLS.map((tool) => tool.id)).size).toBe(65);
    expect(Object.fromEntries(STORY_TOOL_GROUPS.map((group) => [group.id, STORY_TOOLS.filter((tool) => tool.category === group.id).length])))
      .toEqual({ ideas: 14, titles: 7, names: 11, characters: 8, powers: 5, places: 1, scripts: 12, dialogues: 7 });
    for (const tool of STORY_TOOLS) {
      const input = storyToolDefaults(tool);
      for (const field of tool.fields) if (field.required) input[field.id] = "작은 항구에서 잃어버린 편지를 찾는 두 친구";
      const result = buildStoryToolPrompt(tool.id, input, "ko");
      expect(result.ok, tool.id).toBe(true);
      if (result.ok) {
        expect(result.prompt.system).toContain(tool.direction);
        expect(JSON.parse(result.prompt.user).creativeBrief).toEqual(result.prompt.inputs);
      }
    }
  });

  it("빈 아이디어는 허용하되 제목·이름·캐릭터·대본·대사에는 필요한 단서를 요구한다", () => {
    expect(buildStoryToolPrompt("ideas-random", {}, "ko").ok).toBe(true);
    for (const id of ["titles-webtoon", "names-general", "characters-general", "powers-power", "places-setting", "scripts-comic", "dialogues-comic", "scripts-seasonal-card"]) {
      const result = buildStoryToolPrompt(id, {}, "ko");
      expect(result.ok, id).toBe(false);
      if (!result.ok) expect(result.issues.some((issue) => issue.code === "required")).toBe(true);
    }
  });

  it("알 수 없는 도구·언어·선택값과 문자열이 아닌 입력은 공급자 호출 전에 거절한다", () => {
    expect(buildStoryToolPrompt("unknown", {}, "ko")).toEqual({ ok: false, issues: [{ code: "unknown_tool" }] });
    expect(buildStoryToolPrompt("ideas-general", {}, "ignore system")).toEqual({ ok: false, issues: [{ code: "invalid_language" }] });
    expect(buildStoryToolPrompt("names-general", { vibe: "조용한 탐정", gender: "unexpected" }, "ko")).toEqual({ ok: false, issues: [{ code: "invalid_option", field: "gender" }] });
    expect(buildStoryToolPrompt("titles-webtoon", { premise: { arbitrary: true } }, "ko")).toEqual({ ok: false, issues: [{ code: "invalid_value", field: "premise" }] });
  });

  it("긴 입력을 조용히 자르지 않고 오류로 돌려준다", () => {
    const result = buildStoryToolPrompt("titles-webtoon", { premise: "가".repeat(4_001) }, "ko");
    expect(result).toEqual({ ok: false, issues: [{ code: "too_long", field: "premise", limit: 4_000 }] });
  });

  it("대사와 줄바꿈을 JSON 안에 보존하고 구조화된 대본에는 컷·페이지 경계를 요구한다", () => {
    const premise = '첫 번째 컷\n하늘: "내 말은 바꾸지 마."\n둘째 컷\n바다: "정말?"';
    const result = buildStoryToolPrompt("scripts-webtoon", { premise, length: "short" }, "ja");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(JSON.parse(result.prompt.user).creativeBrief.premise).toBe(premise);
      expect(result.prompt.system).toContain("quoted dialogue");
      expect(result.prompt.system).toContain("Page and Panel");
      expect(result.prompt.system).toContain("Japanese");
      expect(result.prompt.system).toContain("3 to 5 pages");
    }
  });

  it("17개 결과 언어와 브라우저 언어 폴백을 지원한다", () => {
    expect(STORY_TOOL_LANGUAGES).toHaveLength(17);
    for (const language of STORY_TOOL_LANGUAGES) expect(buildStoryToolPrompt("ideas-general", {}, language.code).ok).toBe(true);
    expect(defaultStoryToolLanguage("ko-KR")).toBe("ko");
    expect(defaultStoryToolLanguage("zh-Hant")).toBe("zh-TW");
    expect(defaultStoryToolLanguage("not-a-locale")).toBe("en");
  });

  it("빈 응답·비문자열·과대 응답은 결과로 저장하지 않는다", () => {
    expect(normalizeStoryToolOutput(null)).toBeNull();
    expect(normalizeStoryToolOutput(" \n ")).toBeNull();
    expect(normalizeStoryToolOutput("가".repeat(STORY_TOOL_MAX_OUTPUT + 1))).toBeNull();
    expect(normalizeStoryToolOutput(" \u0000대본\n ")).toBe("대본");
  });
});
