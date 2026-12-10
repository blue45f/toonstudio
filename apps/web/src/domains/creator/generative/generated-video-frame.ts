import { STUDIO_AI_DISCLOSURE_LABEL, hasStudioAiMedia, studioMediaBlobSha256, withStudioMediaSourceHash } from "../media-provenance/studio-media-provenance";
import { createGeneratedVideoComposition, createGeneratedVideoCompositionRenderer } from "./generated-video-composition";
import { GENERATED_VIDEO_LIMITS } from "./generated-video-edit";
import { assertGeneratedVideoActive } from "./generated-video-media";
import { generatedVideoOutputFrame } from "./generated-video-output";
import { snapshotGeneratedVideoProject, type GeneratedVideoProject } from "./generated-video-project";

function encodeFrame(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Blob> {
  assertGeneratedVideoActive(signal);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (blob: Blob | null, error?: unknown) => {
      if (settled) return;
      settled = true; signal?.removeEventListener("abort", abort);
      if (error !== undefined) reject(error);
      else if (!blob || blob.type !== "image/png" || !blob.size || blob.size > GENERATED_VIDEO_LIMITS.maxOutputBytes) reject(new Error("합성 프레임의 PNG 파일을 만들지 못했어요."));
      else resolve(blob);
    };
    const abort = () => finish(null, new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", abort, { once: true });
    try { canvas.toBlob((blob) => finish(blob), "image/png"); }
    catch (cause) { finish(null, cause); }
  });
}

/** 미리보기와 같은 합성 시각·전환·자막·출처 표시를 PNG로 저장한다. 원본 미디어는 건드리지 않는다. */
export async function exportGeneratedVideoFrame(input: GeneratedVideoProject, timeSec: number, signal?: AbortSignal) {
  assertGeneratedVideoActive(signal);
  const project = snapshotGeneratedVideoProject(input);
  const composition = createGeneratedVideoComposition(project.clips, project.outputSettings);
  if (!Number.isFinite(timeSec) || timeSec < 0 || timeSec > composition.outputDurationSec) throw new RangeError("저장할 프레임의 시각을 영상 범위 안에서 선택해 주세요.");
  const contextAudio = project.includeAudio ? project.audioTracks.filter((track) => track.volume > 0) : [];
  const audioProvenance = contextAudio.flatMap((track) => track.provenance ? [track.provenance] : []);
  const canvas = document.createElement("canvas");
  const renderer = createGeneratedVideoCompositionRenderer(canvas, composition, { captions: project.captions, audioProvenance, signal });
  try {
    const frame = await renderer.render(timeSec, signal);
    assertGeneratedVideoActive(signal);
    const blob = await encodeFrame(canvas, signal);
    const hashes = new Map<Blob, string>();
    const hash = async (source: Blob): Promise<string> => {
      const known = hashes.get(source); if (known) return known;
      const result = await studioMediaBlobSha256(source, signal); hashes.set(source, result); return result;
    };
    const sources = [];
    for (const layer of frame.layers) {
      const clip = layer.segment.clip;
      sources.push({ id: clip.id, name: clip.name, source: clip.source, originalBytes: clip.blob.size,
        provenance: withStudioMediaSourceHash(clip.provenance, await hash(clip.blob)), edit: clip.edit,
        sourceSec: layer.sourceSec, timelineStartSec: layer.segment.startSec, timelineEndSec: layer.segment.endSec,
        opacity: layer.opacity, transitionWeight: layer.weight });
    }
    // 미리보기의 AI 표시는 선택한 오디오 이력도 반영한다. PNG에 오디오가 들어갔다고 기록하지 않는다.
    const previewAudioContext = [];
    for (const track of contextAudio) previewAudioContext.push({ id: track.id, name: track.name, originalBytes: track.blob.size,
      provenance: withStudioMediaSourceHash(track.provenance, await hash(track.blob)), embeddedInImage: false as const,
      timelineStartSec: track.timelineStartSec, sourceStartSec: track.sourceStartSec, sourceEndSec: track.sourceEndSec, volume: track.volume });
    const sha256 = await hash(blob);
    const { width, height } = generatedVideoOutputFrame(composition.outputSettings);
    assertGeneratedVideoActive(signal);
    const disclosure = {
      schemaVersion: 1 as const, recordType: "toonstudio-unsigned-video-frame-disclosure" as const, exportedAtIso: new Date().toISOString(),
      output: { sha256, mimeType: "image/png" as const, bytes: blob.size, width, height },
      composition: { timeSec: frame.timeSec, clipCaption: frame.clipCaption, timedCaption: frame.timedCaption, audioIncluded: false as const },
      aiGeneratedImageSourceIncluded: hasStudioAiMedia(sources.map((source) => source.provenance)),
      aiAudioInPreviewContext: hasStudioAiMedia(audioProvenance),
      visibleLabel: frame.aiDisclosureVisible ? STUDIO_AI_DISCLOSURE_LABEL : null,
      verification: { authenticatedSignature: false as const, c2paSignatureStatus: "not-verified" as const, synthIdStatus: "not-verified" as const, derivedWatermarkPreservation: "not-guaranteed" as const },
      sources, previewAudioContext,
      note: "PNG에는 선택한 시각의 합성 이미지와 표시만 들어갑니다. 원본 해시는 파일 일치 확인용이며 앱의 생성 이력은 콘텐츠의 진위·권리·제작자 신원을 인증하지 않습니다.",
    };
    return { blob, disclosure };
  } finally { renderer.dispose(); }
}

export type GeneratedVideoFrameOutput = Awaited<ReturnType<typeof exportGeneratedVideoFrame>>;
