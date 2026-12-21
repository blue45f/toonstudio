/**
 * 모션 웹툰 · 홍보 애니 PV(Spine 2D / Live2D / After Effects 3D Camera) 상호운용을 위한
 * 4평면 광학 절두체 보정(Optical Frustum-Compensated) 2.5D 멀티플레인 패럴랙스 카메라 리그 JSON 직렬화기.
 *
 * - 원경(`Z = -1200`) · 중경(`Z = -550`) · 인물 셀(`Z = 0`) · 전경 말풍선/SFX(`Z = +220`) 4개 깊이 평면에 대해
 *   중립 카메라(`Z_cam = 0`)에서 원본 구도와 1:1로 일치하도록 광학 배율 보정 계수
 *   `frustumScale = (focalDistancePx - zDepthPx) / focalDistancePx`를 정확히 산출하고,
 *   24fps 카메라 돌리·패닝·셰이크 3차 베지어 키프레임을 함께 내보낸다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import {
  buildMovieTimelineFromDocument,
  effectiveClipDurationSec,
  type MovieCameraMotionId,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface MultiplaneDepthLayerSpec {
  readonly layerId: "01_backdrop_sky" | "02_midground_arch" | "03_character_cel" | "04_foreground_fx_balloon";
  readonly psdLayerNameKo: string;
  readonly zDepthPx: number;
  readonly frustumCompensationScale: number;
  readonly parallaxRatio: number;
  readonly blendMode: "normal" | "multiply" | "screen";
}

export interface MultiplaneCameraKeyframe24Fps {
  readonly frame: number;
  readonly position: readonly [number, number, number];
  readonly rollDeg: number;
  readonly easingBezier: readonly [number, number, number, number];
}

export interface MultiplaneCutRigScene {
  readonly sceneIndex: number;
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly focalLengthMm: number;
  readonly focalDistancePx: number;
  readonly anchorPivotNorm: readonly [number, number];
  readonly planes: readonly MultiplaneDepthLayerSpec[];
  readonly cameraKeyframes: readonly MultiplaneCameraKeyframe24Fps[];
}

export interface MultiplaneParallaxRigManifest {
  readonly schemaVersion: 1;
  readonly kind: "toonstudio-2.5d-multiplane-parallax-rig";
  readonly projectTitle: string;
  readonly frameRate: 24;
  readonly compositionSizePx: readonly [number, number];
  readonly totalFrames: number;
  readonly scenes: readonly MultiplaneCutRigScene[];
}

const PLANE_DEFINITIONS = [
  { layerId: "01_backdrop_sky", psdLayerNameKo: "01_원경_하늘배경", zDepthPx: -1200, blendMode: "normal" },
  { layerId: "02_midground_arch", psdLayerNameKo: "02_중경_건축소품", zDepthPx: -550, blendMode: "normal" },
  { layerId: "03_character_cel", psdLayerNameKo: "03_주연_인물셀", zDepthPx: 0, blendMode: "normal" },
  { layerId: "04_foreground_fx_balloon", psdLayerNameKo: "04_전경_말풍선_효과", zDepthPx: 220, blendMode: "normal" },
] as const;

function resolveCutFocalMm(cut: PlotrCutCard | undefined): number {
  if (cut?.blocking3d?.focalLengthMm) {
    return Math.max(18, Math.min(120, cut.blocking3d.focalLengthMm));
  }
  if (cut?.framingPreset === "closeup") return 85;
  if (cut?.framingPreset === "full") return 28;
  return 50;
}

function buildCameraKeyframes(
  motion: MovieCameraMotionId,
  durationFrames: number,
  focalDistancePx: number,
  sideOffsetPx: number,
): readonly MultiplaneCameraKeyframe24Fps[] {
  const endFrame = Math.max(1, durationFrames);
  const easeCine: readonly [number, number, number, number] = [0.22, 1, 0.36, 1];

  if (motion === "zoom-in") {
    return [
      { frame: 0, position: [sideOffsetPx * 0.25, 0, 0], rollDeg: 0, easingBezier: easeCine },
      { frame: endFrame, position: [sideOffsetPx, -14, Math.round(focalDistancePx * 0.18)], rollDeg: 0, easingBezier: easeCine },
    ];
  }
  if (motion === "pan-down") {
    return [
      { frame: 0, position: [sideOffsetPx * 0.4, -72, 0], rollDeg: 0, easingBezier: easeCine },
      { frame: endFrame, position: [sideOffsetPx * 0.4, 72, 24], rollDeg: 0, easingBezier: easeCine },
    ];
  }
  if (motion === "shake") {
    const q1 = Math.max(1, Math.round(endFrame * 0.25));
    const q2 = Math.max(q1 + 1, Math.round(endFrame * 0.55));
    return [
      { frame: 0, position: [0, 0, 0], rollDeg: 0, easingBezier: easeCine },
      { frame: q1, position: [-22, 14, Math.round(focalDistancePx * 0.08)], rollDeg: -1.4, easingBezier: easeCine },
      { frame: q2, position: [18, -12, Math.round(focalDistancePx * 0.11)], rollDeg: 1.2, easingBezier: easeCine },
      { frame: endFrame, position: [0, 0, Math.round(focalDistancePx * 0.06)], rollDeg: 0, easingBezier: easeCine },
    ];
  }
  return [
    { frame: 0, position: [0, 0, 0], rollDeg: 0, easingBezier: easeCine },
    { frame: endFrame, position: [sideOffsetPx * 0.2, 0, Math.round(focalDistancePx * 0.04)], rollDeg: 0, easingBezier: easeCine },
  ];
}

/**
 * 회차 원고와 무비 타임라인으로부터 24fps 4평면 광학 절두체 보정 2.5D 멀티플레인 패럴랙스 리그 매니페스트 객체를 생성한다.
 */
