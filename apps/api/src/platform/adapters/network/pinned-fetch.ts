import { request } from "node:https";
import { isIP } from "node:net";

import {
  pinnedPublicLookup,
  resolvePublicOutboundAddress,
} from "./public-endpoint";

/**
 * DNS 고정 fetch.
 *
 * 호스트명을 한 번 해석해 모든 답변이 공개 주소인지 검사하고, 검증된
 * 주소로 직접 연결한다. TLS SNI와 인증서 검사는 원래 호스트명을 쓴다.
 * 리다이렉트는 따르지 않으며, 본문은 상한까지만 읽는다. 관리자나
 * 사용자가 설정한 URL을 서버가 호출할 때 DNS 재바인딩을 막는 경로다.
 */

export interface PinnedFetchResult {
  readonly status: number;
  readonly ok: boolean;
  readonly body: Buffer;
  readonly headers: Readonly<Record<string, string>>;
}

export interface PinnedFetchOptions {
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly timeoutMs?: number;
  readonly maxBodyBytes?: number;
  /** true면 3xx를 예외 대신 결과로 돌려준다. 호출자가 목적지를 재검증해야 한다. */
  readonly returnRedirect?: boolean;
  readonly signal?: AbortSignal;
}

export async function pinnedPublicFetch(
  rawUrl: string,
  options: PinnedFetchOptions = {},
): Promise<PinnedFetchResult> {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("destination-not-public-https");
  }
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBodyBytes = options.maxBodyBytes ?? 256 * 1024;
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);
  const endpoint = await resolvePublicOutboundAddress(url);
  signal.throwIfAborted();
  const hostname = url.hostname.replace(/^\[|\]$/gu, "");
  const body = options.body ?? "";

  return new Promise<PinnedFetchResult>((resolve, reject) => {
    const handle = request(
      url,
      {
        method: options.method ?? "GET",
        agent: false,
        family: endpoint.family,
        lookup: pinnedPublicLookup(endpoint),
        servername: isIP(hostname) ? undefined : hostname,
        rejectUnauthorized: true,
        signal,
        maxHeaderSize: 16_384,
        headers: {
          ...options.headers,
          ...(body
            ? { "Content-Length": String(Buffer.byteLength(body)) }
            : {}),
          "Accept-Encoding": "identity",
          Connection: "close",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(response.headers)) {
          if (typeof value === "string") headers[name.toLowerCase()] = value;
          else if (Array.isArray(value)) headers[name.toLowerCase()] = value.join(", ");
        }
        if (status >= 300 && status < 400 && !options.returnRedirect) {
          response.destroy();
          reject(new Error("external-redirect-blocked"));
          return;
        }
        const chunks: Buffer[] = [];
        let length = 0;
        response.on("data", (chunk: Buffer) => {
          length += chunk.byteLength;
          if (length > maxBodyBytes) {
            response.destroy();
            reject(new Error("external-response-too-large"));
          } else {
            chunks.push(chunk);
          }
        });
        response.once("error", reject);
        response.once("end", () => {
          resolve({
            status,
            ok: status >= 200 && status < 300,
            body: Buffer.concat(chunks, length),
            headers,
          });
        });
      },
    );
    handle.once("error", reject);
    handle.end(body || undefined);
  });
}

/** 고정 fetch로 JSON을 읽는다. 실패는 예외로 알린다. */
export async function pinnedPublicFetchJson(
  rawUrl: string,
  options: PinnedFetchOptions = {},
): Promise<{ readonly status: number; readonly ok: boolean; readonly json: unknown }> {
  const result = await pinnedPublicFetch(rawUrl, options);
  let json: unknown = null;
  if (result.body.byteLength > 0) {
    json = JSON.parse(result.body.toString("utf8")) as unknown;
  }
  return { status: result.status, ok: result.ok, json };
}
