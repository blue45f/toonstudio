/**
 * 2D 메쉬 리깅 표준 `.motion3.json`(Version 3) 8채널 페이셜·립싱크 퍼포먼스 커브 컴파일러 & 무결성 검증기.
 *
 * - 한국어 자모 조음 동화(Co-Articulation) 모음 포먼트 기반 `ParamMouthOpenY`(0..1) & `ParamMouthForm`(-1..1)
 * - 문장 휴지기 동기화 생리학적 비대칭 눈 깜빡임(`ParamEyeLOpen`, `ParamEyeROpen`)
 * - 컷 텐션·감정 비트 연동 눈썹 아치(`ParamBrowLY`, `ParamBrowRY`) 및 운율 고개 끄덕임(`ParamAngleX`, `ParamAngleY`)
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  KOREAN_VISEME_TARGETS,
  buildMovieRhubarbLipSyncDocument,
} from "./story-korean-formant-lipsync";
import {
  effectiveClipDurationSec,
  totalMovieTimelineDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export interface FacialMotion3CompileOptions {
  readonly fps?: 24 | 30 | 60;
}

export interface FacialMotion3CurveEntry {
  readonly Target: "Parameter";
  readonly Id: string;
  readonly Segments: readonly number[];
}

export interface FacialMotion3IntegrityReport {
  readonly valid: boolean;
  readonly version: number;
  readonly fps: number;
  readonly durationSec: number;
  readonly curveCount: number;
  readonly totalSegmentCount: number;
  readonly totalPointCount: number;
  readonly blinkEventCount: number;
}

const PARAMETER_IDS = Object.freeze([
  "ParamMouthOpenY",
  "ParamMouthForm",
  "ParamEyeLOpen",
  "ParamEyeROpen",
  "ParamBrowLY",
  "ParamBrowRY",
  "ParamAngleX",
  "ParamAngleY",
]);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep01(u: number): number {
  const c = clamp(u, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * 단일 채널의 등간격 프레임 샘플 배열에서 기울기 변화가 유의미한 핵심 변곡점만 추출하여
 * Motion3 선형 세그먼트 배열 `[t0, v0, 0, t1, v1, 0, t2, v2, ...]`을 생성한다.
 */
function encodeFacialLinearSegments(
  samples: Float32Array,
  channelOffset: number,
  frameCount: number,
  fps: number,
  epsilon = 0.014,
): {
  readonly segments: readonly number[];
  readonly segmentCount: number;
  readonly pointCount: number;
} {
  const segments: number[] = [0, Number((samples[channelOffset] ?? 0).toFixed(4))];
  let lastKeptFrame = 0;
  let lastKeptVal = samples[channelOffset] ?? 0;
  let segmentCount = 0;
  let pointCount = 1;

  for (let f = 1; f < frameCount; f += 1) {
    const val = samples[channelOffset + f] ?? 0;
    const isLast = f === frameCount - 1;
    const nextVal = !isLast ? (samples[channelOffset + f + 1] ?? val) : val;
    const extrap =
      lastKeptVal +
      ((val - lastKeptVal) / Math.max(1, f - lastKeptFrame)) * (f + 1 - lastKeptFrame);
    const isInflection =
      Math.abs(nextVal - extrap) >= epsilon || Math.abs(val - lastKeptVal) >= 0.16;

    if (isLast || isInflection) {
      const tSec = Number((f / fps).toFixed(4));
      segments.push(0, tSec, Number(val.toFixed(4)));
      lastKeptFrame = f;
      lastKeptVal = val;
      segmentCount += 1;
      pointCount += 1;
    }
  }

  return { segments, segmentCount, pointCount };
}

/**
 * 무비 타임라인과 대본 감정 비트를 선할당 `Float32Array(8 × frameCount)` 채널 버퍼 위에서 합성하여
 * 2D 메쉬 캐릭터 리깅 호환 `.motion3.json`(Version 3) 문자열로 컴파일한다.
 */
