import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

import { isPublicOutboundAddress, pinnedPublicLookup, resolvePublicOutboundAddress, type PublicOutboundAddress } from "../../platform/adapters/network/public-endpoint";

import { encodeScenarioRuntimeRequestBody } from "./studio-scenario-runtime-body";

export const SCENARIO_RUNTIME_MAX_JSON_BYTES = 2 * 1024 * 1024;
export function scenarioLoopbackHost(host: string): boolean {
  const hostname = host.toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}
export function scenarioPublicHost(host: string): boolean {
  const hostname = host.toLowerCase().replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
  return !!hostname && (isIP(hostname) ? isPublicOutboundAddress(hostname) : hostname !== "localhost" && !/\.(?:localhost|local|internal|lan|home|localdomain|test|invalid)$/u.test(hostname));
}
async function withinSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted(); let dispose = () => {};
  try { return await Promise.race([promise, new Promise<never>((_resolve, reject) => {
    const stop = () => reject(signal.reason); signal.addEventListener("abort", stop, { once: true }); dispose = () => signal.removeEventListener("abort", stop);
  })]); } finally { dispose(); }
}

/** 검증한 IP로 직접 연결해 DNS 재바인딩을 막으며 리다이렉트·압축·무제한 본문을 허용하지 않는다. */
export async function fetchScenarioRuntime(urlString: string, init: RequestInit = {}): Promise<Response> {
  const url = new URL(urlString); const signal = init.signal ?? AbortSignal.timeout(15_000);
  const hostname = url.hostname.replace(/^\[|\]$/gu, "").replace(/\.$/u, "");
  const local = scenarioLoopbackHost(hostname);
  if ((!local && (url.protocol !== "https:" || !scenarioPublicHost(hostname))) || (url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.hash) throw new Error("scenario-runtime-destination-invalid");
  const endpoint: PublicOutboundAddress = local ? { address: hostname === "::1" ? "::1" : "127.0.0.1", family: hostname === "::1" ? 6 : 4 } : await withinSignal(resolvePublicOutboundAddress(url), signal);
  signal.throwIfAborted();
  const { body, contentType } = await encodeScenarioRuntimeRequestBody(init, signal);
  const encodedHeaders = new Headers(init.headers);
  encodedHeaders.delete("content-length"); encodedHeaders.delete("transfer-encoding");
  if (contentType) encodedHeaders.set("content-type", contentType);
  const headers = Object.fromEntries(encodedHeaders.entries());
  return new Promise<Response>((resolve, reject) => {
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const handle = request(url, { method: init.method ?? "GET", agent: false, family: endpoint.family, lookup: pinnedPublicLookup(endpoint), servername: isIP(hostname) ? undefined : hostname, rejectUnauthorized: true, signal, maxHeaderSize: 16_384, headers: { ...headers, "Accept-Encoding": "identity", Connection: "close", ...(body ? { "Content-Length": String(Buffer.byteLength(body)) } : {}) } }, (response) => {
      const status = response.statusCode ?? 0;
      const declared = response.headers["content-length"];
      const rejectResponse = (code: string) => { response.destroy(); reject(new Error(code)); };
      if (status < 200 || status >= 300) { rejectResponse("scenario-runtime-http-rejected"); return; }
      if (response.headers["content-encoding"] && response.headers["content-encoding"] !== "identity") { rejectResponse("scenario-runtime-encoding-rejected"); return; }
      if (declared !== undefined && (!/^\d+$/u.test(declared) || Number(declared) > SCENARIO_RUNTIME_MAX_JSON_BYTES)) { rejectResponse("scenario-runtime-response-too-large"); return; }
      const chunks: Buffer[] = []; let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.byteLength;
        if (size > SCENARIO_RUNTIME_MAX_JSON_BYTES) rejectResponse("scenario-runtime-response-too-large"); else chunks.push(chunk);
      });
      response.once("error", reject); response.once("aborted", () => reject(new Error("scenario-runtime-response-incomplete")));
      response.once("end", () => {
        if (size > SCENARIO_RUNTIME_MAX_JSON_BYTES || (declared !== undefined && Number(declared) !== size)) { reject(new Error("scenario-runtime-response-incomplete")); return; }
        resolve(new Response([204, 205].includes(status) ? null : new Uint8Array(Buffer.concat(chunks, size)), { status, headers: { "Content-Type": "application/json" } }));
      });
    });
    handle.once("error", reject); handle.end(body);
  });
}

export async function readScenarioRuntimeJson(response: Response): Promise<unknown> {
  const declared = response.headers.get("content-length");
  if (declared !== null && (!/^\d+$/u.test(declared) || Number(declared) > SCENARIO_RUNTIME_MAX_JSON_BYTES)) {
    await response.body?.cancel(); throw new Error("scenario-runtime-response-too-large");
  }
  if (!response.body) throw new Error("scenario-runtime-response-empty");
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > SCENARIO_RUNTIME_MAX_JSON_BYTES) { await reader.cancel(); throw new Error("scenario-runtime-response-too-large"); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  if (declared !== null && Number(declared) !== size) throw new Error("scenario-runtime-response-incomplete");
  return JSON.parse(Buffer.concat(chunks, size).toString("utf8")) as unknown;
}
