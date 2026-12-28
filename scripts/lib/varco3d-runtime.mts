/**
 * VARCO 3D CLI 런타임 헬퍼 (환경변수 로드, 멀티파트 인코딩, HTTP 요청, NC OpenAPI 인증 점검, DCC 브리지 연동).
 */


import { randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { isPublicHttpsUrl } from "@toonstudio/contracts/public-https-url";

import { readImageDimensions } from "../studio-2d-asset-audit.mjs";

import {
  type DccBridgeName,
  type Varco3dApiProvider,
  VARCO3D_API_KEY_NAMES,
  VARCO3D_NC_KEY_NAMES,
  VARCO3D_STUDIO_KEY_NAMES,
  VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE,
  VARCO3D_DCC_BRIDGE_PLUGINS,
  VARCO3D_DCC_BRIDGES,
  VARCO3D_DEFAULT_MCP_URL,
  VARCO3D_DEFAULT_NC_OPENAPI_BASE,
  VARCO3D_DEFAULT_STUDIO_API_BASE,
  VARCO3D_MCP_SETUP_DOC_URL,
} from "./varco3d-catalog.mts";

export interface Varco3dResolvedConfig {
  readonly ncOpenApiBase: string;
  readonly apiBase: string;
  readonly mcpUrl: string;
  readonly apiKey: string;
  readonly apiKeyConfigured: boolean;
  readonly apiKeySource: string;
  readonly repoRoot: string;
  readonly homeDir: string;
}

export interface LoadConfigOptions {
  readonly provider?: Varco3dApiProvider | "none";
  readonly explicitNcOpenApiBase?: string;
  readonly explicitApiBase?: string;
  readonly explicitMcpUrl?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd?: string;
  readonly repoRoot?: string;
  readonly homeDir?: string;
}

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!existsSync(filePath)) return result;
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const line = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const rawVal = line.slice(eqIndex + 1).trim();
    result[key] =
      rawVal.length >= 2 &&
      ((rawVal.startsWith('"') && rawVal.endsWith('"')) ||
        (rawVal.startsWith("'") && rawVal.endsWith("'")))
        ? rawVal.slice(1, -1)
        : rawVal;
  }
  return result;
}

export function loadVarco3dConfig(options: LoadConfigOptions = {}): Varco3dResolvedConfig {
  const env = options.env ?? process.env;
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const homeDir = options.homeDir ?? homedir();
  const ncOpenApiBase = (
    options.explicitNcOpenApiBase ??
    env.NC_OPENAPI_BASE ??
    VARCO3D_DEFAULT_NC_OPENAPI_BASE
  ).replace(/\/+$/u, "");
  const apiBase = (
    options.explicitApiBase ??
    env.VARCO_3D_API_BASE ??
    VARCO3D_DEFAULT_STUDIO_API_BASE
  ).replace(/\/+$/u, "");
  const mcpUrl = (
    options.explicitMcpUrl ??
    env.VARCO_3D_MCP_URL ??
    VARCO3D_DEFAULT_MCP_URL
  ).replace(/\/+$/u, "");
  if (apiBase !== VARCO3D_DEFAULT_STUDIO_API_BASE ||
    ncOpenApiBase !== VARCO3D_DEFAULT_NC_OPENAPI_BASE || mcpUrl !== VARCO3D_DEFAULT_MCP_URL) {
    throw new Error("공식 VARCO 3D 주소를 사용하세요. 별도로 지정한 API·MCP 주소를 확인해 주세요.");
  }
  const common = { ncOpenApiBase, apiBase, mcpUrl, repoRoot, homeDir };
  const keyNames = options.provider === "none" ? []
    : options.provider === "studio" ? VARCO3D_STUDIO_KEY_NAMES
    : options.provider === "nc-openapi" ? VARCO3D_NC_KEY_NAMES : VARCO3D_API_KEY_NAMES;
  const readKey = (values: Readonly<Record<string, string | undefined>>, source: string) => {
    for (const name of keyNames) {
      const apiKey = values[name]?.trim();
      if (apiKey) return { ...common, apiKey, apiKeyConfigured: true, apiKeySource: `${source}:${name}` };
    }
    return undefined;
  };
  // MCP 인증은 각 공식 클라이언트가 맡는다. REST 사용 시 다른 앱의 로그인 정보는 읽지 않는다.
  return readKey(env, "env") ??
    (keyNames.length ? readKey(parseEnvFile(resolve(repoRoot, ".env.infrastructure.local")), "file:.env.infrastructure.local") : undefined) ??
    { ...common, apiKey: "", apiKeyConfigured: false, apiKeySource: "missing" };
}

