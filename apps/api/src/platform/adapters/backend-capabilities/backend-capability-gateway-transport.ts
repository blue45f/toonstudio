import {
  BACKEND_CAPABILITY_GATEWAY_CONTENT_TYPE,
  BACKEND_CAPABILITY_GATEWAY_PATH,
  BACKEND_CAPABILITY_GATEWAY_TOKEN_HEADER,
  BACKEND_CAPABILITY_GATEWAY_VERSION,
  BACKEND_CAPABILITY_IDEMPOTENCY_HEADER,
  BackendCapabilityGatewayEnvelopeSchema,
  BackendCapabilityGatewayResponseSchema,
  type BackendCapabilityGatewayCommand,
  type BackendCapabilityGatewayEnvelope,
  type BackendCapabilityGatewayResponse,
  type CanonicalJsonValue,
} from "./backend-capability-gateway-contract";

import type { BackendCapabilityCoordinationDeferredReason } from "./backend-capability-coordination-gate";
import type {
  BackendPlacementRole,
  BackendRemoteProviderId,
} from "./backend-capability-policy";
import type { BackendCapabilityLeaseOutcome } from "./backend-capability-router";

export interface BackendCapabilityGatewayRuntime {
  readonly fetch: (
    input: string | URL | Request,
    init?: RequestInit
  ) => Promise<Response>;
  readonly now: () => number;
  readonly nonce: () => string;
}

export interface BackendCapabilityGatewayDispatchOptions {
  readonly signal?: AbortSignal;
}

export interface BackendCapabilityGatewayAttempt {
  readonly providerId: BackendRemoteProviderId;
  readonly placementRole: BackendPlacementRole;
  readonly selectionReason: "workload-affinity";
  readonly outcome:
    | "completed"
    | "accepted"
    | "duplicate"
    | "provider-failure"
    | "request-rejected";
}

export interface BackendCapabilityGatewayReconciliation {
  readonly state: "required";
  /**
   * The renewal observation that made delivery ownership uncertain. This is retained separately
   * from the public delivery-unknown reason so operators can distinguish a lost lease from an
   * unavailable coordination transport.
   */
  readonly cause: BackendCapabilityCoordinationDeferredReason;
  /**
   * Exact, schema-validated provider evidence when the response won the race with renewal failure.
   * Callers must reconcile it; they must not replay the command from this failure result.
   */
  readonly providerResponse: BackendCapabilityGatewayResponse | null;
  readonly settlementReason?: BackendCapabilityCoordinationDeferredReason;
}

export type BackendCapabilityGatewayDispatchResult =
  | {
      readonly ok: true;
      readonly coordinationMode: "distributed" | "local-process";
      readonly providerId: BackendRemoteProviderId;
      readonly placementRole: BackendPlacementRole;
      readonly selectionReason: "workload-affinity";
      readonly outcome: "completed" | "accepted" | "duplicate";
      readonly result: CanonicalJsonValue | null;
      readonly attempts: readonly BackendCapabilityGatewayAttempt[];
    }
  | {
      readonly ok: false;
      readonly coordinationMode:
        | "distributed"
        | "local-process"
        | "unresolved";
      readonly reason:
        | "invalid-command"
        | "payload-too-large"
        | "unavailable"
        | "providers-exhausted"
        | "request-rejected"
        | "delivery-unknown"
        | "aborted"
        | "coordination-deferred";
      readonly coordinationReason?: BackendCapabilityCoordinationDeferredReason;
      readonly reconciliation?: BackendCapabilityGatewayReconciliation;
      readonly attempts: readonly BackendCapabilityGatewayAttempt[];
    };

export class GatewayTransportError extends Error {
  constructor(
    readonly kind:
      | "timeout"
      | "aborted"
      | "network"
      | "response-too-large"
      | "invalid-response"
  ) {
    super(kind);
    this.name = "GatewayTransportError";
  }
}

export function isBackendCapabilityGatewayContentType(
  value: string | null
): boolean {
  if (!value) return false;
  const [rawMediaType, ...rawParameters] = value.split(";");
  const expectedMediaType = BACKEND_CAPABILITY_GATEWAY_CONTENT_TYPE
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (rawMediaType?.trim().toLowerCase() !== expectedMediaType) return false;

  let version: string | null = null;
  for (const rawParameter of rawParameters) {
    const separator = rawParameter.indexOf("=");
    if (separator <= 0) return false;
    const name = rawParameter.slice(0, separator).trim().toLowerCase();
    let parameterValue = rawParameter.slice(separator + 1).trim();
    if (
      parameterValue.length >= 2
      && parameterValue.startsWith('"')
      && parameterValue.endsWith('"')
    ) {
      parameterValue = parameterValue.slice(1, -1);
    }
    if (!name || !parameterValue) return false;
    if (name !== "version") continue;
    if (version !== null && version !== parameterValue) return false;
    version = parameterValue;
  }
  return version === "1";
}

