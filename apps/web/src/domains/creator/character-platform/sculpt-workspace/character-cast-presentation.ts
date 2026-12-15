import { listCharacterSlotEntries } from "./character-sculpt-catalog";
import { getDuoPosePackById, type CharacterShaperDuoSceneState } from "./character-sculpt-duo-scene";

export function suggestedCastPose(state: CharacterShaperDuoSceneState) {
  const lead = getDuoPosePackById(state.activePackId).actors[0];
  return lead && listCharacterSlotEntries("pose").find(item =>
    item.apply.kind === "pose" && item.apply.presetId === lead.poseId);
}

export function actorMarkerColor(number: number) {
  return number === 1 ? "text-accent" : number === 2 ? "text-cool" : "text-warn";
}
