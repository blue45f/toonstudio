import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioAssetFavoriteId,
  normalizeStudioAssetFavoriteState,
} from "../assets/asset-favorites";
import {
  runCommitStudioAssetFavoriteState,
  type StudioHostAssetFavoriteWorkspace,
} from "./studio-host-workspace-layout-and-modal-helpers";

const saveAssetFavoritesMock = vi.fn();

vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  acquireProductStudioUiPreferencesRepository: async () => ({
    saveAssetFavorites: saveAssetFavoritesMock,
  }),
}));

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await Promise.resolve();
  }
}

describe("studio-host-workspace-layout-and-modal-helpers", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("ignores stale saveAssetFavorites rejections when a newer commit supersedes them", async () => {
    const firstWrite = Promise.withResolvers<void>();
    const secondWrite = Promise.withResolvers<void>();
    saveAssetFavoritesMock
      .mockReturnValueOnce(firstWrite.promise)
      .mockReturnValueOnce(secondWrite.promise);

    const revisionRef = { current: 0 };
    const workspaceRef: { current: StudioHostAssetFavoriteWorkspace } = {
      current: { userId: "user-1", state: normalizeStudioAssetFavoriteState(undefined) },
    };
    const setAssetFavoriteWorkspace = vi.fn();
    const setAppSettingsPersistenceState = vi.fn();
    const firstState = normalizeStudioAssetFavoriteState({
      version: 1,
      ids: [createStudioAssetFavoriteId("local", "asset-1")],
    });
    const secondState = normalizeStudioAssetFavoriteState({
      version: 1,
      ids: [createStudioAssetFavoriteId("local", "asset-2")],
    });

    runCommitStudioAssetFavoriteState({
      studioAuthUserId: "user-1",
      state: firstState,
      assetFavoriteUserRevisionRef: revisionRef,
      assetFavoriteWorkspaceRef: workspaceRef,
      setAssetFavoriteWorkspace,
      setAppSettingsPersistenceState,
    });
    expect(revisionRef.current).toBe(1);
    runCommitStudioAssetFavoriteState({
      studioAuthUserId: "user-1",
      state: secondState,
      assetFavoriteUserRevisionRef: revisionRef,
      assetFavoriteWorkspaceRef: workspaceRef,
      setAssetFavoriteWorkspace,
      setAppSettingsPersistenceState,
    });
    expect(revisionRef.current).toBe(2);

    await flushMicrotasks();
    firstWrite.reject(new Error("stale disk failure"));
    await flushMicrotasks();
    expect(setAppSettingsPersistenceState).not.toHaveBeenCalled();

    secondWrite.resolve();
    await flushMicrotasks();
    expect(setAppSettingsPersistenceState).not.toHaveBeenCalled();
  });

  it("marks persistence as session-only when the latest commit rejects", async () => {
    const failingWrite = Promise.withResolvers<void>();
    saveAssetFavoritesMock.mockReturnValueOnce(failingWrite.promise);

    const revisionRef = { current: 0 };
    const workspaceRef: { current: StudioHostAssetFavoriteWorkspace } = {
      current: { userId: "user-1", state: normalizeStudioAssetFavoriteState(undefined) },
    };
    const setAssetFavoriteWorkspace = vi.fn();
    const setAppSettingsPersistenceState = vi.fn();
    const nextState = normalizeStudioAssetFavoriteState({
      version: 1,
      ids: [createStudioAssetFavoriteId("local", "asset-3")],
    });

    runCommitStudioAssetFavoriteState({
      studioAuthUserId: "user-1",
      state: nextState,
      assetFavoriteUserRevisionRef: revisionRef,
      assetFavoriteWorkspaceRef: workspaceRef,
      setAssetFavoriteWorkspace,
      setAppSettingsPersistenceState,
    });

    await flushMicrotasks();
    failingWrite.reject(new Error("opfs unavailable"));
    await flushMicrotasks();
    expect(setAppSettingsPersistenceState).toHaveBeenCalledTimes(1);
    expect(setAppSettingsPersistenceState).toHaveBeenCalledWith("session-only");
  });

  it("ignores stale rejection after owner switch resets revision", async () => {
    const failingWrite = Promise.withResolvers<void>();
    saveAssetFavoritesMock.mockReturnValueOnce(failingWrite.promise);

    const revisionRef = { current: 0 };
    const workspaceRef: { current: StudioHostAssetFavoriteWorkspace } = {
      current: { userId: "user-1", state: normalizeStudioAssetFavoriteState(undefined) },
    };
    const setAssetFavoriteWorkspace = vi.fn();
    const setAppSettingsPersistenceState = vi.fn();
    const nextState = normalizeStudioAssetFavoriteState({
      version: 1,
      ids: [createStudioAssetFavoriteId("local", "asset-4")],
    });

    runCommitStudioAssetFavoriteState({
      studioAuthUserId: "user-1",
      state: nextState,
      assetFavoriteUserRevisionRef: revisionRef,
      assetFavoriteWorkspaceRef: workspaceRef,
      setAssetFavoriteWorkspace,
      setAppSettingsPersistenceState,
    });
    revisionRef.current = 0;

    await flushMicrotasks();
    failingWrite.reject(new Error("previous owner failure"));
    await flushMicrotasks();
    expect(setAppSettingsPersistenceState).not.toHaveBeenCalled();
  });
});
