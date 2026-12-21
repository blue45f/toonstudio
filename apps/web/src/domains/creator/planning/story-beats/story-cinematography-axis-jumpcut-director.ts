/**
 * 고전 영화·스토리보드 연출 문법(180도 시선축 법칙 · 30도 점프컷 방지 법칙 · 3연속 단조 샷 스케일 탈피) 감사기,
 * 대사·서사 손실 없는 1클릭 카메라 동선 자동 정합 솔버 및 부감(Bird's-Eye) 카메라 동선 설계도(`.svg`) 출고 엔진.
 */
import type {
  PlotrCameraFramingId,
  PlotrCameraSide,
  PlotrCutCard,
  PlotrDocumentState,
  StoryThreeDBlockingState,
} from "./story-beat-types";

export type CinematographyViolationKind =
  | "axis-180-crossing"
  | "jump-cut-30deg"
  | "monotonous-shot-scale";

export interface CinematographyGrammarViolation {
  readonly id: string;
  readonly kind: CinematographyViolationKind;
  readonly cutId: string;
  readonly cutIndex: number;
  readonly cutLabel: string;
  readonly previousCutLabel: string;
  readonly locationName: string;
  readonly measuredDeltaDeg: number;
  readonly messageKo: string;
}

export interface CinematographyCameraSample {
  readonly cutId: string;
  readonly cutLabel: string;
  readonly locationName: string;
  readonly azimuthDeg: number;
  readonly focalLengthMm: number;
  readonly axisHemisphere: -1 | 0 | 1;
  readonly framingCode: number;
}

export interface CinematographyGrammarAuditReport {
  readonly samples: readonly CinematographyCameraSample[];
  readonly violations: readonly CinematographyGrammarViolation[];
  readonly axisCrossingCount: number;
  readonly jumpCutCount: number;
  readonly monotonousRunCount: number;
  readonly grammarScore: number;
  readonly grammarClean: boolean;
  readonly summaryKo: string;
}

const FRAMING_CODE_BY_ID: Readonly<Record<PlotrCameraFramingId, number>> = Object.freeze({
  full: 1,
  "high-angle": 2,
  bust: 3,
  closeup: 4,
});

const CODE_TO_FRAMING_ID: readonly PlotrCameraFramingId[] = Object.freeze([
  "bust",
  "full",
  "high-angle",
  "bust",
  "closeup",
]);

const SHOT_LABEL_BY_FRAMING: Readonly<Record<PlotrCameraFramingId, string>> = Object.freeze({
  full: "와이드 풀샷 · 28mm",
  "high-angle": "다이내믹 부감 · 35mm",
  bust: "바스트 아이레벨 · 50mm",
  closeup: "인물 클로즈업 · 85mm",
});

const DEFAULT_FOCAL_BY_CODE = new Float64Array([50, 28, 35, 50, 85]);

function escapeXml(raw: string): string {
  return raw.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

function inferFramingCode(cut: PlotrCutCard): number {
  if (cut.framingPreset && cut.framingPreset in FRAMING_CODE_BY_ID) {
    return FRAMING_CODE_BY_ID[cut.framingPreset];
  }
  if (/클로즈업|익스트림/u.test(cut.cameraShot)) return 4;
  if (/와이드|풀샷|전신|설정/u.test(cut.cameraShot)) return 1;
  if (/부감|하이앵글/u.test(cut.cameraShot)) return 2;
  return 3;
}

function inferCutAzimuthDeg(cut: PlotrCutCard): number {
  if (cut.blocking3d) return cut.blocking3d.cameraAzimuthDeg;
  return cut.cameraSide === "left" ? -34 : cut.cameraSide === "right" ? 34 : 0;
}

function inferCutFocalMm(cut: PlotrCutCard, framingCode: number): number {
  return cut.blocking3d && cut.blocking3d.focalLengthMm > 0
    ? cut.blocking3d.focalLengthMm
    : (DEFAULT_FOCAL_BY_CODE[framingCode] ?? 50);
}

/** 두 배우 A→B 시선축 벡터에 대한 카메라 위치의 2D 외적 부호로 180도 안전 반구(-1, 0, +1)를 판정한다. */
function computeLineOfActionHemisphere(cut: PlotrCutCard, azimuthDeg: number): -1 | 0 | 1 {
  if (cut.cameraSide === "center" || cut.panelType === "establishing") return 0;
  if (cut.blocking3d) {
    const [a, b] = cut.blocking3d.actors;
    const ax = b.x - a.x;
    const az = b.z - a.z;
    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.z + b.z) * 0.5;
    const rad = (azimuthDeg * Math.PI) / 180;
    const camX = midX + Math.sin(rad) * 160;
    const camZ = midZ + Math.cos(rad) * 160;
    const cross = ax * (camZ - a.z) - az * (camX - a.x);
    return Math.abs(cross) < 120 ? 0 : cross > 0 ? 1 : -1;
  }
  return Math.abs(azimuthDeg) < 6 ? 0 : azimuthDeg > 0 ? 1 : -1;
}

