import { redactCreatorSensitiveText } from "./studio-pii-redactor.ts";

/** 비용 동의·학습 동의와 별개로 확인하는 요청 단위 데이터 전송 정책. */
export const AI_TRANSMISSION_POLICY_VERSION = "2027-01-10" as const;

export type AiTransmissionDataClass = "public" | "private" | "personal" | "sensitive" | "unknown";
export type AiTransmissionRegion = "global" | "europe" | "us";

export interface OpenRouterPrivacySettings {
  readonly policyVersion: string;
  /** 계정 소유자의 설정 확인 진술이다. 서비스가 계정 설정을 독립 검증했다는 뜻이 아니다. */
  readonly confirmed: boolean;
  readonly allowedProviders: readonly string[];
  readonly region: AiTransmissionRegion;
}

export interface AiTransmissionConsent {
  readonly privacy?: OpenRouterPrivacySettings;
  readonly dataClass?: AiTransmissionDataClass;
  readonly consentVersion?: string;
}

export const OPENROUTER_PRIVACY_REQUEST_HEADERS = { "X-OpenRouter-Cache": "false" } as const;

const REGION_BASE_URLS = {
  global: "https://openrouter.ai/api/v1",
  europe: "https://eu.openrouter.ai/api/v1",
  us: "https://us.openrouter.ai/api/v1",
} as const;
const PROVIDER_SLUG = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?$/u;
const MODEL_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?::free)?$/u;
const MAX_BODY_CHARACTERS = 524_288;
const MAX_TEXT_CHARACTERS = 262_144;
const ALLOWED_BODY_FIELDS = new Set([
  "model", "messages", "max_tokens", "max_completion_tokens", "temperature", "top_p", "top_k",
  "frequency_penalty", "presence_penalty", "repetition_penalty", "seed", "stop", "stream",
  "stream_options", "response_format", "reasoning", "provider", "plugins", "store", "usage", "n",
]);
// 탐지는 보조 방어다. 사용자가 분류하지 않은 내용을 개인정보 없음으로 추정하지 않는다.
// 라벨 탐색에는 무제한 반복 없는 패턴만 쓰고 공백·구분자는 단방향 스캐너로 읽어 다항 시간 역추적을 차단한다.
const CREDENTIAL_LABEL_PATTERN =
  /password|passwd|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|비밀번호|인증[_ ]?토큰|비밀[_ ]?키|카드|\b(?:cvv|cvc|pin)\b/giu;
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u;

function skipWhitespace(input: string, start: number): number {
  let cursor = start;
  while (cursor < input.length && /\s/u.test(input[cursor]!)) cursor += 1;
  return cursor;
}

function isCredentialValueCodePoint(codePoint: number): boolean {
  const ch = String.fromCodePoint(codePoint);
  return !/\s/u.test(ch)
    && ch !== '"' && ch !== "'" && ch !== "," && ch !== ";"
    && ch !== "{" && ch !== "}" && ch !== "[" && ch !== "]";
}

function hasCredentialAssignment(value: string): boolean {
  CREDENTIAL_LABEL_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CREDENTIAL_LABEL_PATTERN.exec(value)) !== null) {
    let cursor = skipWhitespace(value, CREDENTIAL_LABEL_PATTERN.lastIndex);
    if (match[0] === "카드") {
      if (value.startsWith("보안코드", cursor) || value.startsWith("비밀번호", cursor)) {
        cursor = skipWhitespace(value, cursor + 4);
      } else {
        continue;
      }
    }
    if (value[cursor] === '"' || value[cursor] === "'") {
      cursor = skipWhitespace(value, cursor + 1);
    }
    const separator = value[cursor];
    if (separator !== ":" && separator !== "=" && separator !== "：") continue;
    cursor = skipWhitespace(value, cursor + 1);
    if (value[cursor] === '"' || value[cursor] === "'") cursor += 1;
    let valueCodePoints = 0;
    while (cursor < value.length && valueCodePoints < 3) {
      const codePoint = value.codePointAt(cursor)!;
      if (!isCredentialValueCodePoint(codePoint)) break;
      cursor += codePoint > 0xffff ? 2 : 1;
      valueCodePoints += 1;
    }
    if (valueCodePoints >= 3) return true;
  }
  return false;
}