export function requireApiKey(config: Varco3dResolvedConfig): string {
  if (!config.apiKeyConfigured || !config.apiKey) {
    throw new Error(
      "선택한 공급자의 키가 없습니다. 환경변수나 .env.infrastructure.local에 Studio용 VARCO_3D_API_KEY 또는 NC용 NC_OPENAPI_KEY를 등록하세요.",
    );
  }
  return config.apiKey;
}

export function inferImageMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".png") return "image/png";
  throw new Error(
    `지원하지 않는 이미지 확장자입니다 (${ext || "없음"}). PNG, JPEG, WebP 파일만 사용할 수 있습니다.`,
  );
}

export interface VarcoReference {
  readonly bytes: Buffer;
  readonly mimeType: string;
}

function hasStillWebpImage(bytes: Buffer): boolean {
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" ||
    bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let offset = 12;
  let frame = false;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    offset = start + size + (size % 2);
    if (offset > bytes.length || type === "ANIM" || type === "ANMF") return false;
    if (type === "VP8 " && size > 10 && bytes.readUIntBE(start + 3, 3) === 0x9d012a) frame = true;
    if (type === "VP8L" && size > 5 && bytes[start] === 0x2f) frame = true;
  }
  return frame && offset === bytes.length;
}

function matchesReferenceType(bytes: Buffer, mimeType: string): boolean {
  if (mimeType === "image/webp") return hasStillWebpImage(bytes);
  if (readImageDimensions(bytes).mediaType !== mimeType) return false;
  if (mimeType === "image/jpeg") {
    return bytes.includes(Buffer.from([0xff, 0xda])) && bytes.readUInt16BE(bytes.length - 2) === 0xffd9;
  }
  let hasData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    offset += length + 12;
    if (type === "IDAT" && length > 0) hasData = true;
    if (type === "IEND") return hasData && length === 0 && offset === bytes.length;
  }
  return false;
}

// 검증한 바이트를 그대로 전송한다. 제출 도중 원본이 바뀌어도 다른 파일을 다시 열지 않는다.
export function readVarcoReference(path: string): VarcoReference {
  let file: number | undefined;
  try {
    const mimeType = inferImageMimeType(path);
    file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = fstatSync(file);
    if (info.isFile() && info.size > 0 && info.size <= 10_000_000) {
      const bytes = Buffer.alloc(info.size);
      if (readSync(file, bytes, 0, info.size, 0) === info.size && matchesReferenceType(bytes, mimeType)) {
        return { bytes, mimeType };
      }
    }
  } catch {
    // 파일 시스템 오류에는 사용자 경로가 들어갈 수 있어 아래에서 같은 안내로 처리한다.
  } finally {
    if (file !== undefined) closeSync(file);
  }
  throw new Error("참고 사진의 형식과 크기를 확인하세요. 10MB 이내의 PNG·JPEG·WebP 파일만 지원합니다.");
}

