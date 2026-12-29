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

/** 카탈로그 원본과 미리보기에서만 사용한다. 게임기의 화면과 조작판은 -Z를 향한다. */
export function studioScenePropInitialYaw(assetUrl: string, towardCamera?: number) {
  if (assetUrl !== "/assets/3d/arcade_game_cabinet.glb") return towardCamera;
  // atan2로 구한 방향을 반 바퀴 돌리고 원고와 같은 [-π, π) 범위로 둔다.
  const yaw = towardCamera ?? 0;
  return yaw < 0 ? yaw + Math.PI : yaw - Math.PI;
}
