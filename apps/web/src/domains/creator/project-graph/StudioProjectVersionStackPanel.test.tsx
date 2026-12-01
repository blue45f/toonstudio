// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioRevisionConflictError } from "./studio-project-graph-client";
import { StudioProjectVersionStackPanel } from "./StudioProjectVersionStackPanel";

const api = vi.hoisted(() => {
  class StudioRevisionConflictError extends Error {
    currentRevisionId: string;
    current?: {
      revisionId: string;
      kind: string;
      createdBy: string | null;
      createdByName: string | null;
      createdAt: string;
      message: string | null;
    };

    constructor(detail: {
      currentRevisionId: string;
      current?: {
        revisionId: string;
        kind: string;
        createdBy: string | null;
        createdByName: string | null;
        createdAt: string;
        message: string | null;
      };
    }) {
      super("studio_revision_conflict");
      this.name = "StudioRevisionConflictError";
      this.currentRevisionId = detail.currentRevisionId;
      if (detail.current !== undefined) this.current = detail.current;
    }
  }
  return {
    listStudioArtifactRevisions: vi.fn(),
    newStudioProjectGraphId: vi.fn(),
    restoreStudioRevision: vi.fn(),
    getStudioRevisionConflict: vi.fn(),
    StudioRevisionConflictError,
  };
});
const graph = vi.hoisted(() => ({
  project: {
    id: "project-1",
    workId: "work-1",
    schemaVersion: 3 as const,
    authorityVersion: "project-graph-v3" as const,
    ownerUserId: "owner-1",
    createdAt: "2026-09-17T05:00:00.000Z",
    updatedAt: "2026-09-17T06:00:00.000Z",
    access: {
      view: true,
      comment: true,
      edit: true,
      manageMembers: true,
      respondInvite: false,
      owner: true,
      role: "owner" as const,
    },
    artifacts: [{
      id: "artifact-1",
      projectId: "project-1",
      kind: "canvas-2d" as const,
      title: "1화 원고",
      scope: {
        projectId: "project-1",
        kind: "project" as const,
        id: "project-1",
        ancestors: [],
      },
      headRevisionId: "revision-head",
      approvedRevisionId: null,
      ownerWorkspaceId: "workspace-1",
      createdAt: "2026-09-17T05:00:00.000Z",
      updatedAt: "2026-09-17T06:00:00.000Z",
    }],
  },
  status: "synced" as const,
  error: null,
  cachedAt: null,
  refresh: vi.fn(async () => undefined),
}));

vi.mock("./studio-project-graph-client", () => api);
vi.mock("./useStudioProjectGraph", () => ({
  useStudioProjectGraph: () => graph,
}));
vi.mock("./studio-project-graph-device", () => ({
  getStudioProjectGraphDeviceId: () => "device-web-1",
}));

const NOW = "2026-09-17T06:00:00.000Z";
const HASH = "a".repeat(64);
const revision = (id: string, message: string) => ({
  id,
  artifactId: "artifact-1",
  kind: "checkpoint" as const,
  parentIds: [],
  rootGraphHash: HASH,
  operationFirst: null,
  operationLast: null,
  createdBy: "owner-1",
  deviceId: "device-1",
  createdAt: NOW,
  message,
  compatibilityReportId: null,
  provenanceManifestId: null,
  blobRefs: [],
});

