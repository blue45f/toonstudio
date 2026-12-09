// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEasyComicLibraryController, type EasyComicLibraryController } from "./easy-comic-project-controller";

const runtime = vi.hoisted(() => ({
  acquire: vi.fn(), ownership: vi.fn(), retry: vi.fn(),
}));
vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: runtime.acquire,
  resetFailedStudioLocalDatabaseOwnership: runtime.ownership,
  retryFailedStudioLocalDatabaseOpen: runtime.retry,
}));

const controllers: EasyComicLibraryController[] = [];
const data = new Map<string, string>();
const database = { asAsyncKeyValueStore: () => ({
  get: async (key: string) => data.get(key),
  set: async (key: string, value: string) => { data.set(key, value); },
}) };
beforeEach(() => {
  data.clear();
  runtime.acquire.mockReset().mockResolvedValue(database);
  runtime.ownership.mockReset().mockResolvedValue(false);
  runtime.retry.mockReset().mockImplementation(async () => {
    runtime.acquire.mockResolvedValue(database);
    return true;
  });
});
afterEach(() => { controllers.forEach(controller => controller.dispose()); controllers.length = 0; });
function create(isCurrent = () => true) {
  const controller = createEasyComicLibraryController({ actorId: "writer", isCurrent });
  controllers.push(controller);
  controller.activate();
  return controller;
}

describe("쉬운 만화의 명시적 저장소 재시도", () => {
  it("일반 worker 개방 실패는 자동으로 반복 초기화하지 않고 다시 불러오기에서만 복구한다", async () => {
    runtime.acquire.mockRejectedValue(new Error("WASM 네트워크 실패"));
    const controller = create();
    await controller.load();
    expect(controller.getSnapshot().phase).toBe("failed");
    await controller.load();
    expect(controller.getSnapshot().phase).toBe("failed");
    expect(runtime.retry).not.toHaveBeenCalled();
    await controller.retryLoad();
    expect(runtime.retry).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().phase).toBe("ready");
    expect(data.size).toBe(0);
  });

  it("저장 실패 후 지금 저장은 개방을 재시도하고 미저장 원고를 그대로 기록한다", async () => {
    const controller = create();
    await controller.load();
    controller.editProject(project => ({ ...project, title: "실패 뒤에도 남아야 하는 원고" }));
    runtime.acquire.mockRejectedValue(new Error("worker 재연결 실패"));
    expect(await controller.save()).toBe(false);
    expect(controller.getSnapshot().dirty).toBe(true);
    expect(runtime.retry).not.toHaveBeenCalled();
    expect(await controller.retrySave()).toBe(true);
    expect(runtime.retry).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().project.title).toBe("실패 뒤에도 남아야 하는 원고");
    expect(controller.getSnapshot().dirty).toBe(false);
    expect([...data.values()][0]).toContain("실패 뒤에도 남아야 하는 원고");
  });

  it("계정이 바뀐 이전 화면의 재시도는 저장소를 다시 열지 않는다", async () => {
    let current = true;
    runtime.acquire.mockRejectedValue(new Error("초기 연결 실패"));
    const controller = create(() => current);
    await controller.load();
    current = false;
    await controller.retryLoad();
    expect(await controller.retrySave()).toBe(false);
    expect(runtime.retry).not.toHaveBeenCalled();
    expect(data.size).toBe(0);
  });
});
