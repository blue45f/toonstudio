import { Inject, Injectable } from "@nestjs/common";

import {
  BackendCapabilityCoordinationGate,
  type BackendCapabilityCoordinatedAdmission,
  type BackendCapabilityCoordinationDeferredReason,
  type BackendCapabilityDistributedCoordinationSession,
} from "./backend-capability-coordination-gate";
import {
  BackendCapabilityGatewayCommandSchema,
  canonicalJsonStringify,
  type BackendCapabilityGatewayCommand,
  type BackendCapabilityGatewayResponse,
} from "./backend-capability-gateway-contract";
import {
  GatewayTransportError,
  cancelResponseBody,
  createBoundedAbortScope,
  createEnvelope,
  gatewayUrl,
  isBackendCapabilityGatewayContentType,
  isRetryableHttpStatus,
  parseGatewayResponse,
  readBoundedResponse,
  requestInit,
  utf8Bytes,
  type BackendCapabilityGatewayAttempt,
  type BackendCapabilityGatewayDispatchOptions,
  type BackendCapabilityGatewayDispatchResult,
  type BackendCapabilityGatewayReconciliation,
  type BackendCapabilityGatewayRuntime,
  type BoundedAbortScope,
  type CoordinatedProviderAttemptResult,
  type GatewayProviderAttemptResult,
} from "./backend-capability-gateway-transport";
import {
  BACKEND_GATEWAY_HARD_MAX_BODY_BYTES,
  BACKEND_REMOTE_PROVIDER_IDS,
  type BackendCapabilityPolicy,
  type BackendCapabilityRequest,
  type BackendRemoteProviderId,
} from "./backend-capability-policy";
import {
  BACKEND_CAPABILITY_POLICY,
  BackendCapabilityRouter,
} from "./backend-capability-router";

export const BACKEND_CAPABILITY_GATEWAY_RUNTIME = Symbol(
  "BACKEND_CAPABILITY_GATEWAY_RUNTIME"
);

export type {
  BackendCapabilityGatewayAttempt,
  BackendCapabilityGatewayDispatchOptions,
  BackendCapabilityGatewayDispatchResult,
  BackendCapabilityGatewayReconciliation,
  BackendCapabilityGatewayRuntime,
};

/**
 * Executes only optional, reconstructable workloads through one versioned HTTPS gateway contract.
 * It never truncates payloads, lowers fidelity, changes a requested workload or routes core
 * authority operations. An incapable provider is skipped or returns a retryable rejection.
 */
@Injectable()
export class BackendCapabilityGatewayDispatcher {
  constructor(
    @Inject(BACKEND_CAPABILITY_POLICY)
    private readonly policy: BackendCapabilityPolicy,
    @Inject(BackendCapabilityRouter)
    private readonly router: BackendCapabilityRouter,
    @Inject(BACKEND_CAPABILITY_GATEWAY_RUNTIME)
    private readonly runtime: BackendCapabilityGatewayRuntime,
    @Inject(BackendCapabilityCoordinationGate)
    private readonly coordinationGate: BackendCapabilityCoordinationGate
  ) {}

