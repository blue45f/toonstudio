/**
 * 1차 앰비소닉스(First-Order Ambisonics, FOA) AmbiX(ACN 채널 순서 0:W, 1:Y, 2:Z, 3:X · SN3D 정규화)
 * 4채널 16비트 PCM RIFF `.ambix.wav` 공간 음향 합성기 & 360° 구면 조화 음장 레이더(`.svg`) 출력기.
 *
 * - 컷별 3D 블로킹 배우 방위각·고도각 $(\theta, \phi)$ 또는 카메라 좌/우 패닝을 구면 조화 기저
 *   $(Y_0^0 = 1,\; Y_1^{-1} = \sin\theta\cos\phi,\; Y_1^0 = \sin\phi,\; Y_1^1 = \cos\theta\cos\phi)$로 투영한다.
 * - 선할당 `Float32Array` 4채널 버퍼 위에서 무할당 루프로 폴리 효과음과 대사 성우 가이드 포먼트를 합성한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { MAX_MOVIE_AUDIO_SECONDS } from "./story-movie-audio-wav";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type StoryMovieClip,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export const FOA_AMBIX_CHANNELS = 4;
export const FOA_DEFAULT_SAMPLE_RATE = 11_025;

export interface FoaClipSpatialCue {
  readonly clipId: string;
  readonly labelKo: string;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly weightsSn3d: readonly [number, number, number, number];
}

export interface FoaAmbixSynthesisResult {
  readonly wavBytes: Uint8Array;
  readonly sampleRate: number;
  readonly totalFrames: number;
  readonly channelRmsSn3d: readonly [number, number, number, number];
  readonly clipCues: readonly FoaClipSpatialCue[];
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function nextLcg(seed: number): number {
  return (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
}

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    target[offset + i] = text.charCodeAt(i);
  }
}

/**
 * AmbiX 좌표계(+X 정면 0°, +Y 좌측 +90°, +Z 상방 +90°) 기준 SN3D 구면 조화 가중치 [W, Y, Z, X]를 계산한다.
 */
export function computeSn3dFirstOrderWeights(
  azimuthDeg: number,
  elevationDeg: number,
): readonly [number, number, number, number] {
  const azRad = (azimuthDeg * Math.PI) / 180;
  const elRad = (Math.max(-85, Math.min(85, elevationDeg)) * Math.PI) / 180;
  const cosEl = Math.cos(elRad);
  const w = 1;
  const y = Number((Math.sin(azRad) * cosEl).toFixed(5));
  const z = Number(Math.sin(elRad).toFixed(5));
  const x = Number((Math.cos(azRad) * cosEl).toFixed(5));
  return [w, y, z, x];
}

function resolveClipAnglesDeg(
  clip: StoryMovieClip,
  cut: PlotrCutCard | undefined,
): { readonly azimuthDeg: number; readonly elevationDeg: number } {
  if (cut?.blocking3d) {
    const [a, b] = cut.blocking3d.actors;
    const cx = 0.5 * (a.x + b.x) - 180;
    const cz = Math.max(40, 220 - 0.5 * (a.z + b.z));
    // 화면 좌측(cx < 0)은 AmbiX +Y(+방위각), 우측(cx > 0)은 -방위각
    const relAz = (-Math.atan2(cx, cz) * 180) / Math.PI - cut.blocking3d.cameraAzimuthDeg * 0.25;
    const azimuthDeg = Number(Math.max(-135, Math.min(135, relAz)).toFixed(1));
    const elevationDeg = Number(
      Math.max(-45, Math.min(45, -cut.blocking3d.cameraElevationDeg * 0.6)).toFixed(1),
    );
    return { azimuthDeg, elevationDeg };
  }

  const pan = clip.stereoPan ?? (cut?.cameraSide === "left" ? -0.48 : cut?.cameraSide === "right" ? 0.48 : 0);
  // stereoPan < 0(좌측) -> AmbiX +Y(+방위각)
  const azimuthDeg = Number((-pan * 78).toFixed(1));
  const elevationDeg =
    cut?.framingPreset === "high-angle"
      ? -18
      : cut?.effectLine === "fall"
        ? 22
        : 0;
  return { azimuthDeg, elevationDeg };
}