function shortestAngularDistanceDeg(aDeg: number, bDeg: number): number {
  const diff = ((((bDeg - aDeg) % 360) + 540) % 360) - 180;
  return Number(Math.abs(diff).toFixed(2));
}

/**
 * 전 컷 카메라 동선을 선할당 `Float64Array` 버퍼 위에서 스캔하여
 * 1) 중립 피벗 없는 180도 시선축 월경 2) 동일 배율 `< 30°` 점프컷 3) 3연속 단조 샷 스케일을 정량 감사한다.
 */
export function auditCinematographyAxisAndJumpCuts(
  doc: PlotrDocumentState,
): CinematographyGrammarAuditReport {
  const cuts = doc.cuts;
  const n = cuts.length;
  if (n === 0) {
    return Object.freeze({
      samples: Object.freeze([]),
      violations: Object.freeze([]),
      axisCrossingCount: 0,
      jumpCutCount: 0,
      monotonousRunCount: 0,
      grammarScore: 100,
      grammarClean: true,
      summaryKo: "컷이 생성되면 180도 시선축·30도 점프컷·샷 리듬을 자동 감사해요.",
    });
  }

  const azimuthBuf = new Float64Array(n);
  const focalBuf = new Float64Array(n);
  const hemiBuf = new Int32Array(n);
  const framingBuf = new Int32Array(n);
  const samples: CinematographyCameraSample[] = [];

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const fCode = inferFramingCode(cut);
    const az = inferCutAzimuthDeg(cut);
    const focal = inferCutFocalMm(cut, fCode);
    const hemi = computeLineOfActionHemisphere(cut, az);
    azimuthBuf[i] = az;
    focalBuf[i] = focal;
    hemiBuf[i] = hemi;
    framingBuf[i] = fCode;
    samples.push(
      Object.freeze({
        cutId: cut.id,
        cutLabel: cut.sceneTitle,
        locationName: cut.locationName,
        azimuthDeg: Number(az.toFixed(1)),
        focalLengthMm: Number(focal.toFixed(1)),
        axisHemisphere: hemi,
        framingCode: fCode,
      }),
    );
  }

  const violations: CinematographyGrammarViolation[] = [];
  let axisCrossingCount = 0;
  let jumpCutCount = 0;
  let monotonousRunCount = 0;
  let activeSceneLoc = "";
  let lockedHemisphere = 0;
  let sameFramingRun = 1;

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const loc = cut.locationName.trim();
    const hemi = hemiBuf[i] ?? 0;
    const fCode = framingBuf[i] ?? 3;

    if (i === 0 || loc !== activeSceneLoc || Boolean(cuts[i - 1]?.isFlashback) !== Boolean(cut.isFlashback)) {
      activeSceneLoc = loc;
      lockedHemisphere = hemi;
      sameFramingRun = 1;
      continue;
    }

    const prevCut = cuts[i - 1]!;
    const deltaDeg = shortestAngularDistanceDeg(azimuthBuf[i - 1] ?? 0, azimuthBuf[i] ?? 0);
    const scaleRatioDiff = Math.abs(Math.log(Math.max(12, focalBuf[i] ?? 50) / Math.max(12, focalBuf[i - 1] ?? 50)));
    const stageName = loc || "동일 무대";

    if (hemi === 0) {
      lockedHemisphere = 0;
    } else if (lockedHemisphere === 0) {
      lockedHemisphere = hemi;
    } else if (hemi !== lockedHemisphere) {
      const prevSp = prevCut.dialogues[0]?.speaker?.trim() ?? "";
      const currSp = cut.dialogues[0]?.speaker?.trim() ?? "";
      if (Boolean(prevCut.blocking3d && cut.blocking3d) || (prevSp !== "" && prevSp === currSp)) {
        axisCrossingCount += 1;
        violations.push(
          Object.freeze({
            id: `cinema-180-${cut.id}`,
            kind: "axis-180-crossing",
            cutId: cut.id,
            cutIndex: i,
            cutLabel: cut.sceneTitle,
            previousCutLabel: prevCut.sceneTitle,
            locationName: stageName,
            measuredDeltaDeg: deltaDeg,
            messageKo: `${prevCut.sceneTitle}→${cut.sceneTitle}(${stageName})에서 중립 피벗 없이 180도 시선축을 넘어 인물 좌우 방향감이 뒤집혔어요.`,
          }),
        );
      }
    }

    const samePrimarySubject = (prevCut.referencedAssetIds[0] ?? "") === (cut.referencedAssetIds[0] ?? "");
    if (samePrimarySubject && deltaDeg > 0.5 && deltaDeg < 30 && scaleRatioDiff < 0.2 && (framingBuf[i - 1] ?? 3) === fCode) {
      jumpCutCount += 1;
      violations.push(
        Object.freeze({
          id: `cinema-30deg-${cut.id}`,
          kind: "jump-cut-30deg",
          cutId: cut.id,
          cutIndex: i,
          cutLabel: cut.sceneTitle,
          previousCutLabel: prevCut.sceneTitle,
          locationName: stageName,
          measuredDeltaDeg: deltaDeg,
          messageKo: `${prevCut.sceneTitle}→${cut.sceneTitle} 카메라 각도 변화가 ${deltaDeg}°(< 30°)이고 샷 배율도 동일해 점프컷이 발생했어요.`,
        }),
      );
    }

    if ((framingBuf[i - 1] ?? 3) === fCode) {
      sameFramingRun += 1;
      if (sameFramingRun >= 3) {
        monotonousRunCount += 1;
        violations.push(
          Object.freeze({
            id: `cinema-mono-${cut.id}`,
            kind: "monotonous-shot-scale",
            cutId: cut.id,
            cutIndex: i,
            cutLabel: cut.sceneTitle,
            previousCutLabel: prevCut.sceneTitle,
            locationName: stageName,
            measuredDeltaDeg: deltaDeg,
            messageKo: `${cut.sceneTitle}까지 동일 샷 사이즈가 ${sameFramingRun}컷 연속 반복되어 시각 리듬이 단조로워졌어요.`,
          }),
        );
      }
    } else {
      sameFramingRun = 1;
    }
  }

  const grammarScore = Math.max(15, 100 - (axisCrossingCount * 18 + jumpCutCount * 14 + monotonousRunCount * 10));
  const grammarClean = violations.length === 0;
  const summaryKo = grammarClean
    ? `180° 시선축 · 30° 점프컷 방지 · 샷 사이즈 변주 100% 통과 (${n}컷)`
    : `연출 문법 주의 ${violations.length}건 (180° 축월경 ${axisCrossingCount} · 점프컷 ${jumpCutCount} · 단조 샷 ${monotonousRunCount})`;

  return Object.freeze({
    samples: Object.freeze(samples),
    violations: Object.freeze(violations),
    axisCrossingCount,
    jumpCutCount,
    monotonousRunCount,
    grammarScore,
    grammarClean,
    summaryKo,
  });
}

