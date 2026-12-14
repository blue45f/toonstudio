/**
 * Tripo 3D API·아티팩트 다운로드 전용 안전 HTTP 전송·SSRF 차단·리다이렉트 제어·
 * 100 MiB 스트리밍 상한·시크릿 마스킹 유틸리티.
 */
import {
  Studio3dGenerationProviderError,
  type Studio3dGenerationJobState,
} from "./studio-3d-generation-provider";

export const TRIPO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE = "tripo-credits-exhausted" as const;
export const TRIPO_3D_MAX_ARTIFACT_BYTES = 104_857_600 as const; // 100 MiB
export const TRIPO_MAX_REDIRECTS = 3 as const;

export type TripoJsonRecord = Record<string, unknown>;

export function recordOf(value: unknown): TripoJsonRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as TripoJsonRecord)
    : null;
}

export function boundedString(value: unknown, maxLength = 512): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

export function mapTripoFailure(
  status: number,
  payload: TripoJsonRecord,
  apiKey: string,
): Studio3dGenerationProviderError {
  const tripoCode = typeof payload.code === "number" ? payload.code : undefined;
  const rawMessage = redactTripoSensitiveMessage(
    boundedString(payload.message, 240) ??
      boundedString(payload.suggestion, 240) ??
      `Tripo 3D rejected the request with HTTP ${status}.`,
    apiKey,
  );
  if (status === 401 || status === 403) {
    return new Studio3dGenerationProviderError({
      code: "authentication",
      message: "Tripo 3D authentication failed.",
      responseStatus: status,
      providerCode: String(tripoCode ?? rawMessage),
    });
  }
  if (status === 402 || tripoCode === 2010 || /credit|balance/iu.test(rawMessage)) {
    return new Studio3dGenerationProviderError({
      code: "provider-rejected",
      message: `Tripo 3D credits are exhausted: ${rawMessage}`,
      retryable: false,
      responseStatus: 402,
      providerCode: TRIPO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
    });
  }
  if (status === 429 || tripoCode === 2000) {
    return new Studio3dGenerationProviderError({
      code: "rate-limited",
      message: "Tripo 3D rate limit was reached.",
      retryable: true,
      responseStatus: 429,
      providerCode: String(tripoCode ?? "2000"),
    });
  }
  if (tripoCode === 2008) {
    return new Studio3dGenerationProviderError({
      code: "provider-rejected",
      message: `Tripo 3D content policy rejection: ${rawMessage}`,
      retryable: false,
      responseStatus: status,
      providerCode: "2008",
    });
  }
  if (status >= 500 || tripoCode === 1000) {
    return new Studio3dGenerationProviderError({
      code: "provider-unavailable",
      message: "Tripo 3D is temporarily unavailable.",
      retryable: true,
      responseStatus: status,
      providerCode: String(tripoCode ?? status),
    });
  }
  return new Studio3dGenerationProviderError({
    code: "provider-rejected",
    message: rawMessage,
    responseStatus: status,
    providerCode: tripoCode !== undefined ? String(tripoCode) : undefined,
  });
}

export function normalizeTripoState(
  rawStatus: string,
): Studio3dGenerationJobState {
  const lower = rawStatus.toLowerCase();
  if (lower === "success" || lower === "succeeded" || lower === "completed") {
    return "succeeded";
  }
  if (
    lower === "failed" ||
    lower === "banned" ||
    lower === "expired" ||
    lower === "cancelled" ||
    lower === "canceled"
  ) {
    return "failed";
  }
  if (lower === "queued" || lower === "pending") {
    return "queued";
  }
  return "running";
}

export function extractTripoModelUrl(data: TripoJsonRecord): string | null {
  const output = recordOf(data.output);
  const result = recordOf(data.result);
  const candidates: unknown[] = [
    output?.model_url,
    output?.pbr_model,
    output?.model,
    output?.base_model,
    recordOf(result?.pbr_model)?.url,
    recordOf(result?.model)?.url,
    recordOf(result?.base_model)?.url,
  ];
  for (const item of candidates) {
    const str = boundedString(item, 2048);
    if (str) return str;
  }
  return null;
}

export type Tripo3dHttpFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export function isTripoLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.+$/u, "");
  return lower === "localhost" || lower === "127.0.0.1";
}