  async dispatch(
    commandInput: unknown,
    options: BackendCapabilityGatewayDispatchOptions = {}
  ): Promise<BackendCapabilityGatewayDispatchResult> {
    const parsedCommand =
      BackendCapabilityGatewayCommandSchema.safeParse(commandInput);
    if (!parsedCommand.success) {
      return {
        ok: false,
        coordinationMode: "unresolved",
        reason: "invalid-command",
        attempts: [],
      };
    }
    if (options.signal?.aborted) {
      return {
        ok: false,
        coordinationMode: "unresolved",
        reason: "aborted",
        attempts: [],
      };
    }

    const command = parsedCommand.data;
    const createdAtMs = this.runtime.now();
    const createdAt = new Date(createdAtMs).toISOString();
    const nonce = this.runtime.nonce();
    let maximumEnvelopeBody: string;
    try {
      const longestProviderId = BACKEND_REMOTE_PROVIDER_IDS.reduce(
        (longest, providerId) =>
          providerId.length > longest.length ? providerId : longest
      );
      // Provider is part of the signed body, so size against the longest configured ID.
      maximumEnvelopeBody = canonicalJsonStringify(
        createEnvelope(command, longestProviderId, createdAt, nonce)
      );
    } catch {
      return {
        ok: false,
        coordinationMode: "unresolved",
        reason: "invalid-command",
        attempts: [],
      };
    }
    const payloadBytes = utf8Bytes(maximumEnvelopeBody);
    if (payloadBytes > BACKEND_GATEWAY_HARD_MAX_BODY_BYTES) {
      return {
        ok: false,
        coordinationMode: "unresolved",
        reason: "payload-too-large",
        attempts: [],
      };
    }

    const coordination = this.coordinationGate.begin(command, options);
    if (coordination.mode === "deferred") {
      if (coordination.reason === "aborted") {
        return {
          ok: false,
          coordinationMode: "unresolved",
          reason: "aborted",
          attempts: [],
        };
      }
      return {
        ok: false,
        coordinationMode: "distributed",
        reason: "coordination-deferred",
        coordinationReason: coordination.reason,
        attempts: [],
      };
    }
    const coordinationMode = coordination.mode;
    const coordinationSession =
      coordination.mode === "distributed" ? coordination.session : null;

    const request: BackendCapabilityRequest = {
      capability: command.capability,
      workload: command.workload,
      estimatedCostUnits: command.estimatedCostUnits,
      estimatedDurationMs: command.estimatedDurationMs,
      payloadBytes,
      // Cold starts and queue wait are acceptable; fidelity and correctness are not negotiable.
      coldStartTolerant: true,
      durability: command.durability,
    };
    const excluded = new Set<BackendRemoteProviderId>();
    const attempts: BackendCapabilityGatewayAttempt[] = [];
    const maxAttempts = command.idempotent
      ? this.policy.gatewayMaxAttempts
      : 1;

    while (attempts.length < maxAttempts) {
      if (options.signal?.aborted) {
        await coordinationSession?.finalizeWithoutActiveProvider("cancelled");
        return {
          ok: false,
          coordinationMode,
          reason: "aborted",
          attempts,
        };
      }
      const lease = this.router.acquire(request, this.runtime.now(), excluded);
      if (!lease || lease.providerId === "local") {
        lease?.release("cancelled", this.runtime.now());
        if (coordinationSession) {
          const finalized =
            await coordinationSession.finalizeWithoutActiveProvider(
              "providers-exhausted"
            );
          if (!finalized.settled) {
            return {
              ok: false,
              coordinationMode,
              reason: "coordination-deferred",
              coordinationReason: finalized.reason,
              attempts,
            };
          }
        }
        return {
          ok: false,
          coordinationMode,
          reason: attempts.length > 0 ? "providers-exhausted" : "unavailable",
          attempts,
        };
      }

      const providerId = lease.providerId;
      excluded.add(providerId);
      const provider = this.policy.providers[providerId];
      const body = canonicalJsonStringify(
        createEnvelope(command, providerId, createdAt, nonce)
      );
      if (
        utf8Bytes(body) > provider.maxPayloadBytes ||
        utf8Bytes(body) > BACKEND_GATEWAY_HARD_MAX_BODY_BYTES
      ) {
        // No request was sent, and payloads are never truncated. Try a larger exact executor.
        lease.release("request-rejected", this.runtime.now());
        attempts.push({
          providerId,
          placementRole: lease.placementRole,
          selectionReason: lease.selectionReason,
          outcome: "request-rejected",
        });
        continue;
      }

      let coordinatedAdmission: BackendCapabilityCoordinatedAdmission | null =
        null;
      if (coordinationSession) {
        const admission = await coordinationSession.admitProvider(
          providerId,
          options
        );
        if (!admission.admitted) {
          lease.release("coordination-deferred", this.runtime.now());
          await coordinationSession.finalizeWithoutActiveProvider(
            admission.reason === "aborted"
              ? "cancelled"
              : "providers-exhausted"
          );
          if (admission.reason === "aborted") {
            return {
              ok: false,
              coordinationMode,
              reason: "aborted",
              attempts,
            };
          }
          return {
            ok: false,
            coordinationMode,
            reason: "coordination-deferred",
            coordinationReason: admission.reason,
            attempts,
          };
        }
        coordinatedAdmission = admission.admission;
      }

      const coordinatedAttempt =
        coordinationSession && coordinatedAdmission
          ? await this.attemptProviderWithCoordination(
              coordinationSession,
              coordinatedAdmission,
              providerId,
              command,
              body,
              options.signal
            )
          : {
              attempted: await this.attemptProvider(
                providerId,
                command,
                body,
                options.signal
              ),
            };
      const { attempted } = coordinatedAttempt;
      lease.release(attempted.leaseOutcome, this.runtime.now());
      attempts.push({
        providerId,
        placementRole: lease.placementRole,
        selectionReason: lease.selectionReason,
        outcome: attempted.attemptOutcome,
      });

      if (coordinatedAttempt.renewalFailure) {
        const settled = await coordinationSession?.settleProviderAttempt({
          kind: "delivery-unknown",
          response: attempted.response ?? null,
        });
        return {
          ok: false,
          coordinationMode,
          reason: "delivery-unknown",
          coordinationReason: "reconciliation-required",
          reconciliation: {
            state: "required",
            cause: coordinatedAttempt.renewalFailure,
            providerResponse: attempted.response ?? null,
            ...(
              settled && !settled.settled
                ? { settlementReason: settled.reason }
                : {}
            ),
          },
          attempts,
        };
      }
      if (attempted.response) {
        if (coordinationSession) {
          const settled = await coordinationSession.settleProviderAttempt({
            kind: attempted.response.outcome,
            response: attempted.response,
          });
          if (!settled.settled) {
            return {
              ok: false,
              coordinationMode,
              reason: "coordination-deferred",
              coordinationReason: settled.reason,
              attempts,
            };
          }
        }
        return {
          ok: true,
          coordinationMode,
          providerId,
          placementRole: lease.placementRole,
          selectionReason: lease.selectionReason,
          outcome: attempted.response.outcome,
          result: attempted.response.result,
          attempts,
        };
      }
      if (attempted.externalAbort) {
        await coordinationSession?.settleProviderAttempt({
          kind: "cancelled",
        });
        return {
          ok: false,
          coordinationMode,
          reason: "aborted",
          attempts,
        };
      }
      if (attempted.leaseOutcome === "request-rejected") {
        if (coordinationSession) {
          const settled = await coordinationSession.settleProviderAttempt({
            kind: "request-rejected",
          });
          if (!settled.settled) {
            return {
              ok: false,
              coordinationMode,
              reason: "coordination-deferred",
              coordinationReason: settled.reason,
              attempts,
            };
          }
        }
        return {
          ok: false,
          coordinationMode,
          reason: "request-rejected",
          attempts,
        };
      }
      const terminalFailure =
        !command.idempotent || attempts.length >= maxAttempts;
      if (coordinationSession) {
        const settled = await coordinationSession.settleProviderAttempt({
          kind: "provider-failure",
          terminal: terminalFailure,
        });
        if (!settled.settled) {
          return {
            ok: false,
            coordinationMode,
            reason: "coordination-deferred",
            coordinationReason: settled.reason,
            attempts,
          };
        }
      }
      if (!command.idempotent) {
        return {
          ok: false,
          coordinationMode,
          reason: "delivery-unknown",
          attempts,
        };
      }
      if (terminalFailure) {
        return {
          ok: false,
          coordinationMode,
          reason: "providers-exhausted",
          attempts,
        };
      }
    }

    if (coordinationSession) {
      const finalized =
        await coordinationSession.finalizeWithoutActiveProvider(
          "providers-exhausted"
        );
      if (!finalized.settled) {
        return {
          ok: false,
          coordinationMode,
          reason: "coordination-deferred",
          coordinationReason: finalized.reason,
          attempts,
        };
      }
    }
    return {
      ok: false,
      coordinationMode,
      reason: "providers-exhausted",
      attempts,
    };
  }

