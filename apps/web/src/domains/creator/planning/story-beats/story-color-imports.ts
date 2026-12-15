import type { StudioAssetManifestEntry } from "../../assets/asset-library-sqlite-opfs-repository";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { StudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import type { StudioMediaProvenance } from "../../media-provenance/studio-media-provenance";
import { STORY_COLOR_LIMITS, assertStoryColorActive } from "./story-color-model";
import { inspectStoryColorBytes, storyColorHash } from "./story-color-source";
import type { StoryColorSourceOrigin } from "./story-color-source-origin";
import { storyImageText as t } from "./story-image-copy";

export interface StoryColorImportFile { readonly blob: Blob; readonly name: string; readonly provenance?: StudioMediaProvenance; readonly origin?: StoryColorSourceOrigin }
export type StoryColorSharedAsset = StudioAssetManifestEntry;
interface Options { readonly metadata?: () => Promise<StudioAsyncKeyValueStore>; readonly assets?: () => Promise<StudioOpfsAssetStore> }
function active(signal?: AbortSignal, isCurrent?: () => boolean) {
  assertStoryColorActive(signal); if (isCurrent?.() === false) throw new DOMException(t("입력 중 계정·작품이 바뀌었어요.", "The account or project changed while importing."), "AbortError");
}
function supported(entry: StoryColorSharedAsset) {
  return ["image/png", "image/jpeg", "image/webp"].includes(entry.mimeType) && entry.byteSize <= STORY_COLOR_LIMITS.maxSourceBytes && entry.width <= STORY_COLOR_LIMITS.maxDimension && entry.height <= STORY_COLOR_LIMITS.maxDimension && entry.width * entry.height <= STORY_COLOR_LIMITS.maxPixels;
}
export function createStoryColorSharedAssets(options: Options = {}) {
  const library = () => import("../../assets/asset-library-sqlite-opfs-repository");
  async function entries(signal?: AbortSignal, isCurrent?: () => boolean) {
    active(signal, isCurrent); const module = await library();
    const kv = options.metadata ? await options.metadata() : (await (await import("../../workspace/local-database-runtime")).acquireStudioLocalDatabase()).asAsyncKeyValueStore(module.STUDIO_ASSET_LIBRARY_SQLITE_NAMESPACE);
    const manifest = module.parseStudioAssetManifest(await kv.get(module.STUDIO_ASSET_LIBRARY_SQLITE_MANIFEST_KEY)); active(signal, isCurrent); return manifest.entries;
  }
  return {
    async list(signal?: AbortSignal, isCurrent?: () => boolean): Promise<readonly StoryColorSharedAsset[]> {
      return (await entries(signal, isCurrent)).filter(supported);
    },
    async read(selected: StoryColorSharedAsset, signal?: AbortSignal, isCurrent?: () => boolean): Promise<StoryColorImportFile> {
      const same = (values: readonly StoryColorSharedAsset[]) => values.some(entry => entry.id === selected.id && JSON.stringify(entry) === JSON.stringify(selected));
      if (!supported(selected) || !same(await entries(signal, isCurrent))) throw new Error(t("선택한 기기 에셋이 바뀌었거나 채색 입력 한도를 넘어요. 목록을 다시 읽어 주세요.", "The selected device asset changed or exceeds the coloring limits. Reload the list."));
      const cas = options.assets ? await options.assets() : await (await library()).acquireProductStudioAssetCasStore();
      active(signal, isCurrent); const bytes = await cas.get(selected.contentHash, { verify: true }); active(signal, isCurrent);
      if (!bytes || bytes.byteLength !== selected.byteSize || "sha256:" + storyColorHash(bytes) !== selected.contentHash) throw new Error(t("기기 에셋의 실제 원본 해시를 확인하지 못했어요.", "The device asset's original hash could not be verified."));
      const dimensions = inspectStoryColorBytes(bytes, selected.mimeType);
      if (dimensions.width !== selected.width || dimensions.height !== selected.height) throw new Error(t("기기 에셋의 실제 이미지 크기가 기록과 달라요.", "The device asset dimensions differ from its record."));
      if (!same(await entries(signal, isCurrent))) throw new Error(t("에셋을 읽는 동안 원본 기록이 바뀌었어요. 다시 선택해 주세요.", "The asset record changed while reading. Select it again."));
      const knownAi = selected.kind === "ai" || selected.rights.sourceKind === "ai-generated";
      return { blob: new Blob([Uint8Array.from(bytes).buffer], { type: selected.mimeType }), name: selected.name,
        provenance: { schemaVersion: 1, origin: knownAi ? "ai-generated" : "unknown", sourceSha256: selected.contentHash.slice(7) },
        origin: { kind: "device-asset", assetId: selected.id, contentHash: selected.contentHash, originalKind: selected.kind, rights: selected.rights, bundleSourceCredit: selected.bundleSourceCredit } };
    },
  };
}
export const storyColorSharedAssets = createStoryColorSharedAssets();

/** 클립보드가 제공한 이미지 bytes만 읽는다. 텍스트 URL은 해석하거나 fetch하지 않는다. */
export async function readStoryColorClipboard(signal?: AbortSignal, isCurrent?: () => boolean): Promise<readonly StoryColorImportFile[]> {
  active(signal, isCurrent);
  if (!navigator.clipboard?.read) throw new Error(t("이 브라우저는 이미지 클립보드 읽기를 지원하지 않아요. 붙여넣기 영역이나 파일 입력을 사용해 주세요.", "This browser cannot read clipboard images. Use the paste area or a file input."));
  const items = await navigator.clipboard.read(); active(signal, isCurrent);
  if (items.length > STORY_COLOR_LIMITS.maxSources) throw new Error(t("한 번에 붙여넣을 수 있는 이미지는 24장이에요.", "Paste up to 24 images at a time."));
  const result: StoryColorImportFile[] = [], capturedAtIso = new Date().toISOString();
  for (const [index, item] of items.entries()) {
    const mime = ["image/png", "image/jpeg", "image/webp"].find(value => item.types.includes(value)); if (!mime) continue;
    const blob = await item.getType(mime); active(signal, isCurrent);
    if (blob.type !== mime || !blob.size || blob.size > STORY_COLOR_LIMITS.maxSourceBytes) throw new Error(t("클립보드 이미지의 형식·12MiB 한도를 확인해 주세요.", "Check the clipboard image format and 12 MiB limit."));
    result.push({ blob, name: `clipboard-${index + 1}.${mime === "image/jpeg" ? "jpg" : mime.slice(6)}`, origin: { kind: "clipboard", capturedAtIso } });
  }
  if (!result.length) throw new Error(t("클립보드에 PNG·JPEG·WebP 이미지가 없어요. 텍스트 주소는 가져오지 않아요.", "The clipboard contains no PNG, JPEG or WebP image. Text URLs are not imported."));
  return result;
}