export function encodeMultipartFormData(
  fields: Readonly<Record<string, string>>,
  files: Readonly<Record<string, string | VarcoReference>>,
  boundarySeed = randomUUID().replace(/-/gu, ""),
): { readonly body: Buffer; readonly contentType: string; readonly boundary: string } {
  const boundary = `----Varco3DFormBoundary${boundarySeed}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        "utf8",
      ),
    );
  }
  for (const [fieldName, input] of Object.entries(files)) {
    const { bytes, mimeType } = typeof input === "string" ? readVarcoReference(input) : input;
    const extension = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="reference.${extension}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
        "utf8",
      ),
      bytes,
      Buffer.from("\r\n", "utf8"),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
    boundary,
  };
}

export function validatePolygonCount(
  rawCount: string | undefined,
  provider: Varco3dApiProvider = "studio",
  topology: "tri" | "quad" = "tri",
): number {
  const maxAllowed = provider === "nc-openapi" ? 300_000 : topology === "quad" ? 100_000 : 3_000_000;
  const defaultCount = provider === "nc-openapi" ? 300_000 : topology === "quad" ? 100_000 : 500_000;
  if (rawCount === undefined) return defaultCount;
  const parsed = Number(rawCount);
  if (!/^\d+$/u.test(rawCount) || !Number.isSafeInteger(parsed) || parsed < 1_000 || parsed > maxAllowed) {
    throw new Error(
      `polygonCount 값(${rawCount})이 유효하지 않습니다. ${provider} 기준 1000 이상 ${maxAllowed} 이하의 정수를 지정하세요.`,
    );
  }
  return parsed;
}

export function inspectMcpSetup(config: Varco3dResolvedConfig): Record<string, unknown> {
  const antigravityConfigPath = resolve(config.homeDir, ".gemini/config/mcp_config.json");
  let antigravityRegistered = false;
  if (existsSync(antigravityConfigPath)) {
    try {
      const parsed = JSON.parse(readFileSync(antigravityConfigPath, "utf8")) as {
        mcpServers?: Record<string, { url?: string }>;
      };
      antigravityRegistered = parsed.mcpServers?.["varco-3d"]?.url === config.mcpUrl;
    } catch {
      antigravityRegistered = false;
    }
  }
  const claudeDesktopConfigPath = resolve(
    config.homeDir,
    "Library/Application Support/Claude/claude_desktop_config.json",
  );
  let claudeDesktopRegistered = false;
  if (existsSync(claudeDesktopConfigPath)) {
    try {
      const parsed = JSON.parse(readFileSync(claudeDesktopConfigPath, "utf8")) as {
        mcpServers?: Record<string, { command?: string; args?: readonly string[] }>;
      };
      const entry = parsed.mcpServers?.["varco-3d"];
      claudeDesktopRegistered = Boolean(entry && Array.isArray(entry.args) && entry.args.includes(config.mcpUrl));
    } catch {
      claudeDesktopRegistered = false;
    }
  }
  const blenderAddonPath = resolve(
    config.homeDir,
    "Library/Application Support/Blender/5.2/extensions/user_default/varco3d_bridge_for_blender/__init__.py",
  );
  const localCliBinaryPath = resolve(config.homeDir, ".local/bin/varco3d");
  return {
    endpoint: config.mcpUrl,
    setupDocUrl: VARCO3D_MCP_SETUP_DOC_URL,
    antigravityConfigPath,
    antigravityRegistered,
    claudeDesktopConfigPath,
    claudeDesktopRegistered,
    blenderAddonPath,
    blenderAddonInstalled: existsSync(blenderAddonPath),
    localCliBinaryPath,
    localCliInstalled: existsSync(localCliBinaryPath),
    claudeDesktopAppConnector: VARCO3D_CLAUDE_APP_CONNECTOR_GUIDE,
    commands: {
      antigravity: "pnpm run varco3d -- mcp-setup --target antigravity --write",
      claudeDesktop: "pnpm run varco3d -- mcp-setup --target claude-desktop --write",
      claudeDesktopApp: "pnpm run varco3d -- mcp-setup --target claude-app",
      claude: `claude mcp add --transport http varco-3d ${config.mcpUrl}`,
      codex: `codex mcp add varco-3d --url ${config.mcpUrl} --oauth-resource ${config.mcpUrl} && codex mcp login varco-3d`,
    },
  };
}

export function writeAntigravityMcpConfig(
  config: Varco3dResolvedConfig,
): Record<string, unknown> {
  const targetPath = resolve(config.homeDir, ".gemini/config/mcp_config.json");
  mkdirSync(dirname(targetPath), { recursive: true });
  let rootObj: Record<string, unknown> = {};
  if (existsSync(targetPath)) {
    const raw = readFileSync(targetPath, "utf8").trim();
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        rootObj = { ...(parsed as Record<string, unknown>) };
      }
    }
  }
  const existingServers =
    rootObj.mcpServers &&
    typeof rootObj.mcpServers === "object" &&
    !Array.isArray(rootObj.mcpServers)
      ? { ...(rootObj.mcpServers as Record<string, unknown>) }
      : {};
  existingServers["varco-3d"] = { url: config.mcpUrl };
  rootObj.mcpServers = existingServers;
  writeFileSync(targetPath, `${JSON.stringify(rootObj, null, 2)}\n`, "utf8");
  return { updated: true, path: targetPath, url: config.mcpUrl };
}

export function writeClaudeDesktopMcpConfig(
  config: Varco3dResolvedConfig,
): Record<string, unknown> {
  const targetPath = resolve(
    config.homeDir,
    "Library/Application Support/Claude/claude_desktop_config.json",
  );
  mkdirSync(dirname(targetPath), { recursive: true });
  let rootObj: Record<string, unknown> = {};
  if (existsSync(targetPath)) {
    const raw = readFileSync(targetPath, "utf8").trim();
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        rootObj = { ...(parsed as Record<string, unknown>) };
      }
    }
  }
  const existingServers =
    rootObj.mcpServers &&
    typeof rootObj.mcpServers === "object" &&
    !Array.isArray(rootObj.mcpServers)
      ? { ...(rootObj.mcpServers as Record<string, unknown>) }
      : {};
  existingServers["varco-3d"] = {
    command: "npx",
    args: ["-y", "mcp-remote", config.mcpUrl],
  };
  rootObj.mcpServers = existingServers;
  writeFileSync(targetPath, `${JSON.stringify(rootObj, null, 2)}\n`, "utf8");
  return { updated: true, path: targetPath, url: config.mcpUrl };
}

export async function probeDccBridges(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 500,
): Promise<
  Record<
    DccBridgeName,
    {
      port: number;
      connected: boolean;
      statusCode?: number;
      pluginDownloadUrl: string;
      guideBlogUrl: string;
    }
  >
> {
  const entries = await Promise.all(
    (Object.entries(VARCO3D_DCC_BRIDGES) as [DccBridgeName, number][]).map(
      async ([name, port]) => {
        const pluginMeta = VARCO3D_DCC_BRIDGE_PLUGINS[name];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const resp = await fetchImpl(`http://127.0.0.1:${port}/status`, {
            method: "GET",
            signal: controller.signal,
          });
          return [
            name,
            {
              port,
              connected: resp.status === 200,
              statusCode: resp.status,
              pluginDownloadUrl: pluginMeta.pluginDownloadUrl,
              guideBlogUrl: pluginMeta.guideBlogUrl,
            },
          ] as const;
        } catch {
          return [
            name,
            {
              port,
              connected: false,
              pluginDownloadUrl: pluginMeta.pluginDownloadUrl,
              guideBlogUrl: pluginMeta.guideBlogUrl,
            },
          ] as const;
        } finally {
          clearTimeout(timer);
        }
      },
    ),
  );
  return Object.fromEntries(entries) as Record<
    DccBridgeName,
    {
      port: number;
      connected: boolean;
      statusCode?: number;
      pluginDownloadUrl: string;
      guideBlogUrl: string;
    }
  >;
}

