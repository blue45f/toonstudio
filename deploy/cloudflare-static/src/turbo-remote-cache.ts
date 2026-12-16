import type { R2BucketBinding } from "./large-static-assets";

/**
 * ₩0 Turborepo 원격 캐시(v8 API) — 기존 R2 버킷(`LARGE_ASSETS`)의 `turbo-cache/` 접두사에 저장한다.
 *
 * - 별도 유료 Vercel Remote Cache나 새 버킷 없이 무료 R2 한도(10 GB·월 1천만 읽기)를 공유한다. 수명 주기
 *   규칙(`turbo-cache/` 14일 만료)은 `README.md`의 `wrangler r2 bucket lifecycle` 명령으로 건다.
 * - 공개 에셋 서빙 키는 항상 요청 경로와 같다(`assets/...`, `vrm/...`). `turbo-cache/`로 시작하는 서빙 경로는
 *   없으므로 빌드 산출물이 정적 경로로 노출되지 않는다.
 * - fail-closed: `TURBO_REMOTE_CACHE_TOKEN` 시크릿이 없으면 엔드포인트 자체가 404다. 토큰 비교는 상수 시간.
 * - `turbo.json`의 `remoteCache.signature: true` 계약을 서버에서도 강제한다. 서명 태그(`x-artifact-tag`,
 *   `TURBO_REMOTE_CACHE_SIGNATURE_KEY` HMAC) 없는 업로드는 400으로 거부하고, 내려줄 때 태그를 그대로 돌려줘
 *   클라이언트가 위변조를 검증하게 한다.
 */

export const TURBO_REMOTE_CACHE_PATH_PREFIX = "/v8/artifacts";
export const TURBO_REMOTE_CACHE_KEY_PREFIX = "turbo-cache/v8";
export const TURBO_REMOTE_CACHE_MAX_ARTIFACT_BYTES = 128 * 1024 * 1024;
const ARTIFACT_HASH_PATTERN = /^[a-f0-9]{16,64}$/u;
const TEAM_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
const ARTIFACT_TAG_PATTERN = /^[A-Za-z0-9+/=_-]{16,512}$/u;
const MAX_QUERY_HASHES = 512;
const NO_STORE = "no-store";

export interface TurboRemoteCacheEnv {
  readonly LARGE_ASSETS?: R2BucketBinding;
  readonly TURBO_REMOTE_CACHE_TOKEN?: string;
}

export function isTurboRemoteCachePath(pathname: string): boolean {
  return pathname === TURBO_REMOTE_CACHE_PATH_PREFIX || pathname.startsWith(`${TURBO_REMOTE_CACHE_PATH_PREFIX}/`);
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": NO_STORE, ...extra },
  });
}

function failure(status: number, code: string, method: string): Response {
  const response = json(status, { error: code });
  return method === "HEAD" ? new Response(null, { status, headers: response.headers }) : response;
}

/** 길이가 달라도 전체 바이트를 훑어 비교 시간을 일정하게 둔다. */
export function constantTimeEquals(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let diff = a.byteLength ^ b.byteLength;
  const length = Math.max(a.byteLength, b.byteLength);
  for (let index = 0; index < length; index += 1) diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return diff === 0;
}

function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/iu.exec(request.headers.get("authorization")?.trim() ?? "");
  return match?.[1] ?? null;
}

function teamScope(url: URL): string | null {
  const team = url.searchParams.get("teamId") ?? url.searchParams.get("slug") ?? "default";
  return TEAM_PATTERN.test(team) ? team : null;
}

export function turboRemoteCacheKey(team: string, hash: string): string {
  return `${TURBO_REMOTE_CACHE_KEY_PREFIX}/${team}/${hash}`;
}

function artifactHeaders(size: number, tag: string | undefined): Headers {
  const headers = new Headers({
    "content-type": "application/octet-stream",
    "content-length": String(size),
    "cache-control": NO_STORE,
  });
  if (tag) headers.set("x-artifact-tag", tag);
  return headers;
}

