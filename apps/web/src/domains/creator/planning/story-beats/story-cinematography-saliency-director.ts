/**
 * 온디바이스 2D Sobel 에지 + OKLab 색차 시각 현저성(Visual Saliency) 무게중심 분석 ·
 * 컷 간 독자 시선 유도 동선(Eye-Flow S-Curve) · 말풍선-얼굴 가림(Occlusion) 탐지 및
 * 1클릭 시네마토그래피 카메라 변주 자동 최적화 엔진.
 */
import {
  PLOTR_CAMERA_FRAMING_PRESETS,
  inferCutCameraFraming,
} from "./story-beat-visual-cut-renderer";
import { buildSyntheticCutRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";
import type {
  PlotrCameraFramingId,
  PlotrCameraSide,
  PlotrCutCard,
  PlotrDocumentState,
} from "./story-beat-types";

export interface CutSaliencyDiagnostic {
  readonly cutId: string;
  readonly cutIndex: number;
  readonly sceneTitle: string;
  readonly focalX: number;
  readonly focalY: number;
  readonly thirdsAlignmentScore: number;
  readonly bubbleOcclusionRatio: number;
  readonly hasBubbleFaceCollision: boolean;
}

export interface EpisodeCinematographyReport {
  readonly cutDiagnostics: readonly CutSaliencyDiagnostic[];
  readonly stagnantFramingCutIds: readonly string[];
  readonly bubbleCollisionCutIds: readonly string[];
  readonly whiplashJumpCutIds: readonly string[];
  readonly cinematographyScore: number;
  readonly eyeFlowSvgPathD: string;
  readonly summaryKo: string;
}

function computeBorderMeanLuminanceAndChroma(
  buf: KernelRgbaBuffer,
  lumGrid: Float32Array,
): { readonly bgLum: number; readonly bgRG: number; readonly bgBY: number } {
  const { width: w, height: h, pixels } = buf;
  let borderCount = 0;
  let sumLum = 0;
  let sumRG = 0;
  let sumBY = 0;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      const r = srgbByteToLinear(pixels[p] ?? 240);
      const g = srgbByteToLinear(pixels[p + 1] ?? 240);
      const b = srgbByteToLinear(pixels[p + 2] ?? 244);
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumGrid[idx] = lum;

      if (x < 3 || x >= w - 3 || y < 3 || y >= h - 3) {
        sumLum += lum;
        sumRG += r - g;
        sumBY += 0.5 * (r + g) - b;
        borderCount += 1;
      }
    }
  }

  const denom = Math.max(1, borderCount);
  return {
    bgLum: sumLum / denom,
    bgRG: sumRG / denom,
    bgBY: sumBY / denom,
  };
}

/**
 * 단일 컷의 RGBA 픽셀 버퍼에서 3×3 Sobel 휘도 그래디언트 + 배경 대비 색차 에너지를 제로 할당으로 적분해
 * 시각 현저성(Saliency) 초점 좌표 `(focalX, focalY)`, 삼분할 교차점 정렬 점수, 상단 말풍선 가림 비율을 산출한다.
 */
