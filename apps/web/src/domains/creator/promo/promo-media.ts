import { finalizeStudioAnimaticRecordedWebm } from "../animatic/studio-animatic-recorded-webm";

import { drawPromoFrame, loadPromoImages, releasePromoTextCache } from "./promo-canvas";
import { PROMO_FPS, promoDataUrl, promoFrameCount, promoSize } from "./promo-model";

import { exportPromoFrames } from "./promo-frame-export";
import { schedulePromoRecordingGains } from "./promo-recording-audio";

import type { PromoPanel, PromoProject } from "./promo-model";

export function readPromoFile(file: File, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => { reader.abort(); reject(new DOMException("취소했어요.", "AbortError")); };
    const clean = () => signal?.removeEventListener("abort", abort);
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener("abort", abort, { once: true });
    reader.onload = () => { clean(); resolve(String(reader.result)); };
    reader.onerror = () => { clean(); reject(new Error("파일을 읽지 못했어요.")); };
    reader.onabort = clean;
    reader.readAsDataURL(file);
  });
}
export async function importPromoPanel(file: File, index: number, signal?: AbortSignal): Promise<PromoPanel> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10_000_000 || file.size === 0) throw new Error("컷은 10MB 이하 PNG·JPEG·WebP 파일이어야 해요.");
  const src = await readPromoFile(file, signal);
  const panel: PromoPanel = { id: crypto.randomUUID(), src, description: "", caption: "", motion: "push-in", fit: "contain", weight: 1 };
  const images = await loadPromoImages({ panels: [panel] }, signal);
  const image = images.get(panel.id);
  if (!image) throw new Error("이미지를 읽지 못했어요.");
  const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 브라우저에서 이미지 처리를 지원하지 않아요.");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  panel.src = promoDataUrl(canvas.toDataURL("image/webp", 0.92), "image");
  panel.caption = `컷 ${index + 1}`;
  canvas.width = 0;
  canvas.height = 0;
  return panel;
}
export function promoRecorderMime(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement === "undefined" || !HTMLCanvasElement.prototype.captureStream) return null;
  // Prefer the lower-latency real-time encoder; VP9 remains a supported fallback.
  return ["video/webm;codecs=vp8,opus", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((mime) => MediaRecorder.isTypeSupported(mime)) ?? null;
}
export interface PromoRecordingOptions { signal: AbortSignal; onProgress: (progress: number) => void; shortSide?: 720 | 1080 }
/** Real-time browser recording, not a fake MP4/renamed WebM or a server render job. */
export async function recordPromoVideo(project: PromoProject, { signal, onProgress, shortSide = 720 }: PromoRecordingOptions): Promise<Blob> {
  if (signal.aborted) throw new DOMException("취소했어요.", "AbortError");
  const mimeType = promoRecorderMime();
  if (!mimeType) throw new Error("이 브라우저는 영상 저장을 지원하지 않아요. Remotion 프로젝트로 내보내 주세요.");
  if (!project.panels.length || document.hidden) throw new Error("컷을 추가하고 이 탭을 화면에 표시한 상태에서 저장해 주세요.");
  // 정적 종료 카드가 실시간 캡처에서 생략되는 환경도 정확한 프레임 구간을 보존한다.
  if (mimeType.includes("webm") && typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined") {
    const exact = await exportPromoFrames(project, { signal, onProgress, shortSide });
    if (exact) return exact;
  }
  const size = promoSize(project.ratio, shortSide);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  // The recorder reads back each painted frame. A software-backed canvas avoids the
  // compositor readback backlog that can drop seconds of video under SwiftShader.
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error("영상 캔버스를 만들지 못했어요.");
  let stream: MediaStream | null = null;
  let audioContext: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  let audioGain: GainNode | null = null;
  let voiceSource: AudioBufferSourceNode | null = null;
  let voiceGain: GainNode | null = null;
  let recorder: MediaRecorder | null = null;
  try {
    if (project.audio || project.voiceover) {
      audioContext = new AudioContext();
      await audioContext.resume();
      if (audioContext.state !== "running") throw new Error("오디오 권한을 허용한 후 다시 저장해 주세요.");
    }
    const images = await loadPromoImages(project, signal);
    if (signal.aborted) throw new DOMException("취소했어요.", "AbortError");
    drawPromoFrame(ctx, project, images, 0, size.width, size.height);
    stream = canvas.captureStream(PROMO_FPS);
    const videoTrack = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
    if (!videoTrack) throw new Error("영상 캡처 트랙을 만들지 못했어요.");
    if (audioContext && (project.audio || project.voiceover)) {
      const destination = audioContext.createMediaStreamDestination();
      const decode = async (src: string) => {
        const response = await fetch(src, { signal });
        const audio = await audioContext!.decodeAudioData(await response.arrayBuffer());
        if (audio.duration > 180 || !Number.isFinite(audio.duration) || audio.duration <= 0) throw new Error("음원은 3분 이하의 오디오를 사용해 주세요.");
        return audio;
      };
      if (project.audio) {
        audioSource = audioContext.createBufferSource();
        audioSource.buffer = await decode(project.audio.src);
        audioSource.loop = true;
        audioGain = audioContext.createGain();
        audioGain.gain.value = 0;
        audioSource.connect(audioGain);
        audioGain.connect(destination);
      }
      if (project.voiceover) {
        voiceSource = audioContext.createBufferSource();
        voiceSource.buffer = await decode(project.voiceover.src);
        if (Math.abs(voiceSource.buffer.duration - project.voiceover.durationSec) > 0.1) throw new Error("내레이션 길이 정보가 일치하지 않아요. 음원을 다시 추가해 주세요.");
        voiceGain = audioContext.createGain();
        voiceGain.gain.value = 0;
        voiceSource.connect(voiceGain);
        voiceGain.connect(destination);
      }
      for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
    }
    if (signal.aborted) throw new DOMException("취소했어요.", "AbortError");
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: shortSide === 1080 ? 10_000_000 : 5_000_000 });
    const activeRecorder = recorder;
    const total = promoFrameCount(project);
    const recorded = await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      let raf = 0;
      let finishTimer: ReturnType<typeof setTimeout> | undefined;
      let bytes = 0;
      let settled = false;
      let finished = false;
      let failure: Error | null = null;
      let started = 0;
      let lastFrame = -1;
      let lastProgressAt = Number.NEGATIVE_INFINITY;
      const cleanup = () => {
        cancelAnimationFrame(raf);
        clearTimeout(watchdog);
        if (finishTimer !== undefined) clearTimeout(finishTimer);
        signal.removeEventListener("abort", abort);
        document.removeEventListener("visibilitychange", visibility);
        activeRecorder.ondataavailable = null;
        activeRecorder.onstop = null;
        activeRecorder.onerror = null;
      };
      const finish = (error?: Error) => {
        if (settled) return;
        // stop() flushes data asynchronously. Preserve failures arriving before onstop.
        if (error) failure ??= error;
        if (finished) return;
        finished = true;
        cancelAnimationFrame(raf);
        try {
          if (activeRecorder.state !== "inactive") activeRecorder.stop();
          else settle();
        } catch {
          failure ??= new Error("영상 녹화를 안전하게 종료하지 못했어요.");
          settle();
        }
      };
      const settle = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (failure) reject(failure);
        else if (!finished || !chunks.length) reject(new Error("영상 녹화가 예상보다 일찍 종료되었어요. 다시 시도해 주세요."));
        else {
          try { resolve(new Blob(chunks, { type: activeRecorder.mimeType || mimeType })); }
          catch { reject(new Error("영상 파일을 마무리하지 못했어요.")); }
        }
      };
      const abort = () => finish(new DOMException("취소했어요.", "AbortError"));
      const visibility = () => { if (document.hidden) finish(new Error("다른 탭으로 이동해 녹화를 취소했어요. 정확한 영상 저장을 위해 이 탭을 유지해 주세요.")); };
      const watchdog = setTimeout(() => {
        finish(new Error("영상 저장 제한 시간을 초과했어요."));
        settle();
      }, (project.seconds + 15) * 1000);
      const tick = () => {
        if (finished) return;
        try {
          const now = performance.now();
          const frame = Math.floor((now - started) * PROMO_FPS / 1000);
          if (frame !== lastFrame) {
            drawPromoFrame(ctx, project, images, Math.min(total - 1, frame), size.width, size.height);
            // Request every new frame: detached canvases may miss compositor paints.
            videoTrack.requestFrame?.();
            lastFrame = frame;
          }
          // Rendering every frame must not rerender the entire React editor at 30Hz.
          if (now - lastProgressAt >= 200 || frame >= total) {
            lastProgressAt = now;
            onProgress(Math.min(0.99, frame / total));
          }
          if (frame >= total) {
            // Canvas capture happens when the canvas is painted, after this callback.
            // Let the ending frame reach the track before stopping the recorder.
            // Stop audio at the timeline boundary. Only video needs this extra
            // paint/encoder flush; keeping audio alive would append a silent tail.
            stream?.getAudioTracks?.().forEach((track) => track.stop());
            // 두 번의 rAF만으로는 바쁜 인코더가 마지막 캡처를 받기 전에 stop될 수 있다.
            // 마지막 그림을 그대로 다시 그려 여러 페인트에 전달하고, 200ms 동안 인코더가
            // 트랙을 비울 기회를 준다. 오디오는 위에서 이미 멈췄고 WebM 끝 검증은 유지한다.
            const drainStartedAt = performance.now();
            let drainPaints = 0;
            const drain = () => {
              if (finished) return;
              if (drainPaints >= 2 && performance.now() - drainStartedAt >= 200) {
                finish();
                return;
              }
              try {
                drawPromoFrame(ctx, project, images, total - 1, size.width, size.height);
                videoTrack.requestFrame?.();
                drainPaints += 1;
                raf = requestAnimationFrame(drain);
              } catch { finish(new Error("영상의 마지막 프레임을 처리하지 못했어요.")); }
            };
            raf = requestAnimationFrame(drain);
            finishTimer = setTimeout(() => {
              if (!finished) finish(new Error("영상의 마지막 프레임을 안전하게 저장하지 못했어요. 다시 시도해 주세요."));
            }, 3_000);
            return;
          }
          raf = requestAnimationFrame(tick);
        } catch { finish(new Error("영상 프레임을 처리하지 못했어요.")); }
      };
      signal.addEventListener("abort", abort, { once: true });
      document.addEventListener("visibilitychange", visibility);
      activeRecorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        bytes += event.data.size;
        if (bytes > 150_000_000) { finish(new Error("영상이 저장 용량 제한을 초과했어요. 720p로 다시 저장해 주세요.")); return; }
        chunks.push(event.data);
      };
      activeRecorder.onstop = settle;
      activeRecorder.onerror = () => finish(new Error("브라우저 영상 인코딩에 실패했어요."));
      try {
        const audioStart = audioContext?.currentTime ?? 0;
        schedulePromoRecordingGains(project, audioGain?.gain ?? null, voiceGain?.gain ?? null, audioStart);
        started = performance.now();
        activeRecorder.start(250);
        if (audioSource) { audioSource.start(audioStart); audioSource.stop(audioStart + project.seconds); }
        if (voiceSource && project.voiceover && project.voiceover.startSec < project.seconds) {
          voiceSource.start(audioStart + project.voiceover.startSec);
          voiceSource.stop(audioStart + project.seconds);
        }
        if (signal.aborted || document.hidden) { abort(); return; }
        tick();
      } catch { finish(new Error("영상 녹화를 시작하지 못했어요.")); }
    });
    // MediaRecorder emits a streaming WebM: add duration, seek head and keyframe cues
    // without transcoding either track so downloaded files can be scrubbed reliably.
    const output = recorded.type.includes("webm")
      ? await finalizeStudioAnimaticRecordedWebm(recorded, project.seconds * 1000, {
        // Duration metadata alone cannot detect a recorder that emitted audio past its last video frame.
        minVideoTimestampMs: project.seconds * 1000 - 500,
      })
      : recorded;
    if (signal.aborted) throw new DOMException("취소했어요.", "AbortError");
    try { onProgress(1); }
    catch (cause) { throw new Error("영상 파일을 마무리하지 못했어요.", { cause }); }
    return output;
  } finally {
    try { if (recorder && recorder.state !== "inactive") recorder.stop(); }
    catch { /* Still release the underlying media tracks when the encoder cannot stop. */ }
    stream?.getTracks().forEach((track) => track.stop());
    if (audioSource) { try { audioSource.stop(); } catch { /* A cancelled setup may not have started it. */ } audioSource.disconnect(); }
    if (voiceSource) { try { voiceSource.stop(); } catch { /* Not started or already ended. */ } voiceSource.disconnect(); }
    voiceGain?.disconnect();
    audioGain?.disconnect();
    if (audioContext && audioContext.state !== "closed") await audioContext.close();
    releasePromoTextCache(ctx);
    canvas.width = 0;
    canvas.height = 0;
  }
}
export function downloadPromoBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
