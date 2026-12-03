/**
 * 얼굴 파츠 추천(G05) — 신뢰도 판단(작은 얼굴 · 고개 돌림 · 감은 눈 · 벌린 입 · 잘린 윤곽), 신뢰도 문턱, 수동 6점 경로,
 * 사진 기준 순위와 근거 문구, STC 프로필 변환을 합성 표식점으로 본다.
 */
import { describe, expect, it } from "vitest";

import { analyzeFaceMatchKeypoints, buildFaceMatchReport, FACE_MATCH_MANUAL_CONFIDENCE } from "./character-face-match-analysis";
import {
  faceMatchKeypointsFromLandmarks,
  faceMatchKeypointsFromManualPoints,
  faceMatchManualPointsFromKeypoints,
  type FaceMatchKeypoints,
} from "./character-face-match-descriptors";
import index from "./character-face-match-index.json";
import { FACE_MATCH_CATEGORY_GATE, faceMatchConfidenceLabel, rankFaceMatchCategory, type CharacterFaceMatchIndex } from "./character-face-match-rank";
import { stcProfileFromFaceMatchReport } from "./character-face-match-stc-profile";
import { AVERAGE_PHOTO_FACE, syntheticLandmarks, type Placement, type SyntheticFace } from "./character-face-match-test-fixtures";

const INDEX = index as CharacterFaceMatchIndex;
const PLACE: Placement = { scale: 120, rotationDeg: 0, x: 500, y: 380, width: 1000, height: 1000 };

function keypoints(face: SyntheticFace = AVERAGE_PHOTO_FACE, placement: Placement = PLACE): FaceMatchKeypoints {
  return faceMatchKeypointsFromLandmarks(syntheticLandmarks(face, placement), placement.width, placement.height)!;
}

function analyze(face: SyntheticFace = AVERAGE_PHOTO_FACE, placement: Placement = PLACE) {
  return analyzeFaceMatchKeypoints({ keypoints: keypoints(face, placement), source: "detected", imageWidth: placement.width, imageHeight: placement.height })!;
}

describe("analyzeFaceMatchKeypoints", () => {
  it("크고 정면인 얼굴은 모든 항목이 높은 신뢰도다", () => {
    const analysis = analyze();
    expect(analysis.overall).toBe(1);
    expect(analysis.suggestManual).toBe(false);
    expect(analysis.notes).toEqual([]);
    expect(Object.values(analysis.confidence).every((value) => value === 1)).toBe(true);
  });

  it("작은 얼굴 · 고개 돌림은 전체 신뢰도를 낮추고 문턱 아래면 수동 6점을 권한다", () => {
    const small = analyze(AVERAGE_PHOTO_FACE, { ...PLACE, scale: 30 });
    expect(small.overall).toBeLessThan(0.6);
    expect(small.notes.join(" ")).toContain("얼굴이 작게");
    const tiny = analyze(AVERAGE_PHOTO_FACE, { ...PLACE, scale: 20 });
    expect(tiny.suggestManual).toBe(true);
    // 코끝을 옆으로 밀어 고개를 돌린 얼굴을 흉내 낸다.
    const turned = keypoints();
    const shifted = { ...turned, noseTip: { x: turned.noseTip.x + PLACE.scale * 0.3, y: turned.noseTip.y } };
    const yaw = analyzeFaceMatchKeypoints({ keypoints: shifted, source: "detected", imageWidth: 1000, imageHeight: 1000 })!;
    expect(yaw.overall).toBeLessThan(0.45);
    expect(yaw.suggestManual).toBe(true);
    expect(yaw.notes.join(" ")).toContain("고개가 옆으로");
  });

  it("감은 눈 · 벌린 입 · 잘린 윤곽은 그 범주 항목만 낮춘다", () => {
    const closed = analyze({ ...AVERAGE_PHOTO_FACE, eyeHeight: 0.03 });
    expect(closed.confidence.eyeTilt).toBeLessThan(0.5);
    expect(closed.confidence.eyeSpacing).toBe(1);
    const open = analyze({ ...AVERAGE_PHOTO_FACE, mouthGap: 0.2 });
    expect(open.confidence.lipRatio).toBeLessThan(0.5);
    expect(open.confidence.noseLength).toBe(1);
    const clipped = analyze(AVERAGE_PHOTO_FACE, { ...PLACE, y: 120 });
    expect(clipped.confidence.jawMid).toBeLessThan(0.5);
    expect(clipped.notes.join(" ")).toContain("잘려");
  });

  it("수동 6점은 잴 수 있는 항목만 일정한 신뢰도로 내고 눈 모양은 측정하지 않는다", () => {
    const manualPoints = faceMatchManualPointsFromKeypoints(keypoints());
    const analysis = analyzeFaceMatchKeypoints({ keypoints: faceMatchKeypointsFromManualPoints(manualPoints), source: "manual", imageWidth: 1000, imageHeight: 1000 })!;
    expect(analysis.source).toBe("manual");
    expect(Object.values(analysis.confidence).every((value) => value === FACE_MATCH_MANUAL_CONFIDENCE)).toBe(true);
    const report = buildFaceMatchReport(INDEX, analysis, "drawing");
    const eyes = report.categories.find((category) => category.category === "eyes")!;
    expect(eyes.status).toBe("uncertain");
    expect(eyes.preselectedId).toBeNull();
    for (const id of ["face-shape", "nose", "mouth"] as const) {
      const category = report.categories.find((item) => item.category === id)!;
      expect(category.status, id).toBe("ranked");
      expect(category.candidates).toHaveLength(3);
      expect(category.preselectedId).toBe(category.candidates[0]!.entryId);
    }
  });
});

