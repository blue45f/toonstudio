/** 격리된 로컬 PostgreSQL에서 실제 migration·소유권·중복 등록·철회 경합을 검증한다. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { Pool } from "pg";

import { PostgresCustomVoiceRepository, type CustomVoiceSqlPool } from "../apps/api/src/modules/creator-intelligence/custom-voice.repository";

const target = process.env.TEST_DATABASE_URL;
if (!target) throw new Error("격리된 TEST_DATABASE_URL이 필요합니다.");
const url = new URL(target);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("이 검증은 로컬 임시 PostgreSQL에서만 실행할 수 있습니다.");
const schema = `voice_test_${randomUUID().replaceAll("-", "")}`;
const sql = (value: string) => value.replaceAll("public.", `"${schema}".`);
const pool = new Pool({ connectionString: target, max: 5 });
const scoped: CustomVoiceSqlPool = {
  query: (text, values) => pool.query(sql(text), values),
  connect: async () => {
    const client = await pool.connect();
    return { query: (text, values) => client.query(sql(text), values), release: () => client.release() };
  },
};
const owner = `owner-${randomUUID()}`; const other = `other-${randomUUID()}`;
const repository = new PostgresCustomVoiceRepository(async () => scoped);
const base = { ownerId: owner, keyHash: "1".repeat(64), requestHash: "2".repeat(64), sampleHash: "3".repeat(64), name: "실제 DB 검증" };
let createdSchema = false;
try {
  await pool.query(`CREATE SCHEMA "${schema}"`); createdSchema = true;
  await pool.query(`CREATE TABLE "${schema}"."user" (id text PRIMARY KEY)`);
  await pool.query(`INSERT INTO "${schema}"."user" (id) VALUES ($1),($2)`, [owner, other]);
  const migration = await readFile(new URL("../apps/api/src/platform/database/migrations/0157_custom_voice.sql", import.meta.url), "utf8");
  await pool.query(sql(migration)); await pool.query(sql(migration));
  const results = await Promise.all([repository.claim(base), repository.claim(base), repository.claim(base)]);
  assert.equal(results.filter((value) => value.created).length, 1);
  assert.equal(new Set(results.map((value) => value.record.id)).size, 1);
  const record = results[0]?.record; assert.ok(record);
  assert.equal((await new PostgresCustomVoiceRepository(async () => scoped).get(owner, record.id))?.id, record.id);
  assert.equal(await repository.get(other, record.id), null);
  assert.equal((await repository.claim({ ...base, keyHash: "4".repeat(64) })).record.id, record.id);
  await assert.rejects(repository.claim({ ...base, requestHash: "5".repeat(64) }), (error: unknown) => error instanceof Error && error.message.includes("재사용"));
  assert.equal((await repository.attach(owner, record.id, "provider-fixture", false)).state, "ready");
  const revoked = await repository.revoke(owner, record.id); assert.ok(revoked?.revokedAtIso);
  assert.equal((await repository.attach(owner, record.id, "late-provider-fixture", false)).state, "delete-pending");
  assert.equal((await repository.deleted(owner, record.id)).state, "deleted");
  await assert.rejects(repository.attach(owner, record.id, "latest-provider-fixture", false));
  const renewed = await repository.claim({ ...base, keyHash: "6".repeat(64) }); assert.equal(renewed.created, true); assert.notEqual(renewed.record.id, record.id);
  for (let index = 0; index < 9; index += 1) {
    const digest = index.toString(16).padStart(64, "0");
    await repository.claim({ ...base, keyHash: digest, sampleHash: digest, requestHash: digest });
  }
  await assert.rejects(repository.claim({ ...base, keyHash: "a".repeat(64), sampleHash: "b".repeat(64) }), (error: unknown) => error instanceof Error && error.message.includes("10개"));
  assert.equal((await repository.list(owner)).filter((value) => value.state !== "deleted").length, 10);
  assert.deepEqual(await repository.list(other), []);
  console.log(JSON.stringify({ passed: true, checks: ["empty-schema-migration", "repeat-migration", "concurrent-single-claim", "restart-persistence", "owner-isolation", "sample-deduplication", "idempotency-conflict", "revoke-before-late-attach", "deleted-never-reactivated", "explicit-reregister", "capacity-rollback"] }));
} finally {
  if (createdSchema) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
  await pool.end();
}
