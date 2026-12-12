import { resolveCharacterShaperGazeForPosePreset } from "./character-shaper-camera-runtime";

import type { CharacterPresetModifiers, CharacterSlotEntry } from "./character-shaper-contract";
import type { useCharacterShaperSessionSettings } from "./character-shaper-session-settings";
import type { CharacterShaperBinding } from "./character-shaper-ui-contract";

type GazeSettings = Pick<NonNullable<ReturnType<typeof useCharacterShaperSessionSettings>>,
  "gazeMode" | "gazeOffset" | "setGazeMode" | "setGazeOffset">;

/** 원고에 속하지 않는 작업실 시선도 포즈와 함께 되돌린다. 같은 카드의 일반·반전 포즈도 구별한다. */
export function commitCharacterPresetSelection(
  binding: CharacterShaperBinding,
  entry: CharacterSlotEntry,
  modifiers: CharacterPresetModifiers | undefined,
  settings: GazeSettings | null,
  activePoseId: string | null,
  lastGazePose: { current: string | null },
) {
  const commit = binding.previewEntryId === entry.id && binding.commitPreview ? binding.commitPreview : binding.commit;
  if (entry.apply.kind !== "pose" || !settings) return modifiers ? commit(entry, modifiers) : commit(entry);
  const presetId = entry.apply.presetId;
  const gaze = resolveCharacterShaperGazeForPosePreset(presetId);
  if (!gaze) return modifiers ? commit(entry, modifiers) : commit(entry);
  const { gazeMode, gazeOffset, setGazeMode, setGazeOffset } = settings;
  const offset = modifiers?.mirrorPose && gaze.gazeOffset.yawDeg !== 0
    ? { ...gaze.gazeOffset, yawDeg: -gaze.gazeOffset.yawDeg } : gaze.gazeOffset;
  let applied = false;
  const gazeEdit = {
    apply: () => {
      lastGazePose.current = presetId;
      setGazeMode(gaze.gazeMode);
      setGazeOffset(offset);
      applied = true;
    },
    undo: () => {
      lastGazePose.current = activePoseId;
      setGazeMode(gazeMode);
      setGazeOffset(gazeOffset);
    },
  };
  const result = commit(entry, { ...modifiers, gazeEdit });
  // 이력 연결 없이 주입한 독립 바인딩도 성공한 포즈의 시선을 적용한다.
  if (result.ok && !applied) gazeEdit.apply();
  return result;
}
