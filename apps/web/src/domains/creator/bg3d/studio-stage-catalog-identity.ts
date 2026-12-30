import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { STUDIO_STAGE_ATTACHED_MODELS } from "./studio-stage-attached-models";
import {
  STUDIO_STAGE_ALL_ACTOR_ENTRIES, type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { STUDIO_STAGE_CATALOG_PROPS } from "./studio-stage-mcp-prop-catalog";
import { STUDIO_STAGE_INSPECTED_SETS } from "./studio-stage-set-review-receipts";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_PROPS, webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";

type ModelKind = "character" | "environment" | "prop";
interface CatalogIdentity {
  readonly id: string;
  readonly kind: ModelKind;
  readonly propAssetId?: string;
  readonly entry?: StudioStageActorCatalogEntry;
}

const characters = new Map<string, WebtoonStageActor>(WEBTOON_STAGE_CAST.flatMap(name =>
  (["desktop", "mobile"] as const).map(profile => ["sha256:" + webtoonStageModel(name, profile).sha256, name] as const)));

const byName = new Map<string, CatalogIdentity | null>();
const byHash = new Map<string, CatalogIdentity | null>();
// 같은 소품의 여러 카탈로그 항목은 종류만 확인하고 임의의 항목 ID로 해석하지 않는다.
const registeredPropNames = new Set<string>();
const registeredPropHashes = new Set<string>();

function canonicalName(value: string | undefined) {
  return (value ?? "").normalize("NFKC").trim().replace(/\s+/gu, " ")
    .replace(/ \d+$/u, "").replace(/\.(?:glb|vrm)$/iu, "").replace(/ \d+$/u, "").toLowerCase();
}

function register(index: Map<string, CatalogIdentity | null>, key: string, identity: CatalogIdentity) {
  if (!key) return;
  const previous = index.get(key);
  index.set(key, previous === undefined || previous?.id === identity.id ? identity : null);
}

function indexEntry(entry: StudioStageActorCatalogEntry, kind: ModelKind, propAssetId?: string) {
  const identity = { id: entry.id, kind, propAssetId, entry };
  const hash = entry.sha256.toLowerCase();
  register(byHash, hash, identity);
  if (kind === "prop") registeredPropHashes.add(hash);
  for (const name of [entry.id, entry.labelKo, entry.labelEn, entry.essentialCatalogId, entry.assetUrl.split("/").pop()]) {
    const key = canonicalName(name);
    register(byName, key, identity);
    if (kind === "prop" && key) registeredPropNames.add(key);
  }
}

for (const entry of STUDIO_STAGE_ALL_ACTOR_ENTRIES) {
  const grip = STAGE_GRIP_CATALOG.find(item => item.entry === entry);
  indexEntry(entry, entry.kind === "stage-prop" ? "prop" : "character", grip?.id);
}
for (const entry of STUDIO_STAGE_TRIPO_SET_PACK) indexEntry(entry, "environment");
for (const entry of STAGE_SEARCH_PROPS) indexEntry(entry, "prop");
for (const entry of STUDIO_STAGE_CATALOG_PROPS) indexEntry(entry, "prop", entry.id);
// 원고 속 원본은 이름을 바꿔도 같은 배경으로 취급한다. 새로 추가할 파일은 카탈로그가 결정한다.
for (const { model, sourceSha256 } of STUDIO_STAGE_INSPECTED_SETS) {
  register(byHash, sourceSha256, { id: `webtoon-${model}`, kind: "environment" });
}
for (const { model, sha256 } of STUDIO_STAGE_ATTACHED_MODELS) {
  const entry = webtoonStageModel(model, "desktop");
  const actor = WEBTOON_STAGE_CAST.find(name => name === model);
  if (actor) characters.set("sha256:" + sha256, actor);
  register(byHash, sha256, { id: entry.id, kind: actor ? "character" : "environment" });
}
for (const profile of ["desktop", "mobile"] as const) {
  for (const model of WEBTOON_STAGE_CAST) indexEntry(webtoonStageModel(model, profile), "character");
  for (const model of WEBTOON_STAGE_PROPS) {
    const kind = model === "linden-stool" || model === "linden-tea" ? "prop" : "environment";
    indexEntry(webtoonStageModel(model, profile), kind);
  }
}

/** 이름과 검증 해시의 충돌까지 한 인덱스에 보존한다. 외부에서는 항목을 등록할 수 없다. */
export const stageIdentityCatalog = Object.freeze({
  actor: (hash: string) => characters.get(hash),
  byHash: (hex: string) => byHash.get(hex),
  byName: (name: string | undefined) => byName.get(canonicalName(name)),
  isPropHash: (hex: string) => registeredPropHashes.has(hex),
  ambiguousPropName(name: string | undefined) {
    const key = canonicalName(name);
    return byName.get(key) === null && registeredPropNames.has(key);
  },
});
