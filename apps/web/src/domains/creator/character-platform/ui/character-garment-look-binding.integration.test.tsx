// @vitest-environment jsdom
import { useMemo, useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { applyWardrobeItemSelection } from "../../vrm/studio-vrm-wardrobe";
import { applyWardrobeRegionStyle } from "../../vrm/studio-vrm-wardrobe-regions";
import { projectCharacterGarmentLook } from "../application/character-garment-look-plan";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

import type { CostumeState } from "../../vrm/studio-vrm-costume";
import type { WardrobeEquip, WardrobeSlot, WardrobeState } from "../../vrm/studio-vrm-wardrobe";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
  }) }),
}));

/** 문서 권한 모드(기본 셰이퍼)의 최소 호스트 — 워드로브 · 원본 의상 상태만 실제로 가진다. */
function useFixture() {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [wardrobeState, setWardrobeState] = useState<WardrobeState>(() => applyWardrobeItemSelection({}, "outer", "blazer"));
  const [costumeState, updateCostume] = useState<CostumeState>({ hidden: [], recolor: {} });
  const vrm = useMemo(() => { const scene = new Group(); scene.name = "garment-look"; return { scene }; }, []);
  const h = vrmPoserHostFixture({ activeModelId: "garment-look", status: "ready", vrm, customColors, setCustomColors,
    transparentBackground, setTransparentBackground, avatarForgeState, handleAvatarForgeChange,
    wardrobeMetrics: {}, wardrobeState, setWardrobeState, costumeState, updateCostume, costumeMeshes: [],
    equipWardrobeItem: (slot: WardrobeSlot, itemId: string | null) => setWardrobeState((current) => applyWardrobeItemSelection(current, slot, itemId)),
    updateWardrobeEquip: (slot: WardrobeSlot, patch: Partial<WardrobeEquip>) => setWardrobeState((current) => {
      const equip = current[slot];
      return equip ? { ...current, [slot]: { ...equip, ...patch } } : current;
    }),
  });
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
  return { workbench, binding: workbench.binding, h };
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("G09 부위별 색 · 무늬 — 문서 권한 모드", () => {
  it("부위 값을 저작 문서에 한 단계로 확정하고, 호스트 재생 · 실행 취소 · 다시 실행이 같은 값을 오간다", async () => {
    const hook = renderHook(useFixture);
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    expect(hook.result.current.binding.commitGarmentLook).toBeTypeOf("function");

    const edited = applyWardrobeRegionStyle(hook.result.current.h.wardrobeState, { slot: "outer", region: "collar" }, { color: "#b91c1c" });
    const look = projectCharacterGarmentLook(edited, hook.result.current.h.costumeState);
    const before = hook.result.current.binding.history.length;
    act(() => {
      const result = hook.result.current.binding.commitGarmentLook?.(look, "부위 색: 깃");
      expect(result?.ok).toBe(true);
      // 문서가 먼저 바뀌고, 호스트는 문서를 재생해 따라온다.
      expect(hook.result.current.workbench.authoring.authority.getSnapshot().document.look.garments?.slots.outer?.regions.collar).toEqual({ color: "#b91c1c" });
    });
    await waitFor(() => expect(hook.result.current.h.wardrobeState.outer?.regions?.collar).toEqual({ color: "#b91c1c" }));
    expect(hook.result.current.binding.history.length).toBe(before + 1);

    // 다른 문서 편집(색)이 끼어들어도 호스트의 부위 값을 지우지 않는다.
    act(() => hook.result.current.binding.commitColor("skin", "#123456"));
    await waitFor(() => expect(hook.result.current.h.customColors.body).toBe("#123456"));
    expect(hook.result.current.h.wardrobeState.outer?.regions?.collar).toEqual({ color: "#b91c1c" });

    act(() => hook.result.current.binding.undo());
    act(() => hook.result.current.binding.undo());
    await waitFor(() => expect(hook.result.current.h.wardrobeState.outer?.regions).toBeUndefined());
    act(() => hook.result.current.binding.redo());
    await waitFor(() => expect(hook.result.current.h.wardrobeState.outer?.regions?.collar).toEqual({ color: "#b91c1c" }));
  });
});
