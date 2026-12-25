import {
  STUDIO_REALTIME_PROVIDER_PROTOCOL_VERSION,
  type StudioRealtimeCapability,
  type StudioRealtimeConnectionRequest,
  type StudioRealtimeOutboundEvent,
  type StudioRealtimeProviderHello,
  type StudioRealtimeScope,
  type StudioRealtimeTicketRequest,
  type StudioRealtimeWorkload,
} from "../studio-realtime-provider-protocol";

export type StudioRealtimeProviderKind =
  | "supabase-realtime"
  | "socket-io"
  | "custom";

export interface StudioRealtimeProviderDescriptor {
  readonly providerId: string;
  readonly kind: StudioRealtimeProviderKind;
  readonly protocolVersion: typeof STUDIO_REALTIME_PROVIDER_PROTOCOL_VERSION;
}

export type StudioRealtimeAdapterDisconnect = Readonly<{
  code:
    | "network-lost"
    | "provider-shutdown"
    | "ticket-expired"
    | "access-revoked"
    | "protocol-error";
  recoverable: boolean;
}>;

export interface StudioRealtimeProviderAdapterHandlers {
  readonly onEvent: (value: unknown) => void;
  readonly onDisconnect: (reason: StudioRealtimeAdapterDisconnect) => void;
}

/**
 * SDK-free provider port. Supabase Realtime and Socket.IO adapters implement this exact boundary,
 * so the product can prefer a purpose-specific host and fall back without changing feature
 * semantics. `ticket` is memory-only and must not be copied into adapter state after connect.
 */
export interface StudioRealtimeProviderAdapter {
  readonly descriptor: StudioRealtimeProviderDescriptor;
  connect(
    request: StudioRealtimeConnectionRequest,
    ticket: string,
    handlers: StudioRealtimeProviderAdapterHandlers,
    signal: AbortSignal,
  ): Promise<unknown>;
  publish(
    event: StudioRealtimeOutboundEvent,
    signal: AbortSignal,
  ): Promise<unknown>;
  close(): Promise<void> | void;
}

export interface StudioRealtimeProviderAdapterFactory {
  readonly descriptor: StudioRealtimeProviderDescriptor;
  create(): Promise<StudioRealtimeProviderAdapter> | StudioRealtimeProviderAdapter;
}

export interface StudioRealtimeTicketIssuer {
  issue(
    request: StudioRealtimeTicketRequest,
    signal: AbortSignal,
  ): Promise<unknown>;
}

export type StudioRealtimeProviderStatus =
  | Readonly<{ state: "idle"; providerId: null; attempt: 0 }>
  | Readonly<{
      state: "connecting" | "reconnecting";
      providerId: string | null;
      attempt: number;
    }>
  | Readonly<{ state: "ready"; providerId: string; attempt: number }>
  | Readonly<{
      state: "waiting";
      providerId: null;
      attempt: number;
      retryInMs: number;
    }>
  | Readonly<{
      state: "revoked";
      providerId: string | null;
      attempt: number;
    }>
  | Readonly<{ state: "disposed"; providerId: null; attempt: number }>;

export interface StudioRealtimeProviderSessionOptions {
  readonly scope: StudioRealtimeScope;
  readonly clientInstanceId: string;
  readonly sessionId: string;
  readonly requiredWorkloads: readonly StudioRealtimeWorkload[];
  readonly requiredCapabilities: readonly StudioRealtimeCapability[];
  readonly providers: readonly StudioRealtimeProviderAdapterFactory[];
  readonly ticketIssuer: StudioRealtimeTicketIssuer;
  readonly reconnect?: Readonly<{
    initialDelayMs?: number;
    maximumDelayMs?: number;
    multiplier?: number;
    jitter?: number;
  }>;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
}

export class StudioRealtimeProviderUnavailableError extends Error {
  readonly code = "studio-realtime-provider-unavailable";

  constructor() {
    super("요청한 실시간 기능을 모두 제공하는 서버에 연결하지 못했어요.");
    this.name = "StudioRealtimeProviderUnavailableError";
  }
}

export class StudioRealtimeProviderContractError extends Error {
  readonly code = "studio-realtime-provider-contract-error";

  constructor(message = "실시간 공급자 계약이 올바르지 않아요.") {
    super(message);
    this.name = "StudioRealtimeProviderContractError";
  }
}

/**
 * The optional provider cannot reconstruct authoritative state from its
 * bounded history. The caller must keep the workload on the primary
 * transport instead of retrying the same impossible cursor forever.
 */
export class StudioRealtimeProviderFallbackRequiredError extends Error {
  readonly code = "studio-realtime-provider-fallback-required";
  readonly providerId: string;

  constructor(providerId: string) {
    super("실시간 공급자의 보존 범위를 벗어나 기본 협업 경로를 써요.");
    this.name = "StudioRealtimeProviderFallbackRequiredError";
    this.providerId = providerId;
  }
}

/**
 * 401/403 ticket responses are authorization decisions, not brownouts.
 * Reconnecting would hammer `/tickets` without changing the outcome.
 */
export class StudioRealtimeTicketDeniedError extends Error {
  readonly code = "studio-realtime-ticket-denied";

  constructor() {
    super("실시간 작업실에 들어갈 권한이 없어요.");
    this.name = "StudioRealtimeTicketDeniedError";
  }
}

export interface ActiveProvider {
  readonly adapter: StudioRealtimeProviderAdapter;
  readonly hello: StudioRealtimeProviderHello;
  readonly generation: number;
}

const PROVIDER_ID = /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,159}$/u;

export function assertDescriptor(
  descriptor: StudioRealtimeProviderDescriptor,
): void {
  if (
    !descriptor ||
    !PROVIDER_ID.test(descriptor.providerId) ||
    (descriptor.kind !== "supabase-realtime" &&
      descriptor.kind !== "socket-io" &&
      descriptor.kind !== "custom") ||
    descriptor.protocolVersion !== STUDIO_REALTIME_PROVIDER_PROTOCOL_VERSION
  ) {
    throw new StudioRealtimeProviderContractError(
      "실시간 공급자 정보가 올바르지 않아요.",
    );
  }
}

export function sameScope(left: StudioRealtimeScope, right: StudioRealtimeScope): boolean {
  return left.workId === right.workId && left.roomId === right.roomId;
}

export function containsExactly<Value>(
  granted: readonly Value[],
  requested: readonly Value[],
): boolean {
  if (granted.length !== requested.length) return false;
  const grantSet = new Set(granted);
  return requested.every((value) => grantSet.has(value));
}

export function abortError(): Error {
  if (typeof DOMException === "function") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

export function safeFiniteNumber(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
