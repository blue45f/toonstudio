import { STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY, hasStudioPreservedDrawReaderDocument } from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { ConflictException } from "@nestjs/common";
import { assertStudioAuthoringDocument, STUDIO_AUTHORING_READER_CAPABILITIES, studioAuthoringDocumentReaders, studioAuthoringCrdtReaders } from "@toonstudio/contracts/studio-authoring-reader";
import * as Y from "yjs";

export function studioAuthoringCrdtRequiredReaders(doc: Y.Doc): string[] {
  return studioAuthoringCrdtReaders(doc, (update) => Y.decodeUpdateV2(update).structs.flatMap((item) =>
    item instanceof Y.Item ? [{ key: item.parentSub, values: item.content.getContent() }] : []));
}
export function assertStudioAuthoringReader(document: unknown, capabilities: readonly string[]): void {
  const required = studioAuthoringDocumentReaders(document);
  if (required.some((capability) => !capabilities.includes(capability))) {
    throw new ConflictException({ code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: required,
      message: "편집 정보를 모두 유지하려면 최신 버전에서 원고를 다시 열어 주세요." });
  }
  assertStudioAuthoringDocument(document);
}


/** Recheck the exact response snapshot after its authorized fetch, including
 * historical revisions. This is a read fence, not write-schema admission. */
export function assertStudioAuthoringResponseReader(document: unknown, capabilities: readonly string[]): void {
  if ([...STUDIO_AUTHORING_READER_CAPABILITIES, STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY]
    .every(capability => capabilities.includes(capability))) return;
  const required = studioAuthoringDocumentReaders(document);
  if (hasStudioPreservedDrawReaderDocument(document)) required.push(STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY);
  if (required.some(capability => !capabilities.includes(capability))) {
    throw new ConflictException({ code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: required,
      message: "편집 정보를 모두 유지하려면 최신 버전에서 원고를 다시 열어 주세요." });
  }
}
