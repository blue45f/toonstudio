import { openStudioLocalDatabase } from "../workspace/local-database";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { importVerifiedBg3dModelsAtomicallyWithDispositionV12 } from "./bg3d-model-library";
import { createStudioBg3dLibrariesAuthority, type StudioBg3dLibrariesRunExclusive } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { createStudioBg3dMaterialLibraryRepository } from "./studio-bg3d-material-library-repository";
import { collectStudioBg3dMaterialRows } from "./studio-bg3d-material-editing-plan";
import { createSceneGlbFixture } from "./studio-bg3d-scene-glb.test-fixture";

/** 실제 SQLite WASM과 실제 CAS codec을 사용한다. 파일 시스템만 명시적으로 메모리 테스트 seam이다. */
export async function createPersonalMaterialFixture() {
  const database = await openStudioLocalDatabase({ vfs: "memory", memoryFilename: `materials-${crypto.randomUUID()}.sqlite3` });
  let tail: Promise<unknown> = Promise.resolve(), time = 1_000, ordinal = 0;
  const exclusive: StudioBg3dLibrariesRunExclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task, task); tail = result.catch(() => undefined); return result;
  };
  const fs = createStudioOpfsMemoryFileSystem(), assets = createStudioOpfsAssetStore({ fs, now: () => time });
  const authority = createStudioBg3dLibrariesAuthority({ acquireDatabase: async () => database, acquireAssetStore: async () => assets,
    runExclusive: exclusive, now: () => time, orphanGraceMs: 0, allowNonDurableAssetStoreForTests: true });
  const source = await createSceneGlbFixture();
  if (!source.record || !source.entry) throw new Error("검증한 모델 fixture 필요");
  const disposition = await importVerifiedBg3dModelsAtomicallyWithDispositionV12([{ file: new File([source.record.blob], "재질 원본.glb", { type: source.record.mime }),
    rights: source.record.rights, expectedSha256: source.record.contentHash, ingress: { kind: "studio-generated", modelFileExport: "allowed" } }],
  { authority, executionBackend: "direct" });
  const record = disposition.records[0];
  const row = collectStudioBg3dMaterialRows(source.runtime.current.document, new Map([[source.record.contentHash, source.entry.root]]))[0];
  if (!record || !row) throw new Error("저장한 모델 재질 fixture 필요");
  const definition = { ...row.definition, settings: { ...row.definition.settings, colorMode: "replace", color: "#2369ab", colorStrength: 1,
    roughness: 0.25, metalness: 0.4 } } satisfies typeof row.definition;
  const createRepository = () => createStudioBg3dMaterialLibraryRepository({ authority, idFactory: () => `material-${++ordinal}` });
  const repository = createRepository();
  return { database, assets, fs, authority, source, record, definition, disposition, repository, createRepository,
    advance: () => { time += 1; }, dispose: () => database.close(),
    save: (owner = "user:one", name = "금속 재질") => repository.save({ owner, name, definition, record }) };
}
