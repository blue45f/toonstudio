import "./story-production-i18n";
import { z } from "zod";
import type { PlotrConsistencyAsset, PlotrDocumentState } from "./story-beat-types";
import { storyImageFingerprint } from "./story-image-generation";
import { translateNow as t } from "@/shared/lib/i18n";
import { requestStoryProductionJson } from "./story-production-request";

export const STORY_CHARACTER_GROUP_LIMITS = Object.freeze({ minMembers: 2, maxMembers: 12, maxAssets: 2_000 });
const memberSchema = z.object({ name: z.string().trim().min(1).max(80), visualNote: z.string().trim().min(1).max(2_000), costumeOrMaterial: z.string().trim().min(1).max(1_000) }).strict();
const responseSchema = z.object({ characters: z.array(memberSchema).min(2).max(12) }).strict();
export interface StoryCharacterGroupCandidate {
  readonly inputFingerprint: string;
  readonly requestedCount: number;
  readonly characters: readonly z.infer<typeof memberSchema>[];
}
function normalizedName(name: string): string { return name.normalize("NFKC").replace(/\s+/gu, " ").trim(); }
export function storyCharacterNameKey(name: string): string { return normalizedName(name).toLowerCase(); }
function assertCount(count: number): void {
  if (!Number.isSafeInteger(count) || count < 2 || count > 12) throw new Error(t("storyProduction.aCharacterGroupMustContainTwoTo12Members"));
}
export function storyCharacterGroupFingerprint(document: PlotrDocumentState): string {
  return storyImageFingerprint({ projectId: document.projectId, assets: document.assets.map(({ id, category, name }) => ({ id, category, name })) });
}
function assertNames(document: PlotrDocumentState, members: readonly z.infer<typeof memberSchema>[], count: number): void {
  assertCount(count);
  if (members.length !== count) throw new Error(t("storyProduction.theNumberOfCharacterCandidatesDiffersFromTheRequested"));
  if (document.assets.length + count > STORY_CHARACTER_GROUP_LIMITS.maxAssets) throw new Error(t("storyProduction.theGroupWouldExceedThe2000AssetLimit"));
  const names = new Set(document.assets.map((asset) => storyCharacterNameKey(asset.name)));
  for (const member of members) {
    const normalized = normalizedName(member.name);
    const key = storyCharacterNameKey(normalized);
    if (!key || normalized.length > 80 || /[\p{Cc}\p{Cf}]/u.test(normalized) || names.has(key)) throw new Error(t("storyProduction.aCharacterNameDuplicatesAnExistingAssetOrAnother"));
    names.add(key);
  }
}
export function parseStoryCharacterGroup(value: unknown, document: PlotrDocumentState, count: number): StoryCharacterGroupCandidate {
  const response = responseSchema.safeParse(value);
  if (!response.success) throw new Error(t("storyProduction.theCharacterCandidatesHaveAnInvalidFormat"));
  assertNames(document, response.data.characters, count);
  return { inputFingerprint: storyCharacterGroupFingerprint(document), requestedCount: count, characters: response.data.characters.map((member) => ({ ...member, name: normalizedName(member.name) })) };
}
export async function requestStoryCharacterGroup(document: PlotrDocumentState, description: string, count: number, signal: AbortSignal): Promise<StoryCharacterGroupCandidate> {
  assertCount(count);
  if (!description.trim() || description.length > 12_000) throw new Error(t("storyProduction.describeTheGroupInOneTo12000Characters"));
  if (document.assets.length + count > 2_000) throw new Error(t("storyProduction.theGroupWouldExceedThe2000AssetLimitDetail"));
  const response = await requestStoryProductionJson("단체 인물 설명을 개별 인물 소재 후보로 나눈다. 정확히 count명, 서로 다르며 기존 소재와 중복되지 않는 이름을 쓴다. JSON {characters:[{name,visualNote,costumeOrMaterial}]}만 반환한다. 이미지 생성·저장을 완료했다고 주장하지 않는다.", { description: description.trim(), count, existingNames: document.assets.map((asset) => asset.name) }, signal);
  return parseStoryCharacterGroup(response, document, count);
}
export function appendStoryCharacterGroup(document: PlotrDocumentState, candidate: StoryCharacterGroupCandidate, createId: () => string = () => `asset-group-${crypto.randomUUID()}`): PlotrDocumentState {
  if (storyCharacterGroupFingerprint(document) !== candidate.inputFingerprint) throw new Error(t("storyProduction.theAssetListChangedTheCharacterCandidatesWereNot"));
  const validated = parseStoryCharacterGroup({ characters: candidate.characters }, document, candidate.requestedCount);
  const ids = new Set(document.assets.map((asset) => asset.id));
  const additions: PlotrConsistencyAsset[] = validated.characters.map((member) => {
    const id = createId();
    if (!id.trim() || id.length > 256 || ids.has(id)) throw new Error(t("storyProduction.couldNotCreateAUniqueCharacterIDTryAgain"));
    ids.add(id);
    return { id, category: "character", ...member, swatchOklch: "oklch(0.6 0.19 250)" };
  });
  return { ...document, assets: [...document.assets, ...additions] };
}
