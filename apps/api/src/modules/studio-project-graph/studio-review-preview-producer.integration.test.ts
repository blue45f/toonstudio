import { registerApprovedCutDeliveryCase } from "./studio-approved-cut-delivery-test-cases";
import type { PinnedShareCreate } from "@toonstudio/studio-project-model/pinned-review-share";
import { createHash, randomUUID } from "node:crypto";
import { Image, decodePng, encodePng } from "image-js";
import { Pool } from "pg";
import { PgDialect } from "drizzle-orm/pg-core";
import { studioHandoffReceiptQuery } from "../creator/studio-handoff-receipt-query";
import { canonicalJson, createStudioReviewSpatialAnchor } from "@toonstudio/studio-project-model";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type * as DatabaseRuntime from "../../platform/database";
import type { PrivateObjectStoragePort } from "../../platform/adapters/private-object-storage/private-object-storage.port";
import type { DrizzleStudioWorkAssetRepository } from "../creator/studio-work-asset.repository";
import type { StudioWorkAssetService } from "../creator/studio-work-asset.service";
import type { StudioProjectGraphRepository } from "./studio-project-graph.repository";
import type { StudioReviewPreviewProducerRepository } from "./studio-review-preview-producer.repository";
import type { StudioReviewPreviewProducerService } from "./studio-review-preview-producer.service";
import type { StudioReviewPreviewService } from "./studio-review-preview.service";
import { registerStudioReviewPreviewProducerCases } from "./studio-review-preview-producer-test-cases";
import type { deleteWork as DeleteWork } from "../../server/creator/works";
import { createCreatorWorkRevisionSnapshot } from "../../server/creator-work-revisions";
import { studioReviewPreviewDigest, studioReviewPreviewIntentKey, studioReviewPreviewPageAsset,
  type StudioReviewPreviewCapture, type StudioReviewPreviewIntent } from "./studio-review-preview-producer.contract";

