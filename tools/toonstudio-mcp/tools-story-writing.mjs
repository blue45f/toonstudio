import { sanitizeManuscript } from "./creative-assist.mjs";

async function loadWritingContracts() {
  try {
    const modules = await Promise.all([
      import("../../packages/contracts/src/studio-story-tool-catalog.mjs"),
      import("../../packages/contracts/src/studio-story-tool-input.mjs"),
      import("../../packages/contracts/src/studio-story-tool-prompts.mjs"),
      import("../../packages/contracts/src/studio-comic-art-styles.mjs"),
    ]);
    return Object.assign({}, ...modules);
  } catch (cause) {
    // 도구 디렉터리만 복사한 경우 기존 로컬 점검은 유지하되 공용 집필 계약을 대신 만들지 않는다.
    const sourceRoot = new URL("../../packages/contracts/src/", import.meta.url).href;
    if (cause?.code === "ERR_MODULE_NOT_FOUND" && typeof cause.url === "string" && cause.url.startsWith(sourceRoot)) return null;
    throw cause;
  }
}

const contracts = await loadWritingContracts();
const readOnly = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const preparedExecution = Object.freeze({ status: "prepared", kind: "none", aiExecuted: false });
const fields = {
  presetId: { type: "string", minLength: 1, maxLength: 100, description: "studio.story.list_presets로 확인한 도구 ID" },
  language: { type: "string", ...(contracts ? { enum: contracts.STORY_TOOL_LANGUAGES.map((language) => language.id) } : {}) },
  values: { type: "object", maxProperties: 16, additionalProperties: { type: "string", maxLength: 12_000 }, description: "선택한 도구의 fields에 정의된 항목" },
};
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function accepts(args, keys) {
  return record(args) && Object.keys(args).every((key) => keys.includes(key));
}
function failed(code, issues) {
  return { ok: false, execution: { status: "failed", kind: "none", aiExecuted: false },
    error: { code, ...(issues ? { issues: issues.map((issue) => ({ code: issue.code })) } : {}) } };
}
function prepare(args) {
  if (!contracts) return failed("writing_contract_unavailable");
  const { normalizeStoryToolInput, buildStoryToolPrompt, StoryToolPromptLimitError } = contracts;
  const normalized = normalizeStoryToolInput(args.presetId, { values: args.values, language: args.language });
  if (!normalized.ok) return failed("invalid_writing_input", normalized.issues);
  const sanitized = Object.fromEntries(Object.entries(normalized.value.values).map(([key, value]) => [key, sanitizeManuscript(value)]));
  if (Object.values(sanitized).some((value) => value === null)) return failed("redaction_contract_unavailable");
  const checked = normalizeStoryToolInput(normalized.value.presetId, { values: sanitized, language: normalized.value.language });
  if (!checked.ok) return failed("invalid_redacted_input", checked.issues);
  try {
    return { ok: true, prompt: buildStoryToolPrompt(checked.value),
      inputRedacted: Object.keys(sanitized).some((key) => sanitized[key] !== normalized.value.values[key]) };
  } catch (cause) {
    return cause instanceof StoryToolPromptLimitError
      ? { ...failed("prompt_limit"), error: { code: "prompt_limit", part: cause.part, actualLength: cause.actualLength, maxLength: cause.maxLength } }
      : failed("prompt_compilation_failed");
  }
}

