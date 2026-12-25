// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioLiveCollaborationContextValue } from "../../live/studio-live-collaboration-context";
import { resolveStudioVirtualBuiltinWorld } from "../studio-virtual-space-campus-world";
import {
  DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION,
  studioVirtualDecorationPreset,
} from "../studio-virtual-space-customization";
import { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import { studioVirtualSpaceState } from "../studio-virtual-space-model";
import { createStudioVirtualSpaceInitialSnapshot } from "../studio-virtual-space-page-helpers";
import type { StudioVirtualSpacePresenceController, StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence";
import { studioVirtualSpacePositionScope, studioVirtualSpacePositionStorageKey } from "../studio-virtual-space-session-position";
import { useVirtualSpaceWorldRuntime, type UseVirtualSpaceWorldRuntimeInput } from "./use-virtual-space-world-runtime";

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

const EMPTY_LIVE = {
  availability: "unavailable",
  mode: "local",
  room: null,
} as unknown as StudioLiveCollaborationContextValue;

const STABLE_DECORATIONS = studioVirtualDecorationPreset("minimal");
const STABLE_BT = (ko: string) => ko;

function useRuntimeHarness({
  placeId,
  scope,
  engineBridge,
  navigate,
}: {
  readonly placeId: string;
  readonly scope: string;
  readonly engineBridge: StudioVirtualSpaceEngineBridge;
  readonly navigate: UseVirtualSpaceWorldRuntimeInput["navigate"];
}) {
  const builtin = useMemo(() => resolveStudioVirtualBuiltinWorld(placeId, true), [placeId]);
  const positionScope = useMemo(
    () => studioVirtualSpacePositionScope("proj-1", false, builtin.positionPlaceId),
    [builtin.positionPlaceId],
  );
  const positionScopeKey = studioVirtualSpacePositionStorageKey(positionScope);
  const [snapshot, setSnapshot] = useState<StudioVirtualSpaceSnapshot>(() =>
    createStudioVirtualSpaceInitialSnapshot(studioVirtualSpaceState({ x: 480, y: 540 }, "down", "available", false, 0)),
  );
  const selfRef = useRef(snapshot.self);
  const controllerRef = useRef<StudioVirtualSpacePresenceController | null>(null);
  const [moveDestination, setMoveDestination] = useState<{ readonly x: number; readonly y: number } | null>(null);

  const writeSelfRef = useCallback((next: StudioVirtualSpaceSnapshot["self"]) => {
    selfRef.current = next;
  }, []);
  const writeControllerRef = useCallback((next: StudioVirtualSpacePresenceController | null) => {
    controllerRef.current = next;
  }, []);
  const noop = useCallback(() => undefined, []);

  return useVirtualSpaceWorldRuntime({
    projectId: "proj-1",
    personal: true,
    signedIn: false,
    authoringMode: false,
    currentSessionReady: true,
    builtin,
    builtinPlaceWorld: true,
    selectedPlaceId: placeId,
    explicitPlace: true,
    resumeRequested: false,
    publishedWorld: null,
    activeWorldScope: builtin.worldScope,
    sharedWorldAllowed: true,
    positionScope,
    positionScopeKey,
    officeNavigationScope: scope,
    fallbackIdentity: "self-1",
    startLocation: "lobby",
    guestSpawn: null,
    live: EMPTY_LIVE,
    connectivityMode: "local",
    connectivityServerAvailable: false,
    decorations: STABLE_DECORATIONS,
    characterCustomization: DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION,
    avatarIndex: 0,
    setAvatarIndex: noop,
    persistAvatarChoice: noop,
    activity: "available",
    snapshot,
    setSnapshot,
    selfRef,
    writeSelfRef,
    controllerRef,
    writeControllerRef,
    engineBridge,
    writeLocalPoseRef: noop,
    clearLocalReactionTimer: noop,
    setFollowingPeer: noop,
    setFollowingPeerId: noop,
    cancelSlotsAndApproach: noop,
    markMoved: noop,
    setPanel: noop,
    setMapOpen: noop,
    moveDestination,
    setMoveDestination,
    engineReportsDestination: true,
    selectedPeerId: null,
    socialFocused: false,
    cancelFollowing: noop,
    locationPathname: "/studio/space",
    locationSearch: `?place=${placeId}`,
    navigate,
    notify: noop,
    bt: STABLE_BT,
  });
}

describe("useVirtualSpaceWorldRuntime cross-world arrival", () => {
  it("다른 장소 방으로 이동 요청 후 새 월드가 worldReady가 되면 도착 좌표를 해석해 queuePathTo를 1회 호출하고 pendingArrival을 비운다", async () => {
    const engineBridge = new StudioVirtualSpaceEngineBridge();
    const requestMoveSpy = vi.spyOn(engineBridge, "requestMove");
    const navigate = vi.fn<UseVirtualSpaceWorldRuntimeInput["navigate"]>();
    const targetPoint = { x: 182, y: 422 };

    const { result, rerender } = renderHook(
      ({ placeId, scope }: { readonly placeId: string; readonly scope: string }) =>
        useRuntimeHarness({ placeId, scope, engineBridge, navigate }),
      { initialProps: { placeId: "toon-hq", scope: "scope-a" } },
    );

    await waitFor(() => expect(result.current.worldReady).toBe(true));
    requestMoveSpy.mockClear();

    // 현재 skyport에서 personal-atelier의 드로잉 책상 좌표로 크로스 월드 이동 요청
    act(() => {
      result.current.moveToRoomOrPlace("drawing", targetPoint);
    });

    expect(navigate).toHaveBeenCalledWith({
      pathname: "/studio/space",
      search: expect.stringContaining("place=personal-atelier"),
    });
    expect(requestMoveSpy).not.toHaveBeenCalled();

    // 라우터가 personal-atelier로 전환되면 새 월드가 로드된 뒤 pendingArrival이 소비되어 경로 이동을 요청한다.
    rerender({ placeId: "personal-atelier", scope: "scope-a" });
    await waitFor(() => expect(result.current.worldReady).toBe(true));
    await waitFor(() => expect(requestMoveSpy).toHaveBeenCalledTimes(1));
    expect(requestMoveSpy).toHaveBeenCalledWith(expect.objectContaining(targetPoint), undefined);

    // 이후 같은 장소로 리렌더되어도 pendingArrival이 비워져 중복 이동하지 않는다.
    requestMoveSpy.mockClear();
    rerender({ placeId: "personal-atelier", scope: "scope-a" });
    expect(requestMoveSpy).not.toHaveBeenCalled();
  });

  it("본사(toon-hq)에서 walkToPersonalDesk를 호출하면 출발 월드 좌표가 아니라 도착 캠퍼스 personal-atelier 책상 좌표로 이동한다", async () => {
    const engineBridge = new StudioVirtualSpaceEngineBridge();
    const requestMoveSpy = vi.spyOn(engineBridge, "requestMove");
    const navigate = vi.fn<UseVirtualSpaceWorldRuntimeInput["navigate"]>();

    const { result, rerender } = renderHook(
      ({ placeId, scope }: { readonly placeId: string; readonly scope: string }) =>
        useRuntimeHarness({ placeId, scope, engineBridge, navigate }),
      { initialProps: { placeId: "toon-hq", scope: "scope-a" } },
    );

    await waitFor(() => expect(result.current.worldReady).toBe(true));
    requestMoveSpy.mockClear();

    act(() => {
      result.current.walkToPersonalDesk();
    });
    expect(navigate).toHaveBeenCalledWith({
      pathname: "/studio/space",
      search: expect.stringContaining("place=personal-atelier"),
    });

    rerender({ placeId: "personal-atelier", scope: "scope-a" });
    await waitFor(() => expect(result.current.worldReady).toBe(true));
    await waitFor(() => expect(requestMoveSpy).toHaveBeenCalledTimes(1));
    const movedPoint = requestMoveSpy.mock.calls[0]?.[0] as { x: number; y: number } | undefined;
    expect(movedPoint).toBeDefined();
    // personal-atelier 구역(x: 896..1536, y: 128..704) 내부 책상 좌표여야 하며 skyport 로비(x=182)로 벗어나면 안 된다.
    expect(movedPoint!.x).toBeGreaterThanOrEqual(896);
    expect(movedPoint!.x).toBeLessThanOrEqual(1536);
  });

  it("도착 전에 officeNavigationScope가 바뀌면 대기 중이던 pendingArrival을 폐기해 잘못된 공간으로 이동하지 않는다", async () => {
    const engineBridge = new StudioVirtualSpaceEngineBridge();
    const requestMoveSpy = vi.spyOn(engineBridge, "requestMove");
    const navigate = vi.fn<UseVirtualSpaceWorldRuntimeInput["navigate"]>();

    const { result, rerender } = renderHook(
      ({ placeId, scope }: { readonly placeId: string; readonly scope: string }) =>
        useRuntimeHarness({ placeId, scope, engineBridge, navigate }),
      { initialProps: { placeId: "toon-hq", scope: "scope-a" } },
    );

    await waitFor(() => expect(result.current.worldReady).toBe(true));
    requestMoveSpy.mockClear();

    act(() => {
      result.current.moveToRoomOrPlace("drawing", { x: 182, y: 422 });
    });

    rerender({ placeId: "personal-atelier", scope: "scope-b" });
    await waitFor(() => expect(result.current.worldReady).toBe(true));
    expect(requestMoveSpy).not.toHaveBeenCalled();
  });
});
