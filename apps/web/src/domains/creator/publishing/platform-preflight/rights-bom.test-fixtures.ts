/**
 * 테스트 전용 Rights BOM 픽스처.
 * 운영 UI(StudioSmartSliceAndRightsSection 등)에서는 절대 import하지 않는다.
 */

import type { PreflightRightsBomAsset } from "./platform-publishing-specs";

export function createSamplePreflightRightsBomFixture(): readonly PreflightRightsBomAsset[] {
  return Object.freeze([
    Object.freeze({
      assetId: "fixture-bg-01",
      name: "새벽 우편국 골목 3D 스케치업",
      category: "3d-bg",
      licenseCode: "CC-BY-NC",
      commercialAllowed: false,
      verified: true,
      usedInCutIds: Object.freeze(["cut-004", "cut-012", "cut-037"]),
      tags: Object.freeze(["alley", "night", "urban", "골목"]),
      sourceOrigin: "테스트 픽스처(비상업)",
    }),
    Object.freeze({
      assetId: "fixture-tex-02",
      name: "미검증 빈티지 종이 스크린톤",
      category: "texture",
      licenseCode: "UNKNOWN",
      commercialAllowed: false,
      verified: false,
      usedInCutIds: Object.freeze(["cut-014", "cut-029"]),
      tags: Object.freeze(["screentone", "paper", "종이", "톤"]),
      sourceOrigin: "테스트 픽스처(미분류)",
    }),
    Object.freeze({
      assetId: "fixture-brush-03",
      name: "클린룸 G펜 기본 세트",
      category: "brush",
      licenseCode: "CC0",
      commercialAllowed: true,
      verified: true,
      usedInCutIds: Object.freeze(["cut-001", "cut-012"]),
      tags: Object.freeze(["gpen", "ink"]),
      sourceOrigin: "테스트 픽스처(CC0)",
    }),
    Object.freeze({
      assetId: "fixture-font-04",
      name: "웹툰 대사체 상업 라이선스",
      category: "font",
      licenseCode: "COMMERCIAL-PERPETUAL",
      commercialAllowed: true,
      verified: true,
      usedInCutIds: Object.freeze(["cut-001", "cut-004", "cut-014"]),
      tags: Object.freeze(["dialogue", "gothic"]),
      sourceOrigin: "테스트 픽스처(영구 상업)",
    }),
  ]);
}
