import { createStoryWritingMcpTools } from "./tools-story-writing.mjs";

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const mutation = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const id = { type: "string", minLength: 1, maxLength: 160 };
const operationId = { type: "string", minLength: 16, maxLength: 128 };
const dryRun = { type: "boolean" };
const invalid = () => ({ ok: false, execution: { status: "failed", kind: "none", aiExecuted: false }, error: { code: "invalid_arguments" } });
function objectSchema(properties = {}, required = []) {
  return { type: "object", additionalProperties: false, properties: { ...properties, dryRun }, ...(required.length ? { required } : {}) };
}
function forceDryRun(args, enabled) {
  return enabled && args && typeof args === "object" && !Array.isArray(args)
    && (args.dryRun === undefined || typeof args.dryRun === "boolean") ? { ...args, dryRun: true } : args;
}

/** 계정 호스트를 명시한 경우만 추가한다. 기본 플러그인의 인증·외부 호출 권한은 유지한다. */
export function createAccountMcpTools(host, { dryRun: engineDryRun = false } = {}) {
  if (!host) return [];
  const prepare = createStoryWritingMcpTools().find(tool => tool.name === "studio.story.prepare_prompt");
  const read = (name, description, schema, method) => ({ name, description, annotations: readOnly, inputSchema: schema,
    handler: args => host[method](forceDryRun(args, engineDryRun)) });
  return [
    read("studio.account.status", "명시적으로 연결한 계정과 서버의 요청별 크레딧 상한 지원을 확인합니다. 토큰·연락처는 반환하지 않습니다.", objectSchema(), "status"),
    read("studio.account.list_projects", "현재 계정의 작품 이어가기 목록을 읽습니다. 기기에만 있는 캔버스 원고를 서버에 있는 것으로 표시하지 않습니다.", objectSchema(), "listProjects"),
    read("studio.account.list_sessions", "현재 계정의 코믹 디렉터 세션을 조회합니다.", objectSchema({ limit: { type: "integer", minimum: 1, maximum: 100 } }), "listSessions"),
    read("studio.account.get_session", "현재 계정이 소유한 콘티 세션과 서버 revision을 읽습니다.", objectSchema({ sessionId: id }, ["sessionId"]), "getSession"),
    read("studio.account.get_world", "현재 계정의 장소·규칙 정본과 revision을 읽습니다. 참조 사용 권리를 자동 승인하지 않습니다.", objectSchema(), "getWorld"),
    {
      name: "studio.account.save_world", annotations: mutation,
      description: "계정과 baseRevision이 일치할 때 World 문서를 저장합니다. 충돌·실패를 자동 덮어쓰거나 재전송하지 않습니다. 같은 operationId는 기기 영수증을 복구합니다.",
      inputSchema: objectSchema({ operationId, expectedOwnerId: id, baseRevision: { type: "integer", minimum: 0 },
        document: { type: "object", description: "공용 World 문서(version:1, places, rules). get_world의 문서에 명시적으로 수정할 항목을 반영하세요. 실제 공용 스키마로 권리·크기를 검사합니다." } },
      ["operationId", "expectedOwnerId", "baseRevision", "document"]),
      handler: args => host.saveWorld(forceDryRun(args, engineDryRun)),
    },
    {
      name: "studio.account.save_story", annotations: mutation,
      description: "원고·언어·화풍을 콘티 계정 세션에 저장합니다. expectedRevision 0은 새 sessionId 생성, 양수는 해당 버전의 원고 수정입니다. 기존 장면·자료 문맥은 유지하고 서버 승인은 무효화됩니다.",
      inputSchema: objectSchema({ operationId, sessionId: id, expectedRevision: { type: "integer", minimum: 0 }, title: { type: "string" },
        storyText: { type: "string", minLength: 1, maxLength: 12000 }, language: prepare.inputSchema.properties.language,
        artStyleId: { type: "string", description: "studio.comic.list_styles에서 선택한 ID" } },
      ["operationId", "sessionId", "expectedRevision", "title", "storyText", "language", "artStyleId"]),
      handler: args => host.saveStory(forceDryRun(args, engineDryRun)),
    },
    {
      name: "studio.account.generate_text", annotations: mutation,
      description: "공용 집필 프리셋을 현재 계정의 기존 서버 AI로 실행합니다. maxCredits는 필수이며 서버가 최종 예약 금액에 집행합니다. 결과와 청구 상태·기기 영수증을 분리하며 저장은 save_story로 명시합니다.",
      inputSchema: objectSchema({ ...prepare.inputSchema.properties, operationId, maxCredits: { type: "integer", minimum: 0, description: "이번 요청에 허용한 최대 사용자 크레딧. 0도 유효하며 단가 추정치가 아닙니다." } },
      ["operationId", "presetId", "language", "values", "maxCredits"]),
      async handler(args = {}) {
        if (!args || typeof args !== "object" || Array.isArray(args)
          || Object.keys(args).some(key => !["operationId", "presetId", "language", "values", "maxCredits", "dryRun"].includes(key))
          || (args.dryRun !== undefined && typeof args.dryRun !== "boolean")) return invalid();
        const compiled = prepare.handler({ presetId: args.presetId, language: args.language, values: args.values });
        if (!compiled.ok) return compiled;
        const result = await host.generate({ operationId: args.operationId, system: compiled.prompt.system, user: compiled.prompt.user,
          maxCredits: args.maxCredits, dryRun: engineDryRun || args.dryRun === true });
        return { ...result, presetId: args.presetId, language: args.language, inputRedacted: compiled.inputRedacted };
      },
    },
  ];
}