function patchBlocking3dCamera(
  prev3d: StoryThreeDBlockingState | undefined,
  azimuthDeg: number,
  focalLengthMm: number,
): StoryThreeDBlockingState | undefined {
  if (!prev3d) return undefined;
  return Object.freeze({
    ...prev3d,
    cameraAzimuthDeg: Number(azimuthDeg.toFixed(1)),
    focalLengthMm: Math.round(focalLengthMm),
  });
}

/**
 * 감지된 180도 시선축 월경, 30도 미만 점프컷, 3연속 단조 샷 사이즈를 대사·지문 변형 없이 원클릭으로 정합한다.
 */
export function harmonizeCinematographyGrammarAcrossCuts(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: CinematographyGrammarAuditReport;
  readonly afterReport: CinematographyGrammarAuditReport;
  readonly adjustedCutCount: number;
} {
  const beforeReport = auditCinematographyAxisAndJumpCuts(doc);
  if (beforeReport.grammarClean) {
    return Object.freeze({ nextDocument: doc, beforeReport, afterReport: beforeReport, adjustedCutCount: 0 });
  }

  const workingCuts: PlotrCutCard[] = [...doc.cuts];
  let adjustedCutCount = 0;
  let activeLoc = "";
  let lockedHemi: -1 | 0 | 1 = 0;
  let sameFramingRun = 1;

  for (let i = 0; i < workingCuts.length; i += 1) {
    let cut = workingCuts[i]!;
    const loc = cut.locationName.trim();
    if (i === 0 || loc !== activeLoc || Boolean(workingCuts[i - 1]?.isFlashback) !== Boolean(cut.isFlashback)) {
      activeLoc = loc;
      lockedHemi = computeLineOfActionHemisphere(cut, inferCutAzimuthDeg(cut));
      sameFramingRun = 1;
      continue;
    }

    const prevCut = workingCuts[i - 1]!;
    const prevCode = inferFramingCode(prevCut);
    let currCode = inferFramingCode(cut);
    let currAz = inferCutAzimuthDeg(cut);
    let currFocal = inferCutFocalMm(cut, currCode);
    let currSide: PlotrCameraSide = cut.cameraSide;
    let mutated = false;

    const currHemi = computeLineOfActionHemisphere(cut, currAz);
    if (currHemi !== 0 && lockedHemi !== 0 && currHemi !== lockedHemi) {
      const prevSp = prevCut.dialogues[0]?.speaker?.trim() ?? "";
      const currSp = cut.dialogues[0]?.speaker?.trim() ?? "";
      if (Boolean(prevCut.blocking3d && cut.blocking3d) || (prevSp !== "" && prevSp === currSp)) {
        // 3D 외적 반구가 lockedHemi와 일치할 때까지 정면/후면 각도를 대칭 투영(180 - az)
        const mirroredAz = currAz >= 0 ? 180 - currAz : -180 - currAz;
        currAz = computeLineOfActionHemisphere(cut, -currAz) === lockedHemi ? -currAz : mirroredAz;
        currSide = prevCut.cameraSide === "center" ? "left" : prevCut.cameraSide;
        mutated = true;
      }
    } else if (currHemi === 0) {
      lockedHemi = 0;
    } else if (lockedHemi === 0) {
      lockedHemi = currHemi;
    }

    if (currCode === prevCode) {
      sameFramingRun += 1;
      if (sameFramingRun >= 3) {
        currCode = cut.tensionScore >= 72 ? (prevCode === 4 ? 2 : 4) : (prevCode === 1 ? 3 : 1);
        currFocal = DEFAULT_FOCAL_BY_CODE[currCode] ?? 50;
        sameFramingRun = 1;
        mutated = true;
      }
    } else {
      sameFramingRun = 1;
    }

    const prevAz = inferCutAzimuthDeg(prevCut);
    const deltaDeg = shortestAngularDistanceDeg(prevAz, currAz);
    const prevFocal = Math.max(12, inferCutFocalMm(prevCut, prevCode));
    if (
      (prevCut.referencedAssetIds[0] ?? "") === (cut.referencedAssetIds[0] ?? "") &&
      deltaDeg > 0.5 &&
      deltaDeg < 30 &&
      Math.abs(Math.log(currFocal / prevFocal)) < 0.2 &&
      currCode === prevCode
    ) {
      currCode = prevCode === 4 ? 3 : 4;
      currFocal = DEFAULT_FOCAL_BY_CODE[currCode] ?? 85;
      sameFramingRun = 1;
      mutated = true;
    }

    if (mutated) {
      adjustedCutCount += 1;
      const nextFramingId = CODE_TO_FRAMING_ID[currCode] ?? "bust";
      const next3d = patchBlocking3dCamera(cut.blocking3d, currAz, currFocal);
      cut = Object.freeze({
        ...cut,
        cameraSide: currSide,
        framingPreset: nextFramingId,
        cameraShot: SHOT_LABEL_BY_FRAMING[nextFramingId],
        ...(next3d ? { blocking3d: next3d } : {}),
      });
      workingCuts[i] = cut;
    }
  }

  const nextDocument: PlotrDocumentState =
    adjustedCutCount > 0 ? Object.freeze({ ...doc, cuts: Object.freeze(workingCuts) }) : doc;
  const afterReport = auditCinematographyAxisAndJumpCuts(nextDocument);
  return Object.freeze({ nextDocument, beforeReport, afterReport, adjustedCutCount });
}

