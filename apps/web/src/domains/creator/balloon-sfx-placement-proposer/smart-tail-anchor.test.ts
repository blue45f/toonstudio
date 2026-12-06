import { describe, expect, it } from "vitest";

import {
  CUT_COMPOSITION_PRESETS,
  DEFAULT_CUT_HEIGHT,
  DEFAULT_CUT_WIDTH,
  DEFAULT_SAFE_MARGIN,
  SMART_BALLOON_GEOMETRY_META,
  SMART_BALLOON_KINDS,
  computeMagneticTailAnchor,
  getCutPreset,
  mapBalloonStyleToSmartKind,
  mapEmotionToneToSmartKind,
  rectIntersectionArea,
  resolveSpeakerMouthAnchor,
  type ProtectedZone,
  type RectBox,
  type SmartBalloonKind,
} from "./index";

const FACE_BOX: RectBox = { x: 260, y: 420, width: 280, height: 320 };
const EYES_BOX: RectBox = { x: 300, y: 510, width: 200, height: 70 };

describe("1. 화자 입·턱 랜드마크 해석 (resolveSpeakerMouthAnchor)", () => {
  it("명시적 mouthLandmark와 jawLandmark가 주어지면 신뢰도 1로 정확히 사용한다", () => {
    const anchor = resolveSpeakerMouthAnchor({
      mouthLandmark: { x: 402, y: 668 },
      jawLandmark: { x: 400, y: 718 },
      faceBox: FACE_BOX,
      eyesBox: EYES_BOX,
    });
    expect(anchor.source).toBe("mouth-landmark");
    expect(anchor.confidence).toBe(1);
    expect(anchor.mouth).toEqual({ x: 402, y: 668 });
    expect(anchor.jaw).toEqual({ x: 400, y: 718 });
    expect(anchor.faceBox).toEqual(FACE_BOX);
    expect(anchor.eyesBox).toEqual(EYES_BOX);
  });

  it("jawLandmark만 주어지면 턱 위쪽으로 입 좌표를 보정해 추정한다", () => {
    const front = resolveSpeakerMouthAnchor({ jawLandmark: { x: 400, y: 720 }, faceBox: FACE_BOX, facing: "front" });
    const left = resolveSpeakerMouthAnchor({ jawLandmark: { x: 400, y: 720 }, faceBox: FACE_BOX, facing: "left" });
    const right = resolveSpeakerMouthAnchor({ jawLandmark: { x: 400, y: 720 }, faceBox: FACE_BOX, facing: "right" });

    expect(front.source).toBe("jaw-landmark");
    expect(front.mouth.y).toBeLessThan(front.jaw.y);
    expect(left.mouth.x).toBeLessThan(front.mouth.x);
    expect(right.mouth.x).toBeGreaterThan(front.mouth.x);
  });

  it("faceBox와 eyesBox만으로 눈 아래 하안부 비율에 맞춰 입·턱 좌표를 산출한다", () => {
    const front = resolveSpeakerMouthAnchor({ faceBox: FACE_BOX, eyesBox: EYES_BOX, facing: "front" });
    const facingLeft = resolveSpeakerMouthAnchor({ faceBox: FACE_BOX, eyesBox: EYES_BOX, facing: "left" });
    const facingRight = resolveSpeakerMouthAnchor({ faceBox: FACE_BOX, eyesBox: EYES_BOX, facing: "right" });

    expect(front.source).toBe("face-box-estimate");
    expect(front.mouth.y).toBeGreaterThan(EYES_BOX.y + EYES_BOX.height);
    expect(front.mouth.y).toBeLessThan(FACE_BOX.y + FACE_BOX.height);
    expect(front.jaw.y).toBeGreaterThan(front.mouth.y);
    expect(facingLeft.mouth.x).toBeLessThan(front.mouth.x);
    expect(facingRight.mouth.x).toBeGreaterThan(front.mouth.x);
  });

  it("2인 대치 보호 영역에서 speakerZoneId 또는 referencePoint 기준으로 올바른 화자를 선택한다", () => {
    const standoff = getCutPreset("two-person-standoff");
    const byId = resolveSpeakerMouthAnchor({
      protectedZones: standoff.protectedZones,
      speakerZoneId: "z-face-r",
    });
    expect(byId.source).toBe("protected-zone-match");
    expect(byId.matchedZoneId).toBe("z-face-r");
    expect(byId.mouth.x).toBeGreaterThan(500);

    const nearLeft = resolveSpeakerMouthAnchor({
      protectedZones: standoff.protectedZones,
      referencePoint: { x: 140, y: 240 },
    });
    expect(nearLeft.matchedZoneId).toBe("z-face-l");
    expect(nearLeft.mouth.x).toBeLessThan(300);
  });

  it("얼굴·랜드마크 정보가 없을 때도 폴백 기준점을 안전하게 반환한다", () => {
    const withRef = resolveSpeakerMouthAnchor({ referencePoint: { x: 250, y: 310 } });
    expect(withRef.source).toBe("fallback-reference");
    expect(withRef.mouth).toEqual({ x: 250, y: 310 });

    const bare = resolveSpeakerMouthAnchor({ canvasWidth: 800, canvasHeight: 1200 });
    expect(bare.source).toBe("fallback-reference");
    expect(bare.mouth).toEqual({ x: 400, y: 660 });
  });

  it("비유한 좌표나 비양수 박스 크기는 RangeError로 거부한다", () => {
    expect(() => resolveSpeakerMouthAnchor({ mouthLandmark: { x: Number.NaN, y: 100 } })).toThrow(RangeError);
    expect(() => resolveSpeakerMouthAnchor({ faceBox: { x: 0, y: 0, width: 0, height: 100 } })).toThrow(RangeError);
  });
});

