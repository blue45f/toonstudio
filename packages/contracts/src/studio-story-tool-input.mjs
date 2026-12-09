import { getStoryToolDefinition } from "./studio-story-tool-catalog.mjs";

/** 화면 언어와 별개로 모델의 출력에만 적용한다. 중국어 두 문자 체계를 구분한다. */
export const STORY_TOOL_LANGUAGES = Object.freeze([
  ["en", "영어", "English", "English"],
  ["vi", "베트남어", "Vietnamese", "Tiếng Việt"],
  ["ko", "한국어", "Korean", "한국어"],
  ["zh", "중국어 간체", "Simplified Chinese", "简体中文"],
  ["ja", "일본어", "Japanese", "日本語"],
  ["pt", "포르투갈어", "Portuguese", "Português"],
  ["es", "스페인어", "Spanish", "Español"],
  ["fr", "프랑스어", "French", "Français"],
  ["de", "독일어", "German", "Deutsch"],
  ["ru", "러시아어", "Russian", "Русский"],
  ["id", "인도네시아어", "Indonesian", "Bahasa Indonesia"],
  ["it", "이탈리아어", "Italian", "Italiano"],
  ["tr", "튀르키예어", "Turkish", "Türkçe"],
  ["pl", "폴란드어", "Polish", "Polski"],
  ["nl", "네덜란드어", "Dutch", "Nederlands"],
  ["th", "태국어", "Thai", "ไทย"],
  ["zh-Hant", "중국어 번체", "Traditional Chinese", "繁體中文"],
].map(([id, nameKo, nameEn, nativeName]) => Object.freeze({ id, nameKo, nameEn, nativeName })));

const own = (record, key) => Object.hasOwn(record, key);
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const issue = (code, fieldId, messageKo, messageEn) => Object.freeze({ code, fieldId, messageKo, messageEn });

/** 알 수 없는 필드나 긴 원문을 버리지 않는다. 오류를 돌려 사용자가 직접 수정하게 한다. */
export function normalizeStoryToolInput(presetId, input) {
  const definition = getStoryToolDefinition(presetId);
  if (!definition) return { ok: false, issues: [issue("unknown_preset", null, "집필 도구를 다시 선택해 주세요.", "Choose a known writing tool.")] };
  if (!record(input)) return { ok: false, issues: [issue("invalid_input", null, "입력 형식을 확인해 주세요.", "The input must be an object.")] };
  const issues = [];
  for (const key of Object.keys(input)) {
    if (key !== "values" && key !== "language") issues.push(issue("unknown_field", key, `지원하지 않는 입력이에요: ${key}`, `Unknown input: ${key}`));
  }
  const language = STORY_TOOL_LANGUAGES.find((candidate) => candidate.id === input.language);
  if (!language) issues.push(issue("unknown_language", "language", "지원하는 출력 언어를 선택해 주세요.", "Choose a supported output language."));
  if (!record(input.values)) return { ok: false, issues: [...issues, issue("invalid_input", "values", "입력 항목을 확인해 주세요.", "Field values must be an object.")] };
  const known = new Set(definition.fields.map((candidate) => candidate.id));
  for (const key of Object.keys(input.values)) {
    if (!known.has(key)) issues.push(issue("unknown_field", key, `이 도구에 없는 항목이에요: ${key}`, `This tool has no field named ${key}.`));
  }
  const values = {};
  for (const field of definition.fields) {
    const raw = own(input.values, field.id) ? input.values[field.id] : field.defaultValue ?? "";
    if (typeof raw !== "string") {
      issues.push(issue("invalid_value", field.id, `${field.labelKo} 항목은 글자로 입력해 주세요.`, `${field.labelEn} must be text.`));
      continue;
    }
    // 공백만 있는 긴 입력도 상한을 우회하지 않도록 원문 길이를 먼저 확인한다.
    if (raw.length > field.maxLength) {
      issues.push(issue("too_long", field.id, `${field.labelKo}: ${field.maxLength.toLocaleString("en-US")}자 이내로 직접 줄여 주세요.`, `${field.labelEn} exceeds ${field.maxLength} characters; shorten it explicitly.`));
      continue;
    }
    const value = raw.trim();
    if (field.required && !value) issues.push(issue("required", field.id, `${field.labelKo} 항목을 입력해 주세요.`, `${field.labelEn} is required.`));
    else if (field.kind === "select" && value && !field.options?.some((option) => option.value === value)) {
      issues.push(issue("invalid_value", field.id, `${field.labelKo} 항목의 선택값을 확인해 주세요.`, `Choose a valid ${field.labelEn} option.`));
    } else values[field.id] = value;
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: Object.freeze({ presetId: definition.id, language: language.id, values: Object.freeze(values) }) };
}
