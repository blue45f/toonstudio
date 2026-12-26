import { spawn } from "node:child_process";
import { createServer } from "node:http";

import type { AddressInfo } from "node:net";

export type DesktopOAuthErrorCode =
  | "invalid-config"
  | "callback-timeout"
  | "callback-rejected"
  | "invalid-state"
  | "provider-response"
  | "offline-access-required"
  | "credential-missing";

export class DesktopOAuthError extends Error {
  constructor(
    readonly code: DesktopOAuthErrorCode,
    message: string,
    options: { readonly cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "DesktopOAuthError";
  }
}

export type DesktopBrowserLauncher = (url: string) => Promise<void>;

export async function openDesktopBrowser(url: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") {
    throw new DesktopOAuthError(
      "invalid-config",
      "desktop OAuth authorization URL must use HTTPS",
    );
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
    child.once("error", (error) => {
      rejectOpen(new DesktopOAuthError(
        "invalid-config",
        "the system browser could not be opened",
        { cause: error },
      ));
    });
    child.once("spawn", () => {
      child.unref();
      resolveOpen();
    });
  });
}

export interface LoopbackCallback {
  readonly redirectUri: string;
  readonly code: Promise<string>;
  close(): Promise<void>;
}

export type DesktopOAuthLoopbackFactory = (
  state: string,
  options?: {
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
  },
) => Promise<LoopbackCallback>;

function oauthResponsePage(success: boolean): string {
  const title = success ? "ToonStudio 연결 완료" : "ToonStudio 연결 실패";
  const message = success
    ? "계정 연결을 마쳤습니다. 이 창을 닫고 ToonStudio로 돌아가세요."
    : "계정 연결을 완료하지 못했습니다. ToonStudio에서 다시 시도하세요.";
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${title}</title><style>body{font-family:system-ui,sans-serif;margin:0;display:grid;min-height:100vh;place-items:center;background:#111827;color:#f9fafb}.card{max-width:34rem;margin:2rem;padding:2rem;border:1px solid #374151;border-radius:1rem;background:#1f2937}h1{margin-top:0;font-size:1.35rem}p{line-height:1.6;color:#d1d5db}</style></head><body><main class="card"><h1>${title}</h1><p>${message}</p></main></body></html>`;
}

export async function createDesktopOAuthLoopbackCallback(
  expectedState: string,
  options: {
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
  } = {},
): Promise<LoopbackCallback> {
  if (!expectedState || expectedState.length > 512) {
    throw new DesktopOAuthError("invalid-config", "OAuth state is invalid");
  }
  const timeoutMs = options.timeoutMs ?? 5 * 60_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000) {
    throw new DesktopOAuthError("invalid-config", "OAuth callback timeout is invalid");
  }
  let resolveCode!: (code: string) => void;
  let rejectCode!: (error: unknown) => void;
  let settled = false;
  const code = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });
  const settle = (
    response: Parameters<typeof resolveCode>[0] | null,
    error: unknown = null,
  ): void => {
    if (settled) return;
    settled = true;
    if (error !== null) rejectCode(error);
    else resolveCode(response ?? "");
  };
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/oauth/callback") {
      response.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end("Not found");
      return;
    }
    const state = url.searchParams.get("state") ?? "";
    const providerError = url.searchParams.get("error") ?? "";
    const authorizationCode = url.searchParams.get("code") ?? "";
    if (state !== expectedState) {
      response.writeHead(400, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(oauthResponsePage(false));
      settle(null, new DesktopOAuthError(
        "invalid-state",
        "OAuth callback state did not match",
      ));
      return;
    }
    if (providerError || !authorizationCode) {
      response.writeHead(400, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(oauthResponsePage(false));
      settle(null, new DesktopOAuthError(
        "callback-rejected",
        providerError
          ? `OAuth provider rejected the request: ${providerError.slice(0, 80)}`
          : "OAuth callback did not include an authorization code",
      ));
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    response.end(oauthResponsePage(true));
    settle(authorizationCode);
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error): void => {
      server.off("listening", onListening);
      rejectListen(error);
    };
    const onListening = (): void => {
      server.off("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen({ host: "127.0.0.1", port: 0, exclusive: true });
  }).catch((error: unknown) => {
    throw new DesktopOAuthError(
      "invalid-config",
      "desktop OAuth loopback callback could not start",
      { cause: error },
    );
  });

  const address = server.address() as AddressInfo | null;
  if (!address || typeof address.port !== "number") {
    server.close();
    throw new DesktopOAuthError(
      "invalid-config",
      "desktop OAuth loopback callback has no port",
    );
  }
  const timer = setTimeout(() => {
    settle(null, new DesktopOAuthError(
      "callback-timeout",
      "desktop OAuth callback timed out",
    ));
  }, timeoutMs);
  timer.unref?.();
  const onAbort = (): void => settle(null, options.signal?.reason ?? new Error("aborted"));
  options.signal?.addEventListener("abort", onAbort, { once: true });

  return {
    redirectUri: `http://127.0.0.1:${address.port}/oauth/callback`,
    code,
    async close(): Promise<void> {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      if (!server.listening) return;
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => {
          if (error) rejectClose(error);
          else resolveClose();
        });
      });
    },
  };
}
