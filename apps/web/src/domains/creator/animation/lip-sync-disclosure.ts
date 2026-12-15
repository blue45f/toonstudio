import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { hasStudioAiMedia, studioMediaBlobSha256, withStudioMediaSourceHash, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import { decodeStoryOriginalRaster } from "../planning/story-beats/story-source-archive";
import { assertLipSyncActive } from "./lip-sync-audio";
import { lipSyncMouthShape, lipSyncOutputSize, sampleLipSyncViseme,
  type LipSyncAudio, type LipSyncMouthImages, type LipSyncMouthPlacement, type LipSyncMouthShape, type LipSyncPlan, type LipSyncRaster } from "./lip-sync-model";

/** 래스터 바이트와 이력을 연결한다. 출처가 없다는 이유로 AI 또는 사람 제작으로 추정하지 않는다. */
export function lipSyncRasterProvenance(source: LipSyncRaster): StudioMediaProvenance {
  const { bytes } = decodeStoryOriginalRaster(source.dataUrl);
  return Object.freeze(withStudioMediaSourceHash(source.provenance, sha256HexPortable(bytes)));
}

/** DSP 계획은 생성 방식이 아니라 실제 2D 편집 정보로 기록한다. 원본·결과 파일은 재인코딩하지 않는다. */
export async function createLipSyncDisclosure(input: {
  readonly base: LipSyncRaster; readonly mouths: LipSyncMouthImages; readonly audio: LipSyncAudio;
  readonly plan: LipSyncPlan; readonly placement: LipSyncMouthPlacement; readonly output: Blob;
  readonly signal?: AbortSignal;
}) {
  const { signal } = input; assertLipSyncActive(signal);
  const describe = (image: LipSyncRaster) => ({ width: image.width, height: image.height, provenance: lipSyncRasterProvenance(image) });
  const base = describe(input.base); const used = new Set<LipSyncMouthShape>();
  for (let index = 0; index < input.plan.track.frameCount; index++) {
    const shape = lipSyncMouthShape(sampleLipSyncViseme(input.plan, index / input.plan.fps));
    used.add(input.mouths[shape] ? shape : "open");
  }
  const mouths = (["closed", "open", "wide", "round"] as const).flatMap(shape => {
    const image = input.mouths[shape]; return image ? [{ shape, used: used.has(shape), ...describe(image) }] : [];
  });
  const placement = { ...input.placement };
  const plan = { fps: input.plan.fps, sourceAudioDurationSec: input.plan.durationSec,
    corrections: input.plan.corrections.map(value => ({ ...value })),
    track: { ...input.plan.track, frames: input.plan.track.frames.map(value => ({ ...value })), keyframes: input.plan.track.keyframes.map(value => ({ ...value })) } };
  const outputSize = lipSyncOutputSize(input.base);
  const audio = { name: input.audio.name, mimeType: input.audio.blob.type, bytes: input.audio.blob.size,
    sha256: await studioMediaBlobSha256(input.audio.blob, signal), origin: "unknown" as const };
  const output = { mimeType: input.output.type, bytes: input.output.size, ...outputSize,
    sha256: await studioMediaBlobSha256(input.output, signal) };
  const aiGeneratedContentIncluded = hasStudioAiMedia([base.provenance, ...mouths.filter(value => value.used).map(value => value.provenance)]);
  assertLipSyncActive(signal);
  return { schemaVersion: 1 as const, recordType: "toonstudio-unsigned-lip-sync-disclosure" as const,
    method: "on-device-2d-audio-compositing" as const, exportedAtIso: new Date().toISOString(),
    base, mouths, audio, plan, placement, output, aiGeneratedContentIncluded,
    visibleLabel: aiGeneratedContentIncluded ? "AI GENERATED" : null,
    verification: { authenticatedSignature: false as const, c2paSignatureStatus: "not-verified" as const, synthIdStatus: "not-verified" as const, derivedWatermarkPreservation: "not-guaranteed" as const },
    note: "AI 표시는 실제 사용한 그림의 알려진 생성 이력입니다. 입모양은 기기에서 오디오를 분석해 2D 합성한 결과이며 원본 해시는 바이트 일치 확인용입니다. 이 JSON은 생성 이력·신원·권리를 인증하는 서명이 아닙니다.",
  };
}
export type LipSyncDisclosure = Awaited<ReturnType<typeof createLipSyncDisclosure>>;

export function downloadLipSyncDisclosure(value: LipSyncDisclosure, projectId: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a"); anchor.href = url;
  anchor.download = `${projectId.replace(/[^A-Za-z0-9_-]/gu, "_").slice(0, 60) || "story"}-lip-sync-disclosure.json`;
  document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}
