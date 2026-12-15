import { z } from "zod";
import { validatePersonalInferenceJob, type PersonalInferenceJob } from "../../ai/personal-inference-client";
import { storyInferenceRequestSchema } from "../../ai/personal-story-inference-contract";
import { withPlanningDocument } from "../studio-planning-document-store";

const receiptSchema = z.object({ version: z.literal(1), id: z.string().uuid(), scope: z.string().regex(/^[a-f0-9]{64}$/u), projectId: z.string().min(1).max(256), createdAtIso: z.string().datetime(), inputKey: z.string().regex(/^[a-f0-9]{64}$/u),
  targets: z.array(z.object({ id: z.string(), targetId: z.string().min(1).max(256), kind: z.enum(["asset", "cut"]) }).strict()).min(1).max(48),
  request: storyInferenceRequestSchema, submission: z.enum(["prepared", "rejected", "accepted"]), job: z.unknown().transform((value) => value === null ? null : validatePersonalInferenceJob(value)), applied: z.boolean(),
}).strict().superRefine((receipt, context) => {
  if (receipt.targets.length !== receipt.request.items.length || receipt.targets.some((target, index) => target.id !== receipt.request.items[index]?.id || target.kind !== receipt.request.items[index]?.kind) || new Set(receipt.targets.map((target) => `${target.kind}/${target.targetId}`)).size !== receipt.targets.length || receipt.job && receipt.job.mode !== "storyboard-images") context.addIssue({ code: "custom", message: "생성 작업의 대상 정보가 달라요." });
});
export type StoryDurableReceipt = z.infer<typeof receiptSchema>;
export interface StoryDurableStorage { read(): Promise<StoryDurableReceipt[]>; write(receipt: StoryDurableReceipt): Promise<StoryDurableReceipt[]>; remove(id: string): Promise<StoryDurableReceipt[]> }
function parse(raw: string | null, scope: string, projectId: string): StoryDurableReceipt[] {
  if (!raw) return [];
  if (raw.length > 4 * 1024 * 1024) throw new Error("저장된 생성 작업 기록이 너무 커요. 원본 기록을 보존하고 읽기를 중단했어요.");
  const receipts = z.array(receiptSchema).max(20).parse(JSON.parse(raw));
  if (new Set(receipts.map((receipt) => receipt.id)).size !== receipts.length || receipts.some((receipt) => receipt.scope !== scope || receipt.projectId !== projectId)) throw new Error("현재 계정과 프로젝트의 생성 기록이 아니에요.");
  return receipts;
}
export function createStoryDurableStorage(scope: string, projectId: string): StoryDurableStorage {
  const key = `story-image-requests:${scope}:${encodeURIComponent(projectId)}`;
  async function mutate(update: (current: StoryDurableReceipt[]) => StoryDurableReceipt[]) {
    return withPlanningDocument("studio-plotr-workbenches", key, async (store, raw) => {
      const next = update(parse(raw, scope, projectId));
      const serialized = JSON.stringify(next);
      parse(serialized, scope, projectId);
      await store.set(key, serialized);
      if (await store.get(key) !== serialized) throw new Error("생성 작업 기록의 기기 저장을 확인하지 못했어요.");
      return next;
    });
  }
  return {
    read: () => withPlanningDocument("studio-plotr-workbenches", key, async (_store, raw) => parse(raw, scope, projectId)),
    write: (receipt) => mutate((current) => {
      const next = receiptSchema.parse(receipt);
      if (next.scope !== scope || next.projectId !== projectId) throw new Error("생성 기록의 계정 또는 프로젝트가 바뀌었어요.");
      if (!current.some((entry) => entry.id === next.id) && current.some(storyImageReceiptActive)) throw new Error("이 프로젝트에 확인 중인 생성 작업이 있어요. 기존 작업을 먼저 확인해 주세요.");
      return [...current.filter((entry) => entry.id !== next.id), next].sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    }),
    remove: (id) => mutate((current) => { if (current.some((entry) => entry.id === id && storyImageReceiptActive(entry))) throw new Error("진행 중이거나 결과가 미확인인 기록은 먼저 서버에서 확인해 주세요."); return current.filter((entry) => entry.id !== id); }),
  };
}
export function storyImageJobActive(job: PersonalInferenceJob | null): boolean { return !job || job.state === "queued" || job.state === "running"; }

export function storyImageReceiptActive(receipt: StoryDurableReceipt): boolean { return receipt.submission !== "rejected" && storyImageJobActive(receipt.job); }
