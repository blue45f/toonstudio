import { ConflictException } from "@nestjs/common";
import { assertStudioAuthoringDocument, studioAuthoringDocumentReaders, studioAuthoringCrdtReaders } from "@toonstudio/contracts/studio-authoring-reader";
import * as Y from "yjs";

export function studioAuthoringCrdtRequiredReaders(doc: Y.Doc): string[] {
  return studioAuthoringCrdtReaders(doc, (update) => Y.decodeUpdateV2(update).structs.flatMap((item) =>
    item instanceof Y.Item ? [{ key: item.parentSub, values: item.content.getContent() }] : []));
}
export function assertStudioAuthoringReader(document: unknown, capabilities: readonly string[]): void {
  const required = studioAuthoringDocumentReaders(document);
  if (required.some((capability) => !capabilities.includes(capability))) {
    throw new ConflictException({ code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: required,
      message: "대지 크기와 벡터 편집 원본을 유지하려면 최신 버전에서 원고를 다시 열어 주세요." });
  }
  assertStudioAuthoringDocument(document);
}
