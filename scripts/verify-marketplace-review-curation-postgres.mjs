#!/usr/bin/env node
// 큐레이션 정렬 전용 실제 PostgreSQL 검증. 관리자 쓰기/감사 원장 경계는 별도 검증한다.
// 새 전용 Unix socket cluster에 합성 행만 넣으며 객체 저장소나 운영 연결은 사용하지 않는다.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function localProbeTarget() {
  const socket = process.env.MARKET_REVIEW_CURATION_PROBE_SOCKET;
  const target = process.env.MARKET_REVIEW_CURATION_PROBE_URL;
  if (process.env.NODE_ENV !== "test" || !socket || !target
    || !socket.startsWith("/private/tmp/toonstudio-market-curation-query-pg-")) {
    throw new Error("새 로컬 검증 cluster와 전용 환경변수로 실행해 주세요. 운영 연결은 허용하지 않습니다.");
  }
  let connection;
  try {
    connection = new URL(target);
    if (realpathSync(socket) !== socket || (statSync(socket).mode & 0o077) !== 0) throw new Error("socket");
  } catch {
    throw new Error("검증용 연결과 0700 Unix socket 경로를 확인해 주세요.");
  }
  if (connection.protocol !== "postgresql:" || connection.hostname !== "localhost"
    || connection.username !== "toonstudio_review_curation_probe" || connection.password !== ""
    || connection.pathname !== "/postgres"
    || JSON.stringify([...connection.searchParams]) !== JSON.stringify([["host", socket]])) {
    throw new Error("전용 로컬 검증 계정과 Unix socket 연결만 허용합니다.");
  }
  return { socket, target: connection.toString() };
}
const { socket, target } = localProbeTarget();
process.env.DATABASE_URL = target;
const apiRequire = createRequire(resolve(repo, "apps/api/package.json"));
const { Client } = apiRequire("pg");
const client = new Client({ connectionString: target });
assert.equal(client.connectionParameters.host, socket);
const load = (path) => import(pathToFileURL(resolve(repo, path)).href);
const digest = createHash("sha256").update("synthetic-photo-metadata-no-remote-object").digest("hex");
const scope = {
  resourceId: randomUUID(),
  titleId: "toonspectrum:market-package:" + createHash("sha256").update(randomUUID()).digest("hex"),
};
const otherScope = { resourceId: randomUUID(), titleId: scope.titleId + "-other" };
const placements = ["featured", "normal", "deprioritized"];
const records = [];
const report = {
  scope: "격리된 PostgreSQL의 실제 큐레이션 SQL·포토 전체 keyset 검증. 합성 metadata만 사용하며 객체 저장소·운영 DB는 사용하지 않음.",
  sourceSha256: {},
  checks: [],
};
let dbPool;
async function check(name, body) {
  await body();
  report.checks.push({ name, passed: true });
}
function stamp(value) {
  return value === null ? 0 : Date.parse(value.replace(" ", "T") + "Z");
}
function expectedRows(curated, source = records) {
  return source.filter((row) => row.visible).toSorted((left, right) =>
    (curated ? left.priority - right.priority : 0)
    || right.stamp - left.stamp || Buffer.from(right.id).compare(Buffer.from(left.id)));
}
async function photo(row, { photoScope = row.scope, ownerId = row.owner, position = 0 } = {}) {
  const id = randomUUID();
  await client.query(`
    insert into creator_marketplace_review_attachment
      (id,"ownerId","operationId","titleId","resourceId","reviewId","reviewKey",position,state,
       "providerId",bucket,"objectPath",digest,"contentType","byteLength",width,height,"expiresAt","cleanupAt")
    values ($1,$2,$3,$4,$5,$6,$6,$7,'ready','cloudflare-r2','probe-private-export',$8,$9,
      'image/png',4,1,1,now()+interval '1 day',now()+interval '1 day')
  `, [id, ownerId, randomUUID(), photoScope.titleId, photoScope.resourceId, row.id, position,
    `market-review-images/${id}/${digest}.png`, digest]);
  return id;
}
async function review({ id = randomUUID(), createdAt = null, reviewScope = scope, hidden = false, withPhoto = true } = {}) {
  const owner = randomUUID();
  await client.query('insert into public."user" (id,name) values ($1,$2)', [owner, "검증 전용 작성자"]);
  await client.query('insert into review (id,"userId","titleId",rating,text,"createdAt",hidden) values ($1,$2,$3,50,$4,$5,$6)',
    [id, owner, reviewScope.titleId, "합성 후기", createdAt, hidden]);
  const row = { id, owner, scope: reviewScope, stamp: stamp(createdAt), priority: 1, visible: !hidden && withPhoto };
  if (withPhoto) row.attachmentId = await photo(row);
  return row;
}
async function place(row, placement) {
  await client.query(`
    insert into creator_marketplace_review_curation ("reviewId",placement,revision,reason,"updatedBy")
    values ($1,$2,1,'검증 fixture 배치','fixture-admin')
    on conflict ("reviewId") do update set placement=excluded.placement,
      revision=creator_marketplace_review_curation.revision+1,reason=excluded.reason,"updatedAt"=now()
  `, [row.id, placement]);
  row.priority = placements.indexOf(placement);
}
async function rejectsCursor(promise) {
  await assert.rejects(promise, (error) =>
    error.getStatus?.() === 400 && error.getResponse?.().code === "review_photo_cursor_invalid");
}

