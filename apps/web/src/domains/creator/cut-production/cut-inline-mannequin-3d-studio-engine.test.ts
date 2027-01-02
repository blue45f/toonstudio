import { describe, expect, it } from "vitest";
import {
  applyHandCurlPreset, computeMannequinWorldJoints, convertMannequinPreviewToWebtoonLayers,
  createMannequinCamera, createMannequinLight, createMannequinRig, generateRegionBoundCutLayer,
  MANNEQUIN_BODY_PRESET_IDS, MANNEQUIN_BODY_PRESETS, MANNEQUIN_BODY_PROPORTION_KEYS,
  MANNEQUIN_HAND_PRESETS, MANNEQUIN_JOINT_IDS, MANNEQUIN_LENS_FOV_DEG, MANNEQUIN_LENS_IDS,
  paste3dCompositionAcrossCuts, refineLiveSketchToCleanLineart, renderMannequinCutCameraPreview,
  resolveMannequinCameraFovDeg, snapMannequinRigToGround, syncWorkCameraAndCutComposition,
  transferTemplatePosePreservingAppearance, updateMannequinHairStyle,
} from "./cut-inline-mannequin-3d-studio-engine";
import { createCutRgbaBuffer, CUT_PSD_FOLDERS, type CutRgbaBuffer } from "./cut-production-types";

function countOpaque(buf: CutRgbaBuffer): number {
  let n = 0;
  for (let i = 3; i < buf.data.length; i += 4) if ((buf.data[i] ?? 0) > 0) n += 1;
  return n;
}

function countOpaqueOutside(buf: CutRgbaBuffer, x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  for (let y = 0; y < buf.height; y += 1) for (let x = 0; x < buf.width; x += 1) {
    if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
    if ((buf.data[(y * buf.width + x) * 4 + 3] ?? 0) > 0) n += 1;
  }
  return n;
}

