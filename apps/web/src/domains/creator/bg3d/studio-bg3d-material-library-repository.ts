/** 재질 metadata는 SQLite, 원본 바이트는 기존 OPFS CAS owner로 보존한다. 메모리 fallback은 저장 성공이 아니다. */
import { createStudioBg3dModelAttachment, parseV12ModelManifest, type Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import { getStudioBg3dLibrariesAuthority, type StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { checkedStudioBg3dMaterialLibraryName, checkedStudioBg3dMaterialLibraryOwner, parseStudioBg3dMaterialLibraryManifest,
  readStudioBg3dPersonalMaterial, serializeStudioBg3dMaterialLibraryManifest, studioBg3dMaterialLibraryRefs,
  type StudioBg3dPersonalMaterial } from "./studio-bg3d-material-library-schema";
import { fingerprintStudioBg3dModelSourceRestriction, readStudioBg3dEffectiveModelSourceRestriction } from "./studio-bg3d-model-source-restriction";
import { sameStudioBg3dModelRights } from "./studio-bg3d-model-source-storage";
import { loadStudioBg3dMaterialImages } from "./studio-bg3d-material-images";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";

export interface StudioBg3dMaterialLibraryOperation {
  readonly signal?: AbortSignal; readonly assertCurrent?: () => void;
}
export interface StudioBg3dPersonalMaterialSource {
  readonly entry: StudioBg3dPersonalMaterial; readonly record: Bg3dVerifiedStoredRecord;
}
export interface StudioBg3dMaterialLibraryRepository {
  list(owner: string): Promise<readonly StudioBg3dPersonalMaterial[]>;
  save(input: { readonly owner: string; readonly name: string; readonly definition: StudioBg3dMaterialDefinition;
    readonly record: Bg3dVerifiedStoredRecord }, operation?: StudioBg3dMaterialLibraryOperation): Promise<StudioBg3dPersonalMaterial>;
  rename(owner: string, id: string, name: string, operation?: StudioBg3dMaterialLibraryOperation): Promise<void>;
  remove(owner: string, id: string, operation?: StudioBg3dMaterialLibraryOperation): Promise<void>;
  withSource<Value>(owner: string, id: string, use: (source: StudioBg3dPersonalMaterialSource) => Promise<Value>, operation?: StudioBg3dMaterialLibraryOperation): Promise<Value>;
}
function current(operation: StudioBg3dMaterialLibraryOperation): void { operation.signal?.throwIfAborted(); operation.assertCurrent?.(); }
function changed(): never { throw new Error("개인 재질의 원본 모델 또는 이용 권리가 바뀌었어요. 원본 보관함을 확인한 뒤 다시 저장해 주세요."); }
function select(entries: readonly StudioBg3dPersonalMaterial[], owner: string, id: string): StudioBg3dPersonalMaterial {
  checkedStudioBg3dMaterialLibraryOwner(owner);
  const entry = entries.find(value => value.owner === owner && value.id === id);
  if (!entry) throw new Error("현재 계정의 개인 재질을 찾을 수 없어요. 보관함을 새로고침해 주세요.");
  return entry;
}
function sourceMatches(record: Pick<Bg3dVerifiedStoredRecord, "id" | "contentHash" | "byteSize" | "mime" | "rights" | "sourceRestriction">,
  source: StudioBg3dPersonalMaterial["source"]): boolean {
  const attachment = source.attachment;
  return record.id === source.modelId && record.contentHash === attachment.hash && record.byteSize === attachment.byteSize && record.mime === attachment.mime
    && sameStudioBg3dModelRights(record.rights, attachment.rights)
    && fingerprintStudioBg3dModelSourceRestriction(readStudioBg3dEffectiveModelSourceRestriction(record)) === fingerprintStudioBg3dModelSourceRestriction(source.restriction);
}

export function createStudioBg3dMaterialLibraryRepository(options: {
  readonly authority?: StudioBg3dLibrariesAuthority; readonly idFactory?: () => string;
} = {}): StudioBg3dMaterialLibraryRepository {
  const authority = options.authority ?? getStudioBg3dLibrariesAuthority();
  const idFactory = options.idFactory ?? (() => `material-${crypto.randomUUID()}`);
  const mutate = async (owner: string, id: string, name: string | null, operation: StudioBg3dMaterialLibraryOperation) => {
    checkedStudioBg3dMaterialLibraryOwner(owner); if (name !== null) checkedStudioBg3dMaterialLibraryName(name);
    current(operation);
    await authority.mutate("materials", studioBg3dMaterialLibraryRefs, async context => {
      current(operation);
      const manifest = parseStudioBg3dMaterialLibraryManifest(context.currentRaw), previous = select(manifest.entries, owner, id);
      const entries = name === null ? manifest.entries.filter(value => value.id !== id)
        : manifest.entries.map(value => value.id === id ? { ...previous, name, updatedAt: Math.max(context.now, previous.updatedAt + 1) } : value);
      const raw = serializeStudioBg3dMaterialLibraryManifest({ version: 1, revision: manifest.revision + 1, entries });
      return { nextRaw: raw, nextRefs: studioBg3dMaterialLibraryRefs(raw), result: undefined, assertCurrent: () => current(operation) };
    }, operation.signal);
  };
  return {
    async list(owner) {
      checkedStudioBg3dMaterialLibraryOwner(owner);
      return parseStudioBg3dMaterialLibraryManifest(await authority.readManifest("materials")).entries
        .filter(entry => entry.owner === owner).sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id));
    },
    async save(input, operation = {}) {
      current(operation);
      // 호출자가 준 record의 권위를 믿지 않고 같은 write lock 안에서 현재 모델 manifest와 실제 바이트를 대조한다.
      const source = { modelId: input.record.id, attachment: createStudioBg3dModelAttachment(input.record),
        restriction: readStudioBg3dEffectiveModelSourceRestriction(input.record) };
      const snapshot = readStudioBg3dPersonalMaterial({ id: idFactory(), owner: input.owner, name: input.name,
        createdAt: 0, updatedAt: 0, source, definition: input.definition });
      if (snapshot.definition.image) {
        const decoded = await loadStudioBg3dMaterialImages({ version: 1, definitions: [snapshot.definition] });
        decoded.dispose(); current(operation);
      }
      return authority.mutate("materials", studioBg3dMaterialLibraryRefs, async context => {
        current(operation);
        const manifest = parseStudioBg3dMaterialLibraryManifest(context.currentRaw);
        if (manifest.entries.some(value => value.id === snapshot.id)) throw new Error("개인 재질 식별자가 겹쳐 저장하지 않았어요.");
        const model = parseV12ModelManifest(await authority.readManifest("models")).records.find(value => value.id === source.modelId);
        if (!model) throw new Error("개인 재질의 원본을 모델 보관함에 먼저 저장해 주세요. 원본 모델과 이용 권리를 함께 보존해요.");
        if (!sourceMatches(model, source)) return changed();
        await context.getBlob(model.blobRef); current(operation);
        const entry = readStudioBg3dPersonalMaterial({ ...snapshot, createdAt: context.now, updatedAt: context.now });
        const raw = serializeStudioBg3dMaterialLibraryManifest({ version: 1, revision: manifest.revision + 1, entries: [...manifest.entries, entry] });
        return { nextRaw: raw, nextRefs: studioBg3dMaterialLibraryRefs(raw), result: entry, assertCurrent: () => current(operation) };
      }, operation.signal);
    },
    rename: (owner, id, name, operation = {}) => mutate(owner, id, name, operation),
    remove: (owner, id, operation = {}) => mutate(owner, id, null, operation),
    async withSource(owner, id, use, operation = {}) {
      current(operation); checkedStudioBg3dMaterialLibraryOwner(owner);
      if (!authority.withReadSnapshot) throw new Error("원본을 보호하는 보관함 읽기 잠금을 사용할 수 없어요.");
      // callback은 마지막에 동기 장면 명령을 게시할 수 있다. 그 뒤의 취소로 이미 게시한 결과를 실패로 바꾸지 않는다.
      return authority.withReadSnapshot("materials", async context => {
        current(operation);
        const entry = select(parseStudioBg3dMaterialLibraryManifest(context.currentRaw).entries, owner, id);
        const model = parseV12ModelManifest(await authority.readManifest("models")).records.find(value => value.id === entry.source.modelId);
        if (!model || !sourceMatches(model, entry.source)) return changed();
        const bytes = await context.getBlob(model.blobRef); current(operation);
        const record: Bg3dVerifiedStoredRecord = { ...model, blob: new Blob([Uint8Array.from(bytes).buffer], { type: model.mime }), thumbnail: null };
        return use({ entry, record });
      });
    },
  };
}

let product: StudioBg3dMaterialLibraryRepository | null = null;
export function getStudioBg3dMaterialLibraryRepository(): StudioBg3dMaterialLibraryRepository {
  product ??= createStudioBg3dMaterialLibraryRepository(); return product;
}
