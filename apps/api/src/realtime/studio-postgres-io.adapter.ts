import { Logger, type INestApplicationContext } from "@nestjs/common";
import { IoAdapter } from "@nestjs/platform-socket.io";
import {
  Pool,
  type PoolClient,
  type PoolConfig,
} from "pg";

import { normalizePgConnectionStringForTls } from "../platform/database/pg-connection";

import {
  STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE,
  STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX,
  STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX,
  STUDIO_LIVE_POSTGRES_POOL_MAX_MAX,
  STUDIO_LIVE_POSTGRES_POOL_MIN_MAX,
  STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL,
  STUDIO_LIVE_POSTGRES_PREFLIGHT_TIMEOUT_MS,
  preflightStudioLivePostgresPool,
  type StudioLivePostgresPreflightOptions,
} from "./studio-postgres-io.preflight";
import {
  createLifecycleSafeStudioLivePostgresTransport,
  type StudioLivePostgresClusterTransport,
  type StudioLivePostgresListenerLifecycleStatus,
  type StudioLivePostgresListenerStatusProvider,
} from "./studio-postgres-pubsub";

import type { Server, ServerOptions } from "socket.io";

export {
  STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE,
  STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX,
  STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX,
  STUDIO_LIVE_POSTGRES_POOL_MAX_MAX,
  STUDIO_LIVE_POSTGRES_POOL_MIN_MAX,
  STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL,
  STUDIO_LIVE_POSTGRES_PREFLIGHT_TIMEOUT_MS,
  preflightStudioLivePostgresPool,
};
export type { StudioLivePostgresPreflightOptions };

const STUDIO_LIVE_POSTGRES_ERROR_MESSAGE_MAX_LENGTH = 512;
const STUDIO_LIVE_POSTGRES_ERROR_CODE_MAX_LENGTH = 64;

type EnvironmentSource = Partial<Record<string, string | undefined>>;
type StudioLiveAdapterLogger = Pick<Logger, "error" | "log">;
type StudioLiveClusterTransportFactory =
  typeof createLifecycleSafeStudioLivePostgresTransport;

export type StudioLiveClusterAdapterConfig =
  | { mode: "memory" }
  | {
      mode: "postgres";
      connectionString: string;
      poolMax: number;
      inlineBinaryPayloads: boolean;
    };

export interface StudioLivePostgresIoAdapterDependencies {
  createPool?: (config: PoolConfig) => Pool;
  preflight?: (pool: Pool) => Promise<void>;
  createTransport?: StudioLiveClusterTransportFactory;
  logger?: StudioLiveAdapterLogger;
}

function parsePoolMaximum(value: string | undefined): number {
  if (value == null || value.trim() === "") return STUDIO_LIVE_POSTGRES_POOL_DEFAULT_MAX;
  if (!/^\d+$/u.test(value.trim())) {
    throw new Error("STUDIO_LIVE_POSTGRES_POOL_MAX must be an integer");
  }
  const parsed = Number(value);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < STUDIO_LIVE_POSTGRES_POOL_MIN_MAX ||
    parsed > STUDIO_LIVE_POSTGRES_POOL_MAX_MAX
  ) {
    throw new Error(
      `STUDIO_LIVE_POSTGRES_POOL_MAX must be between ${STUDIO_LIVE_POSTGRES_POOL_MIN_MAX} and ${STUDIO_LIVE_POSTGRES_POOL_MAX_MAX}`
    );
  }
  return parsed;
}

function parseInlineBinaryPayloadOptIn(value: string | undefined): boolean {
  const normalized = value?.trim();
  if (normalized == null || normalized === "" || normalized === "false") return false;
  if (normalized === "true") return true;
  throw new Error(
    "STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED must be true or false"
  );
}

function isLoopbackPostgresHost(host: string): boolean {
  return (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    /^127(?:\.\d{1,3}){3}$/u.test(host)
  );
}

