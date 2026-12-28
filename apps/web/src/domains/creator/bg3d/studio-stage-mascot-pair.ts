import type { Bg3dModelImportItem, Bg3dVerifiedStoredRecord } from "./studio-bg3d-model-library-loader";
import type { StudioBg3dImportFile, StudioBg3dImportPlanItem } from "./studio-bg3d-model-import";
import type { StudioBg3dImportPlacement } from "./studio-bg3d-import-placement";
import { STUDIO_STAGE_VRM_WEBTOON_CAST, type StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

type Rights = NonNullable<Bg3dModelImportItem["rights"]>;
const character = Object.freeze({
  status: "licensed", licenseName: "paid-api-commercial", commercialUse: true,
  attributionRequired: false, aiGenerated: "yes", aiTraining: "prohibited",
} as const);
const mascot = Object.freeze({
  status: "public-domain", licenseName: "CC0-1.0", commercialUse: true, attributionRequired: false,
} as const);
const mochi = STUDIO_STAGE_VRM_WEBTOON_CAST.find(entry => entry.id.endsWith("chibi-mascot"));
type VerifiedPair = { readonly actor: File; readonly companion: File; readonly actorHash: string };
const pairs = new WeakMap<File, VerifiedPair>();

function matches(entry: StudioStageActorCatalogEntry, model: StudioStageActorCatalogEntry) {
  return entry.id === model.id && entry.kind === model.kind && entry.assetUrl === model.assetUrl
    && entry.sha256 === model.sha256 && entry.byteLength === model.byteLength
    && entry.rightsLicenseTier === model.rightsLicenseTier;
}

/** 두 이용 조건을 함께 반입하는 카드는 등록된 웹툰 인물과 모찌 조합만 지원한다. */
export function stageMascotPair(actors: readonly { readonly entry: StudioStageActorCatalogEntry }[]) {
  const [lead, friend] = actors;
  if (actors.length !== 2 || !lead || !friend || !mochi || !matches(friend.entry, mochi)
    || friend.entry.rightsLicenseTier !== mascot.licenseName || lead.entry.rightsLicenseTier !== character.licenseName) return;
  const actorHash = "sha256:" + lead.entry.sha256;
  const id = stageWebtoonActorForHash(actorHash);
  if (!id || !(matches(lead.entry, webtoonStageModel(id, "desktop"))
    || matches(lead.entry, webtoonStageModel(id, "mobile")))) return;
  // 다운로드·해시 검증을 마친 두 원본에만 연결한다. 같은 이름의 업로드에는 적용하지 않는다.
  return (files: readonly File[]) => {
    const [actor, companion] = files;
    if (files.length !== 2 || !actor || !companion || actor === companion) throw new Error("두 인물의 원본이 필요합니다.");
    const pair = { actor, companion, actorHash };
    pairs.set(actor, pair);
    pairs.set(companion, pair);
  };
}

/** VRM 정규화 전의 원본을 변환 계획 순서에 맞춰 두고, 저장 후의 AI 표기는 검증한 해시로 구별한다. */
export function planStageMascotPair(
  raw: readonly File[], files: readonly File[], items: readonly StudioBg3dImportPlanItem[],
  placements?: readonly StudioBg3dImportPlacement[],
) {
  const pair = raw.map(file => pairs.get(file)).find(Boolean);
  if (!pair) return;
  const invalid = () => new Error("함께 배치할 두 인물의 원본과 이용 조건을 확인해 주세요.");
  if (raw.length !== 2 || files.length !== 2 || items.length !== 2 || placements?.length !== 2
    || placements.some(item => item.classification !== "character") || raw[0] !== pair.actor || raw[1] !== pair.companion
    || files[0] !== pair.actor || files[1] === pair.companion || files[0] === files[1]) throw invalid();
  const byFile = new Map<StudioBg3dImportFile, Rights>([[files[0], character], [files[1], mascot]]);
  const rights = items.map(({ primary, format }) => {
    const value = byFile.get(primary);
    if (!value || format !== "glb") throw invalid();
    byFile.delete(primary);
    return value;
  });
  return {
    rights,
    aiUse: (record: Bg3dVerifiedStoredRecord) => record.contentHash === pair.actorHash
      ? { aiGenerated: character.aiGenerated, aiTraining: character.aiTraining } : {},
  };
}
