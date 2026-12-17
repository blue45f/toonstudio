// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductionQualityGapsPanel } from "./ProductionQualityGapsPanel";
import {
  createDefaultQualityToolsState,
  qualityToolsStateBackupStorageKey,
  qualityToolsStateStorageKey,
  serializeQualityToolsState,
} from "./quality-tools-state-model";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** 읽기를 붙잡아 둘 수 있는 가져오기 파일. 늦게 끝나는 읽기를 재현한다. */
function deferredStateFile(name: string) {
  let resolveText: (value: string) => void = () => undefined;
  const file = new File([""], name, { type: "application/json" });
  Object.defineProperty(file, "text", {
    value: () =>
      new Promise<string>((resolve) => {
        resolveText = resolve;
      }),
  });
  return { file, resolve: (value: string) => resolveText(value) };
}

describe("ProductionQualityGapsPanel 영속성 경계", () => {
  it("늦게 읽힌 가져오기 파일이 초기화 확인을 덮지 않는다", async () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const slow = deferredStateFile("slow.json");
    fireEvent.change(screen.getByLabelText("상태 파일 선택"), {
      target: { files: [slow.file] },
    });

    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(screen.getByText(/초기화할까요/)).toBeTruthy();

    await act(async () => {
      slow.resolve(serializeQualityToolsState(createDefaultQualityToolsState()));
    });

    // 보던 초기화 확인이 그대로 있고 가져오기 확인으로 바뀌지 않는다.
    expect(screen.getByText(/초기화할까요/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "덮어쓰고 가져오기" })).toBeNull();
  });

  it("먼저 고른 파일이 늦게 읽혀도 나중에 고른 파일 확인이 남는다", async () => {
    render(<ProductionQualityGapsPanel userId="user-a" />);
    const slow = deferredStateFile("slow.json");
    const input = screen.getByLabelText("상태 파일 선택");
    fireEvent.change(input, { target: { files: [slow.file] } });

    const fast = new File(
      [serializeQualityToolsState(createDefaultQualityToolsState())],
      "fast.json",
      { type: "application/json" },
    );
    fireEvent.change(input, { target: { files: [fast] } });
    expect(await screen.findByText(/‘fast\.json’ 파일의 상태로 바꿀까요/)).toBeTruthy();

    await act(async () => {
      slow.resolve(serializeQualityToolsState(createDefaultQualityToolsState()));
    });

    expect(screen.getByText(/‘fast\.json’ 파일의 상태로 바꿀까요/)).toBeTruthy();
    expect(screen.queryByText(/‘slow\.json’/)).toBeNull();
  });

  it("저장에 실패하면 다른 변경 없이 다시 저장할 수 있다", () => {
    const entries = new Map<string, string>();
    let failSave = true;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failSave) throw new Error("용량 초과");
        entries.set(key, value);
      },
      removeItem: (key: string) => {
        entries.delete(key);
      },
      clear: () => entries.clear(),
    });
    render(<ProductionQualityGapsPanel userId="user-a" />);

    const softLock = screen.getByRole("switch", { name: /소프트 락/ });
    fireEvent.click(softLock);
    expect(softLock.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/이 기기에 저장하지 못했어요/)).toBeTruthy();
    expect(entries.has(qualityToolsStateStorageKey("user-a"))).toBe(false);

    failSave = false;
    fireEvent.click(screen.getByRole("button", { name: "다시 저장" }));

    expect(screen.queryByText(/이 기기에 저장하지 못했어요/)).toBeNull();
    expect(entries.get(qualityToolsStateStorageKey("user-a"))).toContain(
      '"softLockEnabled":true',
    );
    // 사라진 다시 저장 버튼에서 패널 제목으로 포커스가 옮겨간다.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "제작 품질 도구" }));
  });

  it("초기화가 백업 삭제에서 실패하면 다시 저장이 백업 삭제까지 마친다", () => {
    const key = qualityToolsStateStorageKey("user-a");
    const backupKey = qualityToolsStateBackupStorageKey(key);
    localStorage.setItem(key, serializeQualityToolsState(createDefaultQualityToolsState()));
    localStorage.setItem(backupKey, "{옛 원본");

    const originalRemove = Storage.prototype.removeItem;
    let failBackupRemove = true;
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (
      this: Storage,
      targetKey: string,
    ) {
      if (failBackupRemove && targetKey === backupKey) throw new Error("접근 불가");
      return originalRemove.call(this, targetKey);
    });

    render(<ProductionQualityGapsPanel userId="user-a" />);
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "초기화하기" }));

    // 본키는 지워졌지만 백업이 남아 저장 실패로 알리고, 설정 안내도 남는다.
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(backupKey)).toBe("{옛 원본");
    expect(screen.getByText(/브라우저 저장 공간을 확인한 뒤 다시 저장/)).toBeTruthy();
    expect(screen.getByText(/초기화한 상태를 이 기기에 저장하지 못했어요/)).toBeTruthy();

    failBackupRemove = false;
    fireEvent.click(screen.getByRole("button", { name: "다시 저장" }));

    // 백업까지 지워지고 기본값이 저장되며 지난 실패 안내도 사라진다.
    expect(localStorage.getItem(backupKey)).toBeNull();
    expect(localStorage.getItem(key)).toContain('"softLockEnabled":false');
    expect(screen.queryByText(/브라우저 저장 공간을 확인한 뒤 다시 저장/)).toBeNull();
    expect(screen.queryByText(/초기화한 상태를 이 기기에 저장하지 못했어요/)).toBeNull();
  });
});
