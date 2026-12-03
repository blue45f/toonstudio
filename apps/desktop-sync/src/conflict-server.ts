import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";

import {
  applyDesktopSyncConflictDecisions,
  buildDesktopSyncConflictReport,
  DesktopSyncConflictResolutionError,
} from "./conflict-resolution.js";
import { CONFLICT_RESOLVER_SCRIPT } from "./conflict-resolver-script.js";
import { FileSystemDesktopSyncRemote } from "./filesystem-remote.js";
import { resolveSyncPath } from "./path-policy.js";
import { sha256File } from "./scanner.js";

import type {
  DesktopSyncConflictDecision,
  DesktopSyncConflictReport,
  DesktopSyncConflictResolutionResult,
} from "./conflict-resolution.js";
import type {
  DesktopSyncCycleOptions,
  DesktopSyncRemote,
} from "./runtime.js";

const LOOPBACK_HOST = "127.0.0.1";
const MAXIMUM_REQUEST_BYTES = 64 * 1024;
const MAXIMUM_PREVIEW_BYTES = 25 * 1024 * 1024;
const PREVIEW_MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
});

const CONFLICT_RESOLVER_CSS = `
:root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;--canvas:oklch(0.145 0.014 265);--panel:oklch(0.185 0.016 265);--card:oklch(0.215 0.018 265);--line:oklch(0.32 0.025 265);--fg:oklch(0.96 0.008 265);--fg-2:oklch(0.78 0.018 265);--accent:oklch(0.72 0.14 265);--accent-soft:oklch(0.26 0.055 265);--danger:oklch(0.76 0.14 18);background:var(--canvas);color:var(--fg)}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 20% 0,oklch(0.28 0.07 265 / .55) 0,transparent 34rem),linear-gradient(145deg,var(--canvas),oklch(0.17 0.018 265))}button,input{font:inherit}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.shell{width:min(1180px,calc(100% - 2rem));margin:0 auto;padding:2rem 0 4rem}.hero{display:flex;gap:1rem;align-items:flex-start;justify-content:space-between;margin-bottom:1.25rem}.eyebrow{margin:0 0 .45rem;color:var(--accent);font-weight:800;font-size:.74rem;letter-spacing:.12em;text-transform:uppercase}.hero h1{margin:0;font-size:clamp(1.55rem,4vw,2.5rem)}.hero p{max-width:50rem;color:var(--fg-2);line-height:1.65}.badge{white-space:nowrap;border:1px solid var(--line);border-radius:999px;padding:.55rem .8rem;background:var(--panel);color:var(--fg);font-weight:750}.notice,.conflict,.result{border:1px solid var(--line);border-radius:1rem;background:oklch(0.185 0.016 265 / .92);box-shadow:0 1.2rem 3rem oklch(0 0 0 / .24)}.notice{padding:1rem 1.1rem;margin-bottom:1rem;color:var(--fg-2)}.conflict{padding:1rem;margin:1rem 0}.conflict-head{display:flex;gap:.75rem;align-items:start;justify-content:space-between}.path{font-weight:850;overflow-wrap:anywhere}.reason{margin-top:.25rem;color:var(--fg-2);font-size:.85rem}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.85rem;margin-top:1rem}.side{border:1px solid var(--line);border-radius:.85rem;padding:.9rem;background:var(--card)}.side h3{margin:0 0 .6rem;font-size:.9rem}.meta{display:grid;grid-template-columns:max-content 1fr;gap:.35rem .65rem;margin:0;font-size:.8rem}.meta dt{color:var(--fg-2)}.meta dd{margin:0;text-align:right;overflow-wrap:anywhere}.preview{width:100%;max-height:18rem;object-fit:contain;margin-top:.8rem;border-radius:.7rem;background:oklch(0.11 0.01 265)}.preview-button{margin-top:.75rem;width:100%;min-height:2.75rem;border:1px solid var(--line);border-radius:.65rem;background:var(--panel);color:var(--fg);font-weight:750;cursor:pointer}.choices{display:grid;gap:.55rem;margin-top:1rem}.choice{display:flex;gap:.7rem;align-items:flex-start;min-height:2.75rem;border:1px solid var(--line);border-radius:.75rem;padding:.75rem;cursor:pointer;background:var(--panel)}.choice:has(input:checked){border-color:var(--accent);background:var(--accent-soft)}.choice strong{display:block}.choice span span{display:block;margin-top:.18rem;color:var(--fg-2);font-size:.78rem;line-height:1.45}.footer{position:sticky;bottom:0;margin-top:1rem;padding:1rem;border:1px solid var(--line);border-radius:1rem;background:oklch(0.145 0.014 265 / .96);backdrop-filter:blur(16px)}.confirm{display:flex;gap:.65rem;align-items:flex-start;min-height:2.75rem;color:var(--fg-2);line-height:1.5}.apply{margin-top:.85rem;width:100%;min-height:3rem;border:0;border-radius:.8rem;background:linear-gradient(135deg,var(--accent),oklch(0.68 0.16 292));color:var(--canvas);font-weight:900;cursor:pointer}.apply:disabled{cursor:not-allowed;filter:grayscale(.6);opacity:.55}.status{min-height:1.5rem;margin:.65rem 0 0;color:var(--fg-2)}.status.error{color:var(--danger)}.result{padding:1rem;margin-top:1rem}.hidden{display:none}@media(max-width:760px){.grid{grid-template-columns:1fr}.hero{display:block}.badge{display:inline-block;margin-top:.5rem}.shell{width:min(100% - 1rem,1180px);padding-top:1rem}}
.receipt-list{display:grid;gap:.75rem;margin:1rem 0 0;padding:0;list-style:none}
.receipt-list .meta dd{min-width:0;text-align:start}
.receipt-list .meta{grid-template-columns:minmax(0,9rem) minmax(0,1fr)}
.scope{margin:0 0 .8rem;padding-bottom:.8rem;border-bottom:1px solid var(--line)}
.scope h2{margin:0 0 .45rem;color:var(--fg);font-size:.95rem}
.scope .meta dd{text-align:start;min-width:0}
.notice p{margin:0;line-height:1.6}
@media(max-width:480px){.receipt-list .meta{grid-template-columns:1fr}.receipt-list .meta dd{margin-bottom:.45rem}}
`;

