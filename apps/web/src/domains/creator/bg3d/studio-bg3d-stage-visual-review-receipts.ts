import { isStudioBg3dAssetReviewReceipt, type StudioBg3dAssetReviewReceipt } from "./studio-bg3d-asset-review";

/** 원본 파일과 실제 이미지의 정확한 식별자를 보존한 시각 관찰 기록. */
export const STUDIO_BG3D_STAGE_VISUAL_OBSERVATIONS = Object.freeze({
  "schema": "toonstudio.stage-background-visual-observations/1",
  "reviewedAt": "2026-12-14T07:23:36Z",
  "scope": "원본 SHA가 같은 Blender 4뷰와 제품 Three 4뷰의 시각 관찰. 신규 선택 보류 근거이며 전체 편집기 입장·저장·미술적 품질 승인이나 원본 삭제 판정이 아니다.",
  "sourceReview": {
    "path": "extended-review/provider-runtime21-review.json",
    "sha256": "e208076f6523fa6588b2066736b8642d6178c61de8693690f653277147884f6a"
  },
  "models": [
    {
      "assetId": "tripo-stage-vip-hospital-ward",
      "sha256": "b6c092b1ee1273447e813d685fcda11f9d155c3eda89eb55e11107b3bacf047f",
      "repoPath": "apps/web/public/models/tripo3d-mcp/tripo_modern_vip_hospital_ward.glb",
      "observedDefectKo": "앞·뒤·사선·위 뷰 모두 침대와 주변 구조가 삼각 조각처럼 끊기고 비어 보인다. 밝은 조각과 파란 조각, 바깥 프레임 일부만 이어져 온전한 병실 배경으로 쓰기 어렵다.",
      "comparisonKo": "Blender atlas-06 block 1의 동일 파편화가 Three에서도 재현된다. 단순한 Blender 전용 표시 문제로 볼 근거가 없다. 원본 재질은 FrontSide이며 정확한 원인(형상·와인딩·재질)은 별도 조사 대상이다.",
      "decision": "hold-new-selection",
      "sourceBytesPreserved": true,
      "runtimeTechnicalStatus": "rendered",
      "wholeEditorAdmissionTested": false,
      "artworkApproved": false,
      "runtimeReport": {
        "path": "extended-qa/actual-three-runtime-21-v2/report.json",
        "sha256": "c6285d58ae3daeb5e4771ed46593d2022bbb7c4d23f6119100887a604da81a41"
      },
      "blenderAtlas": {
        "path": "visual-review/atlas-06.png",
        "sha256": "ffe86506d04792e62ba5e192a94037d09b5455e636c4b60de88529ee7b272947",
        "blockIndex": 1
      },
      "threeAtlas": {
        "path": "extended-review/runtime-02.png",
        "sha256": "103550ce1c93d3ab84936b39d0779da34bba7bd1be472884fd1b2b28d2ca954d",
        "blockIndex": 3
      },
      "views": [
        "front",
        "three-quarter",
        "back",
        "top"
      ],
      "sourceReviewModelIndex": 18
    },
    {
      "assetId": "tripo-stage-supreme-courtroom",
      "sha256": "17661b88057a73eb1a7122e37d2b5f2d24f7c1058a6b2005e504ff6a902f7545",
      "repoPath": "apps/web/public/models/tripo3d-mcp/tripo_quad_korean_courtroom_bench.glb",
      "observedDefectKo": "사선과 위 뷰에서는 목재 법정 단상이 식별되지만, 앞·뒤 뷰에서 단상과 책상에 큰 수평·대각 결손이 보이고 작은 물체가 떨어져 떠 있다. 여러 카메라 방향을 쓰는 배경으로는 불안정하다.",
      "comparisonKo": "Blender atlas-06 block 4와 같은 방향별 큰 결손을 Three에서도 확인했다. 실제 Three 재질은 DoubleSide이므로 단순한 뒷면 컬링 해제만으로 해결된다고 주장할 수 없다.",
      "decision": "hold-new-selection",
      "sourceBytesPreserved": true,
      "runtimeTechnicalStatus": "rendered",
      "wholeEditorAdmissionTested": false,
      "artworkApproved": false,
      "runtimeReport": {
        "path": "extended-qa/actual-three-runtime-21-v2/report.json",
        "sha256": "c6285d58ae3daeb5e4771ed46593d2022bbb7c4d23f6119100887a604da81a41"
      },
      "blenderAtlas": {
        "path": "visual-review/atlas-06.png",
        "sha256": "ffe86506d04792e62ba5e192a94037d09b5455e636c4b60de88529ee7b272947",
        "blockIndex": 4
      },
      "threeAtlas": {
        "path": "extended-review/runtime-02.png",
        "sha256": "103550ce1c93d3ab84936b39d0779da34bba7bd1be472884fd1b2b28d2ca954d",
        "blockIndex": 4
      },
      "views": [
        "front",
        "three-quarter",
        "back",
        "top"
      ],
      "sourceReviewModelIndex": 19
    },
    {
      "assetId": "tripo-stage-kpop-dance-studio",
      "sha256": "f8ebb42559a42ec763ccfa61755a54f728e05e2bf2fd16bde8d2f28dc7b976f6",
      "repoPath": "apps/web/public/models/tripo3d-mcp/tripo_quad_kpop_dance_practice_studio.glb",
      "observedDefectKo": "바닥·벽이 온전한 직사각형 방을 이루지 않고 긴 삼각 평면으로 접히거나 교차한다. 막대·스탠드 일부는 보이지만 실내 배경 실루엣이 유지되지 않는다.",
      "comparisonKo": "Blender atlas-06 block 6의 접힘·교차가 Three에서도 재현된다. 실제 Three 재질은 DoubleSide이며 이 4뷰만으로 정확한 생성·내보내기 원인을 단정하지 않는다.",
      "decision": "hold-new-selection",
      "sourceBytesPreserved": true,
      "runtimeTechnicalStatus": "rendered",
      "wholeEditorAdmissionTested": false,
      "artworkApproved": false,
      "runtimeReport": {
        "path": "extended-qa/actual-three-runtime-21-v2/report.json",
        "sha256": "c6285d58ae3daeb5e4771ed46593d2022bbb7c4d23f6119100887a604da81a41"
      },
      "blenderAtlas": {
        "path": "visual-review/atlas-06.png",
        "sha256": "ffe86506d04792e62ba5e192a94037d09b5455e636c4b60de88529ee7b272947",
        "blockIndex": 6
      },
      "threeAtlas": {
        "path": "extended-review/runtime-02.png",
        "sha256": "103550ce1c93d3ab84936b39d0779da34bba7bd1be472884fd1b2b28d2ca954d",
        "blockIndex": 5
      },
      "views": [
        "front",
        "three-quarter",
        "back",
        "top"
      ],
      "sourceReviewModelIndex": 20
    }
  ]
} as const);

