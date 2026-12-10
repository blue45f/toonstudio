// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { createStoryWorkspaceDocument, STORY_BACKUP_MAX_BYTES } from "../story-workspace-document";
import {
  parseStoredStoryWorkspace, readStoryWorkspace, repairStoryWorkspace, saveStoryWorkspace,
  STORY_WORKSPACE_NAMESPACE, STORY_WORKSPACE_RECOVERY_NAMESPACE, type StoryWorkspaceStoragePort,
} from "../story-workspace-storage";

function sqlitePort() {
  const rows = new Map<string, string>();
  const address = (namespace: string, key: string) => namespace + "\u0000" + key;
  const read = (namespace: string, key: string) => rows.get(address(namespace, key)) ?? null;
  const write = (namespace: string, key: string, value: string) => { rows.set(address(namespace, key), value); };
  const cas = (namespace: string, key: string, expected: string | null, next: string | null) => {
    if (read(namespace, key) !== expected) return false;
    if (next === null) rows.delete(address(namespace, key)); else write(namespace, key, next);
    return true;
  };
  const port: StoryWorkspaceStoragePort = {
    kvGet: vi.fn(async (namespace, key) => read(namespace, key)),
    kvCompareAndSet: vi.fn(async (namespace, key, expected, next) => cas(namespace, key, expected, next)),
  };
  return { rows, read, write, cas, port };
}
const current = () => true;
const document = () => ({ ...createStoryWorkspaceDocument("원고\n-----\n두 번째 컷"), title: "작품", generatedText: "검토 중인 제안" });