function parseDirectPostgresUrl(
  value: string | undefined,
  nodeEnvironment: string | undefined
): string {
  const connectionString = value?.trim();
  if (!connectionString) {
    throw new Error(
      "STUDIO_LIVE_POSTGRES_URL is required when STUDIO_LIVE_CLUSTER_ADAPTER=postgres"
    );
  }
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("STUDIO_LIVE_POSTGRES_URL must be a valid PostgreSQL URL");
  }
  if (
    (url.protocol !== "postgres:" && url.protocol !== "postgresql:") ||
    !url.hostname ||
    !url.username ||
    !url.pathname ||
    url.pathname === "/" ||
    url.hash
  ) {
    throw new Error("STUDIO_LIVE_POSTGRES_URL must be a complete PostgreSQL URL");
  }
  const allowedQueryKeys = new Set(["sslmode", "channel_binding"]);
  const seenQueryKeys = new Set<string>();
  for (const [rawKey, rawValue] of url.searchParams) {
    const key = rawKey.toLowerCase();
    if (seenQueryKeys.has(key)) {
      throw new Error(
        `STUDIO_LIVE_POSTGRES_URL must not repeat the ${key} query parameter`
      );
    }
    seenQueryKeys.add(key);
    if (rawKey !== key || !allowedQueryKeys.has(key)) {
      throw new Error(
        "STUDIO_LIVE_POSTGRES_URL query parameters are limited to lowercase sslmode and channel_binding"
      );
    }
    if (key === "channel_binding") {
      const channelBinding = rawValue.trim().toLowerCase();
      if (!["disable", "prefer", "require"].includes(channelBinding)) {
        throw new Error(
          "STUDIO_LIVE_POSTGRES_URL channel_binding must be disable, prefer, or require"
        );
      }
    }
  }
  const host = url.hostname.toLowerCase();
  if (host.includes("pooler") || host.includes("pgbouncer")) {
    throw new Error(
      "STUDIO_LIVE_POSTGRES_URL must use a direct PostgreSQL endpoint because LISTEN is unavailable through a transaction pooler"
    );
  }
  const sslMode = url.searchParams.get("sslmode")?.trim().toLowerCase();
  const secureSslModes = new Set(["require", "verify-ca", "verify-full"]);
  const allowsLocalPlaintext =
    nodeEnvironment !== "production" && isLoopbackPostgresHost(host);
  if (!allowsLocalPlaintext && (!sslMode || !secureSslModes.has(sslMode))) {
    throw new Error(
      "STUDIO_LIVE_POSTGRES_URL must use sslmode=require, verify-ca, or verify-full; plaintext is allowed only for loopback development"
    );
  }
  return normalizePgConnectionStringForTls(connectionString);
}

