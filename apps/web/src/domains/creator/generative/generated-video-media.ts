import { GENERATED_VIDEO_LIMITS, type GeneratedVideoSource } from "./generated-video-edit";

export function assertGeneratedVideoActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("영상 처리를 취소했어요.", "AbortError");
}

export async function generatedVideoDelay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  assertGeneratedVideoActive(signal);
  await new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new DOMException("영상 처리를 취소했어요.", "AbortError")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, Math.max(0, milliseconds));
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export async function generatedVideoMime(blob: Blob): Promise<GeneratedVideoSource["mimeType"]> {
  if (!blob.size || blob.size > GENERATED_VIDEO_LIMITS.maxSourceBytes) throw new RangeError("영상 원본은 0바이트 초과, 64 MiB 이하여야 해요.");
  const header = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
  const webm = header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
  const mp4 = new TextDecoder().decode(header.subarray(4, 8)) === "ftyp";
  const mime = webm ? "video/webm" : mp4 ? "video/mp4" : null;
  if (!mime || (blob.type && blob.type.split(";")[0] !== mime)) throw new TypeError("실제 MP4 또는 WebM 영상 파일을 선택해 주세요.");
  return mime;
}

function waitVideoEvent(video: HTMLVideoElement, event: "loadeddata" | "seeked", trigger: () => void, signal?: AbortSignal): Promise<void> {
  assertGeneratedVideoActive(signal);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const done = (error?: Error) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      video.removeEventListener(event, ready); video.removeEventListener("error", failed); signal?.removeEventListener("abort", aborted);
      if (error) reject(error); else resolve();
    };
    const ready = () => done();
    const failed = () => done(new Error("브라우저가 영상 프레임을 해독하지 못했어요."));
    const aborted = () => done(new DOMException("영상 처리를 취소했어요.", "AbortError"));
    const timer = setTimeout(() => done(new Error("영상 프레임 읽기가 지연됐어요. 지원되는 MP4·WebM 원본인지 확인해 주세요.")), 15_000);
    video.addEventListener(event, ready, { once: true }); video.addEventListener("error", failed, { once: true }); signal?.addEventListener("abort", aborted, { once: true });
    try { trigger(); } catch (error) { done(error instanceof Error ? error : new Error("영상 읽기를 시작하지 못했어요.")); }
  });
}

export interface OpenGeneratedVideo {
  readonly video: HTMLVideoElement;
  readonly source: GeneratedVideoSource;
  readonly dispose: () => void;
}

export async function openGeneratedVideo(blob: Blob, signal?: AbortSignal): Promise<OpenGeneratedVideo> {
  assertGeneratedVideoActive(signal);
  const mimeType = await generatedVideoMime(blob);
  assertGeneratedVideoActive(signal);
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.preload = "auto";
  const dispose = () => { video.pause(); video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url); };
  try {
    await waitVideoEvent(video, "loadeddata", () => { video.src = url; }, signal);
    if (!Number.isFinite(video.duration)) {
      // MediaRecorder WebM은 길이 메타데이터가 없을 수 있다. 실제 끝을 읽고 0으로 되돌린다.
      await waitVideoEvent(video, "seeked", () => { video.currentTime = 1e8; }, signal);
      if (Number.isFinite(video.duration)) await waitVideoEvent(video, "seeked", () => { video.currentTime = 0; }, signal);
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > GENERATED_VIDEO_LIMITS.maxSourceSeconds + 0.001) {
      throw new RangeError("영상 원본은 실제 길이가 확인되는 30초 이하 파일이어야 해요.");
    }
    if (!video.videoWidth || !video.videoHeight || video.videoWidth > 8192 || video.videoHeight > 8192 || video.videoWidth * video.videoHeight > 16_777_216) {
      throw new RangeError("원본 영상 해상도가 안전 범위를 벗어났어요.");
    }
    assertGeneratedVideoActive(signal);
    return { video, source: { durationSec: video.duration, width: video.videoWidth, height: video.videoHeight, mimeType }, dispose };
  } catch (error) { dispose(); throw error; }
}

export async function probeGeneratedVideo(blob: Blob, signal?: AbortSignal): Promise<GeneratedVideoSource> {
  const opened = await openGeneratedVideo(blob, signal);
  try { return opened.source; } finally { opened.dispose(); }
}

/** seeked 이후의 실제 디코딩 프레임을 사용한다. 원본 밖이나 EOF를 요청하지 않는다. */
export async function seekGeneratedVideoFrame(video: HTMLVideoElement, seconds: number, signal?: AbortSignal): Promise<void> {
  assertGeneratedVideoActive(signal);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds >= video.duration) throw new RangeError("읽을 프레임이 원본 영상 범위를 벗어났어요.");
  if (Math.abs(video.currentTime - seconds) > 0.00001 || video.readyState < 2) {
    await waitVideoEvent(video, "seeked", () => { video.currentTime = seconds; }, signal);
  }
  assertGeneratedVideoActive(signal);
  if (video.readyState < 2) throw new Error("선택한 프레임을 해독하지 못했어요.");
}
