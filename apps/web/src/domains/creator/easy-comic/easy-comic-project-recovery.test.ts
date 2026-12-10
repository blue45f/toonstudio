// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createStarterEasyComicProject } from "./easy-comic-director";
import { createEasyComicLibraryController, type EasyComicLibraryController } from "./easy-comic-project-controller";
import { readEasyComicLibrary, type EasyComicLibraryStorage } from "./easy-comic-project-library";
import {
  createEasyComicRecoveryRepository, easyComicRecoveryRepository, type EasyComicRecoveryRepository, type EasyComicRecoveryStorage,
} from "./easy-comic-project-recovery";

const controllers: EasyComicLibraryController[] = [];
const repositories: EasyComicRecoveryRepository[] = [];
afterEach(async () => {
  controllers.forEach(controller => controller.dispose());
  await Promise.all(controllers.map(controller => controller.save()));
  controllers.length = 0;
  for (const repository of repositories) {
    for (const owner of ["writer", "another", null]) {
      try { const record = repository.read(owner); if (record) repository.clear(record); } catch { /* 손상 기록을 지우지 않는다. */ }
    }
  }
  repositories.length = 0;
  sessionStorage.clear();
  localStorage.clear();
});
function recovery(storage: EasyComicRecoveryStorage | null = null) {
  const repository = createEasyComicRecoveryRepository(() => storage);
  repositories.push(repository);
  return repository;
}
function memorySession() {
  const data = new Map<string, string>();
  return { data, storage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  } };
}
function primary() {
  const data = new Map<string, string>();
  let writable = true;
  const storage: EasyComicLibraryStorage = {
    getItem: key => data.get(key) ?? null,
    setItem(key, value) { if (!writable) throw new Error("SQLite 쓰기 실패"); data.set(key, value); },
  };
  return { storage, setWritable: (value: boolean) => { writable = value; } };
}
async function ready(storage: EasyComicLibraryStorage, repository: EasyComicRecoveryRepository,
  actorId: string | null = "writer", isCurrent = () => true) {
  const controller = createEasyComicLibraryController({ actorId, isCurrent, storage, recovery: repository });
  controllers.push(controller);
  controller.activate();
  await controller.load();
  expect(controller.getSnapshot().phase).toBe("ready");
  return controller;
}