describe("스토리 SQLite 저장의 원자적 보존 경계", () => {
  it("본문·설정·수정한 컷을 버전과 함께 저장하고 읽어서 확인한다", async () => {
    const store = sqlitePort();
    const story = document();
    const first = await saveStoryWorkspace("actor-a/document-a", story, null, current, store.port);
    expect(first.revision).toBe(1);
    expect((await readStoryWorkspace("actor-a/document-a", current, store.port))?.document).toEqual(story);
    const second = await saveStoryWorkspace("actor-a/document-a", { ...story, canvasText: "수정" }, first, current, store.port);
    expect(second.revision).toBe(2);
    expect(store.port.kvCompareAndSet).toHaveBeenLastCalledWith(STORY_WORKSPACE_NAMESPACE, "actor-a/document-a", first.raw, second.raw);
    expect(await readStoryWorkspace("actor-b/document-a", current, store.port)).toBeNull();
  });

  it("두 탭이 같은 버전으로 저장해도 한 요청만 기록되고 다른 원고는 충돌로 남는다", async () => {
    const store = sqlitePort();
    const previous = await saveStoryWorkspace("same", document(), null, current, store.port);
    const outcomes = await Promise.allSettled([
      saveStoryWorkspace("same", { ...document(), canvasText: "첫 탭" }, previous, current, store.port),
      saveStoryWorkspace("same", { ...document(), canvasText: "둘째 탭" }, previous, current, store.port),
    ]);
    expect(outcomes[0].status).toBe("fulfilled");
    expect(outcomes[1]).toMatchObject({ status: "rejected", reason: { code: "conflict" } });
    expect((await readStoryWorkspace("same", current, store.port))?.document.canvasText).toBe("첫 탭");
  });

  it("커밋 응답이 유실돼도 정확한 기록을 읽으면 성공을 확인하며 재전송하지 않는다", async () => {
    const store = sqlitePort();
    vi.mocked(store.port.kvCompareAndSet).mockImplementationOnce(async (...args) => {
      store.cas(...args);
      throw new Error("응답 유실");
    });
    const saved = await saveStoryWorkspace("ack", document(), null, current, store.port);
    expect(saved.revision).toBe(1);
    expect(store.port.kvCompareAndSet).toHaveBeenCalledTimes(1);
    expect(store.port.kvGet).toHaveBeenCalledTimes(1);
  });

  it("무시된 쓰기와 읽기 확인 실패를 저장됨으로 바꾸지 않는다", async () => {
    const store = sqlitePort();
    vi.mocked(store.port.kvCompareAndSet).mockResolvedValueOnce(true);
    await expect(saveStoryWorkspace("ignored", document(), null, current, store.port)).rejects.toMatchObject({ code: "unverified", attempted: { revision: 1 } });
    vi.mocked(store.port.kvGet).mockRejectedValueOnce(new Error("readback 실패"));
    await expect(saveStoryWorkspace("unknown", document(), null, current, store.port)).rejects.toMatchObject({ code: "unverified", attempted: { revision: 1 } });
    expect(store.read(STORY_WORKSPACE_NAMESPACE, "ignored")).toBeNull();
    expect(store.read(STORY_WORKSPACE_NAMESPACE, "unknown")).not.toBeNull();
  });

  it("계정 변경 뒤에는 추가 readback이나 저장을 요청하지 않는다", async () => {
    const store = sqlitePort();
    let allowed = true;
    vi.mocked(store.port.kvCompareAndSet).mockImplementationOnce(async (...args) => {
      const result = store.cas(...args); allowed = false; return result;
    });
    await expect(saveStoryWorkspace("old-owner", document(), null, () => allowed, store.port)).rejects.toMatchObject({ code: "scope-changed" });
    expect(store.port.kvGet).not.toHaveBeenCalled();
    await expect(saveStoryWorkspace("new-request", document(), null, () => allowed, store.port)).rejects.toMatchObject({ code: "scope-changed" });
    expect(store.port.kvCompareAndSet).toHaveBeenCalledTimes(1);
  });

  it("손상된 저장 값과 지원하지 않는 envelope를 그대로 보존한다", async () => {
    const store = sqlitePort();
    const raw = '{"version":1,"revision":1,"document":"잘린 원본"}';
    store.write(STORY_WORKSPACE_NAMESPACE, "damaged", raw);
    await expect(readStoryWorkspace("damaged", current, store.port)).rejects.toMatchObject({ code: "corrupt", originalRaw: raw });
    expect(store.read(STORY_WORKSPACE_NAMESPACE, "damaged")).toBe(raw);
    expect(() => parseStoredStoryWorkspace(JSON.stringify({ version: 1, revision: 1, document: document(), unknown: "미지원" }))).toThrow();
    expect(store.port.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("8MiB를 넘거나 잘못된 문서는 저장 호출 전에 거절한다", async () => {
    const store = sqlitePort();
    await expect(saveStoryWorkspace("large", { ...document(), canvasText: "가".repeat(Math.ceil(STORY_BACKUP_MAX_BYTES / 3)) }, null, current, store.port)).rejects.toThrow();
    await expect(saveStoryWorkspace("invalid", { ...document(), cuts: [...document().cuts].reverse() }, null, current, store.port)).rejects.toThrow();
    expect(store.port.kvCompareAndSet).not.toHaveBeenCalled();
    expect(store.port.kvGet).not.toHaveBeenCalled();
  });

  it("손상 원본 보관을 확인한 후 읽었던 값에만 원자적으로 복구를 적용한다", async () => {
    const store = sqlitePort();
    const raw = "{손상 원본";
    const story = document();
    store.write(STORY_WORKSPACE_NAMESPACE, "repair", raw);
    const saved = await repairStoryWorkspace("repair", story, raw, current, store.port);
    expect(saved.document).toEqual(story);
    expect(store.read(STORY_WORKSPACE_RECOVERY_NAMESPACE, "repair")).toBe(raw);
    expect(store.port.kvCompareAndSet).toHaveBeenNthCalledWith(1, STORY_WORKSPACE_RECOVERY_NAMESPACE, "repair", null, raw);
    expect(store.port.kvCompareAndSet).toHaveBeenNthCalledWith(2, STORY_WORKSPACE_NAMESPACE, "repair", raw, saved.raw);
  });

  it("원본 보관 도중 다른 탭이 기록하면 복구가 그 원고를 덮지 않는다", async () => {
    const store = sqlitePort();
    const original = "{old";
    const other = JSON.stringify({ version: 1, revision: 9, document: { ...document(), canvasText: "다른 탭의 최신 원고" } });
    store.write(STORY_WORKSPACE_NAMESPACE, "repair-race", original);
    vi.mocked(store.port.kvCompareAndSet).mockImplementationOnce(async (...args) => {
      const result = store.cas(...args);
      store.write(STORY_WORKSPACE_NAMESPACE, "repair-race", other);
      return result;
    });
    await expect(repairStoryWorkspace("repair-race", document(), original, current, store.port)).rejects.toMatchObject({ code: "conflict", originalRaw: other });
    expect(store.read(STORY_WORKSPACE_NAMESPACE, "repair-race")).toBe(other);
    expect(store.read(STORY_WORKSPACE_RECOVERY_NAMESPACE, "repair-race")).toBe(original);
  });

  it("기존 보관본이 다르거나 보관 확인이 실패하면 현재 저장 원본을 교체하지 않는다", async () => {
    const store = sqlitePort();
    store.write(STORY_WORKSPACE_NAMESPACE, "protected", "{current");
    store.write(STORY_WORKSPACE_RECOVERY_NAMESPACE, "protected", "{older-original");
    await expect(repairStoryWorkspace("protected", document(), "{current", current, store.port)).rejects.toMatchObject({ code: "unavailable" });
    expect(store.read(STORY_WORKSPACE_NAMESPACE, "protected")).toBe("{current");
    expect(store.read(STORY_WORKSPACE_RECOVERY_NAMESPACE, "protected")).toBe("{older-original");
    expect(store.port.kvCompareAndSet).toHaveBeenCalledTimes(1);
  });
});
