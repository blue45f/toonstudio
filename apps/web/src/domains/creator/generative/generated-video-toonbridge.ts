import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { StudioToonBridgeClient, loadStudioToonBridgeSettings } from "../toolchain/studio-toonbridge-client";
import { createStudioProductionJob, type StudioProductionJob } from "../toolchain/studio-production-jobs";
import { GENERATED_VIDEO_LIMITS } from "./generated-video-edit";
import { assertGeneratedVideoActive, generatedVideoDelay } from "./generated-video-media";
import { inspectGeneratedVideoSourceAudio } from "./generated-video-source-audio";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.toonbridge", ko, en);
type Client = Pick<StudioToonBridgeClient, "tools" | "createJob" | "uploadInput" | "startJob" | "getJob" | "cancelJob" | "downloadOutput">;
export interface GeneratedVideoToonBridgeDependencies { readonly client?: Client; readonly now?: () => number; readonly delay?: typeof generatedVideoDelay; readonly decode?: (blob: Blob, signal: AbortSignal) => Promise<number> }
function identity(job: StudioProductionJob, expected: StudioProductionJob, remoteId?: string, uploaded = false): void {
  const input = job.inputs[0]; const original = expected.inputs[0];
  // 실제 ToonBridge는 create마다 새 server ID를 발급한다. 요청별 고유 input ID와 원본 명세로 최초 응답을 연결한다.
  if (job.remoteId !== job.id || (remoteId !== undefined && job.id !== remoteId) || job.toolId !== expected.toolId || job.operationId !== expected.operationId || job.projectId !== expected.projectId || job.profile !== expected.profile
    || job.inputs.length !== 1 || !input || !original || input.id !== original.id || input.name !== original.name || input.mime !== original.mime || input.bytes !== original.bytes || input.sha256 !== original.sha256 || (uploaded && !input.uploaded)) throw new Error(t("실행기의 작업 응답이 현재 영상과 일치하지 않아요.", "The runner job response does not match this video."));
}
async function digest(bytes: ArrayBuffer): Promise<string> {
  return `sha256:${Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
async function decodeAudio(blob: Blob, signal: AbortSignal): Promise<number> {
  assertGeneratedVideoActive(signal);
  const context = new AudioContext({ sampleRate: 48000 });
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer()); assertGeneratedVideoActive(signal);
    if (!decoded.length || decoded.numberOfChannels !== 2 || decoded.sampleRate !== 48000) throw new Error(t("변환 결과의 실제 오디오 형식이 일치하지 않아요.", "The converted audio format does not match."));
    return decoded.duration;
  } finally { if (context.state !== "closed") await context.close(); }
}

/** 명시적으로 선택한 기존 실행기만 사용한다. PCM 중간 파일은 다운로드하지 않고 실제 FFmpeg AAC 결과를 검증한다. */
export async function transcodeGeneratedVideoToonBridge(input: Blob, projectId: string, requestedSignal: AbortSignal, onProgress: (ratio: number) => void,
  dependencies: GeneratedVideoToonBridgeDependencies = {},
): Promise<Blob> {
  const signal = AbortSignal.any([requestedSignal, AbortSignal.timeout(5 * 60 * 1000)]);
  assertGeneratedVideoActive(signal);
  if (!input.size || input.size > GENERATED_VIDEO_LIMITS.maxOutputBytes || input.type !== "video/mp4") throw new Error(t("변환할 편집 영상 파일을 확인해 주세요.", "Check the edited video to convert."));
  const settings = dependencies.client ? null : loadStudioToonBridgeSettings();
  if (!dependencies.client && !settings) throw new Error(t("ToonBridge 연결이 없어요. 제작 도구에서 실행기와 FFmpeg를 연결한 뒤 다시 내보내 주세요.", "ToonBridge is not connected. Connect the runner and FFmpeg in production tools, then export again."));
  const client = dependencies.client ?? (settings ? new StudioToonBridgeClient(settings) : null);
  if (!client) throw new Error(t("실행기 연결을 읽지 못했어요.", "Could not read the runner connection."));
  const inputBytes = await input.arrayBuffer(); assertGeneratedVideoActive(signal);
  const limits = { maxBytes: GENERATED_VIDEO_LIMITS.maxOutputBytes, maxDurationSec: GENERATED_VIDEO_LIMITS.maxOutputSeconds };
  const original = inspectGeneratedVideoSourceAudio(new Uint8Array(inputBytes), "video/mp4", limits);
  if (original.codec !== "pcm") throw new Error(t("무손실 PCM 중간 오디오가 필요해요.", "A lossless PCM audio intermediate is required."));
  const sha256 = await digest(inputBytes); assertGeneratedVideoActive(signal);
  const tool = (await client.tools(signal)).find((item) => item.toolId === "ffmpeg"); assertGeneratedVideoActive(signal);
  if (!tool || tool.state !== "available" || !tool.executable) throw new Error(t("연결한 ToonBridge에서 FFmpeg를 실행할 수 없어요. 제작 도구의 연결 상태를 확인해 주세요.", "FFmpeg is unavailable on the connected ToonBridge. Check its production tool status."));
  const source = { id: `edited-${crypto.randomUUID()}`, name: "edited-video-pcm.mp4", mime: "video/mp4", bytes: input.size, sha256, uploaded: false };
  const request = createStudioProductionJob({ projectId, profile: "open", toolId: "ffmpeg", operationId: "encode-mp4", inputs: [source], options: {} });
  let remoteId: string | null = null; let finished = false;
  try {
    const created = await client.createJob(request, signal); identity(created, request); remoteId = created.remoteId ?? created.id; assertGeneratedVideoActive(signal);
    const uploaded = await client.uploadInput(remoteId, source, input, signal); identity(uploaded, request, remoteId, true); assertGeneratedVideoActive(signal);
    let job = await client.startJob(remoteId, signal); identity(job, request, remoteId, true); assertGeneratedVideoActive(signal);
    const clock = dependencies.now ?? Date.now; const deadline = clock() + 5 * 60 * 1000;
    while (job.status !== "completed") {
      assertGeneratedVideoActive(signal);
      if (job.status === "failed" || job.status === "cancelled") throw new Error(t("FFmpeg 변환이 완료되지 않았어요. 제작 도구의 작업 내역을 확인해 주세요.", "FFmpeg conversion did not complete. Check the production tool job history."));
      if (clock() >= deadline) throw new Error(t("FFmpeg 응답 시간이 초과됐어요. 제작 도구의 작업 내역을 확인해 주세요.", "FFmpeg timed out. Check the production tool job history."));
      onProgress(Math.min(0.9, job.progress.value * 0.9));
      await (dependencies.delay ?? generatedVideoDelay)(750, signal);
      job = await client.getJob(remoteId, signal); identity(job, request, remoteId, true);
    }
    const outputs = job.outputs.filter((item) => item.mime === "video/mp4" && /\.mp4$/iu.test(item.name)); const output = outputs[0];
    if (outputs.length !== 1 || !output || output.bytes <= 0 || output.bytes > GENERATED_VIDEO_LIMITS.maxOutputBytes || job.receipt?.toolId !== request.toolId || job.receipt.operationId !== request.operationId || !job.receipt.inputDigests.includes(sha256) || !job.receipt.outputDigests.includes(output.sha256)) throw new Error(t("실행기 출력 영수증과 원본 파일이 일치하지 않아요.", "The runner receipt does not match the input and output files."));
    const result = await client.downloadOutput(remoteId, output.id, signal, GENERATED_VIDEO_LIMITS.maxOutputBytes); assertGeneratedVideoActive(signal);
    if (result.size !== output.bytes || result.size > GENERATED_VIDEO_LIMITS.maxOutputBytes) throw new Error(t("변환 파일의 길이가 영수증과 달라요.", "The converted file size differs from its receipt."));
    const bytes = await result.arrayBuffer(); assertGeneratedVideoActive(signal);
    if (await digest(bytes) !== output.sha256) throw new Error(t("변환 파일의 원본 해시가 일치하지 않아요.", "The converted file hash does not match."));
    const audio = inspectGeneratedVideoSourceAudio(new Uint8Array(bytes), "video/mp4", limits);
    const tolerance = Math.max(audio.toleranceSec, original.toleranceSec);
    if (audio.codec !== "aac" || audio.sampleRate !== 48000 || audio.channels !== 2 || Math.abs(audio.timelineStartSec - original.timelineStartSec) > tolerance || Math.abs(audio.durationSec - original.durationSec) > tolerance) throw new Error(t("AAC 오디오 트랙이나 영상 편집 길이가 일치하지 않아요.", "The AAC audio track or edited duration does not match."));
    const blob = new Blob([bytes], { type: "video/mp4" }); const decodedDuration = await (dependencies.decode ?? decodeAudio)(blob, signal); assertGeneratedVideoActive(signal);
    // AAC 디코더가 마지막 패킷 padding을 노출하는 경우도 있으므로 컨테이너 길이와 구분한다.
    if (!Number.isFinite(decodedDuration) || decodedDuration < original.durationSec - 1 / 48000 || decodedDuration > original.durationSec + 1024 / 48000 + tolerance) throw new Error(t("실제로 해독한 AAC 길이가 편집 범위를 벗어났어요.", "The decoded AAC duration is outside the edited range."));
    finished = true; onProgress(1); return blob;
  } finally {
    if (!finished && remoteId) await client.cancelJob(remoteId, AbortSignal.timeout(5000)).catch(() => undefined);
  }
}
