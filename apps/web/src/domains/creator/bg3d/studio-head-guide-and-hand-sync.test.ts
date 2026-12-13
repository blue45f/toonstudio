import { describe, expect, it, vi } from "vitest";

import {
  HAND_QUICK_GRIP_PRESETS,
  HEAD_PAINT_BRUSH_PRESETS,
  applyMultiHandSyncToStageHost,
  buildFacialProportionGrid,
  mirrorHeadPaintStrokeAcrossMidline,
  resolveHeadTexturePaintHint,
  syncMultiHandPoseTargets,
} from "./studio-head-guide-and-hand-sync";

describe("studio-head-guide-and-hand-sync", () => {
  it("3D 두상 비율 격자(이마·눈썹·눈·코·입·턱선·정중선)와 텍스처 페인트 대칭 획을 생성한다", () => {
    const standard = buildFacialProportionGrid("standard-thirds");
    const anime = buildFacialProportionGrid("anime-webtoon");
    const chibi = buildFacialProportionGrid("chibi-sd");

    expect(standard.midlineX).toBe(100);
    expect(standard.horizontalLines.map((l) => l.id)).toEqual(["hairline", "brow", "eye", "nose", "mouth", "chin"]);
    // 웹툰·SD 비율은 눈 위치가 표준 3등분보다 낮게 내려오고 눈 영역이 더 크다
    expect(anime.eyeSockets[0]!.cy).toBeGreaterThan(standard.eyeSockets[0]!.cy);
    expect(chibi.eyeSockets[0]!.ry).toBeGreaterThan(standard.eyeSockets[0]!.ry);
    expect(HEAD_PAINT_BRUSH_PRESETS).toHaveLength(4);

    const mirrored = mirrorHeadPaintStrokeAcrossMidline({
      color: "#111827",
      size: 0.025,
      opacity: 0.95,
      points: [[0.35, 0.38], [0.4, 0.39]],
    });
    expect(mirrored.points).toEqual([[0.65, 0.38], [0.6, 0.39]]);

    const hint = resolveHeadTexturePaintHint(null, "전용 두상 버스트");
    expect(hint.isHeadOrSkin).toBe(true);
  });

  it("손가락 파지 6종과 다중 3D 손 모델 동시 포징 동기화(미러/병렬)를 실행한다", () => {
    expect(HAND_QUICK_GRIP_PRESETS.map((p) => p.labelKo)).toEqual([
      "스마트폰 잡기",
      "커피 컵",
      "검 자루",
      "기타 넥",
      "주먹",
      "펼친 손",
    ]);

    const joints = [
      { key: "j-l-thumb1", name: "J_Bip_L_Thumb1" },
      { key: "j-l-index1", name: "J_Bip_L_Index1" },
      { key: "j-r-thumb1", name: "J_Bip_R_Thumb1" },
      { key: "j-r-index1", name: "J_Bip_R_Index1" },
    ];

    const synced = syncMultiHandPoseTargets({
      presetId: "phone-grip",
      targets: [
        { actorId: "lead", side: "both", joints },
        { actorId: "partner", side: "right", joints },
      ],
      syncMode: "mirrored",
    });

    expect(synced.syncedActorCount).toBe(2);
    expect(Object.keys(synced.plans[0]!.vrmLeftRotations).length).toBeGreaterThan(10);
    expect(Object.keys(synced.plans[0]!.vrmRightRotations).length).toBeGreaterThan(10);
    expect(synced.plans[1]!.vrmLeftRotations).toEqual({});
    expect(synced.plans[1]!.stageJointOverrides).toHaveLength(2);

    const updateCustomModelPose = vi.fn();
    const hostResult = applyMultiHandSyncToStageHost(
      {
        customModels: [
          { id: "a1", modelId: "stage-vrm-lumi", name: "루미 캐릭터" },
          { id: "a2", modelId: "stage-vrm-erika", name: "에리카 캐릭터" },
        ],
        selectedCustomModel: { id: "a1", modelId: "stage-vrm-lumi", name: "루미 캐릭터" },
        selectedModelJoints: joints,
        updateCustomModelPose,
      },
      "coffee-cup",
      "both",
      "parallel",
    );
    expect(hostResult.syncedActorCount).toBe(1);
    expect(updateCustomModelPose).toHaveBeenCalledTimes(1);
    expect(updateCustomModelPose).toHaveBeenCalledWith("a1", expect.any(Function));
  });
});
