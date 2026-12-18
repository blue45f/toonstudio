import { describe, expect, it, vi } from "vitest";

import type { ProductionProjectRecord } from "../production-collaboration/production-collaboration.repository";
import type { CreatorCollaborationAuthorizationSnapshot } from "./creator-collaboration.repository";
import { studioLiveRoom } from "./studio-live-gateway-constants";
import { authorizeStudioProjectSpace } from "./studio-project-space-authority";

const subject = { kind: "project-space", projectId: "project-1" };
const project = (projectId = subject.projectId, view = true, workId = "work-1") => ({
  aggregate: { projectId, workId }, access: { view },
}) as ProductionProjectRecord;
const work = (viewer: Partial<CreatorCollaborationAuthorizationSnapshot["viewer"]> = {}, workId = "work-1") => ({
  workId,
  viewer: { userId: "user-1", status: "active", capabilities: { view: true }, ...viewer },
  authorizationEpoch: "2026-12-15T00:00:00.000Z",
}) as CreatorCollaborationAuthorizationSnapshot;

describe("project-space authority boundary", () => {
  it("authorizes the exact linked manuscript without using it as a room or document ID", async () => {
    const readProject = vi.fn(async () => project());
    const readWorkAuthorization = vi.fn(async () => work());
    const authorized = await authorizeStudioProjectSpace("user-1", subject, { readProject, readWorkAuthorization });
    expect(readProject).toHaveBeenCalledWith("user-1", "project-1");
    expect(readWorkAuthorization).toHaveBeenCalledWith("user-1", "work-1");
    expect(authorized).toMatchObject({ projectId: "project-1", aclWorkId: "work-1", spatialScopeId: "project-1", authorizationEpoch: "2026-12-15T00:00:00.000Z" });
    expect(authorized?.roomKey).not.toBe(studioLiveRoom("work-1"));
    expect(authorized?.roomKey).not.toBe(authorized?.documentKey);
    const otherProject = await authorizeStudioProjectSpace("user-1", { ...subject, projectId: "project-2" }, {
      readProject: async () => project("project-2"), readWorkAuthorization,
    });
    expect(otherProject?.roomKey).not.toBe(authorized?.roomKey);
    expect(otherProject?.documentKey).not.toBe(authorized?.documentKey);
  });

  it("retains the spatial project namespace if the authorized manuscript binding changes", async () => {
    const authorize = (workId: string) => authorizeStudioProjectSpace("user-1", subject, {
      readProject: async () => project("project-1", true, workId),
      readWorkAuthorization: async () => work({}, workId),
    });
    const [before, after] = await Promise.all([authorize("work-1"), authorize("work-2")]);
    expect(after?.aclWorkId).toBe("work-2");
    expect(after?.roomKey).toBe(before?.roomKey);
    expect(after?.documentKey).toBe(before?.documentKey);
  });

  it.each([{ kind: "work", workId: "work-1" }, { ...subject, workId: "client-supplied-work" }, { ...subject, projectId: " project-1" }])(
    "rejects foreign or malformed wire subjects before reads", async (input) => {
      const readProject = vi.fn(async () => project());
      const readWorkAuthorization = vi.fn(async () => work());
      await expect(authorizeStudioProjectSpace("user-1", input, { readProject, readWorkAuthorization })).resolves.toBeNull();
      expect(readProject).not.toHaveBeenCalled();
      expect(readWorkAuthorization).not.toHaveBeenCalled();
    },
  );

  it("does not read project or work for a missing authenticated principal", async () => {
    const readProject = vi.fn(async () => project());
    const readWorkAuthorization = vi.fn(async () => work());
    await expect(authorizeStudioProjectSpace("", subject, { readProject, readWorkAuthorization })).resolves.toBeNull();
    expect(readProject).not.toHaveBeenCalled();
    expect(readWorkAuthorization).not.toHaveBeenCalled();
  });

  it.each([project("different-project"), project("project-1", false)])("requires exact visible production authority", async (record) => {
    const readWorkAuthorization = vi.fn(async () => work());
    await expect(authorizeStudioProjectSpace("user-1", subject, { readProject: async () => record, readWorkAuthorization })).resolves.toBeNull();
    expect(readWorkAuthorization).not.toHaveBeenCalled();
  });

  it.each([work({ userId: "different-user" }), work({ status: "pending" }), work({}, "unlinked-work"), {
    ...work(), authorizationExpiresAt: "2026-12-15T00:00:00.000Z",
  }])("rejects wrong, inactive or expired manuscript authorization", async (record) => {
    await expect(authorizeStudioProjectSpace("user-1", subject, {
      readProject: async () => project(), readWorkAuthorization: async () => record,
    }, () => Date.parse("2026-12-15T00:01:00.000Z"))).resolves.toBeNull();
  });
});