export function computeCutVisualSaliencyMetrics(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
  cutIndex = 0,
): CutSaliencyDiagnostic {
  const decoded: KernelRgbaBuffer =
    decodePngDataUrlToRgba(cut.generatedImage?.dataUrl) ??
    decodePngDataUrlToRgba(cut.contiSketchDataUrl) ??
    buildSyntheticCutRgbaBuffer(doc, cut, { lineartOnly: false, width: 72, height: 96 });

  const { width: w, height: h, pixels } = decoded;
  const lumGrid = new Float32Array(w * h);
  const bg = computeBorderMeanLuminanceAndChroma(decoded, lumGrid);

  let totalEnergy = 0;
  let weightedX = 0;
  let weightedY = 0;
  let bubbleZoneEnergy = 0;
  const bubbleMaxY = Math.floor(h * 0.25);

  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const idx = y * w + x;
      const gx =
        -(lumGrid[idx - w - 1] ?? 0) +
        (lumGrid[idx - w + 1] ?? 0) -
        2 * (lumGrid[idx - 1] ?? 0) +
        2 * (lumGrid[idx + 1] ?? 0) -
        (lumGrid[idx + w - 1] ?? 0) +
        (lumGrid[idx + w + 1] ?? 0);
      const gy =
        -(lumGrid[idx - w - 1] ?? 0) -
        2 * (lumGrid[idx - w] ?? 0) -
        (lumGrid[idx - w + 1] ?? 0) +
        (lumGrid[idx + w - 1] ?? 0) +
        2 * (lumGrid[idx + w] ?? 0) +
        (lumGrid[idx + w + 1] ?? 0);
      const edgeMag = Math.hypot(gx, gy);

      const p = idx * 4;
      const r = srgbByteToLinear(pixels[p] ?? 240);
      const g = srgbByteToLinear(pixels[p + 1] ?? 240);
      const b = srgbByteToLinear(pixels[p + 2] ?? 244);
      const lumDiff = Math.abs((lumGrid[idx] ?? 0) - bg.bgLum);
      const chromaDiff = Math.hypot(r - g - bg.bgRG, 0.5 * (r + g) - b - bg.bgBY);

      const sal = edgeMag * 0.62 + (lumDiff + chromaDiff) * 0.38;
      if (sal <= 0.04) continue;

      totalEnergy += sal;
      weightedX += sal * ((x + 0.5) / w);
      weightedY += sal * ((y + 0.5) / h);
      if (y <= bubbleMaxY && x >= w * 0.14 && x <= w * 0.86) {
        bubbleZoneEnergy += sal;
      }
    }
  }

  const fallbackX = cut.cameraSide === "left" ? 0.36 : cut.cameraSide === "right" ? 0.64 : 0.5;
  const focalX =
    totalEnergy > 1e-3 ? Number((weightedX / totalEnergy).toFixed(3)) : fallbackX;
  const focalY =
    totalEnergy > 1e-3 ? Number((weightedY / totalEnergy).toFixed(3)) : 0.44;

  // 삼분할 교차점 (1/3, 2/3) 4곳 및 클로즈업 중앙 집중점과의 최소 거리로 구도 안정도 평가
  const framing = inferCutCameraFraming(cut);
  const powerPoints: readonly (readonly [number, number])[] =
    framing === "closeup"
      ? [
          [0.5, 0.42],
          [0.333, 0.38],
          [0.667, 0.38],
        ]
      : [
          [0.333, 0.333],
          [0.667, 0.333],
          [0.333, 0.667],
          [0.667, 0.667],
        ];
  let minDist = 1;
  for (const [px, py] of powerPoints) {
    const d = Math.hypot(focalX - px, focalY - py);
    if (d < minDist) minDist = d;
  }
  const thirdsAlignmentScore = Math.max(
    35,
    Math.min(100, Math.round(100 - Math.max(0, minDist - 0.04) * 145)),
  );

  const rawOcc = totalEnergy > 1e-3 ? bubbleZoneEnergy / totalEnergy : 0;
  const bubbleOcclusionRatio = Number(Math.min(1, rawOcc).toFixed(3));
  const hasBubbleFaceCollision =
    cut.bubblesApplied &&
    cut.dialogues.length > 0 &&
    (bubbleOcclusionRatio > 0.34 || (framing === "closeup" && (cut.panelHeightWeight ?? 1) < 1.15));

  return {
    cutId: cut.id,
    cutIndex,
    sceneTitle: cut.sceneTitle,
    focalX,
    focalY,
    thirdsAlignmentScore,
    bubbleOcclusionRatio,
    hasBubbleFaceCollision,
  };
}

/**
 * 회차 전체 컷의 시선 유도 S-커브 궤적, 카메라 샷 크기 정체(3컷 연속 동일 구도),
 * 말풍선-피사체 가림 위험, 급격한 좌우 시선 급변(Whiplash)을 종합 진단한다.
 */
