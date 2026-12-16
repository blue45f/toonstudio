import { describe, expect, it } from "vitest";

import {
  BG3D_ASSET_INVENTORY,
  BG3D_ASSET_INVENTORY_EN,
  BG3D_ASSET_INVENTORY_KO,
} from "./bg3d-asset-inventory-figures";

/**
 * 자산 규모 수치 고정: theme-packs.json totals 실측(2026-12-10,
 * 2026-12-16 재확인)과 어긋나면 이 테스트와 상수를 함께 갱신한다.
 * CI 희소 체크아웃은 public/assets를 빼므로 파일 직접 대조 대신
 * 실측값을 여기에 고정한다.
 */
describe("bg3d-asset-inventory-figures", () => {
  it("theme-packs.json totals 실측값을 유지한다", () => {
    expect(BG3D_ASSET_INVENTORY.themePackCount).toBe(49);
    expect(BG3D_ASSET_INVENTORY.placeableAssetCount).toBe(1_929);
    expect(BG3D_ASSET_INVENTORY.presetCount).toBe(0);
    expect(BG3D_ASSET_INVENTORY.measuredDate).toBe("2026-12-10");
  });

  it("한/영 표기 문자열을 상수에서 만든다", () => {
    expect(BG3D_ASSET_INVENTORY_KO).toBe(
      "테마팩 49개, 배치 가능 배경 에셋 1,929개, 프리셋 0개",
    );
    expect(BG3D_ASSET_INVENTORY_EN).toBe(
      "49 theme packs, 1,929 placeable background assets",
    );
  });
});