export interface GatewayProviderAttemptResult {
  readonly leaseOutcome: BackendCapabilityLeaseOutcome;
  readonly attemptOutcome: BackendCapabilityGatewayAttempt["outcome"];
  readonly response?: BackendCapabilityGatewayResponse & {
    outcome: "completed" | "accepted" | "duplicate";
  };
  readonly externalAbort?: boolean;
}

export interface CoordinatedProviderAttemptResult {
  readonly attempted: GatewayProviderAttemptResult;
  readonly renewalFailure?: BackendCapabilityCoordinationDeferredReason;
}

export function gatewayUrl(baseUrl: string): string {
  const origin = new URL(baseUrl).origin;
  return new URL(BACKEND_CAPABILITY_GATEWAY_PATH, `${origin}/`).toString();
}

export function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

export function createEnvelope(
  command: BackendCapabilityGatewayCommand,
  provider: BackendRemoteProviderId,
  createdAt: string,
  nonce: string
): BackendCapabilityGatewayEnvelope {
  return BackendCapabilityGatewayEnvelopeSchema.parse({
    version: BACKEND_CAPABILITY_GATEWAY_VERSION,
    provider,
    tenantId: command.tenantId,
    capability: command.capability,
    workload: command.workload,
    idempotencyKey: command.idempotencyKey,
    idempotent: command.idempotent,
    createdAt,
    nonce,
    requirements: {
      fidelity: "exact",
      allowDegraded: false,
      latency: "tolerant",
    },
    execution: {
      estimatedCostUnits: command.estimatedCostUnits,
      estimatedDurationMs: command.estimatedDurationMs,
      durability: command.durability,
    },
    payload: command.payload,
  });
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export async function cancelResponseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Discarding an untrusted response body is best-effort.
  }
}

export async function readBoundedResponse(
  response: Response,
  maxBytes: number,
  signal: AbortSignal
): Promise<string> {
  const declaredLength = response.headers.get("content-length");
  if (declaredLength && /^\d+$/u.test(declaredLength)) {
    const length = Number(declaredLength);
    if (!Number.isSafeInteger(length) || length > maxBytes) {
      await cancelResponseBody(response);
      throw new GatewayTransportError("response-too-large");
    }
  }
  if (!response.body) throw new GatewayTransportError("invalid-response");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      if (signal.aborted) throw new GatewayTransportError("aborted");
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new GatewayTransportError("response-too-large");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    throw new GatewayTransportError("invalid-response");
  }
}

export function parseGatewayResponse(
  text: string,
  providerId: BackendRemoteProviderId,
  idempotencyKey: string
): BackendCapabilityGatewayResponse {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new GatewayTransportError("invalid-response");
  }
  const parsed = BackendCapabilityGatewayResponseSchema.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.provider !== providerId ||
    parsed.data.idempotencyKey !== idempotencyKey
  ) {
    throw new GatewayTransportError("invalid-response");
  }
  return parsed.data;
}

export function requestInit(
  body: string,
  token: string,
  idempotencyKey: string
): RequestInit {
  return {
    method: "POST",
    headers: {
      accept: BACKEND_CAPABILITY_GATEWAY_CONTENT_TYPE,
      "content-type": BACKEND_CAPABILITY_GATEWAY_CONTENT_TYPE,
      [BACKEND_CAPABILITY_GATEWAY_TOKEN_HEADER]: token,
      [BACKEND_CAPABILITY_IDEMPOTENCY_HEADER]: idempotencyKey,
    },
    body,
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
  };
}

export interface BoundedAbortScope {
  readonly signal: AbortSignal;
  readonly externalAborted: () => boolean;
  readonly dispose: () => void;
}

export function createBoundedAbortScope(
  timeoutMs: number,
  externalSignal: AbortSignal | undefined
): BoundedAbortScope {
  if (externalSignal?.aborted) throw new GatewayTransportError("aborted");

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => {
    controller.abort(new Error("backend capability gateway timeout"));
  }, timeoutMs);
  timer.unref?.();

  return {
    signal: controller.signal,
    externalAborted: () => externalSignal?.aborted ?? false,
    dispose: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}
