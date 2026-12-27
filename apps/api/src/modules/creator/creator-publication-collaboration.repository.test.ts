import { afterEach, describe, expect, it, vi } from "vitest";
import { writeCreatorPublicationDirective, createDefaultCreatorPublicationDirective } from "@toonstudio/contracts/creator-publication-contract";
import { CreatorCollaborationRepository, type CreatorSharedDocument } from "./creator-collaboration.repository";
import { CreatorPublicationCollaborationRepository } from "./creator-publication-collaboration.repository";
import type { CreatorCollaborationPersistence } from "./creator-collaboration.persistence-contract";
import { saveStudioScopedRestDocument } from "./studio-scoped-write-rest";

vi.mock("./studio-scoped-write-rest", () => ({ saveStudioScopedRestDocument: vi.fn() }));

const persistence = { read: vi.fn(), transaction: vi.fn() } as unknown as CreatorCollaborationPersistence;
const scoped = {
  mutationId: "mut-1",
  writeContext: { schemaVersion: 1 as const, grantId: "grant-1", targetId: "target-1", targetKind: "page" as const },
};

function sharedDocument(role: "owner" | "editor" | "commenter", directive = createDefaultCreatorPublicationDirective("UTC")): CreatorSharedDocument {
  return {
    workId: "work-1", role, status: "active", capabilities: { view: true, edit: role !== "commenter" },
    revision: 3, crdtServerSequence: "10", updatedAt: "2026-12-01T00:00:00.000Z",
    document: { format: "cuttoon", title: "원고", status: "draft", challengeId: null, cover: null, pages: [],
      doc: writeCreatorPublicationDirective({ version: 3, pagesList: [] }, directive) },
  };
}

describe("CreatorPublicationCollaborationRepository", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.mocked(saveStudioScopedRestDocument).mockReset(); });
  it("passes raw un-normalized patch to saveStudioScopedRestDocument on scoped saves and retries even when server publication changes", async () => {
    const repo = new CreatorPublicationCollaborationRepository(persistence);
    const getSharedSpy = vi.spyOn(CreatorCollaborationRepository.prototype, "getSharedDocument");
    const superSaveSpy = vi.spyOn(CreatorCollaborationRepository.prototype, "saveSharedDocument");
    const cached = { workId: "work-1", revision: 4, updatedAt: "2026-12-01T00:00:05.000Z" };
    vi.mocked(saveStudioScopedRestDocument).mockResolvedValue(cached);
    const rawPatch = { doc: { version: 3, pagesList: [{ id: "p1", elements: [] }] } };
    getSharedSpy.mockResolvedValue(sharedDocument("commenter", { ...createDefaultCreatorPublicationDirective("UTC"), visibility: "public" }));

    await expect(repo.saveSharedDocument("commenter-1", "work-1", 3, 10n, rawPatch, scoped, ["reader-v1"]))
      .resolves.toEqual(cached);
    await expect(repo.saveSharedDocument("commenter-1", "work-1", 3, 10n, rawPatch, scoped, ["reader-v1"]))
      .resolves.toEqual(cached);

    expect(saveStudioScopedRestDocument).toHaveBeenCalledTimes(2);
    expect(saveStudioScopedRestDocument).toHaveBeenNthCalledWith(1, expect.objectContaining({ patch: rawPatch, scoped }));
    expect(saveStudioScopedRestDocument).toHaveBeenNthCalledWith(2, expect.objectContaining({ patch: rawPatch, scoped }));
    expect(getSharedSpy).not.toHaveBeenCalled();
    expect(superSaveSpy).not.toHaveBeenCalled();
  });

  it("falls back to normalizing publication policy before super.saveSharedDocument when edit access handles an uncached write", async () => {
    const repo = new CreatorPublicationCollaborationRepository(persistence);
    const serverDirective = { ...createDefaultCreatorPublicationDirective("UTC"), visibility: "public" as const };
    const saved = { workId: "work-1", revision: 4, updatedAt: "2026-12-01T00:00:06.000Z" };
    vi.mocked(saveStudioScopedRestDocument).mockResolvedValue(null);
    vi.spyOn(CreatorCollaborationRepository.prototype, "getSharedDocument").mockResolvedValue(sharedDocument("editor", serverDirective));
    const superSaveSpy = vi.spyOn(CreatorCollaborationRepository.prototype, "saveSharedDocument").mockResolvedValue(saved);
    const rawPatch = { doc: { version: 3, pagesList: [{ id: "p1", elements: [] }], publication: { visibility: "private" } } };

    await expect(repo.saveSharedDocument("editor-1", "work-1", 3, 10n, rawPatch, scoped)).resolves.toEqual(saved);
    expect(superSaveSpy).toHaveBeenCalledWith(
      "editor-1", "work-1", 3, 10n,
      expect.objectContaining({ doc: expect.objectContaining({ publication: expect.objectContaining({ visibility: "public" }) }) }),
      scoped, [],
    );
  });

  it("rejects malformed scoped save inputs before invoking saveStudioScopedRestDocument", async () => {
    const repo = new CreatorPublicationCollaborationRepository(persistence);
    await expect(repo.saveSharedDocument("actor-1", "work-1", 0, 10n, { doc: {} }, scoped))
      .rejects.toThrow("invalid creator shared document mutation");
    await expect(repo.saveSharedDocument("actor-1", "work-1", 3, -1n, { doc: {} }, scoped))
      .rejects.toThrow("invalid creator shared document mutation");
    await expect(repo.saveSharedDocument("actor-1", "work-1", 3, 10n, {}, scoped))
      .rejects.toThrow("invalid creator shared document mutation");
    expect(saveStudioScopedRestDocument).not.toHaveBeenCalled();
  });
});