await client.connect();
try {
  const identity = (await client.query("select current_user as name, inet_server_addr() as address")).rows[0];
  if (identity.name !== "toonstudio_review_curation_probe" || identity.address !== null) {
    throw new Error("전용 Unix socket 검증 서버가 아닙니다.");
  }
  if (Number((await client.query("select count(*) from pg_tables where schemaname='public'")).rows[0].count) !== 0) {
    throw new Error("기존 테이블이 있는 DB에서는 검증하지 않습니다. 새 임시 cluster를 생성해 주세요.");
  }
  assert.equal((await client.query("select datcollate from pg_database where datname=current_database()")).rows[0].datcollate, "C");
  report.postgres = (await client.query("select version() as version")).rows[0].version;
  const database = await load("apps/api/src/platform/database/index.ts");
  dbPool = database.dbPool;
  const { loadMarketplacePhotoReviewRows } = await load("apps/api/src/modules/creator-marketplace/creator-marketplace-review-photo-query.ts");
  const { parseMarketplacePhotoCursor } = await load("apps/api/src/modules/creator-marketplace/creator-marketplace-review-photo-cursor.ts");
  const { loadCreatorMarketplaceReviewCurations } = await load("apps/api/src/modules/creator-marketplace/creator-marketplace-review-curation-query.ts");
  const { buildMarketplaceReviewCurationRuntimeAclSql, buildMarketplaceReviewCurationRuntimeAclViolationSql } =
    await load("scripts/lib/production-db-migrations-review-curation-acl.mjs");
  const sourcePaths = [
    "apps/api/src/modules/creator-marketplace/creator-marketplace-review-photo-query.ts",
    "apps/api/src/modules/creator-marketplace/creator-marketplace-review-photo-cursor.ts",
    "apps/api/src/modules/creator-marketplace/creator-marketplace-review-curation-query.ts",
    "apps/api/src/platform/database/creator-marketplace-review-curation.schema.ts",
    "apps/api/src/platform/database/migrations/0161_marketplace_review_attachment.sql",
    "apps/api/src/platform/database/migrations/0162_marketplace_review_curation.sql",
    "scripts/lib/production-db-migrations-review-curation-acl.mjs",
  ];
  for (const path of sourcePaths) {
    report.sourceSha256[path] = createHash("sha256").update(readFileSync(resolve(repo, path))).digest("hex");
  }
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
  `);
  await client.query(readFileSync(resolve(repo, sourcePaths[4]), "utf8"));
  const timestamps = [
    "2026-12-10 04:00:00.789999", "2026-12-10 04:00:00.789001",
    "2026-12-09 01:00:00.000", null, "1970-01-01 00:00:00.000", "2025-01-01 00:00:00.000",
  ];
  for (const [index, createdAt] of timestamps.entries()) {
    for (const [priority, placement] of placements.entries()) {
      const id = index === 5 && priority === 2 ? "후기".repeat(90) : `${placement}-${index}-${randomUUID()}`;
      const row = await review({ id, createdAt });
      row.plannedPlacement = placement;
      row.priority = priority;
      records.push(row);
    }
  }
  async function walk(curated, limit, initialCursor, count = records.filter((row) => row.visible).length) {
    const collected = [];
    let cursor = initialCursor;
    for (let pageIndex = 0; pageIndex < 50; pageIndex += 1) {
      const page = await loadMarketplacePhotoReviewRows(scope, { curated, limit, ...(cursor ? { cursor } : {}) });
      assert.equal(page.totalCount, count);
      assert(page.rows.length <= limit);
      collected.push(...page.rows);
      if (!page.nextCursor) return collected;
      assert.notEqual(page.nextCursor, cursor);
      const parsed = parseMarketplacePhotoCursor(page.nextCursor, scope.titleId, curated);
      assert.equal(parsed.v, curated ? 2 : 1);
      if (curated) assert.equal(parsed.priority, Number(page.rows.at(-1).curationPriority));
      assert(page.nextCursor.length <= 512);
      cursor = page.nextCursor;
    }
    throw new Error("50페이지 안에 종료되지 않았습니다. 커서 전진 조건을 확인해 주세요.");
  }

  await check("0162 적용 전에도 구형 v1 포토 조회는 새 원장을 읽지 않고 유지된다", async () => {
    const rows = await walk(false, 4);
    assert.deepEqual(rows.map((row) => row.id), expectedRows(false).map((row) => row.id));
    await assert.rejects(loadMarketplacePhotoReviewRows(scope, { curated: true, limit: 2 }),
      (error) => error.cause?.code === "42P01" || error.code === "42P01");
  });
  await check("실제 0162 migration을 적용하고 재적용해 큐레이션 조회를 준비한다", async () => {
    const migration = readFileSync(resolve(repo, sourcePaths[5]), "utf8");
    await client.query(migration);
    await client.query(migration);
    for (const [index, row] of records.entries()) {
      if (row.plannedPlacement !== "normal" || index % 2 === 0) await place(row, row.plannedPlacement);
    }
  });
  await check("runtime ACL SQL은 재실행 가능하고 RLS·불변 trigger·최소 컬럼 권한을 확인한다", async () => {
    const role = "toonstudio_curation_runtime";
    await client.query(`create role ${role} nologin noinherit nobypassrls`);
    await client.query(buildMarketplaceReviewCurationRuntimeAclSql(role));
    const violated = async () => (await client.query(`select ${buildMarketplaceReviewCurationRuntimeAclViolationSql(role)} as value`)).rows[0].value;
    assert.equal(await violated(), false);
    await client.query(`grant update ("reviewId") on creator_marketplace_review_curation to ${role}`);
    assert.equal(await violated(), true);
    await client.query(buildMarketplaceReviewCurationRuntimeAclSql(role));
    assert.equal(await violated(), false);
    try {
      await client.query(`set role ${role}`);
      assert.equal((await client.query('select "reviewId" from creator_marketplace_review_curation limit 1')).rows.length, 1);
      assert.equal((await client.query('update creator_marketplace_review_curation set reason=reason where "reviewId"=$1', [records[0].id])).rowCount, 1);
      await assert.rejects(client.query('update creator_marketplace_review_curation set "reviewId"="reviewId"'), { code: "42501" });
      for (const statement of ["update creator_marketplace_review_curation_audit set reason=reason",
        "delete from creator_marketplace_review_curation_audit", "truncate creator_marketplace_review_curation_audit"]) {
        await assert.rejects(client.query(statement), { code: "42501" });
      }
    } finally { await client.query("reset role"); }
    for (const statement of ["update creator_marketplace_review_curation_audit set reason=reason",
      "delete from creator_marketplace_review_curation_audit", "truncate creator_marketplace_review_curation_audit"]) {
      await assert.rejects(client.query(statement), { code: "55000" });
    }
  });
  await check("모든 배치의 전체 페이지를 ASC 우선순위·DESC 밀리초/id로 누락 없이 순회한다", async () => {
    for (const size of [1, 2, 4, 7]) {
      const rows = await walk(true, size);
      assert.deepEqual(rows.map((row) => row.id), expectedRows(true).map((row) => row.id));
      assert.equal(new Set(rows.map((row) => row.id)).size, records.length);
      for (const row of rows) {
        assert.equal(Number(row.curationPriority), records.find((entry) => entry.id === row.id).priority);
      }
    }
  });
  await check("오래된 추천 후기는 최신 기본·하단 후기보다 앞에 오고 구형 순서는 그대로다", async () => {
    const curated = await walk(true, 2);
    assert(curated.slice(0, 6).every((row) => Number(row.curationPriority) === 0));
    assert(curated.slice(-6).every((row) => Number(row.curationPriority) === 2));
    const legacy = await walk(false, 2);
    assert.deepEqual(legacy.map((row) => row.id), expectedRows(false).map((row) => row.id));
    assert.notDeepEqual(curated.map((row) => row.id), legacy.map((row) => row.id));
  });
  const hidden = await review({ hidden: true, createdAt: "2030-01-01 00:00:00.000" });
  const noPhoto = await review({ withPhoto: false, createdAt: "2030-01-01 00:00:00.000" });
  const foreign = await review({ reviewScope: otherScope, createdAt: "2030-01-01 00:00:00.000" });
  const wrongOwner = await review({ withPhoto: false });
  await photo(wrongOwner, { ownerId: records[0].owner });
  const wrongScope = await review({ withPhoto: false });
  await photo(wrongScope, { photoScope: otherScope });
  await photo(records[0], { position: 1 });
  for (const row of [hidden, noPhoto, foreign, wrongOwner, wrongScope]) await place(row, "featured");
  await check("숨김·사진 없음·다른 상품·소유자 불일치는 정렬 후보와 count에서 제외한다", async () => {
    const rows = await walk(true, 3);
    assert.deepEqual(rows.map((row) => row.id), expectedRows(true).map((row) => row.id));
    assert.equal(rows.filter((row) => row.id === records[0].id).length, 1);
  });
  await check("미지정 normal0과 명시 normal1은 같은 tier이며 공개 응답에는 사유/처리자를 넣지 않는다", async () => {
    const result = await loadCreatorMarketplaceReviewCurations([...records.map((row) => row.id), hidden.id]);
    assert.equal(result.has(hidden.id), false);
    const normal = records.filter((row) => row.priority === 1).map((row) => result.get(row.id));
    assert(normal.some((row) => row.revision === 0));
    assert(normal.some((row) => row.revision === 1));
    assert(normal.every((row) => row.placement === "normal"));
    for (const row of result.values()) assert.deepEqual(Object.keys(row).toSorted(), ["placement", "revision"]);
  });
  await check("v1/v2 정렬 모드 혼용과 다른 상품의 커서는 실제 조회에서 400으로 거부한다", async () => {
    const legacy = await loadMarketplacePhotoReviewRows(scope, { limit: 2 });
    const curated = await loadMarketplacePhotoReviewRows(scope, { curated: true, limit: 2 });
    assert(legacy.nextCursor && curated.nextCursor);
    await rejectsCursor(loadMarketplacePhotoReviewRows(scope, { curated: true, limit: 2, cursor: legacy.nextCursor }));
    await rejectsCursor(loadMarketplacePhotoReviewRows(scope, { limit: 2, cursor: curated.nextCursor }));
    await rejectsCursor(loadMarketplacePhotoReviewRows(otherScope, { curated: true, limit: 2, cursor: curated.nextCursor }));
    const forged = JSON.parse(Buffer.from(curated.nextCursor, "base64url").toString("utf8"));
    forged.priority = 3;
    await rejectsCursor(loadMarketplacePhotoReviewRows(scope, {
      curated: true, limit: 2, cursor: Buffer.from(JSON.stringify(forged)).toString("base64url"),
    }));
  });
  await check("페이지 경계의 후기가 숨겨져도 원래 tier/timestamp/id 뒤에서 안전하게 이어간다", async () => {
    const ordered = expectedRows(true);
    const first = await loadMarketplacePhotoReviewRows(scope, { curated: true, limit: 4 });
    const boundary = ordered[3];
    assert(first.nextCursor);
    await client.query("update review set hidden=true where id=$1", [boundary.id]);
    try {
      const remaining = await walk(true, 2, first.nextCursor, records.length - 1);
      assert.deepEqual(remaining.map((row) => row.id), ordered.slice(4).map((row) => row.id));
    } finally {
      await client.query("update review set hidden=false where id=$1", [boundary.id]);
    }
  });
  await check("후기와 state가 삭제돼도 보존된 사진 anchor로 다음 페이지 경계를 유지한다", async () => {
    const ordered = expectedRows(true);
    const first = await loadMarketplacePhotoReviewRows(scope, { curated: true, limit: 2 });
    assert(first.nextCursor);
    const boundary = ordered[1];
    await client.query("delete from review where id=$1", [boundary.id]);
    boundary.visible = false;
    const remaining = await walk(true, 3, first.nextCursor);
    assert.deepEqual(remaining.map((row) => row.id), ordered.slice(2).map((row) => row.id));
    const preserved = (await client.query('select "reviewId","reviewKey" from creator_marketplace_review_attachment where id=$1', [boundary.attachmentId])).rows[0];
    assert.equal(preserved.reviewId, null);
    assert.equal(preserved.reviewKey, boundary.id);
  });
  await check("추천·하단 지정을 normal로 되돌리면 새 전체 조회가 기본 최신순으로 복귀한다", async () => {
    for (const row of records.filter((entry) => entry.visible && entry.priority !== 1)) await place(row, "normal");
    const curated = await walk(true, 3);
    const legacy = await walk(false, 3);
    assert.deepEqual(curated.map((row) => row.id), legacy.map((row) => row.id));
    assert.deepEqual(curated.map((row) => row.id), expectedRows(false).map((row) => row.id));
    assert(curated.every((row) => Number(row.curationPriority) === 1));
    const result = await loadCreatorMarketplaceReviewCurations(records.filter((row) => row.visible).map((row) => row.id));
    assert([...result.values()].every((row) => row.placement === "normal"));
    assert([...result.values()].some((row) => row.revision === 2));
  });
} finally {
  await dbPool?.end();
  await client.end();
  const output = resolve(dirname(socket), "curation-query-report.json");
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ report: output, checks: report.checks.length, sourceSha256: report.sourceSha256 }));
}