export class AiTransmissionPolicyError extends Error {
  readonly code = "OPENROUTER_TRANSMISSION_BLOCKED";

  constructor(message: string) {
    super(message);
    this.name = "AiTransmissionPolicyError";
  }
}

function blocked(message: string): never {
  throw new AiTransmissionPolicyError(message);
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/** 명시된 기본 환경변수가 거짓·공백이면 별칭의 참 값으로 승격하지 않는다. */
export function resolveOpenRouterPrivacySettings(
  env: Readonly<Partial<Record<string, string | undefined>>>,
): OpenRouterPrivacySettings {
  const read = (name: string): string => (env[name] ?? env[`ONPOD_API_ENV_${name}`] ?? "").trim();
  const rawRegion = read("STUDIO_AI_OPENROUTER_REGION");
  const validRegion = !rawRegion || rawRegion === "global" || rawRegion === "europe" || rawRegion === "us";
  return {
    policyVersion: read("STUDIO_AI_OPENROUTER_POLICY_VERSION"),
    confirmed: validRegion && read("STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED").toLowerCase() === "true",
    allowedProviders: read("STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS").split(",").map((provider) => provider.trim()),
    region: rawRegion === "europe" || rawRegion === "us" ? rawRegion : "global",
  };
}

/** 잘못되거나 오래된 저장값도 안전하게 미확인으로 판정한다. */
export function openRouterPrivacyIssue(settings: OpenRouterPrivacySettings | undefined | null): string | null {
  if (!settings || settings.confirmed !== true) {
    return "OpenRouter 계정의 무보관·학습 금지·로그 및 도구 해제 설정을 먼저 확인해 주세요.";
  }
  if (settings.policyVersion !== AI_TRANSMISSION_POLICY_VERSION) {
    return "현재 OpenRouter 데이터 처리 조건을 다시 확인해 주세요.";
  }
  if (!(settings.region in REGION_BASE_URLS) || !Object.hasOwn(REGION_BASE_URLS, settings.region)) {
    return "OpenRouter 처리 지역을 확인해 주세요.";
  }
  if (!Array.isArray(settings.allowedProviders) || settings.allowedProviders.length === 0
    || settings.allowedProviders.length > 32 || settings.allowedProviders.some((provider: unknown) =>
      typeof provider !== "string" || provider.length > 200 || !PROVIDER_SLUG.test(provider)
        || redactCreatorSensitiveText(provider).redactedCount > 0)) {
    return "확인한 OpenRouter 하위 제공자의 정확한 식별자를 지정해 주세요.";
  }
  return null;
}

export function openRouterBaseUrlForRegion(region: AiTransmissionRegion): string {
  if (!Object.hasOwn(REGION_BASE_URLS, region)) blocked("OpenRouter 처리 지역을 확인해 주세요.");
  return REGION_BASE_URLS[region];
}

/** 다른 호스트·프록시·경로·쿼리·사용자정보를 지역 API로 인정하지 않는다. */
export function openRouterRegionForBaseUrl(value: string): AiTransmissionRegion | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return null;
    const canonical = `${url.origin}${url.pathname.replace(/\/$/u, "")}`;
    for (const [region, baseUrl] of Object.entries(REGION_BASE_URLS)) {
      if (canonical === baseUrl) return region as AiTransmissionRegion;
    }
  } catch { /* 잘못된 주소는 전송하지 않는다. */ }
  return null;
}