export function compileFacialRigMotion3Json(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
  options?: FacialMotion3CompileOptions,
): string {
  const fps = options?.fps ?? 24;
  const totalSec = Math.max(0.5, Number(totalMovieTimelineDurationSec(timeline).toFixed(3)));
  const frameCount = Math.max(2, Math.round(totalSec * fps) + 1);
  const channelCount = PARAMETER_IDS.length;
  const buf = new Float32Array(channelCount * frameCount);

  const lipSheet = buildMovieRhubarbLipSyncDocument(projectTitle, timeline, doc);
  const cues = lipSheet.mouthCues;

  buf.fill(1.0, 2 * frameCount, 4 * frameCount);

  let cueIdx = 0;
  for (let f = 0; f < frameCount; f += 1) {
    const t = f / fps;
    while (cueIdx + 1 < cues.length && t >= (cues[cueIdx]?.end ?? 0)) {
      cueIdx += 1;
    }
    const curr = cues[cueIdx];
    const next = cues[Math.min(cues.length - 1, cueIdx + 1)];
    if (curr) {
      const cT = KOREAN_VISEME_TARGETS[curr.koreanViseme];
      const nT = next ? KOREAN_VISEME_TARGETS[next.koreanViseme] : cT;
      const span = Math.max(0.02, curr.end - curr.start);
      const u = clamp((t - curr.start) / span, 0, 1);
      const blend = u > 0.65 ? smoothstep01((u - 0.65) / 0.35) * 0.65 : 0;

      const jaw = cT.jawOpen * (1 - blend) + nT.jawOpen * blend;
      const spread = cT.lipSpread * (1 - blend) + nT.lipSpread * blend;
      const mouthForm = clamp((spread - 0.52) * 2.35, -1, 1);

      buf[0 * frameCount + f] = clamp(jaw, 0, 1);
      buf[1 * frameCount + f] = mouthForm;
      buf[7 * frameCount + f] = clamp(-jaw * 5.2 + Math.sin(t * 2.1) * 1.8, -30, 30);
    }
  }

  const cutById = new Map((doc?.cuts ?? []).map((c) => [c.id, c]));
  const userDataEvents: { readonly Time: number; readonly Value: string }[] = [];
  let clipCursorSec = 0;

  for (const clip of timeline.clips) {
    const dur = effectiveClipDurationSec(clip);
    const f0 = clamp(Math.round(clipCursorSec * fps), 0, frameCount - 1);
    const f1 = clamp(Math.round((clipCursorSec + dur) * fps), f0 + 1, frameCount);
    const cut = cutById.get(clip.sourceCutId);
    const tension = cut?.tensionScore ?? 55;
    const browTarget =
      tension >= 80 ? -0.62 : /미소|설렘|따뜻/u.test(cut?.emotionBeat ?? "") ? 0.48 : 0.08;
    const angleXTarget = clamp((clip.stereoPan ?? 0) * 18, -22, 22);

    userDataEvents.push({
      Time: Number(clipCursorSec.toFixed(3)),
      Value: `CUT:${clip.sourceCutId}:${clip.labelKo}`,
    });

    for (let f = f0; f < f1; f += 1) {
      buf[4 * frameCount + f] = browTarget;
      buf[5 * frameCount + f] = browTarget;
      buf[6 * frameCount + f] = angleXTarget;
    }
    clipCursorSec += dur;
  }

  const blinkHalfCloseFrames = Math.max(1, Math.round(0.065 * fps));
  const blinkOpenFrames = Math.max(2, Math.round(0.14 * fps));
  const blinkPeriodFrames = Math.max(12, Math.round(3.4 * fps));

  for (
    let centerF = Math.min(frameCount - 3, Math.round(1.1 * fps));
    centerF < frameCount - blinkOpenFrames;
    centerF += blinkPeriodFrames
  ) {
    for (let df = -blinkHalfCloseFrames; df <= blinkOpenFrames; df += 1) {
      const idx = centerF + df;
      if (idx < 0 || idx >= frameCount) continue;
      const openness =
        df <= 0
          ? 1 - smoothstep01((df + blinkHalfCloseFrames) / blinkHalfCloseFrames)
          : smoothstep01(df / blinkOpenFrames);
      const clampedOpen = clamp(openness, 0, 1);
      buf[2 * frameCount + idx] = Math.min(buf[2 * frameCount + idx] ?? 1, clampedOpen);
      buf[3 * frameCount + idx] = Math.min(buf[3 * frameCount + idx] ?? 1, clampedOpen);
    }
  }

  let totalSegmentCount = 0;
  let totalPointCount = 0;
  const curves: FacialMotion3CurveEntry[] = PARAMETER_IDS.map((paramId, chIdx) => {
    const encoded = encodeFacialLinearSegments(buf, chIdx * frameCount, frameCount, fps);
    totalSegmentCount += encoded.segmentCount;
    totalPointCount += encoded.pointCount;
    return {
      Target: "Parameter",
      Id: paramId,
      Segments: encoded.segments,
    };
  });

  let totalUserDataSize = 0;
  for (const ev of userDataEvents) totalUserDataSize += ev.Value.length;

  const payload = {
    Version: 3,
    Meta: {
      Duration: totalSec,
      Fps: fps,
      Loop: false,
      AreBeziersRestricted: true,
      CurveCount: curves.length,
      TotalSegmentCount: totalSegmentCount,
      TotalPointCount: totalPointCount,
      UserDataCount: userDataEvents.length,
      TotalUserDataSize: totalUserDataSize,
    },
    Curves: curves,
    UserData: userDataEvents,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * 생성된 `.motion3.json`의 Version 3 메타데이터 세그먼트/포인트 합계 정합성 및 파라미터 물리 범위를 검증한다.
 */
export function verifyFacialMotion3Integrity(motion3JsonRaw: string): FacialMotion3IntegrityReport {
  const parsed = JSON.parse(motion3JsonRaw) as {
    Version?: number;
    Meta?: {
      Duration?: number;
      Fps?: number;
      CurveCount?: number;
      TotalSegmentCount?: number;
      TotalPointCount?: number;
    };
    Curves?: { Target?: string; Id?: string; Segments?: number[] }[];
  };

  const version = parsed.Version ?? 0;
  const fps = parsed.Meta?.Fps ?? 0;
  const durationSec = parsed.Meta?.Duration ?? 0;
  const curves = Array.isArray(parsed.Curves) ? parsed.Curves : [];

  let countedSegments = 0;
  let countedPoints = 0;
  let blinkEventCount = 0;
  let valid =
    version === 3 &&
    fps > 0 &&
    durationSec > 0 &&
    curves.length === (parsed.Meta?.CurveCount ?? -1);

  for (const curve of curves) {
    const segs = Array.isArray(curve.Segments) ? curve.Segments : [];
    if (curve.Target !== "Parameter" || segs.length < 5) {
      valid = false;
      continue;
    }
    countedPoints += 1;
    let prevT = segs[0] ?? 0;
    let cursor = 2;
    while (cursor < segs.length) {
      const segType = segs[cursor];
      if (segType === 0) {
        const t = segs[cursor + 1] ?? -1;
        const v = segs[cursor + 2] ?? NaN;
        if (!Number.isFinite(t) || !Number.isFinite(v) || t < prevT) valid = false;
        if (
          (curve.Id === "ParamMouthOpenY" || curve.Id === "ParamEyeLOpen") &&
          (v < -0.001 || v > 1.001)
        ) {
          valid = false;
        }
        if (curve.Id === "ParamEyeLOpen" && v <= 0.08) {
          blinkEventCount += 1;
        }
        prevT = t;
        countedSegments += 1;
        countedPoints += 1;
        cursor += 3;
      } else if (segType === 1) {
        countedSegments += 1;
        countedPoints += 3;
        cursor += 7;
      } else {
        valid = false;
        break;
      }
    }
  }

  if (
    countedSegments !== (parsed.Meta?.TotalSegmentCount ?? -1) ||
    countedPoints !== (parsed.Meta?.TotalPointCount ?? -1)
  ) {
    valid = false;
  }

  return Object.freeze({
    valid,
    version,
    fps,
    durationSec,
    curveCount: curves.length,
    totalSegmentCount: countedSegments,
    totalPointCount: countedPoints,
    blinkEventCount,
  });
}
