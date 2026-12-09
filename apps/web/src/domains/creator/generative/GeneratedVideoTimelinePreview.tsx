import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { GENERATED_VIDEO_LIMITS, type EditableGeneratedClip } from "./generated-video-edit";
import { type GeneratedVideoCaption } from "./generated-video-captions";
import {
  createGeneratedVideoComposition, createGeneratedVideoCompositionRenderer,
  type GeneratedVideoComposition, type GeneratedVideoCompositionRenderer,
} from "./generated-video-composition";

import { COMPATIBLE_GENERATED_VIDEO_OUTPUT, generatedVideoOutputFrame, type GeneratedVideoOutputSettings } from "./generated-video-output";

const EMPTY_CAPTIONS: readonly GeneratedVideoCaption[] = [];
const EMPTY_PROVENANCE: readonly StudioMediaProvenance[] = [];
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
interface PreviewSession {
  readonly input: { readonly clips: readonly EditableGeneratedClip[]; readonly captions: readonly GeneratedVideoCaption[]; readonly audio: Blob | null; readonly audioProvenance: readonly StudioMediaProvenance[]; readonly attempt: number; readonly outputSettings: GeneratedVideoOutputSettings };
  readonly controller: AbortController;
  readonly renderer: GeneratedVideoCompositionRenderer;
  readonly composition: GeneratedVideoComposition;
  audio: HTMLAudioElement | null;
  frame: AbortController | null;
  raf: number | null;
  playing: boolean;
  originSec: number;
  originMs: number;
}
export interface GeneratedVideoTimelinePreviewProps {
  readonly clips: readonly EditableGeneratedClip[];
  readonly captions?: readonly GeneratedVideoCaption[];
  /** 현재 편집의 전체 길이로 혼합한 오디오. 입력이 바뀌면 호출자가 이전 Blob을 제거한다. */
  readonly audio?: Blob | null;
  readonly audioProvenance?: readonly StudioMediaProvenance[];
  readonly busy?: boolean;
  readonly outputSettings?: GeneratedVideoOutputSettings;
  readonly onTimeChange?: (timeSec: number) => void;
  readonly seekRequest?: { readonly revision: number; readonly timeSec: number };
}

async function loadPreviewAudio(audio: HTMLAudioElement, url: string, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return; settled = true; clearTimeout(timer);
      audio.removeEventListener("loadedmetadata", ready); audio.removeEventListener("error", failed); signal.removeEventListener("abort", aborted);
      if (error) reject(error); else resolve();
    };
    const ready = () => finish(); const failed = () => finish(new Error("혼합 오디오를 재생할 수 없어요."));
    const aborted = () => finish(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(() => finish(new Error("혼합 오디오 읽기 시간이 초과됐어요.")), 15000);
    audio.addEventListener("loadedmetadata", ready, { once: true }); audio.addEventListener("error", failed, { once: true }); signal.addEventListener("abort", aborted, { once: true });
    try { audio.src = url; audio.load(); } catch (cause) { finish(cause instanceof Error ? cause : new Error("혼합 오디오를 열지 못했어요.")); }
  });
}

