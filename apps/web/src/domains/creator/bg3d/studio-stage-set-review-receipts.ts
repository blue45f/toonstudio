import type { StudioBg3dAssetReviewReceipt } from "./studio-bg3d-asset-review";

/** 검수 당시의 파일을 고정한다. 새 업로드에 이전 파일의 검사 결과를 상속하지 않는다. */
export const STUDIO_STAGE_INSPECTED_SETS = Object.freeze([
  {
    model: "comic-loft", profile: "desktop",
    sha256: "115b727b5203ef71b26cadf9737d4436085aa9edb824b3142c9aa91e579fee66",
    sourceSha256: "b13cd396ce6ba2c1d15848bc9c19daecd8c502ff386d2f38a20ad81e5d49a8af",
  },
  {
    model: "comic-loft", profile: "mobile",
    sha256: "dcdf65ce47f397c0b5f02cbfa1d19b16b3eee2c56cf1303067b6399685ad4863",
    sourceSha256: "24aaa12e7e2bfba78e2f9afe0c6f5153ec2a00ced044c8ee1e96c7b83795d2ab",
  },
  {
    model: "spring-metro", profile: "desktop",
    sha256: "2c7290178e94afd7a797564a926b9f53c7cd738724eb9d8edcfc4c99b42e4135",
    sourceSha256: "7488bf922e76b9c69e95d7b584f4f26a7394072163345801296ab54a2afdda0d",
  },
  {
    model: "spring-metro", profile: "mobile",
    sha256: "f3e73622dbd3be3bf98f43d7eab79503f487d5ba1b7fa801b6d15faf42a5e97d",
    sourceSha256: "c87aa5f2b0d0cda96c40c2710f220c5a3db5ebd89ccdc2afc147d86550aac252",
  },
  {
    model: "cloud-balcony", profile: "desktop",
    sha256: "147894b892d1220a2ac7a782a7a41c2ec73bf99b70ba43d2934927e49e0adf14",
    sourceSha256: "0415013d37c4565c7828d00e04554baff710d2212e3b0dc4c8299d1ee9a0e7d6",
  },
  {
    model: "cloud-balcony", profile: "mobile",
    sha256: "1e18fbbaf27c6d4e68f4736aebeab5feefda0f00a7936e26b285e6d3bdc6d0b8",
    sourceSha256: "5d4fcd6e50f14601c555a9a0cd1bdd6fbcc09d62569d208e8ab006fefd8bb2e4",
  },
  {
    model: "orangerie", profile: "desktop",
    sha256: "c6ba204a6b172b9f09d2ecc8b11698ae58cdd6c73944615df37201329f5d5589",
    sourceSha256: "b02b11fc7070ef7aff63984f1d04e594b8b5d942b31c7d194f6c01b0f2cd66e0",
  },
  {
    model: "orangerie", profile: "mobile",
    sha256: "19dd91634a27b67ac93814147caf388f71e5d27ac7b68c31f8bb6c44ddfe74f9",
    sourceSha256: "37c7a68cf98afae0c99375b65091067cc63920a6e729d74b378ac8c982777630",
  },
] as const);

export const STUDIO_STAGE_SET_REVIEW_RECEIPTS = Object.freeze(
  STUDIO_STAGE_INSPECTED_SETS.map((item): StudioBg3dAssetReviewReceipt => Object.freeze({
    schema: "toonstudio.bg3d-asset-review/1",
    receiptId: `stage-${item.model}-${item.profile}-${item.sha256.slice(0, 12)}`,
    assetId: `webtoon-${item.model}`,
    sha256: `sha256:${item.sha256}` as const,
    checkedAt: "2026-12-15T06:08:32Z",
    checker: "glbforge · glTF Validator · Studio 가져오기 · Three.js r187 WebGL · 인물 시야 검사",
    executed: true,
    reportRef: "docs/engineering/studio-3d-set-base-asset-review.receipt.txt",
    reportSha256: "sha256:c327a9fadcc960c564f87a0d1ca8a733596c38be18a8af4a8b8c920199fd3d64",
    checks: Object.freeze({
      integrity: "passed", structure: "passed", runtime: "passed", render: "passed", visual: "passed",
    }),
  })),
);