/** 기본 패키지는 읽기·준비만 제공한다. 모델 실행은 명시적인 로컬 호스트가 있을 때만 등록한다. */
export function createStoryWritingMcpTools({ localTextHost = null, dryRun = false } = {}) {
  const tools = [
    {
      name: "studio.story.list_presets",
      description: "웹 집필 화면과 동일한 65개 도구·입력 항목·17개 출력 언어를 조회합니다. AI를 실행하지 않습니다.",
      annotations: readOnly,
      inputSchema: { type: "object", additionalProperties: false, properties: {
        category: { type: "string", ...(contracts ? { enum: contracts.STORY_TOOL_CATEGORIES.map((category) => category.id) } : {}) },
        query: { type: "string", maxLength: 100 },
      } },
      handler: (args = {}) => {
        if (!accepts(args, ["category", "query"]) || (args.query !== undefined && (typeof args.query !== "string" || args.query.length > 100))) return failed("invalid_arguments");
        if (!contracts) return failed("writing_contract_unavailable");
        const { STORY_TOOL_CATEGORIES, STORY_TOOL_PRESETS, STORY_TOOL_LANGUAGES } = contracts;
        if (args.category !== undefined && !STORY_TOOL_CATEGORIES.some((category) => category.id === args.category)) return failed("unknown_category");
        const query = (args.query ?? "").normalize("NFKC").trim().toLowerCase();
        const presets = STORY_TOOL_PRESETS.filter((preset) => (!args.category || preset.categoryId === args.category)
          && (!query || [preset.id, preset.nameKo, preset.nameEn, preset.descriptionKo, preset.descriptionEn].some((text) => text.toLowerCase().includes(query))))
          .map(({ id, categoryId, nameKo, nameEn, descriptionKo, descriptionEn, fields: inputFields }) => ({ id, categoryId, nameKo, nameEn, descriptionKo, descriptionEn, fields: inputFields }));
        return { ok: true, execution: preparedExecution, totalPresets: STORY_TOOL_PRESETS.length,
          totalMatching: presets.length, categories: STORY_TOOL_CATEGORIES, languages: STORY_TOOL_LANGUAGES, presets };
      },
    },
    {
      name: "studio.story.prepare_prompt",
      description: "집필 도구 입력을 공용 계약으로 검사하고 비밀값을 가린 프롬프트를 준비합니다. 모델 호출이나 저장은 수행하지 않습니다.",
      annotations: readOnly,
      inputSchema: { type: "object", additionalProperties: false, properties: fields, required: ["presetId", "language", "values"] },
      handler: (args = {}) => {
        if (!accepts(args, ["presetId", "language", "values"])) return failed("invalid_arguments");
        const result = prepare(args);
        return result.ok ? { ...result, execution: preparedExecution, persistence: { status: "not_requested" } } : result;
      },
    },
    {
      name: "studio.comic.list_styles",
      description: "만화 제작의 자체 작화 지침 23종과 원문 유지·17개 대사 언어를 조회합니다. 이미지 생성이나 특정 생성 품질을 보장하는 도구는 아닙니다.",
      annotations: readOnly,
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      handler: (args = {}) => {
        if (!accepts(args, [])) return failed("invalid_arguments");
        if (!contracts) return failed("writing_contract_unavailable");
        return { ok: true, execution: preparedExecution, totalStyles: contracts.STUDIO_COMIC_ART_STYLES.length, styles: contracts.STUDIO_COMIC_ART_STYLES,
          dialogueLanguages: [{ id: "auto", nameKo: "원문 언어 유지", nameEn: "Keep the source language", nativeName: "원문 유지" }, ...contracts.STORY_TOOL_LANGUAGES] };
      },
    },
  ];
  if (localTextHost) tools.push({
    name: "studio.story.generate_text",
    description: "공용 집필 프리셋을 명시적으로 연결한 로컬 모델에서 실행합니다. 같은 operationId는 중복 추론을 막고 기기 저장만 복구합니다. 계정 동기화는 수행하지 않습니다.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: "object", additionalProperties: false, properties: {
      ...fields,
      operationId: { type: "string", minLength: 8, maxLength: 128 },
      dryRun: { type: "boolean" },
    }, required: ["operationId", "presetId", "language", "values"] },
    handler: async (args = {}) => {
      if (!accepts(args, ["operationId", "presetId", "language", "values", "dryRun"])
        || (args.dryRun !== undefined && typeof args.dryRun !== "boolean")) return failed("invalid_arguments");
      const prepared = prepare(args);
      if (!prepared.ok) return prepared;
      const { system, user, presetId, language } = prepared.prompt;
      const result = await localTextHost.generate({ operationId: args.operationId, system, user, dryRun: dryRun || args.dryRun === true });
      return { ...result, presetId, language, inputRedacted: prepared.inputRedacted };
    },
  });
  return tools;
}
