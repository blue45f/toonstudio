import type { CharacterApplyStep } from "../../character-shaper/character-shaper-contract";
import type { CharacterShaperPrecisionGesture } from "../../character-shaper/character-shaper-ui-contract";
import type { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import type { CharacterDocumentV3 } from "../document/character-document-v3";

/** 동일한 드래그만 자기 후보를 갱신한다. 문서 교체나 외부 취소 후 늦게 온 이벤트는 무시한다. */
export function startCharacterPrecisionGesture<T = CharacterApplyStep>(
  authority: CharacterAuthoringAuthority, id: string, label: string,
  plan: (base: CharacterDocumentV3, step: T) => CharacterDocumentV3,
): CharacterShaperPrecisionGesture<T> | null {
  const initial = authority.getSnapshot();
  if (initial.previewDocument) return null;
  let issued = false;
  let ended = false;
  const valid = () => {
    const current = authority.getSnapshot();
    return !ended && current.document === initial.document && current.previewCommandId === (issued ? id : null);
  };
  const cancel = () => {
    if (issued && valid()) authority.cancelPreview();
    ended = true;
  };
  const preview = (step: T) => {
    if (!valid()) return false;
    const base = initial.document;
    let target: CharacterDocumentV3;
    try {
      target = plan(base, step);
    } catch {
      cancel();
      return false;
    }
    const receipt = authority.beginPreview({ commandId: id, label, source: "user",
      expectedDocumentId: base.documentId, expectedRevision: base.revision,
      operations: [{ kind: "restore-document", document: target }],
    }, issued);
    if (receipt.status === "applied") issued = true;
    if (receipt.status === "applied" || receipt.status === "noop") return true;
    cancel();
    return false;
  };
  return {
    id, valid, preview,
    commit: (step) => {
      if (!valid() || (step !== undefined && !preview(step))) return;
      if (issued) authority.commitPreview();
      ended = true;
    },
    cancel,
  };
}