export interface Varco3dResponse {
  readonly statusCode: number;
  readonly payload: Record<string, unknown>;
}

class VarcoTransportError extends Error {}

async function responseBytes(response: Response, maximum: number, signal: AbortSignal): Promise<Buffer> {
  const overflow = () => new VarcoTransportError("VARCO 3D 응답 크기가 허용 한도를 넘었습니다.");
  if (Number(response.headers.get("content-length")) > maximum) {
    void response.body?.cancel().catch(() => undefined);
    throw overflow();
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    signal.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > maximum) throw overflow();
      if (value.byteLength) chunks.push(value);
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

async function requestBytes(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  format: "json" | "studio-model" | "nc-model",
  timeoutMs = 60_000,
): Promise<{ readonly statusCode: number; readonly bytes: Buffer }> {
  const signal = AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, 60_000)));
  try {
    const options = { signal, redirect: "manual" } as const;
    let response = await fetchImpl(url, { ...init, ...options });
    if (format === "studio-model" && response.status === 302 && !response.redirected) {
      void response.body?.cancel().catch(() => undefined);
      const location = response.headers.get("location");
      if (!isPublicHttpsUrl(location)) throw new VarcoTransportError("공개 HTTPS 모델 파일 주소를 확인할 수 없습니다.");
      const target = new URL(location);
      if (target.origin === new URL(url).origin && target.pathname.startsWith("/api/rest/v1/tasks/")) {
        throw new VarcoTransportError("작업 요청 주소로 다시 이동할 수 없습니다.");
      }
      // CDN에는 Studio의 인증 정보를 전달하지 않는다.
      signal.throwIfAborted();
      response = await fetchImpl(location, { ...options, method: "GET" });
    }
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      void response.body?.cancel().catch(() => undefined);
      throw new VarcoTransportError("허용되지 않은 VARCO 3D 리디렉션을 거부했습니다.");
    }
    const bytes = await responseBytes(response, format === "json" || !response.ok ? 4 * 1024 * 1024 : 100 * 1024 * 1024, signal);
    return { statusCode: response.status, bytes };
  } catch (error) {
    if (error instanceof VarcoTransportError && !signal.aborted) throw error;
    // 원격 오류 본문과 서명된 다운로드 주소는 예외 체인에도 남기지 않는다.
    const cause = signal.aborted ? "timeout" : error instanceof TypeError ? "network" : "response";
    throw new VarcoTransportError(signal.aborted
      ? "VARCO 3D 응답 시간이 초과되었습니다. 기존 작업 상태를 확인하세요."
      : "VARCO 3D에 연결할 수 없습니다. 중복 제출 전에 기존 작업 상태를 확인하세요.", { cause });
  }
}

