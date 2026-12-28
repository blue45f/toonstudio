// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioVrmCameraPermission } from "./use-studio-vrm-camera-permission";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function permission(state: PermissionState) {
  return Object.assign(new EventTarget(), { state });
}

describe("웹캠 권한 확인", () => {
  it("영상 없이 권한만 읽고 상태 변경과 수동 재확인을 반영한다", async () => {
    const first = permission("denied");
    const next = permission("granted");
    const query = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(next);
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", { permissions: { query }, mediaDevices: { getUserMedia } });
    const notify = vi.fn();
    const { result, unmount } = renderHook(() => useStudioVrmCameraPermission(false, notify));

    await waitFor(() => expect(notify).toHaveBeenCalledWith("denied"));
    expect(query).toHaveBeenCalledWith({ name: "camera" });
    first.state = "prompt";
    first.dispatchEvent(new Event("change"));
    expect(notify).toHaveBeenLastCalledWith("prompt");
    act(() => result.current());
    await waitFor(() => expect(notify).toHaveBeenLastCalledWith("granted"));
    expect(query).toHaveBeenCalledTimes(2);
    first.dispatchEvent(new Event("change"));
    unmount();
    next.dispatchEvent(new Event("change"));
    expect(notify.mock.calls).toEqual([["denied"], ["prompt"], ["granted"]]);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("이전 세션에서 늦게 도착한 응답을 무시하고 구독하지 않는다", async () => {
    const old = permission("denied");
    const subscribe = vi.spyOn(old, "addEventListener");
    const request = Promise.withResolvers<typeof old>();
    const query = vi.fn().mockReturnValueOnce(request.promise).mockResolvedValueOnce(permission("granted"));
    vi.stubGlobal("navigator", { permissions: { query } });
    const notify = vi.fn();
    const { rerender } = renderHook((active) => useStudioVrmCameraPermission(active, notify), { initialProps: false });
    rerender(true);
    await waitFor(() => expect(notify).toHaveBeenCalledWith("granted"));
    request.resolve(old);
    await request.promise;
    expect(subscribe).not.toHaveBeenCalled();
    expect(notify.mock.calls).toEqual([["granted"]]);
  });

  it.each([
    ["권한 조회가 없는 환경", {}],
    ["카메라 권한 조회만 실패한 환경", { permissions: { query: async () => { throw new TypeError("camera"); } } }],
  ])("%s에서는 접근 차단으로 단정하지 않는다", async (_, browser) => {
    vi.stubGlobal("navigator", browser);
    const notify = vi.fn();
    renderHook(() => useStudioVrmCameraPermission(false, notify));
    await waitFor(() => expect(notify.mock.calls).toEqual([["unsupported"]]));
  });
});
