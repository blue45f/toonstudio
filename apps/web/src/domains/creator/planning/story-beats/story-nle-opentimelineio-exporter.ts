/**
 * Academy Software Foundation(ASWF) 표준 `OpenTimelineIO` (`Timeline.1` · `.otio`) 24fps 유리수 프레임 교환기.
 *
 * - DaVinci Resolve 19 · Unreal Engine Sequencer · Autodesk Flow/ShotGrid · Premiere/Avid OTIO 브리지와 호환되는
 *   `RationalTime.1`(`rate: 24`), `Stack.1`, 비디오 `V1_Story_Animatic` + 스테레오 폴리 오디오 `A1_Stereo_Foley_16LUFS`
 *   듀얼 트랙, `Transition.1`(`SMPTE_Dissolve`), 대사·복선 `Marker.2`를 정밀 직렬화한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import {
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";

export const OTIO_FRAME_RATE = 24;

interface OtioRationalTimeV1 {
  readonly OTIO_SCHEMA: "RationalTime.1";
  readonly rate: number;
  readonly value: number;
}

interface OtioTimeRangeV1 {
  readonly OTIO_SCHEMA: "TimeRange.1";
  readonly start_time: OtioRationalTimeV1;
  readonly duration: OtioRationalTimeV1;
}

interface OtioMarkerV2 {
  readonly OTIO_SCHEMA: "Marker.2";
  readonly name: string;
  readonly color: "GREEN" | "MAGENTA" | "CYAN";
  readonly marked_range: OtioTimeRangeV1;
  readonly comment: string;
}

function rationalFrames(frames: number): OtioRationalTimeV1 {
  return {
    OTIO_SCHEMA: "RationalTime.1",
    rate: OTIO_FRAME_RATE,
    value: Math.max(0, Math.round(frames)),
  };
}

function timeRangeFrames(startFrame: number, durationFrames: number): OtioTimeRangeV1 {
  return {
    OTIO_SCHEMA: "TimeRange.1",
    start_time: rationalFrames(startFrame),
    duration: rationalFrames(durationFrames),
  };
}

/**
 * 무비 타임라인과 스토리 문서를 표준 OpenTimelineIO(`Timeline.1`) JSON 문자열로 직렬화한다.
 */