export function isPrivateOrRestrictedHost(hostname: string): boolean {
  const lower = hostname
    .toLowerCase()
    .replace(/^\[|\]$/gu, "")
    .replace(/\.+$/u, "");
  if (
    !lower ||
    lower === "localhost" ||
    lower === "0.0.0.0" ||
    lower === "::" ||
    lower === "::1" ||
    lower === "0:0:0:0:0:0:0:1" ||
    lower === "0:0:0:0:0:0:0:0" ||
    lower === "metadata.google.internal" ||
    lower === "metadata"
  ) {
    return true;
  }
  if (lower.endsWith(".local") || lower.endsWith(".internal") || lower.endsWith(".localhost")) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(lower);
  if (ipv4Match) {
    const [a, b, c, d] = [
      Number(ipv4Match[1]),
      Number(ipv4Match[2]),
      Number(ipv4Match[3]),
      Number(ipv4Match[4]),
    ];
    if (a > 255 || b > 255 || c > 255 || d > 255) return true;
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254)) return true;
    if ((a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return true;
    if ((a === 100 && b >= 64 && b <= 127) || a >= 224) return true;
    return false;
  }
  if (lower.includes(":")) {
    return (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("::ffff:") ||
      lower.startsWith("0:0:0:0:0:ffff:") ||
      /^f[cd][0-9a-f]{2}:/u.test(lower) ||
      /^fe[89ab][0-9a-f]:/u.test(lower) ||
      /^ff[0-9a-f]{2}:/u.test(lower)
    );
  }
  return false;
}

export function assertSafeTripoUrl(
  rawUrl: string,
  options: {
    readonly allowLocalhost: boolean;
    readonly allowedExactHost?: string;
    readonly label: string;
    readonly errorCode?: "invalid-request" | "invalid-response";
  },
): URL {
  const code = options.errorCode ?? "invalid-request";
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Studio3dGenerationProviderError({
      code,
      message: `${options.label} must be a valid URL.`,
    });
  }
  if (parsed.username || parsed.password) {
    throw new Studio3dGenerationProviderError({
      code,
      message: `${options.label} must not embed credentials.`,
    });
  }
  const isLocal = isTripoLocalHostname(parsed.hostname);
  if (
    parsed.protocol !== "https:" &&
    !(options.allowLocalhost && isLocal && parsed.protocol === "http:")
  ) {
    throw new Studio3dGenerationProviderError({
      code,
      message: `${options.label} must use HTTPS.`,
    });
  }
  if (isLocal && !options.allowLocalhost) {
    throw new Studio3dGenerationProviderError({
      code,
      message: `${options.label} cannot target localhost or loopback addresses.`,
    });
  }
  if (!isLocal && isPrivateOrRestrictedHost(parsed.hostname)) {
    throw new Studio3dGenerationProviderError({
      code,
      message: `${options.label} targets a restricted network address.`,
    });
  }
  if (
    options.allowedExactHost &&
    parsed.hostname.toLowerCase() !== options.allowedExactHost.toLowerCase()
  ) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-response",
      message: `${options.label} redirected to an unauthorized host.`,
    });
  }
  return parsed;
}

export function assertSafeHttpsUrl(rawUrl: string, fieldName: string): string {
  return assertSafeTripoUrl(rawUrl, {
    allowLocalhost: false,
    label: `Tripo Studio ${fieldName}`,
    errorCode: "invalid-request",
  }).toString();
}

export function sanitizeTripoBaseUrl(
  value: string | undefined,
  fallback: string,
): {
  readonly baseUrl: string;
  readonly host: string;
  readonly allowLocalhost: boolean;
} {
  const parsed = assertSafeTripoUrl(value?.trim() || fallback, {
    allowLocalhost: true,
    label: "Tripo 3D provider URL",
    errorCode: "invalid-request",
  });
  if (parsed.search || parsed.hash) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: "Tripo 3D provider URL must not include query or fragment parameters.",
    });
  }
  return {
    baseUrl: parsed.toString().replace(/\/+$/u, ""),
    host: parsed.hostname.toLowerCase(),
    allowLocalhost: isTripoLocalHostname(parsed.hostname),
  };
}

export function redactTripoSensitiveMessage(message: string, apiKey: string): string {
  let clean = message;
  if (apiKey) {
    clean = clean.split(apiKey).join("[redacted]");
    const encoded = encodeURIComponent(apiKey);
    if (encoded && encoded !== apiKey) {
      clean = clean.split(encoded).join("[redacted]");
    }
  }
  clean = clean.replace(/(?:https?|file|ftp):\/\/[^\s"'<>]+/giu, "[redacted-url]");
  clean = clean.replace(
    /\b(?:Bearer\s+[A-Za-z0-9._~+/=-]+|(?:tsk|msy|sk|tcli)_[A-Za-z0-9_-]{6,})\b/giu,
    "[redacted]",
  );
  return clean.slice(0, 240);
}

export async function readBoundedTripoResponseBytes(
  response: Response,
  maxBytes: number,
  abortController: AbortController,
  apiKey: string,
  label: string,
): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      abortController.abort();
      await response.body?.cancel().catch(() => undefined);
      throw new Studio3dGenerationProviderError({
        code: "invalid-response",
        message: `${label} exceeds the ${maxBytes} byte limit.`,
      });
    }
  }
  try {
    if (!response.body) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > maxBytes) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-response",
          message: `${label} exceeds the ${maxBytes} byte limit.`,
        });
      }
      return bytes;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          abortController.abort();
          await reader.cancel().catch(() => undefined);
          throw new Studio3dGenerationProviderError({
            code: "invalid-response",
            message: `${label} exceeds the ${maxBytes} byte limit.`,
          });
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  } catch (error) {
    if (error instanceof Studio3dGenerationProviderError) throw error;
    const reason = redactTripoSensitiveMessage(
      error instanceof Error ? error.message : String(error),
      apiKey,
    );
    throw new Studio3dGenerationProviderError({
      code: "provider-unavailable",
      message: `${label} stream read failed: ${reason}`,
      retryable: true,
    });
  }
}

