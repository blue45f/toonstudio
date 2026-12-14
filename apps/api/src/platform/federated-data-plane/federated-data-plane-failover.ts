import { FEDERATED_DATA_PLANE_POLICY } from "./federated-data-plane-policy.generated";
import type {
  FederatedDataPlanePolicyDefinition,
  FederatedDataPlaneRoutingPlan,
  FederatedDataPlaneRoutingRequest,
  FederatedDataPlaneSelectedTarget,
} from "./federated-data-plane.contract";
import type { FederatedDataPlaneRouter } from "./federated-data-plane-routing";

export type CircuitBreakerState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  readonly failureThreshold?: number;
  readonly baseCooldownMs?: number;
  readonly maxCooldownMs?: number;
  readonly halfOpenJitterRatio?: number;
  readonly random?: () => number;
  readonly now?: () => number;
}

export interface ShardCircuitSnapshot {
  readonly shardId: string;
  readonly state: CircuitBreakerState;
  readonly consecutiveFailures: number;
  readonly openStreak: number;
  readonly openedAtMs: number | null;
  readonly nextProbeAtMs: number | null;
  readonly probeInFlight: boolean;
}

export interface CircuitPermit {
  readonly allowed: boolean;
  readonly state: CircuitBreakerState;
  readonly isHalfOpenProbe: boolean;
  readonly retryAfterMs: number;
}

export class FederatedDataPlaneFailoverError extends Error {
  readonly routeId: string;
  readonly reason: string;
  readonly attemptedShardIds: readonly string[];
  readonly failClosed: boolean;

  constructor(
    message: string,
    details: {
      readonly routeId: string;
      readonly reason: string;
      readonly attemptedShardIds: readonly string[];
      readonly failClosed: boolean;
      readonly cause?: unknown;
    },
  ) {
    super(message, details.cause !== undefined ? { cause: details.cause } : undefined);
    this.name = "FederatedDataPlaneFailoverError";
    this.routeId = details.routeId;
    this.reason = details.reason;
    this.attemptedShardIds = Object.freeze([...details.attemptedShardIds]);
    this.failClosed = details.failClosed;
  }
}

interface MutableCircuitEntry {
  state: CircuitBreakerState;
  consecutiveFailures: number;
  openStreak: number;
  openedAtMs: number | null;
  nextProbeAtMs: number | null;
  probeInFlight: boolean;
}

function clampUnitRandom(raw: number): number {
  if (!Number.isFinite(raw)) return 0.5;
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  return raw;
}

/**
 * 샤드별 회로 차단기(Closed -> Open -> Half-Open with bounded jitter).
 * Half-Open 구간에서 단일 프로브만 허용해 동시 다발 재시도 폭주(thundering herd)를 차단한다.
 */
