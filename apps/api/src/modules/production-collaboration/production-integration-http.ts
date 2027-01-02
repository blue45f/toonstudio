import { createHmac } from "node:crypto";

import { pinnedPublicFetch } from "../../platform/adapters/network/pinned-fetch";

export class ProductionExternalHttpError extends Error {
  constructor(
    readonly code: string,
    readonly status: number | null,
    readonly uncertain: boolean,
    readonly responseBody: unknown = null,
  ) {
    super(code);
    this.name = "ProductionExternalHttpError";
  }
}

async function boundedResponseBody(
  response: Response,
  maximumBytes = 1_048_576,
): Promise<unknown> {
  if (!response.body) return null;
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let length = 0;
  const declared = Number(response.headers.get("content-length") ?? 0);
  try {
    if (!Number.isFinite(declared) || declared < 0 || declared > maximumBytes) throw new ProductionExternalHttpError("external_response_too_large", response.status, true);
    while (true) {
      const part = await reader.read(); if (part.done) break;
      length += part.value.byteLength;
      if (length > maximumBytes) throw new ProductionExternalHttpError("external_response_too_large", response.status, true);
      chunks.push(part.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ProductionExternalHttpError) throw error;
    throw new ProductionExternalHttpError("external_response_incomplete", response.status, true);
  } finally { reader.releaseLock(); }
  const buffer = Buffer.concat(chunks, length);
  if (buffer.byteLength === 0) return null;
  const text = buffer.toString("utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { text: text.slice(0, 4_096) };
  }
}

export async function externalFetchJson<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ProductionExternalHttpError(
      error instanceof DOMException && error.name === "TimeoutError"
        ? "external_timeout"
        : "external_network_error",
      null,
      true,
    );
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined);
    throw new ProductionExternalHttpError("external_redirect_blocked", response.status, true);
  }
  const body = await boundedResponseBody(response);
  if (!response.ok) {
    throw new ProductionExternalHttpError(
      `external_http_${response.status}`,
      response.status,
      response.status >= 500 || response.status === 429,
      body,
    );
  }
  return body as T;
}

/**
 * 공개 HTTPS 외부 URL을 DNS 고정 fetch로 호출한다. 관리자 설정 웹훅과
 * 고정된 공개 제공자(Google·Toss) 경계가 쓴다. 호스트명을 한 번 해석해
 * 공개 주소만 허용하고 검증된 주소로 연결하므로 DNS 재바인딩으로
 * 내부망에 닿을 수 없다. 리다이렉트는 따르지 않는다. 사설망 자체 호스팅이
 * 의도된 Documenso는 이 경로를 쓰지 않는다.
 */
export async function pinnedExternalFetchJson<T>(
  url: string,
  init: {
    readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly signal?: AbortSignal;
  },
  timeoutMs: number,
): Promise<T> {
  let result;
  try {
    result = await pinnedPublicFetch(url, {
      method: init.method ?? "POST",
      headers: init.headers,
      body: init.body,
      timeoutMs,
      maxBodyBytes: 1_048_576,
      signal: init.signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "external-redirect-blocked") {
      throw new ProductionExternalHttpError("external_redirect_blocked", null, true);
    }
    if (message === "external-response-too-large") {
      throw new ProductionExternalHttpError("external_response_too_large", null, true);
    }
    if (message === "destination-not-public-https") {
      throw new ProductionExternalHttpError("external_destination_rejected", null, false);
    }
    throw new ProductionExternalHttpError(
      error instanceof DOMException && error.name === "TimeoutError"
        ? "external_timeout"
        : "external_network_error",
      null,
      true,
    );
  }
  let body: unknown = null;
  if (result.body.byteLength > 0) {
    const text = result.body.toString("utf8");
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = { text: text.slice(0, 4_096) };
    }
  }
  if (!result.ok) {
    throw new ProductionExternalHttpError(
      `external_http_${result.status}`,
      result.status,
      result.status >= 500 || result.status === 429,
      body,
    );
  }
  return body as T;
}

export function webhookSignature(secret: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}
