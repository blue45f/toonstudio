import {
  GENERATED_VIDEO_LIMITS, defaultGeneratedVideoEdit, generatedVideoDuration,
  generatedVideoOpacity, generatedVideoSourceTime, validateGeneratedVideoSequence,
  type EditableGeneratedClip, type GeneratedClip,
} from "./generated-video-edit";
import {
  assertGeneratedVideoActive, generatedVideoDelay, openGeneratedVideo,
  probeGeneratedVideo, seekGeneratedVideoFrame, type OpenGeneratedVideo,
} from "./generated-video-media";
import { defaultVideoEncoderProbe, selectStudioVideoCodec } from "../studio-webcodecs-capability";
import { planConstantRateTimeline } from "../studio-webcodecs-timeline";
import { startWebCodecsVideoExport } from "../export/studio-webcodecs-video-export";

export type { GeneratedClip } from "./generated-video-edit";

function paintFrame(context: CanvasRenderingContext2D, video: HTMLVideoElement, clip: EditableGeneratedClip, localSec: number): void {
  const { width, height } = GENERATED_VIDEO_LIMITS;
  context.fillStyle = "#10151f"; context.fillRect(0, 0, width, height);
  const fit = Math.min(width / video.videoWidth, height / video.videoHeight);
  context.save(); context.globalAlpha = generatedVideoOpacity(clip.edit, localSec);
  context.drawImage(video, (width - video.videoWidth * fit) / 2, (height - video.videoHeight * fit) / 2, video.videoWidth * fit, video.videoHeight * fit);
  context.restore();
  if (clip.caption) {
    context.font = '20px "Noto Sans KR", system-ui, sans-serif'; context.textBaseline = "top";
    const lines: string[] = []; let line = "";
    for (const character of clip.caption) {
      if (character === "\n" || (line && context.measureText(line + character).width > width - 80)) { lines.push(line); line = ""; }
      if (character !== "\n") line += character;
    }
    lines.push(line);
    const boxHeight = lines.length * 28 + 20;
    if (boxHeight > height - 40) throw new RangeError("자막의 줄 수가 영상 높이를 넘어요. 줄바꿈을 줄여 주세요.");
    context.fillStyle = "rgba(0,0,0,.82)"; context.fillRect(24, height - boxHeight - 20, width - 48, boxHeight);
    context.fillStyle = "#ffffff";
    for (const [index, text] of lines.entries()) context.fillText(text, 40, height - boxHeight - 10 + index * 28);
  }
}

