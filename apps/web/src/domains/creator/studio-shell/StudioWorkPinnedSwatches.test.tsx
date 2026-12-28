// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import {
  StudioSelectionContextBar,
  type StudioSelectionContextBarHandlers,
} from "../selection/StudioSelectionContextBar";
import { StudioColorWorkspaceProvider } from "../color/StudioColorWorkspaceContext";
import { StudioColorPalettePanel } from "../StudioColorPalettePanel";
import { StudioColorPopover } from "../StudioColorPopover";
import { StudioPaletteLibraryPanel, type StudioPaletteLibraryRepository } from "../StudioPaletteLibraryPanel";
import { MAX_WORK_PINNED_SWATCHES, useWorkPinnedSwatches } from "./studio-work-palette-pins";
import { StudioWorkPinnedSwatches } from "./StudioWorkPinnedSwatches";
import type { StudioLocalDatabase } from "../workspace/local-database";
import {
  forgetClosedStudioLocalDatabaseGeneration, publishStudioLocalDatabaseReadyGeneration,
  readStudioLocalDatabaseReadyGeneration, type StudioLocalDatabaseReadyGeneration,
} from "../workspace/local-database-readiness";

vi.mock("../color/color-palette", () => ({
  extractPalette: vi.fn(async () => ["#cc3322", "#225588", "#e0a526"]),
}));

vi.mock("../color/palette-sqlite-repository", () => ({
  StudioPaletteSqliteRepositoryError: class extends Error { code = "unavailable"; },
  getProductStudioPaletteSqliteRepository: () => ({
    authority: "injected",
    list: async () => [],
    save: async (palette: unknown) => [palette],
    rename: async () => [],
    delete: async () => [],
  }),
}));

const EMPTY_REPO: StudioPaletteLibraryRepository = {
  authority: "injected",
  list: async () => [],
  save: async (palette) => [palette],
  rename: async () => [],
  delete: async () => [],
};

const NAMESPACE = "toonstudio:work-palette-pins";
const rows = new Map<string, string>();
const { db, acquireDatabase, retryFailedOpen } = vi.hoisted(() => ({
  db: {
    kvGet: vi.fn<(_namespace: string, key: string) => Promise<string | null>>(),
    kvCompareAndSet: vi.fn<(_namespace: string, key: string, expected: string | null, next: string) => Promise<boolean>>(),
  },
  acquireDatabase: vi.fn<() => Promise<unknown>>(),
  retryFailedOpen: vi.fn<() => Promise<boolean>>(),
}));
let mockReady: StudioLocalDatabaseReadyGeneration | null = null;
function publishMockReady(database: StudioLocalDatabase): StudioLocalDatabaseReadyGeneration {
  const generation: StudioLocalDatabaseReadyGeneration = { database, isCurrent: () => mockReady === generation };
  mockReady = generation;
  publishStudioLocalDatabaseReadyGeneration(generation);
  return generation;
}
function invalidateMockReady() {
  mockReady = null;
  forgetClosedStudioLocalDatabaseGeneration();
}
vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => {
    const database = await acquireDatabase() as StudioLocalDatabase;
    if (!readStudioLocalDatabaseReadyGeneration()) publishMockReady(database);
    return database;
  },
  retryFailedStudioLocalDatabaseOpen: () => retryFailedOpen(),
}));

const channels = new Map<string, TestChannel>();
class TestChannel {
  readonly name: string;
  constructor(name: string) { this.name = name; channels.set(name, this); }
  onmessage: ((event: MessageEvent) => void) | null = null;
  postMessage = vi.fn();
  close() { channels.delete(this.name); }
}

beforeEach(() => {
  invalidateMockReady();
  window.localStorage.clear();
  vi.stubGlobal("BroadcastChannel", TestChannel);
  rows.clear();
  channels.clear();
  acquireDatabase.mockReset().mockResolvedValue(db);
  retryFailedOpen.mockReset().mockResolvedValue(false);
  db.kvGet.mockReset().mockImplementation(async (_, key) => rows.get(key) ?? null);
  db.kvCompareAndSet.mockReset().mockImplementation(async (_, key, expected, next) => {
    if ((rows.get(key) ?? null) !== expected) return false;
    rows.set(key, next);
    return true;
  });
  showStudioIn("ko");
});

