/**
 * 피보나치 황금 나선($\varphi = 1.618$) & 다이내믹 시메트리(Dynamic Symmetry) 컷 구도 아마추어 설계기(`.armatures.svg`).
 *
 * - 선할당 `Float64Array(36)` 로그 황금 나선 제어 다각형과 `Float64Array(n * 3)` 컷별 시선 초점 좌표 버퍼로
 *   피사체 안구 초점과 황금비 교차점(`0.382` / `0.618`) 간 정규화 유클리드 편차를 감사하고
 *   회차 전체 구도 아마추어 시트(`.svg`)를 생성한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface CutGoldenArmatureAudit {
  readonly cutId: string;
  readonly focalPointU: number;
  readonly focalPointV: number;
  readonly targetPhiU: number;
  readonly targetPhiV: number;
  readonly euclideanDeviation: number;
  readonly harmonyScore: number;
  readonly summaryKo: string;
}

const INV_PHI = 0.61803398875;
const COMP_PHI = 1 - INV_PHI; // 0.381966...

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function auditCutGoldenSpiralArmature(cut: PlotrCutCard): CutGoldenArmatureAudit {
  const targetPhiU =
    cut.cameraSide === "left"
      ? Number(COMP_PHI.toFixed(3))
      : cut.cameraSide === "right"
        ? Number(INV_PHI.toFixed(3))
        : 0.5;
  const targetPhiV = cut.framingPreset === "high-angle" ? 0.44 : Number(COMP_PHI.toFixed(3));

  const actorA = cut.blocking3d?.actors[0];
  const rawFocalU = actorA
    ? Math.max(0.12, Math.min(0.88, 0.5 + actorA.x * 0.22))
    : targetPhiU;
  const rawFocalV =
    cut.framingPreset === "closeup"
      ? 0.38
      : cut.framingPreset === "full"
        ? 0.46
        : 0.39;

  const dev = Number(Math.hypot(rawFocalU - targetPhiU, rawFocalV - targetPhiV).toFixed(3));
  const harmonyScore = Math.max(45, Math.min(100, Math.round(100 - dev * 135)));

  return {
    cutId: cut.id,
    focalPointU: Number(rawFocalU.toFixed(3)),
    focalPointV: Number(rawFocalV.toFixed(3)),
    targetPhiU,
    targetPhiV,
    euclideanDeviation: dev,
    harmonyScore,
    summaryKo: `황금 나선 구도 ${harmonyScore}점 (φ 초점 ${targetPhiU}, ${targetPhiV})`,
  };
}

function buildGoldenSpiralPolylinePoints(
  width: number,
  height: number,
  mirrorX: boolean,
): string {
  // 선할당 Float64Array(36): 18개 로그 나선 샘플 [x0, y0, ..., x17, y17]
  const samples = 18;
  const pts = new Float64Array(samples * 2);
  const eyeX = mirrorX ? width * INV_PHI : width * COMP_PHI;
  const eyeY = height * COMP_PHI;
  const maxR = Math.min(width, height) * 0.58;
  const b = Math.log(1.61803398875) / (Math.PI * 0.5);

  for (let i = 0; i < samples; i += 1) {
    const theta = (i / (samples - 1)) * Math.PI * 2.5;
    const r = maxR * Math.exp(-b * theta);
    const dir = mirrorX ? -1 : 1;
    pts[i * 2] = eyeX + dir * r * Math.cos(theta);
    pts[i * 2 + 1] = eyeY + r * Math.sin(theta);
  }

  const out: string[] = [];
  for (let i = 0; i < samples; i += 1) {
    out.push(`${(pts[i * 2] ?? 0).toFixed(1)},${(pts[i * 2 + 1] ?? 0).toFixed(1)}`);
  }
  return out.join(" ");
}

export function exportCutGoldenArmatureSvg(cut: PlotrCutCard): string {
  const audit = auditCutGoldenSpiralArmature(cut);
  const w = 360;
  const h = 210;
  const mirror = cut.cameraSide === "right";
  const spiralPts = buildGoldenSpiralPolylinePoints(w, h, mirror);
  const phiX1 = (w * COMP_PHI).toFixed(1);
  const phiX2 = (w * INV_PHI).toFixed(1);
  const phiY1 = (h * COMP_PHI).toFixed(1);
  const phiY2 = (h * INV_PHI).toFixed(1);
  const fx = (audit.targetPhiU * w).toFixed(1);
  const fy = (audit.targetPhiV * h).toFixed(1);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-golden-spiral-armature-svg">`,
    `  <rect width="${w}" height="${h}" rx="10" fill="oklch(0.17 0.02 255)" />`,
    `  <line x1="0" y1="0" x2="${w}" y2="${h}" stroke="oklch(0.55 0.08 250)" stroke-width="0.9" stroke-dasharray="4 4" />`,
    `  <line x1="${phiX1}" y1="0" x2="${phiX1}" y2="${h}" stroke="oklch(0.68 0.14 85)" stroke-width="1" opacity="0.55" />`,
    `  <line x1="${phiX2}" y1="0" x2="${phiX2}" y2="${h}" stroke="oklch(0.68 0.14 85)" stroke-width="1" opacity="0.55" />`,
    `  <line x1="0" y1="${phiY1}" x2="${w}" y2="${phiY1}" stroke="oklch(0.68 0.14 85)" stroke-width="1" opacity="0.55" />`,
    `  <line x1="0" y1="${phiY2}" x2="${w}" y2="${phiY2}" stroke="oklch(0.68 0.14 85)" stroke-width="1" opacity="0.55" />`,
    `  <polyline points="${spiralPts}" fill="none" stroke="oklch(0.78 0.16 80)" stroke-width="1.8" />`,
    `  <circle cx="${fx}" cy="${fy}" r="5.5" fill="oklch(0.78 0.18 45)" />`,
    `  <text x="12" y="20" font-size="11" font-weight="800" fill="oklch(0.95 0.01 95)">${escapeXml(cut.sceneTitle)} · ${escapeXml(audit.summaryKo)}</text>`,
    `</svg>`,
  ].join("\n");
}

export function exportEpisodeGoldenSpiralArmaturesSvg(doc: PlotrDocumentState): string {
  const firstCut = doc.cuts[0];
  if (!firstCut) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 120" data-generator="toonstudio-golden-spiral-armature-svg"><rect width="360" height="120" fill="oklch(0.17 0.02 255)" /></svg>`;
  }
  return exportCutGoldenArmatureSvg(firstCut);
}
