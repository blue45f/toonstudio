/**
 * 3D 배경 자산 규모 수치 단일 출처.
 *
 * 근거는 `apps/web/public/assets/3d/environments/bundle-v1/theme-packs.json`의
 * `totals`(packs·placeableAssets·presets) 실측이다. 화면·문서·매뉴얼에
 * 수치를 새로 적지 말고 이 상수를 참조한다. 자산이 늘거나 줄면
 * theme-packs.json을 다시 실측해 이 파일과 테스트를 함께 갱신한다.
 * 과거 스냅샷 수치를 현재 수치로 쓰지 않는다.
 */

export const BG3D_ASSET_INVENTORY = {
  /** theme-packs.json totals.packs */
  themePackCount: 49,
  /** theme-packs.json totals.placeableAssets */
  placeableAssetCount: 1_929,
  /** theme-packs.json totals.presets */
  presetCount: 0,
  /** totals를 마지막으로 실측한 날짜(YYYY-MM-DD) */
  measuredDate: "2026-12-10",
} as const;

const countFormatter = new Intl.NumberFormat("ko-KR");

export function formatBg3dAssetCount(count: number): string {
  return countFormatter.format(count);
}

/** "테마팩 49개, 배치 가능 배경 에셋 1,929개, 프리셋 0개" */
export const BG3D_ASSET_INVENTORY_KO =
  `테마팩 ${formatBg3dAssetCount(BG3D_ASSET_INVENTORY.themePackCount)}개, ` +
  `배치 가능 배경 에셋 ${formatBg3dAssetCount(BG3D_ASSET_INVENTORY.placeableAssetCount)}개, ` +
  `프리셋 ${formatBg3dAssetCount(BG3D_ASSET_INVENTORY.presetCount)}개`;

/** "49 theme packs, 1,929 placeable background assets" */
export const BG3D_ASSET_INVENTORY_EN =
  `${formatBg3dAssetCount(BG3D_ASSET_INVENTORY.themePackCount)} theme packs, ` +
  `${formatBg3dAssetCount(BG3D_ASSET_INVENTORY.placeableAssetCount)} placeable background assets`;