describe("쉬운 만화의 미저장 복구 초안", () => {
  it("제품 기본 복구 포트는 계정별 sessionStorage만 사용하고 저장 revision을 확정하지 않는다", () => {
    const repository = easyComicRecoveryRepository();
    repositories.push(repository);
    const key = "toonstudio:easy-comic:recovery:v1:actor:writer";
    localStorage.setItem("preserved-document", "원래 정본은 보존");
    const project = createStarterEasyComicProject();
    const record = repository.write({ ownerId: "writer", project, folder: "미저장", revision: null });
    expect(sessionStorage.getItem(key)).toBe(record.raw);
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem("preserved-document")).toBe("원래 정본은 보존");
    const reopened = recovery(sessionStorage);
    expect(reopened.read("writer")?.draft).toEqual({ ownerId: "writer", project, folder: "미저장", revision: null });
    expect(reopened.read("another")).toBeNull();
    expect(reopened.read(null)).toBeNull();
  });

  it("SQLite 저장 실패 후 SPA 화면을 떠나 다시 열어도 마지막 대사·제목·폴더를 보존한다", async () => {
    const disk = primary();
    const session = memorySession();
    const first = await ready(disk.storage, recovery(session.storage));
    await first.save();
    disk.setWritable(false);
    first.editProject(project => ({ ...project, title: "아직 기기에 저장하지 못한 원고",
      panels: project.panels.map((panel, index) => index === 0 ? { ...panel, bubble: { ...panel.bubble, text: "마지막으로 입력한 대사" } } : panel),
    }));
    first.setFolder("복구할 폴더");
    const expected = first.getSnapshot().project;
    first.dispose();
    expect(await first.save()).toBe(false);
    // 새로운 복구 repository는 메모리 참조 없이 sessionStorage의 검증된 초안을 읽는다.
    const repository = recovery(session.storage);
    const reopened = await ready(disk.storage, repository);
    expect(reopened.getSnapshot().project).toEqual(expected);
    expect(reopened.getSnapshot().folder).toBe("복구할 폴더");
    expect(reopened.getSnapshot().dirty).toBe(true);
    expect(await reopened.save()).toBe(false);
    expect(repository.read("writer")?.draft.project).toEqual(expected);
    disk.setWritable(true);
    expect(await reopened.retrySave()).toBe(true);
    expect(repository.read("writer")).toBeNull();
    expect(session.data.size).toBe(0);
    expect((await readEasyComicLibrary("writer", () => true, disk.storage)).entries[0]?.project).toEqual(expected);
  });

  it("sessionStorage가 차단돼도 탭 메모리 복구와 화면 이동 후 종료 경고를 유지한다", async () => {
    const disk = primary();
    const repository = recovery({
      getItem() { throw new Error("저장소 차단"); },
      setItem() { throw new Error("저장소 차단"); },
      removeItem() { throw new Error("저장소 차단"); },
    });
    const first = await ready(disk.storage, repository);
    disk.setWritable(false);
    first.editProject(project => ({ ...project, title: "탭에 남겨야 하는 원고" }));
    first.dispose();
    await first.save();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    const reopened = await ready(disk.storage, repository);
    expect(reopened.getSnapshot().project.title).toBe("탭에 남겨야 하는 원고");
    disk.setWritable(true);
    await reopened.save();
    expect(repository.read("writer")).toBeNull();
  });

  it("주 저장소를 읽을 수 없어도 검증된 복구 원고를 열어 JSON 보관과 추가 편집을 허용한다", async () => {
    const repository = recovery();
    const project = { ...createStarterEasyComicProject(), title: "저장소 장애 중 복구 원고" };
    repository.write({ ownerId: "writer", project, folder: "복구", revision: 1 });
    const unavailable: EasyComicLibraryStorage = {
      getItem() { throw new Error("SQLite 읽기 실패"); },
      setItem() { throw new Error("SQLite 쓰기 실패"); },
    };
    const controller = await ready(unavailable, repository);
    expect(controller.getSnapshot().project.title).toBe("저장소 장애 중 복구 원고");
    expect(controller.getSnapshot().error).toBe("unavailable");
    expect(controller.getSnapshot().dirty).toBe(true);
    controller.editProject(previous => ({ ...previous, title: "장애 중에도 보존할 추가 편집" }));
    expect(repository.read("writer")?.draft.project.title).toBe("장애 중에도 보존할 추가 편집");
    expect(await controller.save()).toBe(false);
    expect(controller.getSnapshot().project.title).toBe("장애 중에도 보존할 추가 편집");
  });

  it("계정 전환 전에 보존한 초안은 다른 계정에 표시하지 않고 본인에게만 복구한다", async () => {
    const disk = primary();
    const repository = recovery();
    let current = true;
    const first = await ready(disk.storage, repository, "writer", () => current);
    first.editProject(project => ({ ...project, title: "원래 계정의 비공개 원고" }));
    current = false;
    first.dispose();
    const another = await ready(disk.storage, repository, "another");
    expect(another.getSnapshot().project.title).not.toBe("원래 계정의 비공개 원고");
    const returned = await ready(disk.storage, repository);
    expect(returned.getSnapshot().project.title).toBe("원래 계정의 비공개 원고");
    expect(returned.getSnapshot().dirty).toBe(true);
    await returned.save();
  });

  it("다른 탭에서 바뀐 주 저장본을 복구 초안으로 덮지 않고 충돌 사본으로 보존한다", async () => {
    const disk = primary();
    const repository = recovery();
    let firstCurrent = true;
    const first = await ready(disk.storage, repository, "writer", () => firstCurrent);
    await first.save();
    const id = first.getSnapshot().project.id;
    first.editProject(project => ({ ...project, title: "이 탭의 미저장 편집" }));
    firstCurrent = false;
    first.dispose();
    const other = await ready(disk.storage, recovery());
    other.editProject(project => ({ ...project, title: "다른 탭의 새 원고" }));
    await other.save();
    const restored = await ready(disk.storage, repository);
    expect(restored.getSnapshot().error).toBe("conflict");
    expect(restored.getSnapshot().project.title).toBe("이 탭의 미저장 편집");
    expect(await restored.save()).toBe(false);
    expect(await restored.duplicateProject("복구 사본")).toBe(true);
    const library = await readEasyComicLibrary("writer", () => true, disk.storage);
    expect(library.entries.find(entry => entry.project.id === id)?.project.title).toBe("다른 탭의 새 원고");
    expect(library.entries.some(entry => entry.project.title === "이 탭의 미저장 편집 복구 사본")).toBe(true);
    expect(repository.read("writer")).toBeNull();
  });

  it("오래된 저장 확인은 나중에 입력한 복구 원고를 지우지 않는다", () => {
    const session = memorySession();
    const repository = recovery(session.storage);
    const project = createStarterEasyComicProject();
    const previous = repository.write({ ownerId: "writer", project, folder: "", revision: 1 });
    const latest = repository.write({ ownerId: "writer", project: { ...project, title: "새 입력" }, folder: "", revision: 1 });
    repository.clear(previous);
    expect(repository.read("writer")).toBe(latest);
    expect([...session.data.values()][0]).toContain("새 입력");
  });

  it("손상되거나 소유자가 다른 복구 초안을 버리거나 덮어쓰지 않는다", () => {
    const session = memorySession();
    const first = recovery(session.storage);
    const record = first.write({ ownerId: "writer", project: createStarterEasyComicProject(), folder: "", revision: 1 });
    const key = [...session.data.keys()][0];
    if (!key) throw new Error("복구 키 없음");
    const bad = record.raw.replace('"ownerId":"writer"', '"ownerId":"another"');
    session.data.set(key, bad);
    const fresh = recovery(session.storage);
    expect(() => fresh.read("writer")).toThrow("invalid");
    expect(session.data.get(key)).toBe(bad);
  });

  it("손상된 sidecar를 보존하면서 정상 주 보관함을 열고 새 편집도 저장한다", async () => {
    const disk = primary();
    const session = memorySession();
    const initial = recovery(session.storage);
    const controller = await ready(disk.storage, initial);
    controller.editProject(project => ({ ...project, title: "정상 주 저장본" }));
    await controller.save();
    initial.write({ ownerId: "writer", project: controller.getSnapshot().project, folder: "", revision: 1 });
    const key = [...session.data.keys()][0];
    if (!key) throw new Error("복구 키 없음");
    const malformed = '{"version":1,"project":"잘린 복구 JSON"';
    session.data.set(key, malformed);
    const restored = await ready(disk.storage, recovery(session.storage));
    expect(restored.getSnapshot().project.title).toBe("정상 주 저장본");
    expect(restored.getSnapshot().error).toBe("invalid");
    restored.editProject(project => ({ ...project, title: "정상적으로 이어서 편집" }));
    expect(session.data.get(key)).toBe(malformed);
    expect(await restored.save()).toBe(true);
    expect(session.data.get(key)).toBe(malformed);
    const reopened = await ready(disk.storage, recovery(session.storage));
    expect(reopened.getSnapshot().project.title).toBe("정상적으로 이어서 편집");
    expect(session.data.get(key)).toBe(malformed);
  });

  it("최신 sidecar 쓰기가 quota로 실패해도 주 저장 완료 후 확인된 이전 초안을 남기지 않는다", async () => {
    const disk = primary();
    const session = memorySession();
    let full = false;
    const limited: EasyComicRecoveryStorage = {
      getItem: session.storage.getItem, removeItem: session.storage.removeItem,
      setItem(key, value) {
        if (full) throw new DOMException("복구 공간 부족", "QuotaExceededError");
        session.storage.setItem(key, value);
      },
    };
    const repository = recovery(limited);
    const controller = await ready(disk.storage, repository);
    await controller.save();
    controller.editProject(project => ({ ...project, title: "이전 입력 A" }));
    expect([...session.data.values()][0]).toContain("이전 입력 A");
    full = true;
    controller.editProject(project => ({ ...project, title: "최신 입력 B" }));
    expect(repository.read("writer")?.draft.project.title).toBe("최신 입력 B");
    expect([...session.data.values()][0]).toContain("이전 입력 A");
    expect(await controller.save()).toBe(true);
    expect(session.data.size).toBe(0);
    const reopened = await ready(disk.storage, recovery(limited));
    expect(reopened.getSnapshot().project.title).toBe("최신 입력 B");
    expect(reopened.getSnapshot().error).toBeNull();
    expect(reopened.getSnapshot().dirty).toBe(false);
  });
});
