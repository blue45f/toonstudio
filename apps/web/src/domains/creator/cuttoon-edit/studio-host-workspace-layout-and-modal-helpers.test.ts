import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioAssetFavoriteId,
  normalizeStudioAssetFavoriteState,
} from "../assets/asset-favorites";
import {
  runCommitStudioAssetFavoriteState,
  studioBrushCatalogFitsScreen,
  studioBrushCatalogOpensAsSheet,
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

  it.each([
    ["폰은 시트", { isMobile: true, isTablet: false, mobileSheet: null }, true],
    ["그리기 설정 시트를 연 폰도 시트", { isMobile: true, isTablet: false, mobileSheet: "draw" }, true],
    ["작업 패널이 옆에 붙은 태블릿은 창", { isMobile: true, isTablet: true, mobileSheet: null }, false],
    ["작업 패널을 시트로 연 태블릿은 시트", { isMobile: true, isTablet: true, mobileSheet: "props" }, true],
    ["데스크톱은 창", { isMobile: false, isTablet: false, mobileSheet: null }, false],
  ] as const)("브러시 라이브러리를 여는 모양: %s", (_screen, input, asSheet) => {
    expect(studioBrushCatalogOpensAsSheet(input)).toBe(asSheet);
  });

  describe("브러시 라이브러리를 지금 화면에 둘 수 있는지", () => {
    const desktop = { isMobile: false, isTablet: false };
    const tablet = { isMobile: true, isTablet: true };
    const phone = { isMobile: true, isTablet: false };

    it("떠 있는 창은 데스크톱과 태블릿에서 그리기 도구를 쓰는 동안 열어 둔다", () => {
      for (const screen of [desktop, tablet]) {
        expect(studioBrushCatalogFitsScreen({ placement: "desktop-dock", tool: "draw", mobileSheet: null, ...screen })).toBe(true);
        expect(studioBrushCatalogFitsScreen({ placement: "desktop-dock", tool: "select", mobileSheet: null, ...screen })).toBe(false);
      }
    });

    it("떠 있는 창은 폰에서 닫는다", () => {
      expect(studioBrushCatalogFitsScreen({ placement: "desktop-dock", tool: "draw", mobileSheet: null, ...phone })).toBe(false);
    });

    it("시트는 1024px 미만에서 그리기 설정 시트가 열린 동안만 둔다", () => {
      for (const screen of [phone, tablet]) {
        expect(studioBrushCatalogFitsScreen({ placement: "mobile-sheet", tool: "draw", mobileSheet: "draw", ...screen })).toBe(true);
        expect(studioBrushCatalogFitsScreen({ placement: "mobile-sheet", tool: "draw", mobileSheet: null, ...screen })).toBe(false);
      }
      expect(studioBrushCatalogFitsScreen({ placement: "mobile-sheet", tool: "draw", mobileSheet: "draw", ...desktop })).toBe(false);
    });
  });
});
