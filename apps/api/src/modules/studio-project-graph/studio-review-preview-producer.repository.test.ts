import { describe, expect, it, vi, beforeEach } from "vitest";
import { StudioProjectForbiddenError, StudioRepositoryInvariantError, type StudioProjectGraphRepository } from "./studio-project-graph.repository";
import { StudioReviewPreviewProducerRepository } from "./studio-review-preview-producer.repository";
import { studioReviewPreviewDigest, studioReviewPreviewIntentKey, studioReviewPreviewPageAsset,
  type StudioReviewPreviewIntent } from "./studio-review-preview-producer.contract";
import { dbPool } from "../../platform/database";

const mockLock = vi.fn();
vi.mock("../../platform/database", () => ({ dbPool: { connect: vi.fn() } }));
vi.mock("./studio-review-preview-storage", () => ({ lockStudioReviewPreviewStorage: (...args: unknown[]) => mockLock(...args) }));

const doc = { pagesList: [{ id: "p0" }] };
const intent: StudioReviewPreviewIntent = {
  intentId: "intent-1", workId: "work-1", sourceServerRevision: 4, sourceContentDigest: studioReviewPreviewDigest(doc),
  pageCount: 1, title: "검수 원고", deviceId: "device-1", createdAt: "2026-12-01T00:00:00.000Z",
  projectId: "review-project-1", artifactId: `review-manuscript-${studioReviewPreviewDigest("work-1")}`,
  expectedHeadRevisionId: "head-0", expectedHeadRootGraphHash: "a".repeat(64),
};
const pageHash = "b".repeat(64);
const pageObject = { contractVersion: "toonspectrum.private-object-storage.v2", providerId: "cloudflare-r2",
  purpose: "derived", digest: `sha256:${pageHash}`, objectPath: `sha256/${pageHash.slice(0, 2)}/${pageHash}`,
  byteLength: 128, contentType: "image/png" };
const loadCaptureSourceMock = vi.fn();
const loadArtifactAccessMock = vi.fn();
vi.mock("./studio-review-capture-purpose", () => ({ loadStudioReviewCaptureSource: (...args: unknown[]) => loadCaptureSourceMock(...args) }));
vi.mock("./studio-project-graph.repository", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-project-graph.repository")>(),
  loadArtifactAccess: (...args: unknown[]) => loadArtifactAccessMock(...args),
}));

function captureOf(value: StudioReviewPreviewIntent) {
  const { projectId: _p, artifactId: _a, expectedHeadRevisionId: _h, expectedHeadRootGraphHash: _r, sourceRevisionScope: _s, ...rest } = value;
  return rest;
}

