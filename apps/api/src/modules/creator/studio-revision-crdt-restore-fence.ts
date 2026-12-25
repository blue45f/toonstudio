import { isDeepStrictEqual } from "node:util";
import { ConflictException } from "@nestjs/common";
import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { STUDIO_CRDT_RASTER_ROOT_NAMES } from "@toonstudio/contracts/studio-crdt-raster-document-contract";
import { loadStudioCrdtDocumentInTransaction, type DrizzleStudioCrdtTransaction } from "./studio-crdt.repository";
import { hydrateStudioScopedCrdtDocument } from "./studio-scoped-crdt-authority";
import { loadStudioScopedCrdtReferenceSources } from "./studio-scoped-crdt-reference-sources";

export class StudioRevisionCrdtRestoreConflict extends ConflictException {
  constructor() {
    super({
      code: "studio_revision_crdt_restore_conflict",
      message: "공동 편집 기록과 선택한 서버 버전이 일치하는지 확인할 수 없어 복원을 중단했어요. 서버 버전과 공동 편집 기록을 변경하지 않았어요. 현재 원고를 백업하고 다른 기기나 참가자와 원고를 먼저 확인해 주세요.",
    });
  }
}

/** 호출자가 소유자·revision CAS와 작품 advisory/행 잠금을 이미 확인했다.
 * 현재 API에는 DB revision과 durable Yjs 복원을 함께 커밋하는 방식이 없다.
 * 기록이 다르면 어느 한쪽만 복원하지 않는다. 동기화된 원고와 일반 revision은 유지한다.
 */
export async function assertStudioRevisionCrdtRestoreAligned(
  transaction: DrizzleStudioCrdtTransaction,
  workId: string,
  targetDocument: unknown,
): Promise<void> {
  const hydration = await loadStudioCrdtDocumentInTransaction(transaction, workId);
  if (!hydration.snapshot && hydration.updates.length === 0) return;
  let doc: ReturnType<typeof hydrateStudioScopedCrdtDocument>;
  try { doc = hydrateStudioScopedCrdtDocument(hydration); }
  catch { throw new StudioRevisionCrdtRestoreConflict(); }
  try {
    // Raster history owns pixels outside JSON, and a revision does not record
    // its historical CRDT sequence. Even equal JSON cannot prove equal pixels.
    if (STUDIO_CRDT_RASTER_ROOT_NAMES.some(root => doc.share.has(root))) {
      throw new StudioRevisionCrdtRestoreConflict();
    }
    let projected: unknown;
    try {
      const referenceSources = await loadStudioScopedCrdtReferenceSources(transaction, workId, targetDocument, [doc]);
      projected = materializeStudioAuthoringFromCrdt({ baseline: targetDocument, doc, referenceSources });
    } catch {
      throw new StudioRevisionCrdtRestoreConflict();
    }
    if (!isDeepStrictEqual(projected, targetDocument)) throw new StudioRevisionCrdtRestoreConflict();
  } finally {
    doc.destroy();
  }
}