export function resolveStudioLiveClusterAdapterConfig(
  source: EnvironmentSource = process.env
): StudioLiveClusterAdapterConfig {
  const mode = source.STUDIO_LIVE_CLUSTER_ADAPTER?.trim() || "memory";
  if (mode === "memory") return { mode };
  if (mode !== "postgres") {
    throw new Error("STUDIO_LIVE_CLUSTER_ADAPTER must be memory or postgres");
  }
  return {
    mode,
    connectionString: parseDirectPostgresUrl(
      source.STUDIO_LIVE_POSTGRES_URL,
      source.NODE_ENV
    ),
    poolMax: parsePoolMaximum(source.STUDIO_LIVE_POSTGRES_POOL_MAX),
    inlineBinaryPayloads: parseInlineBinaryPayloadOptIn(
      source.STUDIO_LIVE_POSTGRES_INLINE_BINARY_ENABLED
    ),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "unknown";
}

function decodeCredential(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function postgresCredentialValues(connectionString: string): string[] {
  const url = new URL(connectionString);
  const encodedPassword = url.password;
  const encodedUserInfo = `${url.username}:${url.password}`;
  return [
    connectionString,
    encodedUserInfo,
    decodeCredential(encodedUserInfo),
    encodedPassword,
    decodeCredential(encodedPassword),
  ]
    .filter((value) => value.length > 0)
    .sort((left, right) => right.length - left.length);
}

function redactPostgresErrorMessage(
  error: unknown,
  sensitiveValues: readonly string[] = []
): string {
  let message = errorMessage(error).replace(
    /(postgres(?:ql)?:\/\/)[^@\s/]+@/giu,
    "$1[REDACTED]@"
  );
  for (const sensitiveValue of sensitiveValues) {
    message = message.replaceAll(sensitiveValue, "[REDACTED]");
  }
  return message;
}

function boundedPostgresErrorMessage(
  error: unknown,
  sensitiveValues: readonly string[] = []
): string {
  return redactPostgresErrorMessage(error, sensitiveValues).slice(
    0,
    STUDIO_LIVE_POSTGRES_ERROR_MESSAGE_MAX_LENGTH
  );
}

function boundedPostgresErrorCode(
  error: unknown,
  sensitiveValues: readonly string[] = []
): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = Reflect.get(error, "code");
  return typeof code === "string"
    ? redactPostgresErrorMessage(new Error(code), sensitiveValues).slice(
        0,
        STUDIO_LIVE_POSTGRES_ERROR_CODE_MAX_LENGTH
      )
    : undefined;
}

export interface StudioLivePostgresPoolErrorGuardLease {
  dispose(): void;
}

const postgresPoolErrorGuardStates = new WeakMap<Pool, StudioLivePostgresPoolErrorGuardState>();

interface GuardedPostgresClient {
  checkedOut: boolean;
  releaseScheduled: boolean;
  readonly errorListener: (error: Error) => void;
}

class StudioLivePostgresPoolErrorGuardState {
  private referenceCount = 0;
  private readonly clients = new Map<PoolClient, GuardedPostgresClient>();

  private readonly poolErrorListener = (error: Error): void => {
    this.logError(
      error,
      "idle-pool-client",
      "studio live PostgreSQL adapter pool emitted an idle-client error"
    );
  };

  private readonly poolConnectListener = (client: PoolClient): void => {
    this.ensureClientGuard(client);
  };

  private readonly poolAcquireListener = (client: PoolClient): void => {
    const guarded = this.ensureClientGuard(client);
    guarded.checkedOut = true;
    guarded.releaseScheduled = false;
  };

  private readonly poolReleaseListener = (_error: Error, client: PoolClient): void => {
    const guarded = this.clients.get(client);
    if (!guarded) return;
    guarded.checkedOut = false;
    guarded.releaseScheduled = false;
  };

  private readonly poolRemoveListener = (client: PoolClient): void => {
    const guarded = this.clients.get(client);
    if (!guarded) return;
    client.off("error", guarded.errorListener);
    this.clients.delete(client);
  };

  constructor(
    private readonly pool: Pool,
    private readonly logger: StudioLiveAdapterLogger,
    private readonly sensitiveValues: readonly string[]
  ) {
    pool.on("error", this.poolErrorListener);
    pool.on("connect", this.poolConnectListener);
    pool.on("acquire", this.poolAcquireListener);
    pool.on("release", this.poolReleaseListener);
    pool.on("remove", this.poolRemoveListener);
  }

  acquire(): StudioLivePostgresPoolErrorGuardLease {
    this.referenceCount += 1;
    let released = false;
    return {
      dispose: () => {
        if (released) return;
        released = true;
        this.referenceCount -= 1;
        if (this.referenceCount === 0) this.dispose();
      },
    };
  }

  private dispose(): void {
    this.pool.off("error", this.poolErrorListener);
    this.pool.off("connect", this.poolConnectListener);
    this.pool.off("acquire", this.poolAcquireListener);
    this.pool.off("release", this.poolReleaseListener);
    this.pool.off("remove", this.poolRemoveListener);
    for (const [client, guarded] of this.clients) {
      client.off("error", guarded.errorListener);
    }
    this.clients.clear();
    postgresPoolErrorGuardStates.delete(this.pool);
  }

  private ensureClientGuard(client: PoolClient): GuardedPostgresClient {
    const existing = this.clients.get(client);
    if (existing) return existing;
    const guarded: GuardedPostgresClient = {
      checkedOut: false,
      releaseScheduled: false,
      errorListener: (error) => this.handleClientError(client, error),
    };
    this.clients.set(client, guarded);
    client.on("error", guarded.errorListener);
    return guarded;
  }

  private handleClientError(client: PoolClient, error: Error): void {
    const guarded = this.clients.get(client);
    // pg-pool forwards idle errors through pool.error; logging here too would duplicate them.
    if (!guarded?.checkedOut) return;
    this.logError(
      error,
      "checked-out-client",
      "studio live PostgreSQL adapter client emitted an error"
    );
    if (guarded.releaseScheduled) return;
    guarded.releaseScheduled = true;
    // pool.query installs its own synchronous error listener that releases first. Deferring lets
    // that path win and avoids pg-pool's double-release exception; the long-held adapter LISTEN
    // client has no such handler, so this fallback destroys and returns its leaked pool slot.
    setImmediate(() => {
      const current = this.clients.get(client);
      if (current !== guarded || !guarded.checkedOut || !guarded.releaseScheduled) return;
      guarded.checkedOut = false;
      guarded.releaseScheduled = false;
      try {
        client.release(error);
      } catch (releaseError) {
        this.logError(
          releaseError instanceof Error ? releaseError : new Error("unknown release failure"),
          "checked-out-client-release",
          "studio live PostgreSQL adapter client failed to release after an error"
        );
      }
    });
  }

  private logError(error: Error, source: string, message: string): void {
    this.logger.error(
      {
        source,
        error: boundedPostgresErrorMessage(error, this.sensitiveValues),
        code: boundedPostgresErrorCode(error, this.sensitiveValues),
      },
      message
    );
  }
}

function acquireStudioLivePostgresPoolErrorGuard(
  pool: Pool,
  logger: StudioLiveAdapterLogger,
  sensitiveValues: readonly string[] = []
): StudioLivePostgresPoolErrorGuardLease {
  let state = postgresPoolErrorGuardStates.get(pool);
  if (!state) {
    state = new StudioLivePostgresPoolErrorGuardState(pool, logger, sensitiveValues);
    postgresPoolErrorGuardStates.set(pool, state);
  }
  return state.acquire();
}

export class StudioLivePostgresIoAdapter
  extends IoAdapter
  implements StudioLivePostgresListenerStatusProvider
{
  private readonly serverClosePromises = new WeakMap<Server, Promise<void>>();
  private poolClosePromise: Promise<void> | null = null;
  private readonly poolErrorGuardLease: StudioLivePostgresPoolErrorGuardLease;

  constructor(
    application: INestApplicationContext,
    private readonly pool: Pool,
    private readonly clusterTransport: StudioLivePostgresClusterTransport,
    logger: StudioLiveAdapterLogger = new Logger(
      StudioLivePostgresIoAdapter.name
    ),
    poolErrorGuardLease?: StudioLivePostgresPoolErrorGuardLease,
    private readonly sensitiveValues: readonly string[] = []
  ) {
    super(application);
    this.poolErrorGuardLease =
      poolErrorGuardLease ??
      acquireStudioLivePostgresPoolErrorGuard(pool, logger, sensitiveValues);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, options) as Server;
    server.adapter(this.clusterTransport.adapterConstructor);
    return server;
  }

  getStudioLivePostgresListenerStatus(): StudioLivePostgresListenerLifecycleStatus {
    return this.clusterTransport.getStudioLivePostgresListenerStatus();
  }

  async disposePool(): Promise<void> {
    this.poolClosePromise ??= (async () => {
      let transportFailure: unknown;
      try {
        await this.clusterTransport.close();
      } catch (error) {
        transportFailure = error;
      }
      let poolFailure: unknown;
      try {
        await this.pool.end();
      } catch (error) {
        poolFailure = error;
      } finally {
        // Keep checked-out client guards alive for the full pool shutdown, then detach exactly once.
        this.poolErrorGuardLease.dispose();
      }
      if (transportFailure || poolFailure) {
        const failures = [transportFailure, poolFailure].filter(Boolean);
        throw new Error(
          `Studio live PostgreSQL transport shutdown failed: ${failures
            .map((failure) =>
              boundedPostgresErrorMessage(failure, this.sensitiveValues)
            )
            .join("; ")}`
        );
      }
    })();
    return this.poolClosePromise;
  }

  override close(server: Server): Promise<void> {
    const pending = this.serverClosePromises.get(server);
    if (pending) return pending;
    const closing = this.closeServerAndPool(server);
    this.serverClosePromises.set(server, closing);
    return closing;
  }

  private async closeServerAndPool(server: Server): Promise<void> {
    let serverFailure: unknown;
    try {
      await super.close(server);
    } catch (error) {
      serverFailure = error;
    }
    try {
      await this.disposePool();
    } catch (error) {
      if (serverFailure) {
        throw new AggregateError(
          [serverFailure, error],
          "Socket.IO server and PostgreSQL adapter pool both failed to close",
          { cause: error }
        );
      }
      throw error;
    }
    if (serverFailure) throw serverFailure;
  }
}