function conflictDetail() {
  return {
    artifactId: "artifact-1",
    headRevisionId: "revision-new-head",
    base: {
      revisionId: "revision-head",
      kind: "checkpoint",
      createdBy: "owner-1",
      createdByName: "김희준",
      createdAt: NOW,
      message: "현재 작업",
      rootGraphHash: HASH,
    },
    current: {
      revisionId: "revision-new-head",
      kind: "checkpoint",
      createdBy: "editor-2",
      createdByName: "김희준",
      createdAt: NOW,
      message: "상대 체크포인트",
      rootGraphHash: HASH,
    },
    changesSinceBase: [{
      commandType: "canvas-2d.apply-patches",
      actorUserId: "editor-2",
      actorName: "김희준",
      issuedAt: NOW,
      sequence: 11,
    }],
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

beforeEach(() => {
  vi.clearAllMocks();
  api.listStudioArtifactRevisions.mockResolvedValue([
    revision("revision-head", "현재 작업"),
    revision("revision-old", "검수 전 상태"),
  ]);
  api.newStudioProjectGraphId
    .mockReturnValueOnce("revision-restored")
    .mockReturnValueOnce("command-restored");
  api.restoreStudioRevision.mockResolvedValue({
    artifactId: "artifact-1",
    revisionId: "revision-restored",
    headRevisionId: "revision-restored",
    approvedRevisionId: null,
    sequence: 4,
    replayed: false,
  });
});

describe("StudioProjectVersionStackPanel", () => {
  it("restores an old state only after explicit two-step confirmation", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/p/work-1/review?view=versions&artifact=artifact-1"]}>
        <StudioProjectVersionStackPanel projectId="work-1" locale="ko" />
      </MemoryRouter>,
    );

    expect(await screen.findByText("검수 전 상태")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "새 체크포인트로 복원" }));
    expect(api.restoreStudioRevision).not.toHaveBeenCalled();
    expect(screen.getByText(/한 번 더 누르면/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "복원 확정" }));
    await waitFor(() => expect(api.restoreStudioRevision).toHaveBeenCalledTimes(1));
    expect(api.restoreStudioRevision).toHaveBeenCalledWith(
      "artifact-1",
      "revision-old",
      "revision-head",
      expect.objectContaining({
        revisionId: "revision-restored",
        commandId: "command-restored",
        deviceId: "device-web-1",
      }),
    );
    await waitFor(() => expect(graph.refresh).toHaveBeenCalled());
  });

  it("opens the conflict dialog on a 409 and retries the restore against the new head", async () => {
    api.restoreStudioRevision
      .mockRejectedValueOnce(new StudioRevisionConflictError({
        code: "studio_revision_conflict",
        currentRevisionId: "revision-new-head",
        current: {
          revisionId: "revision-new-head",
          kind: "checkpoint",
          createdBy: "editor-2",
          createdByName: "김희준",
          createdAt: NOW,
          message: "상대 체크포인트",
        },
      }))
      .mockResolvedValueOnce({
        artifactId: "artifact-1",
        revisionId: "revision-restored-2",
        headRevisionId: "revision-restored-2",
        approvedRevisionId: null,
        sequence: 5,
        replayed: false,
      });
    api.newStudioProjectGraphId
      .mockReturnValueOnce("revision-restored-2")
      .mockReturnValueOnce("command-restored-2");
    api.getStudioRevisionConflict.mockResolvedValue(conflictDetail());

    render(
      <MemoryRouter initialEntries={["/studio/p/work-1/review?view=versions&artifact=artifact-1"]}>
        <StudioProjectVersionStackPanel projectId="work-1" locale="ko" />
      </MemoryRouter>,
    );

    expect(await screen.findByText("검수 전 상태")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "새 체크포인트로 복원" }));
    fireEvent.click(screen.getByRole("button", { name: "복원 확정" }));

    expect(await screen.findByRole("alertdialog", { name: "동시에 편집한 내용이 있어요" })).toBeTruthy();
    expect(screen.getByText("버전 복원 · 1화 원고")).toBeTruthy();
    expect(screen.getByText(/상대\(김희준\)가/u)).toBeTruthy();
    expect(screen.getByText("15:00 · 김희준 · 캔버스 편집")).toBeTruthy();
    expect(api.getStudioRevisionConflict).toHaveBeenCalledWith(
      "artifact-1",
      "revision-head",
      "revision-new-head",
    );
    expect(screen.queryByRole("button", { name: "충돌 사본만 저장" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "내 변경으로 다시 저장" }));
    await waitFor(() => expect(api.restoreStudioRevision).toHaveBeenCalledTimes(2));
    expect(api.restoreStudioRevision).toHaveBeenNthCalledWith(
      2,
      "artifact-1",
      "revision-old",
      "revision-new-head",
      expect.objectContaining({
        revisionId: "revision-restored-2",
        commandId: "command-restored-2",
        deviceId: "device-web-1",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("keeps the other side and reloads the list when the user chooses keep-theirs", async () => {
    api.restoreStudioRevision.mockRejectedValueOnce(new StudioRevisionConflictError({
      code: "studio_revision_conflict",
      currentRevisionId: "revision-new-head",
    }));
    api.getStudioRevisionConflict.mockResolvedValue({
      ...conflictDetail(),
      changesSinceBase: [],
    });

    render(
      <MemoryRouter initialEntries={["/studio/p/work-1/review?view=versions&artifact=artifact-1"]}>
        <StudioProjectVersionStackPanel projectId="work-1" locale="ko" />
      </MemoryRouter>,
    );

    expect(await screen.findByText("검수 전 상태")).toBeTruthy();
    const listCallsBefore = api.listStudioArtifactRevisions.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "새 체크포인트로 복원" }));
    fireEvent.click(screen.getByRole("button", { name: "복원 확정" }));
    expect(await screen.findByRole("alertdialog", { name: "동시에 편집한 내용이 있어요" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "상대 변경 유지하고 다시 불러오기" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.listStudioArtifactRevisions.mock.calls.length).toBeGreaterThan(listCallsBefore);
    expect(api.restoreStudioRevision).toHaveBeenCalledTimes(1);
  });
});
