import { describe, expect, it, vi } from "vitest";

import {
  FederatedDataPlaneCircuitBreaker,
  FederatedDataPlaneFailoverCoordinator,
  FederatedDataPlaneFailoverError,
} from "./federated-data-plane-failover";
import { FEDERATED_DATA_PLANE_POLICY } from "./federated-data-plane-policy.generated";
import { FederatedDataPlaneRouter } from "./federated-data-plane-routing";
import type { FederatedDataPlaneQuotaSnapshot } from "./federated-data-plane.contract";

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);

function healthySnapshot(
  shardId: string,
  nowMs: number,
): FederatedDataPlaneQuotaSnapshot {
  const shard = FEDERATED_DATA_PLANE_POLICY.shards[shardId];
  if (!shard) {
    throw new Error(`Unknown shard in test fixture: ${shardId}`);
  }
  return {
    shardId,
    providerId: shard.provider,
    health: "healthy",
    usageRatio: 0.15,
    observedAtEpochMs: nowMs - 1_000,
    staleAfterMs: 120_000,
  };
}

function createRouter(
  enabledShardIds: readonly string[],
  getNow: () => number,
): FederatedDataPlaneRouter {
  return new FederatedDataPlaneRouter({
    enabledShardIds,
    now: getNow,
    snapshots: {
      readSnapshot: async (shardId) =>
        enabledShardIds.includes(shardId)
          ? healthySnapshot(shardId, getNow())
          : null,
    },
  });
}

describe("FederatedDataPlaneCircuitBreaker", () => {
  it("opens after threshold with half-open jitter, prevents stampede probes, and closes on recovery", () => {
    let nowMs = NOW;
    const breaker = new FederatedDataPlaneCircuitBreaker({
      failureThreshold: 2,
      baseCooldownMs: 4_000,
      maxCooldownMs: 32_000,
      halfOpenJitterRatio: 0.25,
      random: () => 0.5, // jitter = 4000 * 0.25 * 0.5 = 500ms -> 4500ms
      now: () => nowMs,
    });

    breaker.recordFailure("d1-edge-index", nowMs);
    expect(breaker.getSnapshot("d1-edge-index").state).toBe("closed");

    breaker.recordFailure("d1-edge-index", nowMs);
    const openSnap = breaker.getSnapshot("d1-edge-index");
    expect(openSnap.state).toBe("open");
    expect(openSnap.nextProbeAtMs).toBe(NOW + 4_500);
    expect(breaker.acquirePermit("d1-edge-index", NOW + 4_499).allowed).toBe(false);

    // 쿨다운 + 지터 경과 후 첫 번째 요청만 half-open 프로브를 획득하고 동시 요청은 차단한다.
    nowMs = NOW + 4_500;
    const probe1 = breaker.acquirePermit("d1-edge-index", nowMs);
    const probe2 = breaker.acquirePermit("d1-edge-index", nowMs);
    expect(probe1).toEqual({
      allowed: true,
      state: "half-open",
      isHalfOpenProbe: true,
      retryAfterMs: 0,
    });
    expect(probe2).toEqual({
      allowed: false,
      state: "half-open",
      isHalfOpenProbe: false,
      retryAfterMs: 0,
    });

    // half-open 프로브 실패 시 지수 백오프(8000ms + 1000ms jitter)로 재차단한다.
    breaker.recordFailure("d1-edge-index", nowMs);
    const reopened = breaker.getSnapshot("d1-edge-index");
    expect(reopened.state).toBe("open");
    expect(reopened.openStreak).toBe(2);
    expect(reopened.nextProbeAtMs).toBe(nowMs + 9_000);

    nowMs += 9_000;
    const probe3 = breaker.acquirePermit("d1-edge-index", nowMs);
    expect(probe3.isHalfOpenProbe).toBe(true);
    breaker.recordSuccess("d1-edge-index");
    expect(breaker.getSnapshot("d1-edge-index")).toMatchObject({
      state: "closed",
      consecutiveFailures: 0,
      openStreak: 0,
      probeInFlight: false,
    });
  });
});