/** 외부 전달 전에 공통으로 검사한다. 탐지 결과로 원고의 공개 여부를 추정하지 않는다. */
export function containsSensitiveAiText(value: string): boolean {
  return redactCreatorSensitiveText(value).redactedCount > 0 || hasCredentialAssignment(value) || PRIVATE_KEY.test(value);
}

function validateTextData(value: unknown, depth = 0, budget = { characters: 0 }): void {
  if (depth > 24) blocked("전송 본문의 중첩이 너무 깊어 요청을 중단했어요.");
  if (typeof value === "string") {
    budget.characters += value.length;
    if (budget.characters > MAX_TEXT_CHARACTERS) blocked("검토할 텍스트가 너무 길어 요청을 중단했어요.");
    if (containsSensitiveAiText(value)) {
      blocked("개인정보 또는 인증정보로 보이는 내용이 있어 전송을 중단했어요. 원문에서 해당 내용을 제거해 주세요.");
    }
  } else if (Array.isArray(value)) {
    for (const child of value) validateTextData(child, depth + 1, budget);
  } else if (record(value)) {
    for (const [key, child] of Object.entries(value)) {
      // 구조화 출력의 enum·설명·속성명도 외부에 전송되는 텍스트다.
      validateTextData(key, depth + 1, budget);
      validateTextData(child, depth + 1, budget);
    }
  } else if (value !== null && typeof value !== "number" && typeof value !== "boolean") {
    blocked("전송할 수 없는 데이터 형식이 포함되어 있어요.");
  }
}

function textMessages(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 256) blocked("검토한 텍스트 대화가 필요해요.");
  return value.map((message: unknown) => {
    if (!record(message) || Object.keys(message).some((key) => key !== "role" && key !== "content")
      || !["system", "developer", "user", "assistant"].includes(String(message.role))) {
      blocked("파일·도구·숨은 메타데이터가 포함된 메시지는 전송할 수 없어요.");
    }
    if (typeof message.content === "string") return { role: message.role, content: message.content };
    if (!Array.isArray(message.content) || message.content.length === 0) blocked("텍스트 메시지만 전송할 수 있어요.");
    return {
      role: message.role,
      content: message.content.map((part: unknown) => {
        if (!record(part) || part.type !== "text" || typeof part.text !== "string"
          || Object.keys(part).some((key) => key !== "type" && key !== "text")) blocked("이미지·파일·오디오 입력은 전송할 수 없어요.");
        return { type: "text", text: part.text };
      }),
    };
  });
}

/** 접근자·숨은 toJSON을 실행하지 않고 한 번 복제한 자료만 검사·직렬화한다. */
function plainSnapshot(value: unknown, depth = 0, seen = new Set<object>(), budget = { nodes: 0, characters: 0 }): unknown {
  budget.nodes += 1;
  if (depth > 24 || budget.nodes > 16_384) blocked("전송 본문의 구조가 너무 복잡해 요청을 중단했어요.");
  if (typeof value === "string") {
    budget.characters += value.length;
    if (budget.characters > MAX_BODY_CHARACTERS) blocked("전송 본문이 너무 커 요청을 중단했어요.");
    return value;
  }
  if (value === null || value === undefined || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (!Array.isArray(value) && !record(value)) blocked("전송할 수 없는 데이터 형식이 포함되어 있어요.");
  if (seen.has(value)) blocked("순환 구조가 포함된 본문은 전송할 수 없어요.");
  seen.add(value);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const output: Record<string, unknown> | unknown[] = Array.isArray(value) ? [] : Object.create(null);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string") blocked("숨은 속성이 포함된 본문은 전송할 수 없어요.");
    if (Array.isArray(value) && key === "length") continue;
    const descriptor = descriptors[key]!;
    if (!descriptor.enumerable || descriptor.get || descriptor.set || key === "toJSON"
      || (Array.isArray(value) && !/^(?:0|[1-9][0-9]*)$/u.test(key))) {
      blocked("숨은 변환이나 접근자가 포함된 본문은 전송할 수 없어요.");
    }
    Object.defineProperty(output, key, {
      value: plainSnapshot(descriptor.value, depth + 1, seen, budget),
      enumerable: true, configurable: true, writable: true,
    });
  }
  seen.delete(value);
  return output;
}

