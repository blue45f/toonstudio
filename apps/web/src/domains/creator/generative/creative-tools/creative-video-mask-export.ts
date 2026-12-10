import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { defaultVideoEncoderProbe, selectStudioVideoCodec } from "../../studio-webcodecs-capability";
import { startWebCodecsVideoExport, type WebCodecsVideoExportDeps } from "../../export/studio-webcodecs-video-export";
import { assertGeneratedVideoActive, generatedVideoDelay, openGeneratedVideo, seekGeneratedVideoFrame } from "../generated-video-media";
import { CREATIVE_INPUT_LIMITS, assertCreativeReferenceTotal, creativeBlobDataUrl, creativeCanvasPng, creativeReferenceBlob, decodeCreativeImage, readCreativeReference } from "./creative-input";
import type { CreativeReference } from "./creative-provider-schema";
import { CREATIVE_VIDEO_MASK_LIMITS, creativeVideoMaskFrameIsSelected, inspectCreativeVideoMaskSource, planCreativeVideoMask, type CreativeVideoMaskRange } from "./creative-video-mask-plan";

const t = (ko: string, en: string) => translateBilingualPair("studio.creative.videoMask", ko, en);

function waitForMaskWork<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  assertGeneratedVideoActive(signal);
  return new Promise<T>((resolve, reject) => {
    const abort = () => { signal.removeEventListener("abort", abort); reject(new DOMException("영상 마스크 만들기를 취소했어요.", "AbortError")); };
    signal.addEventListener("abort", abort, { once: true });
    work.then((value) => { signal.removeEventListener("abort", abort); if (signal.aborted) abort(); else resolve(value); }, (error: unknown) => { signal.removeEventListener("abort", abort); reject(error); });
    if (signal.aborted) abort();
  });
}

/** 기존 원본 읽기·seek·PNG 경로로 영역 선택용 기준 프레임만 만든다. */
export async function captureCreativeVideoMaskFrame(source: CreativeReference, timeSec: number, signal: AbortSignal): Promise<CreativeReference> {
  assertGeneratedVideoActive(signal);
  const verified = inspectCreativeVideoMaskSource(source);
  if (!Number.isFinite(timeSec) || timeSec < 0 || timeSec >= verified.durationSec) throw new RangeError(t("기준 프레임 시각을 원본의 시작 이상, 끝 미만으로 선택해 주세요.", "Choose a reference-frame time from the start up to, but not including, the end of the source."));
  const opened = await openGeneratedVideo(creativeReferenceBlob(source), signal);
  const canvas = document.createElement("canvas");
  try {
    if (opened.source.width !== verified.width || opened.source.height !== verified.height || Math.abs(opened.source.durationSec - verified.durationSec) > 0.001) throw new Error(t("원본 영상의 실제 크기나 길이가 바뀌었어요. 파일을 다시 추가해 주세요.", "The source dimensions or duration changed. Add the file again."));
    await seekGeneratedVideoFrame(opened.video, timeSec, signal);
    canvas.width = verified.width; canvas.height = verified.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(t("이 브라우저에서 기준 프레임을 그릴 수 없어요.", "This browser cannot draw the reference frame."));
    context.drawImage(opened.video, 0, 0);
    const blob = await creativeCanvasPng(canvas, signal);
    if (blob.size > CREATIVE_INPUT_LIMITS.imageBytes) throw new RangeError(t("기준 프레임이 8MiB를 넘어요. 외부 마스크 영상을 사용해 주세요.", "The reference frame exceeds 8 MiB. Use an external video mask."));
    const dataUrl = await creativeBlobDataUrl(blob, signal);
    assertGeneratedVideoActive(signal);
    return { id: crypto.randomUUID(), name: `${source.name.replace(/\.[^.]+$/, "")}-frame.png`, kind: "image", role: "source", dataUrl, width: verified.width, height: verified.height };
  } finally { opened.dispose(); canvas.width = 0; canvas.height = 0; }
}

