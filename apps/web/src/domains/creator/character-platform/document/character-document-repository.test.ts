import { describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { openStudioLocalDatabase } from "../../workspace/local-database";
import { requireStudioAtomicKeyValueDatabase } from "../../storage/studio-local-conditional-writes";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../../workspace/local-database-commit-outcome";
import { createCharacterDocumentSave } from "./character-document-save";

import { createStudioCharacterAsset, readStudioCharacterAssets, sceneUsesCharacterModel } from "../sculpt-workspace/studio-character-asset-library";
import { CharacterDocumentV3Repository } from "./character-document-repository";
import {
  createCharacterDocumentV2,
  projectCharacterRecipeV1,
} from "./character-document";
import { migrateCharacterDocumentV2ToV3, serializeCharacterDocumentV3 } from "./character-document-document";

import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { CharacterRecipe } from "../sculpt-workspace/character-sculpt-contract";

const recipe: CharacterRecipe = {
  version: 1,
  slots: {
    "face-shape": null, eyes: null, irises: null, nose: null, mouth: null, ears: null,
    hair: null, body: null, top: null, bottom: null, shoes: null, accessory: [],
    expression: null, pose: null, "hand-pose": null,
  },
  colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
  handSide: "both",
};

function document(revision = 1) {
  return migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:repository",
    model: {
      assetId: "hero", assetVersion: "1", contentSha256: null, mode: "canonical",
      topologyFamily: "toon-standard", topologyRevision: "topology:v1",
      rigRevision: "rig:v1", morphRevision: "morph:v1", rendererRevision: "renderer:v1",
    },
    compatibility: { grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "manifest:v1" },
    recipe: projectCharacterRecipeV1(recipe),
    colors: recipe.colors,
    revision,
    now: "2026-09-24T00:00:00.000Z",
  }));
}

function memoryStore() {
  const rows = new Map<string, string>();
  const store: StudioAsyncKeyValueStore = {
    get: async (key) => rows.get(key) ?? null,
    set: async (key, value) => { rows.set(key, value); },
    delete: async (key) => { rows.delete(key); },
  };
  return { rows, store };
}

describe("CharacterDocument V3 SQLite-WASM repository", () => {
  it("같은 원본을 동시에 읽은 두 컷은 실제 SQLite에서 처음 확정한 수정만 저장한다", async () => {
    const db = requireStudioAtomicKeyValueDatabase(await openStudioLocalDatabase({ vfs: "memory" }));
    const source = document(2);
    const left = document(3);
    const right = { ...left, look: { ...left.look, colors: { ...left.look.colors, iris: "#884466" } } };
    try {
      // 두 창 모두 같은 값을 읽은 시점에 진행을 풀어 읽기 이후 경쟁도 재현한다.
      let writes = 0;
      const { promise: both, resolve: release } = Promise.withResolvers<void>();
      const storeFactory = async (namespace: string) => {
        const store = db.asAsyncKeyValueStore(namespace);
        return {
          ...store,
          compareAndSet: async (id: string, previous: string | null, next: string | null) => {
            if (previous !== null) {
              if (++writes === 2) release();
              await both;
            }
            return db.kvCompareAndSet(namespace, id, previous, next);
          },
        };
      };
      const first = new CharacterDocumentV3Repository({ storeFactory });
      const second = new CharacterDocumentV3Repository({ storeFactory });
      await first.save(source);
      const results = await Promise.allSettled([
        first.save(left, { expectedStoredDocument: source }),
        second.save(right, { expectedStoredDocument: source }),
      ]);
      expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
      expect(results.find(r => r.status === "rejected")).toMatchObject({ reason: { code: "revision-conflict" } });
      const won = results[0].status === "fulfilled" ? left : right;
      const stale = won === left ? right : left;
      expect(await first.load(source.documentId)).toEqual(won);
      await expect(second.save(document(4), { expectedStoredDocument: stale, expectedStoredRevision: 3 }))
        .rejects.toMatchObject({ code: "revision-conflict" });
      expect(await first.load(source.documentId)).toEqual(won);
    } finally {
      await db.close();
    }
  });

  it.each(["확정", "미확정", "다른 컷"])("응답이 사라진 쓰기는 실제 저장본을 읽고 다음 편집을 처리한다 (%s)", async status => {
    const { store, rows } = memoryStore();
    const source = document(1);
    const requested = document(2);
    const newer = document(3);
    const foreign = { ...requested, look: { ...requested.look, colors: { ...requested.look.colors, iris: "#336688" } } };
    const repo = new CharacterDocumentV3Repository({ storeFactory: async () => store });
    await repo.save(source);
    const writer = createCharacterDocumentSave(repo, source, source);
    const delegated = store.set;
    store.set = vi.fn(delegated).mockImplementationOnce(async (key, value) => {
      if (status === "확정") rows.set(key, value);
      if (status === "다른 컷") rows.set(key, serializeCharacterDocumentV3(foreign));
      throw new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new Error("응답 없음"));
    });
    await expect(writer.save(requested)).rejects.toMatchObject({ code: "commit-outcome-unknown" });
    if (status === "다른 컷") {
      await expect(writer.save(newer)).rejects.toMatchObject({ code: "revision-conflict" });
      expect(await repo.load(source.documentId)).toEqual(foreign);
      expect(store.set).toHaveBeenCalledTimes(1);
    } else {
      await writer.save(newer);
      expect(await repo.load(source.documentId)).toEqual(newer);
      expect(store.set).toHaveBeenCalledTimes(2);
    }
  });

  it("저장소가 열리는 사이에 계정이 바뀌면 이전 문서는 어느 계정에도 쓰지 않는다", async () => {
    const { store, rows } = memoryStore();
    const { userId, authGeneration } = useApp.getState();
    const seen = new Set<string>();
    let switchUser = true;
    const repository = new CharacterDocumentV3Repository({
      storeFactory: async namespace => {
        seen.add(namespace);
        if (switchUser) {
          switchUser = false;
          useApp.setState({ userId: "subsequent", authGeneration: authGeneration + 1 });
        }
        return store;
      },
    });
    try {
      await expect(repository.save(document())).rejects.toMatchObject({ code: "session-changed" });
      expect(await repository.load(document().documentId)).toBeNull();
      expect(rows.size).toBe(0);
      expect(seen.size).toBe(2);
    } finally {
      useApp.setState({ userId, authGeneration });
    }
  });

  it("외형을 그대로 쓰는 컷이라도 원본이 없어졌다면 성공으로 반환하지 않는다", async () => {
    const { store } = memoryStore();
    const source = document();
    const repo = new CharacterDocumentV3Repository({ storeFactory: async () => store });
    await repo.save(source);
    const writer = createCharacterDocumentSave(repo, source, source);
    await repo.remove(source.documentId);
    await expect(writer.save(source)).rejects.toMatchObject({ code: "revision-conflict" });
    expect(await repo.load(source.documentId)).toBeNull();
  });

  it("round-trips a browser-authoritative document and recognizes unchanged saves", async () => {
    const memory = memoryStore();
    const repository = new CharacterDocumentV3Repository({ storeFactory: async () => memory.store });
    expect((await repository.save(document())).status).toBe("saved");
    expect((await repository.save(document())).status).toBe("unchanged");
    expect(await repository.load("character:repository")).toEqual(document());
    expect(memory.rows.size).toBe(1);
  });

  it("rejects stale or regressing writes without replacing durable data", async () => {
    const memory = memoryStore();
    const repository = new CharacterDocumentV3Repository({ storeFactory: async () => memory.store });
    await repository.save(document(3));
    await expect(repository.save(document(4), { expectedStoredRevision: 2 }))
      .rejects.toMatchObject({ code: "revision-conflict" });
    await expect(repository.save(document(2)))
      .rejects.toMatchObject({ code: "revision-regression" });
    expect((await repository.load("character:repository"))?.revision).toBe(3);
  });

  it("serializes overlapping writes per document", async () => {
    const memory = memoryStore();
    const gate = Promise.withResolvers<void>();
    let first = true;
    const store: StudioAsyncKeyValueStore = {
      ...memory.store,
      set: async (key, value) => {
        if (first) { first = false; await gate.promise; }
        memory.rows.set(key, value);
      },
    };
    const repository = new CharacterDocumentV3Repository({ storeFactory: async () => store });
    const one = repository.save(document(1));
    const two = repository.save(document(2));
    gate.resolve();
    await Promise.all([one, two]);
    expect((await repository.load("character:repository"))?.revision).toBe(2);
  });
});

