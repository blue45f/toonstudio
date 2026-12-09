import ts from "typescript";

import { allow, type BrowserKvFinding } from "./studio-browser-kv-findings";

const ENDPOINT_FILE = "apps/web/src/domains/creator/motion-webtoon/scenario-runtime-endpoint-client.ts";
const YIELD_FILE = "apps/web/src/domains/creator/motion-webtoon/scenario-runtime-yield-telemetry.ts";

// ADR-0014 class 1의 설정·최근 실행 표시와 class 3의 삭제만 추가한다.
// 시나리오 원고, 문체 파일, 레이어 원고와 생성 provenance는 이 허용의 대상이 아니다.
export const SCENARIO_RUNTIME_BROWSER_KV_ALLOWANCES = Object.freeze([
  allow(
    ENDPOINT_FILE,
    "local-storage-write",
    "storageKey(actorId)",
    1,
    "ADR-0014 class 1: 로그인 계정별 추론 연결 폼의 URL·모델·템플릿·입력 파일명 선택만 다시 표시하는 UI preference다. 원고·생성 결과·인증 토큰·권한은 저장하지 않는다.",
    "ScenarioRuntimeBindingBar의 onChangeConfig가 cleanConfig로 재구성한 값 한 개만 저장한다. scenario-runtime-endpoint-client.test.ts는 계정 분리와 자격증명·쿼리 제거를 검증한다. 권위 경계 mutation 검사는 sanitizer 우회·payload 확장·크기 제한 제거·소유자 변경을 거절한다. TTL은 없고 다음 설정 변경 때 교체한다.",
  ),
  allow(
    YIELD_FILE,
    "local-storage-write",
    "storageKeyFor(input.actorId,input.projectId)",
    1,
    "ADR-0014 class 1: 계정·작품별 최근 추론의 수율·지연·채택·실패를 보여 주는 recent state다. 마지막 240개 측정만 보관하며 원고 본문·픽셀·프롬프트·토큰·문서 revision의 저장 권위가 아니다.",
    "scenario-runtime-yield-telemetry.test.tsx는 서로 다른 계정의 집계와 원고 대사 없는 CSV, 실제 UI의 초기화를 검증한다. 권위 경계 mutation 검사는 측정 payload 필드·240개 상한·계정 및 작품 범위·정확한 쓰기를 고정한다. 시간 TTL은 없고 오래된 항목은 새 기록으로 밀려나거나 사용자의 계측 초기화로 제거된다.",
  ),
  allow(
    YIELD_FILE,
    "local-storage-cleanup",
    "storageKeyFor(actorId,projectId)",
    1,
    "ADR-0014 class 3: 사용자가 계측 초기화를 선택하면 해당 계정·작품의 최근 측정 key만 제거하는 cleanup이다. 쓰기나 새 browser-KV 권위를 허용하지 않는다.",
    "ScenarioRuntimeYieldTelemetryPanel의 계측 초기화 버튼이 이 removeItem을 호출하고 scenario-runtime-yield-telemetry.test.tsx가 초기화 뒤 0% (0/0)를 확인한다. 권위 경계 mutation 검사는 같은 key의 setItem 대체와 추가 호출을 거절한다.",
  ),
]);

type ExactRuntimeFinding = Pick<BrowserKvFinding, "kind" | "key" | "call">;
interface RuntimeBrowserKvContract {
  readonly file: string;
  readonly findings: readonly ExactRuntimeFinding[];
  readonly payloadFunction: string;
  readonly payloadVariable?: string;
  readonly payloadKeys: readonly string[];
  readonly required: readonly string[];
  readonly mutations: ReadonlyArray<readonly [string, string]>;
}

