import { createHash, randomUUID } from "node:crypto";

import {
  canonicalJsonStringify,
  type BackendCapabilityGatewayCommand,
  type BackendCapabilityGatewayResponse,
} from "./backend-capability-gateway-contract";

import type { BackendRemoteProviderId } from "./backend-capability-policy";

export const BACKEND_CAPABILITY_COORDINATION_RUNTIME = Symbol(
  "BACKEND_CAPABILITY_COORDINATION_RUNTIME"
);

export const RECEIPT_RETENTION_MS = 24 * 60 * 60 * 1_000;
const MAX_LEASE_MS = 15 * 60 * 1_000;
const MIN_LEASE_MS = 30 * 1_000;
const LEASE_GRACE_MS = 30 * 1_000;
export const BUDGET_EXPIRY_GRACE_MS = 60 * 60 * 1_000;

export interface BackendCapabilityCoordinationRuntime {
  readonly now: () => number;
  readonly nonce: () => string;
}

export type BackendCapabilityCoordinationDeferredReason =
  | "aborted"
  | "attempt-active"
  | "circuit-open"
  | "coordination-unavailable"
  | "distribution-disabled"
  | "idempotency-completed"
  | "idempotency-pending"
  | "invalid-command"
  | "invalid-provider-response"
  | "lease-lost"
  | "provider-budget-exhausted"
  | "provider-disabled"
  | "provider-slots-exhausted"
  | "reconciliation-required"
  | "receipt-conflict"
  | "session-closed";

export interface BackendCapabilityCoordinatedAdmission {
  readonly mode: "distributed";
  readonly providerId: BackendRemoteProviderId;
  readonly slot: number;
  readonly leaseTtlMs: number;
  readonly budgetDuplicate: boolean;
}

export type BackendCapabilityCoordinationAdmissionResult =
  | {
      readonly admitted: true;
      readonly admission: BackendCapabilityCoordinatedAdmission;
    }
  | {
      readonly admitted: false;
      readonly mode: "distributed";
      readonly reason: BackendCapabilityCoordinationDeferredReason;
    };

export type BackendCapabilityCoordinationRenewResult =
  | {
      readonly renewed: true;
      readonly remainingTtlMs: number;
    }
  | {
      readonly renewed: false;
      readonly reason: BackendCapabilityCoordinationDeferredReason;
    };

export type BackendCapabilityCoordinatedAttemptOutcome =
  | {
      readonly kind: "accepted" | "completed" | "duplicate";
      readonly response: BackendCapabilityGatewayResponse;
    }
  | {
      readonly kind: "provider-failure";
      /**
       * False keeps this command's receipt ownership for an exact same-session provider failover.
       * True closes the receipt so a later process cannot replay an ambiguously delivered command.
       */
      readonly terminal: boolean;
    }
  | {
      readonly kind: "request-rejected";
    }
  | {
      readonly kind: "cancelled";
    }
  | {
      /**
       * The provider delivery may have completed after lease ownership became uncertain. When an
       * exact response was observed it is retained here so the receipt fingerprints that response,
       * never a synthetic cancellation. A null response still closes the receipt fail-closed.
       */
      readonly kind: "delivery-unknown";
      readonly response: BackendCapabilityGatewayResponse | null;
    };

export type BackendCapabilityCoordinationSettlementResult =
  | {
      readonly settled: true;
      readonly terminal: boolean;
      readonly receipt: "completed" | "retained" | "not-reserved";
    }
  | {
      readonly settled: false;
      readonly terminal: true;
      readonly reason: BackendCapabilityCoordinationDeferredReason;
    };

export interface BackendCapabilityDistributedCoordinationSession {
  admitProvider(
    providerId: BackendRemoteProviderId,
    options?: Readonly<{ signal?: AbortSignal }>
  ): Promise<BackendCapabilityCoordinationAdmissionResult>;
  renewProviderLease(
    options?: Readonly<{ signal?: AbortSignal }>
  ): Promise<BackendCapabilityCoordinationRenewResult>;
  settleProviderAttempt(
    outcome: BackendCapabilityCoordinatedAttemptOutcome,
    options?: Readonly<{ signal?: AbortSignal }>
  ): Promise<BackendCapabilityCoordinationSettlementResult>;
  finalizeWithoutActiveProvider(
    outcome: "cancelled" | "providers-exhausted",
    options?: Readonly<{ signal?: AbortSignal }>
  ): Promise<BackendCapabilityCoordinationSettlementResult>;
}

export type BackendCapabilityCoordinationBeginResult =
  | {
      readonly mode: "local-process";
      readonly reason: "distribution-disabled";
    }
  | {
      readonly mode: "distributed";
      readonly session: BackendCapabilityDistributedCoordinationSession;
    }
  | {
      readonly mode: "deferred";
      readonly reason: BackendCapabilityCoordinationDeferredReason;
    };

export interface ActiveProviderAttempt {
  readonly providerId: BackendRemoteProviderId;
  readonly slot: number;
  readonly resourceId: string;
  readonly leaseToken: string;
  readonly ttlMs: number;
}

export function defaultRuntime(): BackendCapabilityCoordinationRuntime {
  return {
    now: Date.now,
    nonce: randomUUID,
  };
}

export function leaseTtlMs(maxExecutionMs: number): number {
  return Math.min(
    MAX_LEASE_MS,
    Math.max(MIN_LEASE_MS, maxExecutionMs + LEASE_GRACE_MS)
  );
}

export function circuitTtlMs(cooldownMs: number): number {
  return Math.min(
    7 * 24 * 60 * 60 * 1_000,
    Math.max(60 * 60 * 1_000, cooldownMs * 2)
  );
}

export function slotStart(
  command: BackendCapabilityGatewayCommand,
  providerId: BackendRemoteProviderId,
  maximumSlots: number
): number {
  const digest = createHash("sha256")
    .update(
      canonicalJsonStringify([
        "toonstudio.backend-capability-slot.v1",
        providerId,
        command.workload,
        command.idempotencyKey,
      ]),
      "utf8"
    )
    .digest();
  return digest.readUInt32BE(0) % maximumSlots;
}

export function outcomeFingerprint(
  providerId: BackendRemoteProviderId | null,
  command: BackendCapabilityGatewayCommand,
  outcome:
    | BackendCapabilityGatewayResponse
    | Readonly<{
        kind:
          | "cancelled"
          | "delivery-unknown"
          | "provider-failure"
          | "providers-exhausted"
          | "request-rejected";
      }>
): `sha256:${string}` {
  const canonical = canonicalJsonStringify({
    domain: "toonstudio.backend-capability-coordination-outcome.v1",
    providerId,
    idempotencyKey: command.idempotencyKey,
    workload: command.workload,
    outcome,
  });
  return `sha256:${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}

export function requestFingerprint(
  command: BackendCapabilityGatewayCommand
): `sha256:${string}` {
  const canonical = canonicalJsonStringify({
    domain: "toonstudio.backend-capability-coordination-request.v1",
    tenantId: command.tenantId,
    workload: command.workload,
    command: {
      capability: command.capability,
      estimatedCostUnits: command.estimatedCostUnits,
      estimatedDurationMs: command.estimatedDurationMs,
      durability: command.durability,
      idempotencyKey: command.idempotencyKey,
      idempotent: command.idempotent,
    },
    payload: command.payload,
  });
  return `sha256:${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}

export function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted ?? false;
}
