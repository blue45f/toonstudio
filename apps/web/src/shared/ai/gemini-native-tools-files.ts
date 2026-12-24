/**
 * Gemini Search Grounding · URL Context · Resumable Files API(자동 삭제) 브라우저 안전 클라이언트.
 * 저장소 쓰기 0건 · `x-goog-api-key` 전용 · 무료 한도/유료 BYOK fail-closed · 오프오리진 차단 · `try/finally` 자동 삭제.
 */
import { isPrivateOrLocalAiHostname } from "./ai-host-policy";
import { getFreeAiRuntimeBudgetSnapshot, MANAGED_FREE_MAX_OUTPUT_TOKENS, recordFreeAiRuntimeResponse } from "./free-ai-runtime-budget";
import { buildGeminiNativeEndpoint, GEMINI_NATIVE_API_HOST, isGeminiNativeBaseUrl, redactGeminiSecret, type GeminiResponseSchema } from "./gemini-native-client";
import { generativeAiOffMessage, isGenerativeAiOffError } from "./generative-ai-switch";
import { readBoundedResponseBytes } from "./user-ai-bounded-read";
import { getUserAiSnapshot } from "./user-ai-store";
import { userAiConnectionApiKeys, type UserAiConfiguration, type UserAiConnection, type UserAiCostPolicy } from "./user-ai-types";

export const GEMINI_GROUNDING_FILES_ANCHOR = "gemini-grounding-files" as const;
export const GEMINI_FILES_MAX_BYTES = 20 * 1024 * 1024;
export const GEMINI_GROUNDING_MAX_URLS = 3;
export const GEMINI_GROUNDING_MAX_RESPONSE_BYTES = 256 * 1024;
export const GEMINI_FILES_ALLOWED_MIME_TYPES = ["application/pdf", "image/png", "image/webp", "image/jpeg", "video/mp4", "video/webm"] as const;
export const GEMINI_TOOLS_ALLOWED_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro"] as const;
export const GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO = "요금 안내: 무료 티어는 무료 제공 범위 안에서만 동작해요. 유료 청구(BYOK) 계정에서 Google Search Grounding을 사용하면 월 포함 한도를 넘을 때 검색 쿼리당 별도 요금이 청구될 수 있어요.";

export type GeminiAllowedFileMimeType = (typeof GEMINI_FILES_ALLOWED_MIME_TYPES)[number];
export type GeminiToolsModelId = (typeof GEMINI_TOOLS_ALLOWED_MODELS)[number];
export type GeminiResearchEraGenre = "joseon-historical" | "modern-seoul-professions" | "fantasy-architecture" | "legal-medical-accuracy";
export type GeminiToolsAccessReason = "ready-free-tier" | "ready-user-funded" | "no-key" | "budget-blocked" | "paid-consent-required" | "unverified-policy" | "invalid-connection";
export type GeminiToolsExecutionStatus = "completed" | "turned-off" | "no-key" | "invalid-connection" | "invalid-input" | "budget-blocked" | "paid-consent-required" | "unverified-policy" | "origin-blocked" | "quota-blocked" | "http-error" | "network-error";

export interface GeminiToolsRuntimeOptions { readonly connection?: UserAiConnection; readonly configuration?: UserAiConfiguration; readonly allowUserFundedByok?: boolean; readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal; readonly now?: number; }
export interface SanitizedUrlEntry { readonly input: string; readonly reasonKo: string; }
export interface SanitizedPublicUrlsResult { readonly validUrls: readonly string[]; readonly rejected: readonly SanitizedUrlEntry[]; readonly truncatedCount: number; }
export interface GeminiToolsAccessResolution { readonly allowed: boolean; readonly reason: GeminiToolsAccessReason; readonly connectionId: string | null; readonly costPolicy: UserAiCostPolicy | null; readonly remainingRequests: number | null; readonly noticeKo: string; }
export interface GeminiGroundedCitation { readonly uri: string; readonly title: string; }
export interface GeminiUploadedTempFile { readonly name: string; readonly uri: string; readonly mimeType: GeminiAllowedFileMimeType; readonly sizeBytes: number; }
export interface GeminiUploadFileResult { readonly ok: boolean; readonly status: GeminiToolsExecutionStatus; readonly file: GeminiUploadedTempFile | null; readonly errorKo: string | null; }
export interface GeminiDeleteFileResult { readonly ok: boolean; readonly deleted: boolean; readonly fileName: string; readonly errorKo: string | null; }
export interface GeminiManuscriptAuditReport { readonly summaryKo: string; readonly hookStrengthScore: number; readonly pacingNotesKo: readonly string[]; readonly balloonOrSubtitleIssuesKo: readonly string[]; readonly recommendedFixesKo: readonly string[]; }
export interface GeminiManuscriptAuditResult { readonly ok: boolean; readonly status: GeminiToolsExecutionStatus; readonly model: GeminiToolsModelId; readonly report: GeminiManuscriptAuditReport | null; readonly remoteFileName: string | null; readonly remoteFileDeleted: boolean; readonly errorKo: string | null; }
export interface GeminiGroundedFactCheckResult { readonly ok: boolean; readonly status: GeminiToolsExecutionStatus; readonly model: GeminiToolsModelId; readonly answerTextKo: string; readonly webSearchQueries: readonly string[]; readonly citations: readonly GeminiGroundedCitation[]; readonly sanitizedUrls: SanitizedPublicUrlsResult; readonly costNoticeKo: string; readonly errorKo: string | null; }
export interface OfflineHistoricalPropChecklist {
  readonly topic: string; readonly eraOrGenre: GeminiResearchEraGenre; readonly eraLabelKo: string; readonly checkpointsKo: readonly string[]; readonly costNoticeKo: string; readonly sanitizedUrls: SanitizedPublicUrlsResult;
  readonly dryRunPayload: { readonly endpoint: string; readonly method: "POST"; readonly headers: Readonly<Record<string, string>>; readonly body: { readonly contents: readonly [{ readonly role: "user"; readonly parts: readonly [{ readonly text: string }] }]; readonly tools: readonly ({ readonly google_search: Record<string, never> } | { readonly url_context: Record<string, never> })[]; readonly generationConfig: { readonly temperature: number; readonly maxOutputTokens: number } } };
}

