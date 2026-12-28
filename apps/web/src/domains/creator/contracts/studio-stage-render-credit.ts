import type { AttributedStageModel } from "./studio-bg3d-attributed-props";
import { resolveAttributedStageLayerModels, resolveRegisteredStageModels } from "./studio-bg3d-lt-layer-element";
import { readLicensedStageLayerModels, type LicensedStageModel } from "./studio-stage-licensed-models";

interface StageCreditElement {
  readonly id?: unknown;
  readonly bg3dScene?: unknown;
  readonly bg3dLtBundleId?: unknown;
  readonly bg3dLtLicensedModelHashes?: unknown;
  readonly communityAssetCredit?: unknown;
  readonly vrmScene?: unknown;
}

interface StageSources {
  readonly attributed: readonly AttributedStageModel[];
  readonly licensed: readonly LicensedStageModel[];
}

function sameModels(left: readonly { sha256: string }[], right: readonly { sha256: string }[]) {
  return left.length === right.length && left.every((model, index) => model.sha256 === right[index].sha256);
}

/** 주선을 지워 장면을 승계한 보조 레이어는 원본과 두 기록이 일치해야 한다.
 * undefined는 일반 이미지나 별도 사용권, null은 검증이 깨진 등록 모델이다.
 */
export function resolveStageRenderSources(element: StageCreditElement): StageSources | null | undefined {
  const detached = element.bg3dLtBundleId === undefined && !element.bg3dScene;
  const bundle = typeof element.bg3dLtBundleId === "string" ? element.bg3dLtBundleId
    : detached && typeof element.id === "string" ? element.id : undefined;
  const attributed = resolveAttributedStageLayerModels(element.communityAssetCredit, bundle);
  const licensed = element.bg3dLtLicensedModelHashes === undefined ? undefined
    : readLicensedStageLayerModels(element.bg3dLtLicensedModelHashes);
  if (attributed === null || licensed === null) return null;
  const layer = !!attributed || !!licensed;
  if (layer && (element.vrmScene || !bundle || (element.communityAssetCredit && !attributed))) return null;
  if (element.bg3dScene) {
    const scene = resolveRegisteredStageModels(element.bg3dScene, { hasVrmScene: Boolean(element.vrmScene) });
    if (!scene) return layer ? null : undefined;
    if (element.communityAssetCredit && !attributed) return null;
    const verified = { attributed: scene.attributedModels ?? [], licensed: scene.licensedModels ?? [] };
    if (layer && (!sameModels(verified.attributed, attributed ?? []) || !sameModels(verified.licensed, licensed ?? []))) return null;
    return verified;
  }
  return layer ? { attributed: attributed ?? [], licensed: licensed ?? [] } : undefined;
}

export function attributedStageModelsForElement(element: StageCreditElement): readonly AttributedStageModel[] {
  return resolveStageRenderSources(element)?.attributed ?? [];
}

/** PNG tEXt에도 넣을 수 있도록 등록 원본의 영문 정보만 쓴다. 원고의 자유 입력과 파일명은 포함하지 않는다. */
export function stageModelCreditLine({ title, provenance, changesEn }: AttributedStageModel): string {
  const label = provenance.generator === "toonstudio-procedural" ? "Design reference" : "3D model";
  return [
    `${label} "${title}" by ${provenance.author} (${provenance.provider})`, provenance.sourceUrl,
    provenance.license, provenance.licenseUrl, changesEn,
  ].join(" | ");
}