async function queryArtifacts(request: Request, bucket: R2BucketBinding, team: string): Promise<Response> {
  let hashes: unknown;
  try {
    hashes = ((await request.json()) as { hashes?: unknown }).hashes;
  } catch {
    return failure(400, "TURBO_CACHE_BAD_QUERY", request.method);
  }
  if (!Array.isArray(hashes) || hashes.length > MAX_QUERY_HASHES
    || !hashes.every((hash) => typeof hash === "string" && ARTIFACT_HASH_PATTERN.test(hash))) {
    return failure(400, "TURBO_CACHE_BAD_QUERY", request.method);
  }
  const entries = await Promise.all(hashes.map(async (hash: string) => {
    const object = await bucket.head(turboRemoteCacheKey(team, hash));
    return [hash, object ? { size: object.size, taskDurationMs: Number(object.customMetadata?.durationMs ?? 0), tag: object.customMetadata?.tag ?? null } : null] as const;
  }));
  return json(200, Object.fromEntries(entries));
}

async function putArtifact(request: Request, bucket: R2BucketBinding, key: string): Promise<Response> {
  if (typeof bucket.put !== "function" || !request.body) return failure(503, "TURBO_CACHE_UNAVAILABLE", request.method);
  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader === null || !/^\d+$/u.test(lengthHeader)) return failure(411, "TURBO_CACHE_LENGTH_REQUIRED", request.method);
  const length = Number(lengthHeader);
  if (length > TURBO_REMOTE_CACHE_MAX_ARTIFACT_BYTES) return failure(413, "TURBO_CACHE_ARTIFACT_TOO_LARGE", request.method);
  const tag = request.headers.get("x-artifact-tag")?.trim() ?? "";
  if (!ARTIFACT_TAG_PATTERN.test(tag)) return failure(400, "TURBO_CACHE_SIGNATURE_REQUIRED", request.method);
  const duration = request.headers.get("x-artifact-duration")?.trim() ?? "0";
  await bucket.put(key, request.body, {
    httpMetadata: { contentType: "application/octet-stream" },
    customMetadata: { tag, durationMs: /^\d{1,12}$/u.test(duration) ? duration : "0" },
  });
  return json(202, { urls: [] });
}

export async function serveTurboRemoteCache(request: Request, url: URL, env: TurboRemoteCacheEnv): Promise<Response> {
  const method = request.method.toUpperCase();
  const configuredToken = env.TURBO_REMOTE_CACHE_TOKEN?.trim() ?? "";
  // 시크릿이 없으면 엔드포인트 존재 자체를 드러내지 않는다.
  if (configuredToken.length < 32) return failure(404, "TURBO_CACHE_DISABLED", method);
  const presented = bearerToken(request);
  if (!presented || !constantTimeEquals(presented, configuredToken)) {
    const unauthorized = failure(401, "TURBO_CACHE_UNAUTHORIZED", method);
    unauthorized.headers.set("www-authenticate", 'Bearer realm="turbo-remote-cache"');
    return unauthorized;
  }
  const bucket = env.LARGE_ASSETS;
  if (!bucket) return failure(503, "TURBO_CACHE_UNAVAILABLE", method);
  const team = teamScope(url);
  if (!team) return failure(400, "TURBO_CACHE_BAD_TEAM", method);

  const rest = url.pathname.slice(TURBO_REMOTE_CACHE_PATH_PREFIX.length);
  if (rest === "/status" && method === "GET") return json(200, { status: "enabled" });
  if (rest === "/events" && method === "POST") return new Response(null, { status: 204, headers: { "cache-control": NO_STORE } });
  if ((rest === "" || rest === "/") && method === "POST") return queryArtifacts(request, bucket, team);

  const hash = rest.startsWith("/") ? rest.slice(1) : "";
  if (!ARTIFACT_HASH_PATTERN.test(hash)) return failure(404, "TURBO_CACHE_NOT_FOUND", method);
  const key = turboRemoteCacheKey(team, hash);
  if (method === "PUT") return putArtifact(request, bucket, key);
  if (method === "HEAD") {
    const object = await bucket.head(key);
    return object
      ? new Response(null, { status: 200, headers: artifactHeaders(object.size, object.customMetadata?.tag) })
      : failure(404, "TURBO_CACHE_NOT_FOUND", method);
  }
  if (method === "GET") {
    const object = await bucket.get(key);
    return object
      ? new Response(object.body, { status: 200, headers: artifactHeaders(object.size, object.customMetadata?.tag) })
      : failure(404, "TURBO_CACHE_NOT_FOUND", method);
  }
  const notAllowed = failure(405, "TURBO_CACHE_METHOD_NOT_ALLOWED", method);
  notAllowed.headers.set("allow", "GET, HEAD, PUT, POST");
  return notAllowed;
}