const GEMINI_ORIGIN = `https://${GEMINI_NATIVE_API_HOST}`;
const GEMINI_UPLOAD_START_URL = `${GEMINI_ORIGIN}/upload/v1beta/files`;
const GEMINI_FILE_NAME_PATTERN = /^files\/[a-zA-Z0-9_-]+$/u;
const SAFE_FETCH_INIT = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store" } as const;

export const GEMINI_ERA_GENRE_OPTIONS: readonly { readonly id: GeminiResearchEraGenre; readonly labelKo: string; readonly hintKo: string; readonly checkpoints: readonly string[] }[] = Object.freeze([
  Object.freeze({ id: "joseon-historical", labelKo: "조선 사극 고증", hintKo: "관복·호패·건축·신분 호칭", checkpoints: [
    "시기별 복식 차이(전기·중기·후기 깃·동정·갓 챙 너비)와 관품별 흉배·품대 일치 여부 확인", "관아·호패·화폐(상평통보 유통 시기 등)처럼 연도 오류가 잦은 소품의 시대 적합성 대조",
    "신분·직책별 호칭(나리·영감·대감·소인)과 서찰·고지서 서체(한문·언간) 정합성 점검", "가옥 구조(온돌·대청·담장 재료)와 조명 수단(촛대·호롱·청사초롱)의 야간 컷 광원 검증",
    "지명·관직명·도량형(리·자·냥)이 작품 배경 연도와 충돌하지 않는지 사료 1차 대조",
  ] }),
  Object.freeze({ id: "modern-seoul-professions", labelKo: "현대 서울 전문직", hintKo: "관공서·직급·현장 동선·소품", checkpoints: [
    "실제 부서·직함 체계와 출입증·명함·공문서 양식(개인정보 마스킹 포함)의 현실감 확인", "서울 지하철·도로 표지판·차량 번호판·건축 외관의 현재 규격 및 연도별 변화 반영",
    "현장 장비·유니폼·작업 안전 수칙이 실제 직군 종사자 기준과 어긋나지 않는지 점검", "실무 보고·결재·교대 동선이 연출을 위해 비현실적으로 생략되지 않았는지 확인",
    "특정 실존 기관·상호·상표가 그대로 노출되지 않도록 가명·도안 변형 여부 검증",
  ] }),
  Object.freeze({ id: "fantasy-architecture", labelKo: "판타지 건축·물리", hintKo: "석조 구조·채광·생활 인프라", checkpoints: [
    "아치·버트레스·기둥 간격 등 하중 지지 구조가 성채·신전 실루엣에서 설득력 있게 보이는지 확인", "광원(채광창·마력등·횃불) 위치와 실내 그림자·공기 원근이 컷 전환 간 일관적인지 점검",
    "성곽·항구·길드 거리 동선에 급수·배수·운송 수단 같은 생활 기반 요소가 자연스러운지 확인", "기후·지형(고산·사막·빙설)에 맞는 지붕 경사·외벽 석재·방한·환기 디테일 일치 여부 검증",
    "인물 신장 대비 문높이·계단 단차·난간 높이가 원근 컷마다 일정한 비례를 유지하는지 점검",
  ] }),
  Object.freeze({ id: "legal-medical-accuracy", labelKo: "법률·의료 고증", hintKo: "절차·용어·응급 처치·면책 표시", checkpoints: [
    "수사·재판·계약 절차(영장·기소·선고·효력 요건)와 법정 좌석 배치·호칭의 현행법 일치 확인", "응급 처치·수술실 동선·장비 명칭(모니터 수치·약물 투여 경로)이 위험한 오정보를 주지 않는지 점검",
    "진단·처방·법률 자문 대사가 독자에게 실제 자문으로 오인되지 않도록 픽션 맥락·면책 문구 확인", "전문 용어를 독자 눈높이 말풍선 길이(28자 내외)에 맞춰 정확성을 해치지 않고 풀었는지 검증",
    "최신 개정 법령·표준 진료 지침과 충돌하는 구형 관행 묘사가 남아 있는지 최신 출처로 재확인",
  ] }),
]);

