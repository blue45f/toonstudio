import { CHARACTER_BODY_LAYER, readCharacterBodyLayer } from "../character-platform/application/character-document-body";
import { characterDocumentCompatibilityView, characterDocumentHair } from "../character-platform/application/character-shaper-document-plan";
import { parseCharacterDocumentV3 } from "../character-platform/document/character-document-v3";
import { recallCharacterAppearance } from "../character-platform/document/character-placement-session";
import { createAvatarForgeState, sanitizeAvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { validateCharacterAccessoryRestore } from "./character-accessory-settings";
import { findCharacterSlotEntry } from "./character-shaper-catalog";

import type { CharacterDocumentV3 } from "../character-platform/document/character-document-v3";
import type { CharacterAuthoringAuthorityHookResult } from "../character-platform/ui/use-character-authoring-authority";
import type { StudioVrmPoserHost } from "../vrm/StudioVrmPoserHost";
import type { FullVrmState } from "../vrm/studio-vrm-poser-utils";
import type { CharacterShaperBinding } from "./character-shaper-ui-contract";

type SavedAppearance = Pick<FullVrmState, "modelId" | "characterDocumentV3">;
type Owner = Pick<CharacterAuthoringAuthorityHookResult, "authority" | "snapshot" | "hydrated" | "persistenceStatus" | "dispatch">;
type Binding = Pick<CharacterShaperBinding, "profile" | "evaluate" | "busyReason" | "compareActive" | "previewEntryId">;

export type AppearanceRecallResult = "applied" | "unchanged" | "incompatible" | "busy";
export type RecallSavedAppearance = (name: string, source: SavedAppearance) => AppearanceRecallResult;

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

function canReplayAppearance(h: StudioVrmPoserHost, binding: Binding, current: CharacterDocumentV3, target: CharacterDocumentV3) {
  if (target.surfacePaint.layers.some(layer => layer.atlasResourceHash)) return false;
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
    const entry = findCharacterSlotEntry(selection.entryId);
    if (!entry || entry.slot !== slot || entry.slot === "accessory" || entry.slot === "hand-pose") return false;
    if (current.recipe.slots[entry.slot]?.entryId !== selection.entryId && binding.evaluate(entry).status !== "available") return false;
    if (slot !== "hair" && Object.keys(selection.overrides ?? {}).length) return false;
  }
  const hair = new Map(Object.entries(characterDocumentHair(target)));
  for (const [key, value] of Object.entries(target.recipe.slots.hair?.overrides ?? {})) {
    if (key === "hair.baseColor" && target.look.colors.hairBase) continue;
    if (key === "hair.tipColor" && target.look.colors.hairTip) continue;
    if (!key.startsWith("hair.") || hair.get(key.slice(5)) !== value) return false;
  }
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

/** 원본 전환이나 대기열 없이 선택한 순간의 원고에 편집 명령 하나만 보낸다. */
export function applySavedAppearance(
  h: StudioVrmPoserHost, owner: Owner, binding: Binding, name: string, source: SavedAppearance, label: string,
): AppearanceRecallResult {
  const { document, previewDocument } = owner.authority.getSnapshot();
  const saved: Record<string, FullVrmState> = h.savedFullStatesRef?.current ?? h.savedFullStates ?? {};
  if (appearanceRecallBusy(h, owner, binding) || previewDocument || owner.snapshot.document !== document
    || !Object.hasOwn(saved, name) || saved[name] !== source) return "busy";
  if (!source.modelId || source.modelId !== h.activeModelId || document.model.assetId !== source.modelId
    || typeof source.characterDocumentV3 !== "string" || source.characterDocumentV3.length > 2 * 1024 * 1024) return "incompatible";
  try {
    const variant = parseCharacterDocumentV3(JSON.parse(source.characterDocumentV3));
    // 공용 저작 문서 변환으로 파츠 선택·모델 정보까지 확인한다.
    characterDocumentCompatibilityView(variant);
    const target = recallCharacterAppearance(document, variant);
    if (!canReplayAppearance(h, binding, document, target)) return "incompatible";
    const result = owner.dispatch({
      commandId: `character.appearance/${document.revision + 1}`, label, source: "user",
      expectedDocumentId: document.documentId, expectedRevision: document.revision,
      operations: [{ kind: "restore-document", document: target }],
    });
    if (result.status === "applied") return "applied";
    return result.status === "noop" ? "unchanged" : "busy";
  } catch {
    return "incompatible";
  }
}
