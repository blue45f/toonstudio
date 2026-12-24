// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { materialUsageStats, recordMaterialUseInStorage } from "../workspace/material-usage";
import { recordStudioAssetUse, recordStudioLocalAssetUse, useStudioAssetUsage } from "./asset-usage";

import type { StudioAsset } from "./asset-library";

import { persistSession } from "@/domains/auth/public/session/auth-session-state";

const asset = (id: string, kind?: string): StudioAsset =>
  ({ id, name: id, dataUrl: `data:image/png;base64,${btoa(id)}`, width: 8, height: 8, createdAt: 1, ...(kind ? { kind } : {}) });
const signIn = (id: string | null) => {
  act(() => persistSession(id ? { user: { id, name: id, email: null, image: null, role: "creator" }, token: null } : null));
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  signIn(null);
  window.localStorage.clear();
});

describe("소재를 원고에 넣은 기록", () => {
  it("넣은 그림이 내 소재일 때만 남기고, 3D 소재는 종류를 함께 적는다", () => {
    const { result } = renderHook(() => useStudioAssetUsage());
    act(() => {
      recordStudioLocalAssetUse([asset("cat"), asset("room", "bg3d")], asset("room").dataUrl);
      recordStudioLocalAssetUse([asset("cat")], "data:image/png;base64,b3RoZXI=");
    });
    expect(result.current.events.map(({ materialId, kind }) => [materialId, kind])).toEqual([["local:room", "3d"]]);
  });

  it("계정마다 따로 남기고, 계정이 바뀌면 그 계정의 기록을 보여 준다", () => {
    const { result } = renderHook(() => useStudioAssetUsage());
    act(() => recordStudioAssetUse("local", "guest-cat"));
    signIn("writer-1");
    expect(result.current.events).toEqual([]);
    act(() => recordStudioAssetUse("community", "shared-cat"));
    expect(result.current.events.map(({ materialId }) => materialId)).toEqual(["community:shared-cat"]);
    signIn(null);
    expect(result.current.events.map(({ materialId }) => materialId)).toEqual(["local:guest-cat"]);
  });

  it("창을 닫아 둔 동안 다른 탭에서 넣은 것도 다시 열면 보이고, 새로 넣어도 덮지 않는다", () => {
    const first = renderHook(() => useStudioAssetUsage());
    act(() => recordStudioAssetUse("local", "here"));
    first.unmount();
    recordMaterialUseInStorage(window.localStorage, null, "local:elsewhere", "image");
    const second = renderHook(() => useStudioAssetUsage());
    expect([...materialUsageStats(second.result.current).keys()]).toEqual(["local:here", "local:elsewhere"]);
    recordMaterialUseInStorage(window.localStorage, null, "local:later", "image");
    act(() => recordStudioAssetUse("local", "here"));
    expect(second.result.current.events.map(({ materialId }) => materialId))
      .toEqual(["local:here", "local:elsewhere", "local:later", "local:here"]);
  });

  it("브라우저가 저장소를 막아도 이 탭에서는 기억한다", () => {
    signIn("writer-without-storage");
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    recordStudioAssetUse("local", "cat");
    recordStudioAssetUse("local", "room");
    const { result } = renderHook(() => useStudioAssetUsage());
    expect(result.current.events.map(({ materialId }) => materialId)).toEqual(["local:cat", "local:room"]);
  });
});