  private async attemptProviderWithCoordination(
    session: BackendCapabilityDistributedCoordinationSession,
    admission: BackendCapabilityCoordinatedAdmission,
    providerId: BackendRemoteProviderId,
    command: BackendCapabilityGatewayCommand,
    body: string,
    callerSignal: AbortSignal | undefined
  ): Promise<CoordinatedProviderAttemptResult> {
    const controller = new AbortController();
    const onCallerAbort = () => controller.abort(callerSignal?.reason);
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    if (callerSignal?.aborted) onCallerAbort();

    const renewalIntervalMs = Math.max(
      1_000,
      Math.floor(admission.leaseTtlMs / 2)
    );
    let stopped = false;
    let renewalFailure:
      | BackendCapabilityCoordinationDeferredReason
      | undefined;
    let renewalTimer: ReturnType<typeof setTimeout> | undefined;
    let renewalInFlight: Promise<void> | null = null;

    const scheduleRenewal = () => {
      renewalTimer = setTimeout(() => {
        renewalInFlight = (async () => {
          const renewed = await session.renewProviderLease();
          if (!renewed.renewed) {
            renewalFailure = renewed.reason;
            controller.abort(
              new Error("backend capability coordination lease renewal failed")
            );
            return;
          }
          if (!stopped) scheduleRenewal();
        })();
      }, renewalIntervalMs);
      renewalTimer.unref?.();
    };
    scheduleRenewal();

    let attempted: GatewayProviderAttemptResult;
    try {
      attempted = await this.attemptProvider(
        providerId,
        command,
        body,
        controller.signal
      );
    } finally {
      stopped = true;
      if (renewalTimer) clearTimeout(renewalTimer);
      await renewalInFlight;
      callerSignal?.removeEventListener("abort", onCallerAbort);
    }
    return {
      attempted,
      ...(renewalFailure ? { renewalFailure } : {}),
    };
  }

