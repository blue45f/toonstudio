// 이름이 달라도 같은 원본을 쓰는지, 실측 크기와 사용권을 갖췄는지 카탈로그 테스트에서 대조한다.
const floorEntries = new Map([
  ["blender_school_desk", "stage-prop-school-desk"],
  ["blender_vending_machine", "stage-prop-vending-machine"],
  ["blender_neon_bench", "stage-prop-neon-bench"],
  ["blender_magic_chest", "stage-prop-rune-chest"],
]);

export function studioFloorPropId(id: string) {
  return floorEntries.get(id);
}

export function isStudioFloorPropEntry(entryId: string): boolean {
  for (const id of floorEntries.values()) if (entryId === id) return true;
  return false;
}
