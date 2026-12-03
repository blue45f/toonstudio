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
  readonly now?: () => number;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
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
    if (isTicketCircuitOpen(this.endpoint, this.fetchKey, this.now())) {
      throw new StudioRealtimeTicketStandaloneModeError();
    }
    return runOnlineBackgroundRequest(() => this.fetchTicket(request.data, signal), signal);
  }

  private async fetchTicket(request: StudioRealtimeTicketRequest, signal: AbortSignal): Promise<unknown> {
    if (isTicketCircuitOpen(this.endpoint, this.fetchKey, this.now())) {
      throw new StudioRealtimeTicketStandaloneModeError();
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timeout = this.scheduleTimeout(abort, this.timeoutMs);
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
          signal: controller.signal,
        });
      } catch (_networkError) {
        if (controller.signal.aborted) throw abortError();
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
      if (controller.signal.aborted) throw abortError();
      throw error;
    } finally {
      this.cancelTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
  }
}

export function createStudioRealtimeHttpTicketIssuer(
  options: StudioRealtimeHttpTicketIssuerOptions,
): StudioRealtimeTicketIssuer {
  return new StudioRealtimeHttpTicketIssuer(options);
}