  private async attemptProvider(
    providerId: BackendRemoteProviderId,
    command: BackendCapabilityGatewayCommand,
    body: string,
    externalSignal: AbortSignal | undefined
  ): Promise<GatewayProviderAttemptResult> {
    const provider = this.policy.providers[providerId];
    let abortScope: BoundedAbortScope | undefined;
    try {
      abortScope = createBoundedAbortScope(
        provider.maxExecutionMs,
        externalSignal
      );
      const response = await this.runtime.fetch(
        gatewayUrl(provider.baseUrl ?? ""),
        {
          ...requestInit(
            body,
            provider.authToken ?? "",
            command.idempotencyKey
          ),
          signal: abortScope.signal,
        }
      );

      if (!response.ok) {
        await cancelResponseBody(response);
        const providerFailure = isRetryableHttpStatus(response.status);
        return {
          leaseOutcome: providerFailure
            ? "provider-failure"
            : "request-rejected",
          attemptOutcome: providerFailure
            ? "provider-failure"
            : "request-rejected",
        };
      }
      const contentType = response.headers.get("content-type");
      if (!isBackendCapabilityGatewayContentType(contentType)) {
        await cancelResponseBody(response);
        throw new GatewayTransportError("invalid-response");
      }
      const responseText = await readBoundedResponse(
        response,
        provider.maxResponseBytes,
        abortScope.signal
      );
      const gatewayResponse = parseGatewayResponse(
        responseText,
        providerId,
        command.idempotencyKey
      );
      if (gatewayResponse.outcome === "rejected") {
        const providerFailure = gatewayResponse.retryable;
        return {
          leaseOutcome: providerFailure
            ? "provider-failure"
            : "request-rejected",
          attemptOutcome: providerFailure
            ? "provider-failure"
            : "request-rejected",
        };
      }
      return {
        leaseOutcome: "success",
        attemptOutcome: gatewayResponse.outcome,
        response: gatewayResponse as BackendCapabilityGatewayResponse & {
          outcome: "completed" | "accepted" | "duplicate";
        },
      };
    } catch (error) {
      const externalAbort =
        abortScope?.externalAborted() ??
        (error instanceof GatewayTransportError && error.kind === "aborted");
      return {
        leaseOutcome: externalAbort ? "cancelled" : "provider-failure",
        attemptOutcome: "provider-failure",
        ...(externalAbort ? { externalAbort: true } : {}),
      };
    } finally {
      abortScope?.dispose();
    }
  }
}
