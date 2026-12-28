import { parseStudioBg3dBackplateAsset, type StudioBg3dBackplateAsset } from "../contracts/studio-bg3d-scenery-settings";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { readStudioBg3dBackplateBytes, storeStudioBg3dBackplateBytes, verifyStudioBg3dBackplateBytes } from "./studio-bg3d-backplate-storage";
import type { ImportStudioProjectArchiveResult, StudioProjectArchiveAttachmentInput, StudioProjectArchiveDocumentReference } from "../project/project-archive";

interface Plan { readonly asset: StudioBg3dBackplateAsset; readonly references: StudioProjectArchiveDocumentReference[] }
export interface StudioBg3dBackplateArchiveEvidence {
  readonly sha256: string; readonly byteSize: number; readonly mimeType: string; readonly kinds: readonly string[];
  readonly documentReferences: readonly { readonly pointer: string; readonly usage: string; readonly mode?: string }[];
}
function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }

/** 꺼진 이미지와 다른 컷의 이미지도 복원할 수 있도록 본문을 함께 수집한다. */
export function collectStudioBg3dBackplateArchivePlan(project: unknown): Plan[] {
  const groups = new Map<string, Plan>();
  const seen = new WeakSet<object>();
  let visited = 0;
  const add = (value: StudioBg3dBackplateAsset, pointer: string) => {
    const asset = parseStudioBg3dBackplateAsset(value), previous = groups.get(asset.hash);
    if (previous && JSON.stringify(previous.asset) !== JSON.stringify(asset)) throw new TypeError("같은 배경 이미지 해시에 다른 참조가 있어요.");
    const group = previous ?? { asset, references: [] };
    group.references.push({ pointer, usage: "raster", mode: "sha256-prefixed" }); groups.set(asset.hash, group);
  };
  const visit = (value: unknown, pointer: string, depth: number) => {
    if (!value || typeof value !== "object") return;
    if (++visited > 200_000 || depth > 128 || seen.has(value)) throw new TypeError("배경 이미지의 프로젝트 참조가 너무 깊거나 순환해요.");
    seen.add(value);
    if (isRecord(value) && value.kind === "toonstudio.bg3d-scene") {
      const serialized = serializeStudioBg3dSceneDocument(value);
      const scene = serialized ? parseStudioBg3dSceneDocument(serialized) : null;
      if (!scene) throw new TypeError("배경 이미지가 포함된 장면 원본이 손상됐어요.");
      if (scene.background.backplate) add(scene.background.backplate.asset, `${pointer}/background/backplate/asset/hash`);
      scene.shots?.forEach((shot, index) => {
        if (shot.background?.backplate) add(shot.background.backplate.asset, `${pointer}/shots/${index}/background/backplate/asset/hash`);
      });
      // The versioned cut retains its own validated scene and background, not just the visible scene.
      // Reuse the same traversal and budgets, preserving the original archive pointer.
      if (scene.pinnedVersionedCut?.source.legacyBg3d) {
        visit(scene.pinnedVersionedCut.source.legacyBg3d, `${pointer}/pinnedVersionedCut/source/legacyBg3d`, depth + 3);
      }
    } else if (Array.isArray(value)) value.forEach((entry, index) => visit(entry, `${pointer}/${index}`, depth + 1));
    else for (const [key, entry] of Object.entries(value)) visit(entry, `${pointer}/${key.replace(/~/gu, "~0").replace(/\//gu, "~1")}`, depth + 1);
    seen.delete(value);
  };
  visit(project, "", 0);
  if (groups.size > 128 || [...groups.values()].reduce((sum, entry) => sum + entry.asset.byteSize, 0) > 256 * 1024 * 1024) throw new TypeError("배경 이미지 아카이브의 개수·용량 제한을 넘었어요.");
  return [...groups.values()];
}

export async function collectStudioBg3dBackplateArchiveAttachments(project: unknown, options: {
  readonly attachments?: readonly StudioProjectArchiveAttachmentInput[]; readonly signal?: AbortSignal;
  readonly read?: typeof readStudioBg3dBackplateBytes;
} = {}): Promise<StudioProjectArchiveAttachmentInput[]> {
  const result: StudioProjectArchiveAttachmentInput[] = [];
  for (const group of collectStudioBg3dBackplateArchivePlan(project)) {
    options.signal?.throwIfAborted();
    const supplied = options.attachments?.find((entry) => entry.kind === "raster" && group.references.every((reference) => entry.documentReferences?.some((candidate) => candidate.pointer === reference.pointer && candidate.usage === "raster" && candidate.mode === "sha256-prefixed")));
    // 공급 본문은 아래 통합 verify가 실제 해시·MIME·픽셀 크기·포인터까지 다시 검사한다.
    if (supplied) continue;
    const bytes = await (options.read ?? readStudioBg3dBackplateBytes)(group.asset, { signal: options.signal });
    result.push({ kind: "raster", mimeType: group.asset.mime, data: bytes, documentReferences: group.references });
  }
  return result;
}

export async function verifyStudioBg3dBackplateArchive(project: unknown,
  read: (hash: `sha256:${string}`) => Promise<Uint8Array | null>, evidence: readonly StudioBg3dBackplateArchiveEvidence[]): Promise<void> {
  for (const group of collectStudioBg3dBackplateArchivePlan(project)) {
    const metadata = evidence.find((entry) => entry.sha256 === group.asset.hash.slice(7));
    if (!metadata || metadata.byteSize !== group.asset.byteSize || metadata.mimeType !== group.asset.mime || !metadata.kinds.includes("raster")
      || group.references.some((reference) => !metadata.documentReferences.some((entry) => entry.pointer === reference.pointer && entry.usage === "raster" && entry.mode === "sha256-prefixed"))) throw new TypeError("배경 이미지의 아카이브 본문 참조가 없거나 달라요.");
    const bytes = await read(group.asset.hash);
    if (!bytes) throw new TypeError("아카이브에 필요한 배경 이미지 본문이 없어요.");
    await verifyStudioBg3dBackplateBytes(bytes, group.asset);
  }
}

export async function restoreStudioBg3dBackplateArchive(imported: ImportStudioProjectArchiveResult,
  store: typeof storeStudioBg3dBackplateBytes = storeStudioBg3dBackplateBytes): Promise<void> {
  const plan = collectStudioBg3dBackplateArchivePlan(imported.canonicalProject);
  if (JSON.stringify(plan) !== JSON.stringify(collectStudioBg3dBackplateArchivePlan(imported.project))) throw new TypeError("복원할 프로젝트의 배경 이미지 참조가 바뀌었어요.");
  const read = async (hash: `sha256:${string}`) => {
    const attachment = imported.attachments.get(hash.slice(7));
    return attachment ? new Uint8Array(await attachment.blob.arrayBuffer()) : null;
  };
  await verifyStudioBg3dBackplateArchive(imported.canonicalProject, read, imported.manifest.attachments);
  // 모든 본문의 검증을 마친 뒤 기존 CAS에 영구 저장하고, 그 후에만 프로젝트를 적용한다.
  for (const group of plan) {
    const bytes = await read(group.asset.hash);
    if (!bytes) throw new TypeError("복원할 배경 이미지가 사라졌어요.");
    await store(bytes, { expected: group.asset });
  }
}
