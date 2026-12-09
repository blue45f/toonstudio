import { STUDIO_AI_DISCLOSURE_LABEL, hasStudioAiMedia, studioMediaBlobSha256, withStudioMediaSourceHash } from "../media-provenance/studio-media-provenance";
import { assertGeneratedVideoActive } from "./generated-video-media";
import { createGeneratedVideoComposition } from "./generated-video-composition";
import { generatedVideoOutputFrame } from "./generated-video-output";
import { snapshotGeneratedVideoProject, type GeneratedVideoProject } from "./generated-video-project";

/** 별도 JSON은 검증한 파일 해시와 앱의 생성 이력을 기록한다. 서명·인증 증명서가 아니다. */
export async function createGeneratedVideoDisclosure(input: GeneratedVideoProject, output: Blob, signal?: AbortSignal) {
  assertGeneratedVideoActive(signal);
  const project = snapshotGeneratedVideoProject(input);
  const composition = createGeneratedVideoComposition(project.clips, project.outputSettings);
  const hashes = new Map<Blob, string>();
  const hash = async (blob: Blob): Promise<string> => {
    const known = hashes.get(blob); if (known) return known;
    const result = await studioMediaBlobSha256(blob, signal); hashes.set(blob, result); return result;
  };
  const clips = [];
  for (const segment of composition.segments) {
    const clip = segment.clip;
    const provenance = withStudioMediaSourceHash(clip.provenance, await hash(clip.blob));
    clips.push({ id: clip.id, name: clip.name, source: clip.source, originalBytes: clip.blob.size, provenance,
      edit: clip.edit, caption: clip.caption, timelineStartSec: segment.startSec, timelineEndSec: segment.endSec,
      sourceAudioIncluded: project.includeSourceAudio && (project.sourceAudioVolumes?.[clip.id] ?? 1) > 0,
      sourceAudioVolume: project.sourceAudioVolumes?.[clip.id] ?? 1 });
  }
  const audio = [];
  for (const track of project.includeAudio ? project.audioTracks : []) {
    const provenance = withStudioMediaSourceHash(track.provenance, await hash(track.blob));
    audio.push({ id: track.id, name: track.name, originalBytes: track.blob.size, provenance, timelineStartSec: track.timelineStartSec,
      sourceStartSec: track.sourceStartSec, sourceEndSec: track.sourceEndSec, volume: track.volume, audible: track.volume > 0 });
  }
  const aiGeneratedContentIncluded = hasStudioAiMedia([...clips.map((clip) => clip.provenance), ...audio.filter((track) => track.audible).map((track) => track.provenance)]);
  const outputSha256 = await hash(output); assertGeneratedVideoActive(signal);
  return {
    schemaVersion: 1 as const, recordType: "toonstudio-unsigned-media-disclosure" as const, exportedAtIso: new Date().toISOString(),
    output: { sha256: outputSha256, mimeType: output.type, bytes: output.size, ...generatedVideoOutputFrame(composition.outputSettings), durationSec: composition.outputDurationSec, framesPerSecond: 24 },
    aiGeneratedContentIncluded, visibleLabel: aiGeneratedContentIncluded ? STUDIO_AI_DISCLOSURE_LABEL : null,
    verification: { authenticatedSignature: false as const, c2paSignatureStatus: "not-verified" as const, synthIdStatus: "not-verified" as const, derivedWatermarkPreservation: "not-guaranteed" as const },
    clips, audio, captions: project.captions,
    note: "원본 해시는 파일 일치 확인용입니다. 생성 이력은 앱 기록이며 콘텐츠의 진위·권리·제작자 신원을 인증하지 않습니다. 출처 미확인 파일을 사람이 제작했다고 추정하지 않습니다.",
  };
}
export type GeneratedVideoDisclosure = Awaited<ReturnType<typeof createGeneratedVideoDisclosure>>;

export function downloadGeneratedVideoDisclosure(value: GeneratedVideoDisclosure): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = "toonstudio-video-disclosure.json";
  document.body.append(anchor);
  try { anchor.click(); }
  finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}
