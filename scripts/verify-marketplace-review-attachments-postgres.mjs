#!/usr/bin/env node
// 검증 전용: 새로 초기화한 전용 Unix socket PostgreSQL에서만 합성 원장과 실제 SQL을 실행한다.
// 운영 URL·기존 DB·객체 저장소는 사용하지 않는다. 실행기는 종료 후 임시 cluster를 정지해야 한다.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const socket = process.env.MARKET_REVIEW_PHOTO_PROBE_SOCKET;
const target = process.env.MARKET_REVIEW_PHOTO_PROBE_URL;
assert.equal(process.env.NODE_ENV, "test");
assert(socket && target && socket.startsWith("/private/tmp/toonstudio-market-photo-pg-"));
assert.equal(realpathSync(socket), socket);
assert.equal(statSync(socket).mode & 0o077, 0);
const connection = new URL(target);
assert.equal(connection.hostname, "localhost");
assert.equal(connection.username, "toonstudio_review_photo_probe");
assert.equal(connection.password, "");
assert.equal(connection.pathname, "/postgres");
assert.deepEqual([...connection.searchParams], [["host", socket]]);
process.env.DATABASE_URL = connection.toString();

const apiRequire = createRequire(resolve(repo, "apps/api/package.json"));
const { Client } = apiRequire("pg");
const { eq } = apiRequire("drizzle-orm");
const { Image, encodePng } = apiRequire("image-js");
const client = new Client({ connectionString: connection.toString() });
assert.equal(client.connectionParameters.host, socket);
const load = (path) => import(pathToFileURL(resolve(repo, path)).href);
await client.connect();
const identity = (await client.query("select current_user as name, inet_server_addr() as address")).rows[0];
assert.equal(identity.name, "toonstudio_review_photo_probe");
assert.equal(identity.address, null);
assert.equal(Number((await client.query("select count(*) from pg_tables where schemaname='public'")).rows[0].count), 0,
  "The probe requires a fresh empty cluster, never an existing application database.");

const { db, dbPool, reviews } = await load("apps/api/src/platform/database/index.ts");
const { CreatorMarketplaceReviewAttachmentRepository } = await load("apps/api/src/modules/creator-marketplace/creator-marketplace-review-attachment.repository.ts");
const { loadMarketplacePhotoReviewRows } = await load("apps/api/src/modules/creator-marketplace/creator-marketplace-review-photo-query.ts");
const { prepareMarketplaceReviewImage } = await load("apps/api/src/modules/creator-marketplace/creator-marketplace-review-image.ts");
const { buildMarketplaceReviewAttachmentRuntimeAclSql, buildMarketplaceReviewAttachmentRuntimeAclViolationSql } =
  await load("scripts/lib/production-db-migrations-review-attachment-acl.mjs");
const migrationPath = "apps/api/src/platform/database/migrations/0161_marketplace_review_attachment.sql";
const migration = readFileSync(resolve(repo, migrationPath), "utf8");
let clock = new Date("2026-12-10T00:00:00.000Z");
const repository = new CreatorMarketplaceReviewAttachmentRepository(db, () => clock);
const scope = { resourceId: randomUUID(), titleId: "toonspectrum:market-package:" + createHash("sha256").update("photo-probe").digest("hex") };
const png = Buffer.from(encodePng(new Image(2, 3, { colorModel: "RGBA" })));
const image = prepareMarketplaceReviewImage({ buffer: png, size: png.byteLength, mimetype: "image/png" });
const report = {
  scope: "Actual review attachment repository, migration, ACL and photo pagination SQL in a disposable local PostgreSQL cluster; no real accounts or object storage",
  postgres: (await client.query("select version() as version")).rows[0].version,
  migrationSha256: createHash("sha256").update(migration).digest("hex"),
  checks: [],
};
async function check(name, body) { await body(); report.checks.push({ name, passed: true }); }
async function user(id) {
  await client.query('insert into public."user" (id,name) values ($1,$1) on conflict do nothing', [id]);
  return id;
}
async function review(owner, createdAt = clock, id = randomUUID(), reviewScope = scope) {
  await client.query('insert into review (id,"userId","titleId",rating,text,"createdAt") values ($1,$2,$3,50,$4,$5)',
    [id, owner, reviewScope.titleId, "original review", createdAt]);
  return id;
}
function object(row) {
  return { id: row.id, digest: image.digest, providerId: "cloudflare-r2", purpose: "market-review-image",
    bucket: "probe-private-export", objectPath: `market-review-images/${row.id}/${image.digest}.png`,
    byteLength: image.byteLength, contentType: "image/png" };
}
async function prepare(owner, targetScope = scope, operationId = randomUUID()) {
  const intent = await repository.reserve(targetScope, owner, operationId);
  const claimed = await repository.claimUpload(targetScope, owner, intent.id);
  assert.equal(typeof claimed.leaseToken, "string");
  const reference = object(claimed);
  await repository.prepareUpload(claimed.id, claimed.leaseToken, reference, image);
  return { claimed, reference };
}
async function ready(owner, targetScope = scope) {
  const prepared = await prepare(owner, targetScope);
  const row = await repository.finishUpload(prepared.claimed.id, prepared.claimed.leaseToken);
  return { row, reference: prepared.reference };
}
async function bind(owner, reviewId, ids, targetScope = scope) {
  await db.transaction((transaction) => repository.bind(transaction, targetScope, owner, reviewId, ids));
}
async function httpFailure(promise, status, code) {
  await assert.rejects(promise, (error) => error.getStatus?.() === status && error.getResponse?.().code === code);
}
async function stored(id) {
  const rows = await client.query('select * from creator_marketplace_review_attachment where id=$1', [id]);
  assert.equal(rows.rows.length, 1);
  return rows.rows[0];
}
async function cleanupClaim(id) {
  const rows = await repository.claimCleanup();
  const row = rows.find((candidate) => candidate.id === id);
  assert(row, "expected cleanup claim");
  for (const other of rows.filter((candidate) => candidate.id !== id)) await repository.finishCleanup(other, true);
  return row;
}