const URL = process.env.STUDIO_LIVE_POSTGRES_INTEGRATION_URL?.trim();
if (process.env.CI && !URL) throw new Error("CI must provide STUDIO_LIVE_POSTGRES_INTEGRATION_URL; review preview pin/delete transactions cannot be skipped");
const withPostgres = URL ? describe : describe.skip;
withPostgres("review capture PostgreSQL ownership, immutable history and object lifetime", () => {
  let pool: Pool;
  let database: typeof DatabaseRuntime;
  let assets: DrizzleStudioWorkAssetRepository;
  let assetService: StudioWorkAssetService;
  let graph: StudioProjectGraphRepository;
  let repository: StudioReviewPreviewProducerRepository;
  let service: StudioReviewPreviewProducerService;
  let reader: StudioReviewPreviewService;
  let deleteWork: typeof DeleteWork;
  const users: string[] = [];
  const stored = new Map<string, Buffer>();
  let storage: PrivateObjectStoragePort;
  const previousDatabase = process.env.DATABASE_URL;
  const previousAdmission = process.env.STUDIO_WORK_ASSET_ADMISSION;
  const pixels = new Uint8Array([10, 20, 30, 40, 255, 0, 127, 0]);
  const png = Buffer.from(encodePng(new Image(2, 1, { data: pixels, colorModel: "RGBA" })));
  const file = () => ({ buffer: Buffer.from(png), size: png.length, mimetype: "image/png" });
  beforeAll(async () => {
    process.env.DATABASE_URL = URL!;
    pool = new Pool({ connectionString: URL, max: 3, application_name: "studio-review-preview-integration" });
    database = await import("../../platform/database");
    const assetModule = await import("../creator/studio-work-asset.repository");
    const assetServiceModule = await import("../creator/studio-work-asset.service");
    const graphModule = await import("./studio-project-graph.repository");
    const producerModule = await import("./studio-review-preview-producer.repository");
    const producerServiceModule = await import("./studio-review-preview-producer.service");
    const readerModule = await import("./studio-review-preview.service");
    deleteWork = (await import("../../server/creator/works")).deleteWork;
    storage = {
      async verifyPrivatePurposeBuckets() { return { ready: true, privatePurposeBuckets: 3 }; },
      async uploadImmutable(input) {
        const hash = createHash("sha256").update(input.bytes).digest("hex");
        const object = { contractVersion: "toonspectrum.private-object-storage.v2" as const, providerId: "cloudflare-r2" as const,
          purpose: input.purpose, digest: `sha256:${hash}`, objectPath: `sha256/${hash.slice(0, 2)}/${hash}`, byteLength: input.bytes.length, contentType: input.contentType };
        stored.set(`${object.purpose}:${object.digest}`, Buffer.from(input.bytes));
        return object;
      },
      async createSignedReadUrl({ object, expiresInSeconds }) {
        if (!stored.has(`${object.purpose}:${object.digest}`)) throw new Error("missing test object");
        return { url: `https://preview.invalid/${object.digest.slice(7)}`, expiresAtEpochMs: Date.now() + expiresInSeconds * 1000 };
      },
      async deleteGeneratedObject({ object }) { stored.delete(`${object.purpose}:${object.digest}`); },
    };
    assets = new assetModule.DrizzleStudioWorkAssetRepository();
    assetService = new assetServiceModule.StudioWorkAssetService(assets, storage);
    graph = new graphModule.StudioProjectGraphRepository();
    repository = new producerModule.StudioReviewPreviewProducerRepository(graph);
    service = new producerServiceModule.StudioReviewPreviewProducerService(repository, assetService);
    reader = new readerModule.StudioReviewPreviewService(graph, storage);
  });
  beforeEach(() => { process.env.STUDIO_WORK_ASSET_ADMISSION = "enable-immutable-readonly-work-assets-v1"; });
  afterEach(async () => {
    const ids = users.splice(0);
    try {
      if (ids.length) {
        // Remove owned graph history first: immutable revisions intentionally
        // reject the createdBy SET NULL caused by deleting their actor first.
        const cleanup = await pool.connect();
        try {
          await cleanup.query('BEGIN');
          const revisions = 'SELECT revision.id FROM studio_revision revision JOIN studio_artifact artifact ON artifact.id=revision."artifactId" JOIN studio_project_graph project ON project.id=artifact."projectId" JOIN creator_work work ON work.id=project."workId" WHERE work."userId"=ANY($1::text[])';
          await cleanup.query(`DELETE FROM studio_review WHERE "revisionId" IN (${revisions})`, [ids]);
          await cleanup.query(`DELETE FROM studio_revision_parent WHERE "revisionId" IN (${revisions})`, [ids]);
          await cleanup.query(`DELETE FROM studio_operation WHERE "resultRevisionId" IN (${revisions})`, [ids]);
          await cleanup.query(`DELETE FROM studio_mutation_receipt WHERE "resultRevisionId" IN (${revisions})`, [ids]);
          await cleanup.query('DELETE FROM creator_work WHERE "userId" = ANY($1::text[])', [ids]);
          await cleanup.query('DELETE FROM "user" WHERE id = ANY($1::text[])', [ids]);
          await cleanup.query('COMMIT');
        } catch (error) { await cleanup.query('ROLLBACK'); throw error; }
        finally { cleanup.release(); }
      }
    } finally { stored.clear(); }
  });
  afterAll(async () => {
    await Promise.all([pool?.end(), database?.dbPool.end()]);
    if (previousDatabase === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousDatabase;
    if (previousAdmission === undefined) delete process.env.STUDIO_WORK_ASSET_ADMISSION; else process.env.STUDIO_WORK_ASSET_ADMISSION = previousAdmission;
  });
  registerApprovedCutDeliveryCase({ pool: () => pool, service: () => service, graph: () => graph, storage: () => storage,
    readObject: (hash) => stored.get(`derived:sha256:${hash}`), addUser: (id) => users.push(id), capture: () => capture(8), completeCapture });
  registerStudioReviewPreviewProducerCases({ pool: () => pool, service: () => service, graph: () => graph,
    capture: () => capture(1), completeCapture });
  async function capture(pageCount = 2, extension: Record<string, unknown> = {},
    pageElements: (ordinal: number) => Record<string, unknown>[] = () => []) {
    const actor = randomUUID(), workId = randomUUID(); users.push(actor);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [actor, "Review capture integration"]);
    const doc = { ...extension, version: 3, width: 2, pagesList: Array.from({ length: pageCount }, (_, index) => ({ id: `page-${index}`, canvasH: 1,
      elements: [{ id: `cut-${index}`, type: "frame", x: 0, y: 0, width: 1, height: 1 }, ...pageElements(index)] })) };
    await pool.query(`WITH created AS (
      INSERT INTO creator_work (id,"userId",title,doc,revision) VALUES ($1,$2,$3,$4::jsonb,4) RETURNING id,revision
    ) INSERT INTO creator_work_revision ("workId",revision,snapshot)
      SELECT id,revision,$5::jsonb FROM created`,
      [workId, actor, "Review source", JSON.stringify(doc), JSON.stringify(createCreatorWorkRevisionSnapshot({ title: "Review source", doc, status: "published" }))]);
    const input: StudioReviewPreviewCapture = { intentId: randomUUID(), workId, sourceServerRevision: 4, sourceContentDigest: studioReviewPreviewDigest(doc), pageCount,
      title: "Pinned review", deviceId: "test-device", createdAt: new Date().toISOString() };
    const intent = await service.prepare(actor, input);
    return { actor, input, intent, doc };
  }
  async function completeCapture(actor: string, intent: StudioReviewPreviewIntent, pageFile: (ordinal: number) => ReturnType<typeof file> = file) {
    const pages = [];
    for (let ordinal = 0; ordinal < intent.pageCount; ordinal += 1) {
      const page = await service.upload(actor, intent, ordinal, pageFile(ordinal));
      pages.push({ ordinal, sha256: page.sha256 });
    }
    const result = await service.complete(actor, { intent, pages });
    if (result.status !== "completed") throw new Error("capture did not complete");
    const revision = (await graph.listRevisions(actor, intent.artifactId)).find((row) => row.id === result.subject.revisionId);
    if (!revision || revision.parentIds.length !== 1) throw new Error("missing actual capture submission");
    return { subject: result.subject, submissionId: revision.parentIds[0]! };
  }
  async function resolutionFixture(advanceSavedSource = true) {
    const f = await capture(1);
    const original = await completeCapture(f.actor, f.intent);
    const comment = await graph.createReviewComment(f.actor, original.subject.reviewId, { id: randomUUID(), body: "Correct this saved cut",
      severity: "note", assigneeIds: [], anchor: { kind: "artifact", artifactId: f.intent.artifactId,
        revisionId: original.subject.revisionId, scope: { projectId: f.intent.projectId } } });
    const newDoc = advanceSavedSource ? { ...f.doc, correction: "second saved document" } : f.doc;
    if (advanceSavedSource) await pool.query('UPDATE creator_work SET revision=5,doc=$2::jsonb WHERE id=$1', [f.input.workId, JSON.stringify(newDoc)]);
    // Deliberately older client clock: only saved revision and server sequence prove succession.
    const nextIntent = await service.prepare(f.actor, { ...f.input, intentId: randomUUID(), sourceServerRevision: advanceSavedSource ? 5 : 4,
      sourceContentDigest: studioReviewPreviewDigest(newDoc), createdAt: "2020-01-01T00:00:00Z" });
    const replacement = await completeCapture(f.actor, nextIntent);
    return { ...f, original, comment, replacement, nextIntent,
      resolve: { status: "resolved" as const, resolutionRevisionId: replacement.submissionId, resolutionSourceRef: replacement.subject } };
  }
  it.each([
    { roles: [], briefs: ["brief"] },
    { roles: ["role"], briefs: [] },
    { roles: [], briefs: [] },
    { roles: ["role-a", "role-b"], briefs: ["brief-a", "brief-b"] },
  ])("executes the handoff receipt query with PostgreSQL array parameters %j", async ({ roles, briefs }) => {
    const f = await capture(1);
    const query = new PgDialect().sqlToQuery(studioHandoffReceiptQuery(f.input.workId, roles, briefs));
    expect((await pool.query(query.sql, query.params)).rows).toEqual([]);
  });

  async function completionFixture() {
    const f = await resolutionFixture();
    await graph.resolveReviewComment(f.actor, f.comment.id, f.resolve);
    const production = new (await import("../creator/studio-production.repository")).DrizzleStudioProductionRepository();
    const completion = new (await import("../creator/studio-review-task-completion.repository")).StudioReviewTaskCompletionRepository();
    const empty = await production.getWorkspace(f.actor, f.input.workId);
    const at = new Date().toISOString(), taskId = "선화 수정 1";
    const task = { id: taskId, title: "Correct the saved cut", owner: "", due: "2026-09-20", progress: 50, status: "doing" as const,
      stage: "lineart" as const, priority: "normal" as const, role: null, hierarchyNodeId: "episode", dependencyIds: [], assigneeIds: [], reviewerIds: [], blockedReason: "",
      reviewRef: { subject: f.original.subject, commentId: f.comment.id, handoffId: "handoff" } };
    await production.saveWorkspace(f.actor, f.input.workId, empty.revision, { ...empty.document,
      tasks: [task, { ...task, id: "other-task", reviewRef: undefined }],
      hierarchy: [{ id: "episode", kind: "episode", parentId: null, title: "Episode", order: 0, pageId: null }],
      handoffs: [{ id: "handoff", hierarchyNodeId: "episode", fromRole: "story", toRole: "lineart", status: "ready", scenePurpose: "", emotionalBeat: "",
        mustShow: [], continuityNotes: [], lockedFields: [], acceptanceCriteria: ["Direction corrected", "Sleeve preserved"], createdBy: "", assignedTo: "", updatedAt: at }] });
    const input = async () => { const context = await completion.read(f.actor, f.input.workId, taskId);
      return { requestId: randomUUID(), baseRevision: context.baseRevision, proofDigest: context.proofDigest, confirmedCriteria: context.criteria }; };
    return { ...f, completion, production, taskId, completionInput: input };
  }

  async function handoffFixture() {
    const f = await completionFixture(), recipient = randomUUID(); users.push(recipient);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [recipient, "Handoff recipient"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'viewer','active',$3,now())`, [f.input.workId, recipient, randomUUID()]);
    const current = await f.production.getWorkspace(f.actor, f.input.workId);
    await f.production.saveWorkspace(f.actor, f.input.workId, current.revision, { ...current.document,
      roleAssignments: [{ id: "handoff-role", memberId: recipient, displayName: "Line artist", roles: ["lineart"], hierarchyNodeId: "episode" }] });
    await f.completion.complete(f.actor, f.input.workId, f.taskId, await f.completionInput());
    const Repository = (await import("../creator/studio-handoff-envelope.repository")).StudioHandoffEnvelopeRepository;
    const handoff = new Repository(), prepared = await handoff.prepare(f.actor, f.input.workId, f.taskId);
    expect(prepared.recipients).toHaveLength(1);
    const choice = prepared.recipients[0]!;
    const envelopeInput = { envelopeId: randomUUID(), taskId: f.taskId, baseRevision: prepared.baseRevision,
      completionFingerprint: prepared.completionFingerprint, recipient: { userId: choice.userId, roleAssignmentId: choice.roleAssignmentId },
      recipientBindingDigest: choice.bindingDigest, usageConditions: "Use only for this saved cut", remainingNotes: "Preserve the sleeve" };
    return { ...f, recipient, handoff, Repository, envelopeInput };
  }

  it("persists a handoff across repository instances with distinct reading and recipient acceptance", async () => {
    const f = await handoffFixture(), sent = await f.handoff.create(f.actor, f.input.workId, f.envelopeInput);
    const later = new f.Repository();
    expect((await later.list(f.recipient, f.input.workId, null)).items).toEqual([expect.objectContaining({ id: sent.envelope.id, direction: "received", status: "delivered" })]);
    const action = () => ({ requestId: randomUUID(), envelopeDigest: sent.envelopeDigest });
    await expect(later.act(f.recipient, f.input.workId, sent.envelope.id, "accept", { ...action(), confirmed: true })).rejects.toMatchObject({ code: "not-opened" });
    const opens = await Promise.all([later.act(f.recipient, f.input.workId, sent.envelope.id, "open", action()), f.handoff.act(f.recipient, f.input.workId, sent.envelope.id, "open", action())]);
    expect(opens[0]!.opened).toEqual(opens[1]!.opened);
    const accepts = await Promise.all([later.act(f.recipient, f.input.workId, sent.envelope.id, "accept", { ...action(), confirmed: true }), f.handoff.act(f.recipient, f.input.workId, sent.envelope.id, "accept", { ...action(), confirmed: true })]);
    expect(accepts[0]!.accepted).toEqual(accepts[1]!.accepted); expect(accepts[0]!.status).toBe("accepted");
    expect((await later.read(f.actor, f.input.workId, sent.envelope.id)).envelope).toEqual(sent.envelope);
    const records = await pool.query(`SELECT response->>'phase' AS phase, count(*)::int AS count FROM studio_mutation_receipt WHERE response->>'contract'='studio-handoff-envelope-action-v1' AND response->>'envelopeId'=$1 GROUP BY response->>'phase'`, [sent.envelope.id]);
    expect(records.rows).toEqual(expect.arrayContaining([{ phase: "open", count: 1 }, { phase: "accept", count: 1 }]));
    expect((await graph.getReview(f.actor, f.original.subject.reviewId)).status).toBe("open");
  });

  it("preserves identical delivery retries and permanently invalidates changed briefs without rewriting history", async () => {
    const f = await handoffFixture(), sent = await f.handoff.create(f.actor, f.input.workId, f.envelopeInput);
    expect((await f.handoff.create(f.actor, f.input.workId, f.envelopeInput)).envelope).toEqual(sent.envelope);
    await expect(f.handoff.create(f.actor, f.input.workId, { ...f.envelopeInput, usageConditions: "different" })).rejects.toMatchObject({ code: "idempotency" });
    let current = await f.production.getWorkspace(f.actor, f.input.workId);
    current = await f.production.saveWorkspace(f.actor, f.input.workId, current.revision, { ...current.document,
      roleAssignments: current.document.roleAssignments.map((role) => ({ ...role, displayName: "Label only" })) });
    expect((await f.handoff.read(f.recipient, f.input.workId, sent.envelope.id)).status).toBe("delivered");
    const original = current.document.handoffs[0]!.scenePurpose;
    for (const scenePurpose of ["Changed purpose", original]) current = await f.production.saveWorkspace(f.actor, f.input.workId, current.revision, { ...current.document,
      handoffs: current.document.handoffs.map((brief) => ({ ...brief, scenePurpose })) });
    const changed = await f.handoff.read(f.recipient, f.input.workId, sent.envelope.id);
    expect(changed.status).toBe("changed"); expect(changed.canAccept).toBe(false); expect(changed.envelope).toEqual(sent.envelope);
  });

  it("denies revoked recipients and keeps a regranted invitation from reviving old acceptance", async () => {
    const f = await handoffFixture(), sent = await f.handoff.create(f.actor, f.input.workId, f.envelopeInput);
    await pool.query(`UPDATE creator_work_collaborator SET status='declined' WHERE "workId"=$1 AND "userId"=$2`, [f.input.workId, f.recipient]);
    await expect(f.handoff.read(f.recipient, f.input.workId, sent.envelope.id)).rejects.toMatchObject({ code: "forbidden" });
    await pool.query(`UPDATE creator_work_collaborator SET status='active',"invitationId"=$3 WHERE "workId"=$1 AND "userId"=$2`, [f.input.workId, f.recipient, randomUUID()]);
    expect((await f.handoff.read(f.recipient, f.input.workId, sent.envelope.id)).status).toBe("changed");
    const cancelled = await f.handoff.act(f.actor, f.input.workId, sent.envelope.id, "cancel", { requestId: randomUUID(), envelopeDigest: sent.envelopeDigest });
    expect(cancelled.status).toBe("cancelled"); expect(cancelled.envelope).toEqual(sent.envelope);
  });

  it("records real captured review task completion atomically and replays without another workspace write", async () => {
    const f = await completionFixture(), input = await f.completionInput();
    const before = await f.production.getWorkspace(f.actor, f.input.workId);
    const result = await f.completion.complete(f.actor, f.input.workId, f.taskId, input);
    expect(result.evidence?.current).toBe(true); expect(result.evidence?.receipt.completedBy).toBe(f.actor);
    expect(result.evidence?.receipt.completedAt).toMatch(/\.\d{6}Z$/u);
    const after = await f.production.getWorkspace(f.actor, f.input.workId);
    expect(after.revision).toBe(before.revision + 1); expect(after.document.tasks[0]).toMatchObject({ status: "done", progress: 100, stage: "lineart" });
    expect(after.document.tasks[1]).toEqual(before.document.tasks[1]);
    expect((await f.completion.complete(f.actor, f.input.workId, f.taskId, input)).evidence).toEqual(result.evidence);
    expect((await f.production.getWorkspace(f.actor, f.input.workId)).revision).toBe(after.revision);
    expect((await graph.getReview(f.actor, f.original.subject.reviewId)).status).toBe("open");
    const receipt = (await pool.query(`SELECT response FROM studio_mutation_receipt WHERE response->>'requestId'=$1`, [input.requestId])).rows;
    expect(receipt).toHaveLength(1);
  });

  it("preserves evidence on unrelated saves and permanently invalidates criteria A -> B -> A", async () => {
    const f = await completionFixture(), input = await f.completionInput(); await f.completion.complete(f.actor, f.input.workId, f.taskId, input);
    let current = await f.production.getWorkspace(f.actor, f.input.workId);
    current = await f.production.saveWorkspace(f.actor, f.input.workId, current.revision, { ...current.document, title: "Renamed workspace",
      tasks: current.document.tasks.map((task) => task.id === "other-task" ? { ...task, title: "Unrelated task renamed" } : task) });
    expect((await f.completion.read(f.actor, f.input.workId, f.taskId)).evidence?.current).toBe(true);
    const criteria = [...current.document.handoffs[0]!.acceptanceCriteria];
    current = await f.production.saveWorkspace(f.actor, f.input.workId, current.revision, { ...current.document,
      handoffs: current.document.handoffs.map((handoff) => ({ ...handoff, acceptanceCriteria: ["Changed criterion"] })) });
    current = await f.production.saveWorkspace(f.actor, f.input.workId, current.revision, { ...current.document,
      handoffs: current.document.handoffs.map((handoff) => ({ ...handoff, acceptanceCriteria: criteria })) });
    expect((await f.completion.read(f.actor, f.input.workId, f.taskId)).evidence?.current).toBe(false);
    expect((await f.completion.complete(f.actor, f.input.workId, f.taskId, input)).evidence?.current).toBe(false);
    expect((await f.production.getWorkspace(f.actor, f.input.workId)).revision).toBe(current.revision);
    const invalidated = (await pool.query(`SELECT count(*)::int AS count FROM studio_mutation_receipt WHERE response->>'contract'='studio-review-task-completion-invalidated-v1' AND response->>'workId'=$1`, [f.input.workId])).rows[0];
    expect(invalidated.count).toBe(2);
    expect((await f.completion.complete(f.actor, f.input.workId, f.taskId, await f.completionInput())).evidence?.current).toBe(true);
  });

  it("compares exact PostgreSQL microseconds and rejects reopened or unattested sources", async () => {
    const f = await completionFixture();
    const base = (await pool.query(`SELECT to_char(date_trunc('millisecond',clock_timestamp()) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at`)).rows[0].at;
    await pool.query(`UPDATE studio_review_comment SET "updatedAt"=$2::timestamptz+interval '1 microsecond' WHERE id=$1`, [f.comment.id, base]);
    await f.completion.complete(f.actor, f.input.workId, f.taskId, await f.completionInput());
    await pool.query(`UPDATE studio_review_comment SET "updatedAt"=$2::timestamptz+interval '2 microseconds' WHERE id=$1`, [f.comment.id, base]);
    expect((await f.completion.read(f.actor, f.input.workId, f.taskId)).evidence?.current).toBe(false);
    await graph.reopenReviewComment(f.actor, f.comment.id);
    await expect(f.completion.read(f.actor, f.input.workId, f.taskId)).rejects.toMatchObject({ code: "unresolved" });
  });

  it("denies a revoked editor on replay and rejects generic workspace evidence injection", async () => {
    const f = await completionFixture(), editor = randomUUID(); users.push(editor);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [editor, "Completion editor"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'editor','active',$3,now())`, [f.input.workId, editor, randomUUID()]);
    const input = await f.completionInput(); const done = await f.completion.complete(editor, f.input.workId, f.taskId, input);
    await pool.query(`UPDATE creator_work_collaborator SET status='declined' WHERE "workId"=$1 AND "userId"=$2`, [f.input.workId, editor]);
    await expect(f.completion.complete(editor, f.input.workId, f.taskId, input)).rejects.toMatchObject({ code: "forbidden" });
    const workspace = await f.production.getWorkspace(f.actor, f.input.workId);
    const { StudioProductionWorkspaceDocumentSchema } = await import("../creator/studio-production.dto");
    expect(StudioProductionWorkspaceDocumentSchema.safeParse({ ...workspace.document, tasks: [{ ...workspace.document.tasks[0], reviewCompletion: done.evidence?.receipt }] }).success).toBe(false);
  });

  it("resolves against the actual newer capture submission, survives lost completion/replay and later graph heads", async () => {
    const f = await resolutionFixture();
    expect((await service.status(f.actor, f.nextIntent))).toMatchObject({ status: "completed", subject: f.replacement.subject });
    expect((await service.cancel(f.actor, f.nextIntent))).toMatchObject({ status: "completed", subject: f.replacement.subject });
    const result = await graph.resolveReviewComment(f.actor, f.comment.id, f.resolve);
    expect(result).toMatchObject({ status: "resolved", resolutionRevisionId: f.replacement.submissionId });
    expect(Object.keys(result).sort()).toEqual(["id", "resolutionRevisionId", "resolvedBy", "status", "updatedAt"]);
    const next = await service.prepare(f.actor, { ...f.input, intentId: randomUUID(), sourceServerRevision: 5,
      sourceContentDigest: f.nextIntent.sourceContentDigest });
    await completeCapture(f.actor, next);
    expect(await graph.resolveReviewComment(f.actor, f.comment.id, f.resolve)).toEqual(result);
    await graph.reopenReviewComment(f.actor, f.comment.id);
    expect(await graph.resolveReviewComment(f.actor, f.comment.id, f.resolve)).toMatchObject({ status: "resolved" });
  });

  it("rejects same-artifact unrelated submissions, same snapshots and forged pins without changing the note", async () => {
    const f = await resolutionFixture();
    const references = [f.original.subject,
      ...(["workId", "projectId", "artifactId", "reviewId", "revisionId", "rootGraphHash"] as const)
        .map((field) => ({ ...f.replacement.subject, [field]: field === "rootGraphHash" ? "f".repeat(64) : randomUUID() }))];
    for (const resolutionSourceRef of references) await expect(graph.resolveReviewComment(f.actor, f.comment.id,
      { ...f.resolve, resolutionSourceRef })).rejects.toMatchObject({ causeCode: "review_resolution_source_mismatch" });
    await expect(graph.resolveReviewComment(f.actor, f.comment.id, { ...f.resolve, resolutionRevisionId: f.original.submissionId }))
      .rejects.toMatchObject({ causeCode: "review_resolution_source_mismatch" });
    expect((await graph.getReview(f.actor, f.original.subject.reviewId)).comments[0]).toMatchObject({ status: "open", resolutionRevisionId: null });
  });

  it("rejects pre-review ancestor revisions even when resolutionSourceRef is omitted while subsequent submissions still resolve", async () => {
    const f = await resolutionFixture();
    const originalParents = (await graph.listRevisions(f.actor, f.intent.artifactId))
      .find((entry) => entry.id === f.original.submissionId)?.parentIds ?? [];
    for (const candidate of [f.original.subject.revisionId, f.original.submissionId, ...originalParents]) {
      await expect(graph.resolveReviewComment(f.actor, f.comment.id, { status: "resolved", resolutionRevisionId: candidate }))
        .rejects.toMatchObject({ causeCode: "review_resolution_source_mismatch" });
    }
    expect((await graph.getReview(f.actor, f.original.subject.reviewId)).comments[0])
      .toMatchObject({ status: "open", resolutionRevisionId: null });
    expect(await graph.resolveReviewComment(f.actor, f.comment.id, { status: "resolved", resolutionRevisionId: f.replacement.submissionId }))
      .toMatchObject({ status: "resolved", resolutionRevisionId: f.replacement.submissionId });
  });

  it("requires a later saved source, not just a new capture or a later client date", async () => {
    const f = await resolutionFixture(false);
    await expect(graph.resolveReviewComment(f.actor, f.comment.id, f.resolve)).rejects.toMatchObject({ causeCode: "review_resolution_source_mismatch" });
    // Legacy manual resolution remains a distinct compatible operation.
    expect(await graph.resolveReviewComment(f.actor, f.comment.id, { status: "resolved", resolutionRevisionId: f.replacement.submissionId }))
      .toMatchObject({ status: "resolved" });
    await expect(graph.resolveReviewComment(f.actor, f.comment.id, f.resolve)).rejects.toMatchObject({ causeCode: "review_resolution_source_mismatch" });
  });

  it.each(["original", "replacement"] as const)("does not infer producer authority from graph operations without the %s completed receipt", async (side) => {
    const f = await resolutionFixture();
    // Only this fixture's receipt is removed; immutable graph rows and all database guards stay enabled.
    await pool.query('DELETE FROM studio_mutation_receipt WHERE "resultRevisionId"=$1 AND response->>\'status\'=\'completed\'', [f[side].subject.revisionId]);
    await expect(graph.resolveReviewComment(f.actor, f.comment.id, f.resolve)).rejects.toMatchObject({ causeCode: "review_resolution_source_mismatch" });
    expect((await graph.getReview(f.actor, f.original.subject.reviewId)).comments[0]).toMatchObject({ status: "open", resolutionRevisionId: null });
    expect(await graph.resolveReviewComment(f.actor, f.comment.id, { status: "resolved", resolutionRevisionId: f.replacement.submissionId }))
      .toMatchObject({ status: "resolved" });
  });

  it.each(["approved", "rejected", "cancelled"] as const)("keeps %s review decisions and exact verified retry semantics", async (status) => {
    const f = await resolutionFixture();
    const untouched = await graph.createReviewComment(f.actor, f.original.subject.reviewId, { id: randomUUID(), body: "Another note",
      severity: "note", assigneeIds: [], anchor: { kind: "artifact", artifactId: f.intent.artifactId,
        revisionId: f.original.subject.revisionId, scope: { projectId: f.intent.projectId } } });
    const result = await graph.resolveReviewComment(f.actor, f.comment.id, f.resolve);
    await graph.decideReview(f.actor, f.original.subject.reviewId, { status });
    expect(await graph.resolveReviewComment(f.actor, f.comment.id, f.resolve)).toEqual(result);
    await expect(graph.resolveReviewComment(f.actor, f.comment.id, { ...f.resolve,
      resolutionSourceRef: { ...f.resolve.resolutionSourceRef, rootGraphHash: "e".repeat(64) } }))
      .rejects.toMatchObject({ causeCode: "review_resolution_source_mismatch" });
    await expect(graph.resolveReviewComment(f.actor, untouched.id, f.resolve)).rejects.toMatchObject({ causeCode: "review_already_decided" });
  });

  it("allows another current editor to resolve captured work but denies a revoked editor even on exact replay", async () => {
    const f = await resolutionFixture(), editor = randomUUID(); users.push(editor);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [editor, "Review resolver"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'editor','active',$3,now())`,
      [f.input.workId, editor, randomUUID()]);
    expect(await graph.resolveReviewComment(editor, f.comment.id, f.resolve)).toMatchObject({ resolvedBy: editor });
    await pool.query(`UPDATE creator_work_collaborator SET role='viewer' WHERE "workId"=$1 AND "userId"=$2`, [f.input.workId, editor]);
    await expect(graph.resolveReviewComment(editor, f.comment.id, f.resolve)).rejects.toMatchObject({ name: "StudioProjectForbiddenError" });
  });

  it("keeps two identical transparent pages distinct through actual admission, snapshot commit and authenticated historical reading", async () => {
    const { actor, intent, doc } = await capture();
    const pages = await Promise.all([service.upload(actor, intent, 0, file()), service.upload(actor, intent, 1, file())]);
    expect(pages[0]!.sha256).not.toBe(pages[1]!.sha256);
    const refs = pages.map(({ ordinal, sha256 }) => ({ ordinal, sha256 }));
    const completed = await service.complete(actor, { intent, pages: refs });
    expect(completed.status).toBe("completed"); if (completed.status !== "completed") throw new Error("capture did not complete");
    const read = await reader.read(actor, completed.subject, null);
    expect(read).toMatchObject({ ok: true, previews: refs, nextCursor: null });
    if (!read.ok) throw new Error("missing preview");
    expect(read.previews.map((preview) => preview.mapping)).toMatchObject([
      { status: "mapped", sourceServerRevision: 4, sourceContentDigest: intent.sourceContentDigest,
        page: { ordinal: 0, id: "page-0", width: 2, height: 1, renderWidth: 2, renderHeight: 1, frames: [{ id: "cut-0" }] } },
      { status: "mapped", page: { ordinal: 1, id: "page-1", frames: [{ id: "cut-1" }] } },
    ]);
    const spatial = createStudioReviewSpatialAnchor(read.previews[0]!.mapping, { kind: "panel", frameId: "cut-0" });
    if (!spatial) throw new Error("missing spatial source");
    const note = { id: randomUUID(), body: "Pinned first cut", severity: "note" as const, assigneeIds: [],
      anchor: { ...spatial, artifactId: completed.subject.artifactId, revisionId: completed.subject.revisionId, scope: { projectId: completed.subject.projectId } } };
    expect(await graph.createReviewComment(actor, completed.subject.reviewId, note)).toMatchObject({ anchor: note.anchor });
    await expect(graph.createReviewComment(actor, completed.subject.reviewId, { ...note, id: randomUUID(),
      anchor: { ...note.anchor, source: { ...note.anchor.source, frameId: "cut-1" } },
    })).rejects.toMatchObject({ causeCode: "review_source_anchor_mismatch" });
    await expect(graph.createReviewComment(actor, completed.subject.reviewId, { ...note, id: randomUUID(),
      anchor: { ...note.anchor, scope: { ...note.anchor.scope, episodeId: "guessed-episode", panelId: "page-0" } },
    })).rejects.toMatchObject({ causeCode: "review_anchor_scope_mismatch" });
    await pool.query('UPDATE creator_work SET revision=5,doc=$2::jsonb WHERE id=$1', [intent.workId, JSON.stringify({ width: 900, pagesList: [] })]);
    expect(await reader.read(actor, completed.subject, null)).toMatchObject({ ok: true,
      previews: [{ mapping: { sourceServerRevision: 4, page: { id: "page-0", width: 2 } } }, { mapping: { page: { id: "page-1" } } }] });
    for (const page of refs) expect([...decodePng(stored.get(`derived:sha256:${page.sha256}`)!).getRawImage().data]).toEqual([...pixels]);
    const operation = await pool.query<{ operation: { payload: { sourceSnapshot: unknown } } }>('SELECT operation FROM studio_operation WHERE "resultRevisionId"=$1', [completed.subject.revisionId]);
    expect(operation.rows[0]!.operation.payload.sourceSnapshot).toEqual(doc);
    expect(await service.complete(actor, { intent, pages: refs })).toEqual(completed);
    expect(await service.cancel(actor, intent)).toEqual(completed);
    await pool.query('UPDATE studio_review SET status=\'approved\',"decidedAt"=now(),"decidedBy"=$2 WHERE id=$1', [completed.subject.reviewId, actor]);
    expect(await reader.read(actor, completed.subject, null)).toMatchObject({ ok: true, previews: refs });
    const assetId = studioReviewPreviewPageAsset(studioReviewPreviewIntentKey(actor, intent), 0);
    await expect(assetService.deleteGeneratedObject(actor, intent.workId, assetId, "derived", assetId, `sha256:${refs[0]!.sha256}`)).rejects.toMatchObject({ status: 409 });
    expect(stored.has(`derived:sha256:${refs[0]!.sha256}`)).toBe(true);
  });

  it("retains a lost prepare receipt after document edits but refuses to capture the changed source", async () => {
    const { actor, input, intent } = await capture();
    await pool.query('UPDATE creator_work SET revision=5,doc=$2::jsonb WHERE id=$1', [intent.workId, JSON.stringify({ pagesList: [] })]);
    expect(await service.prepare(actor, input)).toEqual(intent);
    await expect(service.upload(actor, intent, 0, file())).rejects.toMatchObject({ status: 409 });
    expect(stored.size).toBe(0);
    await expect(service.prepare(actor, { ...input, title: "changed under same key" })).rejects.toMatchObject({ status: 409 });
    expect(await service.cancel(actor, input)).toEqual({ status: "cancelled", cleanupPending: false });
  });

  it("journals cancellation, reclaims exact owned uploads and cannot revive from late upload/complete", async () => {
    const { actor, intent } = await capture(1);
    const page = await service.upload(actor, intent, 0, file());
    expect(await service.cancel(actor, intent)).toEqual({ status: "cancelled", cleanupPending: false });
    expect(stored.has(`derived:sha256:${page.sha256}`)).toBe(false);
    await expect(service.upload(actor, intent, 0, file())).rejects.toMatchObject({ status: 409 });
    expect(await service.complete(actor, { intent, pages: [{ ordinal: 0, sha256: page.sha256 }] })).toEqual({ status: "cancelled" });
    const reviews = await pool.query('SELECT id FROM studio_review WHERE "artifactId"=$1', [intent.artifactId]);
    expect(reviews.rows).toEqual([]);
  });

  it("serializes a real generated-object deletion against snapshot publication on the existing row lock", async () => {
    const { actor, intent } = await capture(1);
    const page = await service.upload(actor, intent, 0, file());
    const assetId = studioReviewPreviewPageAsset(studioReviewPreviewIntentKey(actor, intent), 0);
    const blocker = await pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT digest FROM creator_asset_storage_object WHERE purpose='derived' AND digest=$1 FOR UPDATE", [`sha256:${page.sha256}`]);
      const deleting = assets.beginGeneratedStorageReferenceDelete(actor, { workId: intent.workId, sourceAssetId: assetId, purpose: "derived", referenceId: assetId, expectedDigest: `sha256:${page.sha256}` });
      await expect.poll(async () => Number((await pool.query<{ count: string }>(`SELECT count(*)::text FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%creator_asset_storage_object%'`)).rows[0]?.count ?? 0), { timeout: 5000 }).toBeGreaterThan(0);
      const publishing = service.complete(actor, { intent, pages: [{ ordinal: 0, sha256: page.sha256 }] });
      const rejected = expect(publishing).rejects.toThrow();
      await blocker.query("COMMIT");
      const plan = await deleting;
      await rejected;
      expect(plan.remoteDeleteRequired).toBe(true);
      const reviews = await pool.query('SELECT id FROM studio_review WHERE "artifactId"=$1', [intent.artifactId]);
      expect(reviews.rows).toHaveLength(0);
    } finally { await blocker.query("ROLLBACK"); blocker.release(); }
  });

  it("keeps configured-off admission closed even for an otherwise authorized saved source", async () => {
    const { actor, intent } = await capture(1);
    delete process.env.STUDIO_WORK_ASSET_ADMISSION;
    await expect(service.upload(actor, intent, 0, file())).rejects.toMatchObject({ status: 403 });
    expect(stored.size).toBe(0);
    const blobs = await pool.query('SELECT "blobHash" FROM studio_revision_blob WHERE "revisionId"=$1', [intent.expectedHeadRevisionId]);
    expect(blobs.rows).toHaveLength(0);
  });

  it("assigns the owner without promoting an editing submitter and rejects a revoked reader", async () => {
    const { actor: owner, input } = await capture(1);
    const editor = randomUUID(); users.push(editor);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [editor, "Editing submitter"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'editor','active',$3,now())`, [input.workId, editor, randomUUID()]);
    const intent = await service.prepare(editor, { ...input, intentId: randomUUID() });
    const page = await service.upload(editor, intent, 0, file());
    const result = await service.complete(editor, { intent, pages: [{ ordinal: 0, sha256: page.sha256 }] });
    if (result.status !== "completed") throw new Error("capture did not complete");
    expect((await pool.query('SELECT "reviewerUserId" FROM studio_review_reviewer WHERE "reviewId"=$1', [result.subject.reviewId])).rows).toEqual([{ reviewerUserId: owner }]);
    await expect(graph.decideReview(editor, result.subject.reviewId, { status: "approved" })).rejects.toThrow();
    expect(await reader.read(editor, result.subject, null)).toMatchObject({ ok: true });
    await pool.query(`UPDATE creator_work_collaborator SET status='declined' WHERE "workId"=$1 AND "userId"=$2`, [intent.workId, editor]);
    await expect(reader.read(editor, result.subject, null)).rejects.toMatchObject({ status: 403 });
    await expect(service.status(editor, intent)).rejects.toMatchObject({ status: 403 });
  });

  it("preserves work-delete authorization and generated cleanup, rolls back graph cleanup, then deletes the owned whole work", async () => {
    const { actor, intent } = await capture(1);
    const page = await service.upload(actor, intent, 0, file());
    const result = await service.complete(actor, { intent, pages: [{ ordinal: 0, sha256: page.sha256 }] });
    if (result.status !== "completed") throw new Error("capture did not complete");
    const stranger = randomUUID(); users.push(stranger);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [stranger, "Unauthorized deleter"]);
    await expect(deleteWork(stranger, intent.workId, false)).rejects.toThrow("작성자만");
    await expect(assetService.deleteGeneratedObjectsForWork(stranger, intent.workId, false)).rejects.toMatchObject({ status: 403 });
    await expect(deleteWork(actor, intent.workId, false)).rejects.toThrow("생성 소재 정리");
    expect(await reader.read(actor, result.subject, null)).toMatchObject({ ok: true });
    expect(await assetService.deleteGeneratedObjectsForWork(actor, intent.workId, false)).toBe(1);
    const trigger = `test_review_delete_${randomUUID().replaceAll("-", "")}`;
    try {
      await pool.query(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id='${intent.workId}' THEN RAISE EXCEPTION 'test work delete failure'; END IF; RETURN OLD; END $$`);
      await pool.query(`CREATE TRIGGER ${trigger} BEFORE DELETE ON creator_work FOR EACH ROW EXECUTE FUNCTION ${trigger}()`);
      await expect(deleteWork(actor, intent.workId, false)).rejects.toThrow();
      expect((await pool.query('SELECT id FROM studio_review WHERE id=$1', [result.subject.reviewId])).rows).toHaveLength(1);
      expect((await pool.query('SELECT "revisionId" FROM studio_revision_parent WHERE "revisionId"=$1', [result.subject.revisionId])).rows).toHaveLength(1);
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS ${trigger} ON creator_work`);
      await pool.query(`DROP FUNCTION IF EXISTS ${trigger}()`);
    }
    expect(await deleteWork(actor, intent.workId, false)).toEqual({ deleted: true });
    expect((await pool.query('SELECT id FROM studio_project_graph WHERE id=$1', [intent.projectId])).rows).toHaveLength(0);
    expect((await pool.query('SELECT id FROM studio_revision WHERE id=$1', [result.subject.revisionId])).rows).toHaveLength(0);
    expect(stored.has(`derived:sha256:${page.sha256}`)).toBe(false);
  });

  it("reads permission after a concurrent revocation wins the work lock instead of publishing from a stale join snapshot", async () => {
    const { input } = await capture(1);
    const editor = randomUUID(); users.push(editor);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [editor, "Revoked pending submitter"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'editor','active',$3,now())`, [input.workId, editor, randomUUID()]);
    const intent = await service.prepare(editor, { ...input, intentId: randomUUID() });
    const page = await service.upload(editor, intent, 0, file());
    const blocker = await pool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM creator_work WHERE id=$1 FOR UPDATE', [intent.workId]);
      const completing = service.complete(editor, { intent, pages: [{ ordinal: 0, sha256: page.sha256 }] });
      const rejected = expect(completing).rejects.toMatchObject({ status: 403 });
      await expect.poll(async () => Number((await pool.query<{ count: string }>(`SELECT count(*)::text FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%creator_work%'`)).rows[0]?.count ?? 0), { timeout: 5000 }).toBeGreaterThan(0);
      await blocker.query(`UPDATE creator_work_collaborator SET status='declined' WHERE "workId"=$1 AND "userId"=$2`, [intent.workId, editor]);
      await blocker.query('COMMIT');
      await rejected;
      expect((await pool.query('SELECT id FROM studio_review WHERE "artifactId"=$1', [intent.artifactId])).rows).toHaveLength(0);
    } finally { await blocker.query('ROLLBACK'); blocker.release(); }
  });

  it("persists reading agenda against captured source, not a later work document, with per-item CAS", async () => {
    const f = await capture(2), captured = await completeCapture(f.actor, f.intent);
    const SessionRepository = (await import("./studio-work-session.repository")).StudioWorkSessionRepository;
    const sessions = new SessionRepository(), sessionId = randomUUID();
    const created = await sessions.create(f.actor, f.input.workId, { id: sessionId, operationId: randomUUID(),
      title: "Pinned reading", purpose: "Discuss the actual captured cuts", kind: "reading", input: captured.subject, invitedUserIds: [] });
    const resources = await sessions.resources(f.actor, f.input.workId, sessionId, 0);
    expect(resources.sourceStatus).toBe("mapped"); expect(resources.pages).toHaveLength(2);
    expect(resources.pages[0]!.source.pageId).toBe("page-0"); expect(resources.pages[0]!.frameIds).toEqual(["cut-0"]);
    expect(resources.pages[1]!.previewCursor).toMatch(/^0\.[a-f0-9]{64}$/u);
    // The actual saved document diverges; the session still reads the immutable captured input.
    await pool.query('UPDATE creator_work SET doc=$2::jsonb,revision=5 WHERE id=$1', [f.input.workId, JSON.stringify({ ...f.doc, pagesList: [] })]);
    expect((await sessions.resources(f.actor, f.input.workId, sessionId, 0)).pages).toEqual(resources.pages);
    const item = { id: randomUUID(), source: { ...resources.pages[0]!.source, frameId: "cut-0" },
      title: "First cut", purpose: "Gaze continuity", dialogue: "Proposed dialogue", assignedUserId: f.actor };
    const add = { action: "agenda-add" as const, operationId: randomUUID(), expectedVersion: created.view.session.version, item };
    const added = await sessions.command(f.actor, f.input.workId, sessionId, add);
    expect(await sessions.command(f.actor, f.input.workId, sessionId, add)).toEqual(added);
    const current = () => sessions.current(f.actor, f.input.workId, sessionId);
    const edit = { action: "agenda-edit" as const, itemId: item.id, expectedItemRevision: 1, title: "Changed proposal", purpose: "Purpose", dialogue: "Revised", assignedUserId: f.actor };
    await sessions.command(f.actor, f.input.workId, sessionId, { ...edit, operationId: randomUUID(), expectedVersion: 2 });
    await expect(sessions.command(f.actor, f.input.workId, sessionId, { ...edit, operationId: randomUUID(), expectedVersion: 3 }))
      .rejects.toMatchObject({ code: "conflict" });
    expect((await current()).session.workflow!.agenda[0]!.revision).toBe(2);
    await sessions.command(f.actor, f.input.workId, sessionId, { action: "ready", operationId: randomUUID(), expectedVersion: 3 });
    await sessions.command(f.actor, f.input.workId, sessionId, { action: "start", operationId: randomUUID(), expectedVersion: 4 });
    const focused = await sessions.command(f.actor, f.input.workId, sessionId, { action: "agenda-focus", itemId: item.id, operationId: randomUUID(), expectedVersion: 5 });
    expect(focused.view.session.readerUserId).toBe(f.actor);
    await sessions.command(f.actor, f.input.workId, sessionId, { action: "agenda-conclude", itemId: item.id, expectedItemRevision: 2,
      body: "Revise the dialogue separately", operationId: randomUUID(), expectedVersion: 6 });
    const later = await new SessionRepository().current(f.actor, f.input.workId, sessionId);
    expect(later.session.workflow!.agenda[0]!.outcome!.body).toBe("Revise the dialogue separately");
    expect((await graph.getReview(f.actor, captured.subject.reviewId)).status).toBe("open");
    const work = await pool.query('SELECT doc,revision FROM creator_work WHERE id=$1', [f.input.workId]);
    expect(work.rows[0].revision).toBe(5); expect(work.rows[0].doc.pagesList).toEqual([]);
    const forged = { ...item, id: randomUUID(), source: { ...item.source, pageId: "invented-page" } };
    await expect(sessions.command(f.actor, f.input.workId, sessionId, { action: "agenda-add", item: forged, operationId: randomUUID(), expectedVersion: 7 }))
      .rejects.toMatchObject({ code: "invalid-target" });
    expect((await current()).session.version).toBe(7);
  });

  it("keeps material ballots actor-owned, freezes decision evidence, and rejects deleted or substituted bytes", async () => {
    const f = await capture(1), captured = await completeCapture(f.actor, f.intent);
    const SessionRepository = (await import("./studio-work-session.repository")).StudioWorkSessionRepository;
    const sessions = new SessionRepository(), sessionId = randomUUID(), member = randomUUID(), outsider = randomUUID();
    for (const id of [member, outsider]) {
      users.push(id); await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [id, "Material participant"]);
      await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt")
        VALUES ($1,$2,'commenter','active',$3,now())`, [f.input.workId, id, randomUUID()]);
    }
    await sessions.create(f.actor, f.input.workId, { id: sessionId, operationId: randomUUID(), title: "Material selection", purpose: "Choose bytes, not a mutable URL",
      kind: "material-choice", input: captured.subject, invitedUserIds: [member] });
    await expect(sessions.resources(outsider, f.input.workId, sessionId, 0)).rejects.toMatchObject({ code: "forbidden" });
    const resources = await sessions.resources(member, f.input.workId, sessionId, 0);
    const registered = resources.assets.find((item) => item.elementType === "image")!;
    expect(registered).toBeTruthy();
    const proposal = { id: randomUUID(), title: "Pinned image", rationale: "Compare this exact version", usageConditions: "Permission still needs review",
      asset: { assetId: registered.assetId, sha256: registered.sha256, elementType: registered.elementType } };
    await sessions.command(member, f.input.workId, sessionId, { action: "join", operationId: randomUUID(), expectedVersion: 1 });
    await expect(sessions.command(member, f.input.workId, sessionId, { action: "material-propose", candidate: { ...proposal, asset: { ...proposal.asset, sha256: "f".repeat(64) } },
      operationId: randomUUID(), expectedVersion: 2 })).rejects.toMatchObject({ code: "invalid-target" });
    await sessions.command(member, f.input.workId, sessionId, { action: "material-propose", candidate: proposal, operationId: randomUUID(), expectedVersion: 2 });
    await sessions.command(f.actor, f.input.workId, sessionId, { action: "ready", operationId: randomUUID(), expectedVersion: 3 });
    await sessions.command(f.actor, f.input.workId, sessionId, { action: "start", operationId: randomUUID(), expectedVersion: 4 });
    const ballot = { action: "material-vote" as const, candidateId: proposal.id, rationale: "Fits the cut", expectedVersion: 5, operationId: randomUUID() };
    const voted = await sessions.command(member, f.input.workId, sessionId, ballot);
    expect(await sessions.command(member, f.input.workId, sessionId, ballot)).toEqual(voted);
    expect(voted.view.session.workflow!.materialVotes[0]!.userId).toBe(member);
    await expect(sessions.command(member, f.input.workId, sessionId, { action: "material-decide", candidateId: proposal.id, observedVersion: 6,
      rationale: "Cannot decide", operationId: randomUUID(), expectedVersion: 6 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(sessions.command(f.actor, f.input.workId, sessionId, { action: "material-decide", candidateId: proposal.id, observedVersion: 5,
      rationale: "Stale ballots", operationId: randomUUID(), expectedVersion: 6 })).rejects.toMatchObject({ code: "conflict" });
    const decided = await sessions.command(f.actor, f.input.workId, sessionId, { action: "material-decide", candidateId: proposal.id, observedVersion: 6,
      rationale: "Record selection without insertion or rights grant", operationId: randomUUID(), expectedVersion: 6 });
    expect(decided.view.session.workflow!.materialDecisions[0]!.votes).toEqual(voted.view.session.workflow!.materialVotes);
    expect((await graph.getReview(f.actor, captured.subject.reviewId)).status).toBe("open");
    await pool.query('DELETE FROM creator_work_collaborator WHERE "workId"=$1 AND "userId"=$2', [f.input.workId, member]);
    await expect(sessions.receipt(member, f.input.workId, sessionId, ballot.operationId)).rejects.toMatchObject({ code: "forbidden" });
    await sessions.command(f.actor, f.input.workId, sessionId, { action: "material-decide", candidateId: null, observedVersion: 7,
      rationale: "Reevaluate", operationId: randomUUID(), expectedVersion: 7 });
    await pool.query('DELETE FROM creator_work_asset WHERE "workId"=$1 AND "assetId"=$2', [f.input.workId, registered.assetId]);
    await expect(sessions.command(f.actor, f.input.workId, sessionId, { action: "material-vote", candidateId: proposal.id, rationale: "Deleted file",
      operationId: randomUUID(), expectedVersion: 8 })).rejects.toMatchObject({ code: "invalid-target" });
    const later = await new SessionRepository().current(f.actor, f.input.workId, sessionId);
    expect(later.session.version).toBe(8); expect(later.session.workflow!.materialDecisions).toHaveLength(2);
    expect(later.session.workflow!.materialCandidates[0]!.asset.sha256).toBe(registered.sha256);
  });

  it("reads only attested pinned AI evidence and persists explicit citations without approving or editing", async () => {
    const operation = { id: "preserved-ai", kind: "text", status: "failed", provider: "Recorded provider", model: "Recorded model", transport: "local",
      createdAt: "2026-09-20T00:00:00.000Z", prompt: { sha256: "e".repeat(64), raw: "PRIVATE PROMPT" }, requestId: "PRIVATE REQUEST", seed: "PRIVATE SEED",
      error: { message: "PRIVATE PROVIDER ERROR" }, target: { pageId: "page-0", frameId: "cut-0" }, usage: { promptTokens: 0, totalTokens: 9 } };
    const f = await capture(2, { aiProvenance: { version: 1, operations: [operation] } }), captured = await completeCapture(f.actor, f.intent);
    const { StudioWorkSessionRepository } = await import("./studio-work-session.repository");
    const { StudioSessionEvidenceService } = await import("./studio-session-evidence.controller");
    const sessions = new StudioWorkSessionRepository(), evidence = new StudioSessionEvidenceService(sessions), id = randomUUID();
    const invited = randomUUID(), outsider = randomUUID();
    for (const user of [invited, outsider]) {
      users.push(user); await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [user, "Evidence audience"]);
      await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'commenter','active',$3,now())`, [f.input.workId, user, randomUUID()]);
    }
    await sessions.create(f.actor, f.input.workId, { id, operationId: randomUUID(), title: "Evidence review", purpose: "Inspect preserved records", kind: "review", input: captured.subject, invitedUserIds: [invited] });
    const before = await evidence.read(invited, f.input.workId, id, 0);
    expect(before.evidence!.sourceContentDigest).toBe(captured.subject.rootGraphHash);
    expect(before.evidence!.aiOperations[0]).toMatchObject({ id: operation.id, status: "failed", usage: { promptTokens: 0, totalTokens: 9 }, targetStatus: "mapped", target: { frameId: "cut-0" } });
    expect(JSON.stringify(before)).not.toContain("PRIVATE");
    // Change the current manuscript after capturing it: the evidence must remain on the original pin.
    await pool.query('UPDATE creator_work SET doc=$2::jsonb,revision=5 WHERE id=$1', [f.input.workId, JSON.stringify({ ...f.doc, aiProvenance: { version: 1, operations: [] } })]);
    expect((await evidence.read(invited, f.input.workId, id, 0)).evidence).toEqual(before.evidence);
    await expect(evidence.read(outsider, f.input.workId, id)).rejects.toMatchObject({ code: "forbidden" });
    await sessions.command(invited, f.input.workId, id, { action: "join", operationId: randomUUID(), expectedVersion: 1 });
    const note = { action: "note" as const, category: "ai-evidence" as const, body: `Preserved source ${captured.subject.rootGraphHash}; operation ${operation.id}; billing not verified.`, operationId: randomUUID(), expectedVersion: 2 };
    const saved = await sessions.command(invited, f.input.workId, id, note);
    expect(await sessions.command(invited, f.input.workId, id, note)).toEqual(saved);
    expect((await sessions.current(f.actor, f.input.workId, id)).session.notes).toHaveLength(1);
    expect((await graph.getReview(f.actor, captured.subject.reviewId)).status).toBe("open");
    expect((await pool.query('SELECT revision FROM creator_work WHERE id=$1', [f.input.workId])).rows[0].revision).toBe(5);
    await pool.query('DELETE FROM creator_work_collaborator WHERE "workId"=$1 AND "userId"=$2', [f.input.workId, invited]);
    await expect(evidence.read(invited, f.input.workId, id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(sessions.receipt(invited, f.input.workId, id, note.operationId)).rejects.toMatchObject({ code: "forbidden" });
  });
  it("returns no fabricated evidence for a session pin with no producer attestation", async () => {
    const f = await capture(1), captured = await completeCapture(f.actor, f.intent);
    const { StudioWorkSessionRepository } = await import("./studio-work-session.repository");
    const { StudioSessionEvidenceService } = await import("./studio-session-evidence.controller");
    const sessions = new StudioWorkSessionRepository(), id = randomUUID();
    const duplicateReviewId = randomUUID();
    await graph.createReview(f.actor, captured.subject.artifactId, { id: duplicateReviewId, revisionId: captured.subject.revisionId, title: "Unattested alias", reviewerIds: [f.actor] });
    await sessions.create(f.actor, f.input.workId, { id, operationId: randomUUID(), title: "Legacy source", purpose: "No producer proof", kind: "review", input: { ...captured.subject, reviewId: duplicateReviewId }, invitedUserIds: [] });
    const value = await new StudioSessionEvidenceService(sessions).read(f.actor, f.input.workId, id);
    expect(value.evidence).toBeNull(); expect(value.nextOffset).toBeNull();
  });

  async function pinnedShareFixture(purpose: PinnedShareCreate["purpose"] = "external-review") {
    const f = await capture(2), captured = await completeCapture(f.actor, f.intent);
    const { PinnedReviewShareRepository } = await import("./pinned-share/pinned-share.repository");
    const shares = new PinnedReviewShareRepository();
    if (purpose === "showcase") await graph.decideReview(f.actor, captured.subject.reviewId, { status: "approved" });
    const input: PinnedShareCreate = { id: randomUUID(), operationId: randomUUID(), subject: captured.subject, title: "Explicit shared title", instructions: "Only inspect the selected page",
      purpose, role: purpose === "showcase" ? "viewer" : "commenter", pageOrdinals: [0], expiresInHours: 24, watermark: true,
      rightsStatement: purpose === "showcase" ? "Owner-stated permission for this submitted image; no third-party certification" : "", publicationConsent: purpose === "showcase" };
    const created = await shares.create(f.actor, f.input.workId, input);
    return { ...f, captured, shares, shareInput: input, created };
  }
  it.each(["external-review", "mentoring"] as const)("keeps %s access on selected immutable pages without giving work membership", async (purpose) => {
    const f = await pinnedShareFixture(purpose), token = f.created.token!;
    const view = await f.shares.view({ token });
    expect(view.pages.map((page) => page.ordinal)).toEqual([0]); expect(view.title).toBe("Explicit shared title");
    expect(view.purpose).toBe(purpose); expect(view.feedback).toEqual([]);
    expect(JSON.stringify(view)).not.toContain(f.actor); expect(JSON.stringify(view)).not.toContain(f.input.workId);
    expect(JSON.stringify(view)).not.toContain("objectPath"); expect(JSON.stringify(view)).not.toContain("sourceSnapshot");
    await pool.query('UPDATE creator_work SET title=$2,doc=$3::jsonb,revision=5 WHERE id=$1', [f.input.workId, "PRIVATE CURRENT TITLE", JSON.stringify({ private: "CURRENT PRIVATE DOCUMENT" })]);
    const after = await f.shares.view({ token }); expect(after.pages).toEqual(view.pages); expect(after.title).toBe(view.title);
    expect(JSON.stringify(after)).not.toContain("PRIVATE");
    expect((await f.shares.image({ token }, 0)).page.sha256).toBe(view.pages[0]!.sha256);
    await expect(f.shares.image({ token }, 1)).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.shares.view({ publicId: f.created.share.id })).rejects.toMatchObject({ code: "not-found" });
    const legacy = new (await import("../creator/studio-production.repository")).DrizzleStudioProductionRepository();
    await expect(legacy.getExternalReview(token)).rejects.toMatchObject({ reason: "invalid" });
    const storedShare = (await pool.query('SELECT * FROM studio_pinned_review_share WHERE id=$1', [f.shareInput.id])).rows[0];
    expect(JSON.stringify(storedShare)).not.toContain(token); expect(storedShare.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
  });
  it("recovers creation by exact operation identity without persisting or redisclosing the token", async () => {
    const f = await pinnedShareFixture();
    const again = await f.shares.create(f.actor, f.input.workId, f.shareInput);
    expect(again).toMatchObject({ token: null, replayed: true, share: { id: f.shareInput.id } });
    await expect(f.shares.create(f.actor, f.input.workId, { ...f.shareInput, title: "Different intent" })).rejects.toMatchObject({ code: "conflict" });
    expect((await f.shares.list(f.actor, f.input.workId, null)).items).toHaveLength(1);
    const concurrent = { ...f.shareInput, id: randomUUID(), operationId: randomUUID() };
    const attempts = await Promise.all([f.shares.create(f.actor, f.input.workId, concurrent), f.shares.create(f.actor, f.input.workId, concurrent)]);
    expect(attempts.filter((result) => result.token !== null)).toHaveLength(1);
    expect((await f.shares.list(f.actor, f.input.workId, null)).items).toHaveLength(2);
  });
  it("persists isolated comments once and never changes internal approval or page scope", async () => {
    const f = await pinnedShareFixture(), access = { token: f.created.token! };
    const input = { id: randomUUID(), pageOrdinal: 0, reviewerName: "External display name", body: "Please clarify this submitted page." };
    const first = await f.shares.comment(access, input); expect(await f.shares.comment(access, input)).toEqual(first);
    expect((await f.shares.view(access)).feedback).toEqual([]); expect((await pool.query('SELECT id FROM studio_pinned_review_feedback WHERE "shareId"=$1', [f.shareInput.id])).rows).toEqual([{ id: first.id }]);
    await expect(f.shares.comment(access, { ...input, body: "A different request" })).rejects.toMatchObject({ code: "conflict" });
    await expect(f.shares.comment(access, { ...input, id: randomUUID(), pageOrdinal: 1 })).rejects.toMatchObject({ code: "forbidden" });
    expect((await graph.getReview(f.actor, f.captured.subject.reviewId)).status).toBe("open");
    expect((await graph.getReview(f.actor, f.captured.subject.reviewId)).comments).toEqual([]);
    await expect(pool.query('UPDATE studio_pinned_review_feedback SET content=$2::jsonb WHERE "shareId"=$1', [f.shareInput.id, JSON.stringify({ ...input, body: "overwrite" })])).rejects.toThrow("immutable");
  });
  it("makes revocation idempotent and one-way even when a caller still knows the old token", async () => {
    const f = await pinnedShareFixture(), access = { token: f.created.token! };
    const first = await f.shares.revoke(f.actor, f.input.workId, f.shareInput.id);
    expect(first.revokedAt).not.toBeNull(); expect(await f.shares.revoke(f.actor, f.input.workId, f.shareInput.id)).toEqual(first);
    await expect(f.shares.view(access)).rejects.toMatchObject({ code: "revoked" });
    await expect(f.shares.image(access, 0)).rejects.toMatchObject({ code: "revoked" });
    await expect(f.shares.comment(access, { id: randomUUID(), pageOrdinal: 0, reviewerName: "Guest", body: "Late comment" })).rejects.toMatchObject({ code: "revoked" });
    await expect(pool.query('UPDATE studio_pinned_review_share SET "revokedAt"=NULL WHERE id=$1', [f.shareInput.id])).rejects.toThrow("immutable");
    await expect(pool.query(`UPDATE studio_pinned_review_share SET snapshot=jsonb_set(snapshot,'{input,title}','"replaced"') WHERE id=$1`, [f.shareInput.id])).rejects.toThrow("immutable");
  });
  it("requires a current manager, preserves grant identity across role loss, and hides prior links after regrant", async () => {
    const f = await pinnedShareFixture(), admin = randomUUID(); users.push(admin);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [admin, "External link manager"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'editor','active',$3,now())`, [f.input.workId, admin, randomUUID()]);
    await expect(f.shares.create(admin, f.input.workId, { ...f.shareInput, id: randomUUID(), operationId: randomUUID() })).rejects.toMatchObject({ code: "forbidden" });
    await pool.query(`UPDATE creator_work_collaborator SET role='admin',"updatedAt"=now() WHERE "workId"=$1 AND "userId"=$2`, [f.input.workId, admin]);
    const shared = await f.shares.create(admin, f.input.workId, { ...f.shareInput, id: randomUUID(), operationId: randomUUID() });
    expect((await f.shares.view({ token: shared.token! })).pages).toHaveLength(1);
    await pool.query(`UPDATE creator_work_collaborator SET role='viewer',"updatedAt"=now() WHERE "workId"=$1 AND "userId"=$2`, [f.input.workId, admin]);
    await expect(f.shares.view({ token: shared.token! })).rejects.toMatchObject({ code: "forbidden" });
    await pool.query(`UPDATE creator_work_collaborator SET role='admin',"updatedAt"=now() WHERE "workId"=$1 AND "userId"=$2`, [f.input.workId, admin]);
    await expect(f.shares.view({ token: shared.token! })).rejects.toMatchObject({ code: "revoked" });
  });
  it("requires separate explicit publication of an approved snapshot and removes a revoked showcase", async () => {
    const f = await pinnedShareFixture();
    const publish: PinnedShareCreate = { ...f.shareInput, id: randomUUID(), operationId: randomUUID(), purpose: "showcase", role: "viewer", publicationConsent: true, rightsStatement: "Owner confirmed image display rights" };
    await expect(f.shares.create(f.actor, f.input.workId, publish)).rejects.toMatchObject({ code: "invalid-source" });
    await graph.decideReview(f.actor, f.captured.subject.reviewId, { status: "approved" });
    const publicShare = await f.shares.create(f.actor, f.input.workId, publish);
    expect(publicShare.token).toBeNull();
    const view = await f.shares.view({ publicId: publicShare.share.id }); expect(view.role).toBe("viewer"); expect(view.purpose).toBe("showcase");
    expect((await f.shares.publicList(null)).items.some((item) => item.id === publicShare.share.id)).toBe(true);
    await expect(f.shares.comment({ publicId: publicShare.share.id }, { id: randomUUID(), pageOrdinal: 0, reviewerName: "Visitor", body: "Should not post" })).rejects.toMatchObject({ code: "forbidden" });
    await f.shares.revoke(f.actor, f.input.workId, publicShare.share.id);
    expect((await f.shares.publicList(null)).items.some((item) => item.id === publicShare.share.id)).toBe(false);
    await expect(f.shares.view({ publicId: publicShare.share.id })).rejects.toMatchObject({ code: "revoked" });
  });

  it("승인된 원고의 외부 셰이퍼 모델은 같은 작품에 등록한 원본으로만 사용권을 확인한다", async () => {
    const f = await capture(1, { master: { elements: [{ id: "model", type: "image",
      vrmScene: { model: { source: "attachment", hash: `sha256:${"a".repeat(64)}` } } }] } });
    const captured = await completeCapture(f.actor, f.intent);
    await graph.decideReview(f.actor, captured.subject.reviewId, { status: "approved" });
    const { captureWithDeliveryRights } = await import("./review-delivery/review-delivery-material-rights");
    const client = await pool.connect();
    try {
      await expect(captureWithDeliveryRights(client, captured.subject)).rejects.toMatchObject({
        response: { code: "studio_review_delivery_material_rights" },
      });
    } finally { client.release(); }
  });

  it("2컷의 위치 메모에 따라 포즈·카메라를 고친 원고만 납품하고 다른 컷과 손선을 보존한다", async () => {
    const request = "2컷에서 하늘을 손드는 포즈로 바꾸고 배경 카메라를 넓혀 주세요.";
    const background = (fovDegrees: number) => ({ type: "image", id: "bg-2",
      bg3dScene: { camera: { fovDegrees }, nodes: [], attachments: [] } });
    const actor = (raised: boolean) => ({ type: "image", id: "haneul-cut-2", hidden: raised,
      vrmScene: { model: { source: "bundled", id: "ts-vrm-hero-v1-academy-female" },
        pose: { bones: { rightUpperArm: { rotation: raised ? [0.174, 0.534, -0.617] : [-0.153, 0.226, 1.189] } } } } });
    const ink = (ordinal: number) => ({ type: "draw", id: `hand-${ordinal + 1}`, kind: "freehand", mode: "pen",
      brush: "round", points: [0, 0, 0.4, 0.6], pressures: [0.5, 0.5], stroke: "#342a25", strokeWidth: 0.1 });
    const f = await capture(3, {}, (ordinal) => ordinal === 1
      ? [background(50), ink(ordinal), actor(false)] : [ink(ordinal)]);
    // 각 컷은 서로 다른 배경색을, 첫 픽셀은 같은 불투명 손선 색을 가진 서버 검사용 PNG다.
    const pageImage = (shade: number) => {
      const buffer = Buffer.from(encodePng(new Image(2, 1, { colorModel: "RGBA",
        data: new Uint8Array([52, 42, 37, 255, shade, 67, 89, 255]) })));
      return { buffer, size: buffer.length, mimetype: "image/png" };
    };
    const originalPage = (ordinal: number) => pageImage(32 + 48 * ordinal);
    const recipient = randomUUID(); users.push(recipient);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [recipient, "합성 작가"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt")
      VALUES ($1,$2,'editor','active',$3,now())`, [f.input.workId, recipient, randomUUID()]);
    const initialIntent = await service.prepare(recipient, { ...f.input, intentId: randomUUID() });
    const original = await completeCapture(recipient, initialIntent, originalPage);
    const first = await reader.read(f.actor, original.subject, null);
    if (!first.ok || !first.previews[1]) throw new Error("두 번째 컷의 검수 이미지가 없습니다.");
    const anchor = createStudioReviewSpatialAnchor(first.previews[1].mapping, { kind: "coordinate", frameId: "cut-1", x: 0.84, y: 0.68 });
    if (!anchor) throw new Error("두 번째 컷의 원본 위치가 없습니다.");
    const memo = await graph.createReviewComment(f.actor, original.subject.reviewId, { id: randomUUID(),
      body: request, severity: "note", assigneeIds: [recipient],
      anchor: { ...anchor, artifactId: original.subject.artifactId, revisionId: original.subject.revisionId,
        scope: { projectId: original.subject.projectId } } });
    await graph.decideReview(f.actor, original.subject.reviewId, { status: "changes-requested" });
    const revised = { ...f.doc, pagesList: f.doc.pagesList.map((page, index) => index !== 1 ? page
      : { ...page, elements: page.elements.map((el) => el.id === "bg-2" ? background(90)
        : el.id === "haneul-cut-2" ? actor(true) : el) }) };
    await pool.query('UPDATE creator_work SET revision=5, doc=$2::jsonb WHERE id=$1', [f.input.workId, JSON.stringify(revised)]);
    const replacement = await service.prepare(recipient, { ...f.input, intentId: randomUUID(), sourceServerRevision: 5,
      sourceContentDigest: studioReviewPreviewDigest(revised) });
    const unchanged = await service.upload(recipient, replacement, 0, originalPage(0));
    const changed = await service.upload(recipient, replacement, 1, pageImage(179));
    const third = await service.upload(recipient, replacement, 2, originalPage(2));
    const pixelsOf = (hash: string) => {
      const bytes = stored.get(`derived:sha256:${hash}`);
      if (!bytes) throw new Error("검수 이미지가 없습니다.");
      return Buffer.from(decodePng(bytes).data);
    };
    // 서버는 캡처마다 PNG에 다른 식별자를 넣으므로 변경 컷은 복원된 픽셀로 비교한다.
    expect(pixelsOf(unchanged.sha256)).toEqual(pixelsOf(first.previews[0]!.sha256));
    expect(pixelsOf(changed.sha256)).not.toEqual(pixelsOf(first.previews[1].sha256));
    expect(pixelsOf(third.sha256)).toEqual(pixelsOf(first.previews[2]!.sha256));
    expect(pixelsOf(unchanged.sha256)).not.toEqual(pixelsOf(third.sha256));
    expect(pixelsOf(changed.sha256).subarray(0, 4)).toEqual(pixelsOf(first.previews[1].sha256).subarray(0, 4));
    const pages = [unchanged, changed, third].map(({ ordinal, sha256 }) => ({ ordinal, sha256 }));
    await expect(service.complete(recipient, { intent: replacement, pages: [pages[0]!, { ordinal: 1, sha256: unchanged.sha256 }, pages[2]!] })).rejects.toThrow();
    await expect(service.complete(recipient, { intent: replacement, pages: [
      { ordinal: 0, sha256: third.sha256 }, pages[1]!, { ordinal: 2, sha256: unchanged.sha256 },
    ] })).rejects.toThrow();
    expect((await graph.getReview(f.actor, original.subject.reviewId)).comments).toContainEqual(expect.objectContaining({ id: memo.id, body: request, status: "open" }));
    const captured = await service.complete(recipient, { intent: replacement, pages });
    if (captured.status !== "completed") throw new Error("수정본 제출 실패");
    const revision = (await graph.listRevisions(recipient, replacement.artifactId)).find((entry) => entry.id === captured.subject.revisionId);
    if (!revision?.parentIds[0]) throw new Error("수정본의 제출 이력이 없습니다.");
    await graph.resolveReviewComment(recipient, memo.id, { status: "resolved", resolutionRevisionId: revision.parentIds[0], resolutionSourceRef: captured.subject });
    await graph.decideReview(f.actor, captured.subject.reviewId, { status: "approved" });
    const Repository = (await import("./review-delivery/review-delivery.repository")).StudioReviewDeliveryRepository;
    const deliveries = new Repository(pool), mode = "free" as const;
    const profile = { contract: "studio-review-delivery-profile-v1" as const, id: "approved-review-original-zip" as const,
      version: 1 as const, container: "zip-store" as const, includeReadme: true as const };
    const statement = "Owner attests the approved image delivery conditions; no automatic legal certification.";
    const rightsGraphDigest = createHash("sha256").update(canonicalJson({ subject: captured.subject, recipient, mode, statement, profile })).digest("hex");
    const id = randomUUID(), prepare = { id, operationId: randomUUID(), subject: captured.subject, title: "Approved original delivery", recipientUserId: recipient,
      profile, rights: { contract: "studio-review-delivery-rights-v1" as const, statementVersion: 1 as const, mode,
        rightsGraphDigest, confirmed: true as const, statement } };
    const created = await deliveries.prepare(f.actor, f.input.workId, prepare);
    expect(created).toMatchObject({ id, state: "prepared", version: 0, recipient: { userId: recipient } });
    expect(created.manifest.pages).toHaveLength(3);
    expect(created.manifest.totalPageBytes).toBe(created.manifest.pages.reduce((sum, page) => sum + page.byteLength, 0));
    for (const page of created.manifest.pages) expect(stored.get(`derived:sha256:${page.sha256}`)?.length).toBe(page.byteLength);
    expect(await deliveries.prepare(f.actor, f.input.workId, prepare)).toEqual(created);
    await expect(deliveries.prepare(f.actor, f.input.workId, { ...prepare, title: "Changed same request" })).rejects.toMatchObject({ response: { code: "studio_review_delivery_operation_conflict" } });
    const issued = await deliveries.issue(f.actor, f.input.workId, id, { operationId: randomUUID(), expectedVersion: 0, manifestDigest: created.manifestDigest });
    expect(issued).toMatchObject({ state: "issued", version: 1 });
    const source = await deliveries.downloadSource(recipient, f.input.workId, id, { operationId: randomUUID(), expectedVersion: 1, manifestDigest: created.manifestDigest });
    expect(source.pages).toEqual(created.manifest.pages.map(({ path: _path, ...page }) => page)); expect(source.objects).toHaveLength(3);
    const downloadOperation = randomUUID();
    const DeliveryService = (await import("./review-delivery/review-delivery.service")).StudioReviewDeliveryService;
    const delivery = new DeliveryService(deliveries, storage, async (url) => {
      const bytes = stored.get(`derived:sha256:${new globalThis.URL(String(url)).pathname.slice(1)}`);
      if (!bytes) throw new Error("고정된 원본 이미지를 찾을 수 없습니다.");
      return new Response(Uint8Array.from(bytes), { headers: { "content-type": "image/png" } });
    });
    const result = await delivery.download(recipient, f.input.workId, id, { operationId: downloadOperation, expectedVersion: 1, manifestDigest: created.manifestDigest });
    const archive = { sha256: createHash("sha256").update(result.bytes).digest("hex"), byteLength: result.bytes.length };
    const delivered = result.job;
    expect(created.manifest.pages.map((page) => page.sha256)).toEqual([unchanged.sha256, changed.sha256, third.sha256]);
    for (const page of created.manifest.pages) expect(result.bytes.includes(stored.get(`derived:sha256:${page.sha256}`)!)).toBe(true);
    expect(delivered).toMatchObject({ state: "delivered", version: 2, archiveSha256: archive.sha256, archiveByteLength: archive.byteLength, canAccept: true });
    expect(await deliveries.confirmDownload(recipient, f.input.workId, id, { operationId: downloadOperation, expectedVersion: 1, manifestDigest: created.manifestDigest }, archive)).toEqual(delivered);
    const accepted = await deliveries.accept(recipient, f.input.workId, id, { operationId: randomUUID(), expectedVersion: 2, manifestDigest: created.manifestDigest, confirmed: true });
    expect(accepted).toMatchObject({ state: "accepted", version: 3, canAccept: false });
    await expect(pool.query(`UPDATE studio_review_delivery SET manifest=jsonb_set(manifest,'{title}','"changed"') WHERE id=$1`, [id])).rejects.toThrow("immutable");
    await expect(pool.query(`UPDATE studio_review_delivery_event SET response='{}'::jsonb WHERE "deliveryId"=$1`, [id])).rejects.toThrow("immutable");
    await expect(pool.query('DELETE FROM studio_review_delivery WHERE id=$1', [id])).rejects.toThrow("retained");
  });

  it("serializes concurrent delivery issue commands and replays only the exact operation", async () => {
    const f = await capture(1), captured = await completeCapture(f.actor, f.intent), recipient = randomUUID(); users.push(recipient);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [recipient, "Concurrent delivery recipient"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt")
      VALUES ($1,$2,'commenter','active',$3,now())`, [f.input.workId, recipient, randomUUID()]);
    await graph.decideReview(f.actor, captured.subject.reviewId, { status: "approved" });
    const Repository = (await import("./review-delivery/review-delivery.repository")).StudioReviewDeliveryRepository;
    const deliveries = new Repository(pool), mode = "free" as const;
    const profile = { contract: "studio-review-delivery-profile-v1" as const, id: "approved-review-original-zip" as const,
      version: 1 as const, container: "zip-store" as const, includeReadme: true as const };
    const statement = "Owner attests the exact approved review for concurrent command verification.";
    const rightsGraphDigest = createHash("sha256").update(canonicalJson({ subject: captured.subject, recipient, mode, statement, profile })).digest("hex");
    const prepare = async (title: string) => {
      const id = randomUUID();
      const created = await deliveries.prepare(f.actor, f.input.workId, { id, operationId: randomUUID(), subject: captured.subject,
        title, recipientUserId: recipient, profile, rights: { contract: "studio-review-delivery-rights-v1" as const,
          statementVersion: 1 as const, mode, rightsGraphDigest, confirmed: true as const, statement } });
      return { id, created };
    };

    const exact = await prepare("Exact replay delivery"), exactOperation = randomUUID();
    const exactInput = { operationId: exactOperation, expectedVersion: 0, manifestDigest: exact.created.manifestDigest };
    const [first, replay] = await Promise.all([
      deliveries.issue(f.actor, f.input.workId, exact.id, exactInput),
      deliveries.issue(f.actor, f.input.workId, exact.id, exactInput),
    ]);
    expect(replay).toEqual(first);
    expect(first).toMatchObject({ state: "issued", version: 1 });
    expect(Number((await pool.query(`SELECT count(*) AS count FROM studio_review_delivery_event
      WHERE "deliveryId"=$1 AND "actorUserId"=$2 AND "operationId"=$3 AND action='issue'`,
    [exact.id, f.actor, exactOperation])).rows[0]!.count)).toBe(1);

    const raced = await prepare("Conflicting concurrent delivery"), leftOperation = randomUUID(), rightOperation = randomUUID();
    const racedInput = { expectedVersion: 0, manifestDigest: raced.created.manifestDigest };
    const results = await Promise.allSettled([
      deliveries.issue(f.actor, f.input.workId, raced.id, { ...racedInput, operationId: leftOperation }),
      deliveries.issue(f.actor, f.input.workId, raced.id, { ...racedInput, operationId: rightOperation }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    if (!rejected || rejected.status !== "rejected") throw new Error("missing rejected concurrent issue");
    expect(rejected.reason).toMatchObject({ response: { code: "studio_review_delivery_conflict" } });
    expect((await deliveries.list(f.actor, f.input.workId)).items.find((item) => item.id === raced.id)).toMatchObject({ state: "issued", version: 1 });
    expect(Number((await pool.query(`SELECT count(*) AS count FROM studio_review_delivery_event
      WHERE "deliveryId"=$1 AND action='issue'`, [raced.id])).rows[0]!.count)).toBe(1);
  });

  it("invalidates delivery receipt authority after collaborator revocation and reinvitation", async () => {
    const f = await capture(1), captured = await completeCapture(f.actor, f.intent), recipient = randomUUID(); users.push(recipient);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [recipient, "Revoked delivery recipient"]);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'commenter','active',$3,now())`, [f.input.workId, recipient, randomUUID()]);
    await graph.decideReview(f.actor, captured.subject.reviewId, { status: "approved" });
    const Repository = (await import("./review-delivery/review-delivery.repository")).StudioReviewDeliveryRepository;
    const deliveries = new Repository(pool), mode = "free" as const;
    const profile = { contract: "studio-review-delivery-profile-v1" as const, id: "approved-review-original-zip" as const,
      version: 1 as const, container: "zip-store" as const, includeReadme: true as const };
    const statement = "Explicit owner attestation for this exact approved review delivery.";
    const rightsGraphDigest = createHash("sha256").update(canonicalJson({ subject: captured.subject, recipient, mode, statement, profile })).digest("hex");
    const id = randomUUID(), created = await deliveries.prepare(f.actor, f.input.workId, { id, operationId: randomUUID(), subject: captured.subject, title: "Bound recipient", recipientUserId: recipient,
      profile, rights: { contract: "studio-review-delivery-rights-v1", statementVersion: 1, mode, rightsGraphDigest, confirmed: true, statement } });
    const issued = await deliveries.issue(f.actor, f.input.workId, id, { operationId: randomUUID(), expectedVersion: 0, manifestDigest: created.manifestDigest });
    await pool.query('DELETE FROM creator_work_collaborator WHERE "workId"=$1 AND "userId"=$2', [f.input.workId, recipient]);
    await expect(deliveries.downloadSource(recipient, f.input.workId, id, { operationId: randomUUID(), expectedVersion: issued.version, manifestDigest: issued.manifestDigest })).rejects.toMatchObject({ response: { code: "studio_review_delivery_conflict" } });
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt") VALUES ($1,$2,'commenter','active',$3,now())`, [f.input.workId, recipient, randomUUID()]);
    const visible = (await deliveries.list(recipient, f.input.workId)).items[0]!;
    expect(visible).toMatchObject({ currentRecipientBinding: false, canDownload: false, canAccept: false });
  });

  it("grants a non-owning share runtime only read/insert and the single revocation column", async () => {
    const f = await pinnedShareFixture(), role = `pinned_share_test_${randomUUID().replaceAll("-", "")}`;
    const { buildStudioProductionRuntimeAclSql, buildStudioProductionRuntimeAclViolationSql } = await import("../../../../../scripts/run-production-database-migrations.mjs");
    await pool.query(`CREATE ROLE "${role}" NOLOGIN`);
    try {
      await pool.query(buildStudioProductionRuntimeAclSql(role));
      expect((await pool.query(`SELECT ${buildStudioProductionRuntimeAclViolationSql(role)} AS invalid`)).rows[0].invalid).toBe(false);
      expect((await pool.query(`SELECT has_table_privilege($1,'public.studio_review_delivery','SELECT,INSERT') AS ok`, [role])).rows[0].ok).toBe(true);
      expect((await pool.query(`SELECT has_table_privilege($1,'public.studio_review_delivery','UPDATE,DELETE,TRUNCATE') AS unsafe`, [role])).rows[0].unsafe).toBe(false);
      expect((await pool.query(`SELECT has_column_privilege($1,'public.studio_review_delivery','state','UPDATE') AS state,
        has_column_privilege($1,'public.studio_review_delivery','manifest','UPDATE') AS manifest`, [role])).rows[0]).toEqual({ state: true, manifest: false });
      expect((await pool.query(`SELECT has_table_privilege($1,'public.studio_review_delivery_event','SELECT,INSERT') AS ok,
        has_table_privilege($1,'public.studio_review_delivery_event','UPDATE,DELETE,TRUNCATE') AS unsafe,
        has_sequence_privilege($1,'public.studio_review_delivery_event_sequence_seq','USAGE,SELECT') AS sequence`, [role])).rows[0]).toEqual({ ok: true, unsafe: false, sequence: true });
      const client = await pool.connect();
      try {
        await client.query("BEGIN"); await client.query(`SET LOCAL ROLE "${role}"`);
        expect((await client.query('SELECT id FROM studio_pinned_review_share WHERE id=$1', [f.shareInput.id])).rows).toHaveLength(1);
        await expect(client.query('UPDATE studio_pinned_review_share SET "snapshotHash"=$2 WHERE id=$1', [f.shareInput.id, "f".repeat(64)])).rejects.toThrow(/permission denied/u);
        await client.query("ROLLBACK"); await client.query("BEGIN"); await client.query(`SET LOCAL ROLE "${role}"`);
        await client.query('UPDATE studio_pinned_review_share SET "revokedAt"=GREATEST(statement_timestamp(),"createdAt") WHERE id=$1', [f.shareInput.id]);
        await client.query("COMMIT");
      } finally { await client.query("ROLLBACK"); client.release(); }
    } finally { await pool.query(`DROP OWNED BY "${role}"`); await pool.query(`DROP ROLE "${role}"`); }
  });

  it("expires a share independently of browser state without rewriting immutable timestamps", async () => {
    const f = await pinnedShareFixture(), access = { token: f.created.token! };
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(f.created.share.expiresAt) + 1);
    try {
      await expect(f.shares.view(access)).rejects.toMatchObject({ code: "expired" });
      await expect(f.shares.image(access, 0)).rejects.toMatchObject({ code: "expired" });
      await expect(f.shares.comment(access, { id: randomUUID(), pageOrdinal: 0, reviewerName: "Guest", body: "Past deadline" })).rejects.toMatchObject({ code: "expired" });
    } finally { clock.mockRestore(); }
  });

  it.each(["createdAt", "updatedAt"] as const)("keeps task completion timestamps monotonic when saved %s is ahead of the server clock", async (field) => {
    const f = await completionFixture();
    await pool.query(`UPDATE creator_work_production_workspace SET
      "createdAt"=CASE WHEN $2::boolean THEN clock_timestamp()+interval '1 hour' ELSE "createdAt" END,
      "updatedAt"=clock_timestamp()+interval '2 hours' WHERE "workId"=$1`, [f.input.workId, field === "createdAt"]);
    const before = (await pool.query('SELECT "createdAt","updatedAt" FROM creator_work_production_workspace WHERE "workId"=$1', [f.input.workId])).rows[0]!;
    const input = await f.completionInput();
    const completed = await f.completion.complete(f.actor, f.input.workId, f.taskId, input);
    expect(completed.evidence?.current).toBe(true);
    const after = (await pool.query(`SELECT "updatedAt">=$2::timestamptz AS monotonic,"updatedAt">="createdAt" AS valid,
      document->>'updatedAt' AS "documentAt",revision FROM creator_work_production_workspace WHERE "workId"=$1`, [f.input.workId, before.updatedAt])).rows[0]!;
    expect(after).toMatchObject({ monotonic: true, valid: true, revision: completed.baseRevision });
    expect(after.documentAt).toBe(completed.evidence!.receipt.completedAt);
    const replay = await f.completion.complete(f.actor, f.input.workId, f.taskId, input);
    expect(replay.evidence?.receipt).toEqual(completed.evidence?.receipt);
    expect((await graph.getReview(f.actor, f.original.subject.reviewId)).status).toBe("open");
  });

});