describe("rank (사진 기준)", () => {
  it("평균 얼굴은 범주마다 후보 3개와 1위 미리 선택을 낸다", () => {
    const report = buildFaceMatchReport(INDEX, analyze(), "photo");
    expect(report.categories.map((category) => category.category)).toEqual(["face-shape", "eyes", "nose", "mouth"]);
    for (const category of report.categories) {
      expect(category.status).toBe("ranked");
      expect(category.candidates).toHaveLength(3);
      expect(category.candidates[0]!.distance).toBeLessThanOrEqual(category.candidates[1]!.distance);
      expect(category.preselectedId).toBe(category.candidates[0]!.entryId);
    }
    expect(report.categories.find((category) => category.category === "nose")!.reasons).toEqual(["평균에 가까워요"]);
  });

  it("눈꼬리가 올라간 얼굴은 올라간 눈을, 처진 얼굴은 처진 눈을 고르고 근거에 각도를 적는다", () => {
    const up = buildFaceMatchReport(INDEX, analyze({ ...AVERAGE_PHOTO_FACE, eyeTiltDeg: 12 }), "photo").categories[1]!;
    expect(up.reasons[0]).toBe("눈꼬리 +8°");
    expect(["eyes:cat", "eyes:sharp", "eyes:shonen"]).toContain(up.candidates[0]!.entryId);
    const down = buildFaceMatchReport(INDEX, analyze({ ...AVERAGE_PHOTO_FACE, eyeTiltDeg: -6 }), "photo").categories[1]!;
    expect(down.reasons[0]).toBe("눈꼬리 -10°");
    expect(["eyes:droopy", "eyes:sleepy"]).toContain(down.candidates[0]!.entryId);
  });

  it("긴 얼굴은 긴 얼굴형을, 넓은 입은 넓은 입을 앞에 둔다", () => {
    const long = buildFaceMatchReport(INDEX, analyze({ ...AVERAGE_PHOTO_FACE, lowerFace: 2.25 }), "photo").categories[0]!;
    expect(["face-shape:long", "face-shape:sharp"]).toContain(long.candidates[0]!.entryId);
    const wide = buildFaceMatchReport(INDEX, analyze({ ...AVERAGE_PHOTO_FACE, mouthWidth: 0.98, lipHeight: 0.36 }), "photo").categories[3]!;
    expect(wide.reasons.join(" ")).toContain("입 너비 +");
    expect(["mouth:teeth-smile", "mouth:wide-grin"]).toContain(wide.candidates[0]!.entryId);
  });

  it("신뢰도가 문턱보다 낮은 범주는 후보를 보여 주되 미리 고르지 않는다", () => {
    const analysis = analyze();
    const low = Object.fromEntries(Object.keys(analysis.confidence).map((id) => [id, FACE_MATCH_CATEGORY_GATE / 2]));
    const result = rankFaceMatchCategory(INDEX, "nose", analysis.descriptors, low, "photo");
    expect(result.status).toBe("uncertain");
    expect(result.preselectedId).toBeNull();
    expect(result.candidates).toHaveLength(3);
    expect(faceMatchConfidenceLabel(result.confidence)).toBe("낮음");
    const none = rankFaceMatchCategory(INDEX, "eyes", { lowerFace: 1.9 }, { lowerFace: 1 }, "photo");
    expect(none.status).toBe("unmeasured");
    expect(none.candidates).toEqual([]);
  });

  it("STC 프로필로 옮기면 기하 항목만 채우고 헤어 · 색은 확인이 필요하다고 표시한다", () => {
    const report = buildFaceMatchReport(INDEX, analyze({ ...AVERAGE_PHOTO_FACE, eyeTiltDeg: 12, noseWidth: 0.7 }), "photo");
    const profile = stcProfileFromFaceMatchReport(report);
    expect(profile.source).toBe("provider");
    expect(profile.eyeTilt).toBe("up");
    expect(profile.noseWidth).toBe("high");
    expect(profile.confidence?.hairColor).toBe(0);
    expect(profile.confidence?.eyeTilt).toBe(1);
  });
});
