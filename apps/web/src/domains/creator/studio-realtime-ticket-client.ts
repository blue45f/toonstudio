import {
  StudioRealtimeTicketRequestSchema,
  type StudioRealtimeTicketRequest,
} from "./studio-realtime-provider-protocol";
import {
  StudioRealtimeTicketDeniedError,
  type StudioRealtimeTicketIssuer,
} from "./studio-realtime-provider-runtime";

import { apiPath } from "@/platform/api";
import { SERVICE_CAPABILITY_RECOVERY_EVENT } from "@/platform/api-error";
import { getRuntimeApiBase } from "@/platform/runtime-api-base";
import { getServiceCapabilitySnapshot } from "@/platform/service-capability-state";
import { withCsrfHeader } from "@/shared/lib/csrf";
import { runOnlineBackgroundRequest } from "@/shared/lib/online-background-request";

const DEFAULT_TICKET_TIMEOUT_MS = 8_000;
const MAX_TICKET_RESPONSE_BYTES = 16 * 1024;
export const STUDIO_REALTIME_TICKET_CIRCUIT_COOLDOWN_MS = 60_000;

export class StudioRealtimeTicketStandaloneModeError extends StudioRealtimeTicketDeniedError {
  constructor(message = "실시간 협업 서버가 꺼져 있어 로컬 단독 작업 모드로 동작해요.") {
    super();
    this.message = message;
    this.name = "StudioRealtimeTicketStandaloneModeError";
  }
}

interface RealtimeTicketCircuitSnapshot {
  readonly openUntil: number;
  readonly endpoint: string;
  readonly fetchRef: typeof globalThis.fetch;
}

let ticketCircuit: RealtimeTicketCircuitSnapshot | null = null;
let recoveryListenersAttached = false;

export function resetStudioRealtimeTicketCircuit(): void {
  ticketCircuit = null;
}

function ensureTicketCircuitRecoveryListeners(): void {
  if (recoveryListenersAttached || typeof globalThis.addEventListener !== "function") return;
  recoveryListenersAttached = true;
  globalThis.addEventListener("online", resetStudioRealtimeTicketCircuit);
  globalThis.addEventListener(SERVICE_CAPABILITY_RECOVERY_EVENT, resetStudioRealtimeTicketCircuit);
}

function isTicketCircuitOpen(
  endpoint: string,
  fetchRef: typeof globalThis.fetch,
  now: number,
): boolean {
  if (!ticketCircuit) return false;
  if (
    ticketCircuit.endpoint !== endpoint
    || ticketCircuit.fetchRef !== fetchRef
    || now >= ticketCircuit.openUntil
  ) {
    ticketCircuit = null;
    return false;
  }
  return true;
}

function tripTicketCircuit(
  endpoint: string,
  fetchRef: typeof globalThis.fetch,
  now: number,
  cooldownMs: number,
): void {
  if (cooldownMs <= 0) return;
  ticketCircuit = {
    openUntil: now + cooldownMs,
    endpoint,
    fetchRef,
  };
}

export interface StudioRealtimeHttpTicketIssuerOptions {
  readonly endpoint?: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
  readonly circuitCooldownMs?: number;
  readonly standalone?: boolean;
  readonly demoPreview?: boolean;
  readonly now?: () => number;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
}

const STATIC_WEB_HOSTS = new Set(["www.toonstudio.cloud", "toonstudio.cloud"]);
const CAPABILITIES_STORAGE_KEY = "toonspectrum:service-capabilities:v1";

function trimOptional(value: string | undefined): string {
  return value?.trim() ?? "";
}

function readStoredRealtimeCapability(): { readonly unavailable: boolean; readonly offlineFallback: boolean } {
  try {
    const raw = globalThis.localStorage?.getItem?.(CAPABILITIES_STORAGE_KEY);
    if (!raw) return { unavailable: false, offlineFallback: false };
    const parsed = JSON.parse(raw) as {
      readonly capabilities?: { readonly realtimeCollaboration?: unknown };
      readonly offlineFallback?: unknown;
    } | null;
    return {
      unavailable: parsed?.capabilities?.realtimeCollaboration === "unavailable",
      offlineFallback: parsed?.offlineFallback === true,
    };
  } catch {
    return { unavailable: false, offlineFallback: false };
  }
}

function isDemoPreviewEnvironment(): boolean {
  if (trimOptional(import.meta.env.VITE_DEMO_PREVIEW) === "true") return true;
  if (trimOptional(import.meta.env.MODE) === "demo") return true;
  const globalFlags = globalThis as { readonly __TOONSTUDIO_DEMO_PREVIEW__?: unknown };
  if (globalFlags.__TOONSTUDIO_DEMO_PREVIEW__ === true) return true;
  try {
    const search = globalThis.location?.search ?? "";
    if (search && new URLSearchParams(search).get("demoPreview") === "1") return true;
  } catch {
    // non-browser or synthetic location
  }
  return false;
}

