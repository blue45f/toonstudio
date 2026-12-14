import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { normalizePgConnectionStringForTls } from "../../platform/database/pg-connection";
import type { MediaInferenceKind } from "./studio-media-inference-graph";

export interface MediaArtifact { filename: string; subfolder: string; type: "output"; mime: string }
export interface MediaJob {
  id: string; owner_id: string; idempotency_key: string; request_hash: string; kind: MediaInferenceKind;
  state: string; provider_id: string | null; artifacts: MediaArtifact[]; error_code: string | null;
  created_at: Date; updated_at: Date;
}

function safeNormalizedPgUrl(connectionString: string): string {
  try {
    return normalizePgConnectionStringForTls(connectionString);
  } catch {
    return connectionString;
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

export class MediaInferenceStore {
  readonly #normalizedConnectionString: string;
  readonly #canShareMainPool: boolean;
  #poolPromise?: Promise<{ readonly pool: Pool; readonly ownsPool: boolean }>;

  constructor(connectionString: string) {
    this.#normalizedConnectionString = safeNormalizedPgUrl(connectionString.trim());
    this.#canShareMainPool = matchesRuntimeDatabaseUrl(this.#normalizedConnectionString);
  }

  async #getPool(): Promise<Pool> {
    if (!this.#poolPromise) {
      this.#poolPromise = (async () => {
        if (this.#canShareMainPool) {
          const { dbPool } = await import("../../platform/database");
          const poolConnection = (dbPool as { options?: { connectionString?: string } }).options?.connectionString;
          if (poolConnection === this.#normalizedConnectionString) {
            return { pool: dbPool, ownsPool: false };
          }
        }
        const pool = new Pool({
          connectionString: this.#normalizedConnectionString,
          max: 2,
          connectionTimeoutMillis: 5_000,
          idleTimeoutMillis: 10_000,
          allowExitOnIdle: true,
        });
        pool.on("error", () => { /* Request methods surface database unavailability; never admit without a ledger. */ });
        return { pool, ownsPool: true };
      })();
    }
    return (await this.#poolPromise).pool;
  }

  async ready(): Promise<void> { await (await this.#getPool()).query("SELECT id FROM studio_media_inference_jobs LIMIT 0"); }
  async list(owner: string): Promise<MediaJob[]> { return (await (await this.#getPool()).query<MediaJob>("SELECT * FROM studio_media_inference_jobs WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 30", [owner])).rows; }
  async get(owner: string, id: string): Promise<MediaJob> {
    const job = (await (await this.#getPool()).query<MediaJob>("SELECT * FROM studio_media_inference_jobs WHERE owner_id=$1 AND id=$2", [owner, id])).rows[0];
    if (!job) throw new Error("job-not-found"); return job;
  }
  async admit(owner: string, key: string, hash: string, kind: MediaInferenceKind): Promise<{ job: MediaJob; created: boolean }> {
    const client = await (await this.#getPool()).connect();
    try {
      await client.query("BEGIN");
      // Cross-instance admission: serialize the short ledger transaction, never a GPU operation.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('studio-media-inference-admission-v1'))");
      const prior = (await client.query<MediaJob>("SELECT * FROM studio_media_inference_jobs WHERE owner_id=$1 AND idempotency_key=$2", [owner, key])).rows[0];
      if (prior) {
        if (prior.request_hash !== hash) throw new Error("idempotency-conflict");
        await client.query("COMMIT"); return { job: prior, created: false };
      }
      const counts = (await client.query<{ active: string; mine: string; daily: string }>(`SELECT
        count(*) FILTER (WHERE state IN ('submitting','queued','running','submission-unknown','cancel-requested')) AS active,
        count(*) FILTER (WHERE owner_id=$1 AND state IN ('submitting','queued','running','submission-unknown','cancel-requested')) AS mine,
        count(*) FILTER (WHERE owner_id=$1 AND created_at > now()-interval '24 hours') AS daily
        FROM studio_media_inference_jobs`, [owner])).rows[0];
      if (Number(counts.active) >= 4 || Number(counts.mine) >= 1 || Number(counts.daily) >= 12) throw new Error("inference-capacity-exceeded");
      const job = (await client.query<MediaJob>(`INSERT INTO studio_media_inference_jobs(id,owner_id,idempotency_key,request_hash,kind)
        VALUES($1,$2,$3,$4,$5) RETURNING *`, [randomUUID(), owner, key, hash, kind])).rows[0];
      await client.query("COMMIT"); return { job, created: true };
    } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
    finally { client.release(); }
  }
  async patch(owner: string, id: string, state: string, providerId: string | null, artifacts: MediaArtifact[] = [], error: string | null = null): Promise<MediaJob> {
    const pool = await this.#getPool();
    const result = await pool.query<MediaJob>(`UPDATE studio_media_inference_jobs SET state=CASE WHEN state='cancel-requested' AND $3 IN ('queued','running','submitting','submission-unknown') THEN state ELSE $3 END,
      provider_id=COALESCE($4,provider_id),artifacts=$5::jsonb,error_code=$6,updated_at=now()
      WHERE owner_id=$1 AND id=$2 AND state NOT IN ('succeeded','failed','cancelled') RETURNING *`, [owner,id,state,providerId,JSON.stringify(artifacts),error]);
    return result.rows[0] ?? this.get(owner,id);
  }
  async close(): Promise<void> {
    if (!this.#poolPromise) return;
    const { pool, ownsPool } = await this.#poolPromise;
    if (ownsPool) await pool.end();
  }
}
