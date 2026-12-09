import { z } from "zod";

export const storyInferenceReferenceSchema = z.object({ source: z.enum(["upload", "generated"]), id: z.string().min(1).max(64), role: z.enum(["character", "location", "prop", "style", "method"]) }).strict();
export const storyInferenceItemSchema = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u), kind: z.enum(["asset", "cut"]), prompt: z.string().trim().min(1).max(2000), references: z.array(storyInferenceReferenceSchema).max(8), width: z.number().int().min(256).max(1536).multipleOf(64), height: z.number().int().min(256).max(1536).multipleOf(64) }).strict().refine((item) => item.width * item.height <= 1_572_864, "이미지 크기가 한도를 넘어요.");
export const storyInferenceRequestSchema = z.object({ mode: z.literal("storyboard-images"), assets: z.array(z.string().regex(/^[a-f0-9]{32}$/u)).max(32), items: z.array(storyInferenceItemSchema).min(1).max(48), seed: z.number().int().min(0).max(2 ** 31 - 49), steps: z.number().int().min(10).max(50), negativePrompt: z.string().max(2000) }).strict().superRefine((request, context) => {
  const ids = new Set<string>(); let assets = 0; let cuts = 0;
  if (new Set(request.assets).size !== request.assets.length) context.addIssue({ code: "custom", message: "중복 참조 업로드예요." });
  const earlier = new Set<string>();
  for (const item of request.items) {
    if (ids.has(item.id)) context.addIssue({ code: "custom", message: "중복 생성 대상이에요." });
    ids.add(item.id);
    if (item.kind === "asset") { assets += 1; if (cuts) context.addIssue({ code: "custom", message: "소재를 먼저 생성해야 해요." }); } else cuts += 1;
    const refs = new Set<string>();
    for (const ref of item.references) {
      const key = `${ref.source}/${ref.id}/${ref.role}`;
      if (refs.has(key) || (ref.source === "upload" ? !request.assets.includes(ref.id) : !earlier.has(ref.id))) context.addIssue({ code: "custom", message: "참조 관계를 확인하지 못했어요." });
      refs.add(key);
    }
    if (item.kind === "asset") earlier.add(item.id);
  }
  if (assets > 24 || cuts > 24) context.addIssue({ code: "custom", message: "한 번에 소재와 컷 각각 24개까지 생성해요." });
});
export type StoryInferenceRequest = z.infer<typeof storyInferenceRequestSchema>;
export type StoryInferenceItem = z.infer<typeof storyInferenceItemSchema>;
export type StoryInferenceReference = z.infer<typeof storyInferenceReferenceSchema>;