export class FederatedDataPlaneCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly baseCooldownMs: number;
  private readonly maxCooldownMs: number;
  private readonly halfOpenJitterRatio: number;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly entries = new Map<string, MutableCircuitEntry>();

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = Math.max(1, Math.floor(options.failureThreshold ?? 3));
    this.baseCooldownMs = Math.max(10, Math.floor(options.baseCooldownMs ?? 5_000));
    this.maxCooldownMs = Math.max(
      this.baseCooldownMs,
      Math.floor(options.maxCooldownMs ?? 60_000),
    );
    const ratio = options.halfOpenJitterRatio ?? 0.25;
    this.halfOpenJitterRatio = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0.25;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
  }

  private getOrCreate(shardId: string): MutableCircuitEntry {
    let entry = this.entries.get(shardId);
    if (!entry) {
      entry = {
        state: "closed",
        consecutiveFailures: 0,
        openStreak: 0,
        openedAtMs: null,
        nextProbeAtMs: null,
        probeInFlight: false,
      };
      this.entries.set(shardId, entry);
    }
    return entry;
  }

  canRouteToShard(shardId: string, nowMs: number = this.now()): boolean {
    const entry = this.entries.get(shardId);
    if (!entry) return true;
    if (entry.state === "closed") return true;
    if (!Number.isFinite(nowMs)) return false;
    if (entry.state === "open") {
      return entry.nextProbeAtMs !== null && Number.isFinite(entry.nextProbeAtMs) && nowMs >= entry.nextProbeAtMs;
    }
    return !entry.probeInFlight;
  }

  acquirePermit(shardId: string, nowMs: number = this.now()): CircuitPermit {
    const entry = this.getOrCreate(shardId);
    if (entry.state === "closed") {
      return { allowed: true, state: "closed", isHalfOpenProbe: false, retryAfterMs: 0 };
    }
    if (!Number.isFinite(nowMs)) {
      return { allowed: false, state: entry.state, isHalfOpenProbe: false, retryAfterMs: this.baseCooldownMs };
    }
    if (entry.state === "open") {
      const nextProbeAtMs = entry.nextProbeAtMs !== null && Number.isFinite(entry.nextProbeAtMs)
        ? entry.nextProbeAtMs
        : nowMs + this.baseCooldownMs;
      if (nowMs < nextProbeAtMs) {
        return {
          allowed: false,
          state: "open",
          isHalfOpenProbe: false,
          retryAfterMs: nextProbeAtMs - nowMs,
        };
      }
      entry.state = "half-open";
      entry.probeInFlight = true;
      return { allowed: true, state: "half-open", isHalfOpenProbe: true, retryAfterMs: 0 };
    }
    if (!entry.probeInFlight) {
      entry.probeInFlight = true;
      return { allowed: true, state: "half-open", isHalfOpenProbe: true, retryAfterMs: 0 };
    }
    return { allowed: false, state: "half-open", isHalfOpenProbe: false, retryAfterMs: 0 };
  }

  recordSuccess(shardId: string): void {
    const entry = this.getOrCreate(shardId);
    entry.state = "closed";
    entry.consecutiveFailures = 0;
    entry.openStreak = 0;
    entry.openedAtMs = null;
    entry.nextProbeAtMs = null;
    entry.probeInFlight = false;
  }

  recordFailure(shardId: string, nowMs: number = this.now()): void {
    const entry = this.getOrCreate(shardId);
    const wasHalfOpen = entry.state === "half-open";
    entry.probeInFlight = false;
    entry.consecutiveFailures += 1;

    if (!wasHalfOpen && entry.consecutiveFailures < this.failureThreshold) {
      return;
    }

    entry.openStreak += 1;
    const exponent = Math.min(10, entry.openStreak - 1);
    const baseDelay = Math.min(this.maxCooldownMs, this.baseCooldownMs * 2 ** exponent);
    const jitterMs = Math.round(
      baseDelay * this.halfOpenJitterRatio * clampUnitRandom(this.random()),
    );
    entry.state = "open";
    entry.openedAtMs = nowMs;
    entry.nextProbeAtMs = nowMs + baseDelay + jitterMs;
  }

  getSnapshot(shardId: string): ShardCircuitSnapshot {
    const entry = this.entries.get(shardId);
    if (!entry) {
      return {
        shardId,
        state: "closed",
        consecutiveFailures: 0,
        openStreak: 0,
        openedAtMs: null,
        nextProbeAtMs: null,
        probeInFlight: false,
      };
    }
    return { shardId, ...entry };
  }

  listSnapshots(): readonly ShardCircuitSnapshot[] {
    return [...this.entries.keys()].map((shardId) => this.getSnapshot(shardId));
  }
}

export interface FederatedReadExecutionContext {
  readonly isHalfOpenProbe: boolean;
  readonly isFallback: boolean;
}

export interface FederatedPrimaryDbFallbackContext {
  readonly routeId: string;
  readonly reason: string;
  readonly attemptedShardIds: readonly string[];
}