export function synthesizeFoaAmbixTimelineWav(
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
  sampleRate = FOA_DEFAULT_SAMPLE_RATE,
): FoaAmbixSynthesisResult {
  const safeRate = Number.isFinite(sampleRate)
    ? Math.max(8_000, Math.min(48_000, Math.round(sampleRate)))
    : FOA_DEFAULT_SAMPLE_RATE;
  const durationSec = totalMovieTimelineDurationSec(timeline);
  if (!Number.isFinite(durationSec) || durationSec > MAX_MOVIE_AUDIO_SECONDS) {
    throw new RangeError("FOA AmbiX soundtrack exceeds supported duration");
  }

  const totalSec = Math.max(0.5, durationSec);
  const totalFrames = Math.max(1, Math.round(totalSec * safeRate));
  const chW = new Float32Array(totalFrames);
  const chY = new Float32Array(totalFrames);
  const chZ = new Float32Array(totalFrames);
  const chX = new Float32Array(totalFrames);

  const cutById = new Map(doc?.cuts.map((c) => [c.id, c]) ?? []);
  const clipCues: FoaClipSpatialCue[] = [];

  let cursorFrame = 0;
  timeline.clips.forEach((clip, idx) => {
    const cut = cutById.get(clip.sourceCutId);
    const { azimuthDeg, elevationDeg } = resolveClipAnglesDeg(clip, cut);
    const weightsSn3d = computeSn3dFirstOrderWeights(azimuthDeg, elevationDeg);
    clipCues.push({
      clipId: clip.id,
      labelKo: clip.labelKo,
      azimuthDeg,
      elevationDeg,
      weightsSn3d,
    });

    const durSec = effectiveClipDurationSec(clip);
    const clipFrames = Math.max(1, Math.round(durSec * safeRate));
    const hasDialogue = clip.cutSubtitleKo.trim().length > 0;
    const sweepDeg = clip.cameraMotion === "shake" ? 18 : clip.cameraMotion === "pan-down" ? -12 : 0;
    const baseAzRad = (azimuthDeg * Math.PI) / 180;
    const baseElRad = (elevationDeg * Math.PI) / 180;
    let rng = ((idx + 1) * 12_973) >>> 0;
    let lp = 0;

    for (let i = 0; i < clipFrames; i += 1) {
      const dst = cursorFrame + i;
      if (dst >= totalFrames) break;
      const tSec = i / safeRate;
      const progress = i / Math.max(1, clipFrames - 1);
      rng = nextLcg(rng);
      const white = rng / 2_147_483_648 - 1;
      lp = lp * 0.85 + white * 0.15;

      let mono = 0;
      if (clip.sfxPresetId === "impact") {
        mono += (tSec < 0.7 ? Math.exp(-tSec * 6.5) : 0) * Math.sin(2 * Math.PI * 68 * tSec) * 0.55;
      } else if (clip.sfxPresetId === "rain" || clip.sfxPresetId === "wind") {
        mono += lp * 0.28;
      } else if (clip.sfxPresetId === "clock" || clip.sfxPresetId === "footstep") {
        const phase = tSec % 0.5;
        mono += (phase < 0.06 ? Math.exp(-phase * 55) : 0) * Math.sin(2 * Math.PI * 340 * phase) * 0.42;
      }

      if (hasDialogue) {
        // 한국어 유성음 2-포먼트 공간 성우 정위 가이드 파형
        const sylGate = Math.sin(Math.PI * Math.min(1, (tSec * 3.2) % 1));
        const f1 = Math.sin(2 * Math.PI * 460 * tSec) * 0.22;
        const f2 = Math.sin(2 * Math.PI * 1_380 * tSec) * 0.11;
        mono += sylGate * (f1 + f2);
      }

      if (mono === 0) {
        mono = lp * 0.06;
      }

      const dynAz = baseAzRad + ((sweepDeg * (progress - 0.5)) * Math.PI) / 180;
      const cosEl = Math.cos(baseElRad);
      chW[dst] = (chW[dst] ?? 0) + mono;
      chY[dst] = (chY[dst] ?? 0) + mono * Math.sin(dynAz) * cosEl;
      chZ[dst] = (chZ[dst] ?? 0) + mono * Math.sin(baseElRad);
      chX[dst] = (chX[dst] ?? 0) + mono * Math.cos(dynAz) * cosEl;
    }
    cursorFrame += clipFrames;
  });

  const blockAlign = FOA_AMBIX_CHANNELS * 2;
  const dataBytes = totalFrames * blockAlign;
  const wavBytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(wavBytes.buffer);

  writeAscii(wavBytes, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(wavBytes, 8, "WAVE");
  writeAscii(wavBytes, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, FOA_AMBIX_CHANNELS, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(wavBytes, 36, "data");
  view.setUint32(40, dataBytes, true);

  let sqW = 0;
  let sqY = 0;
  let sqZ = 0;
  let sqX = 0;

  for (let i = 0; i < totalFrames; i += 1) {
    const wVal = Math.tanh(chW[i] ?? 0);
    const yVal = Math.tanh(chY[i] ?? 0);
    const zVal = Math.tanh(chZ[i] ?? 0);
    const xVal = Math.tanh(chX[i] ?? 0);
    sqW += wVal * wVal;
    sqY += yVal * yVal;
    sqZ += zVal * zVal;
    sqX += xVal * xVal;

    const off = 44 + i * 8;
    view.setInt16(off, Math.max(-32_768, Math.min(32_767, Math.round(wVal * 28_000))), true);
    view.setInt16(off + 2, Math.max(-32_768, Math.min(32_767, Math.round(yVal * 28_000))), true);
    view.setInt16(off + 4, Math.max(-32_768, Math.min(32_767, Math.round(zVal * 28_000))), true);
    view.setInt16(off + 6, Math.max(-32_768, Math.min(32_767, Math.round(xVal * 28_000))), true);
  }

  const channelRmsSn3d: readonly [number, number, number, number] = [
    Number(Math.sqrt(sqW / totalFrames).toFixed(4)),
    Number(Math.sqrt(sqY / totalFrames).toFixed(4)),
    Number(Math.sqrt(sqZ / totalFrames).toFixed(4)),
    Number(Math.sqrt(sqX / totalFrames).toFixed(4)),
  ];

  return {
    wavBytes,
    sampleRate: safeRate,
    totalFrames,
    channelRmsSn3d,
    clipCues,
  };
}

export function exportFoaAmbixSoundfieldRadarSvg(
  projectTitle: string,
  cues: readonly FoaClipSpatialCue[],
): string {
  const size = 320;
  const cx = 160;
  const cy = 172;
  const maxR = 112;

  const nodes = cues
    .map((cue, idx) => {
      // 정면(+X, azimuth 0°)이 레이더 상단(12시), 좌측(+Y, +90°)이 9시 방향
      const azRad = (cue.azimuthDeg * Math.PI) / 180;
      const elNorm = 1 - Math.abs(cue.elevationDeg) / 90;
      const r = Math.max(24, maxR * elNorm);
      const px = Number((cx - Math.sin(azRad) * r).toFixed(1));
      const py = Number((cy - Math.cos(azRad) * r).toFixed(1));
      return `<g data-clip-id="${escapeXml(cue.clipId)}">
  <line x1="${cx}" y1="${cy}" x2="${px}" y2="${py}" stroke="oklch(0.62 0.16 245)" stroke-width="1.3" opacity="0.7" />
  <circle cx="${px}" cy="${py}" r="7" fill="oklch(0.68 0.19 245)" stroke="oklch(0.96 0.01 255)" stroke-width="1.4" />
  <text x="${px}" y="${py - 10}" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.92 0.02 255)">#${idx + 1} (${cue.azimuthDeg}°)</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" data-generator="toonstudio-foa-ambix-radar-svg">`,
    `  <rect width="${size}" height="${size}" rx="12" fill="oklch(0.16 0.02 255)" />`,
    `  <text x="16" y="24" font-size="12.5" font-weight="800" fill="oklch(0.95 0.01 255)">${escapeXml(projectTitle || "무비 타임라인")} · FOA AmbiX(W/Y/Z/X) 음장 레이더</text>`,
    `  <text x="16" y="40" font-size="10" fill="oklch(0.74 0.03 255)">ACN 4채널 SN3D 구면 조화 · 정면(+X) 상단 · 좌(+Y) 9시</text>`,
    `  <circle cx="${cx}" cy="${cy}" r="${maxR}" fill="none" stroke="oklch(0.34 0.03 255)" stroke-width="1.2" />`,
    `  <circle cx="${cx}" cy="${cy}" r="${Math.round(maxR * 0.6)}" fill="none" stroke="oklch(0.28 0.03 255)" stroke-dasharray="4 3" />`,
    `  <line x1="${cx - maxR}" y1="${cy}" x2="${cx + maxR}" y2="${cy}" stroke="oklch(0.30 0.03 255)" />`,
    `  <line x1="${cx}" y1="${cy - maxR}" x2="${cx}" y2="${cy + maxR}" stroke="oklch(0.30 0.03 255)" />`,
    nodes,
    `</svg>`,
  ].join("\n");
}