describe("2. 자석식 말풍선 꼬리 앵커링 및 본체 충돌 회피 (computeMagneticTailAnchor)", () => {
  it("말풍선이 얼굴 위쪽에 있을 때 입 랜드마크 방향으로 정확히 자석 스냅된다", () => {
    const result = computeMagneticTailAnchor({
      balloonBox: { x: 80, y: 180, width: 250, height: 110 },
      bubbleKind: "normal",
      mouthTarget: { x: 400, y: 668 },
      faceBox: FACE_BOX,
      eyesBox: EYES_BOX,
    });

    expect(result.hasTail).toBe(true);
    expect(result.tailStyle).toBe("pointed");
    expect(result.bodyRepositioned).toBe(false);
    expect(result.faceClearanceSatisfied).toBe(true);
    expect(result.marginClearanceSatisfied).toBe(true);
    expect(result.avoidsEyes).toBe(true);
    expect(result.aimAlignmentDeg).toBeLessThanOrEqual(20);
    expect(result.tailDirection).toBe("bottom-right");
    expect(result.tailTipX).toBeGreaterThan(result.tailOriginX);
    expect(result.tailTipY).toBeGreaterThan(result.tailOriginY);
    expect(result.svgTailPath.startsWith("M ")).toBe(true);
    expect(result.svgTailPath.endsWith(" Z")).toBe(true);
    expect(result.tailCurveControl).not.toBeNull();
  });

  it("말풍선이 얼굴 경계 위에 겹쳐 놓이면 본체를 얼굴·여백 밖으로 자동 이동시킨다", () => {
    const overlappingBox: RectBox = { x: 290, y: 470, width: 240, height: 104 };
    const result = computeMagneticTailAnchor({
      balloonBox: overlappingBox,
      bubbleKind: "normal",
      faceBox: FACE_BOX,
      eyesBox: EYES_BOX,
      safeMargin: DEFAULT_SAFE_MARGIN,
    });

    expect(result.bodyRepositioned).toBe(true);
    expect(result.bodyDisplacementPx).toBeGreaterThan(0);
    expect(result.faceClearanceSatisfied).toBe(true);
    expect(result.marginClearanceSatisfied).toBe(true);
    expect(rectIntersectionArea(result.balloonBox, FACE_BOX)).toBe(0);
    expect(rectIntersectionArea(result.balloonBox, EYES_BOX)).toBe(0);
    expect(result.balloonBox.x).toBeGreaterThanOrEqual(DEFAULT_SAFE_MARGIN);
    expect(result.balloonBox.y).toBeGreaterThanOrEqual(DEFAULT_SAFE_MARGIN);
    expect(result.balloonBox.x + result.balloonBox.width).toBeLessThanOrEqual(DEFAULT_CUT_WIDTH - DEFAULT_SAFE_MARGIN);
    expect(result.balloonBox.y + result.balloonBox.height).toBeLessThanOrEqual(DEFAULT_CUT_HEIGHT - DEFAULT_SAFE_MARGIN);
  });

  it("패널 가장자리 바깥에 놓인 말풍선은 안전 여백 내부로 보정한다", () => {
    const offEdge: RectBox = { x: -40, y: 8, width: 240, height: 100 };
    const result = computeMagneticTailAnchor({
      balloonBox: offEdge,
      mouthTarget: { x: 400, y: 660 },
      faceBox: FACE_BOX,
      safeMargin: 44,
    });

    expect(result.bodyRepositioned).toBe(true);
    expect(result.marginClearanceSatisfied).toBe(true);
    expect(result.balloonBox.x).toBeGreaterThanOrEqual(44);
    expect(result.balloonBox.y).toBeGreaterThanOrEqual(44);
  });

  it("꼬리 직선 경로가 눈 보호 영역을 가로지를 때 눈을 우회하거나 안전 길이로 단축한다", () => {
    // 말풍선이 얼굴 정중앙 상단에 있고 눈이 입 바로 위에 있어 직선이 눈 영역을 관통하는 구도
    const result = computeMagneticTailAnchor({
      balloonBox: { x: 280, y: 260, width: 240, height: 100 },
      bubbleKind: "normal",
      mouthTarget: { x: 400, y: 680 },
      jawTarget: { x: 400, y: 725 },
      faceBox: FACE_BOX,
      eyesBox: EYES_BOX,
    });

    expect(result.avoidsEyes).toBe(true);
    const tipInsideEyes =
      result.tailTipX >= EYES_BOX.x &&
      result.tailTipX <= EYES_BOX.x + EYES_BOX.width &&
      result.tailTipY >= EYES_BOX.y &&
      result.tailTipY <= EYES_BOX.y + EYES_BOX.height;
    expect(tipInsideEyes).toBe(false);
  });

  it("말풍선이 턱 아래에 배치되면 턱 기준점을 우선 조준해 자연스러운 상향 꼬리를 만든다", () => {
    const result = computeMagneticTailAnchor({
      balloonBox: { x: 280, y: 840, width: 240, height: 104 },
      mouthTarget: { x: 400, y: 660 },
      jawTarget: { x: 400, y: 730 },
      faceBox: FACE_BOX,
      eyesBox: EYES_BOX,
    });

    expect(result.aimPoint.y).toBeGreaterThan(690);
    expect(result.tailDirection).toBe("top");
    expect(result.tailTipY).toBeLessThan(result.tailOriginY);
    expect(result.isMagneticallySnapped).toBe(true);
    expect(result.snapStrength).toBeGreaterThan(0.5);
  });
});

