import { POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import type { StudioBg3dAssetReviewReceipt } from "./studio-bg3d-asset-review";
import { STUDIO_STAGE_SET_REVIEW_RECEIPTS } from "./studio-stage-set-review-receipts";
import { STUDIO_BG3D_STAGE_VISUAL_REVIEW_RECEIPTS } from "./studio-bg3d-stage-visual-review-receipts";

/**
 * 실제 glbforge 0.10.0 진단과 파일 SHA를 대조한 편집용 topology 재검토 대상이다.
 * 적용 기준은 nonManifoldEdges=0이다. 화면 표시 실패나 미술 품질 불합격을 뜻하지 않는다.
 * 프로필 예산·열린 경계·중복 위치는 이 제외 근거에 넣지 않는다. 권리 기록도 유지한다.
 * 보고서 원문은 아래 SHA로 고정하며 reportRef의 repoPath 항목과 raw stdout 증거를 확인한다.
 */
const TOPOLOGY_REVIEW = Object.freeze([
  // nonManifoldEdges=10; 실제 raw stdout SHA-256: 31a1c68af661094e15a62ed1c57d06ab0e9f3b5af8a431c79d8a4d858264427b
  {
    assetId: "ts-bg3d-webtoon_school_gate_module-authored-v1",
    sha256: "sha256:84d14b01666b77b5e6e87ea2ebdc8b82c37e6f2e095415b8d39069878f39d7e3",
    repoPath: "apps/web/public/assets/3d/environments/authored-v1/webtoon_school_gate_module.glb",
  },
  // nonManifoldEdges=67; 실제 raw stdout SHA-256: b12baaed3232fcdb9bd5801a9556cbdc92f3f699b8e70f7272fab99a13d1fd7e
  {
    assetId: "ts-bg3d-independent_bookshop-expansion-v2",
    sha256: "sha256:b946cf2059ce13a19f3f049682e298671eb4508c4411d60426a7adeb80749994",
    repoPath: "apps/web/public/assets/3d/environments/expansion-v2/independent_bookshop.glb",
  },
  // nonManifoldEdges=81; 실제 raw stdout SHA-256: 534cd9403b01d1dcb5e683370e691c16fe8dbf7ee810cd14bcfc72b42ddb82e2
  {
    assetId: "ts-bg3d-library_reading_room-expansion-v2",
    sha256: "sha256:210660a91eb8997a4ba838adf089457125f21265ba3b7a208d9da67a40124cf3",
    repoPath: "apps/web/public/assets/3d/environments/expansion-v2/library_reading_room.glb",
  },
  // nonManifoldEdges=176; 실제 raw stdout SHA-256: cb662be0ffd9c8ab28e166cb06bc43fd341869a6060c6d77d19133c2c87b5769
  {
    assetId: "ts-bg3d-park_garden_pavilion-expansion-v2",
    sha256: "sha256:56a437d2458f148512b702224162c117a56a7dc6536e7dbae683493b4796808c",
    repoPath: "apps/web/public/assets/3d/environments/expansion-v2/park_garden_pavilion.glb",
  },
  // nonManifoldEdges=3; 실제 raw stdout SHA-256: 7a031fd286857e6f6939fd357b441fb6086ece6ab052157b08525f375d203e20
  {
    assetId: "ts-bg3d-science_research_laboratory-expansion-v2",
    sha256: "sha256:b50c981ab42e71d750462d3f223d6a7e129a0dc8b257c3ea51c4a69f88893547",
    repoPath: "apps/web/public/assets/3d/environments/expansion-v2/science_research_laboratory.glb",
  },
  // nonManifoldEdges=2; 실제 raw stdout SHA-256: a3e9581f1df2cda9e4d148a4c22b4e47635625694d3ac22db6ed8c881d532ae7
  {
    assetId: "ts-bg3d-compact_apartment_interior-v6",
    sha256: "sha256:4d2772144e62f436c85dad2afd0524960d51c68bffc3129a359c04a1875e0029",
    repoPath: "apps/web/public/assets/3d/environments/refined-v6/compact_apartment_interior.glb",
  },
  // nonManifoldEdges=2; 실제 raw stdout SHA-256: fa10222c9b1283a1ca1e9200298eaae59b1bc8435d80ef1fb3a2d347176dac5a
  {
    assetId: "ts-bg3d-korean_school_rooftop-v6",
    sha256: "sha256:51b2a7c6b3500252b07f86fe8d7389d250a471c13aff906518a791492563b75c",
    repoPath: "apps/web/public/assets/3d/environments/refined-v6/korean_school_rooftop.glb",
  },
  // nonManifoldEdges=8; 실제 raw stdout SHA-256: afc6e1b7e6e6d1531b1594b2a5a9d05b71233d05008bcb5802b9a015a9b3c5cc
  {
    assetId: "ts-bg3d-webtoon_corner_store_facade-v7",
    sha256: "sha256:58be959e95a56492b204ba8031b6d919265b9cb4dd2a7a758e2439ef76306f29",
    repoPath: "apps/web/public/assets/3d/environments/webtoon-v7/webtoon_corner_store_facade.glb",
  },
] as const);

/** 최종 GLB의 해시·바이트 수와 실제 glbforge 보고서를 대조했다. 렌더·미술·제품 import 승인은 별도다. */
const PROP_TECHNICAL_REVIEW = Object.freeze([
  {
    assetId: "ts-bg3d-neighborhood-bench-meshy-v1",
    sha256: "sha256:fb752a3aa6fe29942252c094d9501bde82b09116380ba23bf671661ab7ccdadf",
    reportRef: "reviewed-props/neighborhood-bench-desktop.glb.analysis.json",
    reportSha256: "sha256:b7c31e278a91a87db5ecd3e4ac38bd17dd37f397d2ebcd0d496d8d3a46fabae9",
  },
  {
    assetId: "ts-bg3d-neighborhood-bench-meshy-v1-mobile",
    sha256: "sha256:94b930ac713692a54018a77d3d4d5ea94b4710229dccc38c2b48ae9cd66738b3",
    reportRef: "reviewed-props/neighborhood-bench-mobile.glb.analysis.json",
    reportSha256: "sha256:c780bc115c5f0723348dff58c9636eb954aaf557dae3b7a8c22542108c497a54",
  },
  {
    assetId: "ts-bg3d-study-desk-meshy-v1",
    sha256: "sha256:bacfec3f0aa16933cd4ea12957ba282f405c626c474215b372680d17ee4c2fc5",
    reportRef: "reviewed-props/study-desk-desktop.glb.analysis.json",
    reportSha256: "sha256:abb5bc385853fd910a5672c50be51fee3927d45c68fc6a34016d3070b0b082e4",
  },
  {
    assetId: "ts-bg3d-study-desk-meshy-v1-mobile",
    sha256: "sha256:f7552df6f35c1878361deac0bc4e55df0bdd7764fe392ee2ee8dbd0dd0561cc9",
    reportRef: "reviewed-props/study-desk-mobile.glb.analysis.json",
    reportSha256: "sha256:1738b3f6cafe3238dbe60b971814e868a19419be50e8243dd0dca743ca2e41ee",
  },
  {
    assetId: "ts-bg3d-reading-lamp-meshy-v1",
    sha256: "sha256:dfd3d3b02566ed050ebe6b84d8bf6b0651b43068798390689f309bca6e81ea06",
    reportRef: "reviewed-props/reading-lamp-desktop.glb.analysis.json",
    reportSha256: "sha256:a59bfe6ed7a0a5805c9cf25cf6bfc2b197047ff34865b1b25803f69f090566f1",
  },
  {
    assetId: "ts-bg3d-reading-lamp-meshy-v1-mobile",
    sha256: "sha256:48d84cf8ba80ade23a58e3a472c466ac1cf9241eb791431e6059a334ba193bf6",
    reportRef: "reviewed-props/reading-lamp-mobile.glb.analysis.json",
    reportSha256: "sha256:f61341c8bb0ee5da31080a0a6ea3739c88c582fa4bdcf6c72b1cb8bba5c45f7b",
  },
] as const);

// 카탈로그를 교체해도 이전 파일의 검수 기록을 새 해시에 자동으로 승계하지 않는다.
const WORKSHOP_REVIEWS = [
  {
    assetId: "caster-wheel-bench", sha256: "sha256:b527c7d685f7a7d90982988bfac4b2c859d0873d47644b3eeaaf48e89c167fb3",
    checkedAt: "2026-12-27T11:20:02.458Z",
    reportSha256: "sha256:353e413da337073bde730bca5844c1421f56fe3752a0e66071de92df8a4bad0b",
  },
  {
    assetId: "clay-flower-vase", sha256: "sha256:8fc40e01cb82ab36afb8b09fb72592882bd2ebf271cbe959ab101b59dedd87f7",
    checkedAt: "2026-12-27T11:20:04.318Z",
    reportSha256: "sha256:6ec021ad2ff2869eafd2e220aa699b93d516519606cba9d9d5120f453f3e7c65",
  },
  {
    assetId: "ceramic-courier", sha256: "sha256:21a586473843a06f428d223fcc379c683b24bd69b46e9fbb594de9864c0385c3",
    checkedAt: "2026-12-27T11:20:03.399Z",
    reportSha256: "sha256:d051cfdf010343554b9c77bce631a3c4c56128eefb2cc753b24ee18f92540e2c",
  },
  {
    assetId: "teahouse-porch", sha256: "sha256:d4fe292c1372c47e3792a3158e797252434c5d27d5adf76f05dfc1ae44cee1ba",
    checkedAt: "2026-12-27T11:54:31.241Z",
    reportSha256: "sha256:62e0252b0dc695c0c1e904bd368663166fa9c97d0586afcc478996534a59ad0f",
  },
  {
    assetId: "eclipse-key", sha256: "sha256:5f07ccc39c6356fbf415a3aec8665370fe8a3aab45a369d1acc981ab0ab0b1d1",
    checkedAt: "2026-12-27T10:50:28.726Z",
    reportSha256: "sha256:ba3b7c52158785bff18dc699757377e4c0be21af32e695af8be8d96a1f877018",
  },
  {
    assetId: "cafe-handled-cup", sha256: "sha256:74304f86f453aab3aa67e791c1970e11581b48d3d34695d383c456ca1c2828c7",
    checkedAt: "2026-12-27T10:50:26.849Z",
    reportSha256: "sha256:476afa1546eb5fc45e86b2833497aca15ad8ba47c00c90cb21abcb6fd78ecb52",
  },
  {
    assetId: "album-camera", sha256: "sha256:15fb9c4b3bb1dd23ae5e8abdd21d7e44537c1db983cdd52fbe54be5c6a8ceebc",
    checkedAt: "2026-12-27T10:50:25.222Z",
    reportSha256: "sha256:ecf829bd02a023083d08eb6934aad0cd87301dd227bca7b4d82cb99467405152",
  },
  {
    assetId: "moon-bookcase", sha256: "sha256:155dba4d40226139f1e7462066cf4550373f38dafdbdc10af01c9163a21d4aae",
    checkedAt: "2026-12-27T10:23:25.066Z",
    reportSha256: "sha256:dde4f4ea6ccc175af2c00ededc4dce8d184ace4a0488e1572a03927af5a8874e",
  },
  {
    assetId: "ceramic-market", sha256: "sha256:a638012140e55d8a7b1528bb53ffcb052033916ab5ebbd2ff83fe36e540db714",
    checkedAt: "2026-12-27T10:23:24.194Z",
    reportSha256: "sha256:627a1ea91ea3414c8c7a65943c855805ff903c9123e5920726c7461d4a3e2355",
  },
  {
    assetId: "city-photo-kiosk", sha256: "sha256:d01dfb5db9633c2ee674a837ee02e19938c87eff6d36ece38fbf67d38c192563",
    checkedAt: "2026-12-27T10:23:24.479Z",
    reportSha256: "sha256:3afb0269b038907c43192713d18a94e0eafb92dcb9f702987a8876c15abe2f52",
  },
  {
    assetId: "ceramic-workshop", sha256: "sha256:94ce2f0c3edc41de3b05c7df5c9e46e20852aa7e0ee32dd5c599afda21b79caf",
    checkedAt: "2026-12-27T08:48:23.108Z",
    reportSha256: "sha256:bbc198da184a88873c56e52ed1115216ff260764e990d5004048282f94bb9082",
  },
  {
    assetId: "gallery-runner", sha256: "sha256:dafc9fc13136ae41e89f19a148b552c40f234b72cda9dcce464f1cbb5622a500",
    checkedAt: "2026-12-27T08:48:27.722Z",
    reportSha256: "sha256:ca96cf1385ff5d2326592a9f5bca8b479449fe69becb7727acd3161e86807a3f",
  },
  {
    assetId: "heroine-scribe", sha256: "sha256:9ec03a2b810b388058896eab32951e1993ade48c34e08378c56324c0727693a4",
    checkedAt: "2026-12-27T08:48:31.184Z",
    reportSha256: "sha256:0ce0ba45b33cfb846dd4b56adaf692871b3c480bc19015fffff58c3146866667",
  },
  {
    assetId: "pottery-mentor", sha256: "sha256:2e18f5d473f9e2536e541a814ed64712bb4ca4eb6e3f3f5756cdf457cfcadb1a",
    checkedAt: "2026-12-27T12:44:52.246Z",
    reportSha256: "sha256:bd555bd5763ab8f1d664119bad7cfd1922adffce5272b06379a046d80bba6598",
  },
] as const;

export const STUDIO_BG3D_ASSET_REVIEW_RECEIPTS: readonly StudioBg3dAssetReviewReceipt[] = Object.freeze([
  Object.freeze({
    schema: "toonstudio.bg3d-asset-review/1",
    receiptId: `technical-${POTTERY_WHEEL.sha256.slice(7)}`,
    assetId: POTTERY_WHEEL.id,
    sha256: POTTERY_WHEEL.sha256,
    checkedAt: "2026-12-26T11:19:14.473Z",
    checker: "Blender 5.3.0 · glTF Validator · glbforge desktop-hero / mobile-hero",
    executed: true,
    reportRef: "apps/web/public/assets/3d/toonstudio-props/pottery-wheel.json",
    reportSha256: "sha256:ddd141d3671fb903855088d1cc83df561fd996fd88a41aa44c7c1de4853f2544",
    checks: Object.freeze({
      integrity: "passed", structure: "passed", geometry: "passed", topology: "passed", grounding: "passed", textures: "passed",
    }),
  }),
  ...WORKSHOP_REVIEWS.map((record): StudioBg3dAssetReviewReceipt => Object.freeze({
    schema: "toonstudio.bg3d-asset-review/1",
    receiptId: `technical-${record.sha256.slice(7)}`,
    ...record,
    checker: "Blender 4.3.2 · glTF Validator · @glbforge/core 0.4.0 desktop-hero / mobile-hero",
    executed: true,
    reportRef: `apps/web/public/assets/3d/toonstudio-props/workshop/${record.assetId}.json`,
    checks: Object.freeze({
      integrity: "passed", structure: "passed", geometry: "passed", topology: "passed", grounding: "passed", textures: "passed",
    }),
  })),
  ...STUDIO_BG3D_STAGE_VISUAL_REVIEW_RECEIPTS,
  ...STUDIO_STAGE_SET_REVIEW_RECEIPTS,
  ...TOPOLOGY_REVIEW.map((record): StudioBg3dAssetReviewReceipt => Object.freeze({
    schema: "toonstudio.bg3d-asset-review/1",
    receiptId: `topology-${record.sha256.slice(7)}`,
    assetId: record.assetId,
    sha256: record.sha256,
    checkedAt: "2026-12-14T06:07:02.148Z",
    checker: "glbforge@0.10.0 · editable-topology-zero-nonmanifold",
    executed: true,
    reportRef: `actual-audit/glbforge-final.json#${record.repoPath}`,
    reportSha256: "sha256:d3f6fd6e78e651aad2ca715a016249366b204838d07085f2cba1fb568c81d5fa",
    checks: Object.freeze({ topology: "failed" }),
  })),
  ...PROP_TECHNICAL_REVIEW.map((record): StudioBg3dAssetReviewReceipt => Object.freeze({
    schema: "toonstudio.bg3d-asset-review/1",
    receiptId: `technical-${record.sha256.slice(7)}`,
    assetId: record.assetId,
    sha256: record.sha256,
    checkedAt: "2026-12-14T06:27:15Z",
    checker: "glbforge@0.10.0 · 파일/보고서 SHA 대조",
    executed: true,
    reportRef: record.reportRef,
    reportSha256: record.reportSha256,
    // textures는 보고서의 형식·치수·프로필 예산 검사다. 시각 완성도 점수가 아니다.
    checks: Object.freeze({ integrity: "passed", geometry: "passed", topology: "passed", grounding: "passed", textures: "passed" }),
  })),
]);
