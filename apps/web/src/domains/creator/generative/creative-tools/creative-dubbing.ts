import { z } from "zod";
import { assertGenerativeAiOn, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";

import { CREATIVE_INPUT_LIMITS, creativeReferenceBlob, readCreativeReference } from "./creative-input";
import type { CreativeProviderDependencies, CreativeReference } from "./creative-provider-schema";
import { assertCreativeActive, creativeBoundedBytes, creativeQueueJson, safeCreativeArtifactUrl } from "./creative-provider-transport";

const QUEUE = "https://queue.fal.run/";
const MODELS = { transcribe: "fal-ai/wizper", synthesize: "fal-ai/minimax/speech-2.8-turbo" } as const;
const NAMESPACE = "studio-creative-dubbing";
export const DUBBING_LANGUAGES = ["Korean", "English", "Japanese", "Chinese", "Spanish", "French", "German", "Portuguese", "Italian"] as const;
export type DubbingLanguage = typeof DUBBING_LANGUAGES[number];
export const DUBBING_SCRIPT_LIMIT = 2000;
const script = z.string().trim().min(1).max(DUBBING_SCRIPT_LIMIT);
const requestId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const receiptSchema = z.object({
  nonce: z.string().uuid(),
  kind: z.enum(["transcribe", "synthesize"]),
  startedAt: z.number().int().positive(),
  id: requestId.nullable(),
}).strict();
export type DubbingReceipt = z.infer<typeof receiptSchema>;
export interface DubbingSlot {
  read(): Promise<string | null>;
  swap(expected: string | null, next: string | null): Promise<boolean>;
}
type DubbingRequest = {
  readonly confirmed: boolean;
} & (
  | { readonly kind: "transcribe"; readonly audio: CreativeReference }
  | { readonly kind: "synthesize"; readonly text: string; readonly language: DubbingLanguage; readonly speed: number; readonly pitch: number }
);
interface DubbingDependencies extends CreativeProviderDependencies {
  readonly current: () => boolean;
}

function active(deps: DubbingDependencies) {
  assertCreativeActive(deps.signal);
  if (!deps.current()) throw new DOMException("Session changed", "AbortError");
}

/** SQLite에는 키, 음성, 대본을 쓰지 않고 계정·키·프로젝트별 미회수 접수증 하나만 둔다. */
export async function openDubbingSlot(scope: string, projectId: string): Promise<DubbingSlot> {
  if (!scope || !projectId) throw new Error("Missing scope");
  const key = sha256HexPortable(new TextEncoder().encode(JSON.stringify([scope, projectId])));
  const runtime = await import("../../workspace/local-database-runtime");
  await runtime.resetFailedStudioLocalDatabaseOwnership();
  const { requireStudioAtomicKeyValueDatabase } = await import("../../storage/studio-local-conditional-writes");
  const database = requireStudioAtomicKeyValueDatabase(await runtime.acquireStudioLocalDatabase());
  return {
    read: () => database.kvGet(NAMESPACE, key),
    swap: (expected, next) => database.kvCompareAndSet(NAMESPACE, key, expected, next),
  };
}

export async function readDubbingReceipt(slot: DubbingSlot): Promise<DubbingReceipt | null> {
  const raw = await slot.read();
  if (raw === null) return null;
  if (raw.length > 512) throw new Error("Invalid receipt");
  return receiptSchema.parse(JSON.parse(raw));
}

async function commit(slot: DubbingSlot, previous: DubbingReceipt | null, next: DubbingReceipt | null) {
  const before = previous ? JSON.stringify(previous) : null;
  const after = next ? JSON.stringify(next) : null;
  if (!await slot.swap(before, after)) throw new Error("Dubbing receipt changed");
}

export function clearDubbingReceipt(slot: DubbingSlot, receipt: DubbingReceipt) {
  return commit(slot, receipt, null);
}

export async function attachDubbingId(slot: DubbingSlot, receipt: DubbingReceipt, id: string): Promise<DubbingReceipt> {
  if (receipt.id) throw new Error("Request already assigned");
  const next = { ...receipt, id: requestId.parse(id) };
  await commit(slot, receipt, next);
  return next;
}

function requestBody(request: DubbingRequest) {
  if (request.kind === "transcribe") {
    const { audio } = request;
    if (audio.kind !== "audio" || !audio.durationSec || !Number.isFinite(audio.durationSec)
      || audio.durationSec <= 0 || audio.durationSec > CREATIVE_INPUT_LIMITS.maxDurationSec) throw new Error("Audio required");
    creativeReferenceBlob(audio);
    return { audio_url: audio.dataUrl, task: "transcribe", language: null };
  }
  return {
    prompt: script.parse(request.text),
    language_boost: z.enum(DUBBING_LANGUAGES).parse(request.language),
    voice_setting: { speed: z.number().min(0.5).max(2).parse(request.speed), pitch: z.number().int().min(-12).max(12).parse(request.pitch) },
    audio_setting: { format: "mp3" },
    output_format: "url",
    enable_safety_checker: true,
  };
}

/** POST 전에 원자적으로 예약한다. 전송 중 끊기면 공급자 확인 전까지 같은 슬롯에서 재접수를 막는다. */
export async function submitDubbingJob(request: DubbingRequest, key: string, slot: DubbingSlot, deps: DubbingDependencies) {
  active(deps);
  // 받아쓰기는 소리를 읽는 일이라 생성형 AI를 꺼도 접수한다.
  const assertAllowed = () => { if (request.kind === "synthesize") assertGenerativeAiOn(); };
  assertAllowed();
  if (!request.confirmed || !key.trim() || key.length > 8192 || /[\r\n]/u.test(key)) throw new Error("Consent and personal key required");
  const body = requestBody(request);
  const receipt: DubbingReceipt = { nonce: crypto.randomUUID(), kind: request.kind, startedAt: Date.now(), id: null };
  await commit(slot, null, receipt);
  try { active(deps); assertAllowed(); }
  catch (error) { await clearDubbingReceipt(slot, receipt); throw error; }
  const response = await creativeQueueJson(QUEUE + MODELS[request.kind], key, deps, "POST", body).catch(async (error: unknown) => {
    // 꺼 두어서 막힌 요청은 나가지 않았으니 확인할 접수도 없다.
    if (isGenerativeAiOffError(error)) await clearDubbingReceipt(slot, receipt);
    throw error;
  });
  const { request_id } = z.object({ request_id: requestId }).parse(response.value);
  return attachDubbingId(slot, receipt, request_id);
}

const statusSchema = z.object({
  request_id: requestId,
  status: z.enum(["IN_QUEUE", "IN_PROGRESS", "COMPLETED"]),
  error: z.string().max(8192).nullish(),
  error_type: z.string().max(160).nullish(),
});
const audioSchema = z.object({ audio: z.object({
  url: z.string().max(8192).refine(safeCreativeArtifactUrl),
  file_size: z.number().int().positive().max(CREATIVE_INPUT_LIMITS.audioBytes).nullish(),
  content_type: z.string().max(128).nullish(),
}) });
function isMp3(mime: string | undefined | null) {
  return !mime || ["audio/mpeg", "audio/mp3", "application/octet-stream"].includes(mime.split(";")[0]?.trim().toLowerCase() ?? "");
}
async function getAudio(value: unknown, deps: DubbingDependencies) {
  const { audio } = audioSchema.parse(value);
  if (!isMp3(audio.content_type)) throw new Error("Unexpected audio MIME");
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(60_000)]);
  const response = await (deps.fetch ?? fetch)(audio.url, { signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  if (!isMp3(response.headers.get("content-type"))) {
    await response.body?.cancel();
    throw new Error("Unexpected audio response");
  }
  const bytes = await creativeBoundedBytes(response, CREATIVE_INPUT_LIMITS.audioBytes, signal);
  if (audio.file_size != null && bytes.byteLength !== audio.file_size) throw new Error("Audio size mismatch");
  active(deps);
  const file = new File([bytes], "ai-voice.mp3", { type: "audio/mpeg" });
  const reference = await readCreativeReference(file, "source", deps.signal);
  active(deps);
  if (reference.kind !== "audio") throw new Error("Audio required");
  return reference;
}

export type DubbingResult =
  | { state: "pending" | "failed" }
  | { state: "transcribed"; text: string }
  | { state: "synthesized"; audio: CreativeReference };

/** 상태·결과는 고정된 큐 주소에서만 조회한다. 결과 파일 호스트에는 키를 보내지 않는다. */
export async function pollDubbingJob(receipt: DubbingReceipt, key: string, deps: DubbingDependencies): Promise<DubbingResult> {
  active(deps);
  const id = requestId.parse(receipt.id);
  const app = MODELS[receipt.kind].split("/").slice(0, 2).join("/");
  const url = QUEUE + app + "/requests/" + id;
  const status = statusSchema.parse((await creativeQueueJson(url + "/status", key, deps)).value);
  active(deps);
  if (status.request_id !== id) throw new Error("Mismatched request ID");
  if (status.status !== "COMPLETED") return { state: "pending" };
  if (status.error || status.error_type) return { state: "failed" };
  const { value } = await creativeQueueJson(url, key, deps);
  active(deps);
  if (receipt.kind === "transcribe") {
    const { text } = z.object({ text: z.string().trim().min(1).max(16_000) }).parse(value);
    return { state: "transcribed", text };
  }
  return { state: "synthesized", audio: await getAudio(value, deps) };
}