export function buildEpisodeMultiplaneParallaxRig(
  doc: PlotrDocumentState,
  timelineOverride?: StoryMovieTimelineState,
): MultiplaneParallaxRigManifest {
  const timeline = timelineOverride ?? buildMovieTimelineFromDocument(doc, 4);
  const compSize: readonly [number, number] =
    timeline.aspectRatio === "9:16"
      ? [1080, 1920]
      : timeline.aspectRatio === "1:1"
        ? [1080, 1080]
        : [1920, 1080];
  const cutById = new Map(doc.cuts.map((c) => [c.id, c]));

  let cursorFrame = 0;
  const scenes: MultiplaneCutRigScene[] = timeline.clips.map((clip, idx) => {
    const cut = cutById.get(clip.sourceCutId);
    const durFrames = Math.max(6, Math.round(effectiveClipDurationSec(clip) * 24));
    const focalMm = resolveCutFocalMm(cut);
    // 36mm 풀프레임 센서 기준 픽셀 초점거리 D = (compWidth / 36) * focalMm
    const focalDistancePx = Math.max(600, Math.round((compSize[0] / 36) * focalMm));
    const anchorX = cut?.cameraSide === "left" ? 0.34 : cut?.cameraSide === "right" ? 0.66 : 0.5;
    const sideOffsetPx = Math.round((anchorX - 0.5) * 180);

    const planes: MultiplaneDepthLayerSpec[] = PLANE_DEFINITIONS.map((pl) => {
      // Z_cam = 0 에서 투영 크기가 1.0이 되도록 frustumScale = (D - Z_layer) / D
      const scale = Number(((focalDistancePx - pl.zDepthPx) / focalDistancePx).toFixed(5));
      const parallaxRatio = Number((focalDistancePx / Math.max(120, focalDistancePx - pl.zDepthPx)).toFixed(4));
      return {
        layerId: pl.layerId,
        psdLayerNameKo: pl.psdLayerNameKo,
        zDepthPx: pl.zDepthPx,
        frustumCompensationScale: scale,
        parallaxRatio,
        blendMode: pl.blendMode,
      };
    });

    const scene: MultiplaneCutRigScene = {
      sceneIndex: idx + 1,
      cutId: clip.sourceCutId,
      sceneTitle: cut?.sceneTitle ?? clip.labelKo,
      startFrame: cursorFrame,
      durationFrames: durFrames,
      focalLengthMm: focalMm,
      focalDistancePx,
      anchorPivotNorm: [anchorX, 0.46],
      planes,
      cameraKeyframes: buildCameraKeyframes(clip.cameraMotion, durFrames, focalDistancePx, sideOffsetPx),
    };
    cursorFrame += durFrames;
    return scene;
  });

  return {
    schemaVersion: 1,
    kind: "toonstudio-2.5d-multiplane-parallax-rig",
    projectTitle: doc.title || "스토리 아틀리에",
    frameRate: 24,
    compositionSizePx: compSize,
    totalFrames: cursorFrame,
    scenes,
  };
}

export function buildEpisodeMultiplaneParallaxRigJson(
  doc: PlotrDocumentState,
  timelineOverride?: StoryMovieTimelineState,
): string {
  return JSON.stringify(buildEpisodeMultiplaneParallaxRig(doc, timelineOverride), null, 2) + "\n";
}