export const scenarioRuntimeBrowserKvContracts = [
  {
    file: ENDPOINT_FILE,
    findings: [{
      kind: "local-storage-write",
      key: "storageKey(actorId)",
      call: "localStorage.setItem(storageKey(actorId),JSON.stringify(cleanConfig(config)))",
    }],
    payloadFunction: "cleanConfig",
    payloadKeys: [
      "comfyUiUrl", "comfyCheckpoint", "comfyTemplateId", "comfyControlNetModel",
      "comfyGuideImageName", "comfyFaceRefImageName", "comfyWanUnetModel",
      "llmBaseUrl", "llmModel", "t2vBaseUrl",
    ],
    required: [
      "ts_scenario_runtime_urls:",
      "encodeURIComponent(actorId)",
      'if(!actorId||typeoflocalStorage==="undefined")returnfalse;',
      "raw&&raw.length<=10_000",
      'sanitizeEndpointUrl(data[field])??""',
      "JSON.stringify(cleanConfig(config))",
    ],
    mutations: [
      ["JSON.stringify(cleanConfig(config))", "JSON.stringify(config)"],
      ["return {\n    comfyUiUrl:", "return {\n    manuscript: record(value).graph,\n    comfyUiUrl:"],
      ["raw && raw.length <= 10_000", "raw"],
      ["encodeURIComponent(actorId)", '"shared"'],
    ],
  },
  {
    file: YIELD_FILE,
    findings: [
      {
        kind: "local-storage-write",
        key: "storageKeyFor(input.actorId,input.projectId)",
        call: "window.localStorage.setItem(storageKeyFor(input.actorId,input.projectId),JSON.stringify(next),)",
      },
      {
        kind: "local-storage-cleanup",
        key: "storageKeyFor(actorId,projectId)",
        call: "window.localStorage.removeItem(storageKeyFor(actorId,projectId))",
      },
    ],
    payloadFunction: "recordScenarioRuntimeYieldEvent",
    payloadVariable: "entry",
    payloadKeys: [
      "id", "recordedAtIso", "kind", "sceneNumber", "targetId", "durationMs",
      "adopted", "failed", "templateId", "balloonSafeZoneLayout", "roundtripTargetStage",
    ],
    required: [
      "exportconstMAX_SCENARIO_YIELD_EVENTS=240;",
      'constactorScope=sanitizeScopeToken(actorId,"guest");',
      'constprojScope=sanitizeScopeToken(projectId,"default");',
      'constsafeTargetId=sanitizeScopeToken(input.targetId,"node");',
      "returnparsed.filter(isValidEvent).slice(-MAX_SCENARIO_YIELD_EVENTS);",
      "constprev=loadScenarioRuntimeYieldEvents(input.actorId,input.projectId);",
      "constnext=[...prev,entry].slice(-MAX_SCENARIO_YIELD_EVENTS);",
    ],
    mutations: [
      ["const next = [...prev, entry].slice(-MAX_SCENARIO_YIELD_EVENTS);", "const next = [...prev, entry];"],
      ["MAX_SCENARIO_YIELD_EVENTS = 240", "MAX_SCENARIO_YIELD_EVENTS = 24_000"],
      ["    kind: input.kind,", "    manuscript: input.graph,\n    kind: input.kind,"],
      ['sanitizeScopeToken(actorId, "guest")', 'sanitizeScopeToken(null, "guest")'],
      ["window.localStorage.removeItem(storageKeyFor(actorId, projectId));", 'window.localStorage.setItem(storageKeyFor(actorId, projectId), "");'],
    ],
  },
] as const satisfies readonly RuntimeBrowserKvContract[];

function unwrapPayload(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  return current;
}

function payloadKeys(expression: ts.Expression): string[] {
  const object = unwrapPayload(expression);
  if (!ts.isObjectLiteralExpression(object)) throw new Error("검토한 payload는 명시적인 객체여야 한다.");
  return object.properties.flatMap((property) => {
    if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
      const name = property.name;
      if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return [name.text];
      throw new Error("계산된 payload key는 새 검토가 필요하다.");
    }
    if (ts.isSpreadAssignment(property)) {
      const conditional = unwrapPayload(property.expression);
      if (ts.isConditionalExpression(conditional)) {
        const absent = unwrapPayload(conditional.whenFalse);
        if (ts.isObjectLiteralExpression(absent) && absent.properties.length === 0) {
          return payloadKeys(conditional.whenTrue);
        }
      }
    }
    throw new Error("임의 객체 전개나 메서드는 검토한 측정 payload가 아니다.");
  });
}

/** 실제 저장 payload의 닫힌 필드 집합을 읽는다. scanner의 탐색·검출 규칙은 바꾸지 않는다. */
export function scenarioRuntimePayloadKeys(
  source: string,
  contract: Pick<RuntimeBrowserKvContract, "payloadFunction" | "payloadVariable">,
): readonly string[] {
  const file = ts.createSourceFile("scenario-runtime-contract.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declaration = file.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === contract.payloadFunction);
  if (!declaration?.body) throw new Error("검토한 payload 생성 함수를 찾지 못했다.");
  let expression: ts.Expression | undefined;
  if (contract.payloadVariable) {
    const variableName = contract.payloadVariable;
    const variable = declaration.body.statements.filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations)
      .find((entry) => ts.isIdentifier(entry.name) && entry.name.text === variableName);
    expression = variable?.initializer;
  } else {
    expression = declaration.body.statements.find(ts.isReturnStatement)?.expression;
  }
  if (!expression) throw new Error("검토한 payload의 반환값이나 지역 변수를 찾지 못했다.");
  return payloadKeys(expression);
}