/** 스튜디오 연출팀 공유용 부감(Overhead Floorplan) 180도 시선축 & 컷별 카메라 화각 콘 동선도(`.svg`)를 생성한다. */
export function exportOverheadFloorplanCameraPlotSvg(
  title: string,
  doc: PlotrDocumentState,
): string {
  const audit = auditCinematographyAxisAndJumpCuts(doc);
  const width = 680;
  const height = 420;
  const stageCx = 340;
  const stageCy = 220;

  const camCones = audit.samples
    .slice(0, 16)
    .map((sample, idx) => {
      const rad = (sample.azimuthDeg * Math.PI) / 180;
      const orbitR = 112 + (idx % 3) * 20;
      const hemiSign = sample.axisHemisphere < 0 ? -1 : 1;
      const cx = Number((stageCx + Math.sin(rad) * orbitR).toFixed(1));
      const cy = Number((stageCy + hemiSign * Math.max(42, Math.abs(Math.cos(rad)) * orbitR * 0.72)).toFixed(1));
      const halfFovRad = Math.atan(18 / Math.max(18, sample.focalLengthMm));
      const aimAngle = Math.atan2(stageCy - cy, stageCx - cx);
      const lx = Number((cx + Math.cos(aimAngle - halfFovRad) * 52).toFixed(1));
      const ly = Number((cy + Math.sin(aimAngle - halfFovRad) * 52).toFixed(1));
      const rx = Number((cx + Math.cos(aimAngle + halfFovRad) * 52).toFixed(1));
      const ry = Number((cy + Math.sin(aimAngle + halfFovRad) * 52).toFixed(1));
      const tone = audit.violations.some((v) => v.cutId === sample.cutId) ? "oklch(0.68 0.2 32)" : "oklch(0.7 0.15 225)";
      return `<g data-camera-cut="${escapeXml(sample.cutId)}"><polygon points="${cx},${cy} ${lx},${ly} ${rx},${ry}" fill="${tone}" fill-opacity="0.18" stroke="${tone}" stroke-width="1.2" /><circle cx="${cx}" cy="${cy}" r="11" fill="oklch(0.2 0.02 255)" stroke="${tone}" stroke-width="2" /><text x="${cx}" y="${(cy + 4).toFixed(1)}" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="oklch(0.96 0.01 250)">${idx + 1}</text></g>`;
    })
    .join("\n  ");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-camera-floorplan-svg">`,
    `  <rect width="${width}" height="${height}" rx="16" fill="oklch(0.15 0.015 255)" />`,
    `  <rect x="36" y="220" width="608" height="176" rx="12" fill="oklch(0.22 0.03 235 / 0.45)" />`,
    `  <line x1="48" y1="${stageCy}" x2="632" y2="${stageCy}" stroke="oklch(0.72 0.17 40)" stroke-width="2" stroke-dasharray="8 6" />`,
    `  <text x="624" y="${stageCy - 8}" text-anchor="end" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="oklch(0.78 0.15 45)">180° 시선축 (Line of Action)</text>`,
    `  <text x="54" y="384" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.76 0.09 225)">안전 카메라 반구 (180° Safe Hemisphere)</text>`,
    `  <circle cx="250" cy="${stageCy}" r="18" fill="oklch(0.58 0.17 340)" stroke="oklch(0.95 0.01 250)" stroke-width="2" />`,
    `  <text x="250" y="${stageCy + 4}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="oklch(0.98 0.01 250)">A</text>`,
    `  <circle cx="430" cy="${stageCy}" r="18" fill="oklch(0.56 0.16 250)" stroke="oklch(0.95 0.01 250)" stroke-width="2" />`,
    `  <text x="430" y="${stageCy + 4}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="oklch(0.98 0.01 250)">B</text>`,
    `  ${camCones}`,
    `  <text x="24" y="32" font-family="Pretendard, sans-serif" font-size="15" font-weight="700" fill="oklch(0.97 0.01 250)">${escapeXml(title.trim() || "스토리 무대")} — 부감 카메라 동선 &amp; 180° 시선축 설계도 (${audit.grammarScore}점)</text>`,
    `  <text x="24" y="52" font-family="Pretendard, sans-serif" font-size="11.5" fill="oklch(0.75 0.03 250)">${escapeXml(audit.summaryKo)}</text>`,
    `</svg>`,
  ].join("\n");
}