export function auditEpisodeCinematographyAndEyeFlow(
  doc: PlotrDocumentState,
): EpisodeCinematographyReport {
  if (doc.cuts.length === 0) {
    return {
      cutDiagnostics: [],
      stagnantFramingCutIds: [],
      bubbleCollisionCutIds: [],
      whiplashJumpCutIds: [],
      cinematographyScore: 100,
      eyeFlowSvgPathD: "",
      summaryKo: "컷을 만들면 시선 유도 동선과 카메라 구도 변주를 분석해요.",
    };
  }

  const cutDiagnostics = doc.cuts.map((cut, idx) =>
    computeCutVisualSaliencyMetrics(doc, cut, idx),
  );
  const framings = doc.cuts.map((cut) => inferCutCameraFraming(cut));

  const stagnantFramingCutIds: string[] = [];
  for (let i = 2; i < framings.length; i += 1) {
    if (framings[i] === framings[i - 1] && framings[i] === framings[i - 2]) {
      stagnantFramingCutIds.push(doc.cuts[i]!.id);
    }
  }

  const bubbleCollisionCutIds = cutDiagnostics
    .filter((d) => d.hasBubbleFaceCollision)
    .map((d) => d.cutId);

  const whiplashJumpCutIds: string[] = [];
  for (let i = 2; i < cutDiagnostics.length; i += 1) {
    const x0 = cutDiagnostics[i - 2]!.focalX;
    const x1 = cutDiagnostics[i - 1]!.focalX;
    const x2 = cutDiagnostics[i]!.focalX;
    const d1 = x1 - x0;
    const d2 = x2 - x1;
    // 연속 2회 이상 큰 폭(> 0.44)으로 좌-우-좌 지그재그 급변하고 대사 주고받기가 없는 경우
    const hasDialogueTurn = doc.cuts[i]!.dialogues.length > 0 && doc.cuts[i - 1]!.dialogues.length > 0;
    if (Math.abs(d1) > 0.44 && Math.abs(d2) > 0.44 && d1 * d2 < 0 && !hasDialogueTurn) {
      whiplashJumpCutIds.push(doc.cuts[i]!.id);
    }
  }

  // 세로 스크롤 시선 유도 S-커브 SVG 경로 (폭 240 × 높이 64 축소 레이더)
  const svgW = 240;
  const svgH = 56;
  const stepY = cutDiagnostics.length > 1 ? (svgH - 12) / (cutDiagnostics.length - 1) : 0;
  const pts = cutDiagnostics.map((d, idx) => ({
    x: Math.round((16 + d.focalX * (svgW - 32)) * 10) / 10,
    y: cutDiagnostics.length > 1 ? Math.round((6 + idx * stepY) * 10) / 10 : Math.round(svgH * 0.5),
  }));

  let eyeFlowSvgPathD = "";
  if (pts.length === 1) {
    eyeFlowSvgPathD = `M ${pts[0]!.x} 6 L ${pts[0]!.x} ${svgH - 6}`;
  } else if (pts.length > 1) {
    const segs = [`M ${pts[0]!.x} ${pts[0]!.y}`];
    for (let i = 1; i < pts.length; i += 1) {
      const prev = pts[i - 1]!;
      const cur = pts[i]!;
      const midY = Math.round(((prev.y + cur.y) * 0.5) * 10) / 10;
      segs.push(`C ${prev.x} ${midY} ${cur.x} ${midY} ${cur.x} ${cur.y}`);
    }
    eyeFlowSvgPathD = segs.join(" ");
  }

  const avgThirds =
    cutDiagnostics.reduce((acc, d) => acc + d.thirdsAlignmentScore, 0) / cutDiagnostics.length;
  const penalty =
    stagnantFramingCutIds.length * 9 +
    bubbleCollisionCutIds.length * 8 +
    whiplashJumpCutIds.length * 7;
  const cinematographyScore = Math.max(
    25,
    Math.min(100, Math.round(avgThirds * 0.45 + 55 - penalty)),
  );

  const issueParts: string[] = [];
  if (stagnantFramingCutIds.length > 0) {
    issueParts.push(`동일 샷 반복 ${stagnantFramingCutIds.length}곳`);
  }
  if (bubbleCollisionCutIds.length > 0) {
    issueParts.push(`말풍선 상단 간섭 주의 ${bubbleCollisionCutIds.length}컷`);
  }
  if (whiplashJumpCutIds.length > 0) {
    issueParts.push(`급격한 시선 점프 ${whiplashJumpCutIds.length}곳`);
  }

  const summaryKo =
    issueParts.length === 0
      ? `시선 유도 동선과 카메라 샷 크기 변주가 안정적이에요 (연출 완성도 ${cinematographyScore}점).`
      : `${issueParts.join(" · ")}이 감지됐어요 (연출 완성도 ${cinematographyScore}점). 자동 연출 보정으로 즉시 다듬을 수 있어요.`;

  return {
    cutDiagnostics,
    stagnantFramingCutIds,
    bubbleCollisionCutIds,
    whiplashJumpCutIds,
    cinematographyScore,
    eyeFlowSvgPathD,
    summaryKo,
  };
}

