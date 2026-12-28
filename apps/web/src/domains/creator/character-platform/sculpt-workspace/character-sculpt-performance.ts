/**
 * 뷰포트 아래 "표정·포즈" 썸네일 스트립의 목록 규칙.
 *
 * 오른쪽 편집 패널은 지금 고른 카테고리의 카드를 보여 주므로, 아래 스트립은 장면 연기(표정·포즈·
 * 손 모양)를 카테고리와 상관없이 한 번에 바꾸는 용도다. 카탈로그 항목과 적용 명령은 그대로 쓴다.
 */
import { CHARACTER_POSE_GROUPS } from "./character-sculpt-catalog";

import type { CharacterPoseGroupId } from "./character-sculpt-catalog";
import type { CharacterSlotEntry, CharacterSlotKind } from "./character-sculpt-contract";

export type CharacterPerformanceTab = Extract<CharacterSlotKind, "expression" | "pose" | "hand-pose">;
export type CharacterPerformancePoseFilter = "featured" | CharacterPoseGroupId;

export const CHARACTER_PERFORMANCE_TABS: readonly {
  readonly id: CharacterPerformanceTab;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "expression", ko: "표정", en: "Expression" },
  { id: "pose", ko: "포즈", en: "Pose" },
  { id: "hand-pose", ko: "손 모양", en: "Hands" },
];

/** 카탈로그의 포즈 묶음 이름은 한국어뿐이라 영어 표시는 두 목록에서 함께 짝을 맞춘다. */
export const POSE_GROUP_EN: Readonly<Record<CharacterPoseGroupId, string>> = {
  daily: "Daily",
  emotion: "Emotion",
  action: "Action",
  sitting: "Sit & lie",
  reaction: "Reaction",
};

/** 포즈 카탈로그는 묶음마다 100 단위 순서 대역을 쓴다(`CHARACTER_POSE_GROUPS.orderBase`). */
const POSE_GROUP_ORDER_SPAN = 100;

export function characterPoseGroupForOrder(order: number): CharacterPoseGroupId | null {
  return CHARACTER_POSE_GROUPS.find((group) => order >= group.orderBase && order < group.orderBase + POSE_GROUP_ORDER_SPAN)?.id
    ?? null;
}

function belongsToPoseGroup(entry: CharacterSlotEntry, group: CharacterPoseGroupId) {
  // 명상은 감정 목록의 순서를 유지하고, 양반다리를 찾는 작가에게는 앉기 목록에서도 보여 준다.
  return characterPoseGroupForOrder(entry.order) === group
    || (group === "sitting" && entry.apply.kind === "pose" && entry.apply.presetId === "xp_meditate");
}

/** 추천 항목을 앞에 두고 카탈로그 순서를 지킨다. 포즈는 추천 또는 한 묶음만 보여 준다. */
export function listCharacterPerformanceEntries(
  entries: readonly CharacterSlotEntry[],
  tab: CharacterPerformanceTab,
  poseFilter: CharacterPerformancePoseFilter = "featured",
): readonly CharacterSlotEntry[] {
  const slotEntries = entries.filter((entry) => entry.slot === tab);
  const visible = tab !== "pose"
    ? slotEntries
    : poseFilter === "featured"
      ? slotEntries.filter((entry) => entry.featured)
      : slotEntries.filter((entry) => belongsToPoseGroup(entry, poseFilter));
  return visible.toSorted((left, right) =>
    Number(Boolean(right.featured)) - Number(Boolean(left.featured)) || left.order - right.order);
}

// 첫 화면에서 서로 다른 장면을 고를 수 있게 세 줄만 앞에 둔다. 카탈로그와 썸네일 인덱스는 유지한다.
const POSE_SAMPLER = [
  "ni_weight_left", "xp_wave_greeting", "xp_finger_heart",
  "xp_chair_sit", "xp_phone_look", "xp_sprint",
  "xp_hands_on_hips", "xp_shrug", "xp_jump_joy",
];

export function arrangeCharacterPoseShelf(
  entries: readonly CharacterSlotEntry[],
  group: CharacterPoseGroupId | null,
  filtered: boolean,
): readonly CharacterSlotEntry[] {
  if (group) {
    const grouped = entries.filter((entry) => belongsToPoseGroup(entry, group));
    // 두 분류를 함께 쓰는 자세는 보조 목록의 끝에 둬 첫 카드와 기존 배열을 지킨다.
    return group === "sitting" ? grouped.toSorted((a, b) =>
      Number(characterPoseGroupForOrder(b.order) === group) - Number(characterPoseGroupForOrder(a.order) === group)) : grouped;
  }
  if (filtered) return entries;
  const first = new Map<string, CharacterSlotEntry>();
  const rest: CharacterSlotEntry[] = [];
  for (const entry of entries) {
    const id = entry.apply.kind === "pose" ? entry.apply.presetId : null;
    if (id && POSE_SAMPLER.includes(id) && !first.has(id)) first.set(id, entry);
    else rest.push(entry);
  }
  return [...POSE_SAMPLER.flatMap((id) => first.get(id) ?? []), ...rest];
}
