import { beforeEach, describe, expect, it, vi } from "vitest";

import { fixtureDocument } from "../project/character-project.test-fixture";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../../workspace/local-database-commit-outcome";
import { createStudioCharacterAsset, prepareStudioCharacterAsset, readStudioCharacterAssets } from "./studio-character-asset-library";

import type { CharacterDocumentV3 } from "../document/character-document-document";

const account = vi.hoisted(() => ({ userId: "a", authGeneration: 1 }));
vi.mock("@/shared/lib/store", () => ({ useApp: { getState: () => account } }));

beforeEach(() => { account.userId = "a"; account.authGeneration = 1; });

function library() {
  const documents = new Map<string, CharacterDocumentV3>();
  let list: string | null = null;
  const store = {
    get: vi.fn(async () => list),
    set: vi.fn(async (_key: string, raw: string) => { list = raw; }),
    delete: vi.fn(async () => { list = null; }),
  };
  const ops = {
    store,
    save: vi.fn(async (document: CharacterDocumentV3) => {
      if (documents.has(document.documentId)) return { status: "unchanged" };
      documents.set(document.documentId, document);
      return { status: "saved" };
    }),
    remove: vi.fn(async (id: string) => { documents.delete(id); }),
  };
  return { ops, documents, setList: (raw: string) => { list = raw; } };
}

describe("캐릭터 문서와 보관함 등록", () => {
  it.each([true, false])("목록 기록 여부가 %s인 채 응답을 잃어도 같은 문서를 한 번만 등록한다", async committed => {
    const { ops, documents, setList } = library();
    const source = fixtureDocument();
    const original = JSON.stringify(source);
    const request = prepareStudioCharacterAsset(source, "시안");
    const save = () => createStudioCharacterAsset(source, "시안", ops, request);
    const failure = new StudioLocalDatabaseCommitOutcomeUnknownError("kvSet", new Error("응답 유실"));
    ops.store.set.mockImplementationOnce(async (_key, raw) => {
      if (committed) setList(raw);
      throw failure;
    });
    await expect(save()).rejects.toBe(failure);
    expect(ops.remove).not.toHaveBeenCalled();
    expect(ops.store.set).toHaveBeenCalledOnce();
    expect(documents.get(request.document.documentId)).toEqual(request.document);
    const recovered = await save();
    expect(recovered.asset).toMatchObject({ name: "시안", documentId: request.document.documentId });
    expect(await readStudioCharacterAssets(ops.store)).toEqual([recovered.asset]);
    expect(ops.store.set).toHaveBeenCalledTimes(committed ? 1 : 2);
    expect(documents.size).toBe(1);
    expect(documents.has(source.documentId)).toBe(false);
    expect(JSON.stringify(source)).toBe(original);
  });

  it("문서 저장 결과가 불명확하면 다음 목록 쓰기 실패로 기존 문서를 지우지 않는다", async () => {
    const { ops, documents } = library();
    const source = fixtureDocument();
    const request = prepareStudioCharacterAsset(source, "은하");
    const save = () => createStudioCharacterAsset(source, "은하", ops, request);
    ops.save.mockImplementationOnce(async document => {
      documents.set(document.documentId, document);
      throw new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new Error("응답 유실"));
    });
    await expect(save()).rejects.toMatchObject({ code: "commit-outcome-unknown" });
    expect(ops.store.set).not.toHaveBeenCalled();
    ops.store.set.mockRejectedValueOnce(new Error("quota"));
    await expect(save()).rejects.toThrow("quota");
    expect(ops.remove).not.toHaveBeenCalled();
    expect(documents.size).toBe(1);
    expect((await save()).asset.documentId).toBe(request.document.documentId);
  });

  it("목록 첫 쓰기 실패가 확정되면 그 요청에서 새로 만든 문서만 되돌린다", async () => {
    const { ops, documents } = library();
    const source = fixtureDocument();
    documents.set(source.documentId, source);
    ops.store.set.mockRejectedValueOnce(new Error("quota"));
    await expect(createStudioCharacterAsset(source, "새 인물", ops)).rejects.toThrow("quota");
    expect(ops.remove).toHaveBeenCalledOnce();
    expect([...documents.values()]).toEqual([source]);
  });

  it("문서를 쓰는 동안 계정이 바뀌었다가 복귀해도 목록 추가와 삭제를 모두 막는다", async () => {
    const { ops } = library();
    const source = fixtureDocument();
    const request = prepareStudioCharacterAsset(source, "원본");
    const save = () => createStudioCharacterAsset(source, "원본", ops, request);
    ops.save.mockImplementationOnce(async () => {
      account.authGeneration += 2;
      return { status: "saved" };
    });
    await expect(save()).rejects.toThrow("계정이 바뀌어");
    await expect(save()).rejects.toThrow("계정이 바뀌어");
    expect(ops.save).toHaveBeenCalledOnce();
    expect(ops.store.set).not.toHaveBeenCalled();
    expect(ops.remove).not.toHaveBeenCalled();
  });

  it("교체된 작업에서 대기하던 목록 읽기와 쓰기는 새 계정으로 이어지지 않는다", async () => {
    const { ops } = library();
    const source = fixtureDocument();
    ops.store.get.mockImplementationOnce(async () => { account.userId = "b"; return null; });
    await expect(createStudioCharacterAsset(source, "원본", ops)).rejects.toThrow("계정이 바뀌어");
    expect(ops.save).not.toHaveBeenCalled();
    expect(ops.store.set).not.toHaveBeenCalled();
  });
});