try {
  await check("missing ledger is photo-unavailable without runtime DDL", async () => {
    assert.equal(await repository.available(), false);
  });
  await client.query(`
    create table public."user" (
      id text primary key, name text, image text, avatar text, status text not null default 'active', "deletedAt" timestamp
    );
    create table public.review (
      id text primary key, "userId" text not null references public."user"(id) on delete cascade,
      "titleId" text not null, rating integer not null, text text not null default '', tags jsonb not null default '[]',
      spoiler boolean not null default false, hidden boolean not null default false, "createdAt" timestamp,
      unique("userId","titleId")
    );
    create role toonstudio_photo_runtime nologin noinherit nobypassrls;
    create role anon nologin noinherit nobypassrls;
    create role authenticated nologin noinherit nobypassrls;
  `);
  await check("additive migration is repeatable and exposes no anonymous table privileges", async () => {
    await client.query(migration);
    await client.query(migration);
    assert.equal(await repository.available(), true);
    const permissions = (await client.query(`select
      has_table_privilege('anon','public.creator_marketplace_review_attachment','SELECT') as anon,
      has_table_privilege('authenticated','public.creator_marketplace_review_attachment','SELECT') as authenticated`)).rows[0];
    assert.equal(permissions.anon, false);
    assert.equal(permissions.authenticated, false);
  });
  await check("runtime ACL allows only required writes and rejects owner changes and hard deletes", async () => {
    await client.query(buildMarketplaceReviewAttachmentRuntimeAclSql("toonstudio_photo_runtime"));
    assert.equal((await client.query(`select ${buildMarketplaceReviewAttachmentRuntimeAclViolationSql("toonstudio_photo_runtime")} as violation`)).rows[0].violation, false);
    try {
      await client.query("set role toonstudio_photo_runtime");
      await client.query("select id from creator_marketplace_review_attachment");
      await assert.rejects(client.query("delete from creator_marketplace_review_attachment"), { code: "42501" });
      await assert.rejects(client.query('update creator_marketplace_review_attachment set "ownerId"=null'), { code: "42501" });
    } finally { await client.query("reset role"); }
  });

  const owner = await user("photo-owner");
  const other = await user("other-owner");
  const operationId = randomUUID();
  let intent;
  await check("concurrent intent retries and response loss preserve the same operation/id", async () => {
    const results = await Promise.all([0, 1].map(() => repository.reserve(scope, owner, operationId)));
    assert.equal(results[0].id, results[1].id);
    intent = results[0];
  });
  await check("other owner and package cannot claim an existing intent", async () => {
    await httpFailure(repository.claimUpload(scope, other, intent.id), 404, "review_attachment_not_found");
    await httpFailure(repository.claimUpload({ ...scope, titleId: "other-package" }, owner, intent.id), 404, "review_attachment_not_found");
  });
  await check("SQL CHECK rejects partial NULL metadata and out-of-range dimensions", async () => {
    await assert.rejects(client.query('update creator_marketplace_review_attachment set digest=$2 where id=$1', [intent.id, image.digest]), { code: "23514" });
    const candidate = await ready(owner);
    await assert.rejects(client.query('update creator_marketplace_review_attachment set width=1601 where id=$1', [candidate.row.id]), { code: "23514" });
    await assert.rejects(client.query('update creator_marketplace_review_attachment set "byteLength"=4194305 where id=$1', [candidate.row.id]), { code: "23514" });
  });
  const first = await ready(owner);
  await check("ready response loss can be recovered but only its owner reads an unbound draft", async () => {
    assert.equal((await repository.claimUpload(scope, owner, first.row.id)).state, "ready");
    assert.equal((await repository.readable(scope, first.row.id, owner)).id, first.row.id);
    await httpFailure(repository.readable(scope, first.row.id, other), 404, "review_attachment_not_found");
    await httpFailure(repository.readable(scope, first.row.id, null), 404, "review_attachment_not_found");
  });
  const reviewId = await review(owner);
  await check("bound photos are public only through the current visible same-package review", async () => {
    await bind(owner, reviewId, [first.row.id]);
    assert.equal((await repository.readable(scope, first.row.id, null)).id, first.row.id);
    await httpFailure(repository.readable({ ...scope, titleId: "other-package" }, first.row.id, null), 404, "review_attachment_not_found");
    await client.query("update review set hidden=true where id=$1", [reviewId]);
    await httpFailure(repository.readable(scope, first.row.id, owner), 404, "review_attachment_not_found");
    assert.equal((await loadMarketplacePhotoReviewRows(scope, { limit: 12 })).totalCount, 0);
    await client.query("update review set hidden=false where id=$1", [reviewId]);
  });
  await check("bound temporary DELETE and observed late PUT cannot remove or retire a saved photo", async () => {
    await httpFailure(repository.cancel(scope, owner, first.row.id), 409, "attachment_already_attached");
    await repository.observeRetiredUpload(first.reference);
    assert.equal((await stored(first.row.id)).state, "ready");
    assert.equal((await stored(first.row.id)).reviewId, reviewId);
  });
  const foreign = await ready(other);
  await check("mixed-author replacement rolls back text and photos together", async () => {
    await httpFailure(db.transaction(async (transaction) => {
      await transaction.update(reviews).set({ text: "should rollback" }).where(eq(reviews.id, reviewId));
      await repository.bind(transaction, scope, owner, reviewId, [first.row.id, foreign.row.id]);
    }), 404, "review_attachment_not_found");
    assert.equal((await client.query("select text from review where id=$1", [reviewId])).rows[0].text, "original review");
    assert.equal((await stored(first.row.id)).reviewId, reviewId);
  });
  await check("replacing photos retires the old address and [] removes all without reopening it", async () => {
    const next = await ready(owner);
    await bind(owner, reviewId, [next.row.id]);
    assert.equal((await stored(first.row.id)).state, "deleting");
    assert.equal((await stored(first.row.id)).reviewKey, reviewId);
    await bind(owner, reviewId, []);
    assert.equal((await stored(next.row.id)).state, "deleting");
    await httpFailure(repository.readable(scope, next.row.id, owner), 404, "review_attachment_not_found");
  });
  const canceled = await prepare(other);
  await check("cancel/finish race cannot publish an in-flight upload and cleanup respects its lease", async () => {
    await repository.cancel(scope, other, canceled.claimed.id);
    await httpFailure(repository.finishUpload(canceled.claimed.id, canceled.claimed.leaseToken), 409, "review_attachment_upload_expired");
    assert.equal((await repository.claimCleanup()).some((row) => row.id === canceled.claimed.id), false);
    clock = new Date(canceled.claimed.leaseExpiresAt.getTime() + 60_001);
    const claim = await cleanupClaim(canceled.claimed.id);
    await repository.finishCleanup(claim, true);
    assert.equal((await stored(claim.id)).state, "deleted");
  });
  await check("one delayed reconciliation finishes and a newly observed late PUT reopens only its same address", async () => {
    clock = new Date(clock.getTime() + 24 * 60 * 60 * 1000 + 1);
    const claim = await cleanupClaim(canceled.claimed.id);
    await repository.finishCleanup(claim, true);
    assert.equal((await stored(claim.id)).cleanupAt.getUTCFullYear(), 9999);
    await repository.observeRetiredUpload({ ...canceled.reference, digest: "f".repeat(64) });
    assert.equal((await stored(claim.id)).state, "deleted");
    await repository.observeRetiredUpload(canceled.reference);
    assert.equal((await stored(claim.id)).state, "deleting");
    assert.equal((await stored(claim.id)).deletedAt, null);
    await repository.finishCleanup(claim, true);
    assert.equal((await stored(claim.id)).state, "deleting", "stale cleanup token cannot close the renewed cycle");
  });
  await check("failed upload needs a fresh operation; expired intent cannot be reused", async () => {
    const failure = await prepare(owner);
    await repository.failUpload(failure.claimed.id, failure.claimed.leaseToken);
    await httpFailure(repository.claimUpload(scope, owner, failure.claimed.id), 409, "review_attachment_upload_in_progress");
    await httpFailure(repository.reserve(scope, owner, failure.claimed.operationId), 409, "review_attachment_intent_expired");
    const fresh = await repository.reserve(scope, owner, randomUUID());
    assert.notEqual(fresh.id, failure.claimed.id);
  });

  const pagedScope = { resourceId: randomUUID(), titleId: scope.titleId + ":pages" };
  const expected = [];
  const records = [];
  for (let index = 0; index < 11; index += 1) {
    const actor = await user("page-author-" + index);
    const createdAt = index === 0 ? null : `2026-01-01 00:00:${String(Math.floor(index / 3)).padStart(2, "0")}.123456`;
    const id = index === 4 ? "긴".repeat(180) : randomUUID();
    const key = await review(actor, createdAt, id, pagedScope);
    const uploaded = await ready(actor, pagedScope);
    await bind(actor, key, [uploaded.row.id], pagedScope);
    records.push({ actor, key, uploaded });
    expected.push({ id, stamp: createdAt === null ? 0 : Date.parse(createdAt.replace(" ", "T").slice(0, 23) + "Z") });
  }
  const hidden = records.at(-1);
  await client.query("update review set hidden=true where id=$1", [hidden.key]);
  expected.pop();
  await check("full photo keyset pages cover ties/NULL timestamps/long Unicode IDs without offset drift", async () => {
    let cursor; const actual = [];
    for (let pageIndex = 0; pageIndex < 10; pageIndex += 1) {
      const page = await loadMarketplacePhotoReviewRows(pagedScope, { limit: 3, cursor });
      assert.equal(page.totalCount, 10);
      actual.push(...page.rows.map((row) => row.id));
      if (!page.nextCursor) break;
      assert(page.nextCursor.length <= 512);
      cursor = page.nextCursor;
    }
    expected.sort((left, right) => right.stamp - left.stamp || Buffer.from(right.id).compare(Buffer.from(left.id)));
    assert.deepEqual(actual, expected.map((row) => row.id));
    assert.equal(new Set(actual).size, 10);
  });
  await check("deleted review cursor anchors remain usable and deleted photos never become owner drafts", async () => {
    const firstPage = await loadMarketplacePhotoReviewRows(pagedScope, { limit: 2 });
    assert(firstPage.nextCursor);
    const last = firstPage.rows.at(-1);
    const record = records.find((entry) => entry.key === last.id);
    await client.query("delete from review where id=$1", [last.id]);
    const retired = await stored(record.uploaded.row.id);
    assert.equal(retired.reviewId, null);
    assert.equal(retired.reviewKey, last.id);
    await httpFailure(repository.readable(pagedScope, retired.id, record.actor), 404, "review_attachment_not_found");
    const next = await loadMarketplacePhotoReviewRows(pagedScope, { limit: 2, cursor: firstPage.nextCursor });
    assert(next.rows.length > 0);
    assert(next.rows.every((row) => !firstPage.rows.some((previous) => previous.id === row.id)));
  });
  await check("account cascade retains its locator for GC without public access", async () => {
    const record = records[0];
    await client.query('delete from public."user" where id=$1', [record.actor]);
    const orphan = await stored(record.uploaded.row.id);
    assert.equal(orphan.ownerId, null); assert.equal(orphan.reviewId, null);
    assert.equal(orphan.objectPath, record.uploaded.reference.objectPath);
    await httpFailure(repository.readable(pagedScope, orphan.id, null), 404, "review_attachment_not_found");
  });
  await check("parallel reservations serialize the pending quota", async () => {
    const actor = await user("quota-owner");
    const results = await Promise.allSettled(Array.from({ length: 11 }, () => repository.reserve(scope, actor, randomUUID())));
    assert.equal(results.filter((row) => row.status === "fulfilled").length, 10);
    const rejected = results.find((row) => row.status === "rejected");
    assert.equal(rejected.reason.getStatus(), 429);
    assert.equal(rejected.reason.getResponse().code, "review_attachment_quota_exceeded");
  });
  await check("concurrent replacements serialize on the owned review row instead of accumulating photos", async () => {
    const actor = await user("concurrent-reviewer");
    const key = await review(actor);
    const candidates = await Promise.all([ready(actor), ready(actor)]);
    await Promise.all(candidates.map((candidate) => bind(actor, key, [candidate.row.id])));
    const count = await client.query('select count(*) from creator_marketplace_review_attachment where "reviewId"=$1', [key]);
    assert.equal(Number(count.rows[0].count), 1);
  });
} finally {
  await dbPool.end();
  await client.end();
  const output = resolve(dirname(socket), "report.json");
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ report: output, checks: report.checks.length, migrationSha256: report.migrationSha256 }));
}