const MANUSCRIPT_AUDIT_SCHEMA: GeminiResponseSchema = {
  type: "OBJECT", required: ["summaryKo", "hookStrengthScore", "pacingNotesKo", "balloonOrSubtitleIssuesKo", "recommendedFixesKo"],
  properties: { summaryKo: { type: "STRING" }, hookStrengthScore: { type: "INTEGER", minimum: 0, maximum: 100 }, pacingNotesKo: { type: "ARRAY", items: { type: "STRING" } }, balloonOrSubtitleIssuesKo: { type: "ARRAY", items: { type: "STRING" } }, recommendedFixesKo: { type: "ARRAY", items: { type: "STRING" } } },
};

const eraOptionOf = (era: GeminiResearchEraGenre) => GEMINI_ERA_GENRE_OPTIONS.find((item) => item.id === era) ?? GEMINI_ERA_GENRE_OPTIONS[0];
const blockedStatusOf = (reason: GeminiToolsAccessReason): GeminiToolsExecutionStatus => (reason === "ready-free-tier" || reason === "ready-user-funded" ? "no-key" : reason);
const activeApiKeyOf = (conn: UserAiConnection): string => userAiConnectionApiKeys(conn)[0]?.apiKey?.trim() || conn.apiKey.trim();

function validatePublicHttpsUrl(rawUrl: string): { readonly ok: true; readonly href: string } | { readonly ok: false; readonly reasonKo: string } {
  const input = rawUrl.trim();
  if (/^https:\/\/[^/?#]*@/iu.test(input)) return { ok: false, reasonKo: "사용자명·비밀번호가 포함된 URL은 차단해요." };
  let parsed: URL;
  try { parsed = new URL(input); } catch { return { ok: false, reasonKo: "올바른 URL 형식이 아니에요." }; }
  if (parsed.protocol !== "https:") return { ok: false, reasonKo: "https:// 프로토콜만 허용해요." };
  if (parsed.username || parsed.password) return { ok: false, reasonKo: "사용자명·비밀번호가 포함된 URL은 차단해요." };
  if ((!parsed.hostname.includes(".") && !parsed.hostname.includes(":")) || isPrivateOrLocalAiHostname(parsed.hostname)) return { ok: false, reasonKo: "로컬·사설망·내부 도메인 주소는 차단해요." };
  return { ok: true, href: parsed.href };
}

/** 단일 URL이 안전한 공개 `https://` 주소인지 검증한다. */
export function isSafePublicHttpsUrl(rawUrl: string): string | null {
  const checked = validatePublicHttpsUrl(rawUrl);
  return checked.ok ? checked.href : null;
}

/** 사용자 입력 참고 URL(0~3개)을 공개 `https://` 주소만 남기고 사설망·로컬·자격증명 URL을 차단한다. */
export function sanitizePublicHttpsUrls(rawUrls: readonly string[] | string): SanitizedPublicUrlsResult {
  const entries = (typeof rawUrls === "string" ? rawUrls.split(/\r?\n/u) : rawUrls).map((v) => v.trim()).filter(Boolean);
  const validUrls: string[] = [], rejected: SanitizedUrlEntry[] = [], seen = new Set<string>();
  let truncatedCount = 0;
  for (const input of entries) {
    const res = validatePublicHttpsUrl(input);
    if (!res.ok) { rejected.push({ input, reasonKo: res.reasonKo }); continue; }
    if (seen.has(res.href)) continue;
    seen.add(res.href);
    if (validUrls.length >= GEMINI_GROUNDING_MAX_URLS) { truncatedCount += 1; continue; }
    validUrls.push(res.href);
  }
  return Object.freeze({ validUrls: Object.freeze(validUrls), rejected: Object.freeze(rejected), truncatedCount });
}

function assertAllowedModel(model?: string): GeminiToolsModelId {
  const target = (model ?? "gemini-2.5-flash").trim() as GeminiToolsModelId;
  if (!GEMINI_TOOLS_ALLOWED_MODELS.includes(target)) throw new Error("지원하지 않는 Gemini 모델이에요.");
  return target;
}

function buildGroundedPrompt(topic: string, eraOrGenre: GeminiResearchEraGenre, urls: readonly string[]): string {
  const ref = urls.length > 0 ? `\n\n[우선 참고 공개 URL]\n${urls.map((u, idx) => `${idx + 1}. ${u}`).join("\n")}` : "";
  return `한국 웹툰 작가의 고증·사실 확인을 돕는 리서치 편집자입니다.\n분야: ${eraOptionOf(eraOrGenre).labelKo}\n주제: ${topic.trim() || "웹툰 고증 주제"}${ref}\n\n요구사항:\n1) 핵심 사실과 시대·직군 고증 포인트를 간결한 한국어로 정리하세요.\n2) 작화·소품·대사에서 흔히 발생하는 오류 3가지와 수정 방향을 제시하세요.\n3) 불확실하거나 학설·개정이 갈리는 부분은 단정하지 말고 추가 확인 지점으로 표시하세요.`;
}

/** 네트워크 호출 0건으로 5항목 고증 체크리스트와 Search Grounding 드라이런 페이로드를 만든다. */
export function buildOfflineHistoricalPropChecklist(
  topic: string, eraOrGenre: GeminiResearchEraGenre, options: { readonly model?: GeminiToolsModelId; readonly referenceUrls?: readonly string[] } = {},
): OfflineHistoricalPropChecklist {
  const safeTopic = topic.trim() || "웹툰 장면·소품 고증 주제", model = assertAllowedModel(options.model), era = eraOptionOf(eraOrGenre);
  const sanitizedUrls = sanitizePublicHttpsUrls(options.referenceUrls ?? []);
  const tools = [{ google_search: {} as Record<string, never> }, ...(sanitizedUrls.validUrls.length > 0 ? [{ url_context: {} as Record<string, never> }] : [])];
  return Object.freeze({
    topic: safeTopic, eraOrGenre, eraLabelKo: era.labelKo, checkpointsKo: Object.freeze(era.checkpoints.map((item, idx) => `${idx + 1}. [${safeTopic}] ${item}`)),
    costNoticeKo: GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO, sanitizedUrls,
    dryRunPayload: Object.freeze({
      endpoint: buildGeminiNativeEndpoint(model), method: "POST" as const, headers: Object.freeze({ "Content-Type": "application/json", "x-goog-api-key": "<GEMINI_API_KEY>" }),
      body: Object.freeze({ contents: [{ role: "user" as const, parts: [{ text: buildGroundedPrompt(safeTopic, eraOrGenre, sanitizedUrls.validUrls) }] }] as const, tools: Object.freeze(tools), generationConfig: Object.freeze({ temperature: 0.2, maxOutputTokens: MANAGED_FREE_MAX_OUTPUT_TOKENS }) }),
    }),
  });
}

function findGeminiConnections(configuration: UserAiConfiguration) {
  const assignedId = configuration.assignments.text ?? configuration.assignments.inference;
  const candidates = configuration.connections.filter((c) => c.enabled !== false && isGeminiNativeBaseUrl(c.baseUrl))
    .sort((a, b) => (a.id === assignedId ? -1 : b.id === assignedId ? 1 : (a.priority ?? 100) - (b.priority ?? 100)));
  let free: UserAiConnection | null = null, paid: UserAiConnection | null = null, unverified: UserAiConnection | null = null;
  for (const conn of candidates) {
    const key = activeApiKeyOf(conn);
    if (!key) continue;
    const resolved: UserAiConnection = { ...conn, apiKey: key };
    if (conn.costPolicy === "provider-free-tier" && !free) free = resolved;
    else if (conn.costPolicy === "user-funded-byok" && !paid) paid = resolved;
    else if (!unverified) unverified = resolved;
  }
  return { free, paid, unverified };
}

function resolveAccessInternal(options: Pick<GeminiToolsRuntimeOptions, "connection" | "configuration" | "allowUserFundedByok" | "now">) {
  const now = options.now ?? Date.now();
  const res = (allowed: boolean, reason: GeminiToolsAccessReason, noticeKo: string, conn: UserAiConnection | null = null, remainingRequests: number | null = null) => ({
    access: Object.freeze({ allowed, reason, connectionId: conn?.id ?? null, costPolicy: conn?.costPolicy ?? null, remainingRequests, noticeKo }),
    activeConnection: allowed ? conn : null,
  });
  const evaluate = (conn: UserAiConnection) => {
    if (!isGeminiNativeBaseUrl(conn.baseUrl)) return res(false, "invalid-connection", "공식 Gemini HTTPS 엔드포인트 연결만 호출할 수 있어요.", conn);
    const key = activeApiKeyOf(conn);
    if (!key) return res(false, "no-key", "등록된 Gemini API 키가 없어요.", conn);
    const resolved: UserAiConnection = { ...conn, apiKey: key };
    if (resolved.costPolicy === "provider-free-tier") {
      const b = getFreeAiRuntimeBudgetSnapshot(resolved, now);
      if (b.blockedReason || (b.remainingRequests !== null && b.remainingRequests <= 0) || (b.remainingReservedTokens !== null && b.remainingReservedTokens <= 0)) {
        return res(false, "budget-blocked", "Gemini 무료 일일 안전 한도 또는 잠금 상태여서 유료 전환 없이 차단했어요.", resolved, 0);
      }
      return res(true, "ready-free-tier", `Gemini 무료 키 연결됨 · 남은 일일 안전 요청 ${b.remainingRequests ?? "-"}건`, resolved, b.remainingRequests);
    }
    if (resolved.costPolicy === "user-funded-byok") {
      return options.allowUserFundedByok === true
        ? res(true, "ready-user-funded", "사용자 동의가 확인된 개인 유료 Gemini 키로 실행해요.", resolved)
        : res(false, "paid-consent-required", "유료 청구 Gemini 키는 직접 동의하기 전까지 실행을 차단해요.", resolved);
    }
    return res(false, "unverified-policy", "비용 정책이 확인되지 않은 Gemini 연결이에요. /settings/ai에서 무료 티어 여부를 확인하세요.", resolved);
  };
  if (options.connection) return evaluate(options.connection);
  const { free, paid, unverified } = findGeminiConnections(options.configuration ?? getUserAiSnapshot().configuration);
  const picked = free ?? paid ?? unverified;
  return picked ? evaluate(picked) : res(false, "no-key", "연결된 Gemini API 키가 없어요. /settings/ai에서 키를 연결하거나 ₩0 오프라인 체크리스트·드라이런을 사용하세요.");
}

/** 현재 AI 설정에서 Search Grounding 및 Files API 실시간 호출 가능 여부를 Fail-Closed 판정한다. */
export function resolveGeminiToolsAccess(configuration: UserAiConfiguration = getUserAiSnapshot().configuration, options: { readonly allowUserFundedByok?: boolean; readonly now?: number } = {}): GeminiToolsAccessResolution {
  return resolveAccessInternal({ configuration, allowUserFundedByok: options.allowUserFundedByok, now: options.now }).access;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (response.body) return new TextDecoder().decode(await readBoundedResponseBytes(response, maxBytes));
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error("AI 응답 용량이 허용 범위를 넘었어요.");
  return text;
}

function assertGeminiUploadOrigin(uploadUrl: string): string | null {
  try {
    const parsed = new URL(uploadUrl.trim());
    return parsed.origin === GEMINI_ORIGIN && !parsed.username && !parsed.password ? parsed.href : null;
  } catch { return null; }
}

async function sendGeminiTrackedRequest(args: {
  readonly url: string; readonly method: "POST" | "DELETE"; readonly headers: Record<string, string>; readonly body?: BodyInit;
  readonly connection: UserAiConnection; readonly labelKo: string; readonly fetchFn: typeof fetch; readonly signal?: AbortSignal; readonly now: number;
}): Promise<{ readonly ok: true; readonly response: Response } | { readonly ok: false; readonly status: GeminiToolsExecutionStatus; readonly errorKo: string }> {
  const apiKey = args.connection.apiKey.trim();
  const response = await args.fetchFn(args.url, { ...SAFE_FETCH_INIT, method: args.method, headers: { ...args.headers, "x-goog-api-key": apiKey }, body: args.body, signal: args.signal });
  if (args.connection.costPolicy === "provider-free-tier") await recordFreeAiRuntimeResponse(args.connection, response.status, response.headers, args.now);
  if (response.status === 402 || response.status === 429) return { ok: false, status: "quota-blocked", errorKo: `Gemini 한도 응답(HTTP ${response.status})으로 유료 전환 없이 즉시 중단했어요.` };
  if (!response.ok) {
    const snippet = redactGeminiSecret((await readBoundedText(response, 8_192).catch(() => "")).slice(0, 180).trim(), apiKey);
    return { ok: false, status: "http-error", errorKo: `${args.labelKo} 응답 오류(HTTP ${response.status})${snippet ? ` · ${snippet}` : ""}` };
  }
  return { ok: true, response };
}

/** Google Search Grounding + 선택적 URL Context로 웹툰 고증·출처를 실시간 조회한다. */
export async function runGeminiGroundedFactCheck(options: GeminiToolsRuntimeOptions & { readonly topic: string; readonly eraOrGenre: GeminiResearchEraGenre; readonly referenceUrls?: readonly string[]; readonly model?: GeminiToolsModelId }): Promise<GeminiGroundedFactCheckResult> {
  const sanitizedUrls = sanitizePublicHttpsUrls(options.referenceUrls ?? []);
  const fail = (status: GeminiToolsExecutionStatus, model: GeminiToolsModelId, errorKo: string): GeminiGroundedFactCheckResult =>
    Object.freeze({ ok: false, status, model, answerTextKo: "", webSearchQueries: [], citations: [], sanitizedUrls, costNoticeKo: GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO, errorKo });
  let model: GeminiToolsModelId;
  try { model = assertAllowedModel(options.model); } catch { return fail("invalid-input", "gemini-2.5-flash", "지원하지 않는 Gemini 모델이에요."); }
  if (!options.topic.trim()) return fail("invalid-input", model, "고증 주제를 입력해 주세요.");
  const { access, activeConnection } = resolveAccessInternal(options);
  if (!access.allowed || !activeConnection) return fail(blockedStatusOf(access.reason), model, access.noticeKo);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return fail("network-error", model, "현재 환경에서 네트워크 요청(fetch)을 사용할 수 없어요.");
  const apiKey = activeConnection.apiKey.trim(), isFree = activeConnection.costPolicy === "provider-free-tier";
  try {
    const sent = await sendGeminiTrackedRequest({
      url: buildGeminiNativeEndpoint(model), method: "POST", headers: { "Content-Type": "application/json" }, connection: activeConnection, labelKo: "Gemini 검색 그라운딩", fetchFn, signal: options.signal, now: options.now ?? Date.now(),
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: buildGroundedPrompt(options.topic, options.eraOrGenre, sanitizedUrls.validUrls) }] }], tools: [{ google_search: {} }, ...(sanitizedUrls.validUrls.length > 0 ? [{ url_context: {} }] : [])], generationConfig: { temperature: 0.2, maxOutputTokens: isFree ? MANAGED_FREE_MAX_OUTPUT_TOKENS : 2048 } }),
    });
    if (!sent.ok) return fail(sent.status, model, sent.errorKo);
    const payload = JSON.parse(await readBoundedText(sent.response, GEMINI_GROUNDING_MAX_RESPONSE_BYTES)) as { readonly candidates?: readonly { readonly content?: { readonly parts?: readonly { readonly text?: string }[] }; readonly groundingMetadata?: { readonly webSearchQueries?: readonly unknown[]; readonly groundingChunks?: readonly { readonly web?: { readonly uri?: unknown; readonly title?: unknown } }[] } }[] };
    const first = payload.candidates?.[0];
    const answerTextKo = redactGeminiSecret(first?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "", apiKey);
    const webSearchQueries = (first?.groundingMetadata?.webSearchQueries ?? []).filter((q): q is string => typeof q === "string" && q.trim().length > 0).map((q) => redactGeminiSecret(q.trim(), apiKey));
    const seenUris = new Set<string>(), citations: GeminiGroundedCitation[] = [];
    for (const chunk of first?.groundingMetadata?.groundingChunks ?? []) {
      const safeUri = typeof chunk?.web?.uri === "string" ? isSafePublicHttpsUrl(chunk.web.uri) : null;
      if (!safeUri || seenUris.has(safeUri)) continue;
      seenUris.add(safeUri);
      citations.push(Object.freeze({ uri: safeUri, title: redactGeminiSecret(typeof chunk?.web?.title === "string" && chunk.web.title.trim() ? chunk.web.title.trim() : new URL(safeUri).hostname, apiKey) }));
    }
    return Object.freeze({ ok: true, status: "completed", model, answerTextKo, webSearchQueries: Object.freeze(webSearchQueries), citations: Object.freeze(citations), sanitizedUrls, costNoticeKo: GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO, errorKo: null });
  } catch (caught) {
    if (isGenerativeAiOffError(caught)) return fail("turned-off", model, generativeAiOffMessage());
    return fail("network-error", model, `검색 그라운딩 처리 중 오류가 발생했어요: ${redactGeminiSecret(caught instanceof Error ? caught.message : "네트워크 오류", apiKey)}`);
  }
}