function contentSecurityPolicy(): string {
  const scriptHash = createHash("sha256")
    .update(CONFLICT_RESOLVER_SCRIPT)
    .digest("base64");
  const styleHash = createHash("sha256")
    .update(CONFLICT_RESOLVER_CSS)
    .digest("base64");
  return [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}'`,
    `style-src 'sha256-${styleHash}'`,
    "connect-src 'self'",
    "img-src blob: data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function resolverHtml(): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>ToonStudio 동기화 충돌 해결</title><style>${CONFLICT_RESOLVER_CSS}</style></head><body><main class="shell">
    <header class="hero"><div><p class="eyebrow">ToonStudio Desktop Sync</p><h1>파일 충돌 해결</h1><p>이 기기와 동기화 대상의 파일을 비교합니다. 덮어쓰거나 삭제될 원본은 적용 전에 백업하고 SHA-256으로 검증합니다.</p></div><span class="badge"><span id="count">…</span>개 충돌</span></header>
    <section class="notice"><section id="folder-scope" class="scope hidden" aria-labelledby="folder-scope-title"><h2 id="folder-scope-title">동기화 범위</h2><dl id="folder-paths" class="meta"></dl></section><p>백업은 이 기기 폴더의 <code>.toonstudio/conflicts/backups</code>에 저장합니다.</p></section>
    <div id="conflicts"></div>
    <section id="footer" class="footer"><label class="confirm"><input id="confirm" type="checkbox"><span>파일별로 선택한 결과와 백업 위치를 확인했습니다.</span></label><button id="apply" class="apply" type="button" disabled>백업 후 충돌 해결 적용</button><p id="status" class="status" role="status">충돌 정보를 불러오는 중…</p></section>
    </main><script>${CONFLICT_RESOLVER_SCRIPT}</script></body></html>`;
}

function securityHeaders(contentType: string): Record<string, string> {
  return {
    "Cache-Control": "no-store, max-age=0",
    "Content-Security-Policy": contentSecurityPolicy(),
    "Content-Type": contentType,
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  };
}

function safeErrorCode(error: unknown): string {
  if (error instanceof DesktopSyncConflictResolutionError) {
    switch (error.code) {
      case "decision-invalid": return "decision-invalid";
      case "decision-missing": return "decision-missing";
      case "integrity": return "integrity";
      case "no-conflicts": return "no-conflicts";
      case "stale-report": return "stale-report";
      case "unresolved-after-apply": return "unresolved-after-apply";
    }
  }
  if (error instanceof DesktopConflictServerError) {
    switch (error.code) {
      case "invalid-json": return "invalid-json";
      case "invalid-request": return "invalid-request";
      case "preview-not-found": return "preview-not-found";
      case "preview-stale": return "preview-stale";
      case "preview-too-large": return "preview-too-large";
      case "preview-unsupported": return "preview-unsupported";
      case "request-too-large": return "request-too-large";
    }
  }
  if (typeof error === "object" && error !== null && "code" in error
    && (error.code === "EACCES" || error.code === "EPERM" || error.code === "EROFS")) {
    return "folder-access-denied";
  }
  return "conflict-resolution-failed";
}

function jsonResponse(
  response: import("node:http").ServerResponse,
  status: number,
  value: unknown,
): void {
  response.writeHead(status, securityHeaders("application/json; charset=utf-8"));
  response.end(`${JSON.stringify(value)}\n`);
}

function textResponse(
  response: import("node:http").ServerResponse,
  status: number,
  value: string,
): void {
  response.writeHead(status, securityHeaders("text/plain; charset=utf-8"));
  response.end(value);
}

async function readJsonBody(
  request: import("node:http").IncomingMessage,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > MAXIMUM_REQUEST_BYTES) {
      throw new DesktopConflictServerError("request-too-large");
    }
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    throw new DesktopConflictServerError("invalid-json", { cause: error });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseApplyBody(
  value: unknown,
  report: DesktopSyncConflictReport,
): readonly DesktopSyncConflictDecision[] {
  if (!isRecord(value) || value.reportId !== report.reportId || !Array.isArray(value.decisions)) {
    throw new DesktopConflictServerError("invalid-request");
  }
  return value.decisions.map((candidate) => {
    if (
      !isRecord(candidate)
      || typeof candidate.conflictId !== "string"
      || typeof candidate.resolution !== "string"
    ) {
      throw new DesktopConflictServerError("invalid-request");
    }
    return {
      conflictId: candidate.conflictId,
      resolution: candidate.resolution,
    } as DesktopSyncConflictDecision;
  });
}

function timingSafeTokenMatch(expected: string, actual: string | undefined): boolean {
  if (!actual) return false;
  const expectedDigest = createHash("sha256").update(expected).digest();
  const actualDigest = createHash("sha256").update(actual).digest();
  return expectedDigest.equals(actualDigest);
}

function findConflict(
  report: DesktopSyncConflictReport,
  id: string | null,
) {
  return report.conflicts.find((conflict) => conflict.id === id) ?? null;
}

async function previewBytes(input: {
  readonly root: string;
  readonly remote: DesktopSyncRemote;
  readonly report: DesktopSyncConflictReport;
  readonly conflictId: string | null;
  readonly side: string | null;
  readonly previewDirectory: string;
}): Promise<{ readonly bytes: Uint8Array; readonly mime: string }> {
  const conflict = findConflict(input.report, input.conflictId);
  if (!conflict || (input.side !== "local" && input.side !== "remote")) {
    throw new DesktopConflictServerError("preview-not-found");
  }
  const extension = extname(conflict.relativePath).toLowerCase();
  const mime = PREVIEW_MIME_TYPES[extension];
  if (!mime) throw new DesktopConflictServerError("preview-unsupported");
  const selected = conflict[input.side];
  if (!selected.exists || selected.sha256 === null || selected.size === null) {
    throw new DesktopConflictServerError("preview-not-found");
  }
  if (selected.size > MAXIMUM_PREVIEW_BYTES) {
    throw new DesktopConflictServerError("preview-too-large");
  }

  if (input.side === "local") {
    const absolutePath = resolveSyncPath(input.root, conflict.relativePath);
    const hash = await sha256File(absolutePath);
    const bytes = new Uint8Array(await readFile(absolutePath));
    if (hash !== selected.sha256 || bytes.byteLength !== selected.size) {
      throw new DesktopConflictServerError("preview-stale");
    }
    return { bytes, mime };
  }

  const remoteSnapshot = {
    relativePath: conflict.relativePath,
    sha256: selected.sha256,
    size: selected.size,
    version: selected.version ?? "",
  };
  if (!remoteSnapshot.version) throw new DesktopConflictServerError("preview-stale");
  await mkdir(input.previewDirectory, { recursive: true, mode: 0o700 });
  const temporary = join(
    input.previewDirectory,
    `${conflict.id}${extension}.${randomUUID()}.preview`,
  );
  try {
    await input.remote.downloadFile({
      remote: remoteSnapshot,
      temporaryAbsolutePath: temporary,
    });
    const bytes = new Uint8Array(await readFile(temporary));
    const hash = await sha256File(temporary);
    if (
      bytes.byteLength !== remoteSnapshot.size
      || hash !== remoteSnapshot.sha256
    ) {
      throw new DesktopConflictServerError("preview-stale");
    }
    return { bytes, mime };
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

export class DesktopConflictServerError extends Error {
  constructor(
    readonly code:
      | "invalid-json"
      | "invalid-request"
      | "preview-not-found"
      | "preview-stale"
      | "preview-too-large"
      | "preview-unsupported"
      | "request-too-large",
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "DesktopConflictServerError";
  }
}

export interface DesktopSyncConflictServer {
  readonly origin: string;
  readonly url: string;
  readonly token: string;
  readonly report: DesktopSyncConflictReport;
  readonly completion: Promise<DesktopSyncConflictResolutionResult | null>;
  close(): Promise<void>;
}

export interface StartDesktopSyncConflictServerOptions extends DesktopSyncCycleOptions {
  readonly remoteLabel: string;
  readonly targetKind?: "filesystem" | "cloud";
  readonly port?: number;
  readonly token?: string;
}

export async function startDesktopSyncConflictServer(
  configuredRoot: string,
  remote: DesktopSyncRemote,
  options: StartDesktopSyncConflictServerOptions,
): Promise<DesktopSyncConflictServer> {
  const root = await realpath(configuredRoot);
  const localPeer = remote instanceof FileSystemDesktopSyncRemote;
  if (localPeer) await remote.assertDistinctFrom(root);
  const report = await buildDesktopSyncConflictReport(root, remote, options);
  const folderScope = {
    localRoot: root,
    target: localPeer ? remote.root : report.remoteLabel,
    targetKind: localPeer ? "filesystem" : options.targetKind ?? "remote",
  };
  const token = options.token ?? randomBytes(32).toString("base64url");
  if (token.length < 32) throw new TypeError("conflict server token is too short");
  const port = options.port ?? 0;
  if (!Number.isSafeInteger(port) || port < 0 || port > 65_535) {
    throw new TypeError("conflict server port is invalid");
  }

  let settleCompletion!: (
    value: DesktopSyncConflictResolutionResult | null,
  ) => void;
  const completion = new Promise<DesktopSyncConflictResolutionResult | null>((resolve) => {
    settleCompletion = resolve;
  });
  let settled = false;
  let origin = "";
  const previewDirectory = join(
    root,
    ".toonstudio",
    "conflicts",
    "previews",
    randomUUID(),
  );

  const server = createServer(async (request, response) => {
    try {
      const host = request.headers.host;
      if (!host || host !== new URL(origin).host) {
        textResponse(response, 421, "invalid host");
        return;
      }
      const url = new URL(request.url ?? "/", origin);
      if (request.method === "GET" && url.pathname === "/") {
        response.writeHead(200, securityHeaders("text/html; charset=utf-8"));
        response.end(resolverHtml());
        return;
      }

      const tokenHeader = request.headers["x-toonstudio-token"];
      const requestToken = typeof tokenHeader === "string" ? tokenHeader : undefined;
      if (!timingSafeTokenMatch(token, requestToken)) {
        textResponse(response, 401, "unauthorized");
        return;
      }
      if (
        request.method === "POST"
        && request.headers.origin !== origin
      ) {
        textResponse(response, 403, "invalid origin");
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/report") {
        jsonResponse(response, 200, { ...report, folderScope });
        return;
      }
      if (request.method === "GET" && url.pathname === "/api/preview") {
        try {
          const preview = await previewBytes({
            root,
            remote,
            report,
            conflictId: url.searchParams.get("conflictId"),
            side: url.searchParams.get("side"),
            previewDirectory,
          });
          response.writeHead(200, {
            ...securityHeaders(preview.mime),
            "Content-Length": String(preview.bytes.byteLength),
          });
          response.end(preview.bytes);
        } catch (error) {
          if (error instanceof DesktopConflictServerError) {
            const status = error.code === "preview-unsupported"
              ? 415
              : error.code === "preview-too-large"
                ? 413
                : error.code === "preview-stale"
                  ? 409
                  : 404;
            textResponse(response, status, error.code);
            return;
          }
          throw error;
        }
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/apply") {
        if (!request.headers["content-type"]?.startsWith("application/json")) {
          textResponse(response, 415, "application/json required");
          return;
        }
        try {
          const decisions = parseApplyBody(await readJsonBody(request), report);
          const result = await applyDesktopSyncConflictDecisions(
            root,
            remote,
            report,
            decisions,
            options,
          );
          jsonResponse(response, 200, { receipt: result.receipt });
          if (!settled) {
            settled = true;
            settleCompletion(result);
          }
          setTimeout(() => server.close(), 75).unref?.();
        } catch (error) {
          const status = error instanceof DesktopConflictServerError
            && error.code === "request-too-large"
            ? 413
            : error instanceof DesktopConflictServerError
              ? 400
              : error instanceof DesktopSyncConflictResolutionError
                && error.code === "stale-report"
                ? 409
                : 422;
          jsonResponse(response, status, { code: safeErrorCode(error) });
        }
        return;
      }
      textResponse(response, 404, "not found");
    } catch (error) {
      jsonResponse(response, 500, { code: safeErrorCode(error) });
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, LOOPBACK_HOST, () => {
      server.off("error", rejectListen);
      resolveListen();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("conflict server did not expose a loopback port");
  }
  origin = `http://${LOOPBACK_HOST}:${address.port}`;
  const close = async (): Promise<void> => {
    if (!settled) {
      settled = true;
      settleCompletion(null);
    }
    await rm(previewDirectory, { recursive: true, force: true }).catch(() => undefined);
    if (!server.listening) return;
    await new Promise<void>((resolveClose, rejectClose) => {
      server.close((error) => error ? rejectClose(error) : resolveClose());
    });
  };
  server.once("close", () => {
    void rm(previewDirectory, { recursive: true, force: true });
    if (!settled) {
      settled = true;
      settleCompletion(null);
    }
  });

  return Object.freeze({
    origin,
    url: `${origin}/#token=${encodeURIComponent(token)}`,
    token,
    report,
    completion,
    close,
  });
}

export async function openDesktopConflictResolverBrowser(url: string): Promise<void> {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "http:"
    || parsed.hostname !== LOOPBACK_HOST
    || parsed.username
    || parsed.password
  ) {
    throw new TypeError("conflict resolver URL must use the local loopback server");
  }
  const command = process.platform === "darwin"
    ? "open"
    : process.platform === "win32"
      ? "rundll32"
      : "xdg-open";
  const arguments_ = process.platform === "win32"
    ? ["url.dll,FileProtocolHandler", parsed.toString()]
    : [parsed.toString()];
  await new Promise<void>((resolveOpen, rejectOpen) => {
    const child = spawn(command, arguments_, {
      detached: true,
      stdio: "ignore",
    });
    child.once("error", rejectOpen);
    child.once("spawn", () => {
      child.unref();
      resolveOpen();
    });
  });
}