describe("FederatedDataPlaneFailoverCoordinator", () => {
  it("fails over public-catalog-read between Cloudflare D1 and Turso/Primary DB and restores after half-open recovery", async () => {
    let nowMs = NOW;
    const router = createRouter(
      ["d1-edge-index", "turso-public-catalog"],
      () => nowMs,
    );
    const breaker = new FederatedDataPlaneCircuitBreaker({
      failureThreshold: 1,
      baseCooldownMs: 5_000,
      halfOpenJitterRatio: 0.2,
      random: () => 0.5, // +500ms jitter -> 5500ms
      now: () => nowMs,
    });
    const coordinator = new FederatedDataPlaneFailoverCoordinator({
      router,
      circuitBreaker: breaker,
      now: () => nowMs,
    });

    const initialPlan = await coordinator.planWithCircuitFilter({
      routeId: "public-catalog-read",
      routingKey: "catalog-page-1",
    });
    expect(initialPlan?.outcome).toBe("selected");
    if (!initialPlan || initialPlan.outcome !== "selected") {
      throw new Error("Expected selected plan");
    }
    const firstShard = initialPlan.primary.shardId;
    const backupShard = initialPlan.retries[0]?.shardId;
    expect(backupShard).toBeDefined();

    let firstShardDown = true;
    const firstRun = await coordinator.executeWithFailover(
      { routeId: "public-catalog-read", routingKey: "catalog-page-1" },
      async (target) => {
        if (target.shardId === firstShard && firstShardDown) {
          throw new Error("replica edge read timeout");
        }
        return { servedBy: target.shardId, items: ["webtoon-1"] };
      },
    );
    expect(firstRun.usedFallback).toBe(true);
    expect(firstRun.target?.shardId).toBe(backupShard);
    expect(firstRun.attemptedShardIds).toEqual([firstShard, backupShard]);
    expect(breaker.getSnapshot(firstShard).state).toBe("open");

    // 회로 개방 중에는 실패 샤드를 사전 제외하고 복제본만 즉시 실행한다.
    nowMs += 1_000;
    const whileOpen = await coordinator.executeWithFailover(
      { routeId: "public-catalog-read", routingKey: "catalog-page-1" },
      async (target) => ({ servedBy: target.shardId }),
    );
    expect(whileOpen.attemptedShardIds).toEqual([backupShard]);

    // 쿨다운 + 지터 경과 후 half-open 프로브가 성공하면 primary/선호 샤드로 복귀한다.
    nowMs = NOW + 5_500;
    firstShardDown = false;
    const recovered = await coordinator.executeWithFailover(
      { routeId: "public-catalog-read", routingKey: "catalog-page-1" },
      async (target, context) => ({
        servedBy: target.shardId,
        halfOpen: context.isHalfOpenProbe,
      }),
    );
    expect(recovered.value).toEqual({ servedBy: firstShard, halfOpen: true });
    expect(breaker.getSnapshot(firstShard).state).toBe("closed");
  });

  it("falls back to Primary DB read on GCP/Cloudflare analytics-read outage when all federated shards fail", async () => {
    let nowMs = NOW;
    const router = createRouter(
      ["motherduck-analysis", "bigquery-analytics"],
      () => nowMs,
    );
    const coordinator = new FederatedDataPlaneFailoverCoordinator({
      router,
      circuitBreaker: new FederatedDataPlaneCircuitBreaker({
        failureThreshold: 1,
        baseCooldownMs: 2_000,
        halfOpenJitterRatio: 0,
        now: () => nowMs,
      }),
      now: () => nowMs,
    });

    const primaryDbReadFallback = vi.fn(async (ctx) => ({
      source: "primary-onpod-db",
      reason: ctx.reason,
    }));

    const result = await coordinator.executeWithFailover(
      { routeId: "analytics-read", routingKey: "daily-creator-summary" },
      async () => {
        throw new Error("GCP BigQuery & MotherDuck quota exhausted");
      },
      { primaryDbReadFallback },
    );

    expect(result.primaryDbFallback).toBe(true);
    expect(result.usedFallback).toBe(true);
    expect(result.value).toEqual({
      source: "primary-onpod-db",
      reason: "ALL_SHARDS_EXHAUSTED",
    });
    expect(primaryDbReadFallback).toHaveBeenCalledTimes(1);

    // 다음 호출에서는 두 샤드 회로가 이미 open이므로 즉시 Primary DB 폴백을 탄다.
    nowMs += 500;
    const secondResult = await coordinator.executeWithFailover(
      { routeId: "analytics-read", routingKey: "daily-creator-summary" },
      async () => {
        throw new Error("must not call open shards");
      },
      { primaryDbReadFallback },
    );
    expect(secondResult.primaryDbFallback).toBe(true);
    expect(secondResult.value.reason).toBe("AUTHORITY_UNAVAILABLE");
  });

  it("keeps auth, session, commerce, payment, ledger, and notification routes 100% fail-closed", async () => {
    const nowMs = NOW;
    const router = createRouter(
      [
        "tidb-identity",
        "tidb-commerce",
        "crdb-ledger",
        "firestore-notifications",
      ],
      () => nowMs,
    );
    const coordinator = new FederatedDataPlaneFailoverCoordinator({
      router,
      now: () => nowMs,
    });
    const forbiddenFallback = vi.fn(async () => ({ leaked: true }));

    for (const routeId of [
      "identity-read",
      "identity-write",
      "commerce-read",
      "commerce-write",
      "critical-ledger-read",
      "critical-ledger-write",
      "notification-write",
    ]) {
      await expect(
        coordinator.executeWithFailover(
          { routeId },
          async () => {
            throw new Error(`authority failed on ${routeId}`);
          },
          { primaryDbReadFallback: forbiddenFallback },
        ),
      ).rejects.toMatchObject({
        name: "FederatedDataPlaneFailoverError",
        routeId,
        failClosed: true,
        reason: "AUTHORITY_EXECUTION_FAILED",
      } satisfies Partial<FederatedDataPlaneFailoverError>);
    }

    expect(forbiddenFallback).not.toHaveBeenCalled();

    // 라우터가 비활성화된 상태에서도 인증/결제 경로는 Primary fallback을 절대 타지 않는다.
    const disabledCoordinator = new FederatedDataPlaneFailoverCoordinator({
      router: null,
      now: () => nowMs,
    });
    await expect(
      disabledCoordinator.executeWithFailover(
        { routeId: "commerce-write" },
        async () => ({ ok: true }),
        { primaryDbReadFallback: forbiddenFallback },
      ),
    ).rejects.toMatchObject({
      failClosed: true,
      reason: "AUTHORITY_UNAVAILABLE",
    });
    expect(forbiddenFallback).not.toHaveBeenCalled();
  });
});
