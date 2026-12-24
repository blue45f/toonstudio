import { assertGenerativeAiOn, isGenerativeAiOffError } from "@/shared/ai/generative-ai-switch";

import {
  cancelPersonalInferenceJob, downloadPersonalInferenceArtifact, lookupPersonalInferenceJob,
  personalInferenceCapabilities, PersonalInferenceError, submitPersonalInferenceJob, validatePersonalInferenceJob,
  type PersonalInferenceJob,
} from "../ai/personal-inference-client";
import { parsePromoProject, type PromoProject } from "./promo-model";
import {
  promoGeneratedProject, promoImageRequest, promoImageScenes, promoJobActive, promoJobArtifact, promoJobComplete,
  PromoJobError, verifyPromoImageBytes, verifyPromoImageManifest, type PromoJobReceipt,
} from "./promo-image-job-contract";
import { promoBytesHash, promoProjectBytes, type PromoJobStorage } from "./promo-image-job-storage";

export const promoImageJobClient = {
  capabilities: personalInferenceCapabilities, submit: submitPersonalInferenceJob, lookup: lookupPersonalInferenceJob,
  cancel: cancelPersonalInferenceJob, download: downloadPersonalInferenceArtifact, verifyImage: verifyPromoImageBytes,
};
interface ManagerOptions {
  readonly scope: string;
  readonly storage: PromoJobStorage;
  readonly client?: typeof promoImageJobClient;
  /** 사용자 동작 하나에 묶인 원고·계정·런타임 세션. 변경 후 되돌아와도 이전 작업은 승인하지 않는다. */
  readonly current: () => boolean;
  readonly signal: AbortSignal;
  readonly onSaved?: (rows: PromoJobReceipt[]) => void;
}
function jobFor(input: PersonalInferenceJob, existing?: PersonalInferenceJob | null): PersonalInferenceJob {
  const job = validatePersonalInferenceJob(input);
  if (job.mode !== "storyboard-images" || existing && job.id !== existing.id) throw new PromoJobError("result");
  return job;
}
function randomPromoImageSeed(): number {
  const values = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(values);
    // 균등한 31비트에서 컷별 seed 증가를 위해 남겨 둔 상위 구간만 다시 뽑는다.
    const seed = (values[0] ?? 0) >>> 1;
    if (seed < 2_147_483_600) return seed;
  }
}
export function createPromoImageJobManager({ scope, storage, client = promoImageJobClient, current, signal, onSaved }: ManagerOptions) {
  function guard() { signal.throwIfAborted(); if (!current()) throw new PromoJobError("changed"); }
  async function read() { guard(); const rows = await storage.read(signal); guard(); onSaved?.(rows); return rows; }
  async function find(receipt: PromoJobReceipt) {
    const value = (await read()).find((row) => row.id === receipt.id);
    if (!value || value.scope !== scope || value.revision !== receipt.revision) throw new PromoJobError("conflict");
    return value;
  }
  async function save(before: PromoJobReceipt | null, next: PromoJobReceipt) {
    guard(); const rows = await storage.commit(before, next, signal); guard(); onSaved?.(rows);
    const saved = rows.find((row) => row.id === next.id); if (!saved) throw new PromoJobError("storage");
    return saved;
  }
  async function submitPrepared(entry: PromoJobReceipt) {
    guard();
    let result: PersonalInferenceJob;
    try { assertGenerativeAiOn(); result = await client.submit(entry.request, entry.id, signal, scope); }
    catch (cause) {
      guard();
      // 꺼 두어서 보내지 않은 요청이다. «준비» 상태로 두면 확인할 것이 없는데도 새 작업을 막는다.
      if (isGenerativeAiOffError(cause)) { await save(entry, { ...entry, submission: "rejected" }); throw cause; }
      if (cause instanceof PersonalInferenceError && cause.admissionRejected) {
        await save(entry, { ...entry, submission: "rejected" }); throw new PromoJobError("runtime", { cause });
      }
      // 연결 단절은 미접수가 아니다. 정확한 요청·키를 유지하고 사용자의 GET 확인을 기다린다.
      throw new PromoJobError("unknown", { cause });
    }
    guard();
    return save(entry, { ...entry, submission: "accepted", job: jobFor(result) });
  }
  async function submit(project: PromoProject, text: string, consent: boolean) {
    guard(); assertGenerativeAiOn(); if (!consent) throw new PromoJobError("consent");
    const existing = await read(); if (existing.some(promoJobActive)) throw new PromoJobError("blocked");
    const original = parsePromoProject(project); const scenes = promoImageScenes(text, original);
    const request = promoImageRequest(original, scenes, randomPromoImageSeed());
    const capabilities = await client.capabilities(signal, scope); guard();
    if (!capabilities.enabled || !capabilities.engines["storyboard-images"]?.configured) throw new PromoJobError("runtime");
    const source = await storage.stage(promoProjectBytes(original), "application/json", signal); guard();
    const prepared: PromoJobReceipt = {
      version: 1, id: crypto.randomUUID(), scope, revision: crypto.randomUUID(), pin: crypto.randomUUID(), createdAt: new Date().toISOString(), title: original.title,
      project: source, scenes, request, submission: "prepared", job: null, files: [],
    };
    // 검증한 복구 스냅샷과 요청 본문·키의 원자적 저장이 완료되기 전에는 생성 POST가 없다.
    await storage.project(prepared, signal); guard(); assertGenerativeAiOn();
    return submitPrepared(await save(null, prepared));
  }
  async function refresh(receipt: PromoJobReceipt) {
    const saved = await find(receipt);
    if (saved.job && !promoJobActive(saved)) return saved;
    const found = await client.lookup(saved.id, signal, scope); guard();
    if (!found) throw new PromoJobError("missing");
    return save(saved, { ...saved, submission: "accepted", job: jobFor(found, saved.job) });
  }
  async function park(receipt: PromoJobReceipt) {
    const saved = await find(receipt);
    if (saved.job || saved.submission !== "prepared") throw new PromoJobError("blocked");
    // GET 장애는 보류 근거가 아니다. 명시적으로 job:null을 받았을 때만 키를 남기고 새 작업 잠금을 해제한다.
    const found = await client.lookup(saved.id, signal, scope); guard();
    return found ? save(saved, { ...saved, submission: "accepted", job: jobFor(found) })
      : save(saved, { ...saved, submission: "parked" });
  }
  async function retry(receipt: PromoJobReceipt, consent: boolean) {
    if (!consent) throw new PromoJobError("consent");
    const saved = await find(receipt);
    if (saved.job) throw new PromoJobError("blocked");
    await storage.project(saved, signal); guard();
    const found = await client.lookup(saved.id, signal, scope); guard();
    if (found) return save(saved, { ...saved, submission: "accepted", job: jobFor(found) });
    assertGenerativeAiOn();
    // 사용자 명시 재전송만, 저장된 payload/key 그대로. 다른 탭의 변경은 원자적 비교에서 거절한다.
    return submitPrepared(await save(saved, { ...saved, submission: "prepared" }));
  }
  async function cancel(receipt: PromoJobReceipt) {
    const saved = await find(receipt); if (!promoJobActive(saved)) throw new PromoJobError("blocked");
    const found = await client.lookup(saved.id, signal, scope); guard(); if (!found) throw new PromoJobError("missing");
    const currentJob = jobFor(found, saved.job);
    const result = ["queued", "running"].includes(currentJob.state)
      ? jobFor(await client.cancel(currentJob.id, scope, signal), currentJob) : currentJob;
    guard();
    return save(saved, { ...saved, submission: "accepted", job: result });
  }
  async function collect(receipt: PromoJobReceipt) {
    let saved = await find(receipt);
    const job = saved.job;
    if (!job || job.state !== "succeeded") throw new PromoJobError("blocked");
    await storage.project(saved, signal); guard();
    // 원본 하나씩 검증·고정·저장한다. 중단 후 재개하면 앞에서 확정한 파일은 다시 받지 않는다.
    for (let index = 0; index <= saved.scenes.length; index += 1) {
      guard();
      const artifact = promoJobArtifact(job, index);
      const retained = saved.files[index];
      let data: Uint8Array;
      if (retained) data = await storage.bytes(retained.asset, signal);
      else {
        const blob = await client.download(job, artifact, signal, () => {}, scope); guard();
        if (blob.size !== artifact.bytes || blob.type !== artifact.mime) throw new PromoJobError("result");
        data = new Uint8Array(await blob.arrayBuffer()); guard();
        if (await promoBytesHash(data) !== "sha256:" + artifact.sha256) throw new PromoJobError("result");
      }
      guard();
      if (!index) verifyPromoImageManifest(saved, data);
      else {
        const item = saved.request.items[index - 1]; if (!item) throw new PromoJobError("result");
        await client.verifyImage(data, item.width, item.height, signal); guard();
      }
      if (!retained) {
        const asset = await storage.stage(data, index ? "image/png" : "application/json", signal, "sha256:" + artifact.sha256);
        saved = await save(saved, { ...saved, files: [...saved.files, { name: artifact.name, asset }] });
      }
    }
    return saved;
  }
  async function preview(receipt: PromoJobReceipt, currentProject: PromoProject, kind: "source" | "generated") {
    const saved = await find(receipt);
    const base = await storage.project(saved, signal); guard();
    if (kind === "source") return base;
    if (!promoJobComplete(saved)) throw new PromoJobError("blocked");
    if (await promoBytesHash(promoProjectBytes(currentProject)) !== saved.project.hash) throw new PromoJobError("changed");
    const images: Uint8Array[] = [];
    for (const [index, file] of saved.files.entries()) {
      guard();
      const data = await storage.bytes(file.asset, signal); guard();
      if (!index) verifyPromoImageManifest(saved, data);
      else {
        const item = saved.request.items[index - 1]; if (!item) throw new PromoJobError("result");
        await client.verifyImage(data, item.width, item.height, signal); guard();
        images.push(data);
      }
    }
    guard();
    return promoGeneratedProject(currentProject, saved, images);
  }
  async function forget(receipt: PromoJobReceipt) {
    const saved = await find(receipt);
    if (promoJobActive(saved)) throw new PromoJobError("blocked");
    const rows = await storage.commit(saved, null, signal); guard(); onSaved?.(rows);
  }
  return { read, submit, refresh, park, retry, cancel, collect, preview, forget, find };
}
