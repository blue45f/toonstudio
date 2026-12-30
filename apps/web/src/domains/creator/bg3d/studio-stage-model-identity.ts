import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { WORKSHOP_CAST } from "./studio-stage-workshop";
import {
  isStudioStageCastModel, STUDIO_STAGE_VRM_CHARACTER_CATALOG, STUDIO_STAGE_VRM_WEBTOON_CAST, type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import { readStageArtworkGrip, readStageArtworkRelease } from "./studio-stage-artwork-grip";
import { stageIdentityCatalog } from "./studio-stage-catalog-identity";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type StageModel = NonNullable<StudioUnifiedStageHostLike["customModels"]>[number];
type LibraryRow = NonNullable<StudioUnifiedStageHostLike["modelLibrary"]>[number];
type ModelKind = "character" | "environment" | "prop";
const environmentName = /tripo-stage-|room|교실|카페|안뜰|편의점|지하철|사무실|배경|바닥|벽|정류장|가판대|자판기|bus[ -]stop|rose stall|vending machine/iu;

/** 동명 파일이나 검증되지 않은 첨부에는 다른 배역의 연기 예시를 표시하지 않는다. */
export function stageWebtoonActorForHash(hash: string | null | undefined) {
  return hash ? stageIdentityCatalog.actor(hash) : undefined;
}

export function supportsStageHandGrip(hash: string | null | undefined) {
  return !!hash && stageIdentityCatalog.actor(hash) !== undefined;
}

/** 원고 복원용·중복 해시와 새 선택에서 제외된 VRM에는 카탈로그 이름을 붙이지 않는다. */
export function stageCatalogEntryForHash(hash: string) {
  const entry = hash.startsWith("sha256:") ? stageIdentityCatalog.byHash(hash.slice(7))?.entry : undefined;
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
    const verified = hash ? stageIdentityCatalog.byHash(hash) : undefined;
    const unavailable = !key || row === null || row?.canUse === false || model.locked === true || model.visible === false
      || !!host.failedCloneIds?.has(model.id) || host.readyCloneIds?.has(model.id) === false;
    // 원화 소품은 작가가 붙인 이름이 배경·배역·기성품과 겹쳐도 다른 카탈로그 항목이 되지 않는다.
    const artwork = attachment && verified === undefined && readStageArtworkGrip(host, model);
    if (artwork) return {
      kind: "prop" as const, locked: unavailable, contentHash: artwork.hash, registeredProp: false, propAssetId: artwork.id,
    };
    const release = model.handGrip && attachment && verified === undefined && readStageArtworkRelease(host, model);
    if (release) return {
      kind: "prop" as const, locked: unavailable, contentHash: release.hash, registeredProp: false, releaseAssetId: release.id,
      propAssetId: undefined,
    };
    // 해시로 확인한 배역과 기본 인물은 장면 속 별칭을 바꿔도 같은 모델이다.
    // 보관함 이름과 저장 ID는 계속 대조하고, 검증되지 않은 모델에는 이름 충돌 검사를 유지한다.
    const actor = verified?.kind === "character" && (hasStageActingHands("sha256:" + hash) || stageHeroActorForHash("sha256:" + hash));
    const names = actor ? [key, row?.name] : [key, row?.name, model.name];
    const matches = names.map(stageIdentityCatalog.byName);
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
    const locked = unavailable || kind === "environment" || !!invalidProp || conflict;
    // 보관함이 열리기 전이나 임시 저장 중에도 장면에는 검증된 첨부가 있다.
    // 미확인(undefined)은 현재 저장소에서만 쓰고, 충돌(null)은 저장소 ID로도 연결하지 않는다.
    const stored = hash && /^[a-f0-9]{64}$/u.test(hash) ? `sha256:${hash}` : undefined;
    const sourceConflict = row === null || (row?.contentHash != null && !stored)
      || (attachment && (!/^sha256:[a-f0-9]{64}$/u.test(attachment.hash) || (stored && stored !== attachment.hash)));
    const contentHash = sourceConflict ? null : attachment?.hash ?? stored;
    const unidentifiedGrip = STAGE_GRIP_CATALOG.some(item => item.kind === "satchel"
      && item.id === identity?.propAssetId && item.hash !== contentHash);
    // 분류가 비어 있는 외부 파일과 등록 소품은 모두 prop으로 보일 수 있다.
    const ambiguousProp = (verified === null && !!hash && stageIdentityCatalog.isPropHash(hash))
      || (!verified && names.some(stageIdentityCatalog.ambiguousPropName));
    const registeredProp = identity?.kind === "prop" || ambiguousProp
      || (contentHash != null && stageIdentityCatalog.byHash(contentHash.slice("sha256:".length))?.kind === "prop");
    return { kind, locked: locked || unidentifiedGrip || Boolean(actor && sourceConflict), contentHash, registeredProp, propAssetId: invalidProp || unidentifiedGrip || row === null ? undefined : identity?.propAssetId };
  };
}