export async function requestVarco3dJson(
  url: string,
  init: {
    readonly method: "GET" | "POST";
    readonly apiKey?: string;
    readonly authHeaderName?: "Authorization" | "OPENAPI_KEY";
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: BodyInit;
    readonly timeoutMs?: number;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<Varco3dResponse> {
  const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
  if (init.apiKey) {
    const studio = init.authHeaderName === "Authorization";
    const base = studio ? VARCO3D_DEFAULT_STUDIO_API_BASE : VARCO3D_DEFAULT_NC_OPENAPI_BASE;
    if (!url.startsWith(`${base}/`)) throw new Error("공식 API 주소를 확인해 주세요.");
    if (studio) headers.Authorization = `Bearer ${init.apiKey}`;
    else headers.OPENAPI_KEY = init.apiKey;
  }
  const { statusCode, bytes } = await requestBytes(
    url, { method: init.method, headers, body: init.body }, fetchImpl, "json", init.timeoutMs,
  );
  let result: unknown;
  try {
    result = JSON.parse(bytes.toString("utf8"), (_key, value: unknown) =>
      init.apiKey && typeof value === "string" && (value === init.apiKey || value.includes(`Bearer ${init.apiKey}`))
        ? null : value);
  } catch {
    result = null;
  }
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    if (statusCode >= 400) return { statusCode, payload: {} };
    throw new Error("VARCO 3D의 JSON 응답 형식이 올바르지 않습니다.");
  }
  return { statusCode, payload: result as Record<string, unknown> };
}

export function validatedTaskId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,240}$/u.test(value)) {
    throw new Error("VARCO 3D 작업 번호가 올바르지 않습니다. 작업 번호를 다시 확인하세요.");
  }
  return value;
}

export function taskSummary({ statusCode, payload }: Varco3dResponse): Record<string, unknown> {
  // 서명된 URL, 사용자 정보, 공급자가 보낸 오류 원문은 CLI 출력에 넣지 않는다.
  const summary: Record<string, unknown> = { statusCode };
  if (statusCode >= 400) return { ...summary, error: "VARCO 3D 요청이 거절되었습니다. 인증과 이용 한도를 확인하세요." };
  for (const key of ["id", "requestId", "taskId", "status", "type", "progress"] as const) {
    const value = payload[key];
    if ((typeof value === "string" && /^[A-Za-z0-9_-]{1,240}$/u.test(value)) ||
      (key === "progress" && typeof value === "number" && Number.isFinite(value))) summary[key] = value;
  }
  return summary;
}

export async function queryVarco3dTask(
  config: Varco3dResolvedConfig,
  provider: Varco3dApiProvider,
  id: string,
  fetchImpl: typeof fetch,
  timeoutMs?: number,
): Promise<Varco3dResponse> {
  const task = validatedTaskId(id);
  const studio = provider === "studio";
  const response = await requestVarco3dJson(
    studio ? `${config.apiBase}/tasks/${task}` : `${config.ncOpenApiBase}/inference/result/${task}`,
    { method: "GET", apiKey: requireApiKey(config), authHeaderName: studio ? "Authorization" : "OPENAPI_KEY", timeoutMs },
    fetchImpl,
  );
  if (studio && response.statusCode < 400) {
    const { status, id: returnedId } = response.payload;
    if (returnedId !== task || typeof status !== "string" ||
      !["PENDING", "IN_PROGRESS", "COMPLETED", "FAILED", "CANCELLED", "DELETED"].includes(status)) {
      throw new Error("VARCO Studio 작업 번호나 상태가 올바르지 않습니다.");
    }
  }
  return response;
}

