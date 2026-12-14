import { Logger } from "@nestjs/common";
import { Pool } from "pg";

import {
  normalizePgConnectionStringForTls,
  observePgPoolIdleErrors,
} from "../../platform/database/pg-connection";

export interface Studio3dGenerationProviderIdentityStore {
  put(jobId: string, sealedIdentity: string, updatedAtMs: number): Promise<void>;
  get(jobId: string): Promise<string | undefined>;
  delete(jobId: string): Promise<void>;
}

export class InMemoryStudio3dGenerationProviderIdentityStore
  implements Studio3dGenerationProviderIdentityStore
{
  readonly #records = new Map<string, string>();

  async put(jobId: string, sealedIdentity: string): Promise<void> {
    this.#records.set(jobId, sealedIdentity);
  }

  async get(jobId: string): Promise<string | undefined> {
    return this.#records.get(jobId);
  }

  async delete(jobId: string): Promise<void> {
    this.#records.delete(jobId);
  }
}

function hasPgOptionsParam(connectionString: string): boolean {
  try {
    return new URL(connectionString).searchParams.has("options");
  } catch {
    return false;
  }
}

function matchesRuntimeDatabaseUrl(normalizedUrl: string): boolean {
  const envUrl = process.env.DATABASE_URL?.trim();
  if (!envUrl || hasPgOptionsParam(normalizedUrl)) return false;
  try {
    return normalizePgConnectionStringForTls(envUrl) === normalizedUrl;
  } catch {
    return false;
  }
}

export class PostgresStudio3dGenerationProviderIdentityStore
  implements Studio3dGenerationProviderIdentityStore
{
  readonly #normalizedConnectionString: string;
  readonly #canShareMainPool: boolean;
  #pool?: Pool;
  #poolPromise?: Promise<Pool>;
  #ownsPool = false;
  #bootstrapPromise?: Promise<void>;
  #closePromise?: Promise<void>;

  constructor(connectionString: string) {
    const url = connectionString.trim();
    if (!url) throw new TypeError("DATABASE_URL is required for 3D provider identity storage.");
    this.#normalizedConnectionString = normalizePgConnectionStringForTls(url);
    this.#canShareMainPool = matchesRuntimeDatabaseUrl(this.#normalizedConnectionString);
    // Use the declared, statically traceable driver shared by the durable job store.
    // Pool construction does not connect or execute DDL during unrelated Studio reads.
    if (!this.#canShareMainPool) {
      this.#pool = this.#createOwnedPool();
    }
  }

  #createOwnedPool(): Pool {
    const pool = new Pool({
      connectionString: this.#normalizedConnectionString,
      max: 2,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
      allowExitOnIdle: true,
    });
    observePgPoolIdleErrors(pool, {
      connectionString: this.#normalizedConnectionString,
      logger: new Logger("Studio3dGenerationProviderIdentityStore"),
    });
    this.#ownsPool = true;
    return pool;
  }

  #resolvePool(): Promise<Pool> {
    if (this.#pool) return Promise.resolve(this.#pool);
    if (!this.#poolPromise) {
      this.#poolPromise = (async () => {
        if (this.#canShareMainPool) {
          const { dbPool } = await import("../../platform/database");
          const poolConnection = (dbPool as { options?: { connectionString?: string } }).options?.connectionString;
          if (poolConnection === this.#normalizedConnectionString) {
            this.#pool = dbPool;
            this.#ownsPool = false;
            return dbPool;
          }
        }
        if (this.#closePromise) throw new Error("3D provider identity storage is closed.");
        this.#pool = this.#createOwnedPool();
        return this.#pool;
      })().finally(() => {
        this.#poolPromise = undefined;
      });
    }
    return this.#poolPromise;
  }

  async #client(): Promise<Pool> {
    if (this.#closePromise) throw new Error("3D provider identity storage is closed.");
    const pool = this.#pool ?? (await this.#resolvePool());
    if (this.#closePromise) throw new Error("3D provider identity storage is closed.");
    if (!this.#bootstrapPromise) {
      this.#bootstrapPromise = pool.query(`
        CREATE TABLE IF NOT EXISTS studio_3d_generation_provider_identities (
          job_id text PRIMARY KEY,
          sealed_identity text NOT NULL,
          updated_at_ms bigint NOT NULL
        )
      `).then(() => undefined).catch((error: unknown) => {
        // A transient database outage must not permanently poison this warm instance.
        this.#bootstrapPromise = undefined;
        throw error;
      });
    }
    await this.#bootstrapPromise;
    if (this.#closePromise) throw new Error("3D provider identity storage is closed.");
    return pool;
  }

  async put(jobId: string, sealedIdentity: string, updatedAtMs: number): Promise<void> {
    if (!jobId.trim() || !sealedIdentity.trim()) throw new TypeError("3D provider identity record is invalid.");
    await (await this.#client()).query(
      `INSERT INTO studio_3d_generation_provider_identities (job_id, sealed_identity, updated_at_ms)
       VALUES ($1, $2, $3)
       ON CONFLICT (job_id) DO UPDATE SET
         sealed_identity = EXCLUDED.sealed_identity,
         updated_at_ms = EXCLUDED.updated_at_ms`,
      [jobId, sealedIdentity, updatedAtMs],
    );
  }

  async get(jobId: string): Promise<string | undefined> {
    const { rows } = await (await this.#client()).query<{ sealed_identity: unknown }>(
      `SELECT sealed_identity
       FROM studio_3d_generation_provider_identities
       WHERE job_id = $1
       LIMIT 1`,
      [jobId],
    );
    const value = rows[0]?.sealed_identity;
    return typeof value === "string" ? value : undefined;
  }

  async delete(jobId: string): Promise<void> {
    await (await this.#client()).query(
      "DELETE FROM studio_3d_generation_provider_identities WHERE job_id = $1",
      [jobId],
    );
  }

  close(): Promise<void> {
    // Closing an unused store never bootstraps its table; shutdown is idempotent.
    if (!this.#closePromise) {
      this.#closePromise = this.#pool && this.#ownsPool ? this.#pool.end() : Promise.resolve();
    }
    return this.#closePromise;
  }
}
