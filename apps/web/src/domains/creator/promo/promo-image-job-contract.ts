import "../localization/creator-media-i18n";
import { z } from "zod";
import { storyInferenceRequestSchema, type StoryInferenceRequest } from "../ai/personal-story-inference-contract";
import { validatePersonalInferenceJob, type PersonalInferenceJob } from "../ai/personal-inference-client";
import { inspectStudioUploadSourceImage } from "../studio-upload-image-safety";
import { localPromoPlan, parsePromoProject, promoMaxPanels, type PromoPanel, type PromoProject } from "./promo-model";

export type PromoJobIssue = "plan" | "changed" | "storage" | "conflict" | "corrupt" | "consent" | "blocked" | "runtime" | "result" | "unknown" | "missing" | "failed" | "limit";
export class PromoJobError extends Error {
  constructor(readonly code: PromoJobIssue, options?: ErrorOptions) { super("creatorMedia.promoJob." + code, options); this.name = "PromoJobError"; }
}
export const PROMO_JOB_LIMITS = { jobs: 8, metadata: 1024 * 1024, project: 80_000_000, image: 4_499_970, manifest: 512 * 1024 } as const;
const checksum = z.string().regex(/^[a-f0-9]{64}$/u);
const uuid = z.string().uuid();
const scene = z.object({ description: z.string().trim().min(1).max(500), caption: z.string().trim().min(1).max(120) }).strict();
export type PromoImageScene = z.infer<typeof scene>;
const asset = z.object({ hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().positive().max(PROMO_JOB_LIMITS.project), mime: z.enum(["application/json", "image/png"]) }).strict();
export type PromoJobAsset = z.infer<typeof asset>;
const file = z.object({ name: z.string().regex(/^(?:storyboard-images\.json|cut-\d{3}\.png)$/u), asset }).strict();
const empty = z.array(z.never()).max(0);
const manifestSchema = z.object({
  version: z.literal(1), mode: z.literal("storyboard-images"), model: z.string().min(1).max(200), adapter: z.string().min(1).max(200),
  disclosure: z.string().max(1000), items: z.array(z.object({
    id: z.string().min(1).max(64), kind: z.literal("cut"), name: z.string().regex(/^cut-\d{3}\.png$/u),
    width: z.number().int().positive(), height: z.number().int().positive(), sha256: checksum, seed: z.number().int(),
    prompt: z.string().max(2000), references: empty,
  }).strict()).min(1).max(12),
}).strict();
const receiptSchema = z.object({
  version: z.literal(1), id: uuid, scope: checksum, revision: uuid, pin: uuid, createdAt: z.string().datetime(), title: z.string().max(80),
  project: asset, scenes: z.array(scene).min(1).max(12), request: storyInferenceRequestSchema,
  submission: z.enum(["prepared", "accepted", "rejected", "parked"]), job: z.unknown().transform((value) => value === null ? null : validatePersonalInferenceJob(value)),
  files: z.array(file).max(13),
}).strict();
export type PromoJobReceipt = z.infer<typeof receiptSchema>;

export function promoImageScenes(text: string, project: PromoProject): PromoImageScene[] {
  if (text.length > 7600) throw new PromoJobError("plan");
  const lines = text.split(/\r?\n/u).map((value) => value.trim()).filter(Boolean);
  const room = promoMaxPanels(project.seconds) - project.panels.length;
  if (!lines.length || lines.length > room) throw new PromoJobError("plan");
  return lines.map((line) => {
    const parts = line.split("|"); if (parts.length > 2) throw new PromoJobError("plan");
    const description = parts[0]?.trim() ?? ""; const caption = (parts[1] ?? description).trim();
    const parsed = scene.safeParse({ description, caption });
    if (!parsed.success) throw new PromoJobError("plan");
    return parsed.data;
  });
}

/** 로컬 원문에서 시작·중간·끝 문장을 고른다. 생성 전에 사용자가 직접 편집한다. */
export function promoSynopsisScenes(project: PromoProject): string {
  const room = promoMaxPanels(project.seconds) - project.panels.length;
  const sentences = project.synopsis.trim().replaceAll("|", " ").split(/(?:\r?\n|(?<=[.!?。！？])\s+)/u).map((line) => line.trim()).filter(Boolean);
  const count = Math.min(room, sentences.length, project.seconds === 10 ? 3 : project.seconds === 15 ? 4 : 6);
  if (count <= 0) throw new PromoJobError("plan");
  const excerpt = (value: string, max: number) => {
    if (value.length <= max) return value;
    let out = ""; for (const char of value) { if (out.length + char.length >= max) break; out += char; }
    return out.trimEnd() + "…";
  };
  return Array.from({ length: count }, (_, index) => {
    const value = sentences[Math.round(index * (sentences.length - 1) / Math.max(1, count - 1))] ?? "";
    return excerpt(value, 500) + " | " + excerpt(value, project.seconds === 10 ? 24 : 120);
  }).join("\n");
}