export interface FederatedFailoverExecuteOptions<T> {
  /**
   * `allowReadFallback: true` 읽기 경로에서만 사용하는 Primary DB 폴백 실행기.
   * 인증·세션·결제·원장·쓰기 경로(`allowReadFallback: false`)에서는 절대 호출되지 않는다.
   */
  readonly primaryDbReadFallback?: (
    context: FederatedPrimaryDbFallbackContext,
  ) => Promise<T>;
}

export interface FederatedFailoverExecutionResult<T> {
  readonly value: T;
  readonly routeId: string;
  readonly target: FederatedDataPlaneSelectedTarget | null;
  readonly usedFallback: boolean;
  readonly primaryDbFallback: boolean;
  readonly attemptedShardIds: readonly string[];
}

export interface FederatedDataPlaneFailoverCoordinatorOptions {
  readonly router: FederatedDataPlaneRouter | null;
  readonly circuitBreaker?: FederatedDataPlaneCircuitBreaker;
  readonly policy?: FederatedDataPlanePolicyDefinition;
  readonly now?: () => number;
}

/**
 * 연합 데이터 플레인 읽기 폴백 및 fail-closed 실행 조정기.
 * - `allowReadFallback: true`(카탈로그/분석 읽기): Cloudflare D1 / Turso / GCP BigQuery·MotherDuck / Primary DB 읽기 폴백 허용
 * - `allowReadFallback: false`(인증/세션/결제/원장/쓰기): 재시도·읽기 복제 폴백을 금지하고 fail-closed 종료
 */
export class FederatedDataPlaneFailoverCoordinator {
  private readonly policy: FederatedDataPlanePolicyDefinition;
  private readonly now: () => number;
  readonly circuitBreaker: FederatedDataPlaneCircuitBreaker;

  constructor(private readonly options: FederatedDataPlaneFailoverCoordinatorOptions) {
    this.policy = options.policy ?? FEDERATED_DATA_PLANE_POLICY;
    this.now = options.now ?? Date.now;
    this.circuitBreaker =
      options.circuitBreaker ?? new FederatedDataPlaneCircuitBreaker({ now: this.now });
  }

  async planWithCircuitFilter(
    request: FederatedDataPlaneRoutingRequest,
  ): Promise<FederatedDataPlaneRoutingPlan | null> {
    if (!this.options.router) return null;
    const route = this.policy.routes[request.routeId];
    if (!route) {
      return {
        outcome: "rejected",
        routeId: request.routeId,
        reason: "POLICY_INVALID",
        rejectedShardIds: [],
      };
    }

    const nowMs = this.now();
    const excluded = new Set(request.excludedShardIds ?? []);
    if (route.allowReadFallback) {
      for (const candidate of route.candidates) {
        if (!this.circuitBreaker.canRouteToShard(candidate, nowMs)) {
          excluded.add(candidate);
        }
      }
    }

    return this.options.router.plan({
      ...request,
      excludedShardIds: [...excluded],
    });
  }