export async function downloadVarco3dGlb(
  config: Varco3dResolvedConfig,
  provider: Varco3dApiProvider,
  taskId: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<Buffer> {
  const studio = provider === "studio";
  if (studio && (payload.id !== taskId || payload.status !== "COMPLETED")) {
    throw new Error("생성이 완료된 Studio 작업만 다운로드할 수 있습니다.");
  }
  const url = studio
    ? `${config.apiBase}/tasks/${validatedTaskId(taskId)}/model?format=glb&pivotToBottom=true`
    : payload.glbUrl ?? payload.model_url;
  if (!isPublicHttpsUrl(url) || (studio && config.apiBase !== VARCO3D_DEFAULT_STUDIO_API_BASE)) {
    throw new VarcoTransportError("공개 HTTPS 모델 파일 주소를 확인할 수 없습니다.");
  }
  const { statusCode, bytes } = await requestBytes(url, {
    method: "GET",
    ...(studio ? { headers: { Authorization: `Bearer ${requireApiKey(config)}`, "Accept-Encoding": "gzip" } } : {}),
  }, fetchImpl, studio ? "studio-model" : "nc-model");
  if (statusCode !== 200) throw new Error(`GLB 다운로드에 실패했습니다 (HTTP ${statusCode}).`);
  return verifiedStudioGlb(bytes);
}

/** 자동 압축 해제된 수신 본문과 로컬 복구 원본에 같은 GLB 길이·청크 검사를 적용한다. */
export function verifiedStudioGlb(bytes: Buffer): Buffer {
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.byteLength) {
    throw new Error("다운로드한 GLB 파일이 손상되었습니다. 기존 작업 상태를 확인하세요.");
  }
  for (let offset = 12; offset < bytes.length; ) {
    if (offset + 8 > bytes.length) throw new Error("GLB 청크 헤더가 잘렸습니다.");
    const length = bytes.readUInt32LE(offset);
    if (length % 4 !== 0 || length + offset + 8 > bytes.length
      || (offset === 12 && (!length || bytes.readUInt32LE(offset + 4) !== 0x4e4f534a))) {
      throw new Error("GLB 청크를 확인할 수 없습니다.");
    }
    offset += length + 8;
  }
  return bytes;
}

export async function submitNcImage(
  config: Varco3dResolvedConfig,
  fields: Readonly<Record<string, string>>,
  image: VarcoReference,
  fetchImpl: typeof fetch,
): Promise<Varco3dResponse> {
  const apiKey = requireApiKey(config);
  const multipart = encodeMultipartFormData(fields, { image });
  const result = await requestVarco3dJson(`${config.ncOpenApiBase}/3d/varco/v1/image-to-3d`, {
    method: "POST", apiKey, authHeaderName: "OPENAPI_KEY",
    headers: { "Content-Type": multipart.contentType }, body: new Uint8Array(multipart.body),
  }, fetchImpl);
  if (result.statusCode < 400) validatedTaskId(result.payload.requestId ?? result.payload.taskId);
  return result;
}

export interface StudioMeshSpec {
  readonly images: Readonly<Record<string, Uint8Array>>;
  readonly topology: "tri" | "quad";
  readonly polygonCount: number;
  readonly noTexture?: boolean;
  readonly useTPoseEdit?: boolean;
  readonly usePbrTexture?: boolean;
  readonly textureSize?: number;
  readonly skipBackgroundRemoval?: boolean;
}

