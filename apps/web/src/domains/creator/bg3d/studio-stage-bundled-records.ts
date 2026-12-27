import { getStoredBg3dModelV12, type Bg3dModelImportItem, type Bg3dVerifiedStoredRecord } from "./studio-bg3d-model-library-loader";
import { ATTRIBUTED_STAGE_MODELS, type AttributedStageModel, findAttributedStageModel, matchesAttributedPropRights } from "../contracts/studio-bg3d-attributed-props";
import type { StudioBg3dImportFile, StudioBg3dImportPlanItem } from "./studio-bg3d-model-import";
import type { StudioBg3dImportPlacement } from "./studio-bg3d-import-placement";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";

// 배포 모델을 사용자 업로드로 다시 저장하지 않는다. 검증한 File 자체에만 원본 연결을 유지한다.
const stageBundledFiles = new WeakMap<File, Bg3dVerifiedStoredRecord>();
export function bundledStageRecord(files: readonly File[]) {
  return files.length === 1 ? stageBundledFiles.get(files[0]) : undefined;
}

export function isVerifiedBundledStageRecord(record: Bg3dVerifiedStoredRecord): boolean {
  const model = findAttributedStageModel(record.contentHash);
  return !!model && record.id === model.id && record.byteSize === model.byteSize
    && record.mime === "model/gltf-binary" && record.blob?.size === model.byteSize
    && matchesAttributedPropRights(record.rights, model);
}

/** 배치 계획이 정렬돼도 각 원본은 같은 File의 위치와 권리를 따라간다. 일부만 등록된 묶음은 통째로 거절한다. */
export function planBundledStageRecords(
  files: readonly File[], items: readonly StudioBg3dImportPlanItem[],
  rights: NonNullable<Bg3dModelImportItem["rights"]>, placements?: readonly StudioBg3dImportPlacement[],
): readonly Bg3dVerifiedStoredRecord[] | undefined {
  const registeredCredit = ATTRIBUTED_STAGE_MODELS.some(model => model.provenance.attribution === rights.attribution);
  const groupRequest = placements && rights.licenseName === "CC BY 4.0" && rights.attributionRequired && !rights.attribution;
  if (!registeredCredit && !groupRequest && !files.some(file => stageBundledFiles.has(file))) return undefined;
  const invalid = () => new Error("등록 모델의 원본과 배치 정보를 확인해 주세요.");
  if (!placements || placements.length !== files.length || items.length !== files.length
    || placements.some(placement => placement.source !== undefined)
    || rights.licenseName !== "CC BY 4.0" || rights.status !== "licensed"
    || rights.commercialUse !== true || rights.attributionRequired !== true
    || (files.length > 1 && rights.attribution !== undefined)) throw invalid();
  const records = new Map<StudioBg3dImportFile, Bg3dVerifiedStoredRecord>();
  const hashes = new Set<string>();
  for (const file of files) {
    const record = bundledStageRecord([file]);
    if (!record || !isVerifiedBundledStageRecord(record) || hashes.has(record.contentHash)
      || (files.length === 1 && rights.attribution !== record.rights.attribution)) throw invalid();
    hashes.add(record.contentHash);
    records.set(file, record);
  }
  return items.map(({ primary, format }) => {
    const record = records.get(primary);
    if (!record || format !== "glb") throw invalid();
    records.delete(primary);
    return record;
  });
}

/** 사용자 파일과 배포 원본을 섞지 않고 등록된 출처로만 가져온다. */
export function fetchBundledStageFile(entry: StudioStageActorCatalogEntry, signal?: AbortSignal) {
  const model = findAttributedStageModel("sha256:" + entry.sha256);
  if (!model && entry.rightsLicenseTier !== "CC BY 4.0" && !ATTRIBUTED_STAGE_MODELS.some(asset => asset.id === entry.id)) {
    return null;
  }
  if (!model || entry.id !== model.id || entry.byteLength !== model.byteSize
    || entry.rightsLicenseTier !== model.provenance.license || entry.attribution !== model.provenance.attribution
    || ("sourceUrl" in entry && entry.sourceUrl !== model.provenance.sourceUrl)
    || ("licenseUrl" in entry && entry.licenseUrl !== model.provenance.licenseUrl)
    || ("providerId" in entry && entry.providerId !== model.provenance.generator)
    || ("varcoTaskId" in entry && entry.varcoTaskId !== model.provenance.providerTaskId)) {
    throw new Error("등록 모델의 출처가 일치하지 않아요.");
  }
  return readBundledFile(model, signal);
}

async function readBundledFile(model: AttributedStageModel, signal?: AbortSignal) {
  const record = await getStoredBg3dModelV12(model.id, { signal, executionBackend: "worker" });
  signal?.throwIfAborted();
  if (!record || record.contentHash !== model.sha256 || !isVerifiedBundledStageRecord(record)) {
    throw new Error("등록 모델의 파일과 저작자 표시를 확인해 주세요.");
  }
  const file = new File([record.blob], record.name + ".glb", { type: record.mime });
  stageBundledFiles.set(file, record);
  return file;
}
