import { Inject, Injectable, Optional } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";

import {
  resolveEdgeOriginAuthStatus,
  type EdgeOriginAuthStatus,
} from "../../config/edge-origin-auth";
import {
  capabilityIncidentId,
  clearCapabilityIncident,
  DEFAULT_SERVICE_RETRY_AFTER_SECONDS,
} from "../../platform/http/service-availability";
import { BackendCapabilityGatewayExecutor } from "../../platform/adapters/backend-capabilities/backend-capability-gateway-executor";
import {
  PRIVATE_OBJECT_STORAGE_PORT,
  type PrivateObjectStoragePort,
} from "../../platform/adapters/private-object-storage/private-object-storage.port";
import { resolveUpstashCoordinationConfig } from "../../platform/adapters/upstash-coordination/upstash-coordination.config";
import {
  UPSTASH_COORDINATION_PORT,
  type UpstashCoordinationPort,
} from "../../platform/adapters/upstash-coordination/upstash-coordination.port";
import { resolveStudioLiveClusterAdapterConfig } from "../../realtime/studio-postgres-io.adapter";
import { resolveAuthRateLimitConfig } from "../auth/auth-rate-limit.config";
import {
  TRAFFIC_ANALYTICS_REPOSITORY,
  type TrafficAnalyticsRepository,
} from "../traffic-analytics/traffic-analytics.repository";

import {
  HEALTH_READINESS_REPOSITORY,
  type CapabilitySchemaReadiness,
  type HealthReadinessRepository,
} from "./health-readiness.repository";
import {
  HEALTH_RUNTIME_READINESS,
  type HealthRuntimeReadiness,
} from "./health-runtime-readiness";

export const HEALTH_ENVIRONMENT = Symbol("HEALTH_ENVIRONMENT");

// 준비 완료(ready) 보고만 짧게 캐시한다. 실패 보고를 캐시하면 복구 감지가 늦어지고,
// 일시적 실패가 붙어 버리므로 실패는 매번 다시 프로브한다.
const READINESS_SUCCESS_CACHE_TTL_MS = 5_000;

export type HealthEnvironment = Partial<
  Record<
    | "NODE_ENV"
    | "CLOUDFLARE_EDGE_ORIGIN_SECRET"
    | "TRAFFIC_ANALYTICS_STORE"
    | "AUTH_RATE_LIMIT_MODE"
    | "AUTH_DISTRIBUTED_RATE_LIMIT_ENABLED"
    | "BACKEND_DISTRIBUTION_ENABLED"
    | "STUDIO_LIVE_CLUSTER_ADAPTER"
    | "STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED"
    | "STUDIO_LIVE_POSTGRES_POOL_MAX"
    | "STUDIO_LIVE_POSTGRES_URL"
    | "PRIVATE_OBJECT_STORAGE_ENABLED"
    | "SUPABASE_OBJECT_STORAGE_ENABLED"
    | "UPSTASH_COORDINATION_ENABLED"
    | "UPSTASH_COORDINATION_REST_URL"
    | "UPSTASH_COORDINATION_REST_TOKEN"
    | "UPSTASH_COORDINATION_KEY_HASH_SECRET"
    | "UPSTASH_COORDINATION_NAMESPACE"
    | "UPSTASH_COORDINATION_TIMEOUT_MS"
    | "UPSTASH_COORDINATION_MAX_REQUEST_BYTES"
    | "UPSTASH_COORDINATION_MAX_RESPONSE_BYTES",
    string | undefined
  >
>;

export interface HealthReadinessReport {
  readonly ready: boolean;
  readonly database: boolean;
  readonly schema: boolean;
  readonly realtime: boolean;
  readonly objectStorage: boolean;
  readonly coordination: boolean;
  readonly durableQueueExecutor: boolean;
}

export type HealthCapabilityState =
  | "available"
  | "degraded"
  | "unavailable";