/** 실제 원본 프레임을 seek하고 기존 WebCodecs·WebM 경로에 명시적 시간을 전달한다. */
export async function exportGeneratedClips(clips: readonly GeneratedClip[], signal: AbortSignal, onProgress: (value: number) => void): Promise<Blob> {
  assertGeneratedVideoActive(signal);
  if (!clips.length || clips.length > GENERATED_VIDEO_LIMITS.maxClips) throw new RangeError("1~8개 영상 구간을 선택해 주세요.");
  const { width, height, framesPerSecond: fps } = GENERATED_VIDEO_LIMITS;
  const codec = await selectStudioVideoCodec({ width, height, fps, bitrate: 6_000_000, codecIds: ["vp9", "vp8"] }, defaultVideoEncoderProbe());
  assertGeneratedVideoActive(signal);
  if (!codec || typeof VideoFrame === "undefined") throw new Error("이 브라우저는 프레임 단위 WebM 출력을 지원하지 않아요. 영상 가져오기·편집·원본 다운로드는 계속 사용할 수 있어요.");
  const sources = new Map<Blob, Awaited<ReturnType<typeof probeGeneratedVideo>>>();
  const sequence: EditableGeneratedClip[] = [];
  for (const [index, clip] of clips.entries()) {
    let source = sources.get(clip.blob);
    if (!source) { source = await probeGeneratedVideo(clip.blob, signal); sources.set(clip.blob, source); }
    assertGeneratedVideoActive(signal);
    sequence.push({ ...clip, id: `clip-${index}`, name: `${index + 1}번 영상`, source, edit: clip.edit ?? defaultGeneratedVideoEdit(source.durationSec) });
  }
  const total = validateGeneratedVideoSequence(sequence);
  const timeline = planConstantRateTimeline({ frameCount: Math.ceil(total * fps - 0.000001), fps });
  const frameDurations = new Map(timeline.frames.map((frame) => [frame.timestampUs, frame.durationUs]));
  const encodedTimes = new Set<number>();
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이 브라우저는 영상 프레임 합성을 지원하지 않아요.");
  let opened: OpenGeneratedVideo | undefined;
  let currentBlob: Blob | undefined;
  let byteCount = 0;
  onProgress(0);
  const handle = startWebCodecsVideoExport({
    timeline,
    config: { codec: codec.codecString, width, height, framerate: fps, bitrate: 6_000_000, bitrateMode: "variable", latencyMode: "quality", contentHint: "detail", hardwareAcceleration: codec.hardwarePreferenceAccepted ? "prefer-hardware" : "no-preference" },
    webmCodecId: codec.webmCodecId, codecString: codec.codecString, maxQueueSize: 4,
    onProgress: (progress) => { assertGeneratedVideoActive(signal); onProgress(progress.ratio); },
    deps: {
      createEncoder: (handlers) => new VideoEncoder({
        output: (chunk, metadata) => {
          byteCount += chunk.byteLength;
          if (byteCount > GENERATED_VIDEO_LIMITS.maxOutputBytes) handlers.error(new Error("출력 영상이 256 MiB 한도를 넘었어요."));
          else {
            const duration = frameDurations.get(chunk.timestamp);
            if (duration === undefined || encodedTimes.has(chunk.timestamp)) {
              handlers.error(new Error("인코더가 원본 편집 시간과 다른 프레임을 반환했어요."));
              return;
            }
            encodedTimes.add(chunk.timestamp);
            // 일부 코덱은 chunk.duration을 생략한다. 명시적으로 보낸 프레임 시간을 보존한다.
            handlers.output({ type: chunk.type, timestamp: chunk.timestamp, duration, byteLength: chunk.byteLength, copyTo: (destination) => chunk.copyTo(destination) }, metadata);
          }
        },
        error: handlers.error,
      }),
      createFrame: async (frame) => {
        assertGeneratedVideoActive(signal);
        const atSec = frame.timestampUs / 1_000_000;
        let elapsed = 0;
        let selected = sequence.at(-1);
        for (const candidate of sequence) {
          const duration = generatedVideoDuration(candidate.edit);
          selected = candidate;
          if (atSec < elapsed + duration - 0.000001) break;
          elapsed += duration;
        }
        if (!selected) throw new Error("출력할 영상 구간이 없어요.");
        const localSec = Math.max(0, Math.min(generatedVideoDuration(selected.edit) - 0.000001, atSec - elapsed));
        if (currentBlob !== selected.blob) { opened?.dispose(); opened = await openGeneratedVideo(selected.blob, signal); currentBlob = selected.blob; }
        if (!opened) throw new Error("출력할 원본 영상이 없어요.");
        await seekGeneratedVideoFrame(opened.video, generatedVideoSourceTime(selected.edit, localSec), signal);
        paintFrame(context, opened.video, selected, localSec);
        assertGeneratedVideoActive(signal);
        return new VideoFrame(canvas, { timestamp: frame.timestampUs, duration: frame.durationUs });
      },
      yieldToUi: () => generatedVideoDelay(0, signal),
    },
  });
  const cancel = () => handle.cancel(); signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await handle.done;
    assertGeneratedVideoActive(signal);
    if (result.frameCount !== timeline.frames.length) throw new Error("일부 영상 프레임이 출력되지 않았어요. 원본을 보존한 채 다시 시도해 주세요.");
    if (!result.bytes.byteLength || result.bytes.byteLength > GENERATED_VIDEO_LIMITS.maxOutputBytes) throw new Error("출력 영상 파일이 안전 용량 범위를 벗어났어요.");
    onProgress(1);
    return new Blob([Uint8Array.from(result.bytes).buffer], { type: "video/webm" });
  } finally {
    signal.removeEventListener("abort", cancel);
    opened?.dispose(); canvas.width = 0; canvas.height = 0;
  }
}
