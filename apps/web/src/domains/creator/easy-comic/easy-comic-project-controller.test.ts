// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStarterEasyComicProject, exportEasyComicJson } from "./easy-comic-director";
import { createEasyComicLibraryController, type EasyComicLibraryController } from "./easy-comic-project-controller";
import { easyComicLibraryKey, readEasyComicLibrary, type EasyComicLibraryStorage } from "./easy-comic-project-library";

const controllers: EasyComicLibraryController[] = [];
afterEach(() => {
  controllers.forEach(controller => controller.dispose());
  controllers.length = 0;
  vi.useRealTimers();
});
function memory() {
  const data = new Map<string, string>();
  const storage: EasyComicLibraryStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
  return { storage, data };
}
async function ready(storage: EasyComicLibraryStorage, actorId: string | null = "writer") {
  const controller = createEasyComicLibraryController({ actorId, isCurrent: () => true, storage });
  controllers.push(controller);
  controller.activate();
  await controller.load();
  expect(controller.getSnapshot().phase).toBe("ready");
  return controller;
}

describe("쉬운 만화 저장·복원 컨트롤러", () => {
  it("제목·폴더·대사 편집을 저장하고 새 컨트롤러에서 같은 작품을 복원한다", async () => {
    const { storage } = memory();
    const controller = await ready(storage);
    controller.editProject(project => ({
      ...project, title: "다시 열 작품",
      panels: project.panels.map((panel, index) => index === 0 ? { ...panel, bubble: { ...panel.bubble, text: "원문 대사" } } : panel),
    }));
    controller.setFolder("1학년");
    expect(await controller.save()).toBe(true);
    const restored = await ready(storage);
    expect(restored.getSnapshot().project).toEqual(controller.getSnapshot().project);
    expect(restored.getSnapshot().folder).toBe("1학년");
    expect(restored.getSnapshot().dirty).toBe(false);
  });

  it("400ms 뒤 자동 저장하며 실행 취소·다시 실행 결과도 저장한다", async () => {
    vi.useFakeTimers();
    const { storage } = memory();
    const controller = await ready(storage);
    const original = controller.getSnapshot().project.title;
    controller.editProject(project => ({ ...project, title: "수정" }));
    await vi.advanceTimersByTimeAsync(400);
    expect(controller.getSnapshot().dirty).toBe(false);
    controller.undo();
    expect(controller.getSnapshot().project.title).toBe(original);
    controller.redo();
    expect(controller.getSnapshot().project.title).toBe("수정");
    await controller.save();
    expect((await readEasyComicLibrary("writer", () => true, storage)).entries[0]?.project.title).toBe("수정");
  });

  it("저장 중 뒤따른 입력도 다음 revision으로 기록한다", async () => {
    const data = new Map<string, string>();
    let writes = 0;
    let release = () => {};
    let entered = () => {};
    const paused = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    const storage: EasyComicLibraryStorage = {
      getItem: key => data.get(key) ?? null,
      async setItem(key, value) {
        writes += 1;
        if (writes === 1) { entered(); await paused; }
        data.set(key, value);
      },
    };
    const controller = await ready(storage);
    controller.editProject(project => ({ ...project, title: "첫 입력" }));
    const saving = controller.save();
    await started;
    controller.editProject(project => ({ ...project, title: "늦게 입력한 원문" }));
    release();
    expect(await saving).toBe(true);
    expect(controller.getSnapshot().revision).toBe(2);
    expect(controller.getSnapshot().dirty).toBe(false);
    expect((await readEasyComicLibrary("writer", () => true, storage)).entries[0]?.project.title).toBe("늦게 입력한 원문");
  });

  it("저장 충돌 뒤 사본을 만들어 원격 탭의 최신 내용과 현재 편집을 함께 보존한다", async () => {
    const { storage } = memory();
    const first = await ready(storage);
    await first.save();
    const stale = await ready(storage);
    const originalId = first.getSnapshot().project.id;
    first.editProject(project => ({ ...project, title: "다른 탭의 원문" }));
    await first.save();
    stale.editProject(project => ({ ...project, title: "이 탭의 미저장 원문" }));
    expect(await stale.save()).toBe(false);
    expect(stale.getSnapshot().error).toBe("conflict");
    expect(await stale.duplicateProject("사본")).toBe(true);
    const library = await readEasyComicLibrary("writer", () => true, storage);
    expect(library.entries).toHaveLength(2);
    expect(library.entries.find(entry => entry.project.id === originalId)?.project.title).toBe("다른 탭의 원문");
    expect(stale.getSnapshot().project.title).toBe("이 탭의 미저장 원문 사본");
    expect(stale.getSnapshot().project.id).not.toBe(originalId);
  });

  it("JSON 가져오기는 새 ID로 저장하고 기존 작품과 잘못된 파일을 만났을 때 현재 편집을 유지한다", async () => {
    const { storage } = memory();
    const controller = await ready(storage);
    controller.editProject(project => ({ ...project, title: "보존할 현재 작품" }));
    const previousId = controller.getSnapshot().project.id;
    const imported = { ...createStarterEasyComicProject(), title: "가져온 작품" };
    expect(await controller.importJson(exportEasyComicJson(imported))).toBe(true);
    expect(controller.getSnapshot().project.id).not.toBe(imported.id);
    const importedId = controller.getSnapshot().project.id;
    expect(await controller.importJson("{bad json")).toBe(false);
    expect(controller.getSnapshot().project.id).toBe(importedId);
    expect((await readEasyComicLibrary("writer", () => true, storage)).entries.find(entry => entry.project.id === previousId)?.project.title).toBe("보존할 현재 작품");
    expect(await controller.openProject(previousId)).toBe(true);
    expect(controller.getSnapshot().project.title).toBe("보존할 현재 작품");
  });

  it("최근 작품 ID 기록에 실패하면 현재 작품을 유지하고 재시도 뒤 같은 판본을 복원한다", async () => {
    const { storage } = memory();
    const controller = await ready(storage);
    expect(await controller.save()).toBe(true);
    const first = controller.getSnapshot();
    expect(await controller.newProject()).toBe(true);
    const second = controller.getSnapshot();
    const originalWrite = storage.setItem;
    storage.setItem = () => { throw Error("저장 공간 없음"); };
    expect(await controller.openProject(first.project.id)).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({ project: second.project, revision: second.revision,
      dirty: false, switching: false, error: "unavailable" });
    storage.setItem = originalWrite;
    expect(await controller.openProject(first.project.id)).toBe(true);
    const restored = await ready(storage);
    expect(restored.getSnapshot()).toMatchObject({ project: first.project, revision: first.revision,
      entries: second.entries, dirty: false, error: null });
  });

  it("다른 작품을 열기 전 저장 실패가 나면 현재 미저장 편집을 그대로 둔다", async () => {
    const { storage } = memory();
    const controller = await ready(storage);
    await controller.save();
    const previousId = controller.getSnapshot().project.id;
    await controller.newProject();
    controller.editProject(project => ({ ...project, title: "아직 저장 못한 작품" }));
    const currentId = controller.getSnapshot().project.id;
    const originalWrite = storage.setItem;
    storage.setItem = () => { throw Error("저장 공간 없음"); };
    expect(await controller.openProject(previousId)).toBe(false);
    expect(controller.getSnapshot().project.id).toBe(currentId);
    expect(controller.getSnapshot().project.title).toBe("아직 저장 못한 작품");
    expect(controller.getSnapshot().dirty).toBe(true);
    storage.setItem = originalWrite;
    await controller.save();
  });

  it("화면을 떠날 때 같은 계정의 마지막 편집을 저장한다", async () => {
    const { storage } = memory();
    const controller = await ready(storage);
    controller.editProject(project => ({ ...project, title: "화면 이동 직전 입력" }));
    controller.dispose();
    expect(controller.isActive()).toBe(false);
    await controller.save();
    expect((await readEasyComicLibrary("writer", () => true, storage)).entries[0]?.project.title).toBe("화면 이동 직전 입력");
  });

  it("계정 전환 뒤 완료된 읽기를 표시하지 않고 이전 컨트롤러의 편집·저장을 막는다", async () => {
    const { storage, data } = memory();
    const seeded = await ready(storage, "old-account");
    await seeded.save();
    let current = true;
    let release = () => {};
    let entered = () => {};
    const paused = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    let writes = 0;
    const delayed: EasyComicLibraryStorage = {
      async getItem(key) { entered(); await paused; return data.get(key) ?? null; },
      setItem() { writes += 1; },
    };
    const controller = createEasyComicLibraryController({ actorId: "old-account", isCurrent: () => current, storage: delayed });
    controllers.push(controller);
    controller.activate();
    const loading = controller.load();
    await started;
    current = false;
    release();
    await loading;
    expect(controller.getSnapshot().phase).toBe("loading");
    expect(await controller.save()).toBe(false);
    controller.editProject(project => ({ ...project, title: "이전 계정의 지연 편집" }));
    expect(controller.getSnapshot().project.title).not.toBe("이전 계정의 지연 편집");
    expect(writes).toBe(0);
    expect(data.has(easyComicLibraryKey("old-account"))).toBe(true);
  });

  it("복제 중 자동저장 타이머가 만료돼도 원본 revision을 사본에 적용하지 않는다", async () => {
    vi.useFakeTimers();
    const data = new Map<string, string>();
    let release = () => {};
    let entered = () => {};
    const paused = new Promise<void>(resolve => { release = resolve; });
    const copying = new Promise<void>(resolve => { entered = resolve; });
    let held = false;
    const storage: EasyComicLibraryStorage = {
      getItem: key => data.get(key) ?? null,
      async setItem(key, value) {
        if (!held && value.includes('"title":"복제 직전 편집 사본"')) {
          held = true;
          entered();
          await paused;
        }
        data.set(key, value);
      },
    };
    const controller = await ready(storage);
    await controller.save();
    const originalId = controller.getSnapshot().project.id;
    controller.editProject(project => ({ ...project, title: "복제 직전 편집" }));
    const duplicate = controller.duplicateProject("사본");
    await copying;
    await vi.advanceTimersByTimeAsync(450);
    expect(controller.getSnapshot().project.id).toBe(originalId);
    release();
    expect(await duplicate).toBe(true);
    await controller.save();
    expect(controller.getSnapshot().revision).toBe(1);
    expect(controller.getSnapshot().dirty).toBe(false);
    expect(controller.getSnapshot().error).toBeNull();
    expect(controller.getSnapshot().project.id).not.toBe(originalId);
    const library = await readEasyComicLibrary("writer", () => true, storage);
    expect(library.entries.find(entry => entry.project.id === originalId)?.project.title).toBe("복제 직전 편집");
    expect(library.entries).toHaveLength(2);
  });
});