/** 양쪽 뷰어에서 확인한 시각 결함만 기록한다. 로딩 성공을 미술적 승인으로 바꾸지 않는다. */
export const STUDIO_BG3D_STAGE_VISUAL_REVIEW_RECEIPTS: readonly StudioBg3dAssetReviewReceipt[] = Object.freeze(
  STUDIO_BG3D_STAGE_VISUAL_OBSERVATIONS.models.map((model) => {
    const receipt: StudioBg3dAssetReviewReceipt = {
      schema: "toonstudio.bg3d-asset-review/1",
      receiptId: `stage-visual-${model.sha256}`,
      assetId: model.assetId,
      sha256: `sha256:${model.sha256}`,
      checkedAt: STUDIO_BG3D_STAGE_VISUAL_OBSERVATIONS.reviewedAt,
      checker: "Blender 4뷰 · 제품 Three 4뷰 · 원본 SHA 대조",
      executed: true,
      reportRef: `${STUDIO_BG3D_STAGE_VISUAL_OBSERVATIONS.sourceReview.path}#/models/${model.sourceReviewModelIndex}`,
      reportSha256: `sha256:${STUDIO_BG3D_STAGE_VISUAL_OBSERVATIONS.sourceReview.sha256}`,
      checks: Object.freeze({ visual: "failed" }),
    };
    if (!isStudioBg3dAssetReviewReceipt(receipt)) throw new Error("3D 배경 시각 검토 기록을 확인해 주세요.");
    return Object.freeze(receipt);
  }),
);
