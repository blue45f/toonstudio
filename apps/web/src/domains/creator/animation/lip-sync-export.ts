import { createDefaultMotionExportDeps, pickMotionVideoMime, recommendVideoBitsPerSecond, type MotionExportDeps, type MotionStreamLike, type MotionTrackLike } from "../export/studio-motion-export";
import { finalizeStudioAnimaticRecordedWebm } from "../animatic/studio-animatic-recorded-webm";
import { assertLipSyncActive } from "./lip-sync-audio";
import { drawLipSyncFrame, loadLipSyncSprites, type LipSyncSprites } from "./lip-sync-renderer";
import { lipSyncOutputSize, lipSyncText as t, validateLipSyncAudio, validateLipSyncPlacement,
  type LipSyncAudio, type LipSyncMouthImages, type LipSyncMouthPlacement, type LipSyncPlan, type LipSyncRaster } from "./lip-sync-model";

const AUDIO_START_DELAY_SEC = 0.025;
// MediaStream/Opus의 지연된 마지막 샘플까지 녹음한 뒤 정지한다. 음성 뒤에는 마지막 그림을 유지한다.
const ENCODER_TAIL_SEC = 0.12;

export interface LipSyncAudioPlayback {
  readonly tracks: readonly MotionTrackLike[];
  start(): void; elapsedSeconds(): number; dispose(): Promise<void>;
}
export interface LipSyncExportDeps extends Pick<MotionExportDeps, "createCanvas" | "createRecorder" | "isMimeSupported" | "requestFrame" | "cancelFrame" | "now"> {
  prepareAudio(audio: LipSyncAudio, signal?: AbortSignal): Promise<LipSyncAudioPlayback>;
  loadSprites(base: LipSyncRaster, mouths: LipSyncMouthImages, signal?: AbortSignal): Promise<LipSyncSprites>;
  drawFrame: typeof drawLipSyncFrame;
  finalize(blob: Blob, durationMs: number): Promise<Blob>;
}

export async function prepareLipSyncPlayback(audio: LipSyncAudio, signal?: AbortSignal): Promise<LipSyncAudioPlayback> {
  assertLipSyncActive(signal); validateLipSyncAudio(audio);
  const context = new AudioContext(); let source: AudioBufferSourceNode | null = null; let started = false; let origin = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => { clearTimeout(timeout); signal?.removeEventListener("abort", abort); };
      const abort = () => { cleanup(); reject(new DOMException("Aborted", "AbortError")); };
      const timeout = setTimeout(() => { cleanup(); reject(new Error(t("오디오 재생을 준비하지 못했어요. 화면의 내보내기 버튼을 다시 눌러 주세요.", "Audio playback could not start. Press Export again."))); }, 10_000);
      signal?.addEventListener("abort", abort, { once: true }); context.resume().then(() => { cleanup(); resolve(); }, (error) => { cleanup(); reject(error); });
    });
    assertLipSyncActive(signal);
    // 소스 노드가 종료되면 일부 브라우저가 지연된 오디오 패킷을 더 보내지 않으므로 실제 무음 샘플로 끝을 채운다.
    const paddedLength = (audio.channels[0]?.length ?? 0) + Math.ceil(ENCODER_TAIL_SEC * audio.sampleRate);
    const buffer = context.createBuffer(audio.channels.length, paddedLength, audio.sampleRate);
    audio.channels.forEach((samples, index) => buffer.copyToChannel(Float32Array.from(samples), index));
    const destination = context.createMediaStreamDestination(); destination.channelCount = audio.channels.length;
    source = context.createBufferSource(); source.buffer = buffer; source.connect(destination);
    return {
      tracks: destination.stream.getAudioTracks(),
      start() { if (started || !source) throw new Error(t("오디오를 중복 시작할 수 없어요.", "Audio cannot be started twice.")); assertLipSyncActive(signal); origin = context.currentTime + AUDIO_START_DELAY_SEC; source.start(origin); started = true; },
      elapsedSeconds: () => Math.max(0, context.currentTime - origin),
      async dispose() { if (source) { if (started) source.stop(); source.disconnect(); source = null; } for (const track of destination.stream.getTracks()) track.stop(); if (context.state !== "closed") await context.close(); },
    };
  } catch (error) { source?.disconnect(); if (context.state !== "closed") await context.close(); throw error; }
}