afterEach(() => {
  cleanup();
  invalidateMockReady();
  document.body.replaceChildren();
  showStudioIn("ko");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useWorkPinnedSwatches", () => {
  it("isolates up to 6 normalized inks per work id and avoids silent eviction", async () => {
    const { result: blankWork } = renderHook(() => useWorkPinnedSwatches(""));
    expect(blankWork.current.workId).toBe("default-work");

    const { result: workA } = renderHook(() => useWorkPinnedSwatches("work-a"));
    const { result: workB } = renderHook(() => useWorkPinnedSwatches("work-b"));
    expect(workA.current.loading).toBe(true);
    expect(workA.current.pin("#AAA")).toEqual({ colors: [], status: "loading" });
    await waitFor(() => expect(workA.current.loading).toBe(false));
    await waitFor(() => expect(workB.current.loading).toBe(false));
    const inputs = ["#AAA", "#112233", "#223344", "#334455", "#445566", "#556677"];

    act(() => {
      for (const hex of inputs) {
        expect(workA.current.pin(hex).status).toBe("added");
      }
    });

    expect(workA.current.pin("#aaaaaa").status).toBe("exists");
    expect(workA.current.pin("#778899")).toEqual({
      colors: ["#aaaaaa", "#112233", "#223344", "#334455", "#445566", "#556677"],
      status: "full",
    });
    expect(workA.current.pin("not-a-color").status).toBe("invalid");
    expect(workA.current.colors).toHaveLength(MAX_WORK_PINNED_SWATCHES);
    expect(workB.current.colors).toEqual([]);

    act(() => {
      workA.current.unpin("#AAA");
    });
    expect(workA.current.colors).toHaveLength(5);
    await waitFor(() => expect(rows.get("work-a")).toBe(JSON.stringify(workA.current.colors)));
    expect(rows.has("work-b")).toBe(false);
  });

  it("SQLite에 없는 작품은 빈 목록으로 시작하고 기존 localStorage 데이터는 읽거나 변경하지 않는다", async () => {
    const original = JSON.stringify({ restored: ["#ABC", "#aabbcc", "invalid"], newer: ["#a00"] });
    window.localStorage.setItem(NAMESPACE, original);
    rows.set("newer", '["#225588"]');
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderHook(() => useWorkPinnedSwatches("restored"));
    const other = renderHook(() => useWorkPinnedSwatches("newer"));
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledWith(NAMESPACE, "restored"));
    await waitFor(() => expect(other.result.current.colors).toEqual(["#225588"]));
    expect(result.current.colors).toEqual([]);
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    act(() => { result.current.pin("#ABC"); });
    await waitFor(() => expect(rows.get("restored")).toBe('["#aabbcc"]'));
    expect(db.kvCompareAndSet).toHaveBeenCalledWith(NAMESPACE, "restored", null, '["#aabbcc"]');
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(NAMESPACE)).toBe(original);
    expect(rows.get("newer")).toBe('["#225588"]');
  });

  it("초기 복원 완료 전에는 고정을 막고 로딩 상태를 표시하며 여섯 칸 복원 후 다음 편집을 받는다", async () => {
    const colors = ["#101010", "#202020", "#303030", "#404040", "#505050", "#606060"];
    let releaseRead: (value: string) => void = () => undefined;
    db.kvGet.mockImplementation(() => new Promise<string>((resolve) => {
      releaseRead = resolve;
    }));
    const { result } = renderHook(() => useWorkPinnedSwatches("filled"));
    expect(result.current.loading).toBe(true);
    expect(result.current.pin("#777")).toEqual({ colors: [], status: "loading" });
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();

    render(<StudioWorkPinnedSwatches workId="filled-ui" activeColor="#778899" onPickColor={vi.fn()} />);
    const pendingButton = screen.getByRole("button", { name: "#778899 현재 색 고정" }) as HTMLButtonElement;
    expect(pendingButton.disabled).toBe(true);
    expect(screen.getByText("저장된 고정 색을 불러오고 있어요.")).toBeTruthy();

    db.kvGet.mockImplementation(async (_, id) => rows.get(id) ?? null);
    rows.set("filled", JSON.stringify(colors));
    await act(async () => { releaseRead(JSON.stringify(colors)); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.colors).toEqual(colors);
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    act(() => {
      result.current.unpin("#101010");
      result.current.pin("#888");
    });
    await waitFor(() => expect(rows.get("filled")).toBe(JSON.stringify([...colors.slice(1), "#888888"])));
  });

  it("동기화 중 고정·해제를 보존하고 다른 탭이 먼저 쓴 색과 합친다", async () => {
    const { result } = renderHook(() => useWorkPinnedSwatches("tab-sync"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    let release: (value: string) => void = () => undefined;
    db.kvGet.mockReturnValueOnce(new Promise<string>(resolve => { release = resolve; }));
    await act(async () => {
      channels.get(NAMESPACE + ":tab-sync")?.onmessage?.(new MessageEvent("message", { data: "changed" }));
    });
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledTimes(2));
    act(() => {
      result.current.pin("#123");
      result.current.pin("#456");
      result.current.unpin("#123");
    });
    expect(result.current.colors).toEqual(["#445566"]);
    rows.set("tab-sync", '["#101010","#202020"]');
    await act(async () => { release('["#101010"]'); });
    await waitFor(() => expect(result.current.colors).toEqual(["#101010", "#202020", "#445566"]));
    expect(db.kvCompareAndSet).toHaveBeenCalledTimes(2);
    expect(rows.get("tab-sync")).toBe('["#101010","#202020","#445566"]');
  });

  it("브라우저 저장소가 차단돼도 SQLite에 저장하고 앞선 쓰기가 늦게 끝나도 최신 선택을 남긴다", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    let complete: () => void = () => undefined;
    const firstWrite = new Promise<void>(resolve => { complete = resolve; });
    db.kvCompareAndSet.mockImplementationOnce(async (_, key, expected, next) => {
      await firstWrite;
      if ((rows.get(key) ?? null) !== expected) return false;
      rows.set(key, next);
      return true;
    });
    const { result } = renderHook(() => useWorkPinnedSwatches("slow-write"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => { result.current.pin("#123456"); });
    await waitFor(() => expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.unpin("#123456");
      result.current.pin("#abcdef");
    });
    expect(result.current.colors).toEqual(["#abcdef"]);
    await act(async () => { complete(); });
    await waitFor(() => expect(rows.get("slow-write")).toBe('["#abcdef"]'));
    expect(result.current.colors).toEqual(["#abcdef"]);
  });

  it("저장 실패 후 다시 열어도 메모리의 색을 우선하고 다른 탭의 새 저장은 다시 읽는다", async () => {
    const key = "work-partial";
    const initial = renderHook(() => useWorkPinnedSwatches(key));
    await waitFor(() => expect(initial.result.current.loading).toBe(false));
    act(() => { initial.result.current.pin("#112233"); });
    await waitFor(() => expect(rows.get(key)).toBe('["#112233"]'));
    expect(channels.get(NAMESPACE + ":" + key)?.postMessage).toHaveBeenCalledWith("changed");
    initial.unmount();

    db.kvCompareAndSet.mockRejectedValue(new Error("quota"));
    const { result, unmount } = renderHook(() => useWorkPinnedSwatches(key));
    await act(async () => { result.current.pin("#445566"); });
    await waitFor(() => expect(db.kvCompareAndSet).toHaveBeenCalledTimes(2));
    expect(result.current.colors).toEqual(["#112233", "#445566"]);
    unmount();
    const reread = renderHook(() => useWorkPinnedSwatches(key));
    expect(reread.result.current.colors).toEqual(["#112233", "#445566"]);
    await act(async () => {
      reread.result.current.unpin("#112233");
      reread.result.current.unpin("#445566");
    });
    expect(reread.result.current.colors).toEqual([]);
    await act(async () => { reread.result.current.pin("#778899"); });
    expect(reread.result.current.colors).toEqual(["#778899"]);
    expect(rows.get(key)).toBe('["#112233"]');
    const channel = channels.get(NAMESPACE + ":" + key);
    expect(channel?.postMessage).not.toHaveBeenCalled();
    rows.set(key, '["#abcdef"]');
    await act(async () => { channel?.onmessage?.(new MessageEvent("message", { data: "changed" })); });
    await waitFor(() => expect(reread.result.current.colors).toEqual(["#abcdef"]));
  });

  it("읽기 예외 중 모두 해제해도 다시 열었을 때 이전 저장 색이 되살아나지 않는다", async () => {
    const key = "work-get-fail";
    rows.set(key, '["#112233"]');
    const setup = renderHook(() => useWorkPinnedSwatches(key));
    await waitFor(() => expect(setup.result.current.loading).toBe(false));
    await waitFor(() => expect(setup.result.current.colors).toEqual(["#112233"]));
    setup.unmount();
    db.kvGet.mockRejectedValue(new Error("read-error"));
    const { result, unmount } = renderHook(() => useWorkPinnedSwatches(key));
    await act(async () => {
      result.current.unpin("#112233");
      result.current.pin("#445566");
    });
    expect(result.current.colors).toEqual(["#445566"]);
    await act(async () => { result.current.unpin("#445566"); });
    expect(result.current.colors).toEqual([]);
    unmount();
    db.kvGet.mockImplementation(async (_, id) => rows.get(id) ?? null);
    const recovered = renderHook(() => useWorkPinnedSwatches(key));
    expect(recovered.result.current.colors).toEqual([]);
    expect(rows.get(key)).toBe('["#112233"]');
    act(() => { recovered.result.current.pin("#789"); });
    await waitFor(() => expect(rows.get(key)).toBe('["#778899"]'));
  });

  it("손상된 SQLite JSON은 빈 목록으로 복구하고 여섯 칸 초과 대기 편집은 수용 가능한 칸까지 유지한다", async () => {
    rows.set("corrupt", "{not-json");
    const corrupt = renderHook(() => useWorkPinnedSwatches("corrupt"));
    await waitFor(() => expect(corrupt.result.current.loading).toBe(false));
    act(() => { corrupt.result.current.pin("#112233"); });
    await waitFor(() => expect(rows.get("corrupt")).toBe('["#112233"]'));

    db.kvGet.mockClear();
    const overflow = renderHook(() => useWorkPinnedSwatches("clamp-overflow"));
    await waitFor(() => expect(overflow.result.current.loading).toBe(false));

    let release: (value: string) => void = () => undefined;
    db.kvGet.mockReturnValueOnce(new Promise<string>(resolve => { release = resolve; }));
    await act(async () => {
      channels.get(NAMESPACE + ":clamp-overflow")?.onmessage?.(new MessageEvent("message", { data: "changed" }));
    });
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledTimes(2));
    act(() => {
      overflow.result.current.pin("#aa0000");
      overflow.result.current.pin("#bb0000");
    });
    await act(async () => {
      const five = '["#101010","#202020","#303030","#404040","#505050"]';
      rows.set("clamp-overflow", five);
      release(five);
    });
    await waitFor(() => expect(rows.get("clamp-overflow")).toBe('["#101010","#202020","#303030","#404040","#505050","#aa0000"]'));
    expect(overflow.result.current.colors).toEqual(["#101010", "#202020", "#303030", "#404040", "#505050", "#aa0000"]);
  });

  it("초기 DB 개방이 한 번 실패해도 다음 편집에서 실패 세대를 해제하고 다시 연결한다", async () => {
    acquireDatabase.mockRejectedValueOnce(new Error("opfs transient busy")).mockResolvedValue(db);
    const { result } = renderHook(() => useWorkPinnedSwatches("open-retry"));
    await waitFor(() => expect(retryFailedOpen).toHaveBeenCalledTimes(2));
    expect(result.current.loading).toBe(false);
    expect(result.current.sessionOnly).toBe(true);
    act(() => { result.current.pin("#336699"); });
    await waitFor(() => expect(rows.get("open-retry")).toBe('["#336699"]'));
    expect(result.current.sessionOnly).toBe(false);
  });

  it("지속적인 DB 개방 실패 중에 색을 고정해도 무제한 재시도 루프에 빠지지 않고 재구독 시 대기 편집을 저장한다", async () => {
    let rejectOpen: (error: Error) => void = () => undefined;
    acquireDatabase
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectOpen = reject; }))
      .mockRejectedValue(new Error("lock held by another tab"));

    const { result, unmount } = renderHook(() => useWorkPinnedSwatches("locked-loop"));
    await waitFor(() => expect(acquireDatabase).toHaveBeenCalledTimes(1));

    await act(async () => {
      rejectOpen(new Error("lock held by another tab"));
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sessionOnly).toBe(true);

    act(() => {
      result.current.pin("#114477");
    });
    await waitFor(() => expect(acquireDatabase).toHaveBeenCalledTimes(2));
    expect(result.current.colors).toEqual(["#114477"]);
    expect(result.current.sessionOnly).toBe(true);
    unmount();

    acquireDatabase.mockReset().mockResolvedValue(db);
    const reopened = renderHook(() => useWorkPinnedSwatches("locked-loop"));
    await waitFor(() => expect(rows.get("locked-loop")).toBe('["#114477"]'));
    expect(reopened.result.current.sessionOnly).toBe(false);
    expect(reopened.result.current.colors).toEqual(["#114477"]);
  });

  it("flushes pending edits added during an in-flight write even after the last subscriber unmounts", async () => {
    const initial = renderHook(() => useWorkPinnedSwatches("unmount-flush"));
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledWith(NAMESPACE, "unmount-flush"));

    let releaseFirstCas: (ok: boolean) => void = () => undefined;
    db.kvCompareAndSet.mockImplementationOnce((_ns, key, _expected, next) => new Promise<boolean>((resolve) => {
      releaseFirstCas = (ok) => {
        if (ok) rows.set(key, next);
        resolve(ok);
      };
    }));

    act(() => {
      initial.result.current.pin("#aa1122");
    });
    await waitFor(() => expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1));

    act(() => {
      initial.result.current.unpin("#aa1122");
      initial.result.current.pin("#3366cc");
    });
    initial.unmount();

    await act(async () => {
      releaseFirstCas(true);
    });
    await waitFor(() => expect(rows.get("unmount-flush")).toBe('["#3366cc"]'));

    const reopened = renderHook(() => useWorkPinnedSwatches("unmount-flush"));
    await waitFor(() => expect(reopened.result.current.colors).toEqual(["#3366cc"]));
    expect(reopened.result.current.sessionOnly).toBe(false);
  });
});