/** 파일 크기(0 < size <= 20 MiB)와 허용 MIME을 버퍼 읽기 전에 검증한다. */
export function validateGeminiUploadFile(file: Pick<File, "name" | "size" | "type">): { readonly ok: true; readonly mimeType: GeminiAllowedFileMimeType } | { readonly ok: false; readonly errorKo: string } {
  const mime = file.type.trim().toLowerCase() as GeminiAllowedFileMimeType;
  if (!GEMINI_FILES_ALLOWED_MIME_TYPES.includes(mime)) return { ok: false, errorKo: "PDF, PNG, WebP, JPEG, MP4, WebM 파일만 임시 업로드할 수 있어요." };
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, errorKo: "비어 있는 파일은 업로드할 수 없어요." };
  if (file.size > GEMINI_FILES_MAX_BYTES) return { ok: false, errorKo: "파일 크기가 20MiB 안전 상한을 초과했어요. 용량을 줄여서 올려 주세요." };
  return { ok: true, mimeType: mime };
}

/** Gemini Resumable Files API(2단계)로 임시 파일을 올린다. 오프오리진 업로드 URL은 즉시 차단한다. */
export async function uploadGeminiTempFile(options: GeminiToolsRuntimeOptions & { readonly file: File; readonly displayName?: string }): Promise<GeminiUploadFileResult> {
  const fail = (status: GeminiToolsExecutionStatus, errorKo: string): GeminiUploadFileResult => Object.freeze({ ok: false, status, file: null, errorKo });
  const checked = validateGeminiUploadFile(options.file);
  if (!checked.ok) return fail("invalid-input", checked.errorKo);
  const { access, activeConnection } = resolveAccessInternal(options);
  if (!access.allowed || !activeConnection) return fail(blockedStatusOf(access.reason), access.noticeKo);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return fail("network-error", "fetch 런타임을 사용할 수 없어요.");
  const apiKey = activeConnection.apiKey.trim(), now = options.now ?? Date.now();
  const displayName = (options.displayName ?? options.file.name ?? "manuscript").replace(/[\r\n]/gu, " ").trim().slice(0, 120) || "manuscript";
  try {
    const start = await sendGeminiTrackedRequest({
      url: GEMINI_UPLOAD_START_URL, method: "POST", connection: activeConnection, labelKo: "임시 업로드 시작", fetchFn, signal: options.signal, now,
      headers: { "Content-Type": "application/json", "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(options.file.size), "X-Goog-Upload-Header-Content-Type": checked.mimeType },
      body: JSON.stringify({ file: { display_name: displayName } }),
    });
    if (!start.ok) return fail(start.status, start.errorKo);
    const safeUploadUrl = assertGeminiUploadOrigin(start.response.headers.get("x-goog-upload-url") ?? "");
    if (!safeUploadUrl) return fail("origin-blocked", "반환된 업로드 URL 출처가 공식 Gemini 도메인이 아니어서 바이트 전송을 차단했어요.");
    const bytes = new Uint8Array(typeof options.file.arrayBuffer === "function" ? await options.file.arrayBuffer() : await new Response(options.file).arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > GEMINI_FILES_MAX_BYTES) return fail("invalid-input", "파일 실제 크기가 0바이트이거나 20MiB를 초과해요.");
    const finalize = await sendGeminiTrackedRequest({
      url: safeUploadUrl, method: "POST", connection: activeConnection, labelKo: "파일 바이트 업로드", fetchFn, signal: options.signal, now,
      headers: { "Content-Type": checked.mimeType, "X-Goog-Upload-Command": "upload, finalize", "X-Goog-Upload-Offset": "0" }, body: bytes,
    });
    if (!finalize.ok) return fail(finalize.status, finalize.errorKo);
    const parsed = JSON.parse(await readBoundedText(finalize.response, GEMINI_GROUNDING_MAX_RESPONSE_BYTES)) as { readonly file?: { readonly name?: unknown; readonly uri?: unknown; readonly mimeType?: unknown } };
    const name = typeof parsed.file?.name === "string" ? parsed.file.name.trim() : "", uri = typeof parsed.file?.uri === "string" ? parsed.file.uri.trim() : "";
    const mimeType = typeof parsed.file?.mimeType === "string" && GEMINI_FILES_ALLOWED_MIME_TYPES.includes(parsed.file.mimeType as GeminiAllowedFileMimeType) ? (parsed.file.mimeType as GeminiAllowedFileMimeType) : checked.mimeType;
    if (!GEMINI_FILE_NAME_PATTERN.test(name) || !assertGeminiUploadOrigin(uri)) return fail("http-error", "업로드 응답의 원격 파일 식별자 또는 URI가 안전 형식이 아니에요.");
    return Object.freeze({ ok: true, status: "completed", file: Object.freeze({ name, uri, mimeType, sizeBytes: bytes.byteLength }), errorKo: null });
  } catch (caught) {
    if (isGenerativeAiOffError(caught)) return fail("turned-off", generativeAiOffMessage());
    return fail("network-error", `임시 업로드 중 오류: ${redactGeminiSecret(caught instanceof Error ? caught.message : "네트워크 오류", apiKey)}`);
  }
}

/** Gemini Files API 원격 임시 파일(`files/...`)을 즉시 삭제한다. */
export async function deleteGeminiTempFile(options: Pick<GeminiToolsRuntimeOptions, "connection" | "configuration" | "fetchImpl" | "signal"> & { readonly fileName: string; readonly apiKey?: string }): Promise<GeminiDeleteFileResult> {
  const normalized = options.fileName.trim();
  const done = (ok: boolean, deleted: boolean, errorKo: string | null): GeminiDeleteFileResult => Object.freeze({ ok, deleted, fileName: normalized, errorKo });
  if (!GEMINI_FILE_NAME_PATTERN.test(normalized)) return done(false, false, "삭제할 Gemini 파일 이름 형식이 올바르지 않아요.");
  let apiKey = options.apiKey?.trim() ?? "";
  if (!apiKey) {
    const conn = options.connection ?? (() => { const f = findGeminiConnections(options.configuration ?? getUserAiSnapshot().configuration); return f.free ?? f.paid; })();
    if (conn && isGeminiNativeBaseUrl(conn.baseUrl)) apiKey = activeApiKeyOf(conn);
  }
  if (!apiKey) return done(false, false, "임시 파일 삭제에 사용할 Gemini API 키가 없어요.");
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return done(false, false, "fetch 런타임을 사용할 수 없어요.");
  try {
    const response = await fetchFn(`${GEMINI_ORIGIN}/v1beta/${normalized}`, { ...SAFE_FETCH_INIT, method: "DELETE", headers: { "x-goog-api-key": apiKey }, signal: options.signal });
    return response.ok ? done(true, true, null) : done(false, false, `원격 임시 파일 삭제 실패(HTTP ${response.status})`);
  } catch (caught) {
    return done(false, false, `원격 임시 파일 삭제 오류: ${redactGeminiSecret(caught instanceof Error ? caught.message : "네트워크 오류", apiKey)}`);
  }
}

/** 네트워크 호출 0건으로 Resumable Files API + 자동 삭제 드라이런 요약을 생성한다. */
export function buildManuscriptAuditDryRunPayload(fileMeta: { readonly name: string; readonly size: number; readonly type: string } | null, model: GeminiToolsModelId = "gemini-2.5-flash", focusNoteKo = "") {
  return Object.freeze({ steps: [
    { step: 1, method: "POST", endpoint: GEMINI_UPLOAD_START_URL, headers: { "x-goog-api-key": "<GEMINI_API_KEY>", "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(fileMeta?.size ?? 0), "X-Goog-Upload-Header-Content-Type": fileMeta?.type || "application/pdf" } },
    { step: 2, method: "POST", endpoint: "<verified-same-origin-upload-url>", headers: { "X-Goog-Upload-Command": "upload, finalize", "X-Goog-Upload-Offset": "0" } },
    { step: 3, method: "POST", endpoint: buildGeminiNativeEndpoint(assertAllowedModel(model)), body: { contents: [{ role: "user", parts: [{ fileData: { mimeType: fileMeta?.type || "application/pdf", fileUri: "<uploaded-file-uri>" } }, { text: focusNoteKo.trim() || "웹툰 원고·예고편 호흡·말풍선 가독성 검수" }] }], generationConfig: { responseMimeType: "application/json", responseSchema: MANUSCRIPT_AUDIT_SCHEMA } } },
    { step: 4, method: "DELETE", endpoint: `${GEMINI_ORIGIN}/v1beta/files/<remote-id>`, noteKo: "검수 완료 또는 실패 시 finally에서 자동 삭제" },
  ] });
}

function normalizeAuditReport(raw: unknown, apiKey: string): GeminiManuscriptAuditReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const list = (v: unknown): readonly string[] => Array.isArray(v) ? Object.freeze(v.filter((i): i is string => typeof i === "string" && i.trim().length > 0).map((i) => redactGeminiSecret(i.trim(), apiKey))) : Object.freeze([]);
  const score = typeof src.hookStrengthScore === "number" && Number.isFinite(src.hookStrengthScore) ? Math.max(0, Math.min(100, Math.round(src.hookStrengthScore))) : 0;
  return Object.freeze({ summaryKo: redactGeminiSecret(typeof src.summaryKo === "string" ? src.summaryKo.trim() : "", apiKey), hookStrengthScore: score, pacingNotesKo: list(src.pacingNotesKo), balloonOrSubtitleIssuesKo: list(src.balloonOrSubtitleIssuesKo), recommendedFixesKo: list(src.recommendedFixesKo) });
}

/** PDF·이미지·예고편 파일을 Resumable 업로드 후 구조화 검수하고, `finally`에서 원격 임시 파일을 자동 삭제한다. */
export async function auditManuscriptFileWithGemini(options: GeminiToolsRuntimeOptions & { readonly file: File; readonly model?: GeminiToolsModelId; readonly focusNoteKo?: string; readonly autoDeleteRemoteFile?: boolean }): Promise<GeminiManuscriptAuditResult> {
  let model: GeminiToolsModelId;
  try { model = assertAllowedModel(options.model); } catch {
    return Object.freeze({ ok: false, status: "invalid-input", model: "gemini-2.5-flash", report: null, remoteFileName: null, remoteFileDeleted: false, errorKo: "지원하지 않는 Gemini 모델이에요." });
  }
  const { activeConnection } = resolveAccessInternal(options);
  const uploaded = await uploadGeminiTempFile(options);
  if (!uploaded.ok || !uploaded.file || !activeConnection) return Object.freeze({ ok: false, status: uploaded.status, model, report: null, remoteFileName: null, remoteFileDeleted: false, errorKo: uploaded.errorKo });
  const apiKey = activeConnection.apiKey.trim(), isFree = activeConnection.costPolicy === "provider-free-tier", fetchFn = options.fetchImpl ?? globalThis.fetch, uploadedFile = uploaded.file;
  const prompt = `웹툰 원고·예고편 편집 검수자입니다. 첨부 파일의 도입 훅 강도(0~100), 전개 호흡(pacingNotesKo), 말풍선·자막 가독성 문제(balloonOrSubtitleIssuesKo), 우선 수정 제안(recommendedFixesKo)을 한국어 JSON으로만 답하세요.${options.focusNoteKo?.trim() ? `\n추가 요청: ${options.focusNoteKo.trim()}` : ""}`;
  let outcome: Omit<GeminiManuscriptAuditResult, "remoteFileName" | "remoteFileDeleted">, remoteFileDeleted = false;
  try {
    const sent = await sendGeminiTrackedRequest({
      url: buildGeminiNativeEndpoint(model), method: "POST", headers: { "Content-Type": "application/json" }, connection: activeConnection, labelKo: "원고 검수", fetchFn, signal: options.signal, now: options.now ?? Date.now(),
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ fileData: { mimeType: uploadedFile.mimeType, fileUri: uploadedFile.uri } }, { text: prompt }] }], generationConfig: { responseMimeType: "application/json", responseSchema: MANUSCRIPT_AUDIT_SCHEMA, temperature: 0.2, maxOutputTokens: isFree ? MANAGED_FREE_MAX_OUTPUT_TOKENS : 2048 } }),
    });
    if (!sent.ok) outcome = { ok: false, status: sent.status, model, report: null, errorKo: sent.errorKo };
    else {
      const payload = JSON.parse(await readBoundedText(sent.response, GEMINI_GROUNDING_MAX_RESPONSE_BYTES)) as { readonly candidates?: readonly { readonly content?: { readonly parts?: readonly { readonly text?: string }[] } }[] };
      const rawText = payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
      const cleaned = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(rawText)?.[1]?.trim() ?? rawText;
      const report = normalizeAuditReport(cleaned ? (JSON.parse(cleaned) as unknown) : null, apiKey);
      outcome = report ? { ok: true, status: "completed", model, report, errorKo: null } : { ok: false, status: "http-error", model, report: null, errorKo: "검수 JSON 형식을 해석하지 못했어요." };
    }
  } catch (caught) {
    outcome = isGenerativeAiOffError(caught) ? { ok: false, status: "turned-off", model, report: null, errorKo: generativeAiOffMessage() }
      : { ok: false, status: "network-error", model, report: null, errorKo: `원고 검수 중 오류: ${redactGeminiSecret(caught instanceof Error ? caught.message : "네트워크 오류", apiKey)}` };
  } finally {
    if (options.autoDeleteRemoteFile !== false) remoteFileDeleted = (await deleteGeminiTempFile({ fileName: uploadedFile.name, apiKey, fetchImpl: options.fetchImpl })).deleted;
  }
  return Object.freeze({ ...outcome, remoteFileName: uploadedFile.name, remoteFileDeleted });
}
