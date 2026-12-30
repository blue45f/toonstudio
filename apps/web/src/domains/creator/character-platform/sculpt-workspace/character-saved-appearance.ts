import { CHARACTER_BODY_LAYER, readCharacterBodyLayer } from "../application/character-document-body";
import { characterDocumentCompatibilityView, characterDocumentHair } from "../application/character-sculpt-document-plan";
import { parseCharacterDocumentV3 } from "../document/character-document-document";
import { recallCharacterAppearance, reuseCharacterPart, type CharacterAppearancePart, type CharacterAppearanceScope } from "../document/character-placement-session";
import { GARMENT_LOOK_SLOTS, normalizeGarmentHex } from "../../contracts/character-document/character-garment-look";
import { createAvatarForgeState, sanitizeAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { listStudioVrmCostumeRegions } from "../../vrm/studio-vrm-costume-runtime";
import { parseWardrobeDocument, wardrobeFabricById } from "../../vrm/studio-vrm-wardrobe";
import { listWardrobeItemRegions } from "../../vrm/studio-vrm-wardrobe-regions";
import { validateCharacterAccessoryRestore } from "./character-accessory-settings";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";

import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterAuthoringAuthorityHookResult } from "../ui/use-character-authoring-authority";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { FullVrmState } from "../../vrm/studio-vrm-poser-utils";
import type { CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { StudioCharacterAsset } from "./studio-character-asset-library";

type SavedAppearance = Pick<FullVrmState, "modelId" | "characterDocumentV3" | "wardrobe">;
type Owner = Pick<CharacterAuthoringAuthorityHookResult, "authority" | "snapshot" | "hydrated" | "persistenceStatus" | "dispatch">;
type Binding = Pick<CharacterShaperBinding, "profile" | "evaluate" | "busyReason" | "compareActive" | "previewEntryId">;

export type AppearanceRecallResult = "applied" | "unchanged" | "incompatible" | "busy";
export type RecallSavedAppearance = (name: string, source: SavedAppearance, scope: CharacterAppearanceScope) => AppearanceRecallResult;

/** 라이브러리와 저장 메뉴가 각각 열려 있어도 선택한 요청 하나만 모델을 전환한다. */
export function createCharacterVariantRequests() {
  let current: object | null = null;
  return {
    get pending() { return current; },
    start(token: object) {
      if (current) return false;
      current = token;
      return true;
    },
    finish(token: object | null) {
      if (current === token) current = null;
    },
  };
}

function appearanceRecallBusy(h: StudioVrmPoserHost, owner: Owner, binding: Binding): boolean {
  return !owner.hydrated || owner.persistenceStatus === "loading" || owner.persistenceStatus === "saving"
    || Boolean(binding.busyReason || binding.compareActive || binding.previewEntryId || h.vrmCreativeReadOnly
      || h.status !== "ready" || !h.vrm || h.broadcastPreviewActive || h.webcamActive
      || h.isSharingPose || h.isCapturing || h.isThumbnailCapturing || h.captureOperationRef?.current
      || h.persistentIkReconciling || h.jointIkTransactionRef?.current || h.pendingPersistentIkCommandRef?.current
      || h.texturePaintStrokeActive || h.texturePaintModeSelected || h.vrmCreativePersistenceStatus === "hydrating"
      || h.vrmCreativePersistenceStatus === "read-error" || (h.vrmRef && h.vrmRef.current !== h.vrm)
      || (h.activeModelIdRef && h.activeModelIdRef.current !== h.activeModelId));
}

/** 저장본의 키 순서와 무관하게 정규화 과정에서 사라진 부위나 무늬를 찾는다. */
function sameStoredValues(raw: unknown, checked: unknown): boolean {
  if (raw === checked) return true;
  if (!raw || !checked || typeof raw !== "object" || typeof checked !== "object" || Array.isArray(raw) !== Array.isArray(checked)) return false;
  const keys = Object.keys(raw);
  return keys.length === Object.keys(checked).length && keys.every(key => Object.hasOwn(checked, key)
    && sameStoredValues(Reflect.get(raw, key), Reflect.get(checked, key)));
}

/** 원본 모델 의상에 딸린 장식도 의상 색상 표에 들어 있으므로 별도로 보호한다. */
export function prepareCharacterOutfit(
  h: StudioVrmPoserHost, current: CharacterDocumentV3, saved: CharacterDocumentV3, wardrobeData?: SavedAppearance["wardrobe"],
): CharacterDocumentV3 {
  const equipped = new Map<string, string>();
  for (const slot of ["top", "bottom", "shoes"] as const) {
    const selection = saved.recipe.slots[slot];
    if (!selection) continue;
    const entry = findCharacterSlotEntry(selection.entryId);
    if (!entry || entry.slot !== slot || Object.keys(selection.overrides ?? {}).length) {
      throw new Error("현재 모델이 입을 수 없는 의상이에요.");
    }
    if (entry.apply.kind === "costume-original") continue;
    if (entry.apply.kind !== "wardrobe" || !entry.apply.itemId) throw new Error("의상 구성을 확인해 주세요.");
    equipped.set(entry.apply.slot, entry.apply.itemId);
  }
  const garments = saved.look.garments;
  const inner = garments?.slots.top;
  if (inner?.innerColor) {
    const entry = findCharacterSlotEntry("top:" + inner.itemId);
    if (!equipped.has("outer") || entry?.apply.kind !== "wardrobe" || entry.apply.slot !== "top"
      || entry.apply.itemId !== inner.itemId) throw new Error("겉옷 아래의 상의를 확인해 주세요.");
    equipped.set("top", inner.itemId);
  }
  if ((equipped.get("top") === "dress" && equipped.has("bottom"))
    || (saved.look.colors.shoes && !equipped.has("shoes"))) throw new Error("함께 적용할 수 없는 의상 구성이에요.");
  // 현재 겹쳐 입은 옷도 되돌릴 수 있는 문서가 있어야 교체한다.
  const wardrobe = parseWardrobeDocument(wardrobeData);
  const worn = h.wardrobeState;
  const previous = current.look.garments?.slots.top;
  if (!wardrobe.supported || (worn?.outer && worn.top && (!previous?.innerColor
    || current.recipe.slots.top?.entryId !== "top:" + worn.outer.itemId
    || previous.itemId !== worn.top.itemId || previous.innerColor !== worn.top.color))
    || GARMENT_LOOK_SLOTS.some(slot => wardrobe.slots[slot] && wardrobe.slots[slot].itemId !== equipped.get(slot))) {
    throw new Error("겹쳐 입은 의상을 온전히 복원할 수 없어요.");
  }
  for (const slot of GARMENT_LOOK_SLOTS) {
    const garment = garments?.slots[slot];
    if (!garment) continue;
    if (garment.tailoring && !wardrobeFabricById(garment.tailoring.fabricId)) throw new Error("저장한 옷감을 확인해 주세요.");
    if (garment.itemId !== equipped.get(slot)) throw new Error("색과 무늬가 다른 옷에 속해 있어요.");
    const regions = listWardrobeItemRegions(garment.itemId);
    if (Object.keys(garment.regions).some(id => !regions.some(region => region.region === id))) {
      throw new Error("이 옷에서 찾을 수 없는 부위예요.");
    }
  }
  if (typeof h.setWardrobeState !== "function" || typeof h.equipWardrobeItem !== "function"
    || typeof h.updateWardrobeEquip !== "function" || (h.costumeMeshes?.length && typeof h.updateCostume !== "function")) {
    throw new Error("장착과 부위별 색을 적용할 수 없어요.");
  }
  const before = current.look.garments?.costume ?? {};
  const costume = { ...garments?.costume };
  const keys = new Set([...Object.keys(before), ...Object.keys(costume)]);
  if (!keys.size) return saved;
  if (typeof h.updateCostume !== "function") throw new Error("원본 의상 색을 적용할 수 없어요.");
  const regions = listStudioVrmCostumeRegions(h.costumeMeshes ?? []);
  for (const key of keys) {
    const region = regions.find(item => item.key === key);
    if (!region) throw new Error("원본 의상에 해당 부위가 없어요.");
    if (region.slot !== "accessory") continue;
    if (before[key]) costume[key] = before[key];
    else delete costume[key];
  }
  return { ...saved, look: { ...saved.look, garments: { slots: garments?.slots ?? {}, costume } } };
}

function canReplayAppearance(
  h: StudioVrmPoserHost, binding: Binding, current: CharacterDocumentV3,
  target: CharacterDocumentV3, scope: CharacterAppearanceScope,
) {
  if (scope === "appearance" && target.surfacePaint.layers.some(layer => layer.atlasResourceHash)) return false;
  if (scope !== "appearance") {
    if (typeof h.setCustomColors !== "function" || (scope === "hair" && typeof h.handleAvatarForgeChange !== "function")) return false;
    const palette = scope === "hair" ? ["hairBase", "hairTip"] : ["top", "bottom", "shoes"];
    if (palette.some(key => target.look.colors[key] && !normalizeGarmentHex(target.look.colors[key]))) return false;
  }
  const defaults = createAvatarForgeState();
  for (const layer of target.deformation.layers) {
    if (!layer.enabled) continue;
    if (layer.kind === "control-cage" && layer.layerId === "deform:face-controls") {
      const values = Object.entries(layer.controlPoints).map(([key, point]) => [key, point[0]] as const);
      const face = sanitizeAvatarForgeState({ ...defaults, face: { ...defaults.face, ...Object.fromEntries(values) } }).face;
      const accepted = new Map(Object.entries(face));
      if (values.some(([key, value]) => accepted.get(key) !== value)) return false;
    } else if (layer.kind === "semantic-morph") {
      const providers = new Map(Object.entries(binding.profile.semanticMorphs));
      const normalized = sanitizeAvatarForgeState({ ...defaults, semanticFaceMorphs: layer.values });
      const accepted = new Map(Object.entries(normalized.semanticFaceMorphs ?? {}));
      if (Object.entries(layer.values).some(([key, value]) => !providers.has(key) || (value !== 0 && !providers.get(key))
        || (accepted.get(key) ?? 0) !== value)) return false;
    } else if (layer.kind === "proportion" && layer.layerId === CHARACTER_BODY_LAYER) {
      readCharacterBodyLayer(layer, sanitizeAvatarForgeState(h.avatarForgeState ?? defaults));
    } else return false;
  }
  for (const [slot, selection] of Object.entries(target.recipe.slots)) {
    if (slot === "pose" || slot === "expression") continue;
    if (scope === "hair" && slot !== "hair") continue;
    if (scope === "outfit" && slot !== "top" && slot !== "bottom" && slot !== "shoes") continue;
    const entry = findCharacterSlotEntry(selection.entryId);
    if (!entry || entry.slot !== slot || entry.slot === "accessory" || entry.slot === "hand-pose") return false;
    if ((scope !== "appearance" || current.recipe.slots[entry.slot]?.entryId !== selection.entryId)
      && binding.evaluate(entry).status !== "available") return false;
    if (slot !== "hair" && Object.keys(selection.overrides ?? {}).length) return false;
  }
  if (scope === "outfit") return true;
  const settings = characterDocumentHair(target);
  if (scope === "hair" && settings.style === "none" && target.look.colors.hairTip) return false;
  const hair = new Map(Object.entries(settings));
  for (const [key, value] of Object.entries(target.recipe.slots.hair?.overrides ?? {})) {
    if (key === "hair.baseColor" && target.look.colors.hairBase) continue;
    if (key === "hair.tipColor" && target.look.colors.hairTip) continue;
    if (!key.startsWith("hair.") || hair.get(key.slice(5)) !== value) return false;
  }
  if (scope === "hair") return true;
  validateCharacterAccessoryRestore(current.recipe.accessories, target.recipe.accessories, h, binding.profile.propsReady);
  const seen = new Set<string>();
  for (const selection of target.recipe.accessories) {
    const entry = findCharacterSlotEntry(selection.entryId);
    if (!entry || entry.slot !== "accessory" || seen.has(entry.id)) return false;
    if (!current.recipe.accessories.some(item => item.entryId === entry.id) && binding.evaluate(entry).status !== "available") return false;
    seen.add(entry.id);
  }
  return true;
}

function commitAppearance(
  h: StudioVrmPoserHost, owner: Owner, binding: Binding, target: CharacterDocumentV3, label: string, scope: CharacterAppearanceScope,
): AppearanceRecallResult {
  const { document } = owner.snapshot;
  if (!canReplayAppearance(h, binding, document, target, scope)) return "incompatible";
  const result = owner.dispatch({
    commandId: `character.appearance/${document.revision + 1}`, label, source: "user",
    expectedDocumentId: document.documentId, expectedRevision: document.revision,
    operations: [{ kind: "restore-document", document: target }],
  });
  if (result.status === "applied") return "applied";
  return result.status === "noop" ? "unchanged" : "busy";
}

/** 다른 캐릭터를 열지 않고 목록에서 고른 원고의 머리나 의상만 현재 편집 이력에 넣는다. */
export function applyCharacterLibraryPart(
  h: StudioVrmPoserHost, owner: Owner, binding: Binding, asset: StudioCharacterAsset, source: CharacterDocumentV3,
  label: string, scope: CharacterAppearancePart, groomSupported: boolean,
): AppearanceRecallResult {
  const { document, previewDocument } = owner.authority.getSnapshot();
  if (appearanceRecallBusy(h, owner, binding) || previewDocument || owner.snapshot.document !== document) return "busy";
  if (document.documentId === asset.documentId || asset.documentId !== source.documentId
    || asset.modelId !== h.activeModelId || source.model.assetId !== asset.modelId
    || (scope === "hair" && source.groom.groups.length && !groomSupported)) return "incompatible";
  try {
    const selected = scope === "outfit" ? prepareCharacterOutfit(h, document, source) : source;
    return commitAppearance(h, owner, binding, reuseCharacterPart(document, selected, scope), label, scope);
  } catch {
    return "incompatible";
  }
}

/** 원본 전환이나 대기열 없이 선택한 순간의 원고에 편집 명령 하나만 보낸다. */
export function applySavedAppearance(
  h: StudioVrmPoserHost, owner: Owner, binding: Binding, name: string, source: SavedAppearance, label: string,
  scope: CharacterAppearanceScope = "appearance", groomSupported = false,
): AppearanceRecallResult {
  const { document, previewDocument } = owner.authority.getSnapshot();
  const saved: Record<string, FullVrmState> = h.savedFullStatesRef?.current ?? h.savedFullStates ?? {};
  if (appearanceRecallBusy(h, owner, binding) || previewDocument || owner.snapshot.document !== document
    || !Object.hasOwn(saved, name) || saved[name] !== source) return "busy";
  if (!source.modelId || source.modelId !== h.activeModelId || document.model.assetId !== source.modelId
    || typeof source.characterDocumentV3 !== "string" || source.characterDocumentV3.length > 2 * 1024 * 1024) return "incompatible";
  try {
    const raw: unknown = JSON.parse(source.characterDocumentV3);
    const variant = parseCharacterDocumentV3(raw);
    // 공용 저작 문서 변환으로 파츠 선택·모델 정보까지 확인한다.
    characterDocumentCompatibilityView(variant);
    // 정본 검증기가 잘못된 의상 부위나 무늬를 버렸다면 부분 복원으로 현재 옷을 덮지 않는다.
    if (scope === "outfit" && typeof raw === "object" && raw && "look" in raw
      && typeof raw.look === "object" && raw.look && "garments" in raw.look
      && !sameStoredValues(raw.look.garments, variant.look.garments)) return "incompatible";
    if (scope === "hair" && variant.groom.groups.length && !groomSupported) return "incompatible";
    const selected = scope === "outfit" ? prepareCharacterOutfit(h, document, variant, source.wardrobe) : variant;
    const target = recallCharacterAppearance(document, selected, scope);
    return commitAppearance(h, owner, binding, target, label, scope);
  } catch {
    return "incompatible";
  }
}