function isStaticOrStandaloneHostWithoutBackend(endpoint: string): boolean {
  if (/^https?:\/\//iu.test(endpoint)) return false;
  const hasLiveBackendTarget = Boolean(
    trimOptional(import.meta.env.VITE_API_BASE)
    || getRuntimeApiBase()
    || trimOptional(import.meta.env.VITE_STUDIO_REALTIME_ORIGIN),
  );
  if (hasLiveBackendTarget) return false;
  if (trimOptional(import.meta.env.VITE_CATALOG_SOURCE) === "static") return true;
  try {
    const hostname = globalThis.location?.hostname?.toLowerCase() ?? "";
    if (hostname && STATIC_WEB_HOSTS.has(hostname)) return true;
  } catch {
    // ignore
  }
  return false;
}

function isStandaloneRealtimeUnavailable(
  options: Pick<StudioRealtimeHttpTicketIssuerOptions, "standalone" | "demoPreview">,
  endpoint: string,
): boolean {
  if (options.standalone === true || options.demoPreview === true) return true;
  if (isDemoPreviewEnvironment()) return true;
  const report = getServiceCapabilitySnapshot().report;
  const stored = readStoredRealtimeCapability();
  if (
    report?.capabilities?.realtimeCollaboration === "unavailable"
    || (report as { readonly offlineFallback?: unknown } | null)?.offlineFallback === true
    || stored.unavailable
    || stored.offlineFallback
  ) {
    return true;
  }
  return isStaticOrStandaloneHostWithoutBackend(endpoint);
}

function abortError(): Error {
  if (typeof DOMException === "function") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function responseByteLength(source: string): number {
  return new TextEncoder().encode(source).byteLength;
}

async function readBoundedResponseBody(response: Response): Promise<string> {
  if (!response.body) {
    const source = await response.text();
    if (responseByteLength(source) > MAX_TICKET_RESPONSE_BYTES) {
      throw new Error("실시간 입장권 응답이 허용 크기를 넘었어요.");
    }
    return source;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_TICKET_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("실시간 입장권 응답이 허용 크기를 넘었어요.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("실시간 입장권 응답을 해석하지 못했어요.");
  }
}

/**
 * Short-lived provider-ticket client. Authentication is exclusively the HttpOnly session cookie;
 * neither the cookie nor the returned provider ticket enters storage, URLs, errors, or status.
 * Includes a 60s circuit breaker so local standalone editing never hammers `/api/studio-realtime/tickets`
 * with repeated 503 requests across parallel workloads when the backend API/DB is offline.
 */
export class StudioRealtimeHttpTicketIssuer
implements StudioRealtimeTicketIssuer {
  private readonly endpoint: string;
  private readonly fetchRequest: typeof globalThis.fetch;
  private readonly fetchKey: typeof globalThis.fetch;
  private readonly timeoutMs: number;
  private readonly circuitCooldownMs: number;
  private readonly standaloneOverride: boolean | undefined;
  private readonly demoPreviewOverride: boolean | undefined;
  private readonly now: () => number;
  private readonly scheduleTimeout: (handler: () => void, delay: number) => unknown;
  private readonly cancelTimeout: (handle: unknown) => void;

  constructor(options: StudioRealtimeHttpTicketIssuerOptions) {
    const endpoint = options.endpoint ?? apiPath("/studio-realtime/tickets");
    if (!endpoint || endpoint.includes("#")) {
      throw new Error("실시간 입장권 발급 주소가 올바르지 않아요.");
    }
    this.endpoint = endpoint;
    this.fetchKey = options.fetch ?? globalThis.fetch;
    this.fetchRequest = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = Math.min(
      30_000,
      Math.max(1_000, Math.trunc(options.timeoutMs ?? DEFAULT_TICKET_TIMEOUT_MS)),
    );
    this.circuitCooldownMs = Math.max(
      0,
      Math.trunc(options.circuitCooldownMs ?? STUDIO_REALTIME_TICKET_CIRCUIT_COOLDOWN_MS),
    );
    this.standaloneOverride = options.standalone;
    this.demoPreviewOverride = options.demoPreview;
    this.now = options.now ?? Date.now;
    this.scheduleTimeout =
      options.setTimeout ??
      ((handler, delay) => globalThis.setTimeout(handler, delay));
    this.cancelTimeout =
      options.clearTimeout ??
      ((handle) =>
        globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  async issue(
    unsafeRequest: StudioRealtimeTicketRequest,
    signal: AbortSignal,
  ): Promise<unknown> {
    ensureTicketCircuitRecoveryListeners();
    if (signal.aborted) throw abortError();
    const request = StudioRealtimeTicketRequestSchema.safeParse(unsafeRequest);
    if (!request.success) {
      throw new Error("실시간 입장권 요청이 올바르지 않아요.");
    }
    if (
      isStandaloneRealtimeUnavailable(
        { standalone: this.standaloneOverride, demoPreview: this.demoPreviewOverride },
        this.endpoint,
      )
    ) {
      tripTicketCircuit(this.endpoint, this.fetchKey, this.now(), this.circuitCooldownMs);
      throw new StudioRealtimeTicketStandaloneModeError();
    }
    if (isTicketCircuitOpen(this.endpoint, this.fetchKey, this.now())) {
      throw new StudioRealtimeTicketStandaloneModeError();
    }
    return runOnlineBackgroundRequest(() => this.fetchTicket(request.data, signal), signal);
  }

  private fetchTicket(request: StudioRealtimeTicketRequest, signal: AbortSignal): Promise<unknown> {
    if (
      isStandaloneRealtimeUnavailable(
        { standalone: this.standaloneOverride, demoPreview: this.demoPreviewOverride },
        this.endpoint,
      )
      || isTicketCircuitOpen(this.endpoint, this.fetchKey, this.now())
    ) {
      return Promise.reject(new StudioRealtimeTicketStandaloneModeError());
    }
    if (signal.aborted) {
      return Promise.reject(abortError());
    }

    // 타임아웃만 네트워크 요청 AbortSignal에 연결하고, 라우트 언마운트 등 호출자 취소는
    // 진행 중인 요청을 강제 취소(Chromium net::ERR_ABORTED)하지 않은 채 즉시 AbortError로 정리한다.
    const timeoutController = new AbortController();
    const abortTimeout = () => timeoutController.abort();
    const timeout = this.scheduleTimeout(abortTimeout, this.timeoutMs);

    const requestPromise = (async (): Promise<unknown> => {
      try {
        let response: Response;
        try {
          response = await this.fetchRequest(this.endpoint, {
            method: "POST",
            headers: withCsrfHeader({
              "Content-Type": "application/json",
            }),
            body: JSON.stringify(request),
            cache: "no-store",
            credentials: "include",
            redirect: "error",
            referrerPolicy: "no-referrer",
            signal: timeoutController.signal,
          });
        } catch (_networkError) {
          if (timeoutController.signal.aborted) throw abortError();
          tripTicketCircuit(this.endpoint, this.fetchKey, this.now(), this.circuitCooldownMs);
          throw new StudioRealtimeTicketStandaloneModeError();
        }
        const offlineHeader = response.headers.get("X-Toonstudio-Offline-Fallback") ?? "";
        if (
          response.status === 204
          || offlineHeader === "realtime-standalone"
          || offlineHeader === "realtime-offline"
        ) {
          tripTicketCircuit(this.endpoint, this.fetchKey, this.now(), this.circuitCooldownMs);
          throw new StudioRealtimeTicketStandaloneModeError();
        }
        if (response.status === 401 || response.status === 403) {
          throw new StudioRealtimeTicketDeniedError();
        }
        if (response.status >= 500) {
          tripTicketCircuit(this.endpoint, this.fetchKey, this.now(), this.circuitCooldownMs);
          throw new StudioRealtimeTicketStandaloneModeError();
        }
        if (!response.ok) {
          throw new Error("실시간 작업실 입장권을 받지 못했어요.");
        }
        const declaredLength = Number(response.headers.get("Content-Length"));
        if (
          Number.isFinite(declaredLength) &&
          declaredLength > MAX_TICKET_RESPONSE_BYTES
        ) {
          throw new Error("실시간 입장권 응답이 허용 크기를 넘었어요.");
        }
        const source = await readBoundedResponseBody(response);
        if (
          source.length === 0 ||
          responseByteLength(source) > MAX_TICKET_RESPONSE_BYTES
        ) {
          throw new Error("실시간 입장권 응답이 올바르지 않아요.");
        }
        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(source) as unknown;
        } catch {
          throw new Error("실시간 입장권 응답을 해석하지 못했어요.");
        }
        if (
          parsedBody
          && typeof parsedBody === "object"
          && (parsedBody as { offlineFallback?: unknown }).offlineFallback === true
        ) {
          tripTicketCircuit(this.endpoint, this.fetchKey, this.now(), this.circuitCooldownMs);
          throw new StudioRealtimeTicketStandaloneModeError();
        }
        return parsedBody;
      } catch (error) {
        if (timeoutController.signal.aborted) throw abortError();
        throw error;
      } finally {
        this.cancelTimeout(timeout);
      }
    })();

    // 호출자 언마운트 뒤 백그라운드 응답/오류가 UnhandledRejection으로 번지지 않게 안전하게 흡수한다.
    requestPromise.catch(() => undefined);

    return new Promise<unknown>((resolve, reject) => {
      const cleanup = () => {
        signal.removeEventListener("abort", onCallerAbort);
      };
      const onCallerAbort = () => {
        cleanup();
        this.cancelTimeout(timeout);
        reject(abortError());
      };
      signal.addEventListener("abort", onCallerAbort, { once: true });
      requestPromise.then(
        (value) => {
          cleanup();
          if (signal.aborted) {
            reject(abortError());
            return;
          }
          resolve(value);
        },
        (error) => {
          cleanup();
          reject(signal.aborted ? abortError() : error);
        },
      );
    });
  }
}

export function createStudioRealtimeHttpTicketIssuer(
  options: StudioRealtimeHttpTicketIssuerOptions,
): StudioRealtimeTicketIssuer {
  return new StudioRealtimeHttpTicketIssuer(options);
}
