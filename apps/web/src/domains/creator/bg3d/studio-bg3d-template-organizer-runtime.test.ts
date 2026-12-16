import { describe, expect, it, vi } from "vitest";

import type { StudioBg3dTemplateOrganizerHost } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import type { StudioBg3dTemplateInstance } from "./studio-bg3d-template-instance";
import {
  runStudioBg3dTemplateOrganizerCommand,
  type StudioBg3dTemplateOrganizerCommandRequest,
} from "./studio-bg3d-template-organizer-runtime";

function instance(id: string, nodeId = `${id}-node`): StudioBg3dTemplateInstance {
  return {
    id,
    sourceKind: "catalog",
    sourceKey: `tpl-${id}`,
    insertionOffset: 0,
    baselineOffset: [0, 0, 0],
    nodes: [{ id: nodeId, ordinal: 0, parentId: null, locked: false }],
    rootNodeIds: [nodeId],
    firstSceneIndex: 0,
    hasDuplicateOrdinals: false,
  };
}

function request(
  session: StudioBg3dModalSession,
  overrides: Partial<StudioBg3dTemplateOrganizerCommandRequest> = {},
): StudioBg3dTemplateOrganizerCommandRequest {
  return {
    command: "delete-all",
    targetInstanceIds: ["confirmed"],
    membershipInstanceIds: ["confirmed"],
    session,
    sceneEpoch: 7,
    ...overrides,
  };
}

describe("Studio BG3D template organizer lazy command fence", () => {
  it("does not let a command from a closed session write into the reopened editor", () => {
    const capturedSession: StudioBg3dModalSession = { epoch: 1 };
    const currentSession: StudioBg3dModalSession = { epoch: 2 };
    const setError = vi.fn();
    const planRemoval = vi.fn();

    runStudioBg3dTemplateOrganizerCommand({
      templateInstances: [instance("confirmed")],
      modalAssetSessionRef: { current: currentSession },
      isModalAssetSessionCurrent: (candidate: StudioBg3dModalSession) => candidate === currentSession,
      ltInsertSceneEpochRef: { current: 7 },
      setError,
      planStudioBg3dSceneEntityRemoval: planRemoval,
    } as unknown as StudioBg3dTemplateOrganizerHost, request(capturedSession));

    expect(planRemoval).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });

  it("fails closed when scene generation changes before the lazy module resolves", () => {
    const session: StudioBg3dModalSession = { epoch: 1 };
    const setError = vi.fn();
    const planRemoval = vi.fn();

    runStudioBg3dTemplateOrganizerCommand({
      templateInstances: [instance("confirmed")],
      modalAssetSessionRef: { current: session },
      isModalAssetSessionCurrent: (candidate: StudioBg3dModalSession) => candidate === session,
      ltInsertSceneEpochRef: { current: 8 },
      setError,
      planStudioBg3dSceneEntityRemoval: planRemoval,
    } as unknown as StudioBg3dTemplateOrganizerHost, request(session));

    expect(planRemoval).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith(expect.stringContaining("변경되어"));
  });

  it("never expands a confirmed delete-all target to a newly added template", () => {
    const session: StudioBg3dModalSession = { epoch: 1 };
    const setError = vi.fn();
    const planRemoval = vi.fn();

    runStudioBg3dTemplateOrganizerCommand({
      templateInstances: [instance("confirmed"), instance("added-after-confirmation")],
      modalAssetSessionRef: { current: session },
      isModalAssetSessionCurrent: (candidate: StudioBg3dModalSession) => candidate === session,
      ltInsertSceneEpochRef: { current: 7 },
      setError,
      planStudioBg3dSceneEntityRemoval: planRemoval,
    } as unknown as StudioBg3dTemplateOrganizerHost, request(session));

    expect(planRemoval).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith(expect.stringContaining("변경되어"));
  });

  it("deletes exactly the click-time targets when the session, scene, and membership still match", () => {
    const session: StudioBg3dModalSession = { epoch: 1 };
    const live = {
      primitives: [{ id: "confirmed-node" }, { id: "ordinary-node" }],
      customModels: [],
      document: {},
    };
    const next = {
      ...live,
      primitives: [{ id: "ordinary-node" }],
    };
    let plannedEntityIds: string[] = [];
    const planRemoval = vi.fn((input: { readonly entityIds: ReadonlySet<string> }) => {
      plannedEntityIds = [...input.entityIds];
      return { ok: true, snapshot: next };
    });
    const commitHistory = vi.fn();
    const commitRemoval = vi.fn();
    const setSelectedIds = vi.fn();

    runStudioBg3dTemplateOrganizerCommand({
      templateInstances: [instance("confirmed", "confirmed-node")],
      modalAssetSessionRef: { current: session },
      isModalAssetSessionCurrent: (candidate: StudioBg3dModalSession) => candidate === session,
      ltInsertSceneEpochRef: { current: 7 },
      templateOrganizationBlockedReason: null,
      physicsRuntimeSourceRef: { current: live },
      planStudioBg3dSceneEntityRemoval: planRemoval,
      createStudioBg3dHistorySnapshot: vi.fn(() => ({ before: true })),
      commitImmediateHistoryTransition: commitHistory,
      commitSceneEntityRemoval: commitRemoval,
      setSelectedIds,
      setIsTransforming: vi.fn(),
      setError: vi.fn(),
    } as unknown as StudioBg3dTemplateOrganizerHost, request(session));

    expect(planRemoval).toHaveBeenCalledTimes(1);
    expect(plannedEntityIds).toEqual(["confirmed-node"]);
    expect(commitHistory).toHaveBeenCalledTimes(1);
    expect(commitRemoval).toHaveBeenCalledWith({ ok: true, snapshot: next });
    expect(setSelectedIds).toHaveBeenCalledTimes(1);
  });
});
