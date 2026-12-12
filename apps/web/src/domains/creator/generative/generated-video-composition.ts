import { hasStudioAiMedia, paintStudioAiDisclosure, studioMediaProvenanceSchema, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import {
  GENERATED_VIDEO_LIMITS, generatedVideoDuration, generatedVideoOpacity, generatedVideoSourceTime,
  generatedVideoTransitionDuration, validateGeneratedVideoSequence, type EditableGeneratedClip,
} from "./generated-video-edit";
import { assertGeneratedVideoActive, openGeneratedVideo, seekGeneratedVideoFrame, type OpenGeneratedVideo } from "./generated-video-media";
import { generatedVideoCaptionAt, paintGeneratedVideoCaptions, validateGeneratedVideoCaptions, type GeneratedVideoCaption } from "./generated-video-captions";
import { generatedVideoContainRect, generatedVideoOutputFrame, generatedVideoRgbaBudget, normalizeGeneratedVideoOutput, type GeneratedVideoOutputSettings } from "./generated-video-output";

export interface GeneratedVideoCompositionSegment {
  readonly clip: EditableGeneratedClip;
  readonly index: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly durationSec: number;
  readonly transitionInSec: number;
  readonly transitionOutSec: number;
}
export interface GeneratedVideoComposition {
  readonly outputSettings: GeneratedVideoOutputSettings;
  readonly segments: readonly GeneratedVideoCompositionSegment[];
  readonly durationSec: number;
  readonly outputDurationSec: number;
  readonly frameCount: number;
}
export interface GeneratedVideoCompositionLayer {
  readonly segment: GeneratedVideoCompositionSegment;
  readonly localSec: number;
  readonly sourceSec: number;
  /** 개별 구간의 페이드. 교차 전환과 별개다. */
  readonly opacity: number;
  readonly weight: number;
  readonly gain: number;
}
export interface GeneratedVideoCompositionFrame {
  readonly timeSec: number;
  readonly layers: readonly GeneratedVideoCompositionLayer[];
  readonly clipCaption: string;
  readonly timedCaption: string;
  readonly aiDisclosureVisible?: boolean;
}

/** 미리보기·오디오·내보내기가 함께 쓰는 전체 출력 시간표다. 원본이나 입력 배열은 바꾸지 않는다. */
export function createGeneratedVideoComposition(clips: readonly EditableGeneratedClip[], settings?: GeneratedVideoOutputSettings): GeneratedVideoComposition {
  const outputSettings = normalizeGeneratedVideoOutput(settings);
  generatedVideoRgbaBudget(generatedVideoOutputFrame(outputSettings));
  const durationSec = validateGeneratedVideoSequence(clips);
  const snapshot = clips.map((clip) => ({ ...clip, edit: { ...clip.edit }, source: { ...clip.source }, ...(clip.provenance ? { provenance: studioMediaProvenanceSchema.parse(clip.provenance) } : {}) }));
  let elapsed = 0;
  const segments = snapshot.map((clip, index): GeneratedVideoCompositionSegment => {
    const duration = generatedVideoDuration(clip.edit);
    const incoming = generatedVideoTransitionDuration(snapshot[index - 1]?.edit, clip.edit);
    const next = snapshot[index + 1];
    const outgoing = next ? generatedVideoTransitionDuration(clip.edit, next.edit) : 0;
    const startSec = elapsed + (clip.edit.gapBeforeSec ?? 0) - incoming; elapsed = startSec + duration;
    return { clip, index, startSec, endSec: elapsed, durationSec: duration, transitionInSec: incoming, transitionOutSec: outgoing };
  });
  const frameCount = Math.ceil(durationSec * GENERATED_VIDEO_LIMITS.framesPerSecond - 0.000001);
  const outputDurationSec = Math.round(frameCount * 1_000_000 / GENERATED_VIDEO_LIMITS.framesPerSecond) / 1_000_000;
  return { outputSettings, segments, durationSec, outputDurationSec, frameCount };
}

function transitionWeight(segment: GeneratedVideoCompositionSegment, timeSec: number): number {
  const local = timeSec - segment.startSec;
  if (local < 0 || timeSec >= segment.endSec) return 0;
  const incoming = segment.transitionInSec > 0 ? local / segment.transitionInSec : 1;
  const outgoing = segment.transitionOutSec > 0 ? (segment.endSec - timeSec) / segment.transitionOutSec : 1;
  return Math.max(0, Math.min(1, incoming, outgoing));
}

/** PCM 표본 루프에서도 배열 할당 없이 같은 페이드·선형 교차 전환 이득을 얻는다. */
export function generatedVideoCompositionGain(segment: GeneratedVideoCompositionSegment, timeSec: number): number {
  if (!Number.isFinite(timeSec)) throw new TypeError("합성 시각은 정상 숫자여야 해요.");
  return transitionWeight(segment, timeSec) * generatedVideoOpacity(segment.clip.edit, timeSec - segment.startSec);
}

export function generatedVideoCompositionLayersAt(composition: GeneratedVideoComposition, timeSec: number): readonly GeneratedVideoCompositionLayer[] {
  if (!Number.isFinite(timeSec)) throw new TypeError("합성 시각은 정상 숫자여야 해요.");
  // 24fps 올림으로 생긴 마지막 프레임 여백은 EOF 밖을 읽지 않고 마지막 유효 프레임을 유지한다.
  const at = Math.max(0, Math.min(timeSec, composition.durationSec - 0.000001));
  return composition.segments.filter((segment) => at >= segment.startSec && at < segment.endSec).map((segment) => {
    const localSec = at - segment.startSec;
    const opacity = generatedVideoOpacity(segment.clip.edit, localSec);
    const weight = transitionWeight(segment, at);
    return { segment, localSec, sourceSec: generatedVideoSourceTime(segment.clip.edit, localSec), opacity, weight, gain: opacity * weight };
  });
}

export interface GeneratedVideoCompositionRenderer {
  readonly render: (timeSec: number, signal?: AbortSignal) => Promise<GeneratedVideoCompositionFrame>;
  readonly dispose: () => void;
}

/** 실제 소스 프레임을 읽어 한 번 완성된 합성 프레임만 화면에 반영한다. */
export function createGeneratedVideoCompositionRenderer(
  canvas: HTMLCanvasElement,
  composition: GeneratedVideoComposition,
  options: { readonly captions?: readonly GeneratedVideoCaption[]; readonly audioProvenance?: readonly StudioMediaProvenance[]; readonly signal?: AbortSignal } = {},
): GeneratedVideoCompositionRenderer {
  assertGeneratedVideoActive(options.signal);
  const captions = options.captions?.map((cue) => ({ ...cue })) ?? [];
  const hasAiAudio = hasStudioAiMedia(options.audioProvenance ?? []);
  validateGeneratedVideoCaptions(captions, composition.outputDurationSec);
  const frame = generatedVideoOutputFrame(composition.outputSettings);
  generatedVideoRgbaBudget(frame);
  const { width, height } = frame;
  const buffer = document.createElement("canvas"); const layer = document.createElement("canvas");
  const releaseCanvases = () => { for (const target of [canvas, buffer, layer]) { target.width = 0; target.height = 0; } };
  const allocate = () => {
    try {
      for (const target of [canvas, buffer, layer]) { target.width = width; target.height = height; }
      const targetContext = canvas.getContext("2d"); const bufferContext = buffer.getContext("2d"); const layerContext = layer.getContext("2d");
      if (!targetContext || !bufferContext || !layerContext) throw new Error("이 브라우저는 실제 영상 프레임 합성을 지원하지 않아요.");
      return { targetContext, bufferContext, layerContext };
    } catch (cause) { releaseCanvases(); throw cause; }
  };
  const { targetContext, bufferContext, layerContext } = allocate();
  const assertContexts = () => {
    if ([targetContext, bufferContext, layerContext].some((context) => typeof context.isContextLost === "function" && context.isContextLost())) throw new Error("영상 Canvas 메모리를 사용할 수 없어요. 원본을 보존한 채 해상도를 낮춰 다시 시도해 주세요.");
  };
  const opened = new Map<Blob, OpenGeneratedVideo>();
  const lifetime = new AbortController(); let disposed = false; let queue: Promise<void> = Promise.resolve();
  const dispose = () => {
    if (disposed) return;
    disposed = true; lifetime.abort(); options.signal?.removeEventListener("abort", dispose);
    for (const source of opened.values()) source.dispose(); opened.clear();
    releaseCanvases();
  };
  options.signal?.addEventListener("abort", dispose, { once: true });

  const render = (timeSec: number, signal?: AbortSignal): Promise<GeneratedVideoCompositionFrame> => {
    const result = queue.then(async () => {
      assertGeneratedVideoActive(lifetime.signal); assertGeneratedVideoActive(signal); assertContexts();
      const layers = generatedVideoCompositionLayersAt(composition, timeSec);
      if (layers.length > 2) throw new Error("합성할 영상 구간의 시간을 확인해 주세요.");
      const activeBlobs = new Set(layers.map((entry) => entry.segment.clip.blob));
      for (const [blob, source] of opened) if (!activeBlobs.has(blob)) { source.dispose(); opened.delete(blob); }
      const request = new AbortController(); const abort = () => request.abort();
      lifetime.signal.addEventListener("abort", abort, { once: true }); signal?.addEventListener("abort", abort, { once: true });
      try {
        bufferContext.clearRect(0, 0, width, height);
        if (!layers.length) {
          bufferContext.save();
          try {
            bufferContext.globalCompositeOperation = "source-over"; bufferContext.globalAlpha = 1;
            bufferContext.fillStyle = "#10151f"; bufferContext.fillRect(0, 0, width, height);
          } finally { bufferContext.restore(); }
        }
        let caption = ""; let captionWeight = -1;
        for (const entry of layers) {
          assertGeneratedVideoActive(request.signal);
          const clip = entry.segment.clip;
          let source = opened.get(clip.blob);
          if (!source) {
            source = await openGeneratedVideo(clip.blob, request.signal);
            if (disposed || request.signal.aborted) { source.dispose(); assertGeneratedVideoActive(request.signal); }
            opened.set(clip.blob, source);
          }
          await seekGeneratedVideoFrame(source.video, entry.sourceSec, request.signal);
          assertGeneratedVideoActive(request.signal);
          layerContext.save();
          try {
            layerContext.globalCompositeOperation = "source-over"; layerContext.globalAlpha = 1;
            layerContext.fillStyle = "#10151f"; layerContext.fillRect(0, 0, width, height);
            const rect = generatedVideoContainRect(source.video.videoWidth, source.video.videoHeight, frame);
            layerContext.globalAlpha = entry.opacity;
            layerContext.drawImage(source.video, rect.x, rect.y, rect.width, rect.height);
          } finally { layerContext.restore(); }
          bufferContext.save();
          try {
            // 완성된 불투명 두 프레임의 가중합이다. source-over 두 번으로 생기는 중간 암부를 피한다.
            bufferContext.globalCompositeOperation = "lighter"; bufferContext.globalAlpha = entry.weight;
            bufferContext.drawImage(layer, 0, 0);
          } finally { bufferContext.restore(); }
          if (entry.weight >= captionWeight) { caption = clip.caption; captionWeight = entry.weight; }
        }
        const at = Math.max(0, Math.min(timeSec, composition.outputDurationSec));
        const timedCaption = generatedVideoCaptionAt(captions, at);
        const captionScale = Math.min(width, height) / GENERATED_VIDEO_LIMITS.height;
        bufferContext.save();
        try { bufferContext.scale(captionScale, captionScale); paintGeneratedVideoCaptions(bufferContext, width / captionScale, height / captionScale, caption, timedCaption); }
        finally { bufferContext.restore(); }
        const aiDisclosureVisible = hasAiAudio || hasStudioAiMedia(layers.map((entry) => entry.segment.clip.provenance));
        if (aiDisclosureVisible) paintStudioAiDisclosure(bufferContext, width, height);
        assertContexts();
        assertGeneratedVideoActive(request.signal);
        targetContext.save();
        try { targetContext.globalCompositeOperation = "copy"; targetContext.globalAlpha = 1; targetContext.drawImage(buffer, 0, 0); }
        finally { targetContext.restore(); }
        assertContexts();
        return { timeSec: at, layers, clipCaption: caption, timedCaption, aiDisclosureVisible };
      } finally {
        lifetime.signal.removeEventListener("abort", abort); signal?.removeEventListener("abort", abort);
      }
    });
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  return { render, dispose };
}