describe("StudioWorkPinnedSwatches workspace workId across page switches", () => {
  it("keeps pinned swatches across ownerKey page switches when workspace workId matches", async () => {
    const makeWorkspace = (ownerKey: string, workId: string) => ({
      ownerKey,
      workId,
      selectionKey: "sel",
      primary: "#111111",
      secondary: "#ffffff",
      elements: [],
      pinned: false,
      isMobile: false,
      onPrimaryChange: vi.fn(),
      onSecondaryChange: vi.fn(),
      onPinnedChange: vi.fn(),
      onRevealDock: vi.fn(),
      onBeforePopupOpen: vi.fn(),
    });

    const { rerender } = render(
      <StudioColorWorkspaceProvider value={makeWorkspace("user:work-1:local:page-1", "work-1")}>
        <StudioWorkPinnedSwatches activeColor="#225588" onPickColor={vi.fn()} />
      </StudioColorWorkspaceProvider>,
    );
    const work1Pin = screen.getByRole("button", { name: "#225588 현재 색 고정" }) as HTMLButtonElement;
    await waitFor(() => expect(work1Pin.disabled).toBe(false));
    fireEvent.click(work1Pin);
    expect(screen.getByRole("button", { name: "고정 색 #225588 선택" })).toBeTruthy();
    await waitFor(() => expect(rows.get("work-1")).toBe('["#225588"]'));

    rerender(
      <StudioColorWorkspaceProvider value={makeWorkspace("user:work-1:local:page-2", "work-1")}>
        <StudioWorkPinnedSwatches activeColor="#336699" onPickColor={vi.fn()} />
      </StudioColorWorkspaceProvider>,
    );
    expect(screen.getByRole("button", { name: "고정 색 #225588 선택" })).toBeTruthy();

    rerender(
      <StudioColorWorkspaceProvider value={makeWorkspace("user:work-2:local:page-1", "work-2")}>
        <StudioWorkPinnedSwatches activeColor="#336699" onPickColor={vi.fn()} />
      </StudioColorWorkspaceProvider>,
    );
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledWith(NAMESPACE, "work-2"));
    expect(screen.queryByRole("button", { name: "고정 색 #225588 선택" })).toBeNull();
  });
});

