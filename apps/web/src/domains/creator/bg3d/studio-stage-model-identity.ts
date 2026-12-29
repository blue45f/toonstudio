import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { WORKSHOP_CAST } from "./studio-stage-workshop";
import { STUDIO_STAGE_ATTACHED_MODELS } from "./studio-stage-attached-models";
import {
  isStudioStageCastModel, STUDIO_STAGE_ALL_ACTOR_ENTRIES, STUDIO_STAGE_VRM_CHARACTER_CATALOG, STUDIO_STAGE_VRM_WEBTOON_CAST, type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import { STUDIO_STAGE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { STUDIO_STAGE_CATALOG_PROPS } from "./studio-stage-mcp-prop-catalog";
import { STUDIO_STAGE_INSPECTED_SETS } from "./studio-stage-set-review-receipts";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_PROPS, webtoonStageModel, type WebtoonStageActor } from "./studio-stage-webtoon-scenes";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type StageModel = NonNullable<StudioUnifiedStageHostLike["customModels"]>[number];
type LibraryRow = NonNullable<StudioUnifiedStageHostLike["modelLibrary"]>[number];
type ModelKind = "character" | "environment" | "prop";
interface CatalogIdentity {
  readonly id: string;
  readonly kind: ModelKind;
  readonly propAssetId?: string;
  readonly entry?: StudioStageActorCatalogEntry;
}

const characters = new Map<string, WebtoonStageActor>(WEBTOON_STAGE_CAST.flatMap(name =>
  (["desktop", "mobile"] as const).map(profile => ["sha256:" + webtoonStageModel(name, profile).sha256, name] as const)));

/** 동명 파일이나 검증되지 않은 첨부에는 다른 배역의 연기 예시를 표시하지 않는다. */
export function stageWebtoonActorForHash(hash: string | null | undefined) {
  return hash ? characters.get(hash) : undefined;
}

export function supportsStageHandGrip(hash: string | null | undefined) {
  return !!hash && characters.has(hash);
}

const byName = new Map<string, CatalogIdentity | null>();
const byHash = new Map<string, CatalogIdentity | null>();
// 같은 소품의 여러 카탈로그 항목은 종류만 확인하고 임의의 항목 ID로 해석하지 않는다.
const registeredPropNames = new Set<string>();
const registeredPropHashes = new Set<string>();
const environmentName = /tripo-stage-|room|교실|카페|안뜰|편의점|지하철|사무실|배경|바닥|벽|정류장|가판대|자판기|bus[ -]stop|rose stall|vending machine/iu;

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

/** 원고 복원용·중복 해시와 새 선택에서 제외된 VRM에는 카탈로그 이름을 붙이지 않는다. */
export function stageCatalogEntryForHash(hash: string) {
  const entry = hash.startsWith("sha256:") ? byHash.get(hash.slice(7))?.entry : undefined;
  return entry?.kind === "vrm-character" && !STUDIO_STAGE_VRM_CHARACTER_CATALOG.includes(entry) ? undefined : entry;
}

export function stageWorkshopActorForHash(hash: string | null | undefined): StudioStageActorCatalogEntry | undefined {
  const entry = hash && stageCatalogEntryForHash(hash);
  return entry && WORKSHOP_CAST.includes(entry) ? entry : undefined;
}

/** 배치 전후 같은 배역의 여덟 동작을 표시한다. 원고의 표시명이나 파일명은 경로로 쓰지 않는다. */
export function stagePoseSheetForHash(hash: string | null | undefined) {
  const key = stageWebtoonActorForHash(hash) ?? stageWorkshopActorForHash(hash)?.id;
  return key ? `${WEBTOON_STAGE_FOLDER}/poses/${key}.webp` : undefined;
}

/** 해시를 확인한 내장 인물만 전신 동작에 맞춰 손을 함께 바꾼다. */
export function hasStageActingHands(hash: string | null | undefined): boolean {
  return !!stageWebtoonActorForHash(hash) || !!stageWorkshopActorForHash(hash);
}

/** 검수한 기본 인물의 표정과 손 모양에만 쓴다. 파일명·표시명·관절 수로 외부 모델을 추정하지 않는다. */
export function stageHeroActorForHash(hash: string | null | undefined) {
  const entry = hash && stageCatalogEntryForHash(hash);
  return entry && STUDIO_STAGE_VRM_WEBTOON_CAST.includes(entry) ? entry : undefined;
}

/** 보관함의 모델 ID와 배치된 개체 ID를 구분한다. 파일 해시가 있으면 표시명만으로 다른 소품을 연결하지 않는다. */
export function createStageModelResolver(host: Pick<StudioUnifiedStageHostLike,
  "modelLibrary" | "genericModelClassifications" | "readyCloneIds" | "failedCloneIds" | "attachmentByStorageModelIdRef"
>) {
  const library = new Map<string, LibraryRow | null>();
  for (const row of host.modelLibrary ?? []) library.set(row.id, library.has(row.id) ? null : row);
  return (model: StageModel) => {
    const key = model.modelId?.trim() ?? "";
    const row = library.get(key);
    const attachment = host.attachmentByStorageModelIdRef?.current.get(key);
    const hash = (row?.contentHash ?? attachment?.hash)?.trim().toLowerCase().replace(/^sha256:/u, "");
    const verified = hash ? byHash.get(hash) : undefined;
    // 해시로 확인한 배역과 기본 인물은 장면 속 별칭을 바꿔도 같은 모델이다.
    // 보관함 이름과 저장 ID는 계속 대조하고, 검증되지 않은 모델에는 이름 충돌 검사를 유지한다.
    const actor = verified?.kind === "character" && (hasStageActingHands("sha256:" + hash) || stageHeroActorForHash("sha256:" + hash));
    const names = actor ? [key, row?.name] : [key, row?.name, model.name];
    const matches = names.map((name) => byName.get(canonicalName(name)));
    const identity = verified ?? matches.find((match) => match != null);
    const conflict = matches.some((match) => match != null && match.id !== identity?.id);
    const isCast = isStudioStageCastModel(model, host.genericModelClassifications);
    const namedEnvironment = names.some((name) => name && environmentName.test(name));
    const kind: ModelKind = verified?.kind === "environment" || identity?.kind === "environment"
      ? "environment"
      : isCast || identity?.kind === "character" && host.genericModelClassifications?.get(key) !== "prop"
        ? "character"
        : !identity && namedEnvironment ? "environment" : "prop";
    const invalidProp = identity?.propAssetId && (
      conflict || kind !== "prop" || !!hash && !verified || matches.includes(null)
    );
    const locked = !key || row === null || row?.canUse === false || model.locked === true || model.visible === false
      || kind === "environment" || !!invalidProp || conflict
      || !!host.failedCloneIds?.has(model.id) || host.readyCloneIds?.has(model.id) === false;
    // 보관함이 열리기 전이나 임시 저장 중에도 장면에는 검증된 첨부가 있다.
    // 미확인(undefined)은 현재 저장소에서만 쓰고, 충돌(null)은 저장소 ID로도 연결하지 않는다.
    const stored = hash && /^[a-f0-9]{64}$/u.test(hash) ? `sha256:${hash}` : undefined;
    const sourceConflict = row === null || (row?.contentHash != null && !stored)
      || (attachment && (!/^sha256:[a-f0-9]{64}$/u.test(attachment.hash) || (stored && stored !== attachment.hash)));
    const contentHash = sourceConflict ? null : attachment?.hash ?? stored;
    const unidentifiedGrip = STAGE_GRIP_CATALOG.some(item => item.kind === "satchel"
      && item.id === identity?.propAssetId && item.hash !== contentHash);
    // 분류가 비어 있는 외부 파일과 등록 소품은 모두 prop으로 보일 수 있다.
    const ambiguousProp = (verified === null && !!hash && registeredPropHashes.has(hash))
      || (!verified && names.some(name => {
        const key = canonicalName(name);
        return byName.get(key) === null && registeredPropNames.has(key);
      }));
    const registeredProp = identity?.kind === "prop" || ambiguousProp
      || (contentHash != null && byHash.get(contentHash.slice("sha256:".length))?.kind === "prop");
    return { kind, locked: locked || unidentifiedGrip || Boolean(actor && sourceConflict), contentHash, registeredProp, propAssetId: invalidProp || unidentifiedGrip || row === null ? undefined : identity?.propAssetId };
  };
}
