import { describe, expect, it } from "vitest";

import { getStoryToolDefinition, STORY_TOOL_CATEGORIES, STORY_TOOL_PRESETS } from "./studio-story-tool-catalog.mjs";
import { normalizeStoryToolInput, STORY_TOOL_LANGUAGES } from "./studio-story-tool-input.mjs";
import { buildStoryToolPrompt, STORY_TOOL_PROMPT_LIMITS, StoryToolPromptLimitError } from "./studio-story-tool-prompts.mjs";

describe("공용 집필 계약", () => {
  it("9개 작업 분류에서 중복 없는 75개 목적별 도구와 17개 출력 언어를 제공한다", () => {
    expect(STORY_TOOL_CATEGORIES.map((category) => STORY_TOOL_PRESETS.filter((preset) => preset.categoryId === category.id).length))
      .toEqual([14, 7, 11, 8, 5, 1, 18, 7, 4]);
    expect(STORY_TOOL_PRESETS).toHaveLength(75);
    expect(new Set(STORY_TOOL_PRESETS.map((preset) => preset.id)).size).toBe(75);
    expect(new Set(STORY_TOOL_PRESETS.map((preset) => preset.instruction)).size).toBe(75);
    expect(STORY_TOOL_LANGUAGES).toHaveLength(17);
    expect(new Set(STORY_TOOL_LANGUAGES.map((language) => language.id)).size).toBe(17);
    expect(STORY_TOOL_LANGUAGES.map((language) => language.id)).toEqual(expect.arrayContaining(["ko", "zh", "zh-Hant"]));
  });

  it("필수 내용이 없는 아이디어 도구는 빈 출발점을 허용한다", () => {
    expect(normalizeStoryToolInput("story-idea", { values: {}, language: "ko" })).toEqual({
      ok: true, value: { presetId: "story-idea", language: "ko", values: { genre: "", seed: "" } },
    });
    expect(normalizeStoryToolInput("random-character-name", { values: {}, language: "en" }).ok).toBe(true);
  });

  it("필수 줄거리와 수신인을 보존하며 빈 요청을 실행 가능한 입력으로 만들지 않는다", () => {
    expect(normalizeStoryToolInput("comic-script", { values: {}, language: "ko" })).toMatchObject({
      ok: false, issues: [{ code: "required", fieldId: "premise" }],
    });
    expect(normalizeStoryToolInput("christmas-comic-card", { values: { memory: "같이 쿠키를 만들었다" }, language: "ko" }))
      .toMatchObject({ ok: false, issues: [{ code: "required", fieldId: "recipient" }] });
  });

  it("모르는 도구·언어·최상위 필드·도구별 필드를 명시적으로 거부한다", () => {
    expect(getStoryToolDefinition("unknown")).toBeNull();
    expect(normalizeStoryToolInput("unknown", { values: {}, language: "ko" })).toMatchObject({ ok: false, issues: [{ code: "unknown_preset" }] });
    expect(normalizeStoryToolInput("story-idea", { values: {}, language: "unknown" })).toMatchObject({ ok: false, issues: [{ code: "unknown_language" }] });
    expect(normalizeStoryToolInput("story-idea", { values: {}, language: "ko", privateKey: "unused" }))
      .toMatchObject({ ok: false, issues: [{ code: "unknown_field", fieldId: "privateKey" }] });
    expect(normalizeStoryToolInput("story-idea", { values: { script: "버려지면 안 되는 글" }, language: "ko" }))
      .toMatchObject({ ok: false, issues: [{ code: "unknown_field", fieldId: "script" }] });
    expect(normalizeStoryToolInput("story-idea", { values: JSON.parse('{"__proto__":"untrusted"}'), language: "ko" }))
      .toMatchObject({ ok: false, issues: [{ code: "unknown_field" }] });
  });

  it("긴 값과 잘못된 타입을 잘라내거나 문자열로 강제 변환하지 않는다", () => {
    for (const seed of ["가".repeat(1_501), " ".repeat(1_501)]) {
      expect(normalizeStoryToolInput("story-idea", { values: { seed }, language: "ko" })).toMatchObject({
        ok: false, issues: [{ code: "too_long", fieldId: "seed" }],
      });
    }
    expect(normalizeStoryToolInput("story-idea", { values: { seed: false }, language: "ko" })).toMatchObject({ ok: false, issues: [{ code: "invalid_value" }] });
    expect(normalizeStoryToolInput("story-idea", { values: [], language: "ko" })).toMatchObject({ ok: false, issues: [{ code: "invalid_input" }] });
  });

  it("선택값을 검증하고 기본 컷 수를 명시하며 제공된 원문 내용을 유지한다", () => {
    const good = normalizeStoryToolInput("comic-script", { values: { premise: "민수: 문을 열면 안 돼!\n영희: 왜?" }, language: "ko" });
    expect(good).toMatchObject({ ok: true, value: { values: { beatCount: "8", premise: "민수: 문을 열면 안 돼!\n영희: 왜?" } } });
    expect(normalizeStoryToolInput("comic-script", { values: { premise: "도서관의 마지막 밤", beatCount: "999" }, language: "ko" }))
      .toMatchObject({ ok: false, issues: [{ code: "too_long", fieldId: "beatCount" }] });
    expect(normalizeStoryToolInput("comic-script", { values: { premise: "도서관의 마지막 밤", beatCount: "7" }, language: "ko" }))
      .toMatchObject({ ok: false, issues: [{ code: "invalid_value", fieldId: "beatCount" }] });
  });

  it("모든 도구와 언어를 같은 검증·컴파일 경로로 처리하고 원문을 JSON 데이터로 유지한다", () => {
    for (const preset of STORY_TOOL_PRESETS) {
      const values = Object.fromEntries(preset.fields.map((field) => [field.id, field.defaultValue ?? (field.required ? "한글 원문\n<script>source</script>" : "")]));
      for (const language of STORY_TOOL_LANGUAGES) {
        const input = normalizeStoryToolInput(preset.id, { values, language: language.id });
        expect(input.ok).toBe(true);
        if (!input.ok) throw Error("Expected valid test data");
        const prompt = buildStoryToolPrompt(input.value);
        expect(prompt.presetId).toBe(preset.id);
        expect(prompt.system).toContain(preset.instruction);
        expect(prompt.system).toContain(language.nameEn);
        expect(JSON.parse(prompt.user).source).toEqual(values);
        expect(prompt).not.toHaveProperty("aiExecuted");
        expect(prompt.system.length + prompt.user.length).toBeLessThan(12_000);
      }
    }
  });

  it("만화 가져오기용 구조 헤더를 고정하되 애니메이션 컷과 정확한 4컷 제약은 구별한다", () => {
    expect(getStoryToolDefinition("comic-script")?.outputInstructions).toContain("Page 1");
    expect(getStoryToolDefinition("4-koma-script")?.instruction).toContain("exactly four panels");
    expect(getStoryToolDefinition("4-koma-script")?.fields.some((field) => field.id === "beatCount")).toBe(false);
    expect(getStoryToolDefinition("anime-script")?.outputInstructions).toContain("separate composition step");
    expect(getStoryToolDefinition("fantasy-location")?.outputInstructions).toContain("exactly five immutable");
    expect(getStoryToolDefinition("isekai-class")?.instruction).toContain("Exactly two signature abilities");
  });

  it("컴파일러에 직접 전달한 불완전 입력도 모델 호출 전에 거부한다", () => {
    expect(() => buildStoryToolPrompt({ presetId: "comic-script", language: "ko", values: {} })).toThrow("Premise is required");
    expect(() => buildStoryToolPrompt({ presetId: "story-idea", language: "ko", values: { extra: "unwanted" } })).toThrow("no field named extra");
  });

  it("75개 도구의 최대 일반 원문은 그대로 전달하며 최종 system/user 상한을 지킨다", () => {
    for (const preset of STORY_TOOL_PRESETS) {
      const values = Object.fromEntries(preset.fields.map((field) => [field.id, field.defaultValue ?? "가".repeat(field.maxLength)]));
      const input = normalizeStoryToolInput(preset.id, { values, language: "ko" });
      expect(input.ok).toBe(true);
      if (!input.ok) throw Error("Expected maximal ordinary text to be valid");
      const prompt = buildStoryToolPrompt(input.value);
      expect(prompt.system.length).toBeLessThanOrEqual(STORY_TOOL_PROMPT_LIMITS.system);
      expect(prompt.user.length).toBeLessThanOrEqual(STORY_TOOL_PROMPT_LIMITS.user);
      expect(JSON.parse(prompt.user).source).toEqual(values);
    }
  });

  it("기획안과 바이블의 원고 조건은 보존하고 등장인물 추출은 근거 없는 세부 정보를 구분한다", () => {
    const premise = "누군가 수아를 '새벽'이라고 불렀다.";
    for (const presetId of ["comic-concept", "comic-story-bible"]) {
      const values = { premise, genre: "추리", setting: "항구 마을" };
      const prompt = buildStoryToolPrompt({ presetId, values, language: "ko" });
      expect(JSON.parse(prompt.user).source).toEqual(values);
      expect(prompt.system).toContain(presetId === "comic-concept" ? "exactly three" : "continuity risks");
    }
    const cast = buildStoryToolPrompt({ presetId: "comic-cast-extraction", values: { premise }, language: "ko" });
    expect(cast.system).toContain("verbatim evidence");
    expect(cast.system).toContain("uncertainty");
    expect(cast.system).not.toContain(premise);
    expect(JSON.parse(cast.user).source).toEqual({ premise });
  });

  it("그림 지시문은 한 장 또는 네 구도만 지원하며 본문 없이 실행하지 않는다", () => {
    const scene = "계단에 앉아 우산을 접는다.";
    const input = (values: Record<string, string>) => normalizeStoryToolInput("comic-visual-prompt", { language: "ko", values });
    expect(input({ scene })).toMatchObject({ ok: true, value: { values: { variants: "1" } } });
    expect(input({ scene, variants: "4", style: "흑백" })).toMatchObject({ ok: true, value: { values: { variants: "4", style: "흑백" } } });
    expect(input({ scene, variants: "2" })).toMatchObject({ ok: false, issues: [{ fieldId: "variants", code: "invalid_value" }] });
    expect(input({ scene: "  " })).toMatchObject({ ok: false, issues: [{ fieldId: "scene", code: "required" }] });
  });

  it.each([
    ["gift-proposal", "line"],
    ["gift-first-meeting", "place"],
    ["gift-pet-adoption", "pet"],
    ["gift-birthday", "wish"],
    ["gift-bedtime", "sound"],
    ["gift-graduation", "next"],
  ])("%s의 필수 장면 단서를 검사하고 네 컷 대본 구조를 유지한다", (presetId, fieldId) => {
    const preset = getStoryToolDefinition(presetId);
    if (!preset) throw Error(presetId);
    const values = Object.fromEntries(preset.fields.filter(field => field.required).map(field => [field.id, "원문 " + field.id]));
    const prompt = buildStoryToolPrompt({ presetId, values, language: "ko" });
    expect(prompt.system).toContain("exactly four panels");
    expect(prompt.system).toContain("Page 1");
    expect(JSON.parse(prompt.user).source).toMatchObject(values);
    expect(normalizeStoryToolInput(presetId, { values: { ...values, [fieldId]: " " }, language: "ko" }))
      .toMatchObject({ ok: false, issues: [{ fieldId, code: "required" }] });
  });

  it("이스케이프 후 12,000자는 허용하고 12,001자는 원문 절삭 없이 거부한다", () => {
    const base = { presetId: "comic-script", language: "ko" as const, values: { premise: "x", genre: "", beatCount: "8" } };
    const overhead = buildStoryToolPrompt(base).user.length - 1;
    const available = STORY_TOOL_PROMPT_LIMITS.user - overhead;
    const exact = "\u0000".repeat(Math.floor(available / 6)) + "x".repeat(available % 6);
    expect(exact.length).toBeLessThanOrEqual(4_000);
    expect(buildStoryToolPrompt({ ...base, values: { ...base.values, premise: exact } }).user).toHaveLength(12_000);
    const tooLong = { ...base, values: { ...base.values, premise: `${exact}x` } };
    expect(() => buildStoryToolPrompt(tooLong)).toThrow(StoryToolPromptLimitError);
    try { buildStoryToolPrompt(tooLong); }
    catch (error) { expect(error).toMatchObject({ part: "user", actualLength: 12_001, maxLength: 12_000 }); }
    expect(tooLong.values.premise).toBe(`${exact}x`);
  });
});