describe("스튜디오 캐릭터 목록과 원고 배치 식별자", () => {
  it("같은 모델로 동시에 만든 두 캐릭터 외형을 별개 문서로 저장하고 새 목록에서도 유지한다", async () => {
    const { store } = memoryStore();
    const repository = new CharacterDocumentV3Repository({ storeFactory: async () => store });
    const ops = { store, save: repository.save.bind(repository), remove: repository.remove.bind(repository) };
    const source = document();
    const [left, right] = await Promise.all([
      createStudioCharacterAsset(source, "주인공", ops),
      createStudioCharacterAsset({ ...source, look: { ...source.look, colors: { hairBase: "#998877" } } }, "주인공", ops),
    ]);
    expect(left.asset.modelId).toBe(right.asset.modelId);
    expect(left.asset.documentId).not.toBe(right.asset.documentId);
    expect(await readStudioCharacterAssets(store)).toEqual([left.asset, right.asset]);
    expect(right.asset.name).toBe("주인공 (2)");
    expect((await repository.load(right.asset.documentId))?.look.colors.hairBase).toBe("#998877");
    expect((await repository.load(left.asset.documentId))?.look.colors).toEqual(source.look.colors);
  });

  it("목록 저장이 실패하면 반쪽짜리 새 캐릭터 문서를 남기지 않는다", async () => {
    const { store, rows } = memoryStore();
    const repository = new CharacterDocumentV3Repository({ storeFactory: async () => store });
    const index = { ...store, set: async () => { throw new Error("quota"); } };
    await expect(createStudioCharacterAsset(document(), "인물", {
      store: index, save: repository.save.bind(repository), remove: repository.remove.bind(repository),
    })).rejects.toThrow("quota");
    expect(rows.size).toBe(0);
  });

  it("다른 기본 모델·파일의 장면에는 선택한 캐릭터 식별자를 붙이지 않는다", () => {
    const entry = { id: "hero", name: "주인공", source: "sample" as const, createdAt: 0, updatedAt: 0, thumbnail: null };
    expect(sceneUsesCharacterModel({ source: "bundled", id: "hero", name: "주인공" }, entry)).toBe(true);
    expect(sceneUsesCharacterModel({ source: "bundled", id: "other", name: "주인공" }, entry)).toBe(false);
    expect(sceneUsesCharacterModel({ source: "bundled", id: "hero", name: "주인공" }, { ...entry, source: "memory" })).toBe(false);
  });
});
