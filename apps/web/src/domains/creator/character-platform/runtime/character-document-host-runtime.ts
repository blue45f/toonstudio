import { CHARACTER_BODY_LAYER, characterBodyLayer, readCharacterBodyLayer } from "../application/character-document-body";
import { planCharacterPresetApplication } from "../sculpt-workspace/character-sculpt-preset-plan";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { planCharacterSlotClear } from "../sculpt-workspace/character-sculpt-apply-plan";
import { createCharacterPartPreset } from "../presets/character-part-preset";
import { deriveCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { characterDocumentSnapshot, characterDocumentHair, characterSelectionWithoutOverrides } from "../application/character-sculpt-document-plan";
import { characterAccessoriesMatch, validateCharacterAccessorySteps } from "../sculpt-workspace/character-accessory-settings";
import type { CharacterShaperRuntimeBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { createAvatarForgeState, sanitizeAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { characterGarmentLookKey } from "../../contracts/character-document/character-garment-look";
import { planCharacterGarmentLookApply, planCharacterWardrobeRestore } from "../application/character-garment-look-plan";

import type { CharacterShaperBinding } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterDocumentV2, CharacterRecipeSlotKindV2 } from "../document/character-document";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterSlotKind } from "../sculpt-workspace/character-sculpt-contract";

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function characterHostDocumentKey(document: CharacterDocumentV3): string {
  return JSON.stringify([document.model.assetId, document.recipe, document.deformation, document.look.colors, characterGarmentLookKey(document.look.garments),
    document.expression, document.output.transparent]);
}

/** 호환 파츠 실행기의 검증·rollback 경로를 재사용한다. V3 history는 호출자가 소유한다. */
export function applyCharacterDocumentToHost(input: {
  readonly h: StudioVrmPoserHost;
  readonly binding: CharacterShaperBinding;
  readonly current: CharacterDocumentV2;
  readonly target: CharacterDocumentV3;
}): { readonly ok: boolean; readonly pending: boolean; readonly reason: string | null } {
  const { h, binding, current, target } = input;
  try {
    if (binding.busyReason) throw new Error(binding.busyReason);
    if (target.model.assetId !== current.model.assetId) throw new Error("현재 모델과 저작 문서의 모델이 달라요.");
    if (binding.compareActive || binding.previewEntryId) throw new Error("파츠 비교·미리보기를 종료한 뒤 저작 문서를 적용해 주세요.");
    const context = { snapshot: binding.snapshot, handSide: binding.handSide };
    const calls: (() => void)[] = [];
    const controls: Record<string, number> = {};
    const bodyLayer = target.deformation.layers.find(layer => layer.enabled && layer.kind === "proportion" && layer.layerId === CHARACTER_BODY_LAYER);
    for (const layer of target.deformation.layers) {
      if (!layer.enabled) continue;
      if (layer === bodyLayer && layer.kind === "proportion") {
        const forge = sanitizeAvatarForgeState(h.avatarForgeState ?? createAvatarForgeState());
        const next = readCharacterBodyLayer(layer, forge);
        if (!same(characterBodyLayer(forge), characterBodyLayer(next))) {
          if (!h.handleAvatarForgeChange) throw new Error("체형을 복원할 수 있는 관절 리그가 없습니다.");
          calls.push(() => h.handleAvatarForgeChange(next, { keepsHeight: true }));
        }
      } else if (layer.kind === "semantic-morph") {
        for (const [key, value] of Object.entries(layer.values)) controls[`morph.${key}`] = value;
      } else if (layer.kind === "control-cage" && layer.layerId === "deform:face-controls") {
        for (const [key, point] of Object.entries(layer.controlPoints)) controls[`face.${key}`] = point[0];
      } else {
        throw new Error(`${layer.name} 변형은 현재 호환 모델 실행기에서 지원하지 않아요. 원본은 보존돼요.`);
      }
    }
    // 삭제된 제어 값도 기본값으로 되돌려 undo와 import가 이전 값을 남기지 않는다.
    const defaultFace = createAvatarForgeState().face;
    for (const key of Object.keys(current.customControls)) {
      if (key.startsWith("morph.") && !(key in controls)) controls[key] = 0;
      if (key.startsWith("face.") && !(key in controls)) {
        const name = key.slice("face.".length);
        if (Object.hasOwn(defaultFace, name)) controls[key] = defaultFace[name as keyof typeof defaultFace];
      }
    }
    const changedControls = Object.fromEntries(Object.entries(controls).filter(([key, value]) => current.customControls[key] !== value));
    const displayed = characterDocumentSnapshot(target, binding.profile, binding.handSide);
    const displayedColors = deriveCharacterRecipe(displayed).colors;
    const colors = Object.fromEntries((Object.keys(displayedColors) as (keyof typeof displayedColors)[])
      .filter((key) => !same(displayedColors[key], current.colors[key]))
      .map((key) => [key, target.look.colors[key] ?? null]));
    const presetBase = createCharacterPartPreset({
      presetId: "authoring:runtime", kind: "character-variant", name: "저작 문서 복원",
      scope: "personal", document: current, includeColors: false, includeControls: false,
    });
    const schedulePreset = (payload: typeof presetBase.payload) => {
      const preset = { ...presetBase, payload };
      const plan = planCharacterPresetApplication(current, preset, binding.profile, context);
      if (payload.slot === "accessory") validateCharacterAccessorySteps(plan.steps, h.vrmPropItems);
      if (plan.requiredHostMethods.some((method) => typeof Reflect.get(h, method) !== "function")) {
        throw new Error("현재 편집기에는 문서를 복원할 런타임 어댑터가 없어요.");
      }
      calls.push(() => {
        const result = "replay" in binding && typeof binding.replay === "function"
          ? (binding as CharacterShaperRuntimeBinding).replay(plan.steps, plan.colors, plan.expression)
          : binding.commitPreset(preset, current);
        if (!result.ok) throw new Error(result.reason ?? "캐릭터 문서를 적용하지 못했어요.");
      });
    };
    const slots = new Set([...Object.keys(current.recipe.slots), ...Object.keys(target.recipe.slots)]);
    const controlPrefixes: Partial<Record<CharacterRecipeSlotKindV2, readonly string[]>> = {
      "face-shape": ["face."], eyes: ["morph.eye"], irises: ["morph.iris"],
      nose: ["morph.nose"], mouth: ["morph.mouth", "morph.lip"],
    };
    for (const key of slots) {
      const slot = key as CharacterRecipeSlotKindV2;
      // 정밀 편집은 프리셋 카드에서 벗어날 수 있다. 숫자 레이어와 카드를
      // 번갈아 재적용하면 얼굴이 두 모양 사이에서 계속 되돌아간다.
      const selectionOverrides = target.recipe.slots[slot]?.overrides;
      if (slot !== "hair" && selectionOverrides && Object.keys(selectionOverrides).length > 0) {
        throw new Error(`${slot} 파츠의 외부 override는 현재 호환 실행기에서 지원하지 않아요. 원본은 보존돼요.`);
      }
      // 표정 카드 선택은 가중치에서 파생된 표시다. 사용자 미소처럼 카드가 없는
      // 상태를 중립으로 초기화하면 아래의 정본 expression 적용에 영원히 도달하지 못한다.
      // 포즈와 마찬가지로 표정도 전용 문서 필드에서 한 번만 재생한다.
      if ((slot === "body" && bodyLayer) || slot === "hair" || slot === "pose" || slot === "expression") continue;
      if (controlPrefixes[slot]?.some((prefix) => Object.keys(controls).some((control) => control.startsWith(prefix)))) continue;
      const selection = target.recipe.slots[slot];
      if ((current.recipe.slots[slot]?.entryId ?? null) === (selection?.entryId ?? null)) continue;
      const selectedEntry = selection ? findCharacterSlotEntry(selection.entryId) : undefined;
      // 눈동자 카드 표시는 크기와 색에서 파생된다. 크기가 맞으면 아래 팔레트가 사용자 색을 복원한다.
      if (slot === "irises" && (!selection || selectedEntry?.apply.kind === "iris")
        && (displayed.semanticMorphs.irisSize ?? 0) === (binding.snapshot.semanticMorphs.irisSize ?? 0)) continue;
      const restoringOriginal = selectedEntry?.apply.kind === "costume-original" || selectedEntry?.apply.kind === "none";
      if (selection && !restoringOriginal) schedulePreset({ slot, selections: [characterSelectionWithoutOverrides(selection)] });
      else {
        const plan = planCharacterSlotClear(slot, context);
        if (!plan || plan.availability.status !== "available") throw new Error(`${slot} 파츠를 원본으로 되돌릴 수 없어요.`);
        calls.push(() => {
          const result = "replay" in binding && typeof binding.replay === "function"
            ? (binding as CharacterShaperRuntimeBinding).replay(plan.steps)
            : binding.clear(slot);
          if (!result?.ok) throw new Error(result?.reason ?? `${slot} 파츠 복원에 실패했어요.`);
        });
      }
    }
    const hairSelection = target.recipe.slots.hair;
    if (hairSelection && !findCharacterSlotEntry(hairSelection.entryId)) throw new Error("외부 헤어 파츠를 현재 실행기에서 찾을 수 없어요. 원본은 보존돼요.");
    const expectedHair = characterDocumentHair(target);
    for (const [key, value] of Object.entries(target.recipe.slots.hair?.overrides ?? {})) {
      const field = key.slice(5);
      if (!key.startsWith("hair.") || !Object.hasOwn(expectedHair, field)
        || expectedHair[field as keyof typeof expectedHair] !== value) {
        // 팔레트가 색상 override를 덮는 경우는 문서의 명시적인 색상 명령이다.
        if (key === "hair.baseColor" && target.look.colors.hairBase) continue;
        if (key === "hair.tipColor" && target.look.colors.hairTip) continue;
        throw new Error(`헤어 override ${key}을 현재 실행기에서 재생할 수 없어요. 원본은 보존돼요.`);
      }
    }
    const currentHair = sanitizeAvatarForgeState(h.avatarForgeState ?? createAvatarForgeState()).hair;
    if (!same(currentHair, expectedHair)) {
      if (!("replay" in binding) || typeof binding.replay !== "function") throw new Error("헤어를 복원할 런타임 어댑터가 없어요.");
      calls.push(() => {
        const result = (binding as CharacterShaperRuntimeBinding).replay([{ kind: "forge-hair", hair: expectedHair, restore: true }]);
        if (!result.ok) throw new Error(result.reason ?? "헤어 복원에 실패했어요.");
      });
    }
    if (!characterAccessoriesMatch(current.recipe.accessories, target.recipe.accessories)) {
      schedulePreset({ slot: "accessory", selections: target.recipe.accessories });
    }
    const resetHand = { entryId: "hand-pose:relaxed", entryVersion: "1", providerId: "toonstudio", catalogRevision: "character-slot-catalog-v1" };
    const effectiveHands = Object.fromEntries((["left", "right"] as const).flatMap((side) => {
      const selected = target.recipe.handPose[side];
      return selected ? [[side, selected]] : current.recipe.handPose[side] ? [[side, resetHand]] : [];
    }));
    if (!same([current.recipe.handPose.left?.entryId, current.recipe.handPose.right?.entryId], [effectiveHands.left?.entryId, effectiveHands.right?.entryId])) {
      schedulePreset({ slot: "hand-pose" satisfies CharacterSlotKind, handPose: effectiveHands });
    }
    // 팔레트 검증은 파츠 재생이 실제 호스트에 반영된 뒤 수행한다.
    if (calls.length > 0) { calls[0]?.(); return { ok: true, pending: true, reason: null }; }
    if (Object.keys(changedControls).length) schedulePreset({ controls: changedControls });
    // 카드와 웹캠은 모델에 없는 표정도 원고에 남긴다. 그런 이름은 그릴 때 빠질 뿐이니 원고 전체의 적용을 막지 않는다.
    const expression = same(current.expression, target.expression) ? undefined : target.expression;
    if (Object.keys(colors).length > 0 || expression) {
      calls.push(() => {
        if (!("replay" in binding) || typeof binding.replay !== "function") throw new Error("팔레트와 표정을 복원할 런타임 어댑터가 없어요.");
        const result = (binding as CharacterShaperRuntimeBinding).replay([], colors, expression);
        if (!result.ok) throw new Error(result.reason ?? "팔레트와 표정 원본을 복원하지 못했어요.");
      });
    }
    if (current.render.transparentBackground !== target.output.transparent) {
      if (typeof h.setTransparentBackground !== "function") throw new Error("투명 배경 변경을 지원하는 편집기가 필요해요.");
      calls.push(() => h.setTransparentBackground(target.output.transparent));
    }
    // 호스트의 React state가 반영된 후 다음 파츠를 계획한다. 한 flush에서
    // 여러 forge 쓰기를 실행하면 마지막 파츠가 앞선 파츠를 덮어쓸 수 있다.
    if (calls.length > 0) { calls[0]?.(); return { ok: true, pending: true, reason: null }; }
    // 대표 카드의 옷과 팔레트가 맞은 뒤 이너·품·원단과 원본 옷의 색까지 같은 원고에서 복원한다.
    const layers = planCharacterWardrobeRestore(h.wardrobeState ?? {}, displayed.wardrobe);
    const native = { ...h.customColors };
    let changed = false;
    for (const key of ["tops", "bottoms"] as const) {
      const worn = key === "tops" ? displayed.wardrobe.outer ?? displayed.wardrobe.top : displayed.wardrobe.bottom;
      const original = displayed.customColors[key];
      if (!worn || native[key] === original) continue;
      if (original) native[key] = original;
      else delete native[key];
      changed = true;
    }
    if (layers && !h.setWardrobeState) throw new Error("겹쳐 입은 옷을 복원할 수 없어요.");
    if (changed && !h.setCustomColors) throw new Error("원본 의상 색을 복원할 수 없어요.");
    if (layers) h.setWardrobeState?.(layers);
    if (changed) h.setCustomColors?.(native);
    const garments = planCharacterGarmentLookApply(target.look.garments, layers ?? h.wardrobeState, h.costumeState);
    for (const patch of garments.wardrobe) h.updateWardrobeEquip?.(patch.slot, { regions: patch.regions });
    if (garments.costume && typeof h.updateCostume === "function") h.updateCostume(garments.costume);
    return { ok: true, pending: false, reason: null };
  } catch (error) {
    return { ok: false, pending: false, reason: error instanceof Error ? error.message : "캐릭터 런타임 복원에 실패했어요." };
  }
}