describe("3. 5종 말풍선 기하(normal/thought/shout/whisper/narration) 및 프리셋 통합", () => {
  it("normal·thought·shout·whisper·narration 5종 기하가 각각 고유한 꼬리 구조를 생성한다", () => {
    expect(SMART_BALLOON_KINDS).toEqual(["normal", "thought", "shout", "whisper", "narration"]);
    const baseInput = {
      balloonBox: { x: 64, y: 200, width: 240, height: 104 },
      mouthTarget: { x: 400, y: 660 },
      faceBox: FACE_BOX,
      eyesBox: EYES_BOX,
    };

    const normal = computeMagneticTailAnchor({ ...baseInput, bubbleKind: "normal" });
    const thought = computeMagneticTailAnchor({ ...baseInput, bubbleKind: "thought" });
    const shout = computeMagneticTailAnchor({ ...baseInput, bubbleKind: "shout" });
    const whisper = computeMagneticTailAnchor({ ...baseInput, bubbleKind: "whisper" });
    const narration = computeMagneticTailAnchor({ ...baseInput, bubbleKind: "narration" });

    expect(normal.tailStyle).toBe("pointed");
    expect(normal.tailPolygonPoints).toHaveLength(3);
    expect(normal.tailCurveControl).not.toBeNull();

    expect(thought.tailStyle).toBe("thought-dots");
    expect(thought.thoughtDots.length).toBeGreaterThanOrEqual(2);
    expect((thought.thoughtDots[0]?.radius ?? 0)).toBeGreaterThan(thought.thoughtDots[thought.thoughtDots.length - 1]?.radius ?? 99);
    expect(thought.svgTailPath).toContain("A ");

    expect(shout.tailStyle).toBe("jagged");
    expect(shout.tailPolygonPoints).toHaveLength(5);
    expect(SMART_BALLOON_GEOMETRY_META.shout.baseHalfWidthPx).toBeGreaterThan(SMART_BALLOON_GEOMETRY_META.normal.baseHalfWidthPx);

    expect(whisper.tailStyle).toBe("soft");
    expect(whisper.tailCurveControl).not.toBeNull();
    expect(SMART_BALLOON_GEOMETRY_META.whisper.baseHalfWidthPx).toBeLessThan(SMART_BALLOON_GEOMETRY_META.normal.baseHalfWidthPx);

    expect(narration.hasTail).toBe(false);
    expect(narration.tailStyle).toBe("none");
    expect(narration.tailLengthPx).toBe(0);
    expect(narration.svgTailPath).toBe("");
    expect(narration.tailPolygonPoints).toHaveLength(0);
    expect(narration.thoughtDots).toHaveLength(0);
    expect(narration.isMagneticallySnapped).toBe(false);
  });

  it("narration 말풍선도 얼굴 박스 위에 놓이면 꼬리 없이 본체만 얼굴·여백 밖으로 이동한다", () => {
    const result = computeMagneticTailAnchor({
      balloonBox: { x: 280, y: 460, width: 250, height: 96 },
      bubbleKind: "narration",
      faceBox: FACE_BOX,
      eyesBox: EYES_BOX,
    });

    expect(result.hasTail).toBe(false);
    expect(result.bodyRepositioned).toBe(true);
    expect(result.faceClearanceSatisfied).toBe(true);
    expect(result.marginClearanceSatisfied).toBe(true);
    expect(rectIntersectionArea(result.balloonBox, FACE_BOX)).toBe(0);
  });

  it("5종 웹툰 컷 구도 프리셋 전원 다중 보호 영역 환경에서 결정론적으로 얼굴 회피 및 눈 우회를 유지한다", () => {
    for (const preset of CUT_COMPOSITION_PRESETS) {
      const firstDialogue = preset.dialogues[0];
      const firstFace: ProtectedZone | undefined = preset.protectedZones.find((z) => z.kind === "face");
      if (!firstDialogue || !firstFace) continue;

      const input = {
        balloonBox: { x: firstFace.box.x + 10, y: firstFace.box.y + 10, width: 220, height: 96 },
        bubbleKind: mapEmotionToneToSmartKind(firstDialogue.emotion),
        mouthTarget: { x: firstDialogue.mouthX, y: firstDialogue.mouthY },
        protectedZones: preset.protectedZones,
        panelBounds: { x: 0, y: 0, width: preset.canvasWidth, height: preset.canvasHeight },
        safeMargin: DEFAULT_SAFE_MARGIN,
      };
      const firstRun = computeMagneticTailAnchor(input);
      const secondRun = computeMagneticTailAnchor(input);

      expect(firstRun).toEqual(secondRun);
      expect(firstRun.faceClearanceSatisfied).toBe(true);
      expect(firstRun.marginClearanceSatisfied).toBe(true);
      expect(firstRun.avoidsEyes).toBe(true);
    }
  });

  it("기존 감정 톤·말풍선 스타일 변환 헬퍼와 입력 검증 경계가 올바르게 동작한다", () => {
    const expectedKinds: readonly SmartBalloonKind[] = ["normal", "whisper", "shout", "thought", "normal"];
    expect(["normal", "whisper", "shout", "thought", "tension"].map((t) => mapEmotionToneToSmartKind(t as "normal"))).toEqual(expectedKinds);
    expect(mapBalloonStyleToSmartKind("shout-burst")).toBe("shout");
    expect(mapBalloonStyleToSmartKind("thought-cloud")).toBe("thought");
    expect(mapBalloonStyleToSmartKind("whisper-dashed")).toBe("whisper");
    expect(mapBalloonStyleToSmartKind("oval")).toBe("normal");

    expect(() => computeMagneticTailAnchor({
      balloonBox: { x: 100, y: 100, width: -10, height: 80 },
      mouthTarget: { x: 400, y: 600 },
    })).toThrow(RangeError);
    expect(() => computeMagneticTailAnchor({
      balloonBox: { x: 100, y: 100, width: 200, height: 80 },
      safeMargin: Number.POSITIVE_INFINITY,
    })).toThrow(RangeError);
  });
});
