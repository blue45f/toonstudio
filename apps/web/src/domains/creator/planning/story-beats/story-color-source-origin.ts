import { z } from "zod";
import { StudioBundleSourceCreditSchema } from "@toonstudio/contracts/studio-bundle-source-credit";
import { studioBundleSourceCreditProperties } from "../../catalog/studio-bundle-source-credit";
import type { StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import { storyImageText as t } from "./story-image-copy";

const rights = z.object({ sourceKind: z.enum(["local-upload", "ai-generated", "3d-generated", "imported", "unknown"]), sourceId: z.string().max(512).nullable(), licenseId: z.string().min(1).max(256), licenseLabel: z.string().max(512), licenseUrl: z.string().max(2048).url().refine(value => value.startsWith("https://")).nullable(), attributionRequired: z.boolean().nullable(), attributionText: z.string().max(4000), rightsConfirmed: z.boolean() }).strict();
export const storyColorSourceOriginSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("clipboard"), capturedAtIso: z.string().datetime() }).strict(),
  z.object({ kind: z.literal("device-asset"), assetId: z.string().min(1).max(256), contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), originalKind: z.string().max(256).nullable(), rights, bundleSourceCredit: StudioBundleSourceCreditSchema.optional() }).strict(),
]);
export type StoryColorSourceOrigin = z.infer<typeof storyColorSourceOriginSchema>;

/** 입력 방식은 바이트의 권리나 AI 이력을 추정하는 근거로 바꾸지 않는다. */
export function validateStoryColorSourceOrigin(source: { readonly sha256: string; readonly provenance?: StudioMediaProvenance; readonly origin?: StoryColorSourceOrigin }): void {
  if (source.provenance?.sourceSha256 !== undefined && source.provenance.sourceSha256 !== source.sha256) throw new Error(t("이미지의 실제 해시와 출처 기록이 달라요.", "The actual image hash differs from its provenance record."));
  if (!source.origin) return;
  const origin = storyColorSourceOriginSchema.parse(source.origin);
  if (origin.kind !== "device-asset") return;
  if (origin.contentHash !== "sha256:" + source.sha256) throw new Error(t("공용 에셋 출처와 실제 이미지 해시가 달라요.", "The shared asset origin does not match the actual image hash."));
  if ((origin.originalKind === "ai" || origin.rights.sourceKind === "ai-generated") && source.provenance?.origin !== "ai-generated") throw new Error(t("공용 에셋의 알려진 AI 출처를 누락할 수 없어요.", "The shared asset's known AI origin must be retained."));
  studioBundleSourceCreditProperties({ bundleSourceCredit: origin.bundleSourceCredit, contentHash: origin.contentHash, rights: origin.rights });
}
