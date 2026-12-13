import type { CharacterSlotEntry } from "./character-shaper-contract";
import type { CharacterSlotCardProps } from "./character-shaper-ui-contract";

/** 카드와 하단 스트립은 생성 도구 모듈을 불러오지 않고 같은 단축키를 해석한다. */
export function resolvePresetClickModifiers(input: {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
}): {
  readonly preserveColor: boolean;
  readonly mirrorPose: boolean;
  readonly badgeLabel: string | null;
} {
  const preserveColor = Boolean(input.ctrlKey || input.metaKey);
  const mirrorPose = Boolean(input.altKey);
  const badgeLabel = preserveColor
    ? "Ctrl+클릭: 현재 색상 유지"
    : mirrorPose
      ? "Alt+클릭: 포즈 좌우 반전"
      : null;
  return Object.freeze({ preserveColor, mirrorPose, badgeLabel });
}

export function commitCharacterPresetClick(
  entry: CharacterSlotEntry,
  event: Parameters<typeof resolvePresetClickModifiers>[0],
  commit: CharacterSlotCardProps["onCommit"],
) {
  const { preserveColor, mirrorPose } = resolvePresetClickModifiers(event);
  if (preserveColor || mirrorPose) commit(entry, { preserveColor, mirrorPose });
  else commit(entry);
}