function createPoolConfig(config: Extract<StudioLiveClusterAdapterConfig, { mode: "postgres" }>): PoolConfig {
  return {
    connectionString: config.connectionString,
    max: config.poolMax,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: STUDIO_LIVE_POSTGRES_PREFLIGHT_TIMEOUT_MS,
    allowExitOnIdle: false,
  };
}

export async function createStudioLivePostgresIoAdapter(
  application: INestApplicationContext,
  source: EnvironmentSource = process.env,
  dependencies: StudioLivePostgresIoAdapterDependencies = {}
): Promise<StudioLivePostgresIoAdapter | null> {
  const config = resolveStudioLiveClusterAdapterConfig(source);
  if (config.mode === "memory") return null;

  const logger = dependencies.logger ?? new Logger(StudioLivePostgresIoAdapter.name);
  const pool = (dependencies.createPool ?? ((poolConfig) => new Pool(poolConfig)))(
    createPoolConfig(config)
  );
  const sensitiveValues = postgresCredentialValues(config.connectionString);
  // Register before preflight creates any clients and before the lifecycle-safe transport checks
  // out its long-lived LISTEN client. pg removes its idle error handler while a client is checked out.
  const poolErrorGuardLease = acquireStudioLivePostgresPoolErrorGuard(
    pool,
    logger,
    sensitiveValues
  );
  let clusterTransport: StudioLivePostgresClusterTransport | null = null;
  try {
    await (dependencies.preflight ?? preflightStudioLivePostgresPool)(pool);
    clusterTransport = await (
      dependencies.createTransport ?? createLifecycleSafeStudioLivePostgresTransport
    )(pool, {
      channelPrefix: STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX,
      tableName: STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE,
      inlineBinaryPayloads: config.inlineBinaryPayloads,
      errorHandler: (error, source) => {
        logger.error(
          {
            source,
            error: boundedPostgresErrorMessage(error, sensitiveValues),
            code: boundedPostgresErrorCode(error, sensitiveValues),
          },
          "studio live PostgreSQL Socket.IO transport operation failed"
        );
      },
      queryTimeoutMs: STUDIO_LIVE_POSTGRES_PREFLIGHT_TIMEOUT_MS,
    });
  } catch (error) {
    try {
      await clusterTransport?.close();
    } catch (closeError) {
      logger.error(
        {
          source: "transport-close",
          error: boundedPostgresErrorMessage(closeError, sensitiveValues),
          code: boundedPostgresErrorCode(closeError, sensitiveValues),
        },
        "studio live PostgreSQL transport failed to close after initialization rejection"
      );
    }
    try {
      await pool.end();
    } catch (closeError) {
      logger.error(
        {
          source: "preflight-pool-close",
          error: boundedPostgresErrorMessage(closeError, sensitiveValues),
          code: boundedPostgresErrorCode(closeError, sensitiveValues),
        },
        "studio live PostgreSQL adapter pool failed to close after preflight rejection"
      );
    } finally {
      poolErrorGuardLease.dispose();
    }
    const boundedCode = boundedPostgresErrorCode(error, sensitiveValues);
    // The raw database error can contain connection-string credentials. Deliberately do not attach
    // it as `cause`; callers receive only the bounded, redacted operational summary.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(
      `Studio live PostgreSQL adapter initialization failed: ${boundedPostgresErrorMessage(error, sensitiveValues)}${boundedCode ? ` [${boundedCode}]` : ""}`
    );
  }
  logger.log(
    {
      poolMax: config.poolMax,
      channelPrefix: STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX,
      inlineBinaryPayloads: config.inlineBinaryPayloads,
    },
    "studio live PostgreSQL Socket.IO adapter LISTEN channels are ready"
  );
  return new StudioLivePostgresIoAdapter(
    application,
    pool,
    clusterTransport,
    logger,
    poolErrorGuardLease,
    sensitiveValues
  );
}