describe("StudioWorkPinnedSwatches shared reuse", () => {
  it("cached DB-open failure does not poll; one actual new ready generation saves pending edits once", async () => {
    const key = "ui-ready-generation";
    acquireDatabase.mockRejectedValue(new Error("lock held"));
    const { result, unmount } = renderHook(() => useWorkPinnedSwatches(key));
    await waitFor(() => expect(result.current.sessionOnly).toBe(true));
    vi.useFakeTimers();
    try {
      await act(async () => { result.current.pin("#334455"); });
      expect(result.current.pendingColors).toEqual(["#334455"]);
      expect(acquireDatabase).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(acquireDatabase).toHaveBeenCalledTimes(2);
      expect(db.kvCompareAndSet).not.toHaveBeenCalled();
      // The separately tested runtime has recovered through its authorized reset and new open.
      acquireDatabase.mockResolvedValue(db);
      let recovered: StudioLocalDatabaseReadyGeneration | undefined;
      await act(async () => { recovered = publishMockReady(db as unknown as StudioLocalDatabase); });
      expect(rows.get(key)).toBe('["#334455"]');
      expect(result.current.confirmedColors).toEqual(["#334455"]);
      expect(result.current.sessionOnly).toBe(false);
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
      expect(acquireDatabase).toHaveBeenCalledTimes(2);
      await act(async () => {
        if (recovered) publishStudioLocalDatabaseReadyGeneration(recovered);
        publishStudioLocalDatabaseReadyGeneration({ database: db as unknown as StudioLocalDatabase, isCurrent: () => false });
      });
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
      unmount();

      invalidateMockReady();
      acquireDatabase.mockRejectedValue(new Error("lock held"));
      const closed = renderHook(() => useWorkPinnedSwatches("ui-ready-after-unmount"));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { closed.result.current.pin("#556677"); });
      expect(closed.result.current.sessionOnly).toBe(true);
      closed.unmount();
      await act(async () => { publishMockReady(db as unknown as StudioLocalDatabase); });
      expect(rows.has("ui-ready-after-unmount")).toBe(false);
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
      const opensBeforeReopen = acquireDatabase.mock.calls.length;
      const reopened = renderHook(() => useWorkPinnedSwatches("ui-ready-after-unmount"));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(rows.get("ui-ready-after-unmount")).toBe('["#556677"]');
      expect(reopened.result.current.sessionOnly).toBe(false);
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(2);
      expect(acquireDatabase).toHaveBeenCalledTimes(opensBeforeReopen);
    } finally { vi.useRealTimers(); }
  });

  it("close during a pending read prevents stale CAS and saves once on the newly ready generation", async () => {
    const key = "ui-ready-stale-read";
    const { result } = renderHook(() => useWorkPinnedSwatches(key));
    await waitFor(() => expect(result.current.loading).toBe(false));
    let release: (value: string | null) => void = () => undefined;
    db.kvGet.mockClear();
    db.kvGet.mockReturnValueOnce(new Promise<string | null>(resolve => { release = resolve; }));
    act(() => { result.current.pin("#667788"); });
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledTimes(1));
    expect(result.current.pendingColors).toEqual(["#667788"]);
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    invalidateMockReady();
    const replacement = {
      kvGet: vi.fn(async (_namespace: string, id: string) => rows.get(id) ?? null),
      kvCompareAndSet: vi.fn(async (_namespace: string, id: string, expected: string | null, next: string) => {
        if ((rows.get(id) ?? null) !== expected) return false;
        rows.set(id, next);
        return true;
      }),
    };
    await act(async () => { publishMockReady(replacement as unknown as StudioLocalDatabase); });
    expect(replacement.kvCompareAndSet).not.toHaveBeenCalled();
    const opensBeforeRecovery = acquireDatabase.mock.calls.length;
    await act(async () => { release(null); });
    await waitFor(() => expect(rows.get(key)).toBe('["#667788"]'));
    expect(db.kvCompareAndSet).not.toHaveBeenCalled();
    expect(replacement.kvCompareAndSet).toHaveBeenCalledExactlyOnceWith(NAMESPACE, key, null, '["#667788"]');
    expect(acquireDatabase).toHaveBeenCalledTimes(opensBeforeRecovery);
    expect(result.current.pendingColors).toEqual([]);
    expect(result.current.confirmedColors).toEqual(["#667788"]);
  });

  it("SQLite 쓰기 실패 전에는 성공 대신 확인 중을 표시하고 복구 뒤 한 번의 자동 재시도로 확정한다", async () => {
    const key = "ui-auto-save-recovery";
    render(<StudioWorkPinnedSwatches workId={key} activeColor="#225588" onPickColor={vi.fn()} />);
    const pin = screen.getByRole("button", { name: "#225588 현재 색 고정" });
    await waitFor(() => expect(pin.hasAttribute("disabled")).toBe(false));
    vi.useFakeTimers();
    try {
      db.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
      fireEvent.click(pin);
      expect(screen.getByRole("status").textContent).toContain("고정 색 변경을 확인하고 있어요");
      expect(screen.queryByText(/작품 팔레트에 고정했어요/)).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(document.querySelector('[data-studio-pinned-swatches-session-only="true"]')).toBeTruthy();
      expect(screen.queryByText(/작품 팔레트에 고정했어요/)).toBeNull();
      expect(rows.has(key)).toBe(false);
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(rows.get(key)).toBe('["#225588"]');
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(2);
      expect(document.querySelector('[data-studio-pinned-swatches-session-only="true"]')).toBeNull();
      expect(screen.getByRole("status").textContent).toContain("#225588 색을 작품 팔레트에 고정했어요");
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(2);

      db.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
      fireEvent.click(screen.getByRole("button", { name: "해제" }));
      fireEvent.click(screen.getByRole("button", { name: "고정 색 #225588 해제" }));
      expect(screen.getByRole("status").textContent).toContain("고정 색 변경을 확인하고 있어요");
      expect(screen.queryByText(/고정을 뺐어요/)).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(document.querySelector('[data-studio-pinned-swatches-session-only="true"]')).toBeTruthy();
      expect(rows.get(key)).toBe('["#225588"]');
      await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
      expect(rows.get(key)).toBe("[]");
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(4);
      expect(document.querySelector('[data-studio-pinned-swatches-session-only="true"]')).toBeNull();
      expect(screen.getByRole("status").textContent).toContain("#225588 고정을 뺐어요");
    } finally {
      vi.useRealTimers();
    }
  });

  it("자동 재시도는 저장소가 계속 실패해도 세 번으로 끝나고 수동 재시도는 유지한다", async () => {
    const key = "ui-auto-retry-limited";
    const { result } = renderHook(() => useWorkPinnedSwatches(key));
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.useFakeTimers();
    try {
      db.kvCompareAndSet.mockRejectedValue(new Error("quota"));
      await act(async () => { result.current.pin("#445566"); });
      expect(result.current.sessionOnly).toBe(true);
      expect(result.current.confirmedColors).toEqual([]);
      expect(result.current.pendingColors).toEqual(["#445566"]);
      await act(async () => { await vi.advanceTimersByTimeAsync(22_000); });
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(4);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(4);
      expect(result.current.sessionOnly).toBe(true);
      expect(rows.has(key)).toBe(false);
      db.kvCompareAndSet.mockImplementation(async (_, id, expected, next) => {
        if ((rows.get(id) ?? null) !== expected) return false;
        rows.set(id, next);
        return true;
      });
      await act(async () => { result.current.retry(); });
      expect(rows.get(key)).toBe('["#445566"]');
      expect(result.current.sessionOnly).toBe(false);
      expect(result.current.confirmedColors).toEqual(["#445566"]);
      expect(result.current.pendingColors).toEqual([]);
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it("마지막 구독이 닫히면 자동 타이머를 멈추고 다시 열 때 미저장 편집을 저장한다", async () => {
    const key = "ui-auto-retry-unmount";
    const { result, unmount } = renderHook(() => useWorkPinnedSwatches(key));
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.useFakeTimers();
    try {
      db.kvCompareAndSet.mockRejectedValueOnce(new Error("quota"));
      await act(async () => { result.current.pin("#112233"); });
      expect(result.current.sessionOnly).toBe(true);
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
      unmount();
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
      const reopened = renderHook(() => useWorkPinnedSwatches(key));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(rows.get(key)).toBe('["#112233"]');
      expect(reopened.result.current.sessionOnly).toBe(false);
      expect(db.kvCompareAndSet).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("초기 복원 후 다른 탭에서 마지막 칸을 채우면 첫 요청만 성공으로 표시한다", async () => {
    const key = "ui-fifo-confirmed";
    const five = ["#101010", "#202020", "#303030", "#404040", "#505050"];
    render(<>
      <div data-testid="first-pin"><StudioWorkPinnedSwatches workId={key} activeColor="#aa0000" onPickColor={vi.fn()} /></div>
      <div data-testid="second-pin"><StudioWorkPinnedSwatches workId={key} activeColor="#bb0000" onPickColor={vi.fn()} /></div>
    </>);
    const first = within(screen.getByTestId("first-pin"));
    const second = within(screen.getByTestId("second-pin"));
    const firstButton = first.getByRole("button", { name: "#AA0000 현재 색 고정" });
    const secondButton = second.getByRole("button", { name: "#BB0000 현재 색 고정" });
    await waitFor(() => expect(firstButton.hasAttribute("disabled")).toBe(false));
    let release: (value: string) => void = () => undefined;
    db.kvGet.mockClear();
    db.kvGet.mockReturnValueOnce(new Promise<string>(resolve => { release = resolve; }));
    await act(async () => { channels.get(NAMESPACE + ":" + key)?.onmessage?.(new MessageEvent("message", { data: "changed" })); });
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledTimes(1));
    fireEvent.click(firstButton);
    fireEvent.click(secondButton);
    expect(first.getByRole("status").textContent).toContain("고정 색 변경을 확인하고 있어요");
    expect(second.getByRole("status").textContent).toContain("고정 색 변경을 확인하고 있어요");
    rows.set(key, JSON.stringify(five));
    await act(async () => { release(JSON.stringify(five)); });
    await waitFor(() => expect(first.getByRole("status").textContent).toContain("#AA0000 색을 작품 팔레트에 고정했어요"));
    expect(second.getByRole("status").textContent).toContain("6색이 모두 고정되어 있어요");
    expect(rows.get(key)).toBe(JSON.stringify([...five, "#aa0000"]));
    expect(db.kvCompareAndSet).toHaveBeenCalledTimes(1);
    expect(second.queryByRole("button", { name: "고정 색 #BB0000 선택" })).toBeNull();
  });

  it("pins, selects, removes with >=44px targets and zero button title attributes", async () => {
    const onPickColor = vi.fn();
    render(<StudioWorkPinnedSwatches workId="work-ui" activeColor="#225588" onPickColor={onPickColor} />);
    const pinButton = screen.getByRole("button", { name: "#225588 현재 색 고정" }) as HTMLButtonElement;
    expect(pinButton.className).toContain("min-h-11");
    await waitFor(() => expect(pinButton.disabled).toBe(false));
    fireEvent.click(pinButton);

    const swatch = screen.getByRole("button", { name: "고정 색 #225588 선택" });
    expect(swatch.className).toContain("size-11");
    expect(swatch.hasAttribute("title")).toBe(false);
    fireEvent.click(swatch);
    expect(onPickColor).toHaveBeenCalledWith("#225588");
    await waitFor(() => expect(rows.get("work-ui")).toBe('["#225588"]'));

    fireEvent.click(screen.getByRole("button", { name: "해제" }));
    fireEvent.click(screen.getByRole("button", { name: "고정 색 #225588 해제" }));
    expect(screen.queryByRole("button", { name: "고정 색 #225588 선택" })).toBeNull();
    await waitFor(() => expect(rows.get("work-ui")).toBe("[]"));
  });

  it("syncs pinned swatches across palette panel, color popover, and library panel", async () => {
    render(<StudioColorPalettePanel src="sample.png" workId="shared-work" onPickColor={vi.fn()} />);
    await screen.findByRole("button", { name: /#cc3322/ });
    const sharedPin = screen.getByRole("button", { name: "#CC3322 현재 색 고정" }) as HTMLButtonElement;
    await waitFor(() => expect(sharedPin.disabled).toBe(false));
    fireEvent.click(sharedPin);
    await waitFor(() => expect(rows.get("shared-work")).toBe('["#cc3322"]'));
    cleanup();

    render(<StudioColorPopover value="#111111" workId="shared-work" onChange={vi.fn()} recentColors={[]} initialOpen />);
    expect(await screen.findByRole("button", { name: "고정 색 #CC3322 선택" })).toBeTruthy();
    cleanup();

    render(<StudioPaletteLibraryPanel workId="shared-work" onPickColor={vi.fn()} repository={EMPTY_REPO} />);
    expect(await screen.findByRole("button", { name: "고정 색 #CC3322 선택" })).toBeTruthy();
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledWith(NAMESPACE, "shared-work"));
  });

  it("renders zero Hangul when switched to English", async () => {
    render(<StudioWorkPinnedSwatches workId="work-en" activeColor="#cc3322" onPickColor={vi.fn()} />);
    const enSeedPin = screen.getByRole("button", { name: "#CC3322 현재 색 고정" }) as HTMLButtonElement;
    await waitFor(() => expect(enSeedPin.disabled).toBe(false));
    fireEvent.click(enSeedPin);
    await waitFor(() => expect(rows.get("work-en")).toBe('["#cc3322"]'));
    cleanup();

    showStudioIn("en");
    render(<StudioWorkPinnedSwatches workId="work-en" activeColor="#225588" onPickColor={vi.fn()} />);
    expect(hangulOnScreen(document.body)).toEqual([]);
    await waitFor(() => expect(db.kvGet).toHaveBeenCalledWith(NAMESPACE, "work-en"));
    expect(hangulOnScreen(document.body)).toEqual([]);
  });

  it("shows session-only notice and >=44px retry control on DB lock failure and clears it once retry succeeds", async () => {
    acquireDatabase.mockRejectedValue(new Error("another tab holds lock"));
    render(<StudioWorkPinnedSwatches workId="work-ui-lock" activeColor="#225588" onPickColor={vi.fn()} />);

    const retryButton = await screen.findByRole("button", { name: "다시 저장" });
    expect(retryButton.className).toContain("min-h-11");
    expect(document.querySelector('[data-studio-pinned-swatches-session-only="true"]')).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "#225588 현재 색 고정" }));
    expect(screen.queryByText(/작품 팔레트에 고정했어요/)).toBeNull();
    expect(document.querySelector('[data-studio-pinned-swatches-session-only="true"]')).toBeTruthy();

    acquireDatabase.mockReset().mockResolvedValue(db);
    fireEvent.click(retryButton);
    await waitFor(() => expect(rows.get("work-ui-lock")).toBe('["#225588"]'));
    await waitFor(() => {
      expect(document.querySelector('[data-studio-pinned-swatches-session-only="true"]')).toBeNull();
    });
  });

  it("renders session-only notice and retry button without Hangul in English", async () => {
    showStudioIn("en");
    acquireDatabase.mockRejectedValueOnce(new Error("lock held"));
    render(<StudioWorkPinnedSwatches workId="work-en-lock" activeColor="#225588" onPickColor={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Retry save" })).toBeTruthy();
    expect(hangulOnScreen(document.body)).toEqual([]);
  });
});

describe("StudioPaletteLibraryPanel empty state illustration", () => {
  it("shows atelier-spot-empty-palette.webp with dimensions and falls back cleanly on error", async () => {
    render(<StudioPaletteLibraryPanel onPickColor={vi.fn()} repository={EMPTY_REPO} />);
    const empty = await screen.findByText("파일을 가져오거나 최근 색으로 팔레트를 시작해 보세요.");
    const card = empty.closest('[data-studio-palette-empty-state="true"]')!;
    const img = card.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-palette.webp");
    expect(img.getAttribute("width")).toBe("1280");
    expect(img.getAttribute("height")).toBe("720");
    expect(img.className).toContain("object-cover");
    fireEvent.error(img);
    expect(card.querySelector("img")).toBeNull();
  });
});

describe("StudioSelectionContextBar inline bubble editing", () => {
  it("opens inline text, 4-option size chips, and 3-option alignment chips with >=44px targets", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const prevWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    const prevHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get() { return this.dataset?.studioSelectionContextBar === "true" ? 280 : 0; },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get() { return this.dataset?.studioSelectionContextBar === "true" ? 120 : 0; },
    });

    try {
      const onChangeBubbleInline = vi.fn();
      const bag: StudioSelectionContextBarHandlers = {
        onQuickAction: vi.fn(),
        onReorder: vi.fn(),
        onAlign: vi.fn(),
        bubbleInlineState: { text: "안녕", fontSize: 24, textAlign: "center" },
        onChangeBubbleInline,
        getSelectionRect: () => ({ left: 500, top: 360, width: 160, height: 80 }),
        getCanvasRect: () => ({ left: 0, top: 44, width: 1440, height: 856 }),
      };

      render(
        <StudioSelectionContextBar
          visible
          selectionCount={1}
          selectionKind="bubble"
          compactCoreOnly
          readOnly={false}
          canDelete
          stableHandlers={bag}
        />,
      );
      for (const cb of rafQueue.splice(0)) cb(0);

      fireEvent.click(screen.getByRole("button", { name: "대사 편집" }));
      for (const cb of rafQueue.splice(0)) cb(0);
      const panel = document.body.querySelector('[data-studio-selection-inline-bubble="true"]')!;
      expect(panel).not.toBeNull();

      const input = within(panel as HTMLElement).getByRole("textbox", { name: "말풍선 대사" });
      fireEvent.change(input, { target: { value: "반가워요" } });
      expect(onChangeBubbleInline).toHaveBeenCalledWith({ text: "반가워요" });

      const sizeGroup = within(panel as HTMLElement).getByRole("group", { name: "글자 크기" });
      const sizeChips = within(sizeGroup).getAllByRole("button");
      expect(sizeChips).toHaveLength(4);
      for (const chip of sizeChips) expect(chip.className).toContain("min-h-11");
      fireEvent.click(within(sizeGroup).getByRole("button", { name: /크게/ }));
      expect(onChangeBubbleInline).toHaveBeenCalledWith({ fontSize: 32 });

      const alignGroup = within(panel as HTMLElement).getByRole("group", { name: "글자 정렬" });
      const alignChips = within(alignGroup).getAllByRole("button");
      expect(alignChips).toHaveLength(3);
      for (const chip of alignChips) expect(chip.className).toContain("min-h-11");
      fireEvent.click(within(alignGroup).getByRole("button", { name: "오른쪽" }));
      expect(onChangeBubbleInline).toHaveBeenCalledWith({ textAlign: "right" });

      fireEvent.keyDown(input, { key: "Enter", isComposing: true });
      expect(document.body.querySelector('[data-studio-selection-inline-bubble="true"]')).not.toBeNull();
      fireEvent.keyDown(input, { key: "Escape" });
      expect(document.body.querySelector('[data-studio-selection-inline-bubble="true"]')).toBeNull();
    } finally {
      if (prevWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", prevWidth);
      if (prevHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", prevHeight);
    }
  });
});