  async executeWithFailover<T>(
    request: FederatedDataPlaneRoutingRequest,
    executeOnTarget: (
      target: FederatedDataPlaneSelectedTarget,
      context: FederatedReadExecutionContext,
    ) => Promise<T>,
    options: FederatedFailoverExecuteOptions<T> = {},
  ): Promise<FederatedFailoverExecutionResult<T>> {
    const route = this.policy.routes[request.routeId];
    if (!route) {
      throw new FederatedDataPlaneFailoverError(
        `Unknown federated route: ${request.routeId}`,
        {
          routeId: request.routeId,
          reason: "POLICY_INVALID",
          attemptedShardIds: [],
          failClosed: true,
        },
      );
    }

    const plan = await this.planWithCircuitFilter(request);
    if (!plan) {
      if (route.allowReadFallback && options.primaryDbReadFallback) {
        const value = await options.primaryDbReadFallback({
          routeId: request.routeId,
          reason: "FEDERATED_ROUTER_DISABLED",
          attemptedShardIds: [],
        });
        return {
          value,
          routeId: request.routeId,
          target: null,
          usedFallback: true,
          primaryDbFallback: true,
          attemptedShardIds: [],
        };
      }
      throw new FederatedDataPlaneFailoverError(
        `Federated data plane is disabled for fail-closed route ${request.routeId}`,
        {
          routeId: request.routeId,
          reason: "AUTHORITY_UNAVAILABLE",
          attemptedShardIds: [],
          failClosed: true,
        },
      );
    }

    if (plan.outcome === "rejected") {
      if (route.allowReadFallback && options.primaryDbReadFallback) {
        const value = await options.primaryDbReadFallback({
          routeId: request.routeId,
          reason: plan.reason,
          attemptedShardIds: plan.rejectedShardIds,
        });
        return {
          value,
          routeId: request.routeId,
          target: null,
          usedFallback: true,
          primaryDbFallback: true,
          attemptedShardIds: [...plan.rejectedShardIds],
        };
      }
      throw new FederatedDataPlaneFailoverError(
        `Federated route ${request.routeId} rejected: ${plan.reason}`,
        {
          routeId: request.routeId,
          reason: plan.reason,
          attemptedShardIds: plan.rejectedShardIds,
          failClosed: true,
        },
      );
    }

    // `allowReadFallback === false` 경로(인증·세션·결제·원장·쓰기)는 복제 폴백을 금지하고 primary만 실행한다.
    const candidates: readonly FederatedDataPlaneSelectedTarget[] = route.allowReadFallback
      ? [plan.primary, ...plan.retries]
      : [plan.primary];

    const attemptedShardIds: string[] = [];
    let lastError: unknown;

    for (let index = 0; index < candidates.length; index += 1) {
      const target = candidates[index];
      const nowMs = this.now();
      const permit = this.circuitBreaker.acquirePermit(target.shardId, nowMs);
      if (!permit.allowed) {
        if (!route.allowReadFallback) {
          throw new FederatedDataPlaneFailoverError(
            `Authoritative shard ${target.shardId} circuit is ${permit.state} (fail-closed)`,
            {
              routeId: request.routeId,
              reason: "CIRCUIT_OPEN_FAIL_CLOSED",
              attemptedShardIds,
              failClosed: true,
            },
          );
        }
        continue;
      }

      try {
        attemptedShardIds.push(target.shardId);
        const value = await executeOnTarget(target, {
          isHalfOpenProbe: permit.isHalfOpenProbe,
          isFallback: index > 0 || target.fallback,
        });
        this.circuitBreaker.recordSuccess(target.shardId);
        return {
          value,
          routeId: request.routeId,
          target,
          usedFallback: index > 0 || target.fallback,
          primaryDbFallback: false,
          attemptedShardIds,
        };
      } catch (error) {
        lastError = error;
        this.circuitBreaker.recordFailure(target.shardId, this.now());
        if (!route.allowReadFallback) {
          throw new FederatedDataPlaneFailoverError(
            `Fail-closed failure on authoritative shard ${target.shardId}`,
            {
              routeId: request.routeId,
              reason: "AUTHORITY_EXECUTION_FAILED",
              attemptedShardIds,
              failClosed: true,
              cause: error,
            },
          );
        }
      }
    }

    if (route.allowReadFallback && options.primaryDbReadFallback) {
      const value = await options.primaryDbReadFallback({
        routeId: request.routeId,
        reason: "ALL_SHARDS_EXHAUSTED",
        attemptedShardIds,
      });
      return {
        value,
        routeId: request.routeId,
        target: null,
        usedFallback: true,
        primaryDbFallback: true,
        attemptedShardIds,
      };
    }

    throw new FederatedDataPlaneFailoverError(
      `All federated candidates exhausted for route ${request.routeId}`,
      {
        routeId: request.routeId,
        reason: "ALL_SHARDS_EXHAUSTED",
        attemptedShardIds,
        failClosed: !route.allowReadFallback,
        cause: lastError,
      },
    );
  }
}