export function promoImageRequest(project: PromoProject, scenes: readonly PromoImageScene[], seed: number): StoryInferenceRequest {
  if (!scenes.length || scenes.length + project.panels.length > promoMaxPanels(project.seconds)) throw new PromoJobError("plan");
  const [width, height] = project.ratio === "9:16" ? [576, 1024] : project.ratio === "16:9" ? [1024, 576] : [896, 896];
  return storyInferenceRequestSchema.parse({
    mode: "storyboard-images", assets: [], seed, steps: 24, negativePrompt: "text, lettering, logo, watermark",
    items: scenes.map((item, index) => ({
      id: "promo-" + String(index).padStart(3, "0"), kind: "cut", references: [], width, height,
      prompt: "Original webtoon illustration, " + project.style + ". No lettering. Scene: " + scene.parse(item).description,
    })),
  });
}

export function promoJobActive(receipt: PromoJobReceipt): boolean {
  return receipt.submission !== "rejected" && receipt.submission !== "parked" && (!receipt.job || ["queued", "running"].includes(receipt.job.state));
}
export function promoJobComplete(receipt: PromoJobReceipt): boolean {
  return receipt.job?.state === "succeeded" && receipt.files.length === receipt.scenes.length + 1;
}
export function promoJobFileName(index: number): string { return index === 0 ? "storyboard-images.json" : "cut-" + String(index - 1).padStart(3, "0") + ".png"; }
export function promoJobArtifact(job: PersonalInferenceJob, index: number) {
  const name = promoJobFileName(index);
  const entry = job.artifacts.find((artifact) => artifact.name === name);
  if (!entry || entry.mime !== (index === 0 ? "application/json" : "image/png") || entry.bytes > (index === 0 ? PROMO_JOB_LIMITS.manifest : PROMO_JOB_LIMITS.image)) {
    throw new PromoJobError("result");
  }
  return entry;
}
export function parsePromoJobReceipt(input: unknown, scope: string): PromoJobReceipt {
  try {
    const record = receiptSchema.parse(input);
    if (record.scope !== scope || record.project.mime !== "application/json" || (record.submission === "accepted") !== Boolean(record.job)
      || record.request.assets.length || record.request.items.length !== record.scenes.length || record.request.items.some((item, index) =>
        item.kind !== "cut" || item.references.length || item.id !== "promo-" + String(index).padStart(3, "0"))
      || record.job && record.job.mode !== "storyboard-images" || record.files.length && record.job?.state !== "succeeded") throw new PromoJobError("corrupt");
    if (record.job?.state === "succeeded") {
      if (record.job.artifacts.length !== record.scenes.length + 1) throw new PromoJobError("corrupt");
      for (let index = 0; index <= record.scenes.length; index += 1) promoJobArtifact(record.job, index);
      for (const [index, saved] of record.files.entries()) {
        const expected = promoJobArtifact(record.job, index);
        if (saved.name !== expected.name || saved.asset.bytes !== expected.bytes || saved.asset.mime !== expected.mime
          || saved.asset.hash !== "sha256:" + expected.sha256) throw new PromoJobError("corrupt");
      }
    }
    return record;
  } catch (cause) { throw new PromoJobError("corrupt", { cause }); }
}
export function verifyPromoImageManifest(receipt: PromoJobReceipt, bytes: Uint8Array): void {
  try {
    if (!receipt.job || bytes.byteLength > PROMO_JOB_LIMITS.manifest) throw new PromoJobError("result");
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (manifest.items.length !== receipt.scenes.length) throw new PromoJobError("result");
    for (const [index, item] of manifest.items.entries()) {
      const source = receipt.request.items[index]; const artifact = promoJobArtifact(receipt.job, index + 1);
      if (!source || item.id !== source.id || item.name !== artifact.name || item.sha256 !== artifact.sha256
        || item.width !== source.width || item.height !== source.height || item.seed !== receipt.request.seed + index
        || item.prompt !== source.prompt || source.references.length) throw new PromoJobError("result");
    }
  } catch (cause) { throw new PromoJobError("result", { cause }); }
}
export async function verifyPromoImageBytes(bytes: Uint8Array, width: number, height: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const blob = new Blob([bytes.slice().buffer], { type: "image/png" });
  const parsed = await inspectStudioUploadSourceImage({ name: "scene.png", type: blob.type, size: blob.size, arrayBuffer: () => blob.arrayBuffer() }, 1_572_864);
  signal.throwIfAborted();
  if (parsed.width !== width || parsed.height !== height) throw new PromoJobError("result");
  const bitmap = await createImageBitmap(blob);
  try { signal.throwIfAborted(); if (bitmap.width !== width || bitmap.height !== height) throw new PromoJobError("result"); }
  finally { bitmap.close(); }
}
export function promoGeneratedProject(project: PromoProject, receipt: PromoJobReceipt, images: readonly Uint8Array[]): PromoProject {
  if (!promoJobComplete(receipt) || images.length !== receipt.scenes.length) throw new PromoJobError("result");
  const fresh = receipt.scenes.map((item, index): PromoPanel => {
    const bytes = images[index]; if (!bytes || bytes.byteLength > PROMO_JOB_LIMITS.image) throw new PromoJobError("result");
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    return { id: "promo-" + receipt.id + "-" + index, src: "data:image/png;base64," + btoa(binary), ...item, fit: "cover", motion: "still", weight: 1 };
  });
  const planned = localPromoPlan({ ...project, panels: fresh }, project.panels.length);
  const next = { ...project, panels: [...project.panels, ...planned] };
  parsePromoProject(next);
  return next;
}