export function buildMovieTimelineOpenTimelineIoJson(
  projectTitle: string,
  timeline: StoryMovieTimelineState,
  doc?: PlotrDocumentState,
): string {
  const safeName = (projectTitle.trim() || "ToonStudio Story Animatic").replace(/\r?\n/gu, " ");
  const cutMap = new Map(doc?.cuts.map((c) => [c.id, c]) ?? []);

  const videoChildren: Record<string, unknown>[] = [];
  const audioChildren: Record<string, unknown>[] = [];
  const globalMarkers: OtioMarkerV2[] = [];

  let totalTrackFrames = 0;

  timeline.clips.forEach((clip, idx) => {
    const durSec = effectiveClipDurationSec(clip);
    const clipFrames = Math.max(6, Math.round(durSec * OTIO_FRAME_RATE));
    const cut = cutMap.get(clip.sourceCutId);

    // 디졸브 전환(Transition.1) 삽입: 이전 클립과 현재 클립 사이 6프레임 크로스 디졸브
    if (clip.fadeIn && idx > 0) {
      videoChildren.push({
        OTIO_SCHEMA: "Transition.1",
        name: `Dissolve_${idx + 1}`,
        transition_type: "SMPTE_Dissolve",
        in_offset: rationalFrames(4),
        out_offset: rationalFrames(4),
        metadata: { toonstudio: { kind: "cross-dissolve" } },
      });
    }

    const clipMarkers: OtioMarkerV2[] = [];
    if (clip.cutSubtitleKo.trim()) {
      clipMarkers.push({
        OTIO_SCHEMA: "Marker.2",
        name: `Dialogue_${idx + 1}`,
        color: "GREEN",
        marked_range: timeRangeFrames(0, clipFrames),
        comment: clip.cutSubtitleKo.trim(),
      });
    }
    if (cut?.foreshadowTag?.trim()) {
      clipMarkers.push({
        OTIO_SCHEMA: "Marker.2",
        name: `Foreshadow:${cut.foreshadowTag.trim()}`,
        color: "MAGENTA",
        marked_range: timeRangeFrames(0, Math.min(12, clipFrames)),
        comment: `복선 태그: ${cut.foreshadowTag.trim()}`,
      });
    }

    const mediaSlug = `media/cut-${String(idx + 1).padStart(2, "0")}.png`;
    videoChildren.push({
      OTIO_SCHEMA: "Clip.2",
      name: clip.labelKo,
      source_range: timeRangeFrames(0, clipFrames),
      markers: clipMarkers,
      effects:
        clip.cameraMotion !== "static"
          ? [
              {
                OTIO_SCHEMA: "Effect.1",
                name: `CameraMotion_${clip.cameraMotion}`,
                effect_name: "ToonStudio25DParallaxTransform",
                metadata: { cameraMotion: clip.cameraMotion, parallax25D: true },
              },
            ]
          : [],
      media_references: {
        DEFAULT_MEDIA: {
          OTIO_SCHEMA: "ExternalReference.1",
          name: clip.labelKo,
          target_url: mediaSlug,
          available_range: timeRangeFrames(0, clipFrames),
        },
      },
      metadata: {
        toonstudio: {
          sourceCutId: clip.sourceCutId,
          cameraMotion: clip.cameraMotion,
          tensionScore: cut?.tensionScore ?? 50,
          locationName: cut?.locationName ?? "",
        },
      },
    });

    audioChildren.push({
      OTIO_SCHEMA: "Clip.2",
      name: `${clip.labelKo}_Foley_${clip.sfxPresetId}`,
      source_range: timeRangeFrames(0, clipFrames),
      markers: [],
      effects: [],
      media_references: {
        DEFAULT_MEDIA: {
          OTIO_SCHEMA: "ExternalReference.1",
          name: `foley-${clip.sfxPresetId}`,
          target_url: `audio/foley-${clip.sfxPresetId}.wav`,
          available_range: timeRangeFrames(0, clipFrames),
        },
      },
      metadata: {
        toonstudio: {
          sfxPresetId: clip.sfxPresetId,
          stereoPan: Number((clip.stereoPan ?? 0).toFixed(3)),
          targetLoudnessLufs: -16.0,
          autoDialogueDuckingDb: clip.cutSubtitleKo.trim() ? -7.5 : 0,
        },
      },
    });

    totalTrackFrames += clipFrames;
  });

  for (const gsub of timeline.globalSubtitles) {
    if (!gsub.textKo.trim() || gsub.endSec <= gsub.startSec) continue;
    const startF = Math.max(0, Math.round(gsub.startSec * OTIO_FRAME_RATE));
    const durF = Math.max(1, Math.round((gsub.endSec - gsub.startSec) * OTIO_FRAME_RATE));
    globalMarkers.push({
      OTIO_SCHEMA: "Marker.2",
      name: "GlobalOverlaySubtitle",
      color: "CYAN",
      marked_range: timeRangeFrames(startF, durF),
      comment: gsub.textKo.trim(),
    });
  }

  const otioPayload = {
    OTIO_SCHEMA: "Timeline.1",
    name: safeName,
    global_start_time: rationalFrames(86_400), // 01:00:00:00 정준 방송 시작 타임코드
    tracks: {
      OTIO_SCHEMA: "Stack.1",
      name: "tracks",
      source_range: timeRangeFrames(0, totalTrackFrames),
      markers: globalMarkers,
      children: [
        {
          OTIO_SCHEMA: "Track.1",
          name: "V1_Story_Animatic",
          kind: "Video",
          source_range: timeRangeFrames(0, totalTrackFrames),
          children: videoChildren,
          metadata: { aspectRatio: timeline.aspectRatio },
        },
        {
          OTIO_SCHEMA: "Track.1",
          name: "A1_Stereo_Foley_16LUFS",
          kind: "Audio",
          source_range: timeRangeFrames(0, totalTrackFrames),
          children: audioChildren,
          metadata: { loudnessStandard: "ITU-R BS.1770-4", targetLufs: -16.0 },
        },
      ],
    },
    metadata: {
      generator: "ToonStudio Story Atelier",
      aspectRatio: timeline.aspectRatio,
      totalFrames: totalTrackFrames,
      frameRate: OTIO_FRAME_RATE,
    },
  };

  return JSON.stringify(otioPayload, null, 2) + "\n";
}