export interface HealthCapabilitiesReport {
  readonly status: "available" | "degraded";
  readonly incidentId: string | null;
  readonly retryAfterSeconds: number | null;
  readonly checkedAt: string;
  /** Cloudflare 에지 출처 인증 집행 여부. 서비스 상태 등급과는 별개이며 비밀 값은 담지 않는다. */
  readonly edgeOriginAuth: EdgeOriginAuthStatus;
  readonly capabilities: {
    readonly publicCatalog: HealthCapabilityState;
    readonly authSession: HealthCapabilityState;
    readonly communityRead: HealthCapabilityState;
    readonly communityWrite: HealthCapabilityState;
    readonly marketplaceRead: HealthCapabilityState;
    readonly studioLocalEditing: HealthCapabilityState;
    readonly studioProjectRead: HealthCapabilityState;
    readonly studioCloudSave: HealthCapabilityState;
    readonly realtimeCollaboration: HealthCapabilityState;
    readonly publishing: HealthCapabilityState;
    readonly serverAi: HealthCapabilityState;
  };
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(HEALTH_READINESS_REPOSITORY)
    private readonly repository: HealthReadinessRepository,
    @Inject(HEALTH_RUNTIME_READINESS)
    private readonly runtime: HealthRuntimeReadiness,
    @Inject(HEALTH_ENVIRONMENT)
    private readonly environment: HealthEnvironment,
    @Optional()
    @Inject(PRIVATE_OBJECT_STORAGE_PORT)
    private readonly objectStorage?: PrivateObjectStoragePort,
    @Optional()
    @Inject(UPSTASH_COORDINATION_PORT)
    private readonly coordination?: UpstashCoordinationPort,
    @Optional()
    @Inject(BackendCapabilityGatewayExecutor)
    private readonly backendCapabilityExecutor?: BackendCapabilityGatewayExecutor,
    @Optional()
    @Inject(ModuleRef)
    private readonly moduleRef?: ModuleRef,
  ) {}

  private cachedReadyReport: {
    readonly report: HealthReadinessReport;
    readonly expiresAtMs: number;
  } | null = null;
  private inflightReadiness: Promise<HealthReadinessReport> | null = null;

  async checkReadiness(): Promise<HealthReadinessReport> {
    const cached = this.cachedReadyReport;
    if (cached && cached.expiresAtMs > Date.now()) {
      return cached.report;
    }
    if (this.inflightReadiness) {
      return this.inflightReadiness;
    }
    const inflight = this.probeReadiness()
      .then((report) => {
        if (report.ready) {
          this.cachedReadyReport = {
            report,
            expiresAtMs: Date.now() + READINESS_SUCCESS_CACHE_TTL_MS,
          };
        } else {
          this.cachedReadyReport = null;
        }
        return report;
      })
      .catch((error: unknown) => {
        this.cachedReadyReport = null;
        throw error;
      })
      .finally(() => {
        if (this.inflightReadiness === inflight) {
          this.inflightReadiness = null;
        }
      });
    this.inflightReadiness = inflight;
    return inflight;
  }

  private async probeReadiness(): Promise<HealthReadinessReport> {
    const database = await this.safeCheck(() =>
      this.repository.isDatabaseReachable(),
    );
    const schema =
      database
      && (await this.safeCheck(() => this.repository.isSchemaReady()))
      && (await this.isAnalyticsSchemaReady());
    const realtime = this.isRealtimeReady();
    const objectStorage = await this.isObjectStorageReady();
    const coordination = await this.isCoordinationReady();
    const durableQueueExecutor = await this.isDurableQueueExecutorReady();
    return {
      ready:
        database
        && schema
        && realtime
        && objectStorage
        && coordination
        && durableQueueExecutor,
      database,
      schema,
      realtime,
      objectStorage,
      coordination,
      durableQueueExecutor,
    };
  }

  async checkCapabilities(): Promise<HealthCapabilitiesReport> {
    const report = await this.checkReadiness();
    const capabilitySchema = await this.resolveCapabilitySchemaReadiness(report);
    const capabilities: HealthCapabilitiesReport["capabilities"] = {
      publicCatalog: "available",
      authSession: capabilitySchema.authSession ? "available" : "degraded",
      communityRead: capabilitySchema.communityRead ? "available" : "unavailable",
      communityWrite: capabilitySchema.communityWrite ? "available" : "unavailable",
      marketplaceRead:
        capabilitySchema.marketplaceRead && report.objectStorage
          ? "available"
          : "unavailable",
      studioLocalEditing: "available",
      studioProjectRead: capabilitySchema.studioProjectRead
        ? "available"
        : "unavailable",
      studioCloudSave:
        capabilitySchema.studioCloudSave && report.objectStorage
          ? "available"
          : "unavailable",
      realtimeCollaboration:
        capabilitySchema.realtimeCollaboration
        && report.realtime
        && report.coordination
          ? "available"
          : "unavailable",
      publishing:
        capabilitySchema.publishing && report.objectStorage
          ? "available"
          : "unavailable",
      serverAi:
        capabilitySchema.serverAi && report.durableQueueExecutor
          ? "available"
          : "degraded",
    };
    const degraded = Object.values(capabilities).some(
      (capability) => capability !== "available",
    );
    if (!degraded) clearCapabilityIncident("service.readiness");
    return {
      status: degraded ? "degraded" : "available",
      incidentId: degraded
        ? capabilityIncidentId("service.readiness")
        : null,
      retryAfterSeconds: degraded
        ? DEFAULT_SERVICE_RETRY_AFTER_SECONDS
        : null,
      checkedAt: new Date().toISOString(),
      edgeOriginAuth: resolveEdgeOriginAuthStatus(this.environment),
      capabilities,
    };
  }

  private async resolveCapabilitySchemaReadiness(
    report: HealthReadinessReport,
  ): Promise<CapabilitySchemaReadiness> {
    if (!report.database) {
      return {
        authSession: false,
        communityRead: false,
        communityWrite: false,
        marketplaceRead: false,
        studioProjectRead: false,
        studioCloudSave: false,
        realtimeCollaboration: false,
        publishing: false,
        serverAi: false,
      };
    }
    if (report.schema) {
      return {
        authSession: true,
        communityRead: true,
        communityWrite: true,
        marketplaceRead: true,
        studioProjectRead: true,
        studioCloudSave: true,
        realtimeCollaboration: true,
        publishing: true,
        serverAi: true,
      };
    }
    if (!this.repository.checkCapabilitySchemaReadiness) {
      return {
        authSession: false,
        communityRead: false,
        communityWrite: false,
        marketplaceRead: false,
        studioProjectRead: false,
        studioCloudSave: false,
        realtimeCollaboration: false,
        publishing: false,
        serverAi: false,
      };
    }
    try {
      return await this.repository.checkCapabilitySchemaReadiness();
    } catch {
      return {
        authSession: false,
        communityRead: false,
        communityWrite: false,
        marketplaceRead: false,
        studioProjectRead: false,
        studioCloudSave: false,
        realtimeCollaboration: false,
        publishing: false,
        serverAi: false,
      };
    }
  }

  private isRealtimeReady(): boolean {
    try {
      const config = resolveStudioLiveClusterAdapterConfig(this.environment);
      if (config.mode === "memory") return true;
      return this.runtime.isStudioLivePostgresNamespaceReady();
    } catch {
      return false;
    }
  }

  private async isAnalyticsSchemaReady(): Promise<boolean> {
    if (this.environment.TRAFFIC_ANALYTICS_STORE !== "d1") return true;
    return this.safeCheck(async () => {
      const repository = this.moduleRef?.get<TrafficAnalyticsRepository>(
        TRAFFIC_ANALYTICS_REPOSITORY,
        { strict: false },
      );
      return repository ? repository.checkHealth() : false;
    });
  }

  private async safeCheck(
    check: () => Promise<boolean>,
    timeoutMs?: number,
  ): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0) {
        const timeoutPromise = new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), timeoutMs);
          timer.unref?.();
        });
        return (await Promise.race([check(), timeoutPromise])) === true;
      }
      return (await check()) === true;
    } catch {
      return false;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private resolveCoordinationProbeTimeoutMs(): number {
    const raw = Number(this.environment.UPSTASH_COORDINATION_TIMEOUT_MS);
    if (Number.isFinite(raw) && raw > 0) {
      return Math.min(5_000, Math.max(100, Math.floor(raw)));
    }
    return 1_500;
  }

  private async isObjectStorageReady(): Promise<boolean> {
    const storageRequired =
      this.environment.PRIVATE_OBJECT_STORAGE_ENABLED === "true"
      || this.environment.SUPABASE_OBJECT_STORAGE_ENABLED === "true";
    if (!storageRequired) return true;
    const objectStorage = this.objectStorage;
    if (!objectStorage) return false;
    return this.safeCheck(async () => {
      const readiness = await objectStorage.verifyPrivatePurposeBuckets();
      return readiness?.ready === true
        && readiness.privatePurposeBuckets === 3;
    });
  }

  private async isCoordinationReady(): Promise<boolean> {
    try {
      const backendDistributionRequired =
        this.environment.BACKEND_DISTRIBUTION_ENABLED === "true";
      const authDistributionRequired = resolveAuthRateLimitConfig(
        this.environment,
      ).distributed;
      if (!backendDistributionRequired && !authDistributionRequired) {
        return true;
      }
      if (resolveUpstashCoordinationConfig(this.environment) === null) {
        return false;
      }
      const coordination = this.coordination;
      if (!coordination) return false;
      return this.safeCheck(
        () => coordination.ping(),
        this.resolveCoordinationProbeTimeoutMs(),
      );
    } catch {
      return false;
    }
  }

  private async isDurableQueueExecutorReady(): Promise<boolean> {
    const executor = this.backendCapabilityExecutor;
    if (!executor) return true;
    if (!executor.isDurableQueueExecutorRequired()) return true;
    if (!executor.hasDurableQueueExecutor()) return false;
    return this.safeCheck(() => executor.isDurableQueueReady());
  }
}