/** 기존 영상 인코더·WebM muxer를 사용한다. 원본 영상·오디오는 읽거나 합성하지 않는다. */
export async function createCreativeVideoMask(source: CreativeReference, area: CreativeReference, range: CreativeVideoMaskRange, signal: AbortSignal, onProgress: (ratio: number) => void = () => undefined): Promise<CreativeReference> {
  assertGeneratedVideoActive(signal);
  const plan = planCreativeVideoMask(source, range);
  if (area.kind !== "image" || area.role !== "mask" || area.width !== plan.width || area.height !== plan.height) throw new Error(t("원본 크기의 수정 영역을 먼저 그려 주세요.", "Draw an edit region at the source dimensions first."));
  assertCreativeReferenceTotal([source, area]);
  const work = new AbortController(); let timedOut = false;
  let encoder: VideoEncoder | null = null; let cancelExport: (() => void) | undefined;
  const stop = () => { work.abort(); cancelExport?.(); if (encoder && encoder.state !== "closed") encoder.close(); };
  signal.addEventListener("abort", stop, { once: true });
  const timeout = setTimeout(() => { timedOut = true; stop(); }, CREATIVE_VIDEO_MASK_LIMITS.timeoutMs);
  const canvas = document.createElement("canvas"); const maskCanvas = document.createElement("canvas");
  let maskImage: HTMLImageElement | null = null; let failure: Error | null = null;
  try {
    if (signal.aborted) stop();
    assertGeneratedVideoActive(work.signal);
    const bitrate = 2_500_000;
    const codec = await waitForMaskWork(selectStudioVideoCodec({ width: plan.width, height: plan.height, fps: CREATIVE_VIDEO_MASK_LIMITS.fps, bitrate, codecIds: ["vp9", "vp8"] }, defaultVideoEncoderProbe()), work.signal);
    if (!codec || typeof VideoFrame === "undefined") throw new Error(t("이 브라우저는 원본 크기의 영상 마스크 인코딩을 지원하지 않아요. 외부 MP4·WebM 마스크를 추가해 주세요.", "This browser cannot encode a mask at the original dimensions. Add an external MP4 or WebM mask."));
    maskImage = await decodeCreativeImage(area, work.signal);
    if (maskImage.naturalWidth !== plan.width || maskImage.naturalHeight !== plan.height) throw new Error(t("마스크의 실제 크기가 원본과 달라요. 영역을 다시 그려 주세요.", "The decoded mask dimensions differ from the source. Draw the region again."));
    maskCanvas.width = plan.width; maskCanvas.height = plan.height;
    const maskContext = maskCanvas.getContext("2d", { willReadFrequently: true });
    canvas.width = plan.width; canvas.height = plan.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!maskContext || !context) throw new Error(t("이 브라우저에서 영상 마스크 캔버스를 열 수 없어요.", "This browser cannot open the video mask canvas."));
    maskContext.drawImage(maskImage, 0, 0);
    const pixels = maskContext.getImageData(0, 0, plan.width, plan.height); let selected = false;
    for (let offset = 0; offset < pixels.data.length; offset += 4) {
      const red = pixels.data[offset] ?? 0;
      if (red !== pixels.data[offset + 1] || red !== pixels.data[offset + 2] || pixels.data[offset + 3] !== 255) throw new Error(t("직접 그린 불투명 흑백 마스크만 사용할 수 있어요. 영역을 다시 그려 주세요.", "Use an opaque grayscale mask drawn in the editor. Draw the region again."));
      const value = red >= 128 ? 255 : 0; selected ||= value === 255;
      pixels.data[offset] = value; pixels.data[offset + 1] = value; pixels.data[offset + 2] = value;
    }
    if (!selected) throw new Error(t("수정할 영역을 한 곳 이상 그려 주세요.", "Draw at least one region to edit."));
    maskContext.putImageData(pixels, 0, 0); maskImage.removeAttribute("src"); maskImage = null;
    const times = new Map(plan.timeline.frames.map((frame) => [frame.timestampUs, frame.durationUs]));
    const encodedTimes = new Set<number>(); let bytes = 0;
    const deps: WebCodecsVideoExportDeps = {
      createEncoder: (handlers) => {
        encoder = new VideoEncoder({ output: (chunk, metadata) => {
          if (work.signal.aborted || failure) return;
          const duration = times.get(chunk.timestamp);
          if (duration === undefined || encodedTimes.has(chunk.timestamp) || !Number.isSafeInteger(chunk.byteLength) || chunk.byteLength <= 0
            || bytes + chunk.byteLength > CREATIVE_VIDEO_MASK_LIMITS.encodedBytes || (metadata?.decoderConfig?.description?.byteLength ?? 0) > CREATIVE_VIDEO_MASK_LIMITS.codecDescriptionBytes) {
            failure = new Error(t("마스크 프레임의 시간이나 출력 용량을 안전하게 확인할 수 없어요.", "The mask frame timing or output size could not be safely verified.")); handlers.error(failure); return;
          }
          encodedTimes.add(chunk.timestamp); bytes += chunk.byteLength;
          handlers.output({ type: chunk.type, timestamp: chunk.timestamp, duration, byteLength: chunk.byteLength, copyTo: (target) => chunk.copyTo(target) }, metadata);
        }, error: (cause) => { failure = cause instanceof Error ? cause : new Error(t("마스크 인코딩에 실패했어요.", "Mask encoding failed.")); handlers.error(cause); } });
        return encoder;
      },
      createFrame: async (frame) => {
        assertGeneratedVideoActive(work.signal);
        if (frame.index % 8 === 0) await generatedVideoDelay(0, work.signal);
        context.fillStyle = "#000000"; context.fillRect(0, 0, plan.width, plan.height);
        if (creativeVideoMaskFrameIsSelected(plan, frame.timestampUs)) context.drawImage(maskCanvas, 0, 0);
        return new VideoFrame(canvas, { timestamp: frame.timestampUs, duration: frame.durationUs });
      },
      yieldToUi: () => generatedVideoDelay(0, work.signal),
    };
    onProgress(0);
    const handle = startWebCodecsVideoExport({ timeline: plan.timeline,
      config: { codec: codec.codecString, width: plan.width, height: plan.height, framerate: CREATIVE_VIDEO_MASK_LIMITS.fps, bitrate, bitrateMode: "variable", latencyMode: "quality", contentHint: "detail", hardwareAcceleration: codec.hardwarePreferenceAccepted ? "prefer-hardware" : "no-preference" },
      webmCodecId: codec.webmCodecId, codecString: codec.codecString, timestampScaleNs: 100_000,
      maxQueueSize: CREATIVE_VIDEO_MASK_LIMITS.encoderQueue, deps, onProgress: (progress) => { assertGeneratedVideoActive(work.signal); onProgress(Math.min(0.95, progress.ratio * 0.95)); },
    });
    cancelExport = () => handle.cancel();
    const result = await waitForMaskWork(handle.done, work.signal);
    assertGeneratedVideoActive(work.signal);
    if (result.frameCount !== plan.timeline.frames.length || result.hasAudioTrack || !result.bytes.byteLength || result.bytes.byteLength > CREATIVE_VIDEO_MASK_LIMITS.encodedBytes) throw new Error(t("모든 마스크 프레임이 담긴 무음 파일을 확인하지 못했어요.", "The complete silent mask file could not be verified."));
    const file = new File([Uint8Array.from(result.bytes).buffer], `${source.name.replace(/\.[^.]+$/, "")}-mask.webm`, { type: "video/webm" });
    const decoded = await readCreativeReference(file, "reference", work.signal);
    if (decoded.kind !== "video" || decoded.width !== plan.width || decoded.height !== plan.height || !decoded.durationSec || decoded.durationSec > CREATIVE_VIDEO_MASK_LIMITS.durationSec || Math.abs(decoded.durationSec - plan.durationSec) > 0.05) throw new Error(t("마스크 영상의 실제 크기나 길이가 원본과 일치하지 않아요. 생성한 파일을 입력에 연결하지 않았어요.", "The decoded mask dimensions or duration do not match the source. The generated file was not attached."));
    const reference: CreativeReference = { ...decoded, role: "mask" };
    assertCreativeReferenceTotal([source, reference]); assertGeneratedVideoActive(work.signal); onProgress(1);
    return reference;
  } catch (cause) {
    if (timedOut) throw new Error(t("영상 마스크 만들기가 60초를 넘었어요. 더 작은 원본이나 외부 마스크 영상을 사용해 주세요.", "Creating the video mask exceeded 60 seconds. Use a smaller source or an external video mask."), { cause });
    assertGeneratedVideoActive(signal); throw failure ?? cause;
  } finally {
    clearTimeout(timeout); signal.removeEventListener("abort", stop); stop(); maskImage?.removeAttribute("src");
    canvas.width = 0; canvas.height = 0; maskCanvas.width = 0; maskCanvas.height = 0;
  }
}
