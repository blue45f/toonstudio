// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { useCharacterPlatformWorkbench } from "../ui/use-character-platform-workbench";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import type { PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { applyWardrobeItemSelection } from "../../vrm/studio-vrm-wardrobe";

import { CharacterReferenceCombination } from "./CharacterReferenceCombination";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";
import { useCharacterShaperBinding } from "./useCharacterSculptBinding";

import type { ReferenceDimensionRecommendation } from "./character-sculpt-reference-recommend";
import type { WardrobeEquip, WardrobeSlot, WardrobeState } from "../../vrm/studio-vrm-wardrobe";

const rows = vi.hoisted(() => new Map<string, string>());
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { rows.delete(`${namespace}/${key}`); },
  }) }),
}));

afterEach(() => { cleanup(); rows.clear(); });

function useCharacter() {
  const vrm = useMemo(() => createAuthoringPoseVrm(), []);
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [wardrobeState, setWardrobeState] = useState<WardrobeState>({});
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
  const [activeExpressionId, setActiveExpressionId] = useState("");
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [customBones, setCustomBones] = useState<PoseBoneMap>({});
  const [customYOffset, setCustomYOffset] = useState(0);
  const [bodyRotation, setBodyRotation] = useState(0);
  const [poseTranslations, setPoseTranslations] = useState(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
  const host = vrmPoserHostFixture({
    customBones, setCustomBones, customYOffset, setCustomYOffset, bodyRotation, setBodyRotation, poseTranslations, setPoseTranslations,
    activeModelId: "illustration", status: "ready", vrm, avatarForgeState, handleAvatarForgeChange,
    customColors, setCustomColors, transparentBackground, setTransparentBackground,
    expressionWeights, setExpressionWeights, activeExpressionId, setActiveExpressionId,
    wardrobeMetrics: {}, wardrobeState, setWardrobeState,
    equipWardrobeItem: (slot: WardrobeSlot, item: string | null) =>
      setWardrobeState((current) => applyWardrobeItemSelection(current, slot, item)),
    updateWardrobeEquip: (slot: WardrobeSlot, patch: Partial<WardrobeEquip>) =>
      setWardrobeState((current) => {
        const equip = current[slot];
        return equip ? { ...current, [slot]: { ...equip, ...patch } } : current;
      }),
  });
  const runtime = useCharacterShaperBinding(host, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(host, runtime, { documentAuthority: true });
  return { host, runtime, workbench, binding: workbench.binding };
}

function suggestion(dimension: ReferenceDimensionRecommendation["dimension"], name: string): ReferenceDimensionRecommendation {
  const entry = findCharacterSlotEntry(`${dimension}:${name}`);
  if (!entry) throw new Error(`추천 프리셋 누락 ${name}`);
  return { entry, dimension, confidence: "high", evidenceColor: null, reason: entry.hint };
}

it("설정화 네 부위를 원고에서 한 번에 적용하고 실행 취소와 다시 실행에도 함께 복원한다", async () => {
  const hook = renderHook(useCharacter);
  const current = () => hook.result.current;
  const ready = () => waitFor(() => {
    expect(current().workbench.authoring.hydrated).toBe(true);
    expect(current().workbench.hostRuntime.error).toBeNull();
    expect(current().workbench.hostRuntime.pending).toBe(false);
    expect(current().binding.busyReason).toBeNull();
  });
  await ready();
  const snapshotDocument = () => current().workbench.authoring.snapshot.document;
  const before = snapshotDocument();
  const result = {
    ok: true as const, coverage: 0.45,
    dimensions: [suggestion("body", "runway-9"), suggestion("hair", "bob"), suggestion("top", "tshirt"), suggestion("bottom", "shorts")],
  };
  render(<CharacterReferenceCombination
    binding={current().binding} result={result} blockedReason={null} onClose={vi.fn()}
    applyAllLabel="조합 전체 적용" applyOneLabel="이 프리셋 적용" browseLabel="프리셋 직접 고르기"
  />);
  fireEvent.click(screen.getByRole("button", { name: "조합 전체 적용" }));
  await ready();
  const after = snapshotDocument();
  for (const { dimension, entry } of result.dimensions) expect(after.recipe.slots[dimension]?.entryId).toBe(entry.id);
  expect(current().binding.history.length).toBe(1);
  expect(current().runtime.history.length).toBe(0);
  expect(current().host.avatarForgeState.hair.style).toBe("bob");
  expect(current().host.wardrobeState).toMatchObject({ top: { itemId: "tshirt" }, bottom: { itemId: "shorts" } });
  act(() => current().binding.undo());
  await ready();
  expect(snapshotDocument().recipe).toEqual(before.recipe);
  expect(snapshotDocument().look).toEqual(before.look);
  expect(current().host.avatarForgeState.hair.style).toBe("none");
  expect(current().host.wardrobeState.top).toBeUndefined();
  expect(current().host.wardrobeState.bottom).toBeUndefined();
  act(() => current().binding.redo());
  await ready();
  expect(snapshotDocument().recipe).toEqual(after.recipe);
  expect(snapshotDocument().look).toEqual(after.look);
  expect(current().binding.history.length).toBe(1);
  expect(current().runtime.history.length).toBe(0);
  expect(current().host.avatarForgeState.hair.style).toBe("bob");
  expect(current().host.wardrobeState).toMatchObject({ top: { itemId: "tshirt" }, bottom: { itemId: "shorts" } });
});
