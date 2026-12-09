import { useEffect, useMemo, useRef, useState } from "react";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { EditableGeneratedClip } from "./generated-video-edit";
import { createGeneratedVideoComposition } from "./generated-video-composition";
import { generatedVideoAudioWave, mixGeneratedVideoAudio, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import type { GeneratedVideoSourceAudio } from "./generated-video-source-audio";

const NO_VOLUMES: Readonly<Record<string, number>> = Object.freeze({});
export interface GeneratedVideoPreviewAudioInput {
  readonly clips: readonly EditableGeneratedClip[];
  readonly tracks: readonly GeneratedVideoAudioTrack[];
  readonly includeAudio: boolean;
  readonly includeSourceAudio: boolean;
  readonly volumes?: Readonly<Record<string, number>>;
}

/** 실제 디코딩·혼합은 편집 입력 세대별로 취소한다. 이전 입력의 WAV를 새 타임라인에 재생하지 않는다. */
export function useGeneratedVideoPreviewAudio(input: GeneratedVideoPreviewAudioInput) {
  const { clips, tracks, includeAudio, includeSourceAudio, volumes = NO_VOLUMES } = input;
  const sources = useRef(new Map<Blob, GeneratedVideoSourceAudio>());
  const [revision, setRevision] = useState(0);
  const key = useMemo(() => ({ clips, tracks, includeAudio, includeSourceAudio, volumes, revision }), [clips, tracks, includeAudio, includeSourceAudio, volumes, revision]);
  const [result, setResult] = useState<{ key: typeof key; audio: Blob | null; error: string; clipped: number } | null>(null);
  const active = clips.length > 0 && (includeAudio || includeSourceAudio);
  useEffect(() => {
    const currentBlobs = new Set(clips.map((clip) => clip.blob));
    for (const blob of sources.current.keys()) if (!currentBlobs.has(blob)) sources.current.delete(blob);
    if (!active) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const composition = createGeneratedVideoComposition(clips);
          const audioTracks = includeAudio ? tracks : [];
          if (includeAudio && !tracks.length) throw new Error(translateBilingualPair("studio.generative.previewAudio", "오디오 포함을 켰어요. 대사·효과음을 추가하거나 첨부 오디오 포함을 꺼 주세요.", "Audio is enabled. Add dialogue or sound effects, or turn attached audio off."));
          let mix;
          if (includeSourceAudio) {
            const { readGeneratedVideoSourceAudio, mixGeneratedVideoSourceAudio, generatedVideoSourceAudioPcmBytes } = await import("./generated-video-source-audio");
            for (const clip of clips) {
              if ((volumes[clip.id] ?? 1) <= 0 || sources.current.has(clip.blob)) continue;
              const source = await readGeneratedVideoSourceAudio(clip.blob, controller.signal);
              if (controller.signal.aborted) return;
              generatedVideoSourceAudioPcmBytes(new Map(sources.current).set(clip.blob, source), tracks);
              sources.current.set(clip.blob, source);
            }
            mix = await mixGeneratedVideoSourceAudio(composition, sources.current, { audioTracks, volumes, signal: controller.signal });
          } else mix = await mixGeneratedVideoAudio(audioTracks, composition.outputDurationSec, controller.signal);
          if (!controller.signal.aborted) setResult({ key, audio: generatedVideoAudioWave(mix), error: "", clipped: mix.clippedSampleCount });
        } catch (cause) {
          if (!controller.signal.aborted) setResult({ key, audio: null, error: cause instanceof Error ? cause.message : translateBilingualPair("studio.generative.previewAudio", "미리보기 오디오를 준비하지 못했어요.", "Could not prepare preview audio."), clipped: 0 });
        }
      })();
    }, 120);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [active, key, clips, tracks, includeAudio, includeSourceAudio, volumes]);
  useEffect(() => () => { sources.current.clear(); }, []);
  const current = result?.key === key ? result : null;
  return { audio: active ? current?.audio ?? null : null, error: active ? current?.error ?? "" : "", preparing: active && !current,
    clippedSampleCount: current?.clipped ?? 0, decodedSourceCount: sources.current.size,
    sources: sources.current as ReadonlyMap<Blob, GeneratedVideoSourceAudio>, retry: () => setRevision((value) => value + 1) };
}
