import { randomUUID } from "node:crypto";
import { CUSTOM_VOICE_CONSENT_POLICY, customVoiceSchema, type CustomVoice } from "@toonstudio/contracts/custom-voice";

export interface CustomVoiceRecord extends CustomVoice { readonly ownerId: string; readonly requestHash: string; readonly sampleHash: string; readonly providerVoiceId: string | null }
interface SqlResult<Row> { readonly rows: Row[]; readonly rowCount: number | null }
interface SqlQuery { query<Row extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlResult<Row>> }
interface SqlClient extends SqlQuery { release(): void }
export interface CustomVoiceSqlPool extends SqlQuery { connect(): Promise<SqlClient> }
interface VoiceRow extends Record<string, unknown> {
  id: string; user_id: string; request_hash: string; sample_hash: string; name: string;
  state: CustomVoice["state"]; provider_voice_id: string | null; consent_policy: string;
  consent_at: Date | string; revoked_at: Date | string | null; created_at: Date | string; updated_at: Date | string;
}
export class CustomVoiceError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }
export interface CustomVoiceRepository {
  list(ownerId: string): Promise<CustomVoiceRecord[]>;
  get(ownerId: string, id: string): Promise<CustomVoiceRecord | null>;
  byKey(ownerId: string, keyHash: string): Promise<CustomVoiceRecord | null>;
  claim(input: { ownerId: string; keyHash: string; requestHash: string; sampleHash: string; name: string }): Promise<{ created: boolean; record: CustomVoiceRecord }>;
  attach(ownerId: string, id: string, providerId: string, verificationRequired: boolean): Promise<CustomVoiceRecord>;
  ambiguous(ownerId: string, id: string): Promise<void>;
  revoke(ownerId: string, id: string): Promise<CustomVoiceRecord | null>;
  deleted(ownerId: string, id: string): Promise<CustomVoiceRecord>;
}
function project(row: VoiceRow): CustomVoiceRecord {
  return { ...customVoiceSchema.parse({ id: row.id, name: row.name, state: row.state, provider: "elevenlabs", consentPolicy: row.consent_policy,
    consentAtIso: new Date(row.consent_at).toISOString(), revokedAtIso: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    createdAtIso: new Date(row.created_at).toISOString(), updatedAtIso: new Date(row.updated_at).toISOString(),
  }), ownerId: row.user_id, requestHash: row.request_hash, sampleHash: row.sample_hash, providerVoiceId: row.provider_voice_id };
}
function requireRow(row: VoiceRow | undefined): CustomVoiceRecord {
  if (!row) throw new CustomVoiceError(404, "custom_voice_missing", "현재 계정의 복제 음성을 찾을 수 없습니다.");
  return project(row);
}

export class PostgresCustomVoiceRepository implements CustomVoiceRepository {
  constructor(private readonly acquirePool: () => Promise<CustomVoiceSqlPool>) {}
  private async query(sql: string, values: unknown[]) { return (await this.acquirePool()).query<VoiceRow>(sql, values); }
  async list(ownerId: string) {
    return (await this.query("SELECT * FROM public.creator_custom_voice WHERE user_id = $1 ORDER BY (state = 'deleted'), updated_at DESC LIMIT 100", [ownerId])).rows.map(project);
  }
  async get(ownerId: string, id: string) {
    const row = (await this.query("SELECT * FROM public.creator_custom_voice WHERE user_id = $1 AND id = $2", [ownerId, id])).rows[0]; return row ? project(row) : null;
  }
  async byKey(ownerId: string, keyHash: string) {
    const row = (await this.query("SELECT * FROM public.creator_custom_voice WHERE user_id = $1 AND key_hash = $2", [ownerId, keyHash])).rows[0]; return row ? project(row) : null;
  }
  async claim(input: { ownerId: string; keyHash: string; requestHash: string; sampleHash: string; name: string }) {
    const client = await (await this.acquirePool()).connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`custom-voice:${input.ownerId}`]);
      const previous = (await client.query<VoiceRow>("SELECT * FROM public.creator_custom_voice WHERE user_id = $1 AND key_hash = $2", [input.ownerId, input.keyHash])).rows[0];
      if (previous) {
        if (previous.request_hash !== input.requestHash) throw new CustomVoiceError(409, "custom_voice_key_reused", "요청 식별자가 다른 녹음에 재사용됐습니다.");
        await client.query("COMMIT"); return { created: false, record: project(previous) };
      }
      const same = (await client.query<VoiceRow>("SELECT * FROM public.creator_custom_voice WHERE user_id = $1 AND sample_hash = $2 AND state <> 'deleted'", [input.ownerId, input.sampleHash])).rows[0];
      if (same) { await client.query("COMMIT"); return { created: false, record: project(same) }; }
      const count = (await client.query<{ total: string }>("SELECT count(*)::text AS total FROM public.creator_custom_voice WHERE user_id = $1 AND state <> 'deleted'", [input.ownerId])).rows[0];
      if (Number(count?.total ?? 0) >= 10) throw new CustomVoiceError(409, "custom_voice_capacity", "복제 음성은 계정당 10개까지 보관할 수 있습니다. 이전 음성 삭제를 먼저 완료하세요.");
      const result = await client.query<VoiceRow>(`INSERT INTO public.creator_custom_voice (id,user_id,key_hash,request_hash,sample_hash,name,consent_policy,state)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'creating') RETURNING *`, [randomUUID(), input.ownerId, input.keyHash, input.requestHash, input.sampleHash, input.name, CUSTOM_VOICE_CONSENT_POLICY]);
      await client.query("COMMIT"); return { created: true, record: requireRow(result.rows[0]) };
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
  async attach(ownerId: string, id: string, providerId: string, verificationRequired: boolean) {
    return requireRow((await this.query(`UPDATE public.creator_custom_voice SET provider_voice_id = $3,
      state = CASE WHEN revoked_at IS NOT NULL THEN 'delete-pending' ELSE $4 END, updated_at = clock_timestamp()
      WHERE user_id = $1 AND id = $2 AND state <> 'deleted' RETURNING *`, [ownerId, id, providerId, verificationRequired ? "verification-required" : "ready"])).rows[0]);
  }
  async ambiguous(ownerId: string, id: string) {
    await this.query("UPDATE public.creator_custom_voice SET state = 'ambiguous', updated_at = clock_timestamp() WHERE user_id = $1 AND id = $2 AND state = 'creating'", [ownerId, id]);
  }
  async revoke(ownerId: string, id: string) {
    const row = (await this.query(`UPDATE public.creator_custom_voice SET revoked_at = COALESCE(revoked_at,clock_timestamp()),
      state = CASE WHEN state = 'deleted' THEN 'deleted' ELSE 'delete-pending' END, updated_at = clock_timestamp()
      WHERE user_id = $1 AND id = $2 RETURNING *`, [ownerId, id])).rows[0]; return row ? project(row) : null;
  }
  async deleted(ownerId: string, id: string) {
    return requireRow((await this.query("UPDATE public.creator_custom_voice SET state = 'deleted', revoked_at = COALESCE(revoked_at,clock_timestamp()), updated_at = clock_timestamp() WHERE user_id = $1 AND id = $2 RETURNING *", [ownerId, id])).rows[0]);
  }
}
