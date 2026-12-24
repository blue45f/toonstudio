import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createDefaultCreatorPublicationDirective, writeCreatorPublicationDirective, readCreatorPublicationDirective } from "@toonstudio/contracts/creator-publication-contract";
import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import type * as DatabaseRuntime from "../../platform/database";

const target = process.env.STUDIO_LIVE_POSTGRES_INTEGRATION_URL?.trim();
if (process.env.CI && !target) throw new Error("CI requires an isolated PostgreSQL publication race target");

describe.skipIf(!target)("공개 전환과 원고 저장의 PostgreSQL 경쟁", () => {
  let pool: Pool;
  let runtime: typeof DatabaseRuntime;
  let raw: typeof import("../../server/creator/works");
  let publishing: typeof import("./community-publishing");
  let publication: typeof import("../../server/creator/publication");
  let caps: readonly string[];
  const users: string[] = [], works: string[] = [];
  const future = new Date(Date.now() + 3 * 60_000);
  const manuscript = {
    version: 8, pagesList: [{ id: "page-a", bg: "#fff", bgGrad: null, canvasH: 720, canvasW: 720,
      printFrames: [{ trim: { x: 20, y: 20, width: 680, height: 680 }, bleed: 10, inner: null }],
      elements: [{ id: "text", type: "text", text: "original", x: 1, y: 2, width: 80, fontSize: 20, fill: "#222", rotation: 0, textBackgroundEnabled: true }] }],
    unknownAuthoringField: { preserved: "untouched" },
  };

  beforeAll(async () => {
    validatePostgresIntegrationUrl(target!);
    vi.stubEnv("DATABASE_URL", target!);
    pool = new Pool({ connectionString: target!, max: 4, application_name: "publication-race-proof" });
    runtime = await import("../../platform/database");
    raw = await import("../../server/creator/works");
    publishing = await import("./community-publishing");
    publication = await import("../../server/creator/publication");
    caps = (await import("./studio-bg3d-reader-capability")).STUDIO_READER_CAPABILITIES;
  });
  afterEach(async () => {
    if (works.length) await pool.query('DELETE FROM creator_work WHERE id=ANY($1::text[])', [works.splice(0)]);
    if (users.length) await pool.query('DELETE FROM "user" WHERE id=ANY($1::text[])', [users.splice(0)]);
  });
  afterAll(async () => {
    await Promise.all([pool?.end(), runtime?.dbPool.end()]);
    vi.unstubAllEnvs();
  });

  async function read(id: string) {
    return (await pool.query<{ doc: Record<string, unknown>; status: string; revision: number }>(
      "SELECT doc,status,revision FROM creator_work WHERE id=$1", [id])).rows[0]!;
  }
  async function readPublication(id: string) {
    return (await pool.query<{ state: string; scheduledAt: Date | null; releaseId: string }>(
      'SELECT state,"scheduledAt","releaseId" FROM creator_work_publication WHERE "workId"=$1', [id])).rows[0]!;
  }
  async function fixture(explicit: boolean, initiallyPublished = false) {
    const owner = randomUUID(), outsider = randomUUID();
    users.push(owner, outsider);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2),($3,$4)', [owner, "원고 소유자", outsider, "별도 계정"]);
    const doc = writeCreatorPublicationDirective(manuscript, {
      ...createDefaultCreatorPublicationDirective(), mode: initiallyPublished ? "immediate" : "scheduled",
      visibility: "public", scheduledAt: initiallyPublished ? null : future.toISOString(),
    });
    const created = await raw.createWork(owner, { title: "예약 회귀 " + randomUUID(), format: "cuttoon", status: initiallyPublished ? "published" : "draft", doc, readerCapabilities: caps });
    const id = created.id; works.push(id);
    if (!explicit) return { id, owner, outsider, releaseId: "" };
    const release = await publishing.createCreatorWorkRelease(owner, id);
    await publishing.publishCreatorWorkRelease(owner, id, release.id, { visibility: "public", scheduledAt: future.toISOString() });
    return { id, owner, outsider, releaseId: release.id };
  }

  it("기존 예약은 예정 시간에 한 번만 공개되고 복합 원고를 그대로 유지한다", async () => {
    const { id } = await fixture(false);
    expect((await publication.promoteDueCreatorPublications({ now: new Date(future.getTime() - 1) })).workIds).not.toContain(id);
    const before = await read(id);
    const results = await Promise.all([publication.promoteDueCreatorPublications({ now: future }), publication.promoteDueCreatorPublications({ now: future })]);
    expect(results.flatMap(r => r.workIds).filter(value => value === id)).toHaveLength(1);
    const after = await read(id);
    expect(after).toMatchObject({ status: "published", revision: before.revision + 1, doc: manuscript });
    expect(readCreatorPublicationDirective(after.doc)?.publishedAt).toBe(future.toISOString());
    expect((await publication.promoteDueCreatorPublications({ now: future })).workIds).not.toContain(id);
    expect(await read(id)).toEqual(after);
  });

  it("기존 예약을 소유자만 취소하고 새 편집 필드는 지우지 않는다", async () => {
    const { id, owner, outsider } = await fixture(false);
    const before = await read(id);
    await expect(publication.cancelScheduledCreatorPublication(outsider, id)).rejects.toThrow();
    expect(await read(id)).toEqual(before);
    await expect(publication.cancelScheduledCreatorPublication(owner, id)).resolves.toMatchObject({ source: "legacy", state: "unpublished" });
    const after = await read(id);
    expect(after).toMatchObject({ status: "draft", revision: before.revision + 1, doc: manuscript });
    expect(readCreatorPublicationDirective(after.doc)).toMatchObject({ mode: "immediate", visibility: "private", scheduledAt: null });
  });

  it.each(["cancel", "publish", "promote"] as const)("릴리스 %s와 저장의 잠금 순서가 원고 변경을 잃지 않는다", async action => {
    const { id, owner, releaseId } = await fixture(true);
    const before = await read(id);
    const blocker = await pool.connect();
    let transition: Promise<unknown> | undefined, save: ReturnType<typeof raw.updateWork> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query('SELECT id FROM creator_work_publication WHERE "workId"=$1 FOR UPDATE', [id]);
      transition = action === "cancel" ? publishing.unpublishCreatorWork(owner, id, { scheduledOnly: true })
        : action === "publish" ? publishing.publishCreatorWorkRelease(owner, id, releaseId, { visibility: "public" })
        : publishing.promoteDueCreatorCommunityPublications(future);
      await expect.poll(async () => Number((await pool.query(
        "SELECT count(*)::int AS count FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%creator_work_publication%'",
      )).rows[0].count), { timeout: 8000 }).toBeGreaterThan(0);
      const changed = { ...before.doc, pagesList: [{ ...manuscript.pagesList[0]!,
        elements: [{ ...manuscript.pagesList[0]!.elements[0]!, text: "newer acknowledged owner save" }] }] };
      save = raw.updateWork(owner, id, { doc: changed, baseRevision: before.revision, readerCapabilities: caps });
      // The manuscript writer waits for the SAME work advisory lock; it must not race through
      // before a publication-row owner and later be silently overwritten by stale JSON.
      await expect.poll(async () => Number((await pool.query(
        "SELECT count(*)::int AS count FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%pg_advisory_xact_lock%'",
      )).rows[0].count), { timeout: 8000 }).toBeGreaterThan(0);
      await blocker.query("COMMIT");
      await transition;
      const saved = await save;
      const after = await read(id);
      expect(saved.revision).toBe(before.revision + 1);
      expect(after.revision).toBe(saved.revision);
      expect(after.doc).toMatchObject({ ...manuscript, pagesList: changed.pagesList });
      expect((await readPublication(id)).state).toBe(action === "cancel" ? "unpublished" : "published");
      if (action === "cancel") {
        // The owner manuscript save carried the old JSON directive, but the explicit release
        // cancellation is authoritative and must not be resurrected by the legacy sweep.
        expect((await publication.promoteDueCreatorPublications({ now: future })).workIds).not.toContain(id);
        expect((await read(id)).status).toBe("draft");
        expect(readCreatorPublicationDirective((await read(id)).doc)?.visibility).toBe("private");
        // A newly requested explicit schedule remains possible after cancellation.
        const nextAt = new Date(future.getTime() + 120_000);
        await publishing.publishCreatorWorkRelease(owner, id, releaseId, { visibility: "public", scheduledAt: nextAt.toISOString() });
        expect(await readPublication(id)).toMatchObject({ state: "scheduled", scheduledAt: nextAt });
        expect((await publication.promoteDueCreatorPublications({ now: future })).workIds).not.toContain(id);
      }
    } finally {
      await blocker.query("ROLLBACK").catch(() => {});
      blocker.release();
      await Promise.allSettled([transition, save]);
    }
  }, 60_000);

  it("예정 시각을 뒤로 미룬 릴리스는 오래된 순회가 공개하지 못한다", async () => {
    const { id } = await fixture(true);
    const { STUDIO_CRDT_ADVISORY_LOCK_NAMESPACE } = await import("./studio-crdt.repository");
    const blocker = await pool.connect();
    let promotion: ReturnType<typeof publishing.promoteDueCreatorCommunityPublications> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [STUDIO_CRDT_ADVISORY_LOCK_NAMESPACE + id]);
      promotion = publishing.promoteDueCreatorCommunityPublications(future);
      await expect.poll(async () => Number((await pool.query(
        "SELECT count(*)::int AS count FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%pg_advisory_xact_lock%'",
      )).rows[0].count), { timeout: 8000 }).toBeGreaterThan(0);
      const later = new Date(future.getTime() + 60_000);
      await blocker.query('UPDATE creator_work_publication SET "scheduledAt"=$1 WHERE "workId"=$2', [later, id]);
      await blocker.query("COMMIT");
      expect(await promotion).not.toContain(id);
      expect(await readPublication(id)).toMatchObject({ state: "scheduled", scheduledAt: later });
      expect((await read(id)).status).toBe("draft");
    } finally {
      await blocker.query("ROLLBACK").catch(() => {});
      blocker.release();
      await promotion?.catch(() => {});
    }
  }, 60_000);

  it("예전 편집기의 일반 저장이 취소한 명시 릴리스의 공개 상태를 되살리지 않는다", async () => {
    const { id, owner, outsider } = await fixture(true);
    await publication.cancelScheduledCreatorPublication(owner, id);
    const before = await read(id);
    const stale = writeCreatorPublicationDirective({ ...manuscript, unknownAuthoringField: { preserved: "new edit" } },
      { ...createDefaultCreatorPublicationDirective(), visibility: "public", mode: "immediate" });
    await publication.updateWork(owner, id, { doc: stale, status: "published", baseRevision: before.revision, readerCapabilities: caps });
    expect((await read(id)).doc.unknownAuthoringField).toEqual({ preserved: "new edit" });
    expect((await readPublication(id)).state).toBe("unpublished");
    expect(await publication.getWork(id, outsider)).toBeNull();
    expect((await read(id)).status).toBe("draft");
    // Even pre-existing inconsistent status/doc from a prior deployed version is filtered.
    await pool.query("UPDATE creator_work SET status='published',doc=$1::jsonb WHERE id=$2", [JSON.stringify(stale), id]);
    expect(await publication.getWork(id, outsider)).toBeNull();
    expect((await publication.listWorks({ viewerId: outsider, userId: owner })).some(work => work.id === id)).toBe(false);
    expect(await publication.getWork(id, owner)).not.toBeNull();
  });

  it("이미 공개한 명시 릴리스는 오래된 비공개 저장으로 숨겨지지 않는다", async () => {
    const { id, owner, outsider, releaseId } = await fixture(true);
    await publishing.publishCreatorWorkRelease(owner, id, releaseId, { visibility: "public" });
    const before = await read(id);
    const stale = writeCreatorPublicationDirective({ ...manuscript, unknownAuthoringField: { preserved: "new private edit" } },
      { ...createDefaultCreatorPublicationDirective(), visibility: "private" });
    await raw.updateWork(owner, id, { doc: stale, status: "draft", baseRevision: before.revision, readerCapabilities: caps });
    const after = await read(id);
    expect(after).toMatchObject({ status: "published", revision: before.revision + 1, doc: { unknownAuthoringField: { preserved: "new private edit" } } });
    expect(readCreatorPublicationDirective(after.doc)?.visibility).toBe("public");
    expect(await publication.getWork(id, outsider)).not.toBeNull();
    // The same release can deliberately be unpublished with the explicit endpoint.
    await publishing.unpublishCreatorWork(owner, id);
    expect(await publication.getWork(id, outsider)).toBeNull();
  });

  it("팀 원고의 소유자·편집자 저장도 명시 공개를 바꾸지 않는다", async () => {
    const { CreatorCollaborationRepository } = await import("./creator-collaboration.repository");
    const team = new CreatorCollaborationRepository();
    const { id, owner, outsider } = await fixture(true);
    await publication.cancelScheduledCreatorPublication(owner, id);
    const before = await read(id);
    const stale = writeCreatorPublicationDirective({ ...manuscript, unknownAuthoringField: { preserved: "owner edit" } },
      { ...createDefaultCreatorPublicationDirective(), visibility: "public", mode: "immediate" });
    await team.saveSharedDocument(owner, id, before.revision, 0n, { doc: stale, status: "published" }, undefined, caps);
    const ownerSaved = await read(id);
    expect(ownerSaved).toMatchObject({ status: "draft", revision: before.revision + 1, doc: { unknownAuthoringField: { preserved: "owner edit" } } });
    expect(await publication.getWork(id, outsider)).toBeNull();

    await team.invite(owner, id, outsider, "editor");
    const invitation = (await team.listInvitations(outsider, 50)).find(entry => entry.workId === id);
    expect(invitation).toBeDefined();
    await team.respondToInvitation(outsider, id, "accept", invitation!.invitationId);
    await team.saveSharedDocument(outsider, id, ownerSaved.revision, 0n,
      { doc: { ...stale, unknownAuthoringField: { preserved: "editor edit" } } }, undefined, caps);
    const editorSaved = await read(id);
    expect(editorSaved).toMatchObject({ status: "draft", revision: ownerSaved.revision + 1, doc: { unknownAuthoringField: { preserved: "editor edit" } } });
    expect(readCreatorPublicationDirective(editorSaved.doc)?.visibility).toBe("private");
    expect(await team.getSharedDocument(outsider, id)).toMatchObject({ role: "editor", revision: editorSaved.revision });
  });

  it("역사 원고만 복원하고 취소한 명시 공개 상태는 유지한다", async () => {
    const { restoreWorkRevision } = await import("./work-revision-service");
    const { id, owner, outsider } = await fixture(true, true);
    await publication.cancelScheduledCreatorPublication(owner, id);
    const before = await read(id);
    const saved = await raw.updateWork(owner, id, { doc: { ...before.doc, unknownAuthoringField: { preserved: "newer" } },
      baseRevision: before.revision, readerCapabilities: caps });
    const restored = await restoreWorkRevision(owner, id, 1, saved.revision, caps);
    expect(restored.revision).toBe(saved.revision + 1);
    const after = await read(id);
    expect(after).toMatchObject({ status: "draft", revision: restored.revision, doc: manuscript });
    expect(readCreatorPublicationDirective(after.doc)?.visibility).toBe("private");
    expect((await readPublication(id)).state).toBe("unpublished");
    expect(await publication.getWork(id, outsider)).toBeNull();
  });

  it("명시적인 밑그림 제외 공개 원본과 미공개 최신 raster를 같은 공개 캐시로 취급하지 않는다", async () => {
    const { buildStudioPublicDraftProjection, STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY: projectionCap } =
      await import("@toonstudio/contracts/studio-public-draft-projection");
    const { CreatorCollaborationRepository } = await import("./creator-collaboration.repository");
    const { CreatorService } = await import("./creator.service");
    const { decodeCreatorWorkDataImage } = await import("./creator-work-media");
    const { id, owner, outsider, releaseId } = await fixture(true);
    const team = new CreatorCollaborationRepository();
    const red = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
    const white = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5W2L8AAAAASUVORK5CYII=";
    const rough = { ...manuscript.pagesList[0]!.elements[0]!, id: "rough", layerRole: "rough", text: "private rough source" };
    const source = { ...manuscript, pagesList: [{ ...manuscript.pagesList[0]!, elements: [...manuscript.pagesList[0]!.elements, rough] }],
      master: { elements: [{ ...rough, id: "master-rough", hidden: true }] } };
    const excluded = { ...source, publicDraftProjection: buildStudioPublicDraftProjection(source, "exclude") };
    const before = await read(id);
    await raw.updateWork(owner, id, { doc: excluded, pages: [white], cover: white, baseRevision: before.revision, readerCapabilities: caps });
    const revision = await read(id);
    const projectedRelease = await publishing.createCreatorWorkRelease(owner, id);
    await publishing.publishCreatorWorkRelease(owner, id, projectedRelease.id, { visibility: "public" });
    expect(JSON.stringify((await publication.getWork(id, outsider))?.doc)).not.toContain("private rough source");
    expect(JSON.stringify((await publication.getWork(id, owner))?.doc)).toContain("private rough source");
    const prior = await read(id), oldReader = caps.filter(cap => cap !== projectionCap);
    await expect(raw.updateWork(owner, id, { doc: source, baseRevision: prior.revision, readerCapabilities: oldReader })).rejects.toThrow();
    await expect(raw.updateWork(owner, id, { doc: source, baseRevision: prior.revision, readerCapabilities: caps })).rejects.toThrow();
    expect(await read(id)).toEqual(prior);
    await team.invite(owner, id, outsider, "editor");
    const invite = (await team.listInvitations(outsider, 50)).find(entry => entry.workId === id)!;
    await team.respondToInvitation(outsider, id, "accept", invite.invitationId);
    const included = { ...source, publicDraftProjection: buildStudioPublicDraftProjection(source, "include") };
    // Authorized editors may update a captured snapshot using the existing choice but cannot
    // change that publication decision on the owner's behalf.
    await expect(team.saveSharedDocument(outsider, id, prior.revision, 0n, { doc: included, pages: [red] }, undefined, caps)).rejects.toThrow();
    await expect(team.saveSharedDocument(outsider, id, prior.revision, 0n, { doc: excluded, pages: [red] }, undefined, oldReader)).rejects.toThrow();
    const editorSnapshot = await team.getSharedDocument(outsider, id);
    expect(JSON.stringify(editorSnapshot?.document.doc)).toContain("private rough source");
    await team.saveSharedDocument(outsider, id, prior.revision, 0n, { doc: excluded, pages: [red] }, undefined, caps);
    const saved = await read(id);
    expect(saved.revision).toBe(prior.revision + 1);
    // Old active release is immutable although current raw raster has changed.
    expect((await publication.getWork(id, outsider))?.pages).toEqual([white]);
    const rawMedia = { publicationMedia: undefined } as unknown as CreatorService;
    const get = (actor: string, value: string) => CreatorService.prototype.getWorkMedia.call(rawMedia, id, { kind: "page", pageIndex: 0 },
      decodeCreatorWorkDataImage(value)!.sha256, actor);
    expect((await get(owner, red)).cacheControl).toContain("private");
    await expect(get(outsider, red)).rejects.toThrow();
    expect((await get(outsider, white)).cacheControl).toContain("public");
    // Owner explicitly creates a new include capture and releases it.
    const newCapture = await raw.updateWork(owner, id, { doc: included, pages: [red], baseRevision: saved.revision, readerCapabilities: caps });
    expect(newCapture.revision).toBe(saved.revision + 1);
    const newRelease = await publishing.createCreatorWorkRelease(owner, id);
    await publishing.publishCreatorWorkRelease(owner, id, newRelease.id, { visibility: "public" });
    expect(JSON.stringify((await publication.getWork(id, outsider))?.doc)).toContain("private rough source");
    expect((await get(owner, red)).cacheControl).toContain("public");
    // Even a damaged explicit manifest cannot expose the current authoring raster by falling
    // back to its mutable raw row. Simulate only our isolated fixture's invalid object.
    const invalidReleaseId = randomUUID();
    await pool.query(`INSERT INTO creator_work_release (id,"workId","ownerUserId","releaseNo","workRevision",fingerprint,manifest,state)
      VALUES($1,$2,$3,999,$4,$5,'{}'::jsonb,'published')`, [invalidReleaseId, id, owner, newCapture.revision + 1, "a".repeat(64)]);
    await pool.query('UPDATE creator_work_publication SET "releaseId"=$1 WHERE "workId"=$2', [invalidReleaseId, id]);
    expect(await publication.getWork(id, outsider)).toBeNull();
    expect((await publication.listWorks({ viewerId: outsider, userId: owner })).some(work => work.id === id)).toBe(false);
    expect(await publication.getWork(id, owner)).not.toBeNull();
    const { restoreWorkRevision } = await import("./work-revision-service");
    await expect(restoreWorkRevision(owner, id, 1, newCapture.revision, caps)).rejects.toThrow();
    expect((await read(id)).revision).toBe(newCapture.revision);
    expect(revision.revision).toBeGreaterThan(1);
    expect(releaseId).not.toBe(projectedRelease.id);
  }, 60_000);

  it("다른 사용자는 예약 릴리스를 취소하지 못하고 이미 공개된 릴리스는 예약 취소로 되돌리지 않는다", async () => {
    const { id, owner, outsider, releaseId } = await fixture(true);
    const before = await read(id), scheduled = await readPublication(id);
    await expect(publishing.unpublishCreatorWork(outsider, id, { scheduledOnly: true })).rejects.toThrow();
    expect(await read(id)).toEqual(before);
    expect(await readPublication(id)).toEqual(scheduled);
    await publishing.publishCreatorWorkRelease(owner, id, releaseId, { visibility: "public" });
    const published = await read(id);
    await expect(publishing.unpublishCreatorWork(owner, id, { scheduledOnly: true })).rejects.toThrow();
    expect(await read(id)).toEqual(published);
    expect((await readPublication(id)).state).toBe("published");
  });
});
