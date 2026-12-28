/**
 * Costume, wardrobe, and spring-bone physics action handlers extracted from
 * `useStudioVrmPoserRuntimeE.ts`. Contains zero status-i18n keys.
 */

import type { CostumeSlot, CostumeState } from "./studio-vrm-costume";
import { applyStudioVrmCostumeState } from "./studio-vrm-costume-runtime";
import {
  DEFAULT_VRM_PHYSICS,
  applyVrmSpringBonePhysics,
  parseVrmPhysicsSettings,
  settleVrmPhysics,
  type VrmPhysicsSettings,
} from "./studio-vrm-physics";
import {
  WARDROBE_SLOTS,
  applyWardrobeItemSelection,
  applyWardrobeSet,
  mergeWardrobeCostumeVisibility,
  selectableWardrobeSetById,
  type WardrobeEquip,
  type WardrobeSlot,
  type WardrobeState,
} from "./studio-vrm-wardrobe";
import type {
  StudioVrmWardrobeCaptureSync,
  StudioVrmWardrobeSurfaceReceipt,
} from "./StudioVrmWardrobePropsProjection";
import type { StudioVrmPoserAfterPoseEdit } from "./StudioVrmPoserHost";

export function createStudioVrmPoserCostumeWardrobeActions(h: StudioVrmPoserAfterPoseEdit) {
  const {
    isCapturing,
    avatarForgeState,
    costumeState,
    setCostumeState,
    costumeMeshes,
    setSelectedCostumeKey,
    wardrobeState,
    setWardrobeState,
    setWardrobeSurfaceReceipts,
    wardrobeAutoHide,
    setWardrobeAutoHide,
    wardrobeFitReport,
    vrmPhysics,
    setVrmPhysics,
    physicsPreview,
    setPhysicsPreview,
    vrmRef,
    texturePaintRuntimeRef,
    wardrobeMutationBlockedRef,
    wardrobeXpbdCaptureSyncRef,
  } = h;

  function updateCostume(next: CostumeState) {
    setCostumeState(next);
    applyStudioVrmCostumeState(
      costumeMeshes,
      mergeWardrobeCostumeVisibility(next, wardrobeState, costumeMeshes, wardrobeAutoHide),
    );
    texturePaintRuntimeRef.current?.refreshMaterialBindings();
  }

  function isCostumeAutoHidden(key: string): boolean {
    if (!wardrobeAutoHide || costumeState.hidden.includes(key)) return false;
    return mergeWardrobeCostumeVisibility(
      { hidden: [], recolor: {} },
      wardrobeState,
      costumeMeshes,
      true,
    ).hidden.includes(key);
  }

  function toggleCostumeMesh(key: string) {
    const hidden = costumeState.hidden.includes(key)
      ? costumeState.hidden.filter((k: string) => k !== key)
      : [...costumeState.hidden, key];
    updateCostume({ ...costumeState, hidden });
  }

  function recolorCostumeMesh(key: string, hex: string | null) {
    const recolor = { ...costumeState.recolor };
    if (hex) recolor[key] = hex.toLowerCase();
    else delete recolor[key];
    updateCostume({ ...costumeState, recolor });
  }

  function recolorCostumeSlot(slot: CostumeSlot, hex: string) {
    const recolor = { ...costumeState.recolor };
    for (const entry of costumeMeshes) {
      if (entry.slot === slot) recolor[entry.key] = hex.toLowerCase();
    }
    updateCostume({ ...costumeState, recolor });
  }

  function resetCostume() {
    updateCostume({ hidden: [], recolor: {} });
    setSelectedCostumeKey(null);
  }

  /* ── 실장착 워드로브 핸들러 ─────────────────────────────────────── */
  function equipWardrobeItem(slot: WardrobeSlot, itemId: string | null) {
    if (wardrobeMutationBlockedRef.current || isCapturing) return;
    setWardrobeState((current: WardrobeState) => applyWardrobeItemSelection(current, slot, itemId));
  }

  function updateWardrobeEquip(slot: WardrobeSlot, patch: Partial<WardrobeEquip>) {
    if (wardrobeMutationBlockedRef.current || isCapturing) return;
    setWardrobeState((prev: WardrobeState) => {
      const current = prev[slot];
      if (!current) return prev;
      return { ...prev, [slot]: { ...current, ...patch } };
    });
  }

  function handleWardrobeSurfaceReceipt(
    slot: WardrobeSlot,
    receipt: StudioVrmWardrobeSurfaceReceipt | null,
  ) {
    setWardrobeSurfaceReceipts((current: Partial<Record<WardrobeSlot, StudioVrmWardrobeSurfaceReceipt>>) => {
      if (!receipt) {
        if (!current[slot]) return current;
        const next = { ...current };
        delete next[slot];
        return next;
      }
      const previous = current[slot];
      if (previous?.signature === receipt.signature && previous.mode === receipt.mode) return current;
      return { ...current, [slot]: receipt };
    });
  }

  function handleWardrobeXpbdCaptureSyncChange(
    slot: WardrobeSlot,
    sync: StudioVrmWardrobeCaptureSync,
    active: boolean,
  ) {
    if (active) wardrobeXpbdCaptureSyncRef.current.set(slot, sync);
    else if (wardrobeXpbdCaptureSyncRef.current.get(slot) === sync) {
      wardrobeXpbdCaptureSyncRef.current.delete(slot);
    }
  }

  function equipWardrobeSetById(setId: string) {
    if (wardrobeMutationBlockedRef.current || isCapturing) return;
    const set = selectableWardrobeSetById(setId);
    if (!set) return;
    const nextState = applyWardrobeSet(set);
    setWardrobeState(nextState);
  }

  function clearWardrobe() {
    if (wardrobeMutationBlockedRef.current || isCapturing) return;
    setWardrobeState({});
  }

  function applyWardrobeFitSuggestions() {
    if (wardrobeMutationBlockedRef.current || isCapturing) return;
    setWardrobeState((current: WardrobeState) => {
      const next: WardrobeState = { ...current };
      for (const slot of WARDROBE_SLOTS) {
        const equip = current[slot];
        const fit = wardrobeFitReport.slots[slot];
        if (!equip || !fit) continue;
        next[slot] = { ...equip, fit: fit.suggestedFit, fitMode: "manual" };
      }
      return next;
    });
  }

  function toggleWardrobeAutoHide() {
    if (wardrobeMutationBlockedRef.current || isCapturing) return;
    setWardrobeAutoHide((current: boolean) => !current);
  }

  /* ── 물리(스프링본) 핸들러 ──────────────────────────────────────── */
  function applyPhysics(settings: VrmPhysicsSettings, settle = true) {
    const current = vrmRef.current;
    if (!current) return;
    const applied = applyVrmSpringBonePhysics(current, settings, avatarForgeState.hair);
    if (settle && applied > 0) settleVrmPhysics(current);
  }

  function updatePhysics(patch: Partial<VrmPhysicsSettings>) {
    const next = parseVrmPhysicsSettings({ ...vrmPhysics, ...patch });
    setVrmPhysics(next);
    applyPhysics(next, !physicsPreview);
  }

  const resettlePhysics = () => applyPhysics(vrmPhysics);

  function resetPhysics() {
    setVrmPhysics(DEFAULT_VRM_PHYSICS);
    setPhysicsPreview(false);
    applyPhysics(DEFAULT_VRM_PHYSICS);
  }

  return {
    updateCostume,
    isCostumeAutoHidden,
    toggleCostumeMesh,
    recolorCostumeMesh,
    recolorCostumeSlot,
    resetCostume,
    equipWardrobeItem,
    updateWardrobeEquip,
    handleWardrobeSurfaceReceipt,
    handleWardrobeXpbdCaptureSyncChange,
    equipWardrobeSetById,
    clearWardrobe,
    applyWardrobeFitSuggestions,
    toggleWardrobeAutoHide,
    updatePhysics,
    resettlePhysics,
    resetPhysics,
  };
}