/** 모든 최종 전송 경로에서 호출한다. 공급자를 바꾸거나 보호를 낮춰 재시도하지 않는다. */
export function prepareOpenRouterTransmission(untrustedBody: unknown, untrustedConsent: AiTransmissionConsent): Record<string, unknown> {
  const body = plainSnapshot(untrustedBody);
  const consentSnapshot = plainSnapshot(untrustedConsent);
  if (!record(consentSnapshot)) blocked("이번 요청의 데이터 처리 조건을 확인해 주세요.");
  const consent = consentSnapshot as unknown as AiTransmissionConsent;
  const issue = openRouterPrivacyIssue(consent.privacy);
  if (issue) blocked(issue);
  if (consent.consentVersion !== AI_TRANSMISSION_POLICY_VERSION) blocked("이번 요청의 데이터 처리 조건을 확인해 주세요.");
  if (consent.dataClass !== "public" && consent.dataClass !== "private") {
    blocked("개인정보·민감정보·미분류 데이터는 이 OpenRouter 연결로 전송할 수 없어요.");
  }
  if (!record(body) || Object.keys(body).some((key) => !ALLOWED_BODY_FIELDS.has(key))) {
    blocked("도구·검색·프리셋·추가 경로가 포함된 요청은 전송할 수 없어요.");
  }
  if (typeof body.model !== "string" || body.model.length > 200 || !MODEL_ID.test(body.model)
    || (body.model.toLowerCase().startsWith("openrouter/") && body.model !== "openrouter/free")) blocked("고정된 텍스트 모델 또는 무료 전용 모델을 선택해 주세요.");
  if (body.plugins !== undefined && (!Array.isArray(body.plugins) || body.plugins.some((plugin: unknown) =>
    !record(plugin) || plugin.id !== "web" || plugin.enabled !== false
      || Object.keys(plugin).some((key) => key !== "id" && key !== "enabled")))) {
    blocked("도구·웹 검색 플러그인이 있는 요청은 전송할 수 없어요.");
  }
  if (body.n !== undefined && body.n !== 1) blocked("한 번에 하나의 결과만 요청할 수 있어요.");
  if (body.provider !== undefined && !record(body.provider)) blocked("제공자 제한 설정이 올바르지 않아요.");
  const maxPrice = record(body.provider) ? body.provider.max_price : undefined;
  if (maxPrice !== undefined && (!record(maxPrice) || Object.entries(maxPrice).some(([key, value]) =>
    !["prompt", "completion", "request", "image", "audio"].includes(key)
      || typeof value !== "number" || !Number.isFinite(value) || value < 0))) blocked("제공자 단가 상한이 올바르지 않아요.");
  const output: Record<string, unknown> = {
    ...body,
    messages: textMessages(body.messages),
    provider: {
      ...(maxPrice === undefined ? {} : { max_price: { ...(maxPrice as Record<string, number>) } }),
      data_collection: "deny", zdr: true,
      only: [...new Set(consent.privacy!.allowedProviders)],
      allow_fallbacks: false,
    },
    plugins: [{ id: "web", enabled: false }],
    store: false,
  };
  // JSON 경계에서 순환 객체·toJSON·함수 등 검토 내용과 달라지는 본문도 거부한다.
  try {
    validateTextData(output);
    const serialized = JSON.stringify(output);
    if (serialized.length > MAX_BODY_CHARACTERS) blocked("전송 본문이 너무 커 요청을 중단했어요.");
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof AiTransmissionPolicyError) throw error;
    return blocked("전송 본문의 데이터 형식을 확인할 수 없어요.");
  }
}