/** 실제 영상의 seek 결과만 그린다. 미리보기와 파일 출력이 같은 compositor를 사용한다. */
export function GeneratedVideoTimelinePreview({ clips, captions = EMPTY_CAPTIONS, audio = null, audioProvenance = EMPTY_PROVENANCE, busy = false, onTimeChange, seekRequest, outputSettings = COMPATIBLE_GENERATED_VIDEO_OUTPUT }: GeneratedVideoTimelinePreviewProps) {
  const bt = useBilingual("studio.generative.timelinePreview"); const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null); const session = useRef<PreviewSession | null>(null);
  const position = useRef(0); const callback = useRef(onTimeChange); const lastSeek = useRef<number | undefined>(undefined);
  const [timeSec, setTimeSec] = useState(0); const [durationSec, setDurationSec] = useState(0);
  const [playing, setPlaying] = useState(false); const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState(""); const [caption, setCaption] = useState(""); const [attempt, setAttempt] = useState(0);
  const frame = generatedVideoOutputFrame(outputSettings);
  const input = useMemo(() => ({ clips, captions, audio, audioProvenance, attempt, outputSettings }), [clips, captions, audio, audioProvenance, attempt, outputSettings]);
  const currentInputs = session.current?.input === input;
  useLayoutEffect(() => { callback.current = onTimeChange; }, [onTimeChange]);

  const publishTime = useCallback((value: number) => { position.current = value; setTimeSec(value); callback.current?.(value); }, []);
  const pause = useCallback(() => {
    const current = session.current;
    if (current) {
      current.playing = false; current.audio?.pause(); current.frame?.abort(); current.frame = null;
      if (current.raf !== null) cancelAnimationFrame(current.raf); current.raf = null;
    }
    setPlaying(false);
  }, []);
  const seek = useCallback(async (value: number) => {
    const current = session.current;
    if (!current || current.input !== input || current.controller.signal.aborted || !Number.isFinite(value)) return;
    pause(); const at = Math.max(0, Math.min(current.composition.outputDurationSec, value));
    const request = new AbortController(); current.frame = request;
    setStatus("loading"); setError("");
    try {
      if (current.audio) current.audio.currentTime = at;
      const rendered = await current.renderer.render(at, request.signal);
      if (session.current !== current || request.signal.aborted) return;
      publishTime(at); setCaption([rendered.timedCaption, rendered.clipCaption].filter(Boolean).join(" · ")); setStatus("ready");
    } catch (cause) {
      if (session.current === current && !request.signal.aborted && !current.controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : bt("선택한 프레임을 읽지 못했어요.", "The selected frame could not be read.")); setStatus("error");
      }
    } finally { if (current.frame === request) current.frame = null; }
  }, [bt, input, pause, publishTime]);

  useEffect(() => {
    const target = canvas.current; const controller = new AbortController();
    let renderer: GeneratedVideoCompositionRenderer | null = null; let audioElement: HTMLAudioElement | null = null; let url: string | null = null;
    let onAudioError: (() => void) | null = null;
    setPlaying(false); setInitialized(false); setError(""); setCaption("");
    if (target) target.getContext("2d")?.clearRect(0, 0, target.width, target.height);
    if (!target || !clips.length) { setStatus("idle"); setDurationSec(0); publishTime(0); return; }
    try {
      const composition = createGeneratedVideoComposition(clips, outputSettings);
      renderer = createGeneratedVideoCompositionRenderer(target, composition, { captions, audioProvenance, signal: controller.signal });
      const current: PreviewSession = { input, controller, renderer, composition, audio: null, frame: null, raf: null, playing: false, originSec: 0, originMs: 0 };
      session.current = current; setDurationSec(composition.outputDurationSec); setStatus("loading");
      const at = Math.max(0, Math.min(position.current, composition.outputDurationSec));
      void (async () => {
        try {
          if (audio) {
            if (!audio.size || audio.size > GENERATED_VIDEO_LIMITS.maxOutputBytes) throw new RangeError(bt("혼합 오디오 파일 크기를 확인해 주세요.", "Check the mixed audio file size."));
            audioElement = document.createElement("audio"); audioElement.preload = "auto"; url = URL.createObjectURL(audio);
            await loadPreviewAudio(audioElement, url, controller.signal);
            if (controller.signal.aborted || session.current !== current) return;
            if (!Number.isFinite(audioElement.duration) || Math.abs(audioElement.duration - composition.outputDurationSec) > 1 / GENERATED_VIDEO_LIMITS.framesPerSecond + 0.001) {
              throw new RangeError(bt("혼합 오디오 길이가 현재 타임라인과 달라요. 현재 편집으로 다시 혼합해 주세요.", "The mixed audio length differs from this timeline. Mix the current edit again."));
            }
            current.audio = audioElement;
            onAudioError = () => {
              if (!controller.signal.aborted && session.current === current) {
                pause(); setError(bt("혼합 오디오 재생 중 오류가 발생했어요. 오디오를 다시 혼합하거나 원본 파일을 확인해 주세요.", "Mixed audio playback failed. Remix the audio or check its source file.")); setStatus("error");
              }
            };
            audioElement.addEventListener("error", onAudioError);
          }
          if (!controller.signal.aborted && session.current === current) {
            await seek(at);
            if (!controller.signal.aborted && session.current === current) setInitialized(true);
          }
        } catch (cause) {
          if (!controller.signal.aborted && session.current === current) { setError(cause instanceof Error ? cause.message : bt("미리보기를 준비하지 못했어요.", "The preview could not be prepared.")); setStatus("error"); }
        }
      })();
    } catch (cause) { setStatus("error"); setDurationSec(0); publishTime(0); setError(cause instanceof Error ? cause.message : bt("영상 타임라인을 확인해 주세요.", "Check the video timeline.")); }
    return () => {
      controller.abort();
      const current = session.current;
      if (current?.controller === controller) {
        current.playing = false; current.frame?.abort(); if (current.raf !== null) cancelAnimationFrame(current.raf); session.current = null;
      }
      renderer?.dispose();
      if (audioElement) { if (onAudioError) audioElement.removeEventListener("error", onAudioError); audioElement.pause(); audioElement.removeAttribute("src"); audioElement.load(); }
      if (url) URL.revokeObjectURL(url);
    };
  }, [clips, captions, audio, audioProvenance, attempt, input, outputSettings, bt, pause, publishTime, seek]);

  useEffect(() => { if (busy) pause(); }, [busy, pause]);
  useEffect(() => {
    const onHidden = () => { if (document.hidden) pause(); };
    document.addEventListener("visibilitychange", onHidden); return () => document.removeEventListener("visibilitychange", onHidden);
  }, [pause]);
  useEffect(() => {
    if (status !== "ready" || !seekRequest || lastSeek.current === seekRequest.revision) return;
    lastSeek.current = seekRequest.revision; void seek(seekRequest.timeSec);
  }, [seekRequest, status, seek]);

  const play = () => {
    const current = session.current;
    if (!current || current.input !== input || !initialized || busy || status !== "ready" || current.controller.signal.aborted) return;
    const at = position.current >= current.composition.outputDurationSec ? 0 : position.current;
    current.originSec = at; current.originMs = performance.now(); current.playing = true; setPlaying(true); setError("");
    const tick = async () => {
      if (session.current !== current || !current.playing || current.controller.signal.aborted) return;
      const clock = current.audio ? current.audio.currentTime : current.originSec + (performance.now() - current.originMs) / 1000;
      const next = Math.max(0, Math.min(current.composition.outputDurationSec, clock));
      const request = new AbortController(); current.frame = request;
      try {
        const rendered = await current.renderer.render(next, request.signal);
        if (session.current !== current || !current.playing || request.signal.aborted) return;
        publishTime(next); setCaption([rendered.timedCaption, rendered.clipCaption].filter(Boolean).join(" · "));
        if (next >= current.composition.outputDurationSec || current.audio?.ended) { pause(); return; }
        current.raf = requestAnimationFrame(() => { void tick(); });
      } catch (cause) {
        if (session.current === current && !request.signal.aborted && !current.controller.signal.aborted) {
          pause(); setError(cause instanceof Error ? cause.message : bt("실제 프레임을 재생하지 못했어요.", "The source frames could not be played.")); setStatus("error");
        }
      } finally { if (current.frame === request) current.frame = null; }
    };
    if (current.audio) {
      current.audio.currentTime = at;
      // 사용자 재생 클릭 안에서 시작한다. 자동 재생이나 합성 음성 요청은 하지 않는다.
      void current.audio.play().then(() => {
        if (session.current !== current || !current.playing) { current.audio?.pause(); return; }
        current.raf = requestAnimationFrame(() => { void tick(); });
      }).catch((cause: unknown) => {
        if (session.current === current && current.playing) { pause(); setError(cause instanceof Error ? cause.message : bt("오디오 재생을 시작하지 못했어요.", "Audio playback could not start.")); setStatus("error"); }
      });
    } else current.raf = requestAnimationFrame(() => { void tick(); });
  };

  return <section data-testid="generated-video-timeline-preview" aria-labelledby={`${id}-title`} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all] sm:p-4">
    <h3 id={`${id}-title`} className="text-lg font-bold">{bt("실시간 합성 미리보기", "Live composition preview")}</h3>
    <p className="text-sm leading-6 text-fg-2">{bt("원본의 실제 프레임에 현재 구간·속도·역재생·페이드·교차 전환·자막을 적용합니다. 재생·일시정지·탐색은 파일을 내보내지 않고 사용할 수 있어요.", "Preview actual source frames with the current trim, speed, reverse, fades, crossfades and captions. Play, pause and scrub without exporting a file.")}</p>
    <div className="mx-auto w-full min-w-0" style={{ maxWidth: 640 * frame.width / frame.height }}><canvas ref={canvas} width={frame.width} height={frame.height} role="img" aria-label={bt("현재 편집의 실제 합성 영상", "Actual composed frames of the current edit")} className="block h-auto w-full max-w-full rounded-xl border border-line bg-card" /></div>
    <p className="min-h-6 break-words text-sm text-fg [overflow-wrap:anywhere]">{caption}</p>
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} disabled={busy || !currentInputs || !initialized || status !== "ready"} onClick={() => {
        const current = session.current;
        if (playing && current) void seek(current.audio?.currentTime ?? current.originSec + (performance.now() - current.originMs) / 1000);
        else play();
      }}>{playing ? bt("일시정지", "Pause") : bt("재생", "Play")}</button>
      <button type="button" className={BUTTON} disabled={busy || !currentInputs || !initialized || status === "error"} onClick={() => void seek(0)}>{bt("처음으로", "Go to start")}</button>
      <output className="min-w-0 text-sm tabular-nums" aria-label={bt("재생 시간", "Playback time")}>{timeSec.toFixed(3)} / {durationSec.toFixed(3)}s</output>
    </div>
    <label className="block min-w-0 text-sm"><span>{bt("재생 위치", "Playback position")}</span><input data-testid="generated-video-preview-scrubber" className="block min-h-11 w-full min-w-11 accent-accent" type="range" min={0} max={durationSec || 1} step={1 / GENERATED_VIDEO_LIMITS.framesPerSecond} value={Math.min(timeSec, durationSec)} disabled={busy || !currentInputs || !initialized || status === "error"} aria-valuetext={`${timeSec.toFixed(3)} / ${durationSec.toFixed(3)}s`} onChange={(event) => void seek(Number(event.target.value))} /></label>
    <p className="text-sm leading-6 text-fg-2">{audio ? bt("현재 편집의 혼합 오디오와 함께 재생해요.", "Playback follows the mixed audio for this edit.") : bt("무음 미리보기예요. 현재 편집의 오디오를 혼합하면 같은 시간으로 함께 재생할 수 있어요.", "This preview is silent. Mix audio for the current edit to play it in sync.")}</p>
    <p role="status" aria-live="polite" className="min-h-6 text-sm text-fg-2">{status === "loading" ? bt("실제 프레임을 읽고 있어요.", "Reading actual source frames.") : status === "idle" ? bt("영상 원본을 가져와 주세요.", "Import a source video.") : ""}</p>
    {error && <div role="alert" className="space-y-2 rounded-xl border border-line bg-card p-3 text-sm"><p>{error}</p><button type="button" className={BUTTON} disabled={busy} onClick={() => setAttempt((value) => value + 1)}>{bt("미리보기 다시 준비", "Reload preview")}</button></div>}
  </section>;
}
