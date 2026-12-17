import { beforeEach, describe, expect, it, vi } from "vitest";

import { creatorRoleWorkspacePreferenceForProfile } from "@toonstudio/contracts/creator-role-workspace-contract";

import { CreatorRoleWorkspaceRepository } from "./creator-role-workspace.repository";

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("../../platform/database", () => ({
  dbClient: { execute: mocks.execute },
}));

const repository = new CreatorRoleWorkspaceRepository();
const document = creatorRoleWorkspacePreferenceForProfile(null);

function row(revision: number) {
  return {
    projectKey: "global",
    revision,
    document,
    updatedAt: "2026-12-17T00:00:00.000Z",
  };
}

function lastQuery(): { sql: string; args: unknown[] } {
  const [query] = mocks.execute.mock.calls.at(-1) ?? [];
  return {
    sql: String(query.sql).replace(/\s+/g, " ").trim(),
    args: query.args,
  };
}

beforeEach(() => {
  mocks.execute.mockReset();
});

describe("creator role workspace repository save", () => {
  it("inserts revision 1 on the first save (baseRevision 0)", async () => {
    mocks.execute.mockResolvedValueOnce({ rows: [row(1)] });

    const saved = await repository.save("user-1", "global", 0, document);

    expect(saved?.revision).toBe(1);
    const query = lastQuery();
    expect(query.sql).toContain('INSERT INTO "creator_role_workspace_preference"');
    expect(query.sql).toContain('ON CONFLICT ("userId", "projectKey") DO NOTHING');
    expect(query.args).toEqual(["user-1", "global", JSON.stringify(document)]);
  });

  it("updates the existing row on later saves instead of filtering the insert away", async () => {
    mocks.execute.mockResolvedValueOnce({ rows: [row(2)] });

    const saved = await repository.save("user-1", "global", 1, document);

    expect(saved?.revision).toBe(2);
    const query = lastQuery();
    // Regression: an INSERT ... SELECT ... WHERE baseRevision = 0 produces no
    // row for baseRevision > 0, so ON CONFLICT UPDATE never runs and every
    // save after the first is reported as a conflict.
    expect(query.sql).toMatch(/^UPDATE "creator_role_workspace_preference"/);
    expect(query.sql).not.toContain("INSERT");
    expect(query.sql).toContain(
      '"revision" = "creator_role_workspace_preference"."revision" + 1',
    );
    expect(query.sql).toContain(
      'WHERE "userId" = ? AND "projectKey" = ? AND "revision" = ?',
    );
    expect(query.args).toEqual([
      JSON.stringify(document),
      "user-1",
      "global",
      1,
    ]);
  });

  it.each([0, 1, 7])(
    "returns null when no row matches baseRevision %i (real conflict or missing row)",
    async (baseRevision) => {
      mocks.execute.mockResolvedValueOnce({ rows: [] });

      await expect(
        repository.save("user-1", "global", baseRevision, document),
      ).resolves.toBeNull();
    },
  );
});
