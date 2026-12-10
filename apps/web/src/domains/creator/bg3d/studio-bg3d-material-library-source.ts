/** 배포 모델의 재질도 기존 sourceReceipt 경로로 원본을 보관한다. 별도 이용 권한을 만들지 않는다. */
import { importVerifiedBg3dModelsAtomicallyWithDispositionV12,
  parseV12ModelManifest, readStudioBg3dModelSourceSnapshotV12,
  type Bg3dModelAtomicImportDispositionV12, type Bg3dModelVerificationOptions, type Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import { getStudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { fingerprintStudioBg3dModelSourceRestriction, inheritStudioBg3dModelSourceRestriction, readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import { sameStudioBg3dModelRights } from "./studio-bg3d-model-source-storage";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import type { StudioBg3dMaterialLibraryOperation, StudioBg3dMaterialLibraryRepository } from "./studio-bg3d-material-library-repository";

export async function saveStudioBg3dPersonalMaterialSource(repository: StudioBg3dMaterialLibraryRepository,
  input: { readonly owner: string; readonly name: string; readonly definition: StudioBg3dMaterialDefinition; readonly record: Bg3dVerifiedStoredRecord },
  policy: Pick<Bg3dModelVerificationOptions, "profile" | "budgets">, operation: StudioBg3dMaterialLibraryOperation = {}): Promise<void> {
  const current = () => { operation.signal?.throwIfAborted(); operation.assertCurrent?.(); };
  current();
  const manifest = parseV12ModelManifest(await getStudioBg3dLibrariesAuthority().readManifest("models")); current();
  if (manifest.records.some(record => record.id === input.record.id)) { await repository.save(input, operation); return; }
  const snapshot = await readStudioBg3dModelSourceSnapshotV12(input.record.id, { signal: operation.signal }); current();
  const source = snapshot?.record;
  if (!source || snapshot?.sourceKind === "local-library" || source.id !== input.record.id || source.contentHash !== input.record.contentHash
    || source.byteSize !== input.record.byteSize || source.mime !== input.record.mime || !sameStudioBg3dModelRights(source.rights, input.record.rights)
    || fingerprintStudioBg3dModelSourceRestriction(readStudioBg3dEffectiveModelSourceRestriction(source))
      !== fingerprintStudioBg3dModelSourceRestriction(readStudioBg3dEffectiveModelSourceRestriction(input.record)))
    throw new Error("개인 재질을 보관할 원본의 현재 출처와 이용 권리를 확인하지 못했어요. 원본을 다시 불러와 주세요.");
  let disposition: Bg3dModelAtomicImportDispositionV12 | undefined;
  try {
    disposition = await importVerifiedBg3dModelsAtomicallyWithDispositionV12([{
      file: new File([source.blob], "개인 재질 원본.glb", { type: source.mime }), rights: source.rights, expectedSha256: source.contentHash,
      sourceReceipt: { sourceRecordId: source.id, sourceContentHash: source.contentHash,
        sourceRestrictionFingerprint: fingerprintStudioBg3dModelSourceRestriction(readStudioBg3dEffectiveModelSourceRestriction(source)) },
    }], { ...policy, signal: operation.signal }); current();
    const record = disposition.records[0];
    if (!record || record.contentHash !== source.contentHash || record.byteSize !== source.byteSize || !sameStudioBg3dModelRights(record.rights, source.rights)
      || fingerprintStudioBg3dModelSourceRestriction(readStudioBg3dEffectiveModelSourceRestriction(record))
        !== fingerprintStudioBg3dModelSourceRestriction(inheritStudioBg3dModelSourceRestriction(source)))
      throw new Error("보관한 재질 원본의 바이트·권리·출처 제한을 확인하지 못했어요.");
    await repository.save({ ...input, record }, operation);
  } catch (cause) {
    // 다른 창의 장면이 이미 모델을 채택했을 수 있다. 개인 재질 저장 실패를 이유로 원본 manifest를 지우지 않는다.
    if (disposition)
      throw new Error("재질 저장을 완료하지 못했어요. 다른 작업에서 사용할 수 있는 원본은 모델 보관함에 보존했어요.", { cause });
    throw cause;
  }
}