export async function fetchTripoWithSafeRedirects(params: {
  readonly fetchImpl: Tripo3dHttpFetch;
  readonly apiKey: string;
  readonly timeoutMs: number;
  readonly initialUrl: string;
  readonly init: RequestInit;
  readonly signal: AbortSignal;
  readonly allowLocalhost: boolean;
  readonly allowedExactHost?: string;
  readonly stripAuthOnCrossOrigin: boolean;
  readonly errorCode: "invalid-request" | "invalid-response";
  readonly label: string;
}): Promise<Response> {
  if (params.signal.aborted) {
    throw new Studio3dGenerationProviderError({
      code: "cancelled",
      message: "Tripo 3D request was cancelled.",
    });
  }
  let currentUrl = assertSafeTripoUrl(params.initialUrl, {
    allowLocalhost: params.allowLocalhost,
    allowedExactHost: params.allowedExactHost,
    label: params.label,
    errorCode: params.errorCode,
  });
  const timeoutSignal = AbortSignal.timeout(params.timeoutMs);
  const combinedSignal = AbortSignal.any([params.signal, timeoutSignal]);
  let currentInit: RequestInit = {
    ...params.init,
    redirect: "manual",
    signal: combinedSignal,
  };

  try {
    for (let hop = 0; hop <= TRIPO_MAX_REDIRECTS; hop += 1) {
      const response = await params.fetchImpl(currentUrl.toString(), currentInit);
      if (response.url) {
        assertSafeTripoUrl(response.url, {
          allowLocalhost: params.allowLocalhost,
          allowedExactHost: params.allowedExactHost,
          label: `${params.label} response`,
          errorCode: "invalid-response",
        });
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => undefined);
        // 이미 접수된 유료 요청일 수 있으므로 쓰기 요청의 본문은 재전송하지 않는다.
        const method = (currentInit.method ?? "GET").toUpperCase();
        if (method !== "GET" && method !== "HEAD") {
          throw new Studio3dGenerationProviderError({
            code: "invalid-response",
            message: "Tripo 3D write request redirects are not followed to avoid duplicate billing.",
            retryable: false,
            responseStatus: response.status,
          });
        }
        if (!location || hop === TRIPO_MAX_REDIRECTS) {
          throw new Studio3dGenerationProviderError({
            code: "invalid-response",
            message: "Tripo 3D returned an invalid or excessive redirect.",
            responseStatus: response.status,
          });
        }
        const nextUrl = assertSafeTripoUrl(new URL(location, currentUrl).toString(), {
          allowLocalhost: params.allowLocalhost,
          allowedExactHost: params.allowedExactHost,
          label: `${params.label} redirect`,
          errorCode: "invalid-response",
        });
        if (params.stripAuthOnCrossOrigin && nextUrl.origin !== currentUrl.origin) {
          const headers = new Headers(currentInit.headers);
          headers.delete("authorization");
          currentInit = { ...currentInit, headers };
        }
        currentUrl = nextUrl;
        continue;
      }
      return response;
    }
    throw new Studio3dGenerationProviderError({
      code: "invalid-response",
      message: "Tripo 3D redirect limit exceeded.",
    });
  } catch (error) {
    if (params.signal.aborted) {
      throw new Studio3dGenerationProviderError({
        code: "cancelled",
        message: "Tripo 3D request was cancelled.",
      });
    }
    if (timeoutSignal.aborted) {
      throw new Studio3dGenerationProviderError({
        code: "timeout",
        message: "Tripo 3D request timed out.",
        retryable: true,
      });
    }
    if (error instanceof Studio3dGenerationProviderError) throw error;
    const safeReason = redactTripoSensitiveMessage(
      error instanceof Error ? error.message : String(error),
      params.apiKey,
    );
    throw new Studio3dGenerationProviderError({
      code: "provider-unavailable",
      message: safeReason
        ? `Tripo 3D request failed: ${safeReason}`
        : "Tripo 3D request failed before receiving a response.",
      retryable: true,
    });
  }
}
