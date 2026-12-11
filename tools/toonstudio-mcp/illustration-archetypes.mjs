import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { TextDecoder } from "node:util";

const catalogUrl = new URL("../../apps/web/public/assets/ai-starter-pack/distilled/character-archetypes-50.json", import.meta.url);
const expectedCount = 50;
const maxCatalogBytes = 256 * 1024;

function failure(code, message) {
  return { ok: false, execution: { status: "failed", kind: "none", aiExecuted: false }, error: { code, message } };
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

// 독립 실행본도 캐릭터 집필 가이드의 길이와 유니코드 경계를 지킨다.
function text(value, limit) {
  return typeof value === "string" && value.trim().length > 0 && [...value].length <= limit
    && !value.includes("\0") && !/\p{Cs}/u.test(value);
}

function lines(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= 8 && value.every((line) => text(line, 1_000));
}

function selectArchetypes(catalog) {
  if (!record(catalog) || catalog.totalArchetypes !== expectedCount
    || !Array.isArray(catalog.archetypes) || catalog.archetypes.length !== expectedCount) return null;
  const seen = new Set();
  const selected = [];
  for (const item of catalog.archetypes) {
    if (!record(item)) return null;
    const { id, labelKo, speechEndings, sampleLines, forbiddenLines, visualCueKo } = item;
    if (typeof id !== "string" || !/^[a-z][a-z0-9_]{0,159}$/u.test(id) || seen.has(id)
      || !text(labelKo, 120) || !text(visualCueKo, 1_000)
      || !lines(speechEndings) || !lines(sampleLines) || !lines(forbiddenLines)) return null;
    seen.add(id);
    selected.push({ id, labelKo, speechEndings, sampleLines, forbiddenLines, visualCueKo });
  }
  return selected;
}

function readCatalog() {
  // 호출자가 지정한 경로나 URL은 받지 않으며 JSON 원본의 생성 정보는 응답에 포함하지 않는다.
  const fd = openSync(catalogUrl, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > maxCatalogBytes) return null;
    const bytes = readFileSync(fd);
    if (bytes.length !== info.size) return null;
    return selectArchetypes(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } finally {
    closeSync(fd);
  }
}

/** 도구 등록과 목록 조회는 파일을 열지 않는다. 유형 조회에만 웹의 공개 정본이 필요하다. */
export function createIllustrationArchetypeTool() {
  return {
    name: "studio.comic.list_archetypes",
    description: "제작 자료실의 캐릭터 유형 50종과 말투·예시 대사·피할 대사·행동 연출을 조회합니다. 생성이나 저장은 하지 않습니다.",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler(args = {}) {
      if (!record(args) || Reflect.ownKeys(args).length !== 0) {
        return failure("invalid_arguments", "캐릭터 유형 조회에는 빈 객체만 전달해 주세요.");
      }
      let archetypes;
      try {
        archetypes = readCatalog();
      } catch (cause) {
        if (cause?.code !== "ERR_ENCODING_INVALID_ENCODED_DATA" && !(cause instanceof SyntaxError)) {
          return failure("archetype_catalog_unavailable", "캐릭터 유형 자료를 읽을 수 없습니다. 웹의 공개 자료가 포함된 ToonStudio 저장소에서 실행해 주세요.");
        }
      }
      if (!archetypes) return failure("archetype_catalog_invalid", "캐릭터 유형 50종의 파일 형식과 내용을 확인해 주세요.");
      return { ok: true, execution: { status: "prepared", kind: "none", aiExecuted: false },
        totalArchetypes: archetypes.length, archetypes };
    },
  };
}