describe("cut-inline-mannequin-3d-studio-engine", () => {
  it("21개 인체 비율·5종 체형 프리셋과 3파트 헤어의 주색 유지 옵션을 검증한다", () => {
    expect(MANNEQUIN_BODY_PROPORTION_KEYS).toHaveLength(21);
    expect(MANNEQUIN_BODY_PRESET_IDS).toEqual(["standard-webtoon", "fist-foreshortening", "slender-romance", "heroic-broad", "compact-youth"]);
    for (const id of MANNEQUIN_BODY_PRESET_IDS) expect(Object.keys(MANNEQUIN_BODY_PRESETS[id])).toHaveLength(21);
    expect(MANNEQUIN_BODY_PRESETS["fist-foreshortening"].handScale).toBeGreaterThan(MANNEQUIN_BODY_PRESETS["standard-webtoon"].handScale);
    expect(MANNEQUIN_BODY_PRESETS["heroic-broad"].shoulderWidth).toBeGreaterThan(MANNEQUIN_BODY_PRESETS["compact-youth"].shoulderWidth);

    const rig = createMannequinRig({ hair: { hairMainHex: "#31244E", keepHairMainColor: true } });
    const kept = updateMannequinHairStyle(rig, { hairFront: "curtain-part", hairSide: "hime-cut", hairBack: "long-straight", hairMainHex: "#E04466" });
    expect(kept.hair).toEqual({ hairFront: "curtain-part", hairSide: "hime-cut", hairBack: "long-straight", hairMainHex: "#31244E", keepHairMainColor: true });
    expect(rig.hair.hairFront).toBe("see-through-bangs");

    const recolored = updateMannequinHairStyle(kept, { keepHairMainColor: false, hairMainHex: "#C94A6A" });
    expect(recolored.hair.hairMainHex).toBe("#C94A6A");
    expect(recolored.palette.hair).toBe("#C94A6A");
  });

  it("19개 관절·5손가락 굴곡 프리셋·결정적 FK 및 바닥 접지(groundY === 0)를 보장한다", () => {
    expect(MANNEQUIN_JOINT_IDS).toHaveLength(19);
    let rig = applyHandCurlPreset(createMannequinRig({ presetId: "slender-romance" }), "left", "fist");
    rig = applyHandCurlPreset(rig, "right", "peace");
    expect(rig.hands.left).toEqual(MANNEQUIN_HAND_PRESETS.fist);
    expect(rig.hands.right).toEqual(MANNEQUIN_HAND_PRESETS.peace);
    expect(applyHandCurlPreset(rig, "both", "grip").hands).toEqual({ left: MANNEQUIN_HAND_PRESETS.grip, right: MANNEQUIN_HAND_PRESETS.grip });

    const posed = {
      ...rig, rootOffset: { x: 0.25, y: 1.4, z: -0.1 },
      joints: {
        ...rig.joints,
        shoulderL: { pitchDeg: -65, yawDeg: 15, rollDeg: 25 },
        hipL: { pitchDeg: -35, yawDeg: 0, rollDeg: 0 },
        kneeL: { pitchDeg: 55, yawDeg: 0, rollDeg: 0 },
        toeR: { pitchDeg: -22, yawDeg: 0, rollDeg: 0 },
      },
    };
    const grounded = snapMannequinRigToGround(posed);
    const world = computeMannequinWorldJoints(grounded);
    expect(grounded.groundY).toBe(0);
    expect(Math.min(...MANNEQUIN_JOINT_IDS.map((id) => world[id].y))).toBe(0);
    for (const id of MANNEQUIN_JOINT_IDS) {
      expect(Number.isFinite(world[id].x) && Number.isFinite(world[id].y) && Number.isFinite(world[id].z)).toBe(true);
    }
    expect(world.wristL.y).toBeGreaterThan(computeMannequinWorldJoints(rig).wristL.y);
  });

  it("포즈 템플릿 적용 시 대상의 21개 체형·헤어·팔레트를 보존하고 포즈·표정·위치만 복사한다", () => {
    const target = createMannequinRig({
      id: "heroine", presetId: "slender-romance",
      hair: { hairFront: "blunt-bangs", hairSide: "hime-cut", hairBack: "long-straight", hairMainHex: "#552233", keepHairMainColor: true },
      palette: { hair: "#552233", skin: "#FCE1D0", primaryOutfit: "#8A3355", secondaryOutfit: "#2C2433", accent: "#E6B450", inkColor: "#1B1622" },
    });
    let tpl = applyHandCurlPreset(createMannequinRig({ id: "action-tpl", presetId: "heroic-broad", expressionId: "determined" }), "both", "point");
    tpl = {
      ...tpl, rootOffset: { x: 0.4, y: 1.05, z: -0.2 },
      joints: { ...tpl.joints, spine: { pitchDeg: 18, yawDeg: -12, rollDeg: 6 }, elbowR: { pitchDeg: -85, yawDeg: 0, rollDeg: 0 } },
    };
    const out = transferTemplatePosePreservingAppearance(target, tpl);
    expect(out.proportions).toEqual(target.proportions);
    expect(out.hair).toEqual(target.hair);
    expect(out.palette).toEqual(target.palette);
    expect(out.joints).toEqual(tpl.joints);
    expect(out.hands).toEqual(tpl.hands);
    expect(out.expressionId).toBe("determined");
    expect(out.rootOffset).toEqual(tpl.rootOffset);
  });

  it("4종 렌즈·3종 조명·PiP 프리뷰·작업/컷 동기화 및 180도 리버스 복제를 검증한다", () => {
    expect(MANNEQUIN_LENS_IDS).toEqual(["ultra-wide", "wide", "standard", "telephoto"]);
    expect(MANNEQUIN_LENS_FOV_DEG).toEqual({ "ultra-wide": 84, wide: 64, standard: 42, telephoto: 24 });
    const rig = createMannequinRig({ presetId: "fist-foreshortening" });
    const wideCam = createMannequinCamera({ lensId: "ultra-wide", anglePreset: "low", yawDeg: -28, dolly: 2.8 });
    const teleCam = createMannequinCamera({ lensId: "telephoto", anglePreset: "high", yawDeg: -28, dolly: 2.8 });
    expect(resolveMannequinCameraFovDeg(wideCam)).toBe(84);
    expect(resolveMannequinCameraFovDeg(teleCam)).toBe(24);

    const dirLight = createMannequinLight({ type: "directional", intensity: 1.1, shadowIntensity: 0.8 });
    const spotLight = createMannequinLight({ type: "spot", coneAngleDeg: 28, penumbra: 0.3, distance: 4.5, shadowIntensity: 0.85 });
    const ambLight = createMannequinLight({ type: "ambient", intensity: 0.9, shadowIntensity: 0.2 });
    const [widePrev, telePrev] = [renderMannequinCutCameraPreview(rig, wideCam, dirLight, 80, 100), renderMannequinCutCameraPreview(rig, teleCam, dirLight, 80, 100)];
    const [spotPrev, ambPrev] = [renderMannequinCutCameraPreview(rig, wideCam, spotLight, 80, 100), renderMannequinCutCameraPreview(rig, wideCam, ambLight, 80, 100)];
    expect(Object.keys(widePrev.jointScreenPoints)).toHaveLength(19);
    expect(widePrev.projectedBounds.height).toBeGreaterThan(20);
    expect(telePrev.projectedBounds.width).toBeGreaterThan(widePrev.projectedBounds.width);
    expect(Array.from(spotPrev.shadingMap)).not.toEqual(Array.from(ambPrev.shadingMap));

    expect(syncWorkCameraAndCutComposition(wideCam, teleCam, "work-to-cut").cutCamera).toEqual(wideCam);
    expect(syncWorkCameraAndCutComposition(wideCam, teleCam, "cut-to-work").workCamera).toEqual(teleCam);
    const pasted = paste3dCompositionAcrossCuts({ rig, camera: wideCam, light: dirLight }, ["f1", "f2", "f3", "f4"], { alternateReverse180: true });
    expect(pasted.map((p) => p.composition.camera.yawDeg)).toEqual([-28, 152, -28, 152]);
    expect(pasted.map((p) => p.isReverseShot)).toEqual([false, true, false, true]);
    expect(new Set(pasted.map((p) => p.lineOfActionDeg)).size).toBe(1);
  });

  it("5슬라이더 3D→2D 변환이 투명 선화·프리젠 색상 유지 및 4층 로컬 레이어를 생성한다", () => {
    const rig = createMannequinRig({ palette: { primaryOutfit: "#2244AA", skin: "#F5D0BC" } });
    const prev = renderMannequinCutCameraPreview(rig, createMannequinCamera(), createMannequinLight(), 72, 96);
    const paperless = convertMannequinPreviewToWebtoonLayers(prev, {
      lineStrength: 0.85, poseStrength: 0.8, styleWeight: 0.7, variationStrength: 0.25,
      faceClarity: 0.9, preservePreGenColor: false, paperlessTransparentLineart: true,
    }, { primaryOutfit: "#AA2244", inkColor: "#14121C" });
    expect(paperless.layers.map((l) => l.role)).toEqual(["base-color", "cel-shadow", "highlight", "lineart"]);
    for (const layer of paperless.layers) expect(layer.source).toEqual({ isServerAi: false });
    expect(paperless.lineartLayer.rgba.data[3]).toBe(0);
    expect(countOpaque(paperless.lineartLayer.rgba)).toBeGreaterThan(40);
    expect(countOpaque(paperless.baseColorLayer.rgba)).toBeGreaterThan(100);

    const withPaper = convertMannequinPreviewToWebtoonLayers(prev, {
      lineStrength: 0.85, poseStrength: 0.8, styleWeight: 0.7, variationStrength: 0.25,
      faceClarity: 0.9, preservePreGenColor: true, paperlessTransparentLineart: false,
    }, { primaryOutfit: "#AA2244" });
    expect(withPaper.lineartLayer.rgba.data[3]).toBe(255);
    expect(withPaper.baseColorLayer.rgba.data).not.toEqual(paperless.baseColorLayer.rgba.data);
  });

  it("영역 지정 레이어 생성(영역 외 0px)과 라이브 스케치 클린 선화(기본 스무딩 35%)를 검증한다", () => {
    const region = { x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 };
    const charLayer = generateRegionBoundCutLayer({
      width: 64, height: 64, region, mode: "character-lineart", labelKo: "주인공 영역 선화",
      characterPalettes: [{ hair: "#222233", skin: "#F7D9C4", primaryOutfit: "#335577", inkColor: "#111122" }],
    });
    const bgLayer = generateRegionBoundCutLayer({ width: 64, height: 64, region, characterPalettes: [], mode: "background-fill", backgroundTheme: "han-river-night" });
    expect(charLayer.name).toBe("주인공 영역 선화");
    expect(charLayer.source).toEqual({ isServerAi: false });
    expect(bgLayer.folder).toBe(CUT_PSD_FOLDERS.backgroundCrowd);
    expect(bgLayer.source).toEqual({ isServerAi: false });
    expect(countOpaque(charLayer.rgba)).toBeGreaterThan(20);
    expect(countOpaque(bgLayer.rgba)).toBeGreaterThan(400);
    expect(countOpaqueOutside(charLayer.rgba, 16, 16, 48, 48)).toBe(0);
    expect(countOpaqueOutside(bgLayer.rgba, 16, 16, 48, 48)).toBe(0);

    const sketch = createCutRgbaBuffer(40, 40);
    for (let i = 0; i < sketch.data.length; i += 4) { sketch.data[i] = 252; sketch.data[i + 1] = 250; sketch.data[i + 2] = 248; sketch.data[i + 3] = 255; }
    for (let x = 8; x < 32; x += 1) for (const y of [19, 20]) {
      const o = (y * 40 + x) * 4; sketch.data[o] = 24; sketch.data[o + 1] = 24; sketch.data[o + 2] = 30; sketch.data[o + 3] = 255;
    }
    const snap = Uint8ClampedArray.from(sketch.data);
    const refined = refineLiveSketchToCleanLineart(sketch, { inkHex: "#191726" });
    expect(refined.smoothingPct).toBe(35);
    expect(refined.layer.source).toEqual({ isServerAi: false });
    expect(refined.removedPaperPixelCount).toBeGreaterThan(1400);
    expect(refined.inkPixelCount).toBeGreaterThan(30);
    expect(refined.layer.rgba.data[3]).toBe(0);
    expect(sketch.data).toEqual(snap);
  });

  it("비유한 targetPoint를 복구하고 카메라 뒤 캡슐은 화면 전체로 폭주하지 않게 컬링한다", () => {
    const rig = createMannequinRig();
    const light = createMannequinLight();
    const nanCam = createMannequinCamera({
      targetPoint: { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: Number.NaN },
    });
    const safePrev = renderMannequinCutCameraPreview(rig, nanCam, light, 64, 64);
    for (const id of MANNEQUIN_JOINT_IDS) {
      expect(Number.isFinite(safePrev.jointScreenPoints[id].x)).toBe(true);
      expect(Number.isFinite(safePrev.jointScreenPoints[id].y)).toBe(true);
    }

    const behindRig = { ...rig, rootOffset: { x: 0, y: 0, z: 4.5 } };
    const frontCam = createMannequinCamera({
      yawDeg: 0,
      pitchDeg: 0,
      dolly: 1.0,
      targetPoint: { x: 0, y: 0.9, z: 0 },
    });
    const behindPrev = renderMannequinCutCameraPreview(behindRig, frontCam, light, 64, 64);
    expect(countOpaque(behindPrev.rgba)).toBe(0);
    expect(behindPrev.projectedBounds.width).toBe(0);
    expect(behindPrev.projectedBounds.height).toBe(0);
  });

  it("근평면 앞(0 < z <= 0.08)과 반지름이 근평면을 넘는 캡슐은 컬링하지 않고 유한 좌표로 렌더링한다", () => {
    const rig = createMannequinRig();
    const light = createMannequinLight();
    const head = computeMannequinWorldJoints(rig).head;

    const closeFrontCam = createMannequinCamera({
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      dolly: 0.45,
      targetPoint: { x: head.x, y: head.y, z: head.z - 0.41 },
    });
    const closePrev = renderMannequinCutCameraPreview(rig, closeFrontCam, light, 64, 64);
    expect(countOpaque(closePrev.rgba)).toBeGreaterThan(0);
    expect(closePrev.projectedBounds.width).toBeGreaterThan(0);
    for (const id of MANNEQUIN_JOINT_IDS) {
      expect(Number.isFinite(closePrev.jointScreenPoints[id].x)).toBe(true);
      expect(Number.isFinite(closePrev.jointScreenPoints[id].y)).toBe(true);
    }
    for (const v of closePrev.shadingMap) expect(Number.isFinite(v)).toBe(true);

    const straddleCam = createMannequinCamera({
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      dolly: 0.45,
      targetPoint: { x: head.x, y: head.y, z: head.z - 0.47 },
    });
    const straddlePrev = renderMannequinCutCameraPreview(rig, straddleCam, light, 64, 64);
    expect(countOpaque(straddlePrev.rgba)).toBeGreaterThan(0);
    expect(straddlePrev.projectedBounds.width).toBeGreaterThan(0);
    for (const id of MANNEQUIN_JOINT_IDS) {
      expect(Number.isFinite(straddlePrev.jointScreenPoints[id].x)).toBe(true);
      expect(Number.isFinite(straddlePrev.jointScreenPoints[id].y)).toBe(true);
    }
    for (const v of straddlePrev.shadingMap) expect(Number.isFinite(v)).toBe(true);
  });
});