/**
 * 1클릭 시네마토그래피 자동 보정:
 * - 3컷 이상 정체된 카메라 샷 크기를 서사 텐션에 맞춰(`full -> bust -> closeup -> high-angle`) 변주하고
 * - 클로즈업+말풍선 간섭 컷에 상단 헤드룸 여유(`panelHeightWeight >= 1.25`)를 확보하며
 * - 비대화 구간의 불필요한 좌-우-좌 시선 급변을 부드러운 S-커브 시선 흐름으로 정돈한다.
 */
export function autoOptimizeEpisodeCinematography(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: EpisodeCinematographyReport;
  readonly afterReport: EpisodeCinematographyReport;
  readonly adjustedCutCount: number;
} {
  const beforeReport = auditEpisodeCinematographyAndEyeFlow(doc);
  if (doc.cuts.length === 0) {
    return {
      nextDocument: doc,
      beforeReport,
      afterReport: beforeReport,
      adjustedCutCount: 0,
    };
  }

  const stagnantSet = new Set(beforeReport.stagnantFramingCutIds);
  const collisionSet = new Set(beforeReport.bubbleCollisionCutIds);
  const whiplashSet = new Set(beforeReport.whiplashJumpCutIds);
  const framingRotation: readonly PlotrCameraFramingId[] = [
    "full",
    "bust",
    "closeup",
    "high-angle",
  ];

  let adjustedCutCount = 0;
  const workingCuts: PlotrCutCard[] = [];

  for (let i = 0; i < doc.cuts.length; i += 1) {
    const cut = doc.cuts[i]!;
    let changed = false;
    let nextFraming: PlotrCameraFramingId = inferCutCameraFraming(cut);
    let nextCameraShot = cut.cameraShot;
    let nextWeight = cut.panelHeightWeight ?? 1.0;
    let nextSide: PlotrCameraSide = cut.cameraSide;

    if (stagnantSet.has(cut.id)) {
      const prevFraming =
        i > 0 ? inferCutCameraFraming(workingCuts[i - 1]!) : nextFraming;
      const preferred: PlotrCameraFramingId =
        cut.tensionScore >= 80
          ? prevFraming === "closeup"
            ? "high-angle"
            : "closeup"
          : cut.tensionScore <= 42
            ? prevFraming === "full"
              ? "bust"
              : "full"
            : framingRotation[(framingRotation.indexOf(prevFraming) + 1) % framingRotation.length] ??
              "bust";
      if (preferred !== nextFraming) {
        nextFraming = preferred;
        nextCameraShot = PLOTR_CAMERA_FRAMING_PRESETS[preferred].cameraShotKo;
        changed = true;
      }
    }

    if (collisionSet.has(cut.id)) {
      if (nextFraming === "closeup" && cut.tensionScore < 85) {
        nextFraming = "bust";
        nextCameraShot = PLOTR_CAMERA_FRAMING_PRESETS.bust.cameraShotKo;
        changed = true;
      }
      if (nextWeight < 1.25) {
        nextWeight = 1.25;
        changed = true;
      }
    }

    if (whiplashSet.has(cut.id)) {
      nextSide = "center";
      changed = true;
    }

    if (changed) adjustedCutCount += 1;
    workingCuts.push(
      changed
        ? {
            ...cut,
            framingPreset: nextFraming,
            cameraShot: nextCameraShot,
            panelHeightWeight: nextWeight,
            cameraSide: nextSide,
          }
        : cut,
    );
  }

  const nextDocument = adjustedCutCount > 0 ? { ...doc, cuts: workingCuts } : doc;
  const afterReport = auditEpisodeCinematographyAndEyeFlow(nextDocument);
  return {
    nextDocument,
    beforeReport,
    afterReport,
    adjustedCutCount,
  };
}
