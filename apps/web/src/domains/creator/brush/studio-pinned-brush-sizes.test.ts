import { describe, expect, it, vi } from "vitest";

import { canPinBrushSize, createBrushSizePins } from "./studio-pinned-brush-sizes";

function storageWith(initial: string | null) {
  let saved = initial;
  const read = vi.fn(async () => saved);
  const replace = vi.fn(async (expected: string | null, next: string | null) => {
    if (expected !== saved) return false;
    saved = next;
    return true;
  });
  return { read, replace, saved: () => saved };
}

describe("브러시 굵기 고정", () => {
  it("다시 적용할 수 있는 정수만 받으며 같은 크기를 두 번 표시하지 않는다", async () => {
    const db = storageWith("[1,80,1]");
    const pins = createBrushSizePins(async () => db);
    pins.load();
    await vi.waitFor(() => expect(pins.snapshot()).toEqual({ sizes: [1, 80], status: "ready" }));
    for (const size of [NaN, Infinity, -1, 0, 1.5, 81]) pins.toggle(size);
    expect(["3", 1, 80, 81].map(canPinBrushSize)).toEqual([false, true, true, false]);
    expect(pins.snapshot().sizes).toEqual([1, 80]);
    expect(db.replace).not.toHaveBeenCalled();
  });

  it("처음 불러오는 동안 바꾼 굵기만 기존 목록 앞에 합친다", async () => {
    const db = storageWith("[22,13]");
    let finishRead!: (raw: string | null) => void;
    db.read.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }));
    const pins = createBrushSizePins(async () => db);
    pins.load();
    pins.toggle(13);
    pins.toggle(17);
    expect(pins.snapshot()).toEqual({ sizes: [17, 13], status: "saving" });
    finishRead(db.saved());
    await vi.waitFor(() => expect(pins.snapshot().status).toBe("ready"));
    expect(db.read).toHaveBeenCalledTimes(1);
    expect(db.replace).toHaveBeenCalledExactlyOnceWith("[22,13]", "[17,13,22]");
    const reopened = createBrushSizePins(async () => db);
    reopened.load();
    await vi.waitFor(() => expect(reopened.snapshot().sizes).toEqual([17, 13, 22]));
  });

  it("저장 중에 다시 고정하거나 해제해도 마지막 선택을 순서대로 저장한다", async () => {
    const db = storageWith(null);
    let finishWrite!: () => void;
    const pending = new Promise<void>(resolve => { finishWrite = resolve; });
    const replace = db.replace.getMockImplementation()!;
    db.replace.mockImplementationOnce(async (before, after) => {
      await pending;
      return replace(before, after);
    });
    const pins = createBrushSizePins(async () => db);
    pins.toggle(24);
    await vi.waitFor(() => expect(db.replace).toHaveBeenCalledTimes(1));
    pins.toggle(7);
    pins.toggle(24);
    expect(pins.snapshot().sizes).toEqual([7]);
    finishWrite();
    await vi.waitFor(() => expect(pins.snapshot().status).toBe("ready"));
    expect(db.replace.mock.calls).toEqual([[null, "[24]"], ["[24]", "[7]"]]);
    pins.toggle(7);
    await vi.waitFor(() => expect(db.saved()).toBeNull());
  });

  it("다른 창이 바꾼 값을 덮지 않고 이 탭에서 계속 쓸 수 있게 한다", async () => {
    const db = storageWith("[23]");
    db.replace.mockResolvedValueOnce(false);
    const pins = createBrushSizePins(async () => db);
    pins.toggle(13);
    await vi.waitFor(() => expect(pins.snapshot()).toEqual({ sizes: [13, 23], status: "session" }));
    pins.toggle(23);
    expect(pins.snapshot().sizes).toEqual([13]);
    expect(db.saved()).toBe("[23]");
    expect(db.replace).toHaveBeenCalledTimes(1);
  });

  it.each(["{", "{}", "[4,90]", "[7,null]"])("잘못된 원본 %s 는 지우지 않는다", async raw => {
    const db = storageWith(raw);
    const pins = createBrushSizePins(async () => db);
    pins.load();
    await vi.waitFor(() => expect(pins.snapshot().status).toBe("unavailable"));
    pins.toggle(7);
    expect(pins.snapshot()).toEqual({ sizes: [7], status: "session" });
    expect(db.replace).not.toHaveBeenCalled();
  });
});
