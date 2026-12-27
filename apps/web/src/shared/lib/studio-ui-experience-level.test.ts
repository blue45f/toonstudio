// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  setStudioUiExperienceLevel,
  useStudioUiExperienceLevel,
} from "./studio-ui-experience-level";

const STORAGE_KEY = "toonstudio-ui-experience-level";

beforeEach(() => {
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
});

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("studio-ui-experience-level", () => {
  it("기본값은 간편(simple)이며 전문가(expert) 전환 시 localStorage에 영속화된다", () => {
    const { result } = renderHook(() => useStudioUiExperienceLevel());
    expect(result.current.level).toBe("simple");
    expect(result.current.isSimple).toBe(true);
    expect(result.current.isExpert).toBe(false);

    act(() => {
      result.current.setLevel("expert");
    });

    expect(result.current.level).toBe("expert");
    expect(result.current.isExpert).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("expert");

    act(() => {
      result.current.toggle();
    });

    expect(result.current.level).toBe("simple");
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("simple");
  });

  it("손상된 JSON 또는 잘못된 값은 안전하게 간편(simple)으로 정규화한다", () => {
    window.localStorage.setItem(STORAGE_KEY, "{broken-json");
    const corrupt = renderHook(() => useStudioUiExperienceLevel());
    expect(corrupt.result.current.level).toBe("simple");
    corrupt.unmount();

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ level: "expert" }));
    const wrapped = renderHook(() => useStudioUiExperienceLevel());
    expect(wrapped.result.current.level).toBe("expert");
    wrapped.unmount();

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ level: "unknown" }));
    const invalid = renderHook(() => useStudioUiExperienceLevel());
    expect(invalid.result.current.level).toBe("simple");
  });

  it("다른 탭의 storage 이벤트 변경을 즉시 구독자에게 반영한다", () => {
    const { result } = renderHook(() => useStudioUiExperienceLevel());
    expect(result.current.level).toBe("simple");

    act(() => {
      window.localStorage.setItem(STORAGE_KEY, "expert");
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: "expert" }));
    });

    expect(result.current.level).toBe("expert");
  });

  it("localStorage 접근이 예외를 던져도 메모리 폴백으로 전환된다", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });

    const { result } = renderHook(() => useStudioUiExperienceLevel());
    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(result.current.level).toBe("expert");
  });

  it("getItem은 정상이고 setItem만 예외를 던져도 메모리 폴백을 유지하며 storage 이벤트로 해제한다", () => {
    const getItemSpy = vi.spyOn(Storage.prototype, "getItem").mockReturnValue(null);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    const { result } = renderHook(() => useStudioUiExperienceLevel());
    expect(result.current.level).toBe("simple");

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(result.current.level).toBe("expert");

    // 다른 탭 storage 이벤트가 오면 메모리 폴백이 해제되고 저장소 값을 다시 따른다.
    getItemSpy.mockReturnValue("simple");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: "simple" }));
    });
    expect(result.current.level).toBe("simple");

    // 다시 쓰기 실패로 메모리 폴백에 진입한 뒤, 이후 쓰기가 성공하면 저장소와 동기화된다.
    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(result.current.level).toBe("expert");

    setItemSpy.mockRestore();
    getItemSpy.mockRestore();
    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(result.current.level).toBe("simple");
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("simple");
  });
});
