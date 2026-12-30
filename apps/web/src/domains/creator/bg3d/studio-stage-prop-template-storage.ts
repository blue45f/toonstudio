import { parseV12ModelManifest, resolveStudioBg3dModelAttachmentSource, type Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import { recordFromDraft } from "./bg3d-template-library-records";
import { getStudioBg3dLibrariesAuthority, type StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { fingerprintStudioBg3dModelSourceRestriction, readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import { sameStudioBg3dModelRights } from "./studio-bg3d-model-source-storage";
import { checkStagePropTemplateOwner, isStagePropTemplateDocument, readStagePropTemplates, stagePropTemplateName, StudioStagePropTemplateError,
  writeStagePropTemplates, type StagePropTemplate, type StoredStagePropTemplate } from "./studio-stage-prop-template-records";
import type { StudioBg3dPropSelection, StudioBg3dPropSources } from "./studio-bg3d-object-clipboard-ports";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

interface Operation {
  readonly signal: AbortSignal;
  isCurrent(): boolean;
}
type ModelSource = Pick<Bg3dVerifiedStoredRecord, "id" | "contentHash" | "byteSize" | "mime" | "rights" | "sourceRestriction">;
function current(operation: Operation, selection?: StudioBg3dPropSelection) {
  operation.signal.throwIfAborted();
  if (!operation.isCurrent() || (selection && !selection.isCurrent())) throw new StudioStagePropTemplateError("changed");
}
function restriction(attachment: StudioBg3dModelAttachment, source: ModelSource | undefined) {
  if (!source || source.contentHash !== attachment.hash || source.byteSize !== attachment.byteSize || source.mime !== attachment.mime
    || !sameStudioBg3dModelRights(source.rights, attachment.rights)
    || (attachment.source === "bundled") !== (resolveStudioBg3dModelAttachmentSource(source.id) === "bundled")) {
    throw new StudioStagePropTemplateError("source");
  }
  return readStudioBg3dEffectiveModelSourceRestriction(source);
}
function checkRestriction(attachment: StudioBg3dModelAttachment, source: ModelSource | undefined, expected: StoredStagePropTemplate["restrictions"][number] | undefined) {
  if (!expected || fingerprintStudioBg3dModelSourceRestriction(restriction(attachment, source)) !== fingerprintStudioBg3dModelSourceRestriction(expected)) {
    throw new StudioStagePropTemplateError("source");
  }
}
/** 새 장면의 첨부 ID가 달라져도 원본 해시·출처·실제 사용 권리는 저장할 때와 같아야 한다. */
export function verifyStagePropTemplateSources(entry: StagePropTemplate, sources: StudioBg3dPropSources) {
  const models = new Map<string, Bg3dVerifiedStoredRecord>([...sources.values()].map(source => [source.contentHash, source]));
  entry.document.attachments.forEach((attachment, index) => {
    checkRestriction(attachment, models.get(attachment.hash), entry.restrictions[index]);
  });
}
function select(entries: readonly StagePropTemplate[], owner: string, id: string) {
  const entry = entries.find(value => value.owner === owner && value.id === id);
  if (!entry) throw new StudioStagePropTemplateError("missing");
  return entry;
}
function visible(entries: readonly StagePropTemplate[], owner: string) {
  return entries.filter(entry => entry.owner === owner);
}
const refs = (raw: string | null) => readStagePropTemplates(raw).refs;

export function createStagePropTemplateLibrary(authority: StudioBg3dLibrariesAuthority = getStudioBg3dLibrariesAuthority()) {
  async function list(owner: string) {
    checkStagePropTemplateOwner(owner);
    return visible(readStagePropTemplates(await authority.readManifest("propTemplates")).entries, owner);
  }
  return {
    list,
    async read(owner: string, id: string) {
      return select(await list(owner), owner, id);
    },
    async save(owner: string, input: string, selection: StudioBg3dPropSelection, operation: Operation) {
      checkStagePropTemplateOwner(owner);
      const name = stagePropTemplateName(input);
      current(operation, selection);
      const document = { ...selection.document, nodes: selection.document.nodes.map(node => {
        if (node.kind === "primitive") return node;
        // 원래 장면을 교체할 때 복사한 소품까지 지우지 않도록 소유 연결을 끊는다.
        const { stagePlacement: _placement, ...prop } = node;
        return prop;
      }) };
      if (!isStagePropTemplateDocument(document)) throw new StudioStagePropTemplateError("selection");
      const sources = await selection.prepare(operation.signal).catch(() => {
        current(operation, selection);
        throw new StudioStagePropTemplateError("source");
      });
      current(operation, selection);
      const restrictions = document.attachments.map(attachment => restriction(attachment, sources.get(attachment.id)));
      const id = "props-" + crypto.randomUUID();
      return authority.mutate("propTemplates", refs, async context => {
        current(operation, selection);
        const manifest = readStagePropTemplates(context.currentRaw);
        if (manifest.entries.some(entry => entry.id === id || entry.owner === owner && entry.name.toLowerCase() === name.toLowerCase())) {
          throw new StudioStagePropTemplateError("duplicate");
        }
        // 모델 삭제와 같은 쓰기 잠금 안에서 원본과 실제 바이트를 다시 확인한다. 파일은 복제하지 않는다.
        if (document.attachments.some(attachment => attachment.source !== "bundled")) {
          const models = parseV12ModelManifest(await authority.readManifest("models")).records;
          for (const [index, attachment] of document.attachments.entries()) {
            if (attachment.source === "bundled") continue;
            const model = models.find(value => value.id === sources.get(attachment.id)?.id);
            if (!model) throw new StudioStagePropTemplateError("source");
            checkRestriction(attachment, model, restrictions[index]);
            await context.getBlob(model.blobRef);
            current(operation, selection);
          }
        }
        const template = recordFromDraft({ id, name, createdAt: context.now, document });
        if (!template) throw new StudioStagePropTemplateError("selection");
        const { nextRaw, nextRefs, entries } = writeStagePropTemplates([{ owner, template, restrictions }, ...manifest.rows]);
        return { nextRaw, nextRefs, result: visible(entries, owner), assertCurrent: () => current(operation, selection) };
      }, operation.signal);
    },
    async remove(owner: string, id: string, operation: Operation) {
      checkStagePropTemplateOwner(owner);
      current(operation);
      return authority.mutate("propTemplates", refs, async context => {
        current(operation);
        const manifest = readStagePropTemplates(context.currentRaw);
        select(manifest.entries, owner, id);
        const { nextRaw, nextRefs, entries } = writeStagePropTemplates(manifest.rows.filter(row => row.template.id !== id));
        return { nextRaw, nextRefs, result: visible(entries, owner), assertCurrent: () => current(operation) };
      }, operation.signal);
    },
  };
}