export function studioMeshPlan(spec: StudioMeshSpec) {
  const views = Object.keys(spec.images);
  if (!["front", "front,back", "front,back,left", "front,back,right", "front,back,left,right"].includes(views.join(","))) {
    throw new Error("정면과 뒷면을 먼저 지정하고 왼쪽과 오른쪽 사진을 방향별로 한 장씩 추가해 주세요.");
  }
  let total = 0;
  for (const image of Object.values(spec.images)) {
    if (!image.byteLength || image.byteLength > 10_000_000) throw new Error("사진은 한 장당 10MB 이내여야 합니다.");
    total += image.byteLength;
  }
  if (total > 10 * 1024 * 1024) throw new Error("참조 사진 합계는 10MiB 이내여야 합니다.");
  if (spec.textureSize !== undefined && ![1024, 2048, 4096].includes(spec.textureSize)) {
    throw new Error("--texture-size는 1024, 2048, 4096 중 하나를 지정하세요.");
  }
  if (spec.noTexture && (spec.usePbrTexture || spec.textureSize !== undefined)) {
    throw new Error("--no-texture에는 --pbr 또는 --texture-size를 함께 지정할 수 없습니다.");
  }
  const polygonCount = validatePolygonCount(String(spec.polygonCount), "studio", spec.topology);
  return {
    url: `${VARCO3D_DEFAULT_STUDIO_API_BASE}/tasks/${spec.noTexture ? "generate-mesh" : "generate-textured-mesh"}`,
    uploadUrl: `${VARCO3D_DEFAULT_STUDIO_API_BASE}/uploads`,
    views,
    body: {
      workspace: "personal",
      topology: spec.topology,
      polygonCount,
      useTPoseEdit: Boolean(spec.useTPoseEdit),
      skipBackgroundRemoval: Boolean(spec.skipBackgroundRemoval),
      ...(!spec.noTexture ? { usePbrTexture: Boolean(spec.usePbrTexture), textureSize: spec.textureSize ?? null } : {}),
    },
    ...(polygonCount > 2_000_000 ? { warning: "웹 작업실의 생성 상한인 200만 면을 초과합니다." } : {}),
  };
}

export async function postStudioTask(
  config: Varco3dResolvedConfig,
  url: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<Varco3dResponse> {
  const result = await requestVarco3dJson(url, {
    method: "POST",
    apiKey: requireApiKey(config),
    authHeaderName: "Authorization",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, fetchImpl);
  if (result.statusCode < 400) validatedTaskId(result.payload.id);
  return result;
}

export async function submitStudioMesh(
  config: Varco3dResolvedConfig,
  spec: StudioMeshSpec,
  fetchImpl: typeof fetch,
): Promise<Varco3dResponse> {
  const plan = studioMeshPlan(spec);
  const images: Record<string, string> = {};
  const apiKey = requireApiKey(config);
  for (const view of plan.views) {
    const response = await requestVarco3dJson(plan.uploadUrl, {
      method: "POST",
      apiKey,
      authHeaderName: "Authorization",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array(spec.images[view]!),
    }, fetchImpl);
    if (response.statusCode >= 400) return response;
    const url = response.payload.url;
    const path = typeof url === "string"
      ? /^(?:https:\/\/3d\.varco\.ai)?(\/api\/objects\/[0-9a-f]{32}\.(?:png|jpe?g|webp))$/u.exec(url)?.[1]
      : undefined;
    if (!path) throw new Error("VARCO Studio가 반환한 사진 저장 경로가 올바르지 않습니다.");
    images[view] = path;
  }
  return postStudioTask(config, plan.url, { ...plan.body, images }, fetchImpl);
}

export async function probeNcOpenApiAuth(
  config: Varco3dResolvedConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly exitCode: number; readonly output: Record<string, unknown> }> {
  if (!config.apiKeyConfigured || !config.apiKey) {
    return {
      exitCode: 1,
      output: {
        endpoint: config.ncOpenApiBase,
        header: "OPENAPI_KEY",
        authenticated: false,
        reason: "missing_api_key",
      },
    };
  }
  const probeUrl = `${config.ncOpenApiBase}/inference/result/00000000-0000-0000-0000-000000000000`;
  const { statusCode, payload } = await requestVarco3dJson(
    probeUrl,
    {
      method: "GET",
      apiKey: config.apiKey,
      authHeaderName: "OPENAPI_KEY",
    },
    fetchImpl,
  );
  const authenticated =
    (statusCode === 200 || statusCode === 404) && payload.message !== "Unauthorized";
  return {
    exitCode: authenticated ? 0 : 1,
    output: {
      endpoint: config.ncOpenApiBase,
      header: "OPENAPI_KEY",
      authenticated,
      probeStatusCode: statusCode,
      apiKeySource: config.apiKeySource,
    },
  };
}