export interface LipSyncVideoRequest {
  readonly base: LipSyncRaster; readonly mouths: LipSyncMouthImages; readonly audio: LipSyncAudio;
  readonly plan: LipSyncPlan; readonly placement: LipSyncMouthPlacement;
  readonly signal?: AbortSignal; readonly onProgress?: (ratio: number) => void;
  readonly deps?: Partial<LipSyncExportDeps>;
}

/** 브라우저 실시간 녹화. 실제 오디오 시계를 기준으로 같은 캔버스 프레임과 음성 트랙을 mux한다. */
export async function exportLipSyncVideo(request: LipSyncVideoRequest): Promise<Blob> {
  const { signal, plan, audio } = request;
  assertLipSyncActive(signal); validateLipSyncAudio(audio); validateLipSyncPlacement(request.placement);
  if ((plan.fps !== 24 && plan.fps !== 30) || plan.track.fps !== plan.fps || Math.abs(plan.durationSec - audio.durationSec) > 1 / audio.sampleRate || plan.track.frameCount !== Math.ceil(audio.durationSec * plan.fps - 1e-6)) throw new Error(t("입모양 분석과 오디오 길이가 달라요. 오디오를 다시 분석해 주세요.", "The mouth analysis and audio duration differ. Analyze the audio again."));
  const defaults = createDefaultMotionExportDeps();
  const deps: LipSyncExportDeps = { ...defaults, prepareAudio: prepareLipSyncPlayback, loadSprites: loadLipSyncSprites, drawFrame: drawLipSyncFrame, finalize: finalizeStudioAnimaticRecordedWebm, ...request.deps };
  const mimeType = pickMotionVideoMime(deps.isMimeSupported);
  if (!mimeType) throw new Error(t("이 브라우저는 오디오를 포함한 WebM 녹화를 지원하지 않아요.", "This browser does not support WebM recording with audio."));
  const sprites = await deps.loadSprites(request.base, request.mouths, signal); assertLipSyncActive(signal);
  const size = lipSyncOutputSize(request.base); const canvas = deps.createCanvas(size.width, size.height); const context = canvas.getContext("2d");
  if (!context) { canvas.width = 1; canvas.height = 1; throw new Error(t("립싱크 출력 캔버스를 만들지 못했어요.", "Could not create the lip sync canvas.")); }
  let stream: MotionStreamLike | null = null; let playback: LipSyncAudioPlayback | null = null;
  let recorder: ReturnType<LipSyncExportDeps["createRecorder"]> | null = null; let recording = false; let expectedStop = false;
  let animation: number | null = null; let timer: ReturnType<typeof setTimeout> | null = null;
  let interruption: Error | null = null; let interrupt: ((error: Error) => void) | null = null;
  const preparation = new AbortController();
  const stop = (error: Error) => { interruption ??= error; preparation.abort(); interrupt?.(interruption); };
  const aborted = () => stop(new DOMException("Aborted", "AbortError"));
  const hidden = () => { if (typeof document !== "undefined" && document.visibilityState === "hidden") stop(new Error(t("화면이 숨겨져 녹화를 중지했어요. 이 화면을 열어 둔 채 다시 내보내세요.", "Recording stopped because this screen was hidden. Keep it visible while exporting."))); };
  const ensureActive = () => { assertLipSyncActive(signal); if (interruption) throw interruption; };
  signal?.addEventListener("abort", aborted, { once: true }); if (typeof document !== "undefined") document.addEventListener("visibilitychange", hidden);
  try {
    hidden(); ensureActive();
    deps.drawFrame(context, size, sprites, plan, request.placement, 0); stream = canvas.captureStream(plan.fps);
    playback = await deps.prepareAudio(audio, preparation.signal); ensureActive();
    if (!playback.tracks.length) throw new Error(t("오디오 트랙을 만들지 못해 무음 파일로 내보내지 않았어요.", "No audio track was created. A silent file was not exported."));
    for (const track of playback.tracks) stream.addTrack(track);
    recorder = deps.createRecorder(stream, { mimeType, videoBitsPerSecond: recommendVideoBitsPerSecond(size.width, size.height, plan.fps) });
    const chunks: Blob[] = []; let byteCount = 0; let stoppedResolve: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => { stoppedResolve = resolve; });
    recorder.ondataavailable = (event) => {
      byteCount += event.data.size;
      if (byteCount > 128 * 1024 * 1024) { stop(new Error(t("출력이 128MiB를 넘었어요. 오디오를 짧게 나누어 내보내세요.", "Output exceeds 128 MiB. Export shorter audio segments."))); return; }
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onerror = () => { stop(new Error(t("립싱크 영상 인코딩에 실패했어요.", "Lip sync video encoding failed."))); stoppedResolve(); };
    recorder.onstop = () => { recording = false; stoppedResolve(); if (!expectedStop) stop(new Error(t("영상 녹화가 예기치 않게 중지됐어요.", "Video recording stopped unexpectedly."))); };
    recorder.start(200); recording = true; playback.start();
    timer = setTimeout(() => stop(new Error(t("오디오 시계가 진행하지 않아 녹화를 중지했어요.", "Recording stopped because the audio clock did not advance."))), Math.ceil((audio.durationSec * 2 + 15) * 1000));
    await new Promise<void>((resolve, reject) => {
      interrupt = reject;
      const tick = () => {
        animation = null;
        try {
          ensureActive(); const elapsed = playback?.elapsedSeconds() ?? 0;
          if (!Number.isFinite(elapsed) || elapsed < 0) throw new Error(t("오디오 재생 시간이 올바르지 않아요.", "The audio playback time is invalid."));
          deps.drawFrame(context, size, sprites, plan, request.placement, Math.min(elapsed, audio.durationSec));
          request.onProgress?.(Math.min(0.98, elapsed / audio.durationSec * 0.98));
          if (elapsed >= audio.durationSec + ENCODER_TAIL_SEC) { resolve(); return; }
          animation = deps.requestFrame(tick);
        } catch (error) { reject(error); }
      };
      tick();
    });
    if (timer) { clearTimeout(timer); timer = null; } ensureActive();
    expectedStop = true; recorder.stop(); recording = false;
    await new Promise<void>((resolve, reject) => {
      interrupt = reject; timer = setTimeout(() => reject(new Error(t("인코더가 녹화 종료에 응답하지 않았어요.", "The encoder did not finish recording."))), 5000);
      void stopped.then(() => { if (timer) { clearTimeout(timer); timer = null; } resolve(); });
      if (interruption) reject(interruption);
    });
    ensureActive(); if (!chunks.length) throw new Error(t("영상 데이터가 생성되지 않았어요.", "No video data was generated."));
    const durationMs = Math.round((audio.durationSec + AUDIO_START_DELAY_SEC + ENCODER_TAIL_SEC) * 1000);
    const blob = await deps.finalize(new Blob(chunks, { type: recorder.mimeType || mimeType }), durationMs);
    ensureActive(); request.onProgress?.(1); return blob;
  } catch (error) { throw interruption ?? error; }
  finally {
    preparation.abort();
    interrupt = null; if (timer) clearTimeout(timer); if (animation !== null) deps.cancelFrame(animation);
    signal?.removeEventListener("abort", aborted); if (typeof document !== "undefined") document.removeEventListener("visibilitychange", hidden);
    expectedStop = true; if (recording && recorder) recorder.stop();
    for (const track of stream?.getTracks() ?? []) track.stop();
    await playback?.dispose(); canvas.width = 1; canvas.height = 1;
  }
}
