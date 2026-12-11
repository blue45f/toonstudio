import { createIllustrationArchetypeTool } from "./illustration-archetypes.mjs";
import { createStoryWritingMcpTools } from "./tools-story-writing.mjs";

const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const create = { ...read, readOnlyHint: false };
const text = maxLength => ({ type: "string", minLength: 1, maxLength });
const generation = {
  operationId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$", description: "승인한 작업마다 고유한 ID. 결과가 불명확하면 새 ID로 재시도하지 마세요." },
  artStyleId: { ...text(160), description: "studio.comic.list_styles에서 선택한 화풍 ID" },
  allowImageTransmission: {
    type: "boolean", const: true,
    description: "개인정보와 비밀을 제외하고 전송 권한이 있는 원고·제목 또는 캐릭터 이름·외모를 ToonStudio와 Cloudflare Workers AI에 보내는 데 사용자 동의가 있어야 합니다. 일반 모델 학습에는 쓰이지 않으며 저장 기능과 법적 예외가 있을 수 있습니다.",
  },
  maxCredits: { type: "integer", const: 0, description: "무료 이미지 한도만 사용합니다. 유료 모델로 자동 전환하지 않습니다." },
};

function schema(properties, required = Object.keys(properties)) {
  return { type: "object", additionalProperties: false, properties: { ...properties, dryRun: { type: "boolean" } }, required };
}

/** 계정과 삽화 옵션을 모두 켠 클라이언트에만 기기 저장 및 무료 이미지 실행을 제공한다. */
export function createIllustrationMcpTools(host, { illustrations = false, dryRun = false } = {}) {
  if (!host || illustrations !== true) return [];
  const language = createStoryWritingMcpTools().find(tool => tool.name === "studio.story.prepare_prompt").inputSchema.properties.language;
  const bind = (name, method, description, inputSchema, annotations = read) => {
    if (typeof host[method] !== "function") throw new Error("삽화 도구를 사용하려면 계정 호스트에서도 삽화를 활성화해 주세요.");
    return { name: "studio.account." + name, description, annotations, inputSchema, handler(args = {}) {
      if (!args || typeof args !== "object" || Array.isArray(args)
        || ![Object.prototype, null].includes(Object.getPrototypeOf(args))
        || Object.keys(args).some(key => !Object.hasOwn(inputSchema.properties, key))
        || (args.dryRun !== undefined && typeof args.dryRun !== "boolean")) {
        return { ok: false, execution: { status: "failed", kind: "none", aiExecuted: false }, error: { code: "invalid_arguments" } };
      }
      return host[method](dryRun ? { ...args, dryRun: true } : args);
    } };
  };
  return [
    createIllustrationArchetypeTool(),
    bind("get_usage", "getUsage", "사용자가 멤버십 새로고침을 요청한 경우에만 등급과 사용 가능한 크레딧과 예약된 크레딧을 조회합니다. 멤버십 화면과 같은 월 지급·만료 정산이 일어날 수 있습니다. 이미지 무료 한도와는 별개입니다.",
      schema({ refreshBenefits: { type: "boolean", const: true } }), { ...create, idempotentHint: false }),
    bind("list_characters", "listCharacters", "내 계정 캐릭터와 이 기기에 생성한 참조 초상화 목록을 확인합니다. 기본 유형은 studio.comic.list_archetypes에서 찾으세요.", schema({})),
    bind("create_character", "createCharacter", "전송 대상과 무료 이미지 한도 사용을 확인한 뒤 참조 초상화 한 장을 생성해 기기에 보관합니다. 계정 캐릭터 시트는 수정하지 않습니다.",
      schema({ ...generation, name: text(40), appearance: text(800) }), create),
    bind("create_comic", "createComic", "검토한 페이지별 원고를 1~5쪽의 그림으로 만듭니다. 전송할 원고와 무료 한도 사용량을 확인하고 승인받으세요. 페이지당 1번 요청해 성공한 완성본을 기기에 저장합니다.",
      schema({ ...generation, title: text(160), language, pages: { type: "array", minItems: 1, maxItems: 5, items: text(1200) } }), create),
    bind("get_comic", "getComic", "현재 계정으로 이 기기에 만든 만화의 페이지 파일과 무결성 정보를 조회합니다.",
      schema({ comicId: { type: "string", pattern: "^[a-f0-9]{64}$" } })),
    bind("list_my_comics", "listComics", "현재 계정으로 이 기기에 만든 최근 만화를 최대 10건 조회합니다. 편집 중 원고는 list_sessions로 따로 조회하세요.",
      schema({ limit: { type: "integer", minimum: 1, maximum: 10 } }, [])),
  ];
}