describe("StudioReviewPreviewProducerRepository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLock.mockResolvedValue(pageObject);
  });

  it("advances headRevisionId to submissionId in complete() so approved commits match review-snapshot parent", async () => {
    const key = studioReviewPreviewIntentKey("owner-1", intent);
    const prepareKey = studioReviewPreviewDigest({ phase: "prepare", actor: "owner-1", workId: intent.workId, intentId: intent.intentId });
    const submissionId = `review-submission-${key}`;
    const updates: unknown[][] = [];
    const client = {
      release: vi.fn(),
      query: vi.fn(async (sqlText: string, params: unknown[] = []) => {
        if (sqlText.includes("SELECT response FROM studio_mutation_receipt") && params[2] === prepareKey) return { rows: [{ response: { intent } }] };
        if (sqlText.includes("SELECT response FROM studio_mutation_receipt")) return { rows: [] };
        if (sqlText.includes("FROM studio_revision revision")) return { rows: [{ rootGraphHash: intent.expectedHeadRootGraphHash, kind: "review-snapshot" }] };
        if (sqlText.includes("FROM studio_blob")) return { rows: [{ hash: pageHash }] };
        if (sqlText.includes("COALESCE(MAX(sequence)")) return { rows: [{ next: 1 }] };
        if (sqlText.includes("UPDATE studio_artifact SET")) updates.push(params);
        else if (sqlText.includes("pg_advisory_xact_lock")) return { rows: [] };
        return { rows: [] };
      }),
    };
    vi.mocked(dbPool.connect).mockResolvedValue(client as unknown as Awaited<ReturnType<typeof dbPool.connect>>);
    loadCaptureSourceMock.mockResolvedValue({ projectId: intent.projectId, workId: intent.workId, ownerUserId: "owner-1",
      membershipRole: null, membershipStatus: "active", revision: 4, doc });
    loadArtifactAccessMock.mockResolvedValue({
      row: { artifactId: intent.artifactId, projectId: intent.projectId, workId: intent.workId,
        headRevisionId: intent.expectedHeadRevisionId, approvedRevisionId: null, projectScope: { projectId: intent.projectId },
        ownerUserId: "owner-1", membershipRole: null, membershipStatus: null },
      access: { view: true, comment: true, edit: true, manage: true },
    });
    const repo = new StudioReviewPreviewProducerRepository({} as unknown as StudioProjectGraphRepository);
    const res = await repo.complete("owner-1", { intent, pages: [{ ordinal: 0, sha256: pageHash }] });
    expect(res.status).toBe("completed");
    expect(updates).toEqual([[intent.artifactId, submissionId]]);
  });

  it("제한 편집자의 권한이 회수되면 취소 영수증을 남기거나 이전 결과를 반환하지 않는다", async () => {
    const writeContext = { version: 1 as const, policyVersion: 4, grantIds: ["task"], creations: [], restorations: [] };
    const denied = new Error("현재 배정된 작업이 없어요.");
    loadCaptureSourceMock.mockRejectedValueOnce(denied);
    const client = { release: vi.fn(), query: vi.fn(async (_sql: string) => ({ rows: [] })) };
    vi.mocked(dbPool.connect).mockResolvedValueOnce(client as unknown as Awaited<ReturnType<typeof dbPool.connect>>);
    const repo = new StudioReviewPreviewProducerRepository({} as unknown as StudioProjectGraphRepository);
    await expect(repo.cancel("worker", { ...intent, writeContext })).rejects.toBe(denied);
    expect(loadCaptureSourceMock).toHaveBeenCalledWith(client, "worker", intent.workId, writeContext);
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(["BEGIN", "ROLLBACK"]);
    expect(client.release).toHaveBeenCalledOnce();
  });

  it("enforces workSource and target authorization on findPrepared, cancel, and listCaptureAssets so revoked actors are rejected immediately", async () => {
    const key = studioReviewPreviewIntentKey("owner-1", intent);
    const assetId = studioReviewPreviewPageAsset(key, 0);
    const inserted: unknown[][] = [];

    const makeClient = (prepared = true) => ({
      release: vi.fn(),
      query: vi.fn(async (sqlText: unknown, params: unknown[] = []) => {
        const text = typeof sqlText === "string" ? sqlText : JSON.stringify(sqlText);
        if (text.includes("SELECT response FROM studio_mutation_receipt") && params[2] !== key) {
          return { rows: prepared ? [{ response: { intent } }] : [] };
        }
        if (text.includes("SELECT response FROM studio_mutation_receipt")) return { rows: [] };
        if (text.includes("FROM studio_revision revision")) {
          return { rows: [{ rootGraphHash: intent.expectedHeadRootGraphHash, kind: "review-snapshot" }] };
        }
        if (text.includes("INSERT INTO studio_mutation_receipt")) { inserted.push(params); return { rows: [] }; }
        if (text.includes("FROM creator_work_asset asset")) return { rows: [{ assetId, sha256: pageHash, generated: true }] };
        return { rows: [] };
      }),
    });

    const repo = new StudioReviewPreviewProducerRepository({} as unknown as StudioProjectGraphRepository);
    vi.mocked(dbPool.connect)
      .mockResolvedValueOnce(makeClient(true) as unknown as Awaited<ReturnType<typeof dbPool.connect>>)
      .mockResolvedValueOnce(makeClient(true) as unknown as Awaited<ReturnType<typeof dbPool.connect>>)
      .mockResolvedValueOnce(makeClient(true) as unknown as Awaited<ReturnType<typeof dbPool.connect>>)
      .mockResolvedValueOnce(makeClient(false) as unknown as Awaited<ReturnType<typeof dbPool.connect>>)
      .mockResolvedValueOnce(makeClient(true) as unknown as Awaited<ReturnType<typeof dbPool.connect>>)
      .mockResolvedValueOnce(makeClient(true) as unknown as Awaited<ReturnType<typeof dbPool.connect>>);

    loadCaptureSourceMock.mockResolvedValue({
      projectId: intent.projectId, workId: intent.workId, ownerUserId: "owner-1",
      membershipRole: null, membershipStatus: "active", revision: 4, doc,
    });
    loadArtifactAccessMock.mockResolvedValue({
      row: {
        artifactId: intent.artifactId, projectId: intent.projectId, workId: intent.workId,
        headRevisionId: intent.expectedHeadRevisionId, approvedRevisionId: null, projectScope: { projectId: intent.projectId },
        ownerUserId: "owner-1", membershipRole: null, membershipStatus: null,
      },
      access: { view: true, comment: true, edit: true, manage: true },
    });

    await expect(repo.findPrepared("owner-1", captureOf(intent))).resolves.toEqual(intent);
    await expect(repo.cancel("owner-1", intent)).resolves.toEqual({ status: "cancelled", fingerprint: studioReviewPreviewDigest(intent) });
    expect(inserted).toHaveLength(1);
    await expect(repo.listCaptureAssets("owner-1", intent)).resolves.toEqual([{ assetId, sha256: pageHash, generated: true }]);
    await expect(repo.cancel("owner-1", intent)).rejects.toThrow(StudioRepositoryInvariantError);

    loadCaptureSourceMock.mockRejectedValue(new StudioProjectForbiddenError("edit"));
    await expect(repo.findPrepared("revoked-actor", captureOf(intent))).rejects.toThrow(StudioProjectForbiddenError);
    await expect(repo.listCaptureAssets("revoked-actor", intent)).rejects.toThrow(StudioProjectForbiddenError);

    loadCaptureSourceMock.mockResolvedValue({
      projectId: intent.projectId, workId: intent.workId, ownerUserId: "owner-1",
      membershipRole: null, membershipStatus: "active", revision: 4, doc,
    });
    loadArtifactAccessMock.mockResolvedValue({
      row: {
        artifactId: intent.artifactId, projectId: intent.projectId, workId: intent.workId,
        headRevisionId: intent.expectedHeadRevisionId, approvedRevisionId: null, projectScope: { projectId: intent.projectId },
        ownerUserId: "owner-1", membershipRole: null, membershipStatus: null,
      },
      access: { view: true, comment: false, edit: false, manage: false },
    });
    vi.mocked(dbPool.connect).mockResolvedValueOnce(makeClient(true) as unknown as Awaited<ReturnType<typeof dbPool.connect>>);
    await expect(repo.cancel("revoked-viewer", intent)).rejects.toThrow(StudioProjectForbiddenError);
    expect(inserted).toHaveLength(1);
  });
